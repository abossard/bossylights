import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = `${ROOT}scripts/check-model.mjs`;
const FOLDER = `${ROOT}target/sim`;

// The runs of runner 1: on the shared lists, or on the planned scripts of the first seeds.
const example = (arg) =>
  execFileSync("cargo", ["run", "-q", "-p", "browser-engine", "--example", "simulation", "--", arg], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 })
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
const lists = new Map(example("lists").map((run) => [run.script.case, run]));
const run = (name) => structuredClone(lists.get(name));
const seeds = example("256");

const PRESSES = "the latest of three pad presses wins";
const LATCH = "the latch stays when the hold lets go";

function exchanged() {
  const changed = run(PRESSES);
  const [a, b] = changed.trace.filter((e) => e.event === "TakeHead");
  [a.reply, b.reply] = [b.reply, a.reply];
  return changed;
}

function masterZero() {
  const changed = run(LATCH);
  changed.trace.at(-1).master = 0;
  return changed;
}

const accepted = (runs) => runs.map((each) => `${each.script.case}: accepted`);

// [case, runs, what check-model says for each run]
const cases = [
  ...[...lists.keys()].map((name) => [`the shared list "${name}"`, [run(name)], accepted([run(name)])]),
  ["two replies exchanged", [exchanged()], [`${PRESSES}: refused: event 2`]],
  ["Master 0 on a picture under the latch", [masterZero()], [`${LATCH}: refused: event 9`]],
  ["256 seeds of runner 1", seeds, accepted(seeds)],
];
mkdirSync(FOLDER, { recursive: true });
cases.forEach(([name, runs, says], index) => {
  test(`TLC on the traces of ${name}`, () => {
    const file = `${FOLDER}/model-trace-${index}.ndjson`;
    writeFileSync(file, runs.map((each) => JSON.stringify(each)).join("\n") + "\n");
    const tlc = spawnSync(process.execPath, [SCRIPT, "--trace", file], { encoding: "utf8" });
    assert.deepEqual(tlc.stdout.trim().split("\n"), says, tlc.stderr);
    assert.equal(tlc.status, says.every((said) => said.endsWith(": accepted")) ? 0 : 1);
  });
});
