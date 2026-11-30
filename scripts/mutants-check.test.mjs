// The mutants check of a pull request as its job runs it (#383): the real script on what cargo-mutants left.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = join(import.meta.dirname, "mutants-check.mjs");
const mutant = { file: "a.rs", span: { start: { line: 3 } }, name: "a.rs:3:5: replace f with 0" };
const outcomes = (missed = 0, timeout = 0, caught = 2) => ({
  caught, missed, timeout, unviable: 0,
  outcomes: [
    ...Array.from({ length: missed }, () => ({ summary: "MissedMutant", scenario: { Mutant: mutant } })),
    ...Array.from({ length: timeout }, () => ({ summary: "Timeout", scenario: { Mutant: mutant } })),
  ],
});
// [name, Rust changed, exit file or null, outcomes or null, job exit, what it says]
const jobCases = [
  ["no Rust file: nothing to mutate", false, "0", null, 0, /mutants: none in this diff/],
  ["test-only diff with source mutants caught", true, "0", outcomes(), 0, /caught 2, missed 0/],
  ["none", true, "0", outcomes(0, 0, 0), 1, /none in a Rust diff/],
  ["timeout", true, "3", outcomes(0, 1), 1, /timeout 1/],
  ["missing outcomes", true, "0", null, 1, /no outcomes file/],
  ["a mutant missed", true, "2", outcomes(1), 1, /1 mutant\(s\) missed/],
  ["the job left no result", true, null, null, 1, /the job left no result/],
  ["cargo mutants failed", true, "1", null, 1, /cargo mutants failed \(exit 1\)/],
];
for (const [name, rust, exit, given, status, says] of jobCases) {
  test(`mutants check: ${name}: exit ${status}`, () => {
    const out = mkdtempSync(join(tmpdir(), "mutants-check-"));
    try {
      if (exit !== null) writeFileSync(join(out, "exit"), `${exit}\n`);
      if (given) {
        mkdirSync(join(out, "mutants.out"));
        writeFileSync(join(out, "mutants.out", "outcomes.json"), JSON.stringify(given));
      }
      const r = spawnSync(process.execPath, [script, out, "https://run/1", String(rust)], { encoding: "utf8" });
      assert.equal(r.status, status, r.stdout + r.stderr);
      assert.match(r.stdout + r.stderr, says);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
}
