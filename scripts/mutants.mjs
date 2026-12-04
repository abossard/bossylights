// Nightly mutation testing on the calculation crates and outputs (docs/coding.md, rule 8).
// Prints the score; with GITHUB_STEP_SUMMARY set, also writes it there. Missed mutants are a
// number to watch, not a failure. A score requires a successful invocation and a fresh result.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CRATES } from "./layers.mjs";
import { CALCULATION_KINDS, mutationReport } from "./scorecard.mjs";

const MISSED = 2;
const TIMEOUT = 3;

// The calculation scope uses cargo-mutants' default parent (the workspace root).
const env = { ...process.env };
delete env.CARGO_MUTANTS_OUTPUT;

function freshOutcomes(file, previous) {
  const current = statSync(file, { bigint: true });
  // Cargo rotates the old directory before writing the new file. The old inode is still in use.
  if (previous?.dev === current.dev && previous.ino === current.ino) {
    throw new Error("stale result: cargo mutants did not replace the previous file");
  }
  const outcomes = JSON.parse(readFileSync(file, "utf8"));
  for (const key of ["caught", "missed", "timeout", "unviable"]) {
    if (!Number.isSafeInteger(outcomes?.[key]) || outcomes[key] < 0) {
      throw new Error(`invalid result: ${key} must be a nonnegative integer`);
    }
  }
  return outcomes;
}

function runScope(scope, crates, output = ".") {
  const file = join(output, "mutants.out", "outcomes.json");
  const destination = output === "." ? [] : ["--output", output];
  const packages = crates.flatMap((name) => ["--package", name]);
  try {
    const previous = statSync(file, { bigint: true, throwIfNoEntry: false });
    const run = spawnSync("cargo", ["mutants", "--no-shuffle", ...destination, ...packages], { env, stdio: "inherit" });
    if (run.error) throw run.error;
    if (run.signal) throw new Error(`cargo mutants stopped on ${run.signal}`);
    if (![0, MISSED, TIMEOUT].includes(run.status)) {
      throw new Error(`cargo mutants failed (exit ${run.status})`);
    }

    const markdown = mutationReport(crates, freshOutcomes(file, previous));
    console.log(markdown);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
    return true;
  } catch (error) {
    console.error(`mutants: ${scope}: ${file}: ${error.message}`);
    return false;
  }
}

const calculations = Object.keys(CRATES).filter((name) => CALCULATION_KINDS.includes(CRATES[name].kind));
if (!runScope("calculation", calculations) || !runScope("outputs", ["outputs"], "mutants.out-outputs")) {
  process.exitCode = 1;
}
