import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCRIPT = `${ROOT}scripts/check-model.mjs`;
const FOLDER = `${ROOT}target/sim`;

// The traces of runner 1 on the shared lists, by case.
const lists = new Map(
  execFileSync("cargo", ["run", "-q", "-p", "browser-engine", "--example", "simulation", "--", "lists"], { cwd: ROOT, encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .map((run) => [run.script.case, run.trace]),
);
const trace = (name) => structuredClone(lists.get(name));

const PRESSES = "the latest of three pad presses wins";
const LATCH = "the latch stays when the hold lets go";

function exchanged() {
  const events = trace(PRESSES);
  const [a, b] = events.filter((e) => e.event === "TakeHead");
  [a.reply, b.reply] = [b.reply, a.reply];
  return events;
}

function masterZero() {
  const events = trace(LATCH);
  events.at(-1).master = 0;
  return events;
}

// [case, trace, what check-model says first]
const cases = [
  ...[...lists.keys()].map((name) => [`the shared list "${name}"`, trace(name), "accepted"]),
  ["two replies exchanged", exchanged(), "refused: event 2"],
  ["Master 0 on a picture under the latch", masterZero(), "refused: event 9"],
];
mkdirSync(FOLDER, { recursive: true });
cases.forEach(([name, events, says], index) => {
  test(`TLC on the trace of ${name}: ${says}`, () => {
    const file = `${FOLDER}/model-trace-${index}.ndjson`;
    writeFileSync(file, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
    const run = spawnSync(process.execPath, [SCRIPT, "--trace", file], { encoding: "utf8" });
    const accepted = says === "accepted";
    assert.equal(run.stdout.trim(), accepted ? `accepted: ${file}` : `${says} of ${file}`, run.stderr);
    assert.equal(run.status, accepted ? 0 : 1);
  });
});
