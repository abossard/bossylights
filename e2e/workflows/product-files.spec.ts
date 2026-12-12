import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../engine";
import { rustFiles } from "../rust-tests";

// The rules of the product files. Each rule reads a file of the product: a source file, a manifest or an example. A Rust test gives no such check to the gate,
// because the gate runs a Rust test only when a test file of its target changes. So these tests read the files. They run no `cargo`, and they read no plan file.
// The checks of the test files are in the Rust tests: `crates/engine-server/tests/library.rs`, `crates/engine-server/tests/benchmark.rs` and `crates/show-file/tests/rows.rs`.

const CRATES = "crates";
const SERVER = "crates/engine-server/src/lib.rs";
const EXAMPLE = "crates/engine-server/examples/send_to_frame.rs";
const SHOW_LIB = "crates/show-file/src/lib.rs";
const ROWS_TESTS = "crates/show-file/tests/rows.rs";
const WAVE = "a_wave_with_four_swatches_fits_the_room_of_a_row";

/** The names of the test functions in a Rust source: each `fn` after a `#[test]` or `#[tokio::test]` attribute and the attributes below it. */
const testNames = (source: string): string[] =>
  [...source.matchAll(/#\[(?:tokio::)?test\b[^\]]*\](?:\s*#\[[^\]]*\])*\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g)].map((found) => found[1]);

/** The code of a Rust source with no comment: a comment that names a thing is not the thing. */
const codeOf = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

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
const publicConstantsIn = (lib: string, text: string): string[] => {
  const code = text.replace(/\/\/.*$/gm, "");
  return [...lib.matchAll(/pub const ([A-Z][A-Z0-9_]*)\b/g)].map((found) => found[1]).filter((name) => new RegExp(`\\b${name}\\b`).test(code));
};

test("no unit tests: no Rust file outside a folder tests/ has a unit test or code that only a unit test compiles, and no target but a module test runs as a test", { tag: ["@PUBLIC-API-TESTS"] }, () => {
  // A Rust test is a module test at the public API of its crate, in the folder `tests/` of the crate.
  const sources = rustFiles(CRATES).filter((path) => !/^crates\/[\w-]+\/tests\//.test(path));
  expect(sources.length, "the crates have source files").toBeGreaterThan(0);
  for (const file of sources) {
    const source = readFileSync(file, "utf8");
    expect.soft(testNames(source), `${file} has unit tests`).toEqual([]);
    expect.soft(source.match(/#\[cfg\(test\)\]/)?.[0], `${file} has code that only a unit test compiles`).toBeUndefined();
  }
  // No target of a crate other than its module tests runs as a test: `send_to_frame` and the other examples have no `test = true`.
  const manifests = readdirSync(CRATES).map((name) => join(CRATES, name, "Cargo.toml")).filter((path) => existsSync(path));
  expect(manifests.length, "the crates have manifests").toBeGreaterThan(0);
  for (const manifest of manifests) {
    expect.soft(readFileSync(manifest, "utf8").match(/^\s*test\s*=\s*true\b/m)?.[0], `${manifest} runs a target that is not a module test as a test`).toBeUndefined();
  }
});

test("`Reading::look` keeps the second picture of the same frame when the finds change", { tag: ["@LIBRARY-SAME-FRAME"] }, () => {
  expect(codeOf(readFileSync(SERVER, "utf8")), `${SERVER} keeps the second picture of the same frame in Reading::look`).toMatch(/Finds::of\([^)]*\)\s*!=\s*\w+\.finds/);
});

test("the burst example gives no count of queue places: from its workload module on, it does not use the limit of the queue, and no word is a count that a person wrote down", { tag: ["@QUEUE-DELTA"] }, () => {
  const source = readFileSync(EXAMPLE, "utf8");
  const workload = source.indexOf("mod workload {");
  expect(workload, `${EXAMPLE} has the module workload`).toBeGreaterThanOrEqual(0);
  expect.soft(source.slice(workload).match(/\bQUEUE\b/)?.[0], "the burst counts queue places as presses and compares the commands with the queue limit").toBeUndefined();
  expect.soft(source.match(/\b(?:226|227|256)\b/)?.[0], "the burst test gives 226, 227 and 256 as numbers").toBeUndefined();
});

test("the room of a row is `LOOKS_ROOM` less one sum: `LOOKS_ROOM` adds one public constant, and the test of the wave names it and no other room", { tag: ["@SHOW-FILE-DELTA"] }, () => {
  // A test that subtracts each room by name breaks, or goes wrong without an error, when a room is new: the Default Fade out and the layouts were not in the list.
  const lib = readFileSync(SHOW_LIB, "utf8");
  const wave = textOf(readFileSync(ROWS_TESTS, "utf8"), WAVE);
  expect(wave, `${ROWS_TESTS} has the test ${WAVE}`).not.toBe("");
  const terms = roomTerms(lib);
  expect.soft(terms.length, `${SHOW_LIB}: LOOKS_ROOM adds ${terms.join(", ")}. It must add one constant, the sum of the rooms that are not rows of looks`).toBe(1);
  const named = publicConstantsIn(lib, wave).filter((name) => name !== "LOOKS_ROOM");
  expect.soft(named, `${WAVE} names ${named.join(", ")}. It must name the one sum of the rooms: ${terms.join(", ")}`).toEqual(terms);
  expect.soft(lib, `${SHOW_LIB} makes the sum public: \`pub const ${terms[0] ?? ""}\``).toMatch(new RegExp(`pub const ${terms[0] ?? "NO_SUM"}\\b`));
});
