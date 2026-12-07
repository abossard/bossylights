import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mutantsReport,
  mutantsSummary,
  mutantsVerdict,
  readsOf,
} from "./mutants-common.mjs";

const readCases = [
  [
    "#[path] from the file folder",
    "crates/rig",
    [{ path: "crates/rig/tests/no_alloc.rs", text: '#[path = "../../outputs/tests/counting/mod.rs"]' }],
    ["crates/outputs/tests/counting/mod.rs"],
  ],
  [
    "a path up to the repository root",
    "crates/wire",
    [{ path: "crates/wire/src/lib.rs", text: 'const TYPESCRIPT: &str = "../../ui/src/engine-api.ts";' }],
    ["ui/src/engine-api.ts"],
  ],
  [
    "include_bytes! from the file folder",
    "crates/engine",
    [{ path: "crates/engine/tests/patch.rs", text: 'include_bytes!("../../fixture-library/tests/definitions/A.qxf")' }],
    ["crates/fixture-library/tests/definitions/A.qxf"],
  ],
  [
    "a read inside the crate",
    "crates/engine-core",
    [{ path: "crates/engine-core/src/clock.rs", text: '#[path = "../tests/unit/clock.rs"]' }],
    [],
  ],
  [
    "a path above the repository",
    "shell",
    [{ path: "shell/src/main.rs", text: '"../../../x"' }],
    [],
  ],
];
for (const [name, dir, sources, expected] of readCases) {
  test(`reads: ${name}`, () => assert.deepEqual(readsOf(dir, sources), expected));
}

const mutant = (file, line, name, summary) => ({
  summary,
  scenario: { Mutant: { file, name, span: { start: { line } } } },
});

test("mutants summary lists each missed and timed out line", () => {
  const text = mutantsSummary({
    caught: 1,
    missed: 1,
    timeout: 1,
    unviable: 0,
    outcomes: [
      mutant("a.rs", 3, "a.rs:3:5: replace f with 0", "CaughtMutant"),
      mutant("b.rs", 7, "b.rs:7:9: replace g -> u8 with 1", "MissedMutant"),
      mutant("c.rs", 9, "c.rs:9:1: replace h with ()", "Timeout"),
    ],
  });
  assert.equal(text, [
    "mutants: caught 1, missed 1, timeout 1, unviable 0",
    "  missed  b.rs:7  replace g -> u8 with 1",
    "  timeout c.rs:9  replace h with ()",
  ].join("\n"));
});

const run = "https://github.com/o/r/actions/runs/7";
const baseline = { scenario: "Baseline", summary: "Success" };
const caught = mutant("a.rs", 3, "a.rs:3:5: replace f with 0", "CaughtMutant");
const missed = mutant("b.rs", 7, "b.rs:7:9: replace g with 1", "MissedMutant");
const timeout = mutant("c.rs", 9, "c.rs:9:1: replace h with ()", "Timeout");
const clean = {
  caught: 1,
  missed: 0,
  timeout: 0,
  unviable: 0,
  success: 0,
  total_mutants: 1,
  outcomes: [baseline, caught],
};
const withMiss = {
  ...clean,
  missed: 1,
  total_mutants: 2,
  outcomes: [baseline, caught, missed],
};
const withTimeout = {
  ...withMiss,
  timeout: 1,
  total_mutants: 3,
  outcomes: [baseline, caught, missed, timeout],
};

for (const [name, status, outcomes, ok, says] of [
  ["no result", null, null, false, /the job left no result/],
  ["cargo failed", 1, null, false, /cargo mutants failed/],
  ["missing outcomes", 0, null, false, /no outcomes file/],
  ["clean run", 0, clean, true, /caught 1, missed 0/],
  ["missed run", 2, withMiss, true, /missed  b\.rs:7/],
  ["timed out run", 3, withTimeout, true, /timeout c\.rs:9/],
  ["exit disagrees", 0, withMiss, false, /exit 0 disagrees/],
  ["count disagrees", 0, { ...clean, caught: 2 }, false, /invalid outcomes/],
]) {
  test(`mutants report: ${name}`, () => {
    const report = mutantsReport({ status, outcomes, run });
    assert.equal(report.ok, ok);
    assert.match(report.text, says);
    assert.ok(report.text.includes(run));
  });
}

for (const [name, status, outcomes, ok, says, inherited] of [
  ["caught", 0, clean, true, null, 0],
  ["new miss", 2, withMiss, false, /1 mutant\(s\) missed/, 0],
  ["inherited miss", 2, withMiss, true, null, 1],
  ["timeout", 3, withTimeout, false, /1 mutant\(s\) timed out/, 1],
]) {
  test(`mutants verdict: ${name}`, () => {
    const verdict = mutantsVerdict(mutantsReport({ status, outcomes, run }), inherited);
    assert.equal(verdict.ok, ok);
    if (says) assert.match(verdict.why, says);
    else assert.equal(verdict.why, null);
  });
}
