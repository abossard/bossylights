// Each test starts its own engine on a free port and stops it at its end, so no test sees what another test left.
// Each engine opens its own copy of the garage rig (Q58): the engine saves each change into its show file.
// Each engine runs in virtual time: its time moves only for a request (1 engine frame) and for `clock.advance(ms)` (DESIGN 3.2).
// `npm run test:e2e -- --clock real` runs the same tests with the real-time clock (`scripts/e2e-run.mjs`).
import { type BrowserContext, test as base } from "@playwright/test";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { cargoBuild } from "../scripts/cargo-build.mjs";
import type { OutputKind } from "../ui/src/engine-api.ts";
import { query } from "./api";
import { openNetwork, type Network } from "./ddp";
import { frameLogIn, readFrames, timeFrames, type Frame } from "./frames";
import { recordSteps } from "./steps";

export { expect } from "@playwright/test";

/** The show file of the garage rig. */
export const GARAGE = "e2e/garage.bossylights";

/** The clock of the engines of a test: virtual time, or the real-time clock. */
export type ClockMode = "virtual" | "real";

/** The engine time of a test. */
export type Clock = {
  /**
   * Moves the engine time on by `ms` milliseconds, and the browser clock with it. In virtual time the engine runs the frames of the span
   * at full speed, in parts of `PART_MS`. After each part each fake device of the test must have the same count of new frames as its outputs
   * sent, and each of these frames gets its engine time `t` in the frame log. A count that does not agree fails the test at that part: fewer
   * frames, more frames, or frames at a device that no output sent to.
   * With the real-time clock it waits `ms` milliseconds.
   */
  advance: (ms: number) => Promise<void>;
};

/** The engine time of one part of `clock.advance`: 6 frames at 60 a second. */
const PART_MS = 100;
/** How long a fake device can take to get the frames of one part. */
const ARRIVE_MS = 2000;

/** What `POST /test/advance` answers: for each output and each device that it sent to since the last answer, the engine time of each frame. */
type Advanced = { now: number; outputs: { output: number; kind: OutputKind | null; times: number[] }[] };

/**
 * The name of the fake device of `kind` in the frame log (`ddp.ts`, `widget.ts`), or undefined when a DDP output sends to an address that is not
 * a device of `network`. A DMX USB Pro is the adapter of that number in the folder `adapters`.
 */
function deviceOf(kind: OutputKind, adapters: string, network: Network): string | undefined {
  if ("Ddp" in kind) return network.names().find((name) => name === `ddp ${kind.Ddp.address}`);
  const serial = readdirSync(adapters).sort()[kind.DmxUsbPro.adapter - 1];
  return serial === undefined ? `DMX USB Pro ${kind.DmxUsbPro.adapter}, not plugged` : `usb-pro ${serial}`;
}

/** The clock of the engine at `address` in virtual time. Its frames get their engine time in the frame log `log`. */
function virtualClock(address: string, context: BrowserContext, adapters: string, network: Network, log: string): Clock {
  /** For each device: how many of its frames have their engine time. */
  const timed = new Map<string, number>();
  const part = async (ms: number) => {
    const reply = await fetch(`http://${address}/test/advance`, { method: "POST", body: String(ms) });
    if (!reply.ok) throw new Error(`the engine did not advance ${ms} ms: ${await reply.text()}`);
    const { now, outputs }: Advanced = await reply.json();
    /** For each fake device: the outputs that sent to it, and the engine time of each frame that they sent, in order. */
    const sent = new Map<string, { outputs: number[]; times: number[] }>();
    for (const { output, kind, times } of outputs) {
      if (kind === null) throw new Error(`output ${output} got ${times.length} frames, but it has no device`);
      const device = deviceOf(kind, adapters, network);
      if (device === undefined) continue;
      const to = sent.get(device) ?? { outputs: [], times: [] };
      sent.set(device, { outputs: [...to.outputs, output], times: [...to.times, ...times].sort((a, b) => a - b) });
    }
    /** Each device whose count of new frames in the frame log is not the count that the engine sent to it. */
    const wrong = () => {
      const got = new Map<string, number>();
      for (const frame of readFrames(log)) got.set(frame.device, (got.get(frame.device) ?? 0) + 1);
      return [...new Set([...got.keys(), ...sent.keys()])]
        .map((device) => ({ device, got: (got.get(device) ?? 0) - (timed.get(device) ?? 0), sent: sent.get(device) }))
        .filter(({ got, sent }) => got !== (sent?.times.length ?? 0));
    };
    // A device can still get a frame that is late. A device with more frames than the engine sent fails at once.
    const until = performance.now() + ARRIVE_MS;
    let off = wrong();
    while (off.length > 0 && off.every(({ got, sent }) => got < (sent?.times.length ?? 0)) && performance.now() < until) {
      await new Promise((later) => setTimeout(later, 5)); // guard
      off = wrong();
    }
    if (off.length > 0) {
      const span = `of the engine time from ${now - ms} ms to ${now} ms`;
      throw new Error(off.map(({ device, got, sent }) => (sent === undefined ? `${device} got ${got} frames, but no output sent to it ${span}` : `output ${sent.outputs.join(", ")} (${device}) got ${got} of ${sent.times.length} frames ${span}`)).join("; "));
    }
    for (const [device, { times }] of sent) {
      const before = timed.get(device) ?? 0;
      timeFrames(log, device, before + 1, times);
      timed.set(device, before + times.length);
    }
    await context.clock.runFor(ms);
  };
  return {
    advance: async (ms) => {
      for (let done = 0; done < ms; done += PART_MS) await part(Math.min(PART_MS, ms - done));
    },
  };
}

