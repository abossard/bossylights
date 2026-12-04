import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const script = join(import.meta.dirname, "mutants.mjs");
const calculation = ["engine-core", "effects", "fixture-library", "rig", "looks", "show-file", "wire", "audio-in"];
const calls = [
  ["mutants", "--no-shuffle", ...calculation.flatMap((name) => ["--package", name])],
  ["mutants", "--no-shuffle", "--output", "mutants.out-outputs", "--package", "outputs"],
];
const resultPaths = ["mutants.out/outcomes.json", "mutants.out-outputs/mutants.out/outcomes.json"];
const priorSummary = "Prior summary text.\n\n";
const outputStart = "cargo: outputs started\n";
const cargo = `#!/bin/sh
set -eu
printf '%s\\n' CALL "$@" >> calls
out="\${CARGO_MUTANTS_OUTPUT:-.}"
scope=calculation
while [ "$#" -gt 0 ]; do
  case "$1" in
    --output) out="$2"; shift ;;
    --package) if [ "$2" = outputs ]; then scope=outputs; fi; shift ;;
  esac
  shift
done
if [ "$scope" = outputs ]; then
  printf '${outputStart.trimEnd()}\\n'
  if [ -n "\${GITHUB_STEP_SUMMARY:-}" ]; then /bin/cat "$GITHUB_STEP_SUMMARY" > summary-at-outputs; fi
  status="$OUTPUT_STATUS" result="$OUTPUT_OUTCOMES" file="$OUTPUT_FILE"
else
  status="$CALC_STATUS" result="$CALC_OUTCOMES" file="$CALC_FILE"
fi
if [ "$status" = signal ]; then kill -TERM "$$"; fi
case "$status" in 0|2|3) ;; *) exit "$status" ;; esac
if [ "$file" != stale ]; then
  if [ -d "$out/mutants.out" ]; then
    /bin/rm -rf "$out/mutants.out.old"
    /bin/mv "$out/mutants.out" "$out/mutants.out.old"
  fi
  /bin/mkdir -p "$out/mutants.out"
  case "$file" in
    fresh) printf '%s\\n' "$result" > "$out/mutants.out/outcomes.json" ;;
    directory) /bin/mkdir "$out/mutants.out/outcomes.json" ;;
  esac
fi
exit "$status"
`;

const counts = (caught, missed = 0, timeout = 0, unviable = 0) => ({ caught, missed, timeout, unviable });
const clean = [{ status: 0, result: counts(9) }, { status: 0, result: counts(1) }];
const stale = JSON.stringify(counts(0, 17, 0, 4));

