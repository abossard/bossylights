// Calculations for the plant run of the proof table (#499 part 3). A plant is a patch of `proof/plants/` that makes
// one output adapter send wrong channel bytes. A test that passed on the clean tree and fails under a plant reads
// output bytes. Text and data in, data and text out. No file, no process: `plants-run.mjs` and `check-plants.mjs`
// read, run and write.
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { RESULTS, sameTest } from "./proof.mjs";

export const PLANTS = "proof/plants";
export const KINDS = "crates/engine-core/src/model/kinds.rs";
// The file that names each scenario file as a module.
export const SCENARIOS_FILE = "crates/engine-server/tests/scenarios.rs";

const PATH_LINE = /^#\[path = "([^"]+)"\]$/;
const MOD_LINE = /^mod (\w+);$/;

// The file of each module of the scenario tests: { module: file }. text: the content of `SCENARIOS_FILE`.
// A `mod` line with no `#[path]` line directly above it is refused: the script cannot tell its file.
export function modules(text) {
  const lines = text.split("\n").map((line) => line.trim());
  return Object.fromEntries(
    lines.flatMap((line, at) => {
      const name = MOD_LINE.exec(line)?.[1];
      if (!name) return [];
      const path = PATH_LINE.exec(lines[at - 1] ?? "")?.[1];
      if (!path) throw new Error(`${SCENARIOS_FILE}: the line "mod ${name};" has no #[path] line above it`);
      return [[name, posix.join(posix.dirname(SCENARIOS_FILE), path)]];
    }),
  );
}

// Each line of a text that is a JSON object.
const jsonLines = (text) =>
  text.split("\n").flatMap((line) => {
    try {
      const value = JSON.parse(line);
      return value !== null && typeof value === "object" ? [value] : [];
    } catch {
      return [];
    }
  });

// The test program of the scenario tests, from the stdout of `cargo test --test scenarios --no-run --message-format=json`.
export function executable(text) {
  const found = jsonLines(text).find((line) => line.reason === "compiler-artifact" && line.target?.name === "scenarios" && line.executable);
  if (!found) throw new Error("cargo named no test program of the scenario tests");
  return found.executable;
}

const RUST_STATUS = { ok: "passed", failed: "failed", ignored: "skipped" };

// The results of one run of the scenario tests: [{ file, name, status }]. text: the stdout of the test program with
// `--format json`. modules: the result of `modules`. A run with no suite line is refused: the run was stopped.
export function rustResults(text, modules) {
  const lines = jsonLines(text);
  if (!lines.some((line) => line.type === "suite" && (line.event === "ok" || line.event === "failed"))) throw new Error("the scenario tests gave no result: the run was stopped");
  return lines
    .filter((line) => line.type === "test" && Object.hasOwn(RUST_STATUS, line.event))
    .map((line) => {
      const [module, name, ...more] = line.name.split("::");
      if (!name || more.length > 0 || !Object.hasOwn(modules, module)) throw new Error(`${line.name}: the script cannot tell the file of this test`);
      return { file: modules[module], name, status: RUST_STATUS[line.event] };
    });
}

// The files that the tests of a level share: { engine: [path], app: [path] }. A change in one of them can change
// what each test of the level checks. scanned: the scenario tests. appFiles: each file of the folder of the app tests.
export const helpers = (modules, scanned, appFiles) => ({
  engine: [SCENARIOS_FILE, ...Object.values(modules).filter((file) => !scanned.some((test) => test.file === file))].sort(),
  app: [...Object.keys(RESULTS), ...appFiles.filter((file) => !file.endsWith(".spec.ts"))].sort(),
});

// Each engine test and each app test gets its `hash`. The hash is the sha256 of the file of the test and of the
// helpers of its level. Each file goes in as its path, a line end, its text and a zero byte. texts: { path: text }.
// A test of another level gets no hash.
export function hashed(tests, texts, helpers) {
  const part = (path) => {
    if (!Object.hasOwn(texts, path)) throw new Error(`${path}: the hash of a test needs this file`);
    return `${path}\n${texts[path]}\0`;
  };
  const hashOf = (test) => createHash("sha256").update([test.file, ...helpers[test.level]].map(part).join("")).digest("hex");
  return tests.map((test) => (Object.hasOwn(helpers, test.level) ? { ...test, hash: hashOf(test) } : test));
}

const kebab = (name) => name.replace(/(?<!^)[A-Z]/g, (letter) => `-${letter}`).toLowerCase();

