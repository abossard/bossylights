// Each test starts its own engine on a free port and stops it at its end, so no test sees what another test left.
// Each engine opens its own copy of the garage rig (Q58): the engine saves each change into its show file.
import { test as base } from "@playwright/test";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { cargoBuild } from "../scripts/cargo-build.mjs";
import { query } from "./api";
import { openNetwork, type Network } from "./ddp";
import { frameLogIn, readFrames, type Frame } from "./frames";
import { recordSteps } from "./steps";

export { expect } from "@playwright/test";

/** The show file of the garage rig. */
export const GARAGE = "e2e/garage.bossylights";

/** Starts the engine program on the show file `show`. It gives the address once the engine has opened the show and read the fixture library, and `stop`. */
async function start(program: string, show: string, adapters: string, network: Network) {
  const engine = spawn(program, ["--listen", "127.0.0.1:0", "--universes", "5", "--fixtures", "crates/rig/tests/definitions", "--show", show], {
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

export const test = base.extend<{ show: string; engine: string; openShow: (show: string) => Promise<string>; adapters: string; network: Network; frames: () => Frame[] }, { program: string }>({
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
  engine: async ({ program, adapters, network, show }, use) => {
    const engine = await start(program, show, adapters, network);
    await use(engine.address);
    await engine.stop();
  },
  /** Opens a show file in a new engine, as the desk opens it at its start, and gives the address of that engine. Each of these engines stops at the end of the test. */
  openShow: async ({ program, adapters, network }, use) => {
    const engines: Array<Awaited<ReturnType<typeof start>>> = [];
    await use(async (show) => {
      const engine = await start(program, show, adapters, network);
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
});
