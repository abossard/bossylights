import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = join(import.meta.dirname, "mutants.mjs");
const calculations = ["engine-core", "effects", "fixture-library", "rig", "looks", "show-file", "wire", "audio-in"];
const cargo = `#!/bin/sh
set -eu
printf '%s\\n' CALL "$@" >> calls
out=.
while [ "$#" -gt 0 ]; do
  if [ "$1" = --output ]; then out="$2"; shift; fi
  shift
done
if [ "$out" = . ]; then
  status="$CALC_STATUS"
  result="$CALC_OUTCOMES"
else
  status="$OUTPUT_STATUS"
  result="$OUTPUT_OUTCOMES"
fi
if [ "$status" != 1 ]; then
  /bin/mkdir -p "$out/mutants.out"
  printf '%s\\n' "$result" > "$out/mutants.out/outcomes.json"
fi
exit "$status"
`;

function run(calcStatus, outputStatus, calcOutcomes, outputOutcomes) {
  const cwd = mkdtempSync(join(tmpdir(), "nightly-mutants-"));
  try {
    const summary = join(cwd, "summary.md");
    writeFileSync(join(cwd, "cargo"), cargo, { mode: 0o755 });
    writeFileSync(summary, "");
    const result = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", env: {
      PATH: cwd,
      GITHUB_STEP_SUMMARY: summary,
      CALC_STATUS: String(calcStatus),
      OUTPUT_STATUS: String(outputStatus),
      CALC_OUTCOMES: JSON.stringify(calcOutcomes),
      OUTPUT_OUTCOMES: JSON.stringify(outputOutcomes),
    } });
    assert.ifError(result.error);
    const calls = readFileSync(join(cwd, "calls"), "utf8").trimEnd().split(/^CALL\n/m).slice(1)
      .map((call) => call.trimEnd().split("\n"));
    return { ...result, calls, summary: readFileSync(summary, "utf8") };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const counts = (caught, missed = 0, timeout = 0) => ({ caught, missed, timeout, unviable: 0 });
const rows = (text) => text.split("\n").filter((line) => /^(Crates: |\| \d+% \|)/.test(line));
const calcLabel = `Crates: ${calculations.join(", ")}`;
const outputLabel = "Crates: outputs";

test("the nightly command selects the eight calculation packages and only outputs from tick", () => {
  const result = run(0, 0, counts(1), counts(1));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, [
    ["mutants", "--no-shuffle", ...calculations.flatMap((name) => ["--package", name])],
    ["mutants", "--no-shuffle", "--output", "mutants.out-outputs", "--package", "outputs"],
  ]);
});

// [case, Cargo exits, Cargo counts, nightly exit, expected score rows]
const reports = [
  ["both scopes catch all mutants", [0, 0], [counts(9), counts(1)], 0, [calcLabel, "| 100% | 9 | 0 | 0 | 0 |", outputLabel, "| 100% | 1 | 0 | 0 | 0 |"]],
  ["each scope has misses", [2, 2], [counts(9, 1), counts(1, 3)], 0, [calcLabel, "| 90% | 9 | 1 | 0 | 0 |", outputLabel, "| 25% | 1 | 3 | 0 | 0 |"]],
  ["each scope has timeouts", [3, 3], [counts(9, 0, 1), counts(1, 0, 3)], 0, [calcLabel, "| 90% | 9 | 0 | 1 | 0 |", outputLabel, "| 25% | 1 | 0 | 3 | 0 |"]],
  ["the calculation run fails", [1, 0], [null, counts(1)], 1, []],
  ["the outputs run fails", [0, 1], [counts(9), null], 1, [calcLabel, "| 100% | 9 | 0 | 0 | 0 |"]],
];
for (const [name, exits, outcomes, status, expected] of reports) {
  test(`the nightly command reports ${name}`, () => {
    const result = run(...exits, ...outcomes);
    assert.equal(result.status, status, result.stderr);
    assert.deepEqual(rows(result.stdout), expected);
    assert.deepEqual(rows(result.summary), expected);
    if (status === 1) assert.match(result.stderr, /cargo mutants failed \(exit 1\)/);
  });
}
