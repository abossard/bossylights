// Runs every cargo-mutants mutation/test-package pair for changed package tests, then writes one verification artifact.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mutationPairsOf } from "./verify.mjs";

const CODES = [0, 2, 3];
const COUNTS = ["caught", "missed", "timeout", "unviable"];
const SUMMARIES = { CaughtMutant: "caught", MissedMutant: "missed", Timeout: "timeout", Unviable: "unviable" };

function ownersOf(text) {
  if (typeof text !== "string" || text === "") throw new Error("mutants: package mode needs packages and no base");
  const owners = text.split(",");
  if (owners.some((owner) => owner === "")) throw new Error("mutants: invalid empty package name");
  return owners;
}

function metadataOf() {
  const metadata = spawnSync("cargo", ["metadata", "-q", "--format-version", "1", "--no-deps", "--locked"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (metadata.status !== 0) throw new Error(`cargo metadata failed (exit ${metadata.status ?? 1})`);
  const parsed = JSON.parse(metadata.stdout);
  if (!Array.isArray(parsed.packages)) throw new Error("cargo metadata has no packages array");
  return parsed.packages;
}

function reportOf(path) {
  const report = JSON.parse(readFileSync(path, "utf8"));
  if (!COUNTS.every((key) => Number.isInteger(report[key]) && report[key] >= 0) || !Array.isArray(report.outcomes)) {
    throw new Error(`invalid cargo-mutants outcomes: ${path}`);
  }
  const actual = { caught: 0, missed: 0, timeout: 0, unviable: 0 };
  for (const outcome of report.outcomes) {
    const key = SUMMARIES[outcome?.summary];
    if (!key) throw new Error(`invalid cargo-mutants outcome summary: ${path}`);
    actual[key]++;
  }
  if (!COUNTS.every((key) => actual[key] === report[key])) throw new Error(`cargo-mutants outcome counts disagree: ${path}`);
  return report;
}

function addReport(total, report) {
  for (const key of COUNTS) total[key] += report[key];
  total.outcomes.push(...report.outcomes);
}

function runPair(pair, output) {
  mkdirSync(output);
  const args = [
    "env", `PATH=${process.env.PATH ?? ""}`, `HOME=${process.env.HOME ?? ""}`,
    `CARGO_INCREMENTAL=${process.env.CARGO_INCREMENTAL ?? ""}`,
    "systemd-run", "--scope", "--quiet", `--uid=${process.getuid()}`, `--gid=${process.getgid()}`,
    "-p", "MemoryMax=12G", "-p", "MemorySwapMax=0", "-p", "OOMPolicy=continue",
    "cargo", "mutants", "--no-shuffle", "--in-place", "--all-features", "--package", pair.package,
    ...(pair.testPackage === null ? [] : ["--test-package", pair.testPackage]),
    "--output", output,
  ];
  console.log(`mutants: ${pair.package}${pair.testPackage === null ? "" : ` with tests from ${pair.testPackage}`}`);
  const done = spawnSync("sudo", args, { stdio: "inherit" });
  if (!CODES.includes(done.status)) {
    const error = new Error(`cargo mutants failed (exit ${done.status ?? done.error ?? 1})`);
    error.exitCode = Number.isInteger(done.status) && done.status > 0 ? done.status : 1;
    throw error;
  }
  const report = reportOf(join(output, "mutants.out", "outcomes.json"));
  const consistent = (done.status === 0 && report.missed === 0 && report.timeout === 0)
    || (done.status === 2 && report.missed > 0 && report.timeout === 0)
    || (done.status === 3 && report.timeout > 0);
  if (!consistent) throw new Error(`cargo-mutants status ${done.status} disagrees with ${output}`);
  return report;
}

function writeExit(path, status) {
  writeFileSync(path, `${status}\n`, { flag: "wx" });
}

function main() {
  const runnerTemp = process.env.RUNNER_TEMP;
  if (!runnerTemp) throw new Error("RUNNER_TEMP is not set");
  let owners;
  try {
    owners = ownersOf(process.env.PACKAGES);
  } catch (error) {
    error.exitCode = 2;
    throw error;
  }
  const packages = metadataOf();
  let pairs;
  try {
    pairs = mutationPairsOf(owners, packages);
  } catch (error) {
    error.exitCode = 2;
    throw error;
  }
  const out = join(runnerTemp, "out");
  const runs = join(runnerTemp, "package-mutants");
  mkdirSync(out);
  mkdirSync(runs);
  try {
    const total = { caught: 0, missed: 0, timeout: 0, unviable: 0, outcomes: [] };
    for (const [index, pair] of pairs.entries()) addReport(total, runPair(pair, join(runs, String(index))));
    const status = total.timeout > 0 ? 3 : total.missed > 0 ? 2 : 0;
    mkdirSync(join(out, "mutants.out"));
    writeFileSync(join(out, "mutants.out", "outcomes.json"), `${JSON.stringify(total, null, 2)}\n`, { flag: "wx" });
    writeExit(join(out, "exit"), status);
  } catch (error) {
    const status = Number.isInteger(error.exitCode) && error.exitCode > 0 ? error.exitCode : 1;
    writeExit(join(out, "exit"), status);
    error.exitCode = status;
    throw error;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    main();
  } catch (error) {
    console.error(`mutants: ${error.message}`);
    process.exitCode = error.exitCode ?? 1;
  }
}
