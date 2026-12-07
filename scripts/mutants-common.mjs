import { posix } from "node:path";

/**
 * The paths outside its own folder that a crate's sources name: every string literal with "../" in it. In #[path] and
 * include!, include_bytes!, include_str! it is from the file's folder; anywhere else from the crate's folder, where
 * cargo runs its tests (CARGO_MANIFEST_DIR). sources: [{ path, text }], paths from the repository root.
 * A changed file under one of them reaches the crate.
 */
export function readsOf(dir, sources) {
  const reads = new Set();
  for (const { path, text } of sources) {
    for (const [, before, literal] of text.matchAll(/(#\[path\s*=\s*|include(?:_bytes|_str)?!\(\s*)?"([^"\n]*\.\.\/[^"\n]*)"/g)) {
      const target = posix.normalize(posix.join(before ? posix.dirname(path) : dir, literal.replace(/^\/+/, "")));
      if (!target.startsWith("../") && !target.startsWith(`${dir}/`)) reads.add(target);
    }
  }
  return [...reads].sort();
}

/** cargo-mutants' outcomes.json as caught, missed (file:line), timeouts. Missed lines are always listed. */
export function mutantsSummary({ caught, missed, timeout, unviable, outcomes }) {
  const where = (kind) =>
    outcomes
      .filter((o) => o.summary === kind)
      .map((o) => `${o.scenario.Mutant.file}:${o.scenario.Mutant.span.start.line}  ${o.scenario.Mutant.name.split(": ").slice(1).join(": ")}`);
  const lines = [`mutants: caught ${caught}, missed ${missed}, timeout ${timeout}, unviable ${unviable}`];
  for (const w of where("MissedMutant")) lines.push(`  missed  ${w}`);
  for (const w of where("Timeout")) lines.push(`  timeout ${w}`);
  return lines.join("\n");
}

// cargo-mutants includes the baseline in the outcomes list, but excludes it from every mutant count.
export const countForSummary = new Map([
  ["CaughtMutant", "caught"], ["MissedMutant", "missed"], ["Timeout", "timeout"], ["Unviable", "unviable"],
]);

function countsOf(result) {
  if (!Array.isArray(result.outcomes)) return null;
  const counts = { caught: 0, missed: 0, timeout: 0, unviable: 0 };
  for (const entry of result.outcomes) {
    if (entry?.scenario === "Baseline" && entry.summary === "Success") continue;
    const key = countForSummary.get(entry?.summary);
    const mutant = entry?.scenario?.Mutant;
    const line = mutant?.span?.start?.line;
    if (!key || typeof mutant?.file !== "string" || !mutant.file || typeof mutant.name !== "string" || !mutant.name
      || !Number.isSafeInteger(line) || line < 1) return null;
    counts[key]++;
  }
  if (Object.keys(counts).some((key) => counts[key] !== result[key])) return null;
  const total = counts.caught + counts.missed + counts.timeout + counts.unviable;
  if (result.total_mutants !== total || result.success !== 0) return null;
  return counts;
}

// Read the evidence for a required run. ok means its report and exit code agree. The verdict judges its mutants.
export function mutantsReport({ status, outcomes, run }) {
  const fail = (why) => ({ ok: false, text: `mutants: ${why}: ${run}`, counts: null });
  if (status === null) return fail("the job left no result");
  if (!Number.isSafeInteger(status)) return fail("invalid exit code");
  if (![0, 2, 3].includes(status)) return fail(`cargo mutants failed (exit ${status})`);
  if (outcomes === null) return fail(`no outcomes file (cargo mutants exit ${status})`);
  const counts = countsOf(outcomes);
  if (!counts) return fail("invalid outcomes from cargo mutants");

  const summary = mutantsSummary(outcomes);
  // cargo-mutants reports a timeout ahead of a miss when both occur.
  const expectedStatus = counts.timeout > 0 ? 3 : counts.missed > 0 ? 2 : 0;
  if (status !== expectedStatus) return fail(`cargo mutants exit ${status} disagrees with its outcomes\n${summary}`);
  return { ok: true, text: `${summary}\n  run     ${run}`, counts };
}

/**
 * Whether the mutants check of a pull request passes (#383): report is what mutantsReport gave.
 * { ok, why }: why says what blocks the merge, or null.
 */
export function mutantsVerdict(report, inheritedMisses = 0) {
  if (!report.ok) return { ok: false, why: report.text };
  const { caught, missed, timeout } = report.counts;
  if (missed > inheritedMisses) return { ok: false, why: `${missed - inheritedMisses} mutant(s) missed: kill each, or pin it where it lives with why (#[mutants::skip], .cargo/mutants.toml)` };
  if (timeout > 0) return { ok: false, why: `${timeout} mutant(s) timed out` };
  if (caught === 0) return { ok: false, why: "no mutant caught in this required run" };
  return { ok: true, why: null };
}
