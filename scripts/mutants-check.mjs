// The mutants check of a pull request (#383): reads what cargo-mutants left in <out> and fails the job when the
// change cannot merge. `.github/workflows/mutants-diff.yml` runs it; verify.mjs decides.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mutantsReport, mutantsVerdict } from "./verify.mjs";

const [out, run] = process.argv.slice(2);
const exit = join(out, "exit");
const file = join(out, "mutants.out", "outcomes.json");
const status = existsSync(exit) ? Number(readFileSync(exit, "utf8").trim()) : null;
const report = mutantsReport({ status, outcomes: existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null, run });
console.log(report.text);
const verdict = mutantsVerdict(report);
if (!verdict.ok) {
  console.error(`mutants: ${verdict.why}`);
  process.exit(1);
}
