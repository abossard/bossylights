import assert from "node:assert/strict";
import { test } from "node:test";
import { inheritedMisses, requireComplete, selectedOutcomes } from "./mutation-run.mjs";

const mutant = (line) => ({
  file: "crates/wire/src/health.rs", genre: "FnValue", package: "wire", replacement: "0",
  name: `crates/wire/src/health.rs:${line}:5: replace micros -> u32 with 0`,
  span: { start: { line, column: 5 }, end: { line, column: 12 } },
  function: { function_name: "micros", span: { start: { line: line - 1, column: 1 } } },
});
const head = mutant(12);
const base = mutant(10);
const row = (m, summary) => ({ scenario: { Mutant: m }, summary });
for (const [label, comparisons, matches] of [
  ["also missed on base", [row(base, "MissedMutant")], 1],
  ["base caught it", [row(base, "CaughtMutant")], 0],
  ["base could not build it", [row(base, "Unviable")], 0],
  ["missing comparison", [], 0],
  ["duplicate build targets disagree", [row(base, "MissedMutant"), row(base, "CaughtMutant")], 0],
]) {
  test(`PR inherited misses: ${label}`, () => {
    assert.equal(inheritedMisses([row(head, "MissedMutant")], comparisons), matches);
  });
}

for (const [label, outcomes, end, complete] of [
  ["all listed changes", [row(head, "CaughtMutant"), row(base, "Unviable")], "finished", true],
  ["truncated results", [row(head, "CaughtMutant")], "finished", false],
  ["duplicate masks another result", [row(head, "CaughtMutant"), row(head, "CaughtMutant")], "finished", false],
  ["run did not finish", [row(head, "CaughtMutant"), row(base, "Unviable")], null, false],
]) {
  test(`PR mutation inventory: ${label}`, () => {
    const check = () => requireComplete([head, base], { end_time: end, outcomes });
    if (complete) assert.doesNotThrow(check);
    else assert.throws(check, /incomplete/);
  });
}

const field = { ...mutant(20), genre: "StructField", name: "crates/wire/src/health.rs:20:9: delete field level from struct Look expression in bright" };
const baseline = { scenario: "Baseline", summary: "Success" };
const ran = (...rows) => ({ end_time: "finished", success: 0, outcomes: [baseline, ...rows] });
// [case, outcomes of the run, judged [caught, missed, total] or the error]
for (const [label, result, judged] of [
  ["only the selected mutants ran", ran(row(head, "CaughtMutant")), [1, 0, 1]],
  ["a missed StructField spill does not count", ran(row(head, "CaughtMutant"), row(field, "MissedMutant")), [1, 0, 1]],
  ["a caught StructField spill is no evidence", ran(row(head, "MissedMutant"), row(field, "CaughtMutant")), [0, 1, 1]],
  ["any other unselected mutant is refused", ran(row(head, "CaughtMutant"), row(base, "MissedMutant")), /1 unselected mutant\(s\): crates\/wire\/src\/health.rs:10:5/],
]) {
  test(`PR exact run judges the selected mutants: ${label}`, () => {
    if (judged instanceof RegExp) return assert.throws(() => selectedOutcomes([head], result), judged);
    const kept = selectedOutcomes([head], result);
    assert.deepEqual([kept.caught, kept.missed, kept.total_mutants], judged);
    assert.deepEqual(kept.outcomes.map((r) => r.scenario.Mutant?.name ?? r.scenario), ["Baseline", head.name]);
  });
}
