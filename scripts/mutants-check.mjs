// Read cargo-mutants evidence once for both the direct-diff and coverage checks.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mutantsReport, mutantsVerdict } from "./mutants-common.mjs";

export function readMutants(out, run) {
  const exit = join(out, "exit");
  const file = join(out, "mutants.out", "outcomes.json");
  const exitCode = existsSync(exit) ? readFileSync(exit, "utf8").trim() : null;
  const status = /^(0|[1-9]\d*)$/.test(exitCode) ? Number(exitCode) : exitCode;
  let outcomes = null;
  if (existsSync(file)) {
    try {
      outcomes = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      throw new Error(`invalid outcomes in ${file}: ${error.message}`);
    }
  }
  return { outcomes, report: mutantsReport({ status, outcomes, run }) };
}

if (import.meta.main) {
  const { report } = readMutants(...process.argv.slice(2));
  const verdict = mutantsVerdict(report);
  if (report.ok) console.log(report.text);
  if (!verdict.ok) {
    console.error(verdict.why);
    process.exitCode = 1;
  }
}