// The output kinds that the engine can open, as the names of their plants: "dmx-usb-pro". text: the content of `KINDS`.
export function kinds(text) {
  const body = /^pub enum OutputKind \{\n([\s\S]*?)\n\}/m.exec(text)?.[1];
  if (body === undefined) throw new Error(`${KINDS}: no enum OutputKind`);
  return body.split("\n").flatMap((line) => /^ {4}([A-Z]\w*)/.exec(line)?.[1] ?? []).map(kebab);
}

// What stops the check: an output kind with no plant, and a file of `PLANTS` that is the plant of no output kind.
// A test of an adapter with no plant would stay green under each plant, and the page would say "checks no bytes".
export const plantProblems = (kinds, files) => [
  ...kinds.filter((kind) => !files.includes(`${kind}.patch`)).map((kind) => `the output kind ${kind} of ${KINDS} has no plant ${PLANTS}/${kind}.patch`),
  ...files.filter((file) => !kinds.some((kind) => file === `${kind}.patch`)).map((file) => `${PLANTS}/${file} is the plant of no output kind of ${KINDS}`),
];

const RED = ["failed", "timedOut"];

// What the plant run saw: { tests: [{ file, name, hash, plants }], problems }.
// tests (in): the tests of the list with their hashes. clean: the results of the run on the clean tree.
// planted: [{ plant, results }], one for each plant. A result is { file, name, status }.
// tests (out): each engine test and app test that passed on the clean tree and has a result under each plant.
// plants names the plants that turned the test red. It is empty for a test that no plant turned red.
// A problem stops the run. These are problems: a test that is red or has no result on the clean tree, a test with
// no result under a plant, and a plant under which no test failed.
export function seenRed(tests, clean, planted) {
  const statusIn = (results, test) => results.find(sameTest(test))?.status ?? null;
  const set = tests.filter((test) => test.level === "engine" || test.level === "app");
  const red = set
    .filter((test) => [...RED, "interrupted", null].includes(statusIn(clean, test)))
    .map((test) => `the clean run is red: ${test.file}: ${test.name} (${statusIn(clean, test) ?? "no result"})`);
  const ran = set.filter((test) => statusIn(clean, test) === "passed");
  const under = (test) => planted.map(({ plant, results }) => ({ plant, status: statusIn(results, test) }));
  const holes = ran.flatMap((test) =>
    under(test)
      .filter(({ status }) => status === null || status === "interrupted")
      .map(({ plant }) => `the run under the plant ${plant} is not whole: ${test.file}: ${test.name} has no result`),
  );
  const idle = planted.filter(({ results }) => !ran.some((test) => RED.includes(statusIn(results, test)))).map(({ plant }) => `the plant ${plant} turned no test red`);
  const seen = ran.flatMap((test) => {
    const runs = under(test);
    const plants = runs.filter(({ status }) => RED.includes(status)).map(({ plant }) => plant);
    return plants.length > 0 || runs.every(({ status }) => status === "passed") ? [{ file: test.file, name: test.name, hash: test.hash, plants }] : [];
  });
  return { tests: seen, problems: [...red, ...holes, ...idle] };
}

// What stops the run before it starts: a folder for the output that is in the tree, or that holds files.
// A file in the tree makes the tree not clean. A file of an older run must not read as a result of this run.
// fromTree: the path of the folder from the top of the tree, with `/` between its parts. held: the names in the folder.
export function folderProblems(fromTree, held) {
  if (fromTree !== ".." && !fromTree.startsWith("../")) return ["the folder is in the tree. The plant run needs a folder outside it: the tree must stay clean."];
  return held.length > 0 ? ["the folder is not empty. The plant run needs an empty folder, or a new one."] : [];
}

// What the run prints at its end: for each plant its red tests, then the two counts. plants: the names of the plants.
// tests: the `tests` of `seenRed`.
export function report(plants, tests) {
  const count = (number) => `${number} test${number === 1 ? "" : "s"}`;
  const proven = tests.filter((test) => test.plants.length > 0).length;
  return [
    ...plants.flatMap((plant) => {
      const red = tests.filter((test) => test.plants.includes(plant));
      return [`${plant}: ${count(red.length)} red`, ...red.map((test) => `  ${test.file}: ${test.name}`)];
    }),
    `${count(proven)} proven, ${count(tests.length - proven)} with no byte check.`,
  ];
}
