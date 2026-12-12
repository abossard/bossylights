import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../engine";

// SHOW-OPEN-ROOM (FR8 atomic show open, DP11 show file on DP4.4 queue budget): the desk opens a show file whole or not at all when the queue has no room.
// The queue of commands is not reachable from the UI: the room that is left depends on the commands that wait. So the test runs the two engine tests that fill the queue
// until the desk refuses the open. A refused open leaves the show as it was, and an open that fits is whole. The engine tests give the room as the count that the open
// needs, not as a count of queue places that a person wrote down.
// The tests of the show file that the UI opens again, and the check of its DMX values, are in `masters.spec.ts`, `exec-grid.spec.ts` and `priority.spec.ts`.

const SHOW_TESTS = "crates/engine-server/tests/show.rs";
const NAMES = ["a_show_open_is_atomic_if_admission_runs_out_of_room", "a_show_opens_whole_or_not_at_all"];
/** A count of queue places that is a number in the text: `QUEUE - 2`, or "takes 2 places". */
const FIXED_COUNT = /QUEUE\s*[-+]\s*\d|\b\d+\s+places?\b/;

/**
 * The text of one engine test: its doc comment, its attribute and its body.
 * The doc comment starts after the blank line before the test. The body ends at the first closing brace in column 0.
 */
const textOf = (source: string, name: string): string => {
  const at = source.indexOf(`fn ${name}(`);
  if (at < 0) return "";
  return source.slice(source.lastIndexOf("\n\n", at) + 2, source.indexOf("\n}\n", at) + 2);
};

test("a show file opens whole or not at all when the queue has no room: a refused open leaves the show as it was, an open that fits is whole, and the engine tests use no fixed count of queue places", { tag: ["@SHOW-OPEN-ROOM"] }, async () => {
  test.setTimeout(0); // a build with no cache compiles the engine, and no requirement gives a time limit

  // The Why test has no time limit.
  expect.soft(readFileSync("e2e/workflows/why-view.spec.ts", "utf8"), "the Why test has no time limit").toContain("test.setTimeout(0);");

  // The engine tests are there, and no count of queue places is a number in them.
  const source = readFileSync(SHOW_TESTS, "utf8");
  for (const name of NAMES) {
    const text = textOf(source, name);
    expect.soft(text, `${SHOW_TESTS} has the test ${name}`).not.toBe("");
    expect.soft(text.match(FIXED_COUNT)?.[0], `the test ${name} gives a count of queue places as a number`).toBeUndefined();
  }

  // The engine tests run in a target folder of their own. `cargo test` for `engine-server` replaces the engine program of the browser tests with a program for tests.
  const run = await new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", "-p", "engine-server", "--test", "show", "--", ...NAMES], {
      env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "show-open-room") },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

  // Each of the 2 engine tests ran and passed, and no other test of the run failed.
  for (const name of NAMES) expect.soft(run.out, `the engine test ${name}`).toMatch(new RegExp(`^test ${name} \\.\\.\\. ok$`, "m"));
  expect.soft(run.out, "the result of the run").toMatch(/^test result: ok\. 2 passed; 0 failed;/m);
  expect(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);
});
