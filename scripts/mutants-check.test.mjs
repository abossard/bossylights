// The mutants check of a pull request as its job runs it (#383): the real script on what cargo-mutants left.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = join(import.meta.dirname, "mutants-check.mjs");
const mutant = { file: "a.rs", span: { start: { line: 3 } }, name: "a.rs:3:5: replace f with 0" };
const outcomes = (missed) => ({ caught: 2, missed, timeout: 0, unviable: 0,
  outcomes: Array.from({ length: missed }, () => ({ summary: "MissedMutant", scenario: { Mutant: mutant } })) });
// [name, exit file or null, outcomes or null, job exit, what it says]
const jobCases = [
  ["no Rust file: nothing to mutate", "0", null, 0, /mutants: none in this diff/],
  ["every mutant caught", "0", outcomes(0), 0, /caught 2, missed 0/],
  ["a mutant missed", "2", outcomes(1), 1, /1 mutant\(s\) missed/],
  ["the job left no result", null, null, 1, /the job left no result/],
  ["cargo mutants failed", "1", null, 1, /cargo mutants failed \(exit 1\)/],
];
for (const [name, exit, given, status, says] of jobCases) {
  test(`mutants check: ${name}: exit ${status}`, () => {
    const out = mkdtempSync(join(tmpdir(), "mutants-check-"));
    try {
      if (exit !== null) writeFileSync(join(out, "exit"), `${exit}\n`);
      if (given) {
        mkdirSync(join(out, "mutants.out"));
        writeFileSync(join(out, "mutants.out", "outcomes.json"), JSON.stringify(given));
      }
      const r = spawnSync(process.execPath, [script, out, "https://run/1"], { encoding: "utf8" });
      assert.equal(r.status, status, r.stdout + r.stderr);
      assert.match(r.stdout + r.stderr, says);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
}
