import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../engine";
import { rustFiles, targetArgs, testNames } from "../rust-tests";

// PUBLIC-API-TESTS (DP4 frame mixer, DP10 monitoring): a Rust test is a module test at the public API of its crate, in the folder `tests/` of the crate. No unit tests.
// The 11 unit tests have no UI path: they test the frame mixer, the history of the monitoring and the engine process from the inside. So this test reads the sources,
// checks that no unit test is left, finds the successor of each unit test in the record of `DECISIONS.md`, checks the delta rule, runs the successors,
// and reads the warm time of `cargo test -p engine-server` in the handover log. The DMX values of the frame mixer and the Why view that the UI shows
// are in `cue-record.spec.ts`, `priority.spec.ts`, `solo-release.spec.ts` and `why-view.spec.ts`.

const CRATES = "crates";
const LIB = "crates/engine-server/src/lib.rs";
const EXAMPLE = "crates/engine-server/examples/send_to_frame.rs";

/** A number that the history table gives by hand: the size of a revision (256 KiB), of the history (64 MiB), or a count of 255 or 256 revisions. */
const historySize = (text: string) => text.match(/\b(?:262_?144|67_?108_?864)\b|(?:usize|u\d+)\s*=\s*25[56]\s*;/)?.[0];

/** A command number as a number: a tuple in an assert with a number beside a name, for example `(1, first)` or `(output, first, 1)`. */
const commandNumber = (text: string) =>
  [...text.matchAll(/assert(?:_eq|_ne)?!\(([\s\S]*?)\);/g)]
    .flatMap((assert) => assert[1].match(/\((?:\s*(?:[a-z_]\w*|\d[\d_]*)\s*,){1,3}\s*(?:[a-z_]\w*|\d[\d_]*)\s*\)/g) ?? [])
    .find((tuple) => {
      const parts = tuple.slice(1, -1).split(",").map((part) => part.trim());
      return parts.some((part) => /^\d/.test(part)) && parts.some((part) => /^[a-z_]/.test(part));
    });

/** A count of queue places as a number (QUEUE-DELTA): `QUEUE`, or 226, 227 or 256. */
const queueCount = (text: string) => text.match(/\bQUEUE\b|\b(?:226|227|256)\b/)?.[0];

/** The 11 unit tests: the name, the file that has it now, and the delta rule that its successor must keep, with what the rule finds. */
const UNIT_TESTS: { name: string; from: string; fixed?: (text: string) => string | undefined; found?: string }[] = [
  { name: "a_picture_joins_the_looks_and_holds_of_its_own_snapshot_when_revision_b_overtakes_it", from: LIB },
  { name: "a_press_pays_for_its_moment_as_the_history_table_says", from: LIB, fixed: historySize, found: "gives a size of the history by hand" },
  { name: "a_press_behind_an_edit_turn_is_in_the_very_next_frame", from: LIB },
  { name: "a_save_that_waits_for_the_show_writer_holds_no_turn", from: LIB },
  { name: "an_output_edit_that_waits_for_a_cutover_holds_no_turn", from: LIB },
  { name: "an_ended_grab_leaves_the_spare_for_release_all", from: LIB, fixed: historySize, found: "gives a size of the history by hand" },
  { name: "a_stalled_reader_holds_at_most_the_history_of_hold_presses_on_all_16384_lights", from: LIB, fixed: historySize, found: "gives a size of the history by hand" },
  { name: "scorecard_stamps_the_admission_and_the_device_handoff", from: "crates/engine/src/tick/tests.rs", fixed: commandNumber, found: "gives a command number as a number, not from the commands that it sent" },
  { name: "an_unwound_tick_closes_clients_and_exits_without_replacing_the_last_frame", from: "crates/engine-server/src/main.rs" },
  { name: "a_burst_at_the_limit_fills_one_wake_with_manual_sends_and_thirty_swaps", from: EXAMPLE, fixed: queueCount, found: "counts queue places" },
  { name: "measured_rigs_patch_all_the_pixels_and_run_the_expected_roots", from: EXAMPLE },
];

/**
 * The text of one Rust test: its doc comment, its attributes and its body, with the definitions of the constants of its file that it uses.
 * The doc comment starts after the blank line before the test. The body ends at the first closing brace at the indent of the `fn`.
 */
const textOf = (source: string, name: string): string => {
  const at = source.search(new RegExp(`\\bfn ${name}\\(`));
  if (at < 0) return "";
  const indent = source.slice(source.lastIndexOf("\n", at) + 1, at).match(/^\s*/)?.[0] ?? "";
  const body = source.slice(source.lastIndexOf("\n\n", at) + 2, source.indexOf(`\n${indent}}\n`, at) + indent.length + 3);
  const constants = [...source.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?const\s+([A-Z][A-Z0-9_]*)\b[^;]*;/gm)].filter((found) => new RegExp(`\\b${found[1]}\\b`).test(body));
  return [body, ...constants.map((found) => found[0])].join("\n");
};

/** The record of the item in `DECISIONS.md`: the line "Repaired by PUBLIC-API-TESTS", and the lines below it with a larger indent. */
const recordOf = (decisions: string): string[] => {
  const lines = decisions.split("\n");
  const at = lines.findIndex((line) => line.includes("Repaired by PUBLIC-API-TESTS"));
  if (at < 0) return [];
  const indent = lines[at].search(/\S/);
  const end = lines.findIndex((line, n) => n > at && line.trim() !== "" && line.search(/\S/) <= indent);
  return lines.slice(at, end < 0 ? undefined : end);
};

/**
 * The successor of a unit test: the module test that a line of the record names together with the unit test. The line names the unit test and the successor
 * in code marks, and the file of the successor under `crates/<crate>/tests/`. The successor is the moved test, or an existing test that covers the unit test.
 */
