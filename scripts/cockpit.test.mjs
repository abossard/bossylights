import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./cockpit.mjs", import.meta.url));
const AXIOMATIC = fileURLToPath(new URL("../docs/design/axiomatic/", import.meta.url));

const PROOF = { "DP2.2": { model: ["MasterKeptUnderBlackout"], contract: ["Master at half"], simulation: ["seeds"], mutants: ["scale_of"], app: ["Master key steps"] } };
const CFG = "INVARIANTS\n    MasterKeptUnderBlackout\n";
const testcase = ([name, ok]) => (ok ? `<testcase name="${name}" classname="test"/>` : `<testcase name="${name}" classname="test" failure="x"><failure message="x"/></testcase>`);
const junit = (...cases) => `<?xml version="1.0"?>\n<testsuites>\n${cases.map(testcase).join("\n")}\n</testsuites>\n`;
const CONTRACT = junit(["browser: Master at half", true], ["rust: Master at half", true]);
const TLC_OK = "Progress(9): 514,662 states generated, 312,637 distinct states found, 210,687 states left on queue.\nModel checking completed. No error has been found.\n7461549 states generated, 2565961 distinct states found, 0 states left on queue.\nThe depth of the complete state graph search is 16.\n";
const mutant = (fn, summary) => ({ scenario: { Mutant: { function: { function_name: fn } } }, summary });
const outcomes = (...rows) => {
  const count = (s) => rows.filter((r) => r.summary === s).length;
  return JSON.stringify({ end_time: "2026-12-09T10:00:00Z", caught: count("CaughtMutant"), missed: count("MissedMutant"), unviable: count("Unviable"), timeout: 0, outcomes: [{ scenario: "Baseline", summary: "Success" }, ...rows] });
};
const APP = JSON.stringify({ suites: [{ title: "live-press.spec.ts", specs: [{ title: "two Master key steps in one turn add up", ok: true, tests: [{ status: "expected" }] }] }] });
const ALL = {
  "target/tlc-slice.txt": TLC_OK,
  "target/contract.xml": CONTRACT,
  "target/cockpit/simulation.log": "test the_seeds ... ok\n",
  "target/cockpit/mutants/mutants.out/outcomes.json": outcomes(mutant("scale_of", "CaughtMutant"), mutant("scale_of", "CaughtMutant"), mutant("scale_of", "Unviable")),
  "test-results/results.json": APP,
};

