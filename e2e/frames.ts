// The frame log of a test (Q59): each frame that a fake device of the test gets (`ddp.ts`, `widget.ts`), in the order that they come.
// The log is the file `frames.jsonl` in the output folder of the test, next to the pictures of its steps. It has one line for each frame.
// A line has the bytes of the frame as hex in `data`, or `same` when the bytes are equal to the frame before at the same device.
// In virtual time a later line with `t` gives a frame its engine time (`engine.ts`).
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * One frame at one device: the name of the device, the number of the frame at the device from 1, the sequence number of its packets
 * (DDP only: 1 to 15, then 1 again), the time that the device got it in milliseconds since 1970, and the channels from address 1.
 * In virtual time `t` is the engine time of the frame in milliseconds, once `clock.advance` gave it (`engine.ts`).
 */
export type Frame = { device: string; n: number; seq?: number; received: number; t?: number; channels: number[] };

/** The frame log of the test whose output folder is `folder`. */
export const frameLogIn = (folder: string): string => join(folder, "frames.jsonl");

/** The time now in milliseconds since 1970, with a fraction of a millisecond. */
export const now = (): number => performance.timeOrigin + performance.now();

/** For each frame log: the checks that wait for a new frame in it. */
const waiting = new Map<string, Set<() => void>>();

/** Gives the function that writes each frame of the device `device` into the frame log `log`. A device that comes back goes on after its last frame. */
export function recordFrames(log: string, device: string): (frame: { seq?: number; received: number; channels: number[] }) => void {
  let n = readFrames(log).filter((frame) => frame.device === device).length;
  let before: number[] = [];
  return ({ seq, received, channels }) => {
    n += 1;
    const same = channels.length === before.length && channels.every((value, at) => value === before[at]);
    before = channels;
    appendFileSync(log, `${JSON.stringify({ device, n, seq, received, ...(same ? { same: 1 } : { data: Buffer.from(channels).toString("hex") }) })}\n`);
    waiting.get(log)?.forEach((check) => check());
  };
}

/**
 * Gives the promise that ends when `done()` is true. `done` runs now, and after each frame that a device writes into the frame log `log`.
 * The wait has no time of its own: it ends on the frame.
 */
export function untilWritten(log: string, done: () => boolean): Promise<void> {
  return new Promise((ended) => {
    const checks = waiting.get(log) ?? new Set<() => void>();
    waiting.set(log, checks);
    const check = () => {
      if (!done()) return;
      checks.delete(check);
      ended();
    };
    checks.add(check);
    check();
  });
}

/** Gives the frames of the device `device` from number `first` on their engine times `times`, in order, in the frame log `log`. */
export function timeFrames(log: string, device: string, first: number, times: number[]): void {
  appendFileSync(log, times.map((t, at) => `${JSON.stringify({ device, n: first + at, t })}\n`).join(""));
}

/** Each frame of the frame log `log`, in the order that the devices got them, with its engine time when it has one. No log: no frame. */
export function readFrames(log: string): Frame[] {
  if (!existsSync(log)) return [];
  const last = new Map<string, number[]>();
  const frames = new Map<string, Frame>();
  for (const line of readFileSync(log, "utf8").split("\n").filter((line) => line !== "")) {
    const { device, n, seq, received, t, data } = JSON.parse(line) as Omit<Frame, "channels"> & { data?: string };
    const key = `${device} ${n}`;
    if (received === undefined) {
      frames.set(key, { ...frames.get(key)!, t });
      continue;
    }
    const channels = data === undefined ? last.get(device)! : [...Buffer.from(data, "hex")];
    last.set(device, channels);
    frames.set(key, { device, n, seq, received, channels });
  }
  return [...frames.values()];
}
