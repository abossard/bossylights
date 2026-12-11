// The frame log of a test (Q59): each frame that a fake device of the test gets (`ddp.ts`, `widget.ts`), in the order that they come.
// The log is the file `frames.jsonl` in the output folder of the test, next to the pictures of its steps. It has one line for each frame.
// A line has the bytes of the frame as hex in `data`, or `same` when the bytes are equal to the frame before at the same device.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * One frame at one device: the name of the device, the number of the frame at the device from 1, the sequence number of its packets
 * (DDP only: 1 to 15, then 1 again), the time that the device got it in milliseconds since 1970, and the channels from address 1.
 */
export type Frame = { device: string; n: number; seq?: number; received: number; channels: number[] };

/** The frame log of the test whose output folder is `folder`. */
export const frameLogIn = (folder: string): string => join(folder, "frames.jsonl");

/** The time now in milliseconds since 1970, with a fraction of a millisecond. */
export const now = (): number => performance.timeOrigin + performance.now();

/** Gives the function that writes each frame of the device `device` into the frame log `log`. */
export function recordFrames(log: string, device: string): (frame: { seq?: number; received: number; channels: number[] }) => void {
  let n = 0;
  let before: number[] = [];
  return ({ seq, received, channels }) => {
    n += 1;
    const same = channels.length === before.length && channels.every((value, at) => value === before[at]);
    before = channels;
    appendFileSync(log, `${JSON.stringify({ device, n, seq, received, ...(same ? { same: 1 } : { data: Buffer.from(channels).toString("hex") }) })}\n`);
  };
}

/** Each frame of the frame log `log`, in the order that the devices got them. No log: no frame. */
export function readFrames(log: string): Frame[] {
  if (!existsSync(log)) return [];
  const last = new Map<string, number[]>();
  return readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const { device, n, seq, received, data } = JSON.parse(line) as Omit<Frame, "channels"> & { data?: string };
      const channels = data === undefined ? last.get(device)! : [...Buffer.from(data, "hex")];
      last.set(device, channels);
      return { device, n, seq, received, channels };
    });
}
