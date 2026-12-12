import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../engine";

// SHOW-FILE-DELTA (FR11 show file, DP11): a Rust test of the show file checks the change that its action causes, not a fixed number.
// The show file tests have no UI path: they check the text that the file writer makes and the file reader takes. So this test reads the 4 Rust tests that depended on
// a fixed number or on a private field, checks the record in `DECISIONS.md`, and runs the crate. The DMX values of a show that the UI opens again are in `cue-fade.spec.ts`,
// `exec-grid.spec.ts`, `masters.spec.ts` and `priority.spec.ts`.

const FILE_TESTS = "crates/show-file/tests/file.rs";
const ROWS_TESTS = "crates/show-file/tests/rows.rs";
const LIB = "crates/show-file/src/lib.rs";

const READ_BACK = "looks_written_and_read_back_are_the_same_looks";
const BROKEN = "a_file_that_fails_a_check_of_the_commands_is_not_read";
const OUTPUTS = "the_longest_outputs_fit_beside_a_patch_at_its_most";
const WAVE = "a_wave_with_four_swatches_fits_the_room_of_a_row";

/**
 * The text of one Rust test: its doc comment, its attribute and its body.
 * The doc comment starts after the blank line before the test. The body ends at the first closing brace in column 0.
 */
const textOf = (source: string, name: string): string => {
  const at = source.indexOf(`fn ${name}(`);
  if (at < 0) return "";
  return source.slice(source.lastIndexOf("\n\n", at) + 2, source.indexOf("\n}\n", at) + 2);
};

/** The terms that `LOOKS_ROOM` adds to the rows of the looks: the constants of its definition, except the count of looks and the room of a row. */
const roomTerms = (lib: string): string[] => {
  const start = lib.indexOf("pub const LOOKS_ROOM");
  const definition = start < 0 ? "" : lib.slice(start, lib.indexOf(";", start)).replace("pub const LOOKS_ROOM", "");
  return [...new Set(definition.match(/\b[A-Z][A-Z0-9_]{2,}\b/g) ?? [])].filter((name) => !["LOOKS", "ROW_MOST"].includes(name));
};

/** The public constants of the crate that the code of a test uses, without a comment. */
const publicConstantsIn = (lib: string, test: string): string[] => {
  const code = test.replace(/\/\/.*$/gm, "");
  return [...lib.matchAll(/pub const ([A-Z][A-Z0-9_]*)\b/g)].map((found) => found[1]).filter((name) => new RegExp(`\\b${name}\\b`).test(code));
};

/** Runs `cargo test` for the show file crate in a target folder of its own. It does not replace the engine program of the browser tests. */
const cargoTest = () =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", "-p", "show-file", "--no-fail-fast"], {
      env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "show-file-delta") },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

