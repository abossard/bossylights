import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { expect, test } from "../engine";
import { rustFiles } from "../rust-tests";
import { CRATES as LAYERS, sourceViolations as sourceRule } from "../../scripts/layers.mjs";

// The rules of the product files. Each rule reads a file of the product: a source file, a manifest or an example. A Rust test gives no such check to the gate,
// because the gate runs a Rust test only when a test file of its target changes. So these tests read the files. They run no `cargo`, and they read no plan file.
// The checks of the test files are in the Rust tests: `crates/engine-server/tests/library.rs`, `crates/engine-server/tests/benchmark.rs` and `crates/show-file/tests/rows.rs`.

const CRATES = "crates";
const SERVER = "crates/engine-server/src/lib.rs";
const EXAMPLE = "crates/engine-server/examples/send_to_frame.rs";
const SHOW_LIB = "crates/show-file/src/lib.rs";
const ROWS_TESTS = "crates/show-file/tests/rows.rs";
const SERVER_SRC = "crates/engine-server/src";
const SERVER_MANIFEST = "crates/engine-server/Cargo.toml";
const ROW_TEST = "a_cue_with_each_value_and_a_note_fits_the_room_of_a_row";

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

/** The paths that the tree of a `use` names, one for each leaf: `a::{b, c::d as e}` gives `a::b` and `a::c::d`. A `self` leaf gives its module. */
const leaves = (tree: string, prefix = ""): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at <= tree.length; at++) {
    if (tree[at] === "{") depth++;
    else if (tree[at] === "}") depth--;
    else if (at === tree.length || (tree[at] === "," && depth === 0)) {
      parts.push(tree.slice(start, at));
      start = at + 1;
    }
  }
  return parts.flatMap((part) => {
    const brace = part.indexOf("{");
    if (brace >= 0) return leaves(part.slice(brace + 1, part.lastIndexOf("}")), prefix + part.slice(0, brace).replace(/\s/g, ""));
    const name = part.replace(/\s+as\s+\w+\s*$/, "").replace(/\s/g, "");
    return name === "" ? [] : [(prefix + name).replace(/::self$/, "")];
  });
};

/** The paths of the other crates of the workspace that a Rust source names, from its `use` statements and from its written paths. The source has no comment. */
const pathsOf = (code: string, crates: Set<string>): string[] => {
  const used = [...code.matchAll(/^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s+([^;]+);/gm)].flatMap((found) => leaves(found[1]));
  const written = [...code.replace(/^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s+[^;]+;/gm, "").matchAll(/(?<![:\w])(\w+)((?:::\w+)+)/g)].map((found) => found[0]);
  return [...used, ...written].filter((path) => crates.has(path.split("::")[0]));
};

/**
 * The text of one Rust test: its doc comment, its attribute and its body.
 * The doc comment starts after the blank line before the test. The body ends at the first closing brace in column 0.
 */
const textOf = (source: string, name: string): string => {
  const at = source.indexOf(`fn ${name}(`);
  if (at < 0) return "";
  return source.slice(source.lastIndexOf("\n\n", at) + 2, source.indexOf("\n}\n", at) + 2);
};