const ROW = "| FR2.2 Scale the intensity by Master | DP2.2 |";
// [what, proof.json, result files, lines that the cockpit holds]
const cases = [
  ["no result file: the DP stops at Spec", PROOF, {}, [`${ROW} pass | no run | no run | no run | no run | no run | none | Spec |`, "| Contract tests | no run | `target/contract.xml` | no run |"]],
  ["a DP with no test: none at each level", {}, ALL, [`${ROW} pass | none | none | none | none | none | none | Spec |`]],
  ["the model and the contract pass", PROOF, { "target/tlc-slice.txt": TLC_OK, "target/contract.xml": CONTRACT }, [
    `${ROW} pass | pass 1 | pass 2 | no run | no run | no run | none | Contract |`,
    "| Model check | pass: 2,565,961 states, depth 16 | `target/tlc-slice.txt` |",
    "| Contract tests | pass 2 | `target/contract.xml` |",
  ]],
  ["a failed contract test stops the ladder at Model", PROOF, { ...ALL, "target/contract.xml": junit(["browser: Master at half", true], ["rust: Master at half", false]) }, [
    `${ROW} pass | pass 1 | fail 1 of 2 | pass 1 | pass 2 | pass 1 | none | Model |`,
    "| Contract tests | fail 1 of 2 | `target/contract.xml` |",
  ]],
  ["a violation in TLC fails the model", PROOF, { ...ALL, "target/tlc-slice.txt": "Error: Invariant BlackoutDark is violated.\n" }, [`${ROW} pass | fail | pass 2 | pass 1 | pass 2 | pass 1 | none | Spec |`, "| Model check | fail | `target/tlc-slice.txt` |"]],
  ["each level up to App passes", PROOF, ALL, [
    `${ROW} pass | pass 1 | pass 2 | pass 1 | pass 2 | pass 1 | none | App |`,
    "| Mutation score | 100%: 2 caught, 0 missed, 1 unviable, 0 timeouts | `target/cockpit/mutants/mutants.out/outcomes.json` | 2026-12-09 10:00 UTC |",
    "| App tests | pass 1 | `test-results/results.json` |",
  ]],
  ["an ignored test is not run, so it neither passes nor fails", PROOF, { ...ALL, "target/cockpit/simulation.log": "test the_seeds ... ok\ntest a_meta_test ... ignored, a meta test\n" }, ["| Simulation harness | pass 1 | `target/cockpit/simulation.log` |"]],
  ["a missed mutant fails the Mutants level", PROOF, { ...ALL, "target/cockpit/mutants/mutants.out/outcomes.json": outcomes(mutant("scale_of", "CaughtMutant"), mutant("scale_of", "MissedMutant"), mutant("other", "CaughtMutant")) }, [
    `${ROW} pass | pass 1 | pass 2 | pass 1 | fail 1 of 2 | pass 1 | none | Simulation |`,
    "| Mutation score | 50%: 1 caught, 1 missed, 0 unviable, 0 timeouts |",
  ]],
  ["a level-1 FR reached the lowest level of its pairs", PROOF, ALL, ["| FR2 Give each channel one value in each frame | DP2 | Spec |"]],
  ["the npm test run", PROOF, { "target/cockpit/runs.json": JSON.stringify({ "npm test": { command: "npm test", exit: 1, started: "2026-12-09T08:30:00Z", seconds: 900 } }) }, [
    "| npm test | fail, exit 1, 15 min | `target/cockpit/runs.json` | 2026-12-09 08:30 UTC |",
  ]],
];

// [what, proof.json, result files, problems]
const broken = [
  ["a test name that matches no test", { "DP2.2": { contract: ["Master at 7"] } }, ALL, ['problem: DP2.2 contract: "Master at 7" matches no test in target/contract.xml']],
  ["a mutant name that matches no mutant", { "DP2.2": { mutants: ["nope"] } }, ALL, ['problem: DP2.2 mutants: "nope" matches no mutant in target/cockpit/mutants/mutants.out/outcomes.json']],
  ["an invariant that the model does not have", { "DP2.2": { model: ["Nope"] } }, {}, ["problem: DP2.2 model: Nope is not in model/Slice.cfg"]],
  ["a DP that the matrix does not have", { "DP9.9": {} }, {}, ["problem: proof.json names DP9.9, which is not a DP of the matrix"]],
  ["a level that does not exist", { "DP2.2": { unit: ["x"] } }, {}, ["problem: DP2.2: unit is not an evidence level"]],
];

const cockpit = (proof, files) => {
  const root = mkdtempSync(join(tmpdir(), "cockpit-"));
  const write = (path, text) => (mkdirSync(dirname(join(root, path)), { recursive: true }), writeFileSync(join(root, path), text));
  for (const file of ["matrix.json", "fr.json"]) cpSync(join(AXIOMATIC, file), join(root, "docs/design/axiomatic", file));
  write("docs/design/axiomatic/proof.json", JSON.stringify(proof));
  write("model/Slice.cfg", CFG);
  for (const [path, text] of Object.entries(files)) write(path, text);
  const out = join(root, "docs/design/axiomatic/cockpit.md");
  const run = spawnSync(process.execPath, [SCRIPT, "--root", root], { encoding: "utf8" });
  return { run, page: existsSync(out) && readFileSync(out, "utf8") };
};

for (const [what, proof, files, lines] of cases)
  test(what, () => {
    const { run, page } = cockpit(proof, files);
    assert.equal(run.status, 0, run.stderr);
    for (const line of lines) assert.ok(page.includes(line), `missing: ${line}`);
  });

for (const [what, proof, files, expected] of broken)
  test(what, () => {
    const { run, page } = cockpit(proof, files);
    assert.equal(run.status, 1);
    assert.equal(page, false);
    assert.deepEqual(run.stderr.trim().split("\n"), expected);
  });