test("the show file tests check the change and not a fixed number: the looks read back give the same output, the broken place comes from the written text, the room of the outputs and of a row come from constants, the record in DECISIONS.md, and the crate passes", { tag: ["@SHOW-FILE-DELTA"] }, async () => {
  test.setTimeout(0); // a build with no cache compiles the crate, and the test of the longest outputs reads files of 64 MiB: no requirement gives a time limit

  const file = readFileSync(FILE_TESTS, "utf8");
  const rows = readFileSync(ROWS_TESTS, "utf8");
  const lib = readFileSync(LIB, "utf8");

  // The looks read back give the same output. The looks that the writer leaves out because they are the default (the options of a cue stack) are not a difference.
  // So the test compares the plan of each look, and it compares no whole `Looks` value. It keeps the cases: "zero and black" offers 0 to each channel, "a rest" offers none.
  const readBack = textOf(file, READ_BACK);
  expect.soft(readBack, `${FILE_TESTS} has the test ${READ_BACK}`).not.toBe("");
  expect.soft(readBack.match(/assert_(?:eq|ne)!\(\s*(?:read|looks)\s*,\s*(?:read|looks)\b/)?.[0], `${READ_BACK} compares the whole looks read with the whole looks written: their private options differ for the default cue stack options`).toBeUndefined();
  expect.soft(readBack, `${READ_BACK} compares the plan of each look: \`read.plan(look)\` with \`looks.plan(look)\``).toMatch(/\.plan\(/);
  for (const name of ["none", "red", "zero and black", "a rest", "two"]) expect.soft(readBack, `${READ_BACK} keeps the case "${name}"`).toContain(`"${name}"`);

  // The broken place comes from the written text: no number gives a line or a column. The 5 cases and their check stay.
  const broken = textOf(file, BROKEN);
  expect.soft(broken, `${FILE_TESTS} has the test ${BROKEN}`).not.toBe("");
  expect.soft(broken.match(/\b(?:line|column)\s*:\s*\d+/g)?.join(", "), `${BROKEN} gives the line or the column of a broken place as a number`).toBeUndefined();
  expect.soft(broken, `${BROKEN} still checks \`Unopened::Broken\``).toContain("Unopened::Broken");
  for (const name of ["a version key", "not JSON", "a key it does not know", "fixture 0", "a name too long"]) expect.soft(broken, `${BROKEN} keeps the case "${name}"`).toContain(`"${name}"`);

  // The room of the outputs is the constant `OUTPUTS_ROOM`, not its value.
  const outputs = textOf(file, OUTPUTS);
  expect.soft(outputs, `${FILE_TESTS} has the test ${OUTPUTS}`).not.toBe("");
  expect.soft(outputs.match(/\b2154\b/)?.[0], `${OUTPUTS} gives the room of the outputs as the number 2154`).toBeUndefined();
  expect.soft(outputs, `${OUTPUTS} takes the room of the outputs from \`show_file::OUTPUTS_ROOM\``).toMatch(/show_file::OUTPUTS_ROOM\b/);
  expect.soft(outputs, `${OUTPUTS} still checks the reserved room: \`show_file::LIMIT.most\``).toContain("show_file::LIMIT.most");

  // The room of a row is `LOOKS_ROOM` less the sum of all other rooms. `LOOKS_ROOM` adds one sum, and the test subtracts that sum.
  // A test that subtracts each room by name breaks, or goes wrong without an error, when a room is new: the Default Fade out and the layouts were not in the list.
  const wave = textOf(rows, WAVE);
  expect.soft(wave, `${ROWS_TESTS} has the test ${WAVE}`).not.toBe("");
  expect.soft(wave, `${WAVE} takes the room of a row from \`show_file::LOOKS_ROOM\``).toMatch(/show_file::LOOKS_ROOM\b/);
  const terms = roomTerms(lib);
  expect.soft(terms.length, `${LIB}: LOOKS_ROOM adds ${terms.join(", ")}. It must add one constant, the sum of the rooms that are not rows of looks`).toBe(1);
  const named = publicConstantsIn(lib, wave).filter((name) => name !== "LOOKS_ROOM");
  expect.soft(named, `${WAVE} names ${named.join(", ")}. It must name the one sum of the rooms: ${terms.join(", ")}`).toEqual(terms);
  expect.soft(lib, `${LIB} makes the sum public: \`pub const ${terms[0] ?? ""}\``).toMatch(new RegExp(`pub const ${terms[0] ?? "NO_SUM"}\\b`));
  expect.soft(wave, `${WAVE} still checks the length of the row against the room`).toMatch(/assert!\([^;]*\.len\(\)\s*<=\s*room/);

  // `DECISIONS.md` says that the item repaired the finding.
  const decisions = readFileSync("DECISIONS.md", "utf8");
  expect.soft(decisions.match(/Open, item SHOW-FILE-DELTA/)?.[0], "DECISIONS.md still lists SHOW-FILE-DELTA as open").toBeUndefined();
  expect.soft(decisions.match(/Repaired by SHOW-FILE-DELTA/)?.[0], "DECISIONS.md says that SHOW-FILE-DELTA repaired the finding").toBeDefined();

  // The 4 tests ran and passed, and no other test of the crate failed.
  const run = await cargoTest();
  for (const name of [READ_BACK, BROKEN, OUTPUTS, WAVE]) expect.soft(run.out, `the Rust test ${name}`).toMatch(new RegExp(`^test ${name} \\.\\.\\. ok$`, "m"));
  expect.soft(run.out, "the result of the run").not.toMatch(/^test result: FAILED/m);
  expect(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);
});
