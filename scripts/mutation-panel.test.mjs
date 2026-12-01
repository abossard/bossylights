import assert from "node:assert/strict";
import { test } from "node:test";
import { mutationKey, mutationPanel } from "./mutation-panel.mjs";

const file = "crates/rig/src/level.rs";
const point = (line, column) => ({ line, column });
const span = (l1, c1, l2, c2) => ({ start: point(l1, c1), end: point(l2, c2) });
function candidate({ path = file, fn = "Level::read", offset = 0, column = 9, replacement = "-", genre = "BinaryOperator", lineInFn = 1 } = {}) {
  const line = 10 + offset;
  const target = genre === "FnValue" ? span(line + 1, 5, line + 4, 6) : span(line + lineInFn, column, line + lineInFn, column + 1);
  const description = genre === "FnValue" ? `replace ${fn} -> u32 with ${replacement}` : `replace + with ${replacement} in ${fn}`;
  return {
    package: "rig", file: path, genre, replacement,
    function: { function_name: fn, return_type: "-> u32", span: span(line, 1, line + 5, 2) },
    name: `${path}:${target.start.line}:${target.start.column}: ${description}`, span: target,
  };
}
const here = candidate();
const shifted = candidate({ offset: 20 });
const panel = (args = {}) => mutationPanel({
  headCandidates: [here], headReach: [], baseCandidates: [], baseReach: [], ...args,
});

test("an inline test inserted above a function shifts its lines and preserves the mutant's identity", () => {
  assert.equal(mutationKey(shifted), mutationKey(here));
  assert.notEqual(mutationKey(here), mutationKey({ ...here, package: "other-crate" }));
  for (const change of [{ path: "crates/rig/src/other.rs" }, { fn: "Other::read" }, { column: 19 }, { lineInFn: 2 }, { replacement: "*" }]) {
    assert.notEqual(mutationKey(candidate(change)), mutationKey(here));
  }
});

test("a unique file-scope replacement keeps its identity when a test above it grows", () => {
  const free = (line) => ({ ...candidate(), function: null, span: span(line, 9, line, 10),
    name: `${file}:${line}:9: replace + with -` });
  assert.equal(mutationKey(free(9)), mutationKey(free(29)));
  assert.deepEqual(panel({ headCandidates: [free(29)], baseCandidates: [free(9)], baseReach: [`${file}:9:9-9:10`] }).selected, [free(29)]);
  assert.throws(() => panel({ headCandidates: [free(29), free(39)], headReach: [`${file}:39:9-39:10`] }), /ambiguous/i);
});

for (const [name, region, count] of [
  ["start included", `${file}:11:9-11:10`, 1], ["end excluded", `${file}:10:1-11:9`, 0],
  ["same line after the operator", `${file}:11:10-11:20`, 0],
  ["multiline", `${file}:10:25-12:2`, 1], ["different file", "other.rs:1:1-80:2", 0],
]) {
  test(`operator reach uses its source coordinate: ${name}`, () => {
    assert.equal(panel({ headReach: [region] }).eligible, count);
  });
}

test("a function replacement covers statements throughout its body", () => {
  const fn = candidate({ genre: "FnValue", replacement: "0" });
  assert.deepEqual(panel({ headCandidates: [fn], headReach: [`${file}:13:2-13:6`] }).selected, [fn]);
  assert.equal(panel({ headCandidates: [fn], headReach: [`${file}:14:6-15:2`] }).eligible, 0);
  assert.equal(panel({ headCandidates: [fn], headReach: [`${file}:13:2-13:2`] }).eligible, 0);
});

test("deleting a test retains its base reach at the head candidate's new location", () => {
  const base = { baseCandidates: [here], baseReach: [`${file}:11:9-11:10`] };
  assert.deepEqual(panel({ ...base, headCandidates: [shifted] }), { selected: [shifted], eligible: 1 });
  assert.equal(panel({ ...base, headCandidates: [candidate({ fn: "Other::read" })] }).eligible, 0);
});

test("two distinct declarations that spell the same mutant cannot borrow one another's base result", () => {
  assert.throws(() => panel({ baseCandidates: [here, shifted], baseReach: [`${file}:11:9-11:10`] }), /ambiguous/i);
  assert.throws(() => panel({ headCandidates: [here, shifted], headReach: [`${file}:11:9-11:10`] }), /ambiguous/i);
  // The same physical location is listed twice when a module belongs to both a library and a binary.
  assert.deepEqual(panel({ headCandidates: [here, structuredClone(here)], headReach: [`${file}:11:9-11:10`] }),
    { selected: [here], eligible: 1 });
});

test("the fixed window spreads across files and functions and ignores listing order and outcomes", () => {
  const paths = [file, "crates/rig/src/other.rs", "crates/rig/src/third.rs"];
  const candidates = paths.flatMap((path) => ["first", "second", "third"].flatMap((fn, n) =>
    ["-", "*", "/"].map((replacement) => candidate({ path, fn, offset: n * 10, replacement }))));
  const headReach = paths.map((path) => `${path}:1:1-100:1`);
  const window = (headCandidates, more) => panel({ headCandidates, headReach, ...more });
  const result = window(candidates);
  assert.equal(result.eligible, 27);
  assert.equal(result.selected.length, 12);
  assert.equal(new Set(result.selected.slice(0, 3).map((m) => m.file)).size, 3);
  assert.equal(new Set(result.selected.slice(0, 9).map((m) => m.file + m.function.function_name)).size, 9);
  const reversed = candidates.toReversed().map((m) => ({ ...m, summary: "MissedMutant" }));
  assert.deepEqual(window(reversed).selected.map(mutationKey), result.selected.map(mutationKey));
  assert.equal(window(candidates, { limit: 0 }).selected.length, 0);
  assert.equal(window(candidates, { limit: 60 }).selected.length, 27);
  const excluded = mutationKey(result.selected[0]);
  const rest = window(candidates, { excludeKeys: [excluded], limit: 60 });
  assert.equal(rest.eligible, 26);
  assert.ok(rest.selected.every((m) => mutationKey(m) !== excluded));
  assert.throws(() => window(candidates, { limit: -1 }));
});
