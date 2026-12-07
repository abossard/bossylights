// Run all source-diff mutants. When the diff only changes tests, compare a bounded panel from their measured reach.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mutationKey, mutationPanel } from "./mutation-panel.mjs";
import { readMutants } from "./mutants-check.mjs";
import { countForSummary, mutantsReport, mutantsVerdict } from "./mutants-common.mjs";

function list(root, name, scope = []) {
  const result = execFileSync("cargo", ["mutants", "--package", name, "--list", "--json", ...scope], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024,
  }).trim();
  // cargo-mutants 27 writes zero bytes on a successful empty --in-diff listing.
  return result ? JSON.parse(result) : [];
}

const mutantRows = (outcomes) => outcomes.filter((row) => row.scenario?.Mutant);
export function requireComplete(expected, result) {
  const names = (items) => items.map((m) => m.name).sort();
  const actual = names(mutantRows(result.outcomes).map((row) => row.scenario.Mutant));
  if (!result.end_time || JSON.stringify(actual) !== JSON.stringify(names(expected))) {
    throw new Error(`incomplete mutation evidence: expected ${expected.length} outcomes, received ${actual.length}`);
  }
}

// cargo-mutants 27.1.0 ignores --re for StructField mutants (src/visit.rs:747), so an exact run
// also tests those of the visited files. Judge only the selected ones; any other extra is refused.
export function selectedOutcomes(expected, result) {
  const names = new Set(expected.map((m) => m.name));
  const extra = mutantRows(result.outcomes).filter((row) => !names.has(row.scenario.Mutant.name));
  const stray = extra.filter((row) => row.scenario.Mutant.genre !== "StructField");
  if (stray.length) throw new Error(`cargo mutants ran ${stray.length} unselected mutant(s): ${stray[0].scenario.Mutant.name}`);
  const outcomes = result.outcomes.filter((row) => !extra.includes(row));
  const counts = { caught: 0, missed: 0, timeout: 0, unviable: 0 };
  for (const row of mutantRows(outcomes)) counts[countForSummary.get(row.summary)]++;
  const total_mutants = counts.caught + counts.missed + counts.timeout + counts.unviable;
  return { ...result, ...counts, total_mutants, outcomes };
}

// One physical change can be built by multiple Cargo targets. Every comparison must agree.
export function inheritedMisses(headMisses, baseRows) {
  const statuses = new Map();
  for (const row of mutantRows(baseRows)) {
    const key = mutationKey(row.scenario.Mutant);
    if (!statuses.has(key)) statuses.set(key, new Set());
    statuses.get(key).add(row.summary);
  }
  return headMisses.filter((row) => {
    const seen = statuses.get(mutationKey(row.scenario.Mutant));
    return seen?.size === 1 && seen.has("MissedMutant");
  }).length;
}

function run(root, name, scope, expected, out, url) {
  mkdirSync(out, { recursive: true });
  const proc = spawnSync("cargo", ["mutants", "--package", name, ...scope, "--no-shuffle", "--in-place", "--output", out], {
    cwd: root, stdio: "inherit",
  });
  if (proc.status === null) throw new Error(`cargo mutants stopped: ${proc.error ?? proc.signal}`);
  writeFileSync(join(out, "exit"), String(proc.status));
  const read = readMutants(out, url);
  if (!read.report.ok) throw new Error(read.report.text); // the whole run's exit code agrees with its outcomes
  const outcomes = selectedOutcomes(expected, read.outcomes);
  writeFileSync(join(out, "selected.json"), JSON.stringify(outcomes));
  const status = outcomes.timeout > 0 ? 3 : outcomes.missed > 0 ? 2 : 0;
  const report = mutantsReport({ status, outcomes, run: url });
  if (!report.ok) throw new Error(report.text);
  console.log(report.text);
  requireComplete(expected, outcomes);
  if (report.counts.timeout) throw new Error(`${report.counts.timeout} mutant(s) timed out`);
  return { report, rows: mutantRows(outcomes.outcomes) };
}

function requireVerdict(report, inherited = 0) {
  const verdict = mutantsVerdict(report, inherited);
  if (!verdict.ok) throw new Error(verdict.why);
}

function exactRun(root, name, candidates, selected, out, url) {
  const names = new Set(selected.map((m) => m.name));
  const escaped = [...names].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const files = [...new Set(selected.map((m) => m.file))].flatMap((file) => ["--file", file]);
  return run(root, name, [...files, "--re", `^(?:${escaped.join("|")})$`], candidates.filter((m) => names.has(m.name)), out, url);
}

async function reach(root, name, files, out, revision, options) {
  const { coveredRegions } = await import("./mutants-reach.mjs");
  mkdirSync(out, { recursive: true });
  const scratch = mkdtempSync(join(out, revision + "-coverage-"));
  try {
    const regions = coveredRegions(root, name, files, scratch, options);
    writeFileSync(join(out, revision + "-regions.json"), JSON.stringify(regions));
    return regions;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export async function checkPackage({ head, base, name, files, diff, out, url }) {
  const diffScope = ["--in-diff", diff];
  const direct = list(head, name, diffScope);
  if (direct.length) {
    const { report } = run(head, name, diffScope, direct, join(out, "diff"), url);
    // Only an entirely unviable, completed diff run qualifies for coverage fallback.
    if (report.counts.unviable !== direct.length) return requireVerdict(report);
  }
  const options = { wholePackage: direct.length > 0 }; // every direct mutant failed to compile
  const headCandidates = list(head, name);
  const headReach = await reach(head, name, files, out, "head", options);
  const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--format-version=1", "--no-deps", "--locked"], { cwd: base, encoding: "utf8" }));
  const existed = metadata.packages.some((p) => p.name === name);
  const baseCandidates = existed ? list(base, name) : [];
  const baseReach = existed ? await reach(base, name, files, out, "base", options) : [];
  const { selected, eligible } = mutationPanel({ headCandidates, baseCandidates, headReach, baseReach, excludeKeys: direct.map(mutationKey) });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "panel.json"), JSON.stringify({ package: name, eligible, selected: selected.map((m) => m.name) }, null, 2));
  console.log(`mutants: ${name}: checking ${selected.length} of ${eligible} eligible covered mutations`);
  if (!selected.length) throw new Error("no covered mutation available for this required run");
  const headResult = exactRun(head, name, headCandidates, selected, join(out, "head"), url);
  const missed = headResult.rows.filter((row) => row.summary === "MissedMutant");
  if (!missed.length || !headResult.report.counts.caught) return requireVerdict(headResult.report);
  const missedKeys = new Set(missed.map((row) => mutationKey(row.scenario.Mutant)));
  const compare = baseCandidates.filter((m) => missedKeys.has(mutationKey(m)));
  const baseRows = compare.length ? exactRun(base, name, baseCandidates, compare, join(out, "base"), url).rows : [];
  const inherited = inheritedMisses(missed, baseRows);
  console.log(`mutants: ${inherited} of ${missed.length} PR misses also missed on the merge base`);
  requireVerdict(headResult.report, inherited);
}
