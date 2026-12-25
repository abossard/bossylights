// What the tests of the real app share: the app from cargo (`shell.spec.ts`) and the app in its bundle (`app.spec.ts`).
import { expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { createSocket } from "node:dgram";
import { EventEmitter } from "node:events";
import { copyFileSync, mkdtempSync, readFileSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request, send } from "./api";
import { GARAGE } from "./engine";
import { SHELL_ENGINE } from "./ports";

/** The event "a program or a device of the test did something": a shell or an engine wrote output or ended, a fake device got a packet, a fake window got a request, or a file of a data folder changed. */
const happened = new EventEmitter();

/** True when something came that can be the end of the engine: `until` then looks for its process. */
let look = true;

export const happen = () => {
  look = true;
  happened.emit("event");
};

/** A packet comes from an engine that runs. So `until` does not look for the process, which starts a program: a busy computer needs up to 1 s for that, and an engine sends 30 packets in 1 s. */
export const packet = () => happened.emit("event");

/**
 * Gives the value of `probe` once it is `ready`: the caller's expect compares it once. It reads `probe` at once, and again after each event `happened`. A probe that throws is read again at the next event.
 * With `engine`, a wait for an engine the test has seen: it fails at once when the engine process ended. The wait has no time: the next event is the next read.
 */
export async function until<T>(what: string, probe: () => T | Promise<T>, ready: (value: T) => boolean, { engine = false } = {}): Promise<T> {
  let last = "nothing yet";
  look = true;
  for (;;) {
    // The wait for the next event starts before the read, so no event between the read and the wait is lost.
    let next = () => {};
    const waiting = new Promise<void>((done) => {
      next = () => happened.off("event", done);
      happened.once("event", done);
    });
    try {
      const answer = await Promise.resolve()
        .then(probe)
        .then((value) => ({ value }), (error: Error) => ({ error }));
      if ("value" in answer && ready(answer.value)) return answer.value;
      last = "value" in answer ? JSON.stringify(answer.value) : `an error: ${answer.error.message}`;
      let over = false;
      if (engine && look) {
        look = false;
        try {
          over = await gone();
        } catch (error) {
          look = true;
          last += `; ${(error as Error).message}`; // not known: the next event reads again
        }
      }
      if (over) throw new Error(`the engine ended: ${what}; last: ${last}`);
      await waiting;
    } finally {
      next();
    }
  }
}

/** Every data folder a test made: `afterEach` removes them once no engine writes there. */
export const folders = new Set<string>();

/** The watch of each folder that an engine writes into: a change is an event `happened`. `afterEach` closes them. */
const watchers = new Set<FSWatcher>();

export const watchFolder = (folder: string) => watchers.add(watch(folder, { recursive: true }, happen));

/** A fresh data folder of the app with a copy of the garage rig (Q58): the shell keeps its show there, never in the person's app data. */
export const dataFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), "bossylights-data-"));
  copyFileSync(GARAGE, join(folder, "Show.bossylights"));
  folders.add(folder);
  watchFolder(folder);
  return folder;
};

/** The processes that `pgrep` finds with these flags. The test reads packets and requests while it looks: a look takes longer than the time between two DDP packets. */
const pgrep = (...flags: string[]) =>
  new Promise<number[]>((found, failed) => {
    execFile("pgrep", flags, (error, stdout) => {
      if (!error) found(stdout.trim().split("\n").map(Number));
      else if (error.code === 1) found([]); // pgrep exits 1 when it finds none
      else failed(new Error(`pgrep could not look for the processes: ${error.message}`));
    });
  });

/** The engine processes for an address. */
export const enginePids = (address = SHELL_ENGINE) => pgrep("-f", `bossylights-engine --listen ${address}`);
/** The processes of `program` that this test started. */
export const startedPids = (program: string) => pgrep("-P", String(process.pid), "-f", program);

/** Each process that a test saw. */
const seen = new Set<number>();
/** No process of `pids` is left. The end of a process is an event too: a program waits for each one that the test saw. An engine closes its pipes and its port before its process ends. */
const ended = (pids: number[]) => {
  const [program, ...flags] = process.platform === "darwin" ? ["caffeinate", "-w"] : ["tail", "-f", "/dev/null", "--pid"];
  for (const pid of pids.filter((each) => !seen.has(each))) {
    seen.add(pid);
    execFile(program, [...flags, String(pid)], happen);
  }
  return pids.length === 0;
};

/** No engine process for an address is left. The engine answers no more before it ends, and keeps the port's lock until it has: a new engine started too early is refused. */
export const gone = async (address = SHELL_ENGINE) => ended(await enginePids(address));
/** The programs that this test started from `program` ended. */
export const programGone = async (program: string) => ended(await startedPids(program));

export const health = (address = SHELL_ENGINE) =>
  fetch(`http://${address}/health`).then(
    (response) => response.status,
    () => "nobody",
  );

/** A DDP device of the test, and a data folder with the garage rig (Q58) that sends universe 1 to it: each engine that opens the show sends at once. */
export async function litFolder(address = SHELL_ENGINE) {
  const udp = createSocket("udp4");
  let frame: Buffer | undefined;
  udp.on("message", (packet) => (frame = packet));
  udp.on("message", happen);
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const data = dataFolder();
  const show = join(data, "Show.bossylights");
  const outputs = [{ id: 1, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } }, rate: "30", universes: { first: 1, count: 1 } }];
  writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(show, "utf8")), outputs }));
  /** The channels of the last frame, or nothing before the first one. DDP has a ten-byte header. */
  const levels = (addresses: number[]) => frame && addresses.map((address) => frame![10 + address - 1]);
  /** The channels of the first new frame for which `ready` is true. */
  const next = (addresses: number[], ready: (levels: number[]) => boolean = () => true) => {
    frame = undefined;
    return until(`a DDP packet for ${addresses}`, () => levels(addresses), (now) => now !== undefined && ready(now));
  };
  /** A value that the test sends now is on the wire. */
  const drive = async (value: number) => {
    expect(await send(address, { SetChannel: { channel: { universe: 1, address: 1 }, value } })).toBe("Accepted");
    expect(await next([1], ([level]) => level === value)).toEqual([value]);
  };
  return { data, show, levels, next, drive, close: () => udp.close() };
}

/** However a test ended: no engine at `address` and no data folder are left. */
export async function endEngine(address = SHELL_ENGINE) {
  // An app can end while its engine starts: that engine gets the Stop once it listens.
  await until("the engine listens or is gone", async () => (await health(address)) === 200 || gone(address), (over) => over);
  if ((await health(address)) === 200) expect(await request(address, "Stop")).toBe("Stopping");
  await until("the engine stops listening", () => health(address), (status) => status === "nobody");
  await until("the engine process ends", () => gone(address), (ended) => ended);
  for (const watcher of watchers) watcher.close();
  watchers.clear();
  for (const folder of folders) await rm(folder, { recursive: true, force: true });
  folders.clear();
}