const successorOf = (record: string[], name: string): { file: string; test: string } | undefined => {
  for (const line of record.filter((text) => text.includes(`\`${name}\``))) {
    const names = [...line.matchAll(/`(\w+)`/g)].map((found) => found[1]);
    for (const file of line.match(/crates\/[\w-]+\/tests\/[\w/-]+\.rs/g) ?? []) {
      const tests = existsSync(file) ? testNames(readFileSync(file, "utf8")) : [];
      const test = names.find((candidate) => tests.includes(candidate));
      if (test) return { file, test };
    }
  }
  return undefined;
};

/** The lines of a section of a plan file: from its heading to the next heading of the same level. */
const sectionOf = (file: string, heading: string): string[] => {
  const lines = readFileSync(file, "utf8").split("\n");
  const at = lines.indexOf(heading);
  if (at < 0) return [];
  const end = lines.findIndex((line, n) => n > at && line.startsWith("## "));
  return lines.slice(at, end < 0 ? undefined : end);
};

/** Runs `cargo test` in a target folder of its own. `cargo test` for `engine-server` replaces the engine program of the browser tests with a program for tests. */
const cargoTest = (args: string[], names: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", ...args, "--", ...names], {
      env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "public-api-tests") },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

test("no unit tests: each of the 11 unit tests is a module test at the public API of its crate or has an existing test that covers it, the successors keep the delta rule and pass, and the handover log has the warm time of cargo test -p engine-server", { tag: ["@PUBLIC-API-TESTS"] }, async () => {
  test.setTimeout(0); // a build with no cache compiles the engine, and no requirement gives a time limit

  // No Rust file outside a folder `tests/` has a test or code that only a unit test compiles. `main.rs` compiles no test file into the program.
  for (const file of rustFiles(CRATES).filter((path) => !/^crates\/[\w-]+\/tests\//.test(path))) {
    const source = readFileSync(file, "utf8");
    expect.soft(testNames(source), `${file} has unit tests`).toEqual([]);
    expect.soft(source.match(/#\[cfg\(test\)\]/)?.[0], `${file} has code that only a unit test compiles`).toBeUndefined();
  }
  // No target of a crate other than its module tests runs as a test: `send_to_frame` and the other examples have no `test = true`.
  for (const crate of readdirSync(CRATES).filter((name) => existsSync(join(CRATES, name, "Cargo.toml")))) {
    expect.soft(readFileSync(join(CRATES, crate, "Cargo.toml"), "utf8").match(/^\s*test\s*=\s*true\b/m)?.[0], `crates/${crate}/Cargo.toml runs a target that is not a module test as a test`).toBeUndefined();
  }

  // `DECISIONS.md` says that the item repaired the finding, and names the successor of each unit test.
  const decisions = readFileSync("DECISIONS.md", "utf8");
  expect.soft(decisions.match(/Open, item PUBLIC-API-TESTS/)?.[0], "DECISIONS.md still lists PUBLIC-API-TESTS as open").toBeUndefined();
  const record = recordOf(decisions);
  expect.soft(record, "DECISIONS.md says that PUBLIC-API-TESTS repaired the finding: a line with \"Repaired by PUBLIC-API-TESTS\"").not.toEqual([]);

  const runs = new Map<string, { args: string[]; names: string[] }>();
  for (const { name, from, fixed, found } of UNIT_TESTS) {
    const successor = successorOf(record, name);
    expect
      .soft(successor, `the record of PUBLIC-API-TESTS in DECISIONS.md has a line with \`${name}\` (now in ${from}), the file of its successor under crates/<crate>/tests/, and the name of the successor test function in code marks`)
      .toBeDefined();
    if (!successor) continue;
    // The successor keeps the delta rule: it checks the change that its action causes, not a fixed number.
    if (fixed) expect.soft(fixed(textOf(readFileSync(successor.file, "utf8"), successor.test)), `${successor.file}: ${successor.test}, the successor of ${name}, ${found}`).toBeUndefined();
    const args = targetArgs(successor.file) ?? [];
    const run = runs.get(args.join(" ")) ?? { args, names: [] };
    if (!run.names.includes(successor.test)) run.names.push(successor.test);
    runs.set(args.join(" "), run);
  }

  // The handover log has the warm time of `cargo test -p engine-server`, a new measurement beside the scout baseline of 199.40 s. Older entries move to `PLAN-HISTORY.md`.
  const log = [...sectionOf("PLAN.md", "## 5. Handover log"), ...sectionOf("PLAN-HISTORY.md", "## Handover log, older entries")];
  const times = log
    .filter((line) => line.includes("cargo test -p engine-server") && /\bwarm\b/i.test(line))
    .flatMap((line) => [...line.matchAll(/\b(\d+(?:\.\d+)?)\s*s\b/g)].map((time) => time[1]))
    .filter((time) => time !== "199.40");
  expect.soft(times, "a line of the handover log in PLAN.md gives the warm time of `cargo test -p engine-server` in seconds").not.toEqual([]);

  // Each successor ran in the target that compiles its file and passed, and no other test of the run failed.
  for (const { args, names } of runs.values()) {
    const run = await cargoTest(args, names);
    for (const name of names) expect.soft(run.out, `the module test ${name} of ${args.join(" ")}`).toMatch(new RegExp(`^test (?:\\S*::)?${name} \\.\\.\\. ok$`, "m"));
    expect.soft(run.out, `the result of ${args.join(" ")}`).toMatch(/^test result: ok\. [1-9]\d* passed; 0 failed;/m);
    expect.soft(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);
  }
});
