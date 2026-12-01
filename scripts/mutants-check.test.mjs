// The mutants check of a pull request as its job runs it (#383): the real script on what cargo-mutants left.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = join(import.meta.dirname, "mutants-check.mjs");
const mutant = { file: "a.rs", span: { start: { line: 3 } }, name: "a.rs:3:5: replace f with 0" };
const caught = { caught: 1, missed: 0, timeout: 0, unviable: 0, success: 0, total_mutants: 1, outcomes: [
  { scenario: "Baseline", summary: "Success" }, { scenario: { Mutant: mutant }, summary: "CaughtMutant" },
] };
// [name, exit file or null, outcomes or null, job exit, what it says]
const jobCases = [
  ["required run left no outcomes", "0", null, 1, /no outcomes file/],
  ["every mutant caught", "0", caught, 0, /caught 1, missed 0/],
  ["a mutant missed", "2", { ...caught, caught: 0, missed: 1, outcomes: [{ scenario: { Mutant: mutant }, summary: "MissedMutant" }] }, 1, /1 mutant\(s\) missed/],
  ["a mutant timed out", "3", { ...caught, caught: 0, timeout: 1, outcomes: [{ scenario: { Mutant: mutant }, summary: "Timeout" }] }, 1, /1 mutant\(s\) timed out/],
  ["the job left no result", null, caught, 1, /the job left no result/],
  ["cargo mutants failed", "1", null, 1, /cargo mutants failed \(exit 1\)/],
  ["empty exit file", "", caught, 1, /invalid exit code/],
  ["malformed exit file", "0x0", caught, 1, /invalid exit code/],
  ["invalid JSON", "0", "{", 1, /invalid outcomes/],
];
for (const [name, exit, given, status, says] of jobCases) {
  test(`mutants check: ${name}: exit ${status}`, () => {
    const out = mkdtempSync(join(tmpdir(), "mutants-check-"));
    try {
      if (exit !== null) writeFileSync(join(out, "exit"), `${exit}\n`);
      if (given) {
        mkdirSync(join(out, "mutants.out"));
        writeFileSync(join(out, "mutants.out", "outcomes.json"), typeof given === "string" ? given : JSON.stringify(given));
      }
      const r = spawnSync(process.execPath, [script, out, "https://run/1"], { encoding: "utf8" });
      assert.equal(r.status, status, r.stdout + r.stderr);
      assert.match(r.stdout + r.stderr, says);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
}