function run({ scopes = clean, oldPaths = [], redirect, withSummary = true, withCargo = true } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "nightly-mutants-"));
  try {
    const summary = join(cwd, "summary.md");
    const observedCalls = join(cwd, "calls");
    const summaryAtOutputs = join(cwd, "summary-at-outputs");
    if (withCargo) writeFileSync(join(cwd, "cargo"), cargo, { mode: 0o755 });
    writeFileSync(summary, priorSummary);
    writeFileSync(observedCalls, "");
    writeFileSync(summaryAtOutputs, "");
    for (const path of oldPaths) {
      const file = join(cwd, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, stale);
    }
    const env = { PATH: cwd };
    if (withSummary) env.GITHUB_STEP_SUMMARY = summary;
    if (redirect) env.CARGO_MUTANTS_OUTPUT = redirect;
    for (const [i, name] of ["CALC", "OUTPUT"].entries()) {
      const { status, result, file = "fresh" } = scopes[i];
      env[`${name}_STATUS`] = String(status);
      env[`${name}_OUTCOMES`] = typeof result === "string" ? result : JSON.stringify(result);
      env[`${name}_FILE`] = file;
    }
    const child = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", env });
    assert.ifError(child.error);
    return {
      ...child,
      calls: readFileSync(observedCalls, "utf8").split(/^CALL\n/m).slice(1)
        .map((call) => call.trimEnd().split("\n")),
      summary: readFileSync(summary, "utf8"),
      summaryAtOutputs: readFileSync(summaryAtOutputs, "utf8"),
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function block(label, row) {
  return `## Mutation testing\n\nCrates: ${label}\n\n| Score | Caught | Missed | Timeout | Unviable |\n|---|---|---|---|---|\n${row}\n\n`;
}

const calcBlock = (row) => block(calculation.join(", "), row);
const outputBlock = (row) => block("outputs", row);
const cleanCalc = "| 100% | 9 | 0 | 0 | 0 |";
const cleanOutput = "| 100% | 1 | 0 | 0 | 0 |";

function assertReports(result, { calc, outputs, started = true, withSummary = true }) {
  const first = calc ? calcBlock(calc) : "";
  const second = outputs ? outputBlock(outputs) : "";
  assert.equal(result.stdout, first + (started ? outputStart : "") + second);
  assert.equal(result.summary, priorSummary + (withSummary ? first + second : ""));
  assert.equal(result.summaryAtOutputs, started && withSummary ? priorSummary + first : "");
}

test("N1: the nightly command selects the eight calculation packages and only outputs from tick", () => {
  const result = run();
  assert.deepEqual(result.calls, calls);
  assert.equal(result.status, 0, result.stderr);
});

test("N2: the nightly command reads only the current nested results from the two parents", () => {
  const result = run({ oldPaths: [
    ...resultPaths, "mutants.out.old/outcomes.json", "mutants.out-outputs/outcomes.json",
    "mutants.out-outputs/mutants.out.old/outcomes.json",
  ] });
  assert.deepEqual(result.calls, calls);
  assert.equal(result.status, 0, result.stderr);
  assertReports(result, { calc: cleanCalc, outputs: cleanOutput });
});

test("N2: an inherited Cargo Mutants output parent does not redirect the default", () => {
  const result = run({ redirect: "unexpected", oldPaths: resultPaths });
  assert.equal(result.status, 0, result.stderr);
  assertReports(result, { calc: cleanCalc, outputs: cleanOutput });
});

// [Case, Cargo status, calculation counts, output counts, calculation row, output row]
const reports = [
  ["caught", 0, counts(9), counts(1, 0, 0, 2), cleanCalc, "| 100% | 1 | 0 | 0 | 2 |"],
  ["missed", 2, counts(9, 1), counts(1, 3), "| 90% | 9 | 1 | 0 | 0 |", "| 25% | 1 | 3 | 0 | 0 |"],
  ["timed out", 3, counts(9, 0, 1), counts(1, 0, 3), "| 90% | 9 | 0 | 1 | 0 |", "| 25% | 1 | 0 | 3 | 0 |"],
];
for (const [name, status, calc, output, calcRow, outputRow] of reports) {
  test(`C1/O1/N3: the nightly command reports both scopes when mutants are ${name}`, () => {
    const result = run({ scopes: [{ status, result: calc }, { status, result: output }] });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, calls);
    assertReports(result, { calc: calcRow, outputs: outputRow });
  });
}

test("C1/O1: the nightly command reports to standard output without a step summary", () => {
  const result = run({ withSummary: false });
  assert.equal(result.status, 0, result.stderr);
  assertReports(result, { calc: cleanCalc, outputs: cleanOutput, withSummary: false });
});

const scopeNames = ["calculation", "outputs"];
function assertFailure(result, scope, cause) {
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, calls.slice(0, scope + 1));
  assertReports(result, { calc: scope === 1 ? cleanCalc : undefined, started: scope === 1 });
  assert.ok(result.stderr.includes(`mutants: ${scopeNames[scope]}:`), result.stderr);
  assert.ok(result.stderr.includes(cause), result.stderr);
}

for (const [scope, name] of scopeNames.entries()) {
  for (const [status, cause] of [[1, "exit 1"], [4, "exit 4"], ["signal", "SIGTERM"]]) {
    test(`C2/O2/N4: ${name} failure (${cause}) does not report the old result`, () => {
      const scopes = clean.map((input, i) => i === scope ? { ...input, status } : input);
      assertFailure(run({ scopes, oldPaths: resultPaths }), scope, cause);
    });
  }

  for (const [nameOfResult, file, data, cause] of [
    ["stale", "stale", counts(1), "stale"],
    ["missing", "missing", counts(1), "ENOENT"],
    ["unreadable", "directory", counts(1), "EISDIR"],
    ["invalid JSON", "fresh", "{", "JSON"],
    ["invalid counts", "fresh", counts(-1), "caught"],
  ]) {
    test(`C3/O3/N5: ${name} result (${nameOfResult}) cannot produce a score`, () => {
      const scopes = clean.map((input, i) => i === scope ? { status: 0, result: data, file } : input);
      const result = run({ scopes, oldPaths: resultPaths });
      assertFailure(result, scope, cause);
      assert.ok(result.stderr.includes(resultPaths[scope]), result.stderr);
    });
  }
}

test("C2/N4: a Cargo launch error stops before outputs", () => {
  const result = run({ withCargo: false, oldPaths: resultPaths });
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.calls, []);
  assertReports(result, { started: false });
  assert.match(result.stderr, /mutants: calculation: .*ENOENT/);
});
