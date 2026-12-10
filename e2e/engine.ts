// Each test starts its own engine on a free port and stops it at its end, so no test sees what another test left.
import { test as base } from "@playwright/test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { cargoBuild } from "../scripts/cargo-build.mjs";
import { query } from "./api";

export { expect } from "@playwright/test";

export const test = base.extend<{ engine: string }, { program: string }>({
  /** The engine program, built once for each worker. The first run compiles it. */
  program: [async ({}, use) => use(cargoBuild(["-q", "-p", "engine-server"])["bossylights-engine"]), { scope: "worker", timeout: 600_000 }],
  /** The address of this test's engine, once it has read the fixture library. */
  engine: async ({ program }, use) => {
    const engine = spawn(program, ["--listen", "127.0.0.1:0", "--fixtures", "crates/rig/tests/definitions"], {
      stdio: ["ignore", "pipe", "inherit"],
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
    await use(address);
    engine.kill();
    await ended;
  },
});
