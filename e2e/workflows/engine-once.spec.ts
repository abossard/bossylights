import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { expect, test } from "../engine";

// ENGINE-ONCE: the suite builds the engine one time, before the Playwright workers start. Each worker starts that program and does not build it.
// The test runs the browser tests of `clock.spec.ts` as a suite of its own on 2 workers: the same UI, the garage rig, and the check of 255 at 1/6 at the DMX output.
// A `cargo` in front of the real one writes each call with its start and its end. The run of the operator has no part of the outer run: its own ports and its own build.

/** The files that start the engine program for the tests, and do not build it: a name in quotes shows a build of the engine. */
const STARTERS = ["e2e/engine.ts", "e2e/shell.spec.ts"];

/** A `cargo` that writes `{ args, start, end }` of each call into the file of `CARGO_CALLS`, and then runs the real `cargo` (the `PATH` without `SHIM_FOLDER`). */
const SHIM = `#!${process.execPath}
const { appendFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { delimiter } = require("node:path");
const path = process.env.PATH.split(delimiter).filter((folder) => folder !== process.env.SHIM_FOLDER).join(delimiter);
const start = Date.now();
const run = spawnSync("cargo", process.argv.slice(2), { stdio: "inherit", env: { ...process.env, PATH: path } });
appendFileSync(process.env.CARGO_CALLS, JSON.stringify({ args: process.argv.slice(2), start, end: Date.now() }) + "\\n");
process.exit(run.status ?? 1);
`;

type Call = { args: string[]; start: number; end: number };
type Result = { workerIndex: number; startTime: string; status: string };
type Suite = { specs?: Array<{ tests: Array<{ results: Result[] }> }>; suites?: Suite[] };

const resultsOf = (suite: Suite): Result[] => [...(suite.specs ?? []).flatMap((spec) => spec.tests.flatMap((one) => one.results)), ...(suite.suites ?? []).flatMap(resultsOf)];

/** The environment of a run that the operator starts in a shell: no port, no worker and no engine program of the outer run. */
const freshEnvironment = (): Record<string, string> =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && !["E2E_PORTS", "TEST_WORKER_INDEX", "TEST_PARALLEL_INDEX"].includes(entry[0]) && !(entry[0].startsWith("BOSSYLIGHTS_") && entry[0] !== "BOSSYLIGHTS_CLOCK"),
    ),
  );

test("run the browser tests on 2 workers: cargo builds the engine 1 time, before the first test starts, and the 2 workers start the program, with 255 at 1/6 at the DMX output", { tag: ["@ENGINE-ONCE"] }, async () => {
  test.setTimeout(600_000); // a build with no cache compiles the engine

  // The workers start the program and do not build it: no cargo call for the engine in a file that starts it.
  for (const file of STARTERS) expect.soft(/["'`]engine-server["'`]/.test(readFileSync(file, "utf8")), `${file} builds the engine`).toBe(false);

  const folder = mkdtempSync(join(tmpdir(), "bossylights-once-"));
  writeFileSync(join(folder, "cargo"), SHIM);
  chmodSync(join(folder, "cargo"), 0o755);
  const log = join(folder, "cargo-calls.jsonl");
  writeFileSync(log, "");

  const run = await new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("npx", ["playwright", "test", "e2e/clock.spec.ts", "--workers=2", "--reporter=json", "--output", join(folder, "results")], {
      env: { ...freshEnvironment(), PATH: `${folder}${delimiter}${process.env.PATH}`, CARGO_CALLS: log, SHIM_FOLDER: folder },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });
  expect(run.code, run.err.slice(-2000)).toBe(0);

  // Each test of the run passed, on 2 workers: both workers started the program.
  const results = resultsOf(JSON.parse(run.out));
  expect(results.length).toBeGreaterThanOrEqual(2);
  expect(results.filter((result) => result.status !== "passed")).toEqual([]);
  expect(new Set(results.map((result) => result.workerIndex)).size).toBe(2);

  // Cargo builds the engine 1 time, and the build ends before the first test of any worker starts.
  const calls: Call[] = readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const builds = calls.filter((call) => call.args[0] === "build");
  expect.soft(builds.map((call) => call.args.join(" ")), "each cargo build of the run").toHaveLength(1);
  expect.soft(builds.flatMap((call) => call.args), "the build is the build of the engine").toContain("engine-server");
  const first = Math.min(...results.map((result) => Date.parse(result.startTime)));
  expect.soft(Math.max(...builds.map((call) => call.end)) - first, "milliseconds from the first test start to the end of the last build").toBeLessThanOrEqual(0);
});