/** The terms that `CUES_ROOM` adds to the rows of the cues: the constants of its definition, except the count of cues and the room of a row. */
const roomTerms = (lib: string): string[] => {
  const start = lib.indexOf("pub const CUES_ROOM");
  const definition = start < 0 ? "" : lib.slice(start, lib.indexOf(";", start)).replace("pub const CUES_ROOM", "");
  return [...new Set(definition.match(/\b[A-Z][A-Z0-9_]{2,}\b/g) ?? [])].filter((name) => !["CUES", "ROW_MOST"].includes(name));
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

test("the room of a row is `CUES_ROOM` less one sum: `CUES_ROOM` adds one public constant, and the test of a cue row names it and no other room", { tag: ["@SHOW-FILE-DELTA"] }, () => {
  // A test that subtracts each room by name breaks, or goes wrong without an error, when a room is new: the Default Fade out and the layouts were not in the list.
  const lib = readFileSync(SHOW_LIB, "utf8");
  const row = textOf(readFileSync(ROWS_TESTS, "utf8"), ROW_TEST);
  expect(row, `${ROWS_TESTS} has the test ${ROW_TEST}`).not.toBe("");
  const terms = roomTerms(lib);
  expect.soft(terms.length, `${SHOW_LIB}: CUES_ROOM adds ${terms.join(", ")}. It must add one constant, the sum of the rooms that are not rows of cues`).toBe(1);
  const named = publicConstantsIn(lib, row).filter((name) => name !== "CUES_ROOM");
  expect.soft(named, `${ROW_TEST} names ${named.join(", ")}. It must name the one sum of the rooms: ${terms.join(", ")}`).toEqual(terms);
  expect.soft(lib, `${SHOW_LIB} makes the sum public: \`pub const ${terms[0] ?? ""}\``).toMatch(new RegExp(`pub const ${terms[0] ?? "NO_SUM"}\\b`));
});

test("the `src` files of `engine-server` name each item at the crate that defines it, and `cue-stacks` is a direct dependency of `engine-server`", { tag: ["@ONE-PATH-USERS"] }, () => {
  // A crate that only re-exports an item (`pub use`) does not define it: no `pub struct`, `pub fn`, `pub const` or `pub mod` of that name is in its source.
  const folders = readdirSync(CRATES).filter((name) => existsSync(join(CRATES, name, "Cargo.toml")) && name !== "engine-server");
  const crates = new Set(folders.map((name) => name.replaceAll("-", "_")));
  const sources = new Map(folders.map((name) => [name.replaceAll("-", "_"), rustFiles(join(CRATES, name, "src")).map((path) => codeOf(readFileSync(path, "utf8"))).join("\n")]));
  const defines = (crate: string, name: string) => new RegExp(`\\bpub(?:\\([^)]*\\))?\\s+(?:(?:const|async|unsafe)\\s+)*(?:struct|enum|trait|type|const|static|fn|union|mod|macro_rules!?)\\s+${name}\\b`).test(sources.get(crate) ?? "");
  const definers = (name: string) => [...crates].filter((crate) => defines(crate, name)).join(", ") || "no crate";
  const files = rustFiles(SERVER_SRC);
  expect(files.length, `${SERVER_SRC} has source files`).toBeGreaterThan(0);

  const wrong: string[] = [];
  for (const file of files) {
    for (const path of new Set(pathsOf(codeOf(readFileSync(file, "utf8")), crates))) {
      const [crate, ...names] = path.split("::");
      if (names.includes("*")) {
        wrong.push(`${file}: \`${path}\` is a glob, so it does not name each item`);
        continue;
      }
      // Check each name up to the first type or constant: a module or a function must be in the crate, and so must the type below the module.
      for (const name of names) {
        if (!defines(crate, name)) {
          wrong.push(`${file}: \`${path}\` names \`${name}\` at \`${crate}\`, which does not define it (defined in: ${definers(name)})`);
          break;
        }
        if (/^[A-Z]/.test(name)) break;
      }
    }
  }
  expect.soft(wrong, "each path in the `src` files of `engine-server` names the crate that defines the item").toEqual([]);

  const manifest = readFileSync(SERVER_MANIFEST, "utf8");
  const dependencies = manifest.split(/^\[dependencies\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "";
  expect.soft(dependencies, `${SERVER_MANIFEST} lists \`cue-stacks\` under [dependencies]`).toMatch(/^cue-stacks\s*=/m);
});

const SHELL = "shell";
const SCRIPTS = "scripts";
const CHECK_LAYERS = "scripts/check-layers.mjs";
const LAYERS_TESTS = "scripts/layers.test.mjs";
/** The 4 files that give an item of another crate a second path with `pub use`. Each keeps a private `use` line with only the names that its crate needs. */
const REEXPORTERS = ["crates/engine/src/lib.rs", "crates/outputs/src/lib.rs", "crates/rt-thread/src/lib.rs", "crates/rig/src/channels.rs"];
const USE_STATEMENT = /^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s+[^;]+;/gm;

/** The workspace crates: the name of each crate in a Rust path, and the folder that holds its `src` and its `examples`. */
const workspaceFolders = (): Map<string, string> =>
  new Map([
    ...readdirSync(CRATES).filter((name) => existsSync(join(CRATES, name, "Cargo.toml"))).map((name): [string, string] => [name.replaceAll("-", "_"), join(CRATES, name)]),
    [SHELL, SHELL] as [string, string],
  ]);

/** The code of each Rust file of a folder, with no comment. A folder that does not exist has no file. */
const codeUnder = (folder: string): { path: string; code: string }[] =>
  existsSync(folder) ? rustFiles(folder).map((path) => ({ path, code: codeOf(readFileSync(path, "utf8")) })) : [];

test(
  "no crate gives an item of another workspace crate a second path with `pub use`: the 4 crates that did keep a private `use` line with only the names that they need, and each example names each item at the crate that defines it",
  { tag: ["@ONE-PATH-RULE"] },
  () => {
    const workspace = workspaceFolders();
    const sources = new Map([...workspace].map(([crate, folder]) => [crate, codeUnder(join(folder, "src"))]));
    expect(sources.get("engine")?.length, "the crate `engine` has source files").toBeGreaterThan(0);

    // No `pub use` of another workspace crate in any `src` file. `pub(crate) use` and `pub use` of a module of the same crate stay.
    const reexports: string[] = [];
    for (const [crate, files] of sources) {
      for (const { path, code } of files) {
        for (const found of code.matchAll(/^[ \t]*pub\s+use\s+(?:::)?(\w+)::/gm)) {
          if (found[1] !== crate && workspace.has(found[1])) reexports.push(`${path}: \`pub use ${found[1]}::\` gives an item of \`${found[1]}\` a second path`);
        }
      }
    }
    expect.soft(reexports, "no `src` file has a `pub use` of another workspace crate").toEqual([]);

    // The 4 files keep a private `use` line for each name that their crate needs, and no name more: a name that no code of the crate uses is not imported.
    const unused: string[] = [];
    for (const file of REEXPORTERS) {
      const crate = file.split("/")[1].replaceAll("-", "_");
      const files = sources.get(crate) ?? [];
      const own = files.find(({ path }) => path === file);
      expect(own, `${file} is a source file of \`${crate}\``).toBeDefined();
      const body = files.map(({ code }) => code.replace(USE_STATEMENT, "")).join("\n");
      const imported = [...(own?.code ?? "").matchAll(/^[ \t]*use\s+([^;]+);/gm)].flatMap((found) => leaves(found[1])).filter((path) => path.split("::")[0] !== crate && workspace.has(path.split("::")[0]));
      expect.soft(imported.length, `${file} imports items of other workspace crates with a private \`use\` line`).toBeGreaterThan(0);
      for (const path of imported) {
        const name = path.split("::").pop() ?? path;
        if (!new RegExp(`\\b${name}\\b`).test(body)) unused.push(`${file}: \`use ${path}\` imports \`${name}\`, which no code of \`${crate}\` uses`);
      }
    }
    expect.soft(unused, "each name of a private `use` line is a name that the crate needs").toEqual([]);

    // Each example names each item at the crate that defines it: a crate that has no `pub struct`, `pub fn`, `pub const` or `pub mod` of the name does not define it.
    // A macro can define the item: `bounded!(Percent(u8, "u8"), 0, 100)`.
    const defines = (crate: string, name: string) =>
      new RegExp(
        `\\bpub(?:\\([^)]*\\))?\\s+(?:(?:const|async|unsafe)\\s+)*(?:struct|enum|trait|type|const|static|fn|union|mod|macro_rules!?)\\s+${name}\\b|\\b\\w+!\\(\\s*${name}\\(`,
      ).test((sources.get(crate) ?? []).map(({ code }) => code).join("\n"));
    const crates = new Set(workspace.keys());
    const examples = [...workspace].flatMap(([crate, folder]) => codeUnder(join(folder, "examples")).map((file) => ({ crate, ...file })));
    expect(examples.length, "the crates have example files").toBeGreaterThan(0);
    const wrong: string[] = [];
    for (const { crate: own, path: file, code } of examples) {
      for (const path of new Set(pathsOf(code, crates))) {
        const [crate, ...names] = path.split("::");
        // A module of the example with the name of a crate, for example `mod rig;`, is not the crate.
        if (crate === own || new RegExp(`^[ \\t]*(?:pub\\s+)?mod\\s+${crate}\\b`, "m").test(code)) continue;
        for (const name of names) {
          if (name === "*") {
            wrong.push(`${file}: \`${path}\` is a glob, so it does not name each item`);
            break;
          }
          if (!defines(crate, name)) {
            wrong.push(`${file}: \`${path}\` names \`${name}\` at \`${crate}\`, which does not define it`);
            break;
          }
          if (/^[A-Z]/.test(name)) break;
        }
      }
    }
    expect.soft(wrong, "each path in the examples names the crate that defines the item").toEqual([]);
  },
);

test(
  "the check of the layers refuses a `pub use` of another workspace crate and permits `pub(crate) use`, `check-layers` gives it the workspace crates, and the tests of the tools pass",
  { tag: ["@ONE-PATH-RULE"] },
  () => {
    const crates = Object.keys(LAYERS);
    const rule = sourceRule as (name: string, kind: string, source: string, crates: string[]) => string[];
    const kinds = LAYERS as Record<string, { kind: string }>;
    // One row for each source: the crate that has it and the crates that its violations name. A violation names a crate once.
    const cases: [string, string, string, string[]][] = [
      ["engine", "tick", "pub use engine_core::Command;", ["engine-core"]],
      ["engine", "tick", "pub use engine_core::{\n    Command, Refusal,\n};", ["engine-core"]],
      ["rig", "calc", "#![no_std]\npub use engine_core::Field;\npub use fixture_library::Fixture;", ["engine-core", "fixture-library"]],
      ["engine", "tick", "pub use outputs::Device;", ["outputs"]],
      ["engine", "tick", "pub(crate) use engine_core::Watch;\nuse engine_core::Command;", []],
      ["engine", "tick", "mod front;\npub use front::Sender;", []],
      ["engine", "tick", "// pub use engine_core::Command;", []],
      ["engine-server", "action", "pub use serde::Serialize;", []],
    ];
    for (const [name, kind, source, named] of cases) {
      const found = rule(name, kind, source, crates);
      expect.soft(found, `${name}: ${JSON.stringify(source)} has ${named.length} violation(s)`).toHaveLength(named.length);
      expect.soft(
        named.map((crate) => found.filter((violation) => violation.includes(crate)).length),
        `${name}: ${JSON.stringify(source)} names each of ${named.join(", ") || "no crate"} once`,
      ).toEqual(named.map(() => 1));
    }

    // The source of each workspace crate, as `check-layers` reads it, has no violation of the rule.
    const workspace = workspaceFolders();
    for (const [crate, folder] of workspace) {
      const name = crate.replaceAll("_", "-");
      const source = codeUnder(join(folder, "src")).map(({ code }) => code).join("\n");
      expect.soft(rule(name, kinds[name]?.kind ?? "action", source, crates), `${name} breaks no rule of the layers`).toEqual([]);
    }

    // The script gives the rule the names of the workspace crates: with no names, the rule has no effect.
    expect.soft(codeOf(readFileSync(CHECK_LAYERS, "utf8")), `${CHECK_LAYERS} gives \`sourceViolations\` a fourth argument, the crates`).toMatch(
      /sourceViolations\(\s*[\w.]+\s*,\s*[\w.]+\s*,\s*[\w.]+\s*,\s*[^)\s]/,
    );
    const toolTests = readFileSync(LAYERS_TESTS, "utf8");
    expect.soft(toolTests, `${LAYERS_TESTS} has a case of a \`pub use\` of another crate`).toMatch(/pub use \w+::/);
    expect.soft(toolTests, `${LAYERS_TESTS} has a case of a \`pub(crate) use\` that stays permitted`).toMatch(/pub\(crate\) use \w+::/);

    // `npm run test:tools` passes: each `*.test.mjs` file of the scripts runs with the test runner of Node.
    const files = readdirSync(SCRIPTS).filter((name) => name.endsWith(".test.mjs")).map((name) => join(SCRIPTS, name));
    expect(files, "the scripts have tests").toContain(LAYERS_TESTS);
    const run = spawnSync(process.execPath, ["--test", ...files], { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });
    expect.soft(run.status, `the tests of the tools fail:\n${run.stdout.split("\n").filter((line) => /^\s*not ok|^# (?:fail|pass)/.test(line)).join("\n")}`).toBe(0);
  },
);

const WIRE = "crates/wire";
/** The macros of `alloc` and the types of `alloc` that code with no `std` has to import: a name here that code uses needs a path that starts with `alloc::`. */
const ALLOC_TYPES = ["Vec", "String", "Box", "BTreeMap", "BTreeSet", "ToString"];
const ALLOC_MACROS = ["vec", "format"];

/** The names under the table `[dependencies]` of a manifest. */
const dependenciesOf = (manifest: string): string[] =>
  [...(manifest.split(/^\[dependencies\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "").matchAll(/^([\w-]+)\s*=/gm)].map((found) => found[1]);

test(
  "`controls.rs` and its function `function` are in `wire`, not in `engine-server`: `wire` has no `std` and imports from `alloc`, `rig` is a direct dependency of `wire` in its manifest and in the layers, `wire` stays a calculation crate, and no crate loops back to another",
  { tag: ["@CONTROLS-WIRE"] },
  () => {
    const server = codeUnder(SERVER_SRC);
    const wire = codeUnder(join(WIRE, "src"));
    expect(server.length, `${SERVER_SRC} has source files`).toBeGreaterThan(0);
    expect(wire.length, `${WIRE}/src has source files`).toBeGreaterThan(0);

    // The file is gone from `engine-server`, with no module for it and no function of it. The Rust tests of the 10 `Controls` cases and of `Fixture` stay at the edge of the server.
    const lib = server.find(({ path }) => path === SERVER)?.code ?? "";
    expect.soft(existsSync("crates/engine-server/src/controls.rs"), "crates/engine-server/src/controls.rs is moved to `wire`").toBe(false);
    expect.soft(lib, `${SERVER} declares no module \`controls\``).not.toMatch(/^[ \t]*(?:pub(?:\([^)]*\))?\s+)?mod\s+controls\b/m);
    for (const name of ["function", "cells", "lowered_fixture"]) {
      const definition = new RegExp(`\\bfn\\s+${name}\\b`);
      expect.soft(server.filter(({ code }) => definition.test(code)).map(({ path }) => path), `\`fn ${name}\` is not in the source of engine-server`).toEqual([]);
      expect.soft(wire.filter(({ code }) => definition.test(code)).length, `\`fn ${name}\` is in the source of wire`).toBe(1);
    }

    // `wire` has no `std`: the build with `no_std` is the build of the product, and the tests of `wire` turn `std` on, so a missing import shows only here.
    const wireCode = wire.map(({ code }) => code).join("\n");
    const crates = Object.keys(LAYERS);
    const rule = sourceRule as (name: string, kind: string, source: string, crates: string[]) => string[];
    expect.soft(rule("wire", "calc", wireCode, crates), "wire has no std and re-exports no crate").toEqual([]);
    for (const { path, code } of wire) {
      expect.soft(code.match(/\bstd::/)?.[0], `${path} uses \`std::\`: use \`alloc::\` or \`core::\``).toBeUndefined();
      const body = code.replace(USE_STATEMENT, "");
      const imported = [...code.matchAll(USE_STATEMENT)].flatMap((found) => leaves(found[0].replace(/^[ \t]*(?:pub(?:\([^)]*\))?\s+)?use\s+/, "").replace(/;$/, "")));
      for (const name of ALLOC_TYPES) {
        if (!new RegExp(`(?<![:\\w])${name}\\b`).test(body)) continue;
        const named = imported.some((path) => path.startsWith("alloc::") && path.endsWith(`::${name}`)) || new RegExp(`alloc::[\\w:]*\\b${name}\\b`).test(body);
        expect.soft(named, `${path} uses \`${name}\` with no import from \`alloc\``).toBe(true);
      }
      for (const name of ALLOC_MACROS) {
        if (!new RegExp(`(?<![:\\w])${name}!`).test(body)) continue;
        const named = imported.includes(`alloc::${name}`) || new RegExp(`alloc::${name}!`).test(body);
        expect.soft(named, `${path} uses \`${name}!\` with no import of \`alloc::${name}\``).toBe(true);
      }
    }

    // `rig` is a direct dependency of `wire`, in the manifest and in the layers, with the same names in both. `wire` keeps its kind: a calculation.
    const layers = LAYERS as Record<string, { kind: string; deps: string[] }>;
    const manifest = dependenciesOf(readFileSync(join(WIRE, "Cargo.toml"), "utf8"));
    expect.soft(manifest, `${WIRE}/Cargo.toml lists \`rig\` under [dependencies]`).toContain("rig");
    expect.soft(layers.wire?.deps, "scripts/layers.mjs allows the edge wire -> rig").toContain("rig");
    expect.soft([...manifest].sort(), "the dependencies of wire in the manifest are the dependencies of wire in the layers").toEqual([...(layers.wire?.deps ?? [])].sort());
    expect.soft(layers.wire?.kind, "wire stays a crate with no action").toBe("calc");

    // No loop: no crate reaches itself over the allowed edges. `engine-server` depends on `wire`, so `wire` must not depend on `engine-server`.
    const reach = (from: string, seen = new Set<string>()): Set<string> => {
      for (const next of layers[from]?.deps ?? []) {
        if (layers[next] && !seen.has(next)) reach(next, seen.add(next));
      }
      return seen;
    };
    expect.soft(layers["engine-server"]?.deps, "engine-server depends on wire").toContain("wire");
    expect.soft(Object.keys(layers).filter((name) => reach(name).has(name)), "each crate that reaches itself over its dependencies").toEqual([]);
  },
);
