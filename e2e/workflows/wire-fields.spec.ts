import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../engine";

// WIRE-FIELDS (FR2.2 options DP2.2, FR9 playback DP9.1, FR10 monitoring DP10): a Rust test that reads the picture of the engine checks the fields that its action changes.
// A new field of `FixtureOptions` or of `Play` must not break it. The picture has no UI path in a Rust test: the test reads the JSON that the engine sends on the wire.
// So this test reads the 5 engine tests that compared a whole object, checks that no field of the other kind is left in them, checks the record in `DECISIONS.md`,
// and runs the 7 engine tests. The DMX values that the UI sets for the options and the plays are in `fixture-options.spec.ts`, `patch-and-program.spec.ts` and `priority.spec.ts`.

const TESTS = "crates/engine-server/tests";
/** The 3 files that patch a fixture. The action adds a row to the patch: it changes no field of the options of the fixture. */
const OPTIONS_FILES = ["patch.rs", "patch/hero_beams.rs", "scenarios/wire/pixels.rs"];
/** A key of the options of a fixture in a JSON literal: the key `options`, and the fields that a patch leaves at their default. */
const OPTIONS_KEY = /"(?:options|exclude_grand_master|exclude_blackout|dimmer_curve|maximum_intensity)"/;
/** The 2 files that start a play. The action changes the look, the priority and the state of a play: it changes no `level`, `cue` or `start`. */
const PLAY_FILES = ["saved_cue_at_manual.rs", "scenarios/wire/who_wins_on_the_wire.rs"];
/** A key of a play in a JSON literal that the action leaves at its default, or that hangs on the frame (`start`). */
const PLAY_KEY = /"(?:level|cue|start)"/;

/** The 3 cargo runs: the arguments, and one part of the name of each engine test. A part stays when a test gets a new name. Each part matches one test. */
const RUNS = [
  { args: ["--test", "patch"], names: ["a_patched_par_made_red", "hero_12", "hero_16", "hero_23"] },
  { args: ["--test", "saved_cue_at_manual"], names: ["a_recorded_red_cue"] },
  { args: ["--test", "scenarios"], names: ["a_strip_of_300", "rank_stop_and_release"] },
];

/** Runs `cargo test` in a target folder of its own. `cargo test` for `engine-server` replaces the engine program of the browser tests with a program for tests. */
const cargoTest = (args: string[], names: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", "-p", "engine-server", ...args, "--", ...names], {
      env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "wire-fields") },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

test("the Rust tests check the fields that their action changes: no whole options of a fixture, no whole play, the record in DECISIONS.md, and the 7 engine tests pass", { tag: ["@WIRE-FIELDS"] }, async () => {
  test.setTimeout(0); // a build with no cache compiles the engine, and no requirement gives a time limit

  // A patch test checks the row that the patch adds, and no key of the options of the fixture.
  for (const file of OPTIONS_FILES) {
    const source = readFileSync(join(TESTS, file), "utf8");
    expect.soft(source.match(OPTIONS_KEY)?.[0], `${file} compares the options of a fixture, and a patch changes no option`).toBeUndefined();
  }

  // A play test checks the look, the priority and the state of a play, and no `level`, `cue` or `start`. Its state check stays.
  for (const file of PLAY_FILES) {
    const source = readFileSync(join(TESTS, file), "utf8");
    expect.soft(source.match(PLAY_KEY)?.[0], `${file} compares the level, the cue or the start of a play, and the action changes none of them`).toBeUndefined();
    expect.soft(source.match(/"Playing"/)?.[0], `${file} still checks that a play has the state Playing`).toBeDefined();
  }

  // `DECISIONS.md` says that the item repaired the finding.
  const decisions = readFileSync("DECISIONS.md", "utf8");
  expect.soft(decisions.match(/Open, item WIRE-FIELDS/)?.[0], "DECISIONS.md still lists WIRE-FIELDS as open").toBeUndefined();
  expect.soft(decisions.match(/Repaired by WIRE-FIELDS/)?.[0], "DECISIONS.md says that WIRE-FIELDS repaired the finding").toBeDefined();

  // The 7 engine tests ran and passed, and no other test of the run failed.
  for (const { args, names } of RUNS) {
    const run = await cargoTest(args, names);
    for (const name of names) expect.soft(run.out, `the engine test ${name} of ${args.join(" ")}`).toMatch(new RegExp(`^test \\S*${name}\\S* \\.\\.\\. ok$`, "m"));
    expect.soft(run.out, `the result of ${args.join(" ")}`).toMatch(new RegExp(`^test result: ok\\. ${names.length} passed; 0 failed;`, "m"));
    expect.soft(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);
  }
});