/** Starts the engine program on the show file `show`. It gives the address once the engine has opened the show and read the fixture library, and `stop`. */
async function start(program: string, show: string, adapters: string, network: Network, clockMode: ClockMode) {
  const engine = spawn(program, [...(clockMode === "virtual" ? ["--clock", "virtual"] : []), "--listen", "127.0.0.1:0", "--universes", "5", "--fixtures", "crates/rig/tests/definitions", "--show", show], {
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, BOSSYLIGHTS_TEST_ADAPTERS: adapters, BOSSYLIGHTS_TEST_BROADCAST: network.broadcast },
  });
  const ended = new Promise((exited) => engine.on("exit", exited));
  const address = await new Promise<string>((listening, failed) => {
    ended.then((code) => failed(new Error(`the engine ended with code ${code} before it listened`)));
    createInterface({ input: engine.stdout! }).on("line", (line) => {
      const found = /listening on http:\/\/(\S+),/.exec(line);
      if (found) listening(found[1]);
    });
  });
  while ((await query(address)).library === "Reading") await new Promise((later) => setTimeout(later, 20));
  const stop = async () => {
    engine.kill();
    await ended;
  };
  return { address, stop };
}

export const test = base.extend<
  { clockMode: ClockMode; show: string; engine: string; openShow: (show: string) => Promise<string>; adapters: string; network: Network; frames: () => Frame[]; clock: Clock },
  { program: string }
>({
  /** The clock of the engines of the test. `--clock real` of `scripts/e2e-run.mjs` makes the real-time clock the default. */
  clockMode: [(process.env.BOSSYLIGHTS_CLOCK as ClockMode | undefined) ?? "virtual", { option: true }],
  /** The engine program, built once for each worker. The first run compiles it. */
  program: [async ({}, use) => use(cargoBuild(["-q", "-p", "engine-server"])["bossylights-engine"]), { scope: "worker", timeout: 600_000 }],
  /**
   * The folder of the DMX USB Pro adapters that this test's engine finds, empty at the start (`widget.ts`).
   * A debug build of the engine reads `BOSSYLIGHTS_TEST_ADAPTERS` and finds only the entries of this folder, never a USB adapter.
   * The name of an entry is the USB serial number of the adapter. The entry is a link to its port, a pseudo terminal.
   * The folder is in the output folder of the test, so each adapter writes into the frame log of the test.
   */
  adapters: async ({}, use, testInfo) => {
    const adapters = testInfo.outputPath("adapters");
    mkdirSync(adapters, { recursive: true });
    await use(adapters);
  },
  /**
   * The network of the DDP devices that this test's engine finds, with no device at the start (`ddp.ts`).
   * A debug build of the engine reads `BOSSYLIGHTS_TEST_BROADCAST` and sends its DDP discovery query only to this address,
   * never to the broadcast address of a network interface. Each device answers from its own IP address.
   */
  network: async ({}, use, testInfo) => {
    const network = await openNetwork(frameLogIn(testInfo.outputPath()));
    await use(network);
    await network.close();
  },
  /** Each frame that the DDP devices and the DMX USB Pro adapters of this test got until now, from its frame log (`frames.ts`). */
  frames: async ({}, use, testInfo) => {
    await use(() => readFrames(frameLogIn(testInfo.outputPath())));
  },
  /** This test's copy of the garage rig. Its engine saves each change into it. */
  show: async ({}, use, testInfo) => {
    const show = testInfo.outputPath("garage.bossylights");
    copyFileSync(GARAGE, show);
    await use(show);
  },
  /** The address of this test's engine, once it has opened the garage rig and read the fixture library. */
  engine: async ({ program, adapters, network, show, clockMode }, use) => {
    const engine = await start(program, show, adapters, network, clockMode);
    await use(engine.address);
    await engine.stop();
  },
  /** Opens a show file in a new engine, as the desk opens it at its start, and gives the address of that engine. Each of these engines stops at the end of the test. */
  openShow: async ({ program, adapters, network, clockMode }, use) => {
    const engines: Array<Awaited<ReturnType<typeof start>>> = [];
    await use(async (show) => {
      const engine = await start(program, show, adapters, network, clockMode);
      engines.push(engine);
      return engine.address;
    });
    for (const engine of engines) await engine.stop();
  },
  /** The browser context, and so `page`. Each action of the operator on a page of it is a step of the test report (Q59), in operator words. */
  context: async ({ context, engine }, use, testInfo) => {
    const steps = await recordSteps(context, engine, testInfo);
    await use(steps.context);
    await testInfo.attach("steps", { body: JSON.stringify(await steps.end()), contentType: "application/json" });
  },
  /** The engine time of this test's engine, and the browser clock with it (`Clock`). */
  clock: async ({ engine, context, adapters, network, clockMode }, use, testInfo) => {
    if (clockMode === "real") return use({ advance: (ms) => new Promise((later) => setTimeout(later, ms)) });
    await context.clock.install();
    await use(virtualClock(engine, context, adapters, network, frameLogIn(testInfo.outputPath())));
  },
});
