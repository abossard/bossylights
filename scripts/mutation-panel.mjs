// A test-only PR compares the same mutations on both revisions. Coverage decides which
// mutations are relevant; a fixed window bounds the work before any outcomes are known.
import { createHash } from "node:crypto";

/** Identify the edit across insertions above its enclosing function. A file-scope edit must be unique by description, column and span length. */
export function mutationKey(mutant) {
  const { file, function: fn, genre, name, span: { start, end } } = mutant;
  const prefix = `${file}:${start.line}:${start.column}: `;
  if (!name.startsWith(prefix)) throw new Error(`mutation location disagrees with its name: ${name}`);
  const line = fn?.span.start.line ?? start.line;
  return JSON.stringify([mutant.package, file, fn?.function_name ?? null, fn?.return_type ?? null, genre,
    start.line - line, start.column, end.line - line, end.column, name.slice(prefix.length)]);
}

const comparePosition = (a, b) => a.line - b.line || a.column - b.column;
const hash = (key) => createHash("sha256").update(key).digest("hex");

function regionsByFile(keys) {
  const regions = new Map();
  for (const key of keys) {
    const match = /^(.*):(\d+):(\d+)-(\d+):(\d+)$/.exec(key);
    if (!match) throw new Error(`invalid Rust coverage region: ${key}`);
    const [, file, l1, c1, l2, c2] = match;
    const span = { start: { line: Number(l1), column: Number(c1) }, end: { line: Number(l2), column: Number(c2) } };
    if (comparePosition(span.start, span.end) >= 0) continue;
    if (!regions.has(file)) regions.set(file, []);
    regions.get(file).push(span);
  }
  return regions;
}

function reached(mutant, regions) {
  const { start, end } = mutant.span;
  const operator = mutant.genre === "BinaryOperator" || mutant.genre === "UnaryOperator";
  return regions.get(mutant.file)?.some((region) =>
    comparePosition(start, region.end) < 0 &&
    (operator ? comparePosition(region.start, start) <= 0 : comparePosition(region.start, end) < 0));
}

function byKey(candidates) {
  const groups = new Map();
  for (const mutant of candidates) {
    const key = mutationKey(mutant);
    if (!groups.has(key)) groups.set(key, new Map());
    // cargo-mutants can list one source edit twice when two targets include the same module.
    groups.get(key).set(mutant.name, mutant);
  }
  return groups;
}

// First item of each group, then the second item of each and so on. Hashing names avoids
// favouring the first path in the repository when there are more groups than slots.
function roundRobin(items, groupOf) {
  const groups = Map.groupBy(items, groupOf);
  const rows = [...groups].map(([key, members]) => ({ order: hash(key), members }));
  rows.sort((a, b) => a.order.localeCompare(b.order));
  return rows.flatMap(({ members }) => members.map((item, index) => ({ item, index })))
    .sort((a, b) => a.index - b.index).map(({ item }) => item);
}

/** Coverage keys are rustReach's "file:l1:c1-l2:c2". eligible counts candidates after exclusions and before the limit. */
export function mutationPanel({ headCandidates, baseCandidates, headReach, baseReach, limit = 12, excludeKeys = [] }) {
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error("panel limit must be a nonnegative integer");
  const head = byKey(headCandidates);
  const base = byKey(baseCandidates);
  const headRegions = regionsByFile(headReach);
  const baseRegions = regionsByFile(baseReach);
  const excluded = new Set(excludeKeys);
  const eligible = [];
  for (const [key, headLocations] of head) {
    if (excluded.has(key)) continue;
    const baseLocations = base.get(key);
    const current = [...headLocations.values()];
    const before = baseLocations ? [...baseLocations.values()] : [];
    if (!current.some((m) => reached(m, headRegions)) && !before.some((m) => reached(m, baseRegions))) continue;
    if (current.length > 1 || before.length > 1) throw new Error(`ambiguous mutation across revisions: ${current[0].name}`);
    eligible.push({ mutant: current[0], order: hash(key) });
  }
  eligible.sort((a, b) => a.order.localeCompare(b.order));
  const byFunction = roundRobin(eligible, ({ mutant }) => JSON.stringify([mutant.file, mutant.function?.function_name]));
  const byFile = roundRobin(byFunction, ({ mutant }) => mutant.file);
  return { selected: byFile.slice(0, limit).map(({ mutant }) => mutant), eligible: eligible.length };
}
