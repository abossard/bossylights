// Nightly mutation testing on the calculation crates and outputs (docs/coding.md, rule 8).
// Prints the score; with GITHUB_STEP_SUMMARY set, also writes it there. Missed mutants are a
// number to watch, not a failure; the run fails only when cargo-mutants itself fails.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CRATES } from "./layers.mjs";
import { CALCULATION_KINDS, mutationReport } from "./scorecard.mjs";

const MISSED = 2;
const TIMEOUT = 3;

function runScope(crates, output = ".") {
  const destination = output === "." ? [] : ["--output", output];
  const packages = crates.flatMap((name) => ["--package", name]);
  const run = spawnSync("cargo", ["mutants", "--no-shuffle", ...destination, ...packages], { stdio: "inherit" });
  if (![0, MISSED, TIMEOUT].includes(run.status)) {
    console.error(`mutants: cargo mutants failed (exit ${run.status ?? run.error})`);
    process.exit(1);
  }

  const outcomes = JSON.parse(readFileSync(join(output, "mutants.out", "outcomes.json"), "utf8"));
  const markdown = mutationReport(crates, outcomes);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

const calculations = Object.keys(CRATES).filter((name) => CALCULATION_KINDS.includes(CRATES[name].kind));
runScope(calculations);
runScope(["outputs"], "mutants.out-outputs");
