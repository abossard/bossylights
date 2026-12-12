import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../engine";
import { moduleTestArgs } from "../rust-tests";

// QUEUE-DELTA (FR1 output, DP1 pipeline, DP4.4 queue budget): a Rust test checks the change that its action causes, not a count of queue places or commands.
// The queue of commands has no UI path: the room that is left depends on the commands that wait. So this test reads the 4 engine tests that counted places,
// checks that no fixed count is left in them, checks that the assessment is in `DECISIONS.md`, and runs the 4 engine tests.
// The DMX values of an output that the UI sets are in `output-setup.spec.ts`.

const CRATES = "crates";
/** The 4 engine tests that counted places or commands: the crate path of the file, the pattern of a fixed count, and what the pattern finds. */
const FIXED_COUNTS = [
  { file: "engine/tests/routes.rs", from: "", count: /\bQUEUE\b/, found: "the loop `2..QUEUE` and the comment `QUEUE - 1` count queue places" },
  {
    file: "engine-server/tests/scenarios/wire/show_outputs.rs",
    from: "",
    count: /\b[1-9]\d*\s*\+\s*outputs|len\(\)[^;\n]*\+\s*[1-9]/,
    found: "`3 + outputs.len()` counts the commands that a show open takes",
  },
  { file: "engine-server/examples/send_to_frame.rs", from: "mod workload {", count: /\bQUEUE\b/, found: "the burst counts `QUEUE - waves` presses and compares the commands with `QUEUE`" },
  { file: "engine-server/examples/send_to_frame.rs", from: "", count: /\b(?:226|227|256)\b/, found: "the burst test gives 226, 227 and 256 as numbers" },
  { file: "engine-server/tests/scenarios/wire/health_on_the_wire.rs", from: "", count: /API_VERSION\s*(?:,|==)\s*\d+/, found: "the test gives the API version as a number" },
];

/** The files with a finding that the assessment must name: the files of this item, and the files that the items WIRE-FIELDS, SHOW-FILE-DELTA and PUBLIC-API-TESTS repair. */
const FINDINGS = [
  // fixed counts of queue places, commands or versions
  "engine/tests/routes.rs",
  "engine-server/tests/scenarios/wire/show_outputs.rs",
  "engine-server/examples/send_to_frame.rs",
  "engine-server/tests/scenarios/wire/health_on_the_wire.rs",
  "engine/tests/stalled_free_thread_bounds.rs",
  // whole JSON objects (WIRE-FIELDS)
  "engine-server/tests/patch.rs",
  "engine-server/tests/patch/hero_beams.rs",
  "engine-server/tests/scenarios/wire/pixels.rs",
  "engine-server/tests/saved_cue_at_manual.rs",
  "engine-server/tests/scenarios/wire/who_wins_on_the_wire.rs",
  // the show file (SHOW-FILE-DELTA)
  "show-file/tests/file.rs",
  "show-file/tests/rows.rs",
  // unit tests (PUBLIC-API-TESTS)
  "engine-server/src/lib.rs",
  "engine/src/tick/tests.rs",
  "engine-server/src/main.rs",
];

/**
 * The 4 engine tests: the cargo arguments, and one part of the name of each test. The part stays when a test gets a new name.
 * The burst test is a module test since PUBLIC-API-TESTS: its cargo arguments come from the file under `tests/` that has it.
 */
const ENGINE_TESTS: { args: string[] | undefined; names: string[] }[] = [
  { args: ["-p", "engine", "--features", "test-support", "--test", "routes"], names: ["a_grab_update_can_fill_the_last_place"] },
  { args: ["-p", "engine-server", "--test", "scenarios"], names: ["a_show_opens_its_outputs_whole_or_not_at_all", "a_fresh_engine_has_no_health"] },
  { args: moduleTestArgs("a_burst_at_the_limit"), names: ["a_burst_at_the_limit"] },
];

/** Each Rust file under `dir`. */
const rustFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "target" ? [] : rustFiles(path);
    return entry.name.endsWith(".rs") ? [path] : [];
  });

/** The crates that have a Rust test. */
const cratesWithTests = (): string[] => [
  ...new Set(
    rustFiles(CRATES)
      .filter((path) => /#\[(?:tokio::)?test\b/.test(readFileSync(path, "utf8")))
      .map((path) => path.split("/")[1]),
  ),
];

/** The assessment: the lines below the rule that one test checks the change, until the next line in column 0. */
const assessment = (decisions: string): string => {
  const lines = decisions.split("\n");
  const rule = lines.findIndex((line) => line.startsWith("- A test checks the true change that the action must cause"));
  if (rule < 0) return "";
  const end = lines.findIndex((line, at) => at > rule && /^\S/.test(line));
  return lines.slice(rule + 1, end < 0 ? undefined : end).join("\n");
};

/** Runs `cargo test` in a target folder of its own. `cargo test` for `engine-server` replaces the engine program of the browser tests with a program for tests. */
const cargoTest = (args: string[], names: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", ...args, "--", ...names], {
      env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "queue-delta") },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

test("the Rust tests check the change and not a count: no fixed count of places, commands or versions, the assessment in DECISIONS.md, and the 4 engine tests pass", { tag: ["@QUEUE-DELTA", "@PUBLIC-API-TESTS"] }, async () => {
  test.setTimeout(0); // a build with no cache compiles the engine, and no requirement gives a time limit

  // No test of the 4 files has a fixed count.
  for (const { file, from, count, found } of FIXED_COUNTS) {
    const source = readFileSync(join(CRATES, file), "utf8");
    const text = from ? source.slice(source.indexOf(from)) : source;
    expect.soft(text.match(count)?.[0], `${file}: ${found}`).toBeUndefined();
  }

  // The assessment is below the rule in `DECISIONS.md`. It names each crate that has a Rust test, and each file that has a finding.
  const text = assessment(readFileSync("DECISIONS.md", "utf8"));
  expect.soft(text, "DECISIONS.md has the assessment of the Rust tests as indented lines directly below the rule on the change of a test").toMatch(/\S/);
  for (const crate of cratesWithTests()) {
    // A crate has its name in code marks (`rig`) or in a path (`rig/tests/`): "rig" in a plain sentence is not the crate.
    expect.soft(text, `the assessment names the crate ${crate}`).toMatch(new RegExp(`(?<![\\w-])${crate}(?=[/\`])`));
  }
  for (const file of FINDINGS) expect.soft(text, `the assessment names the file ${file}`).toContain(file);

  // The 4 engine tests ran and passed, and no other test of the run failed.
  for (const { args, names } of ENGINE_TESTS) {
    expect.soft(args, `a module test in a folder tests/ of a crate has the engine test ${names.join(", ")}`).toBeDefined();
    if (!args) continue;
    const run = await cargoTest(args, names);
    for (const name of names) expect.soft(run.out, `the engine test ${name} of ${args.join(" ")}`).toMatch(new RegExp(`^test \\S*${name}\\S* \\.\\.\\. ok$`, "m"));
    expect.soft(run.out, `the result of ${args.join(" ")}`).toMatch(/^test result: ok\. [1-9]\d* passed; 0 failed;/m);
    expect.soft(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);
  }
});
