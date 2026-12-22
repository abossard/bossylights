// History can change order only. A retry uses a different, input-bound record.
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const object = (v) => v && typeof v === "object" && !Array.isArray(v);
const target = (s) => typeof s === "string" && /^\w[\w-]*$/.test(s);
const qualified = (s) => typeof s === "string" && /^\w+(?:::\w+)*$/.test(s);
const conclusive = (status) => ["caught", "caughtUi", "unviable"].includes(status);
// The name of a function as cargo-mutants gives it, for example `Sender::blackout` or `<impl Device for Udp<P>>::take`.
const fnName = (s) => typeof s === "string" && /^(?:<impl [\w<> ]+>|\w+(?:<\w+>)?)(?:::\w+)*$/.test(s);
const defaults = { scope: "all", firstPass: "all", critical: [], history: false, checkpoints: false };

export function practices({ practice = {}, crates = {} } = {}) {
  function options(path, fields, parent) {
    const p = { ...parent, ...fields };
    if (!object(fields) || Object.keys(fields).some((k) => !Object.hasOwn(defaults, k)) || !["site", "all"].includes(p.firstPass) || !["critical", "all"].includes(p.scope)
      || !Array.isArray(p.critical) || !p.critical.every(fnName) || typeof p.history !== "boolean" || typeof p.checkpoints !== "boolean")
      throw new Error(`Invalid mutation practice in mutants.${path}.`);
    return p;
  }
  const base = options("practice", practice, defaults), overrides = new Map();
  if (!object(crates)) throw new Error("Invalid mutants.crates.");
  for (const [name, fields] of Object.entries(crates)) {
    if (!target(name)) throw new Error(`Invalid crate name in mutants.crates: ${name}.`);
    overrides.set(name, options(`crates.${name}`, fields, base));
  }
  return (crate) => overrides.get(crate) ?? base;
}

/** The names that the scope of their crate selects. */
export const inScope = (details, policy) => details.filter(({ file, function: fn }) => {
  const p = policy(file.split("/")[1]);
  return p.scope === "all" || p.critical.includes(fn?.function_name);
}).map((m) => m.name);

// Pick the same representative regardless of the order in the list. Keep every other name for the second batch.
export function firstSelection(details, policy, history = {}) {
  const first = new Set(), sites = new Map();
  for (const { name, file, function: fn } of details) {
    const p = policy(file.split("/")[1]), prior = p.history && history[name];
    if (p.firstPass === "all" || p.critical.includes(fn?.function_name) || (prior && !conclusive(prior.status))) first.add(name);
    const site = name.slice(0, name.indexOf(": "));
    if (!sites.has(site) || name < sites.get(site)) sites.set(site, name);
  }
  for (const name of sites.values()) first.add(name);
  return first;
}

// Only literal Rust test paths and Cargo target names enter a filter, including those read from disk.
// This is a priority profile, never a test selector. Nextest uses the first matching override.
export function priorities(names, history, binaries) {
  const known = new Set();
  for (const name of names) {
    const old = history[name];
    if (!Array.isArray(old?.detectors)) continue;
    for (const d of old.detectors) if (target(d?.binary) && qualified(d.test)) known.add(`(binary(=${d.binary}) & test(=${d.test}))`);
  }
  const changed = binaries.filter(target).map((b) => `binary(=${b})`);
  return [[...known].sort().join(" | "), changed.join(" | ")].flatMap((filter, i) => filter ? [
    "[[profile.desk.overrides]]", `filter = '${filter}'`, `priority = ${i ? 50 : 100}`, "",
  ] : []);
}

function detectors(log, crate, nextest) {
  const found = new Map();
  const add = (binary, test) => found.set(`${binary}:${test}`, { binary, test });
  if (nextest) {
    for (const [, pkg, binary, test] of log.matchAll(/^\s*FAIL +\[[^\n\]]+\] +(?:\( *\d+\/\d+\) +)?([\w-]+)::([\w-]+) +(\S+) *$/gm))
      if (pkg === crate) add(binary, test);
  } else {
    // Cargo's verbose output prints the hashed executable. Its rerun hint names the integration target.
    const hints = [...log.matchAll(/^error: test failed, to rerun pass `-p ([\w-]+) --test ([\w-]+)`$/gm)];
    let binary = hints.length === 1 && hints[0][1] === crate ? hints[0][2] : null;
    for (const line of log.split("\n")) {
      const running = /^\s*Running tests\/([\w-]+)\.rs\b/.exec(line);
      if (running) binary = running[1];
      const failure = /^test (\S+) \.\.\. FAILED$/.exec(line);
      if (binary && failure) add(binary, failure[1]);
    }
  }
  return [...found.values()];
}

// An exit code alone proves neither a compiler rejection nor a test failure. In particular, Cargo
// uses 101 for OS errors as well, and cargo-mutants can label a failed nextest discovery Unviable.
export function classify(folder, o, nextest, started = 0, expectedDiff) {
  const phases = o.phase_results, invalid = { issue: `Missing or invalid ${o.summary} proof.` };
  if (expectedDiff !== undefined) {
    if (typeof expectedDiff !== "string" || !expectedDiff || !/^diff\/[^/\r\n]+\.diff$/.test(o.diff_path)) return invalid;
    try {
      const path = join(folder, o.diff_path), stat = lstatSync(path);
      if (!stat.isFile() || stat.mtimeMs < started || readFileSync(path, "utf8") !== expectedDiff) return invalid;
    } catch { return { issue: `Cannot read ${o.diff_path}.` }; }
  }
  if (!Array.isArray(phases) || (phases.length !== 1 && !(phases.length === 2 && phases[0]?.phase === "Build"
      && phases[0].process_status === "Success"))) return invalid;
  const { phase, process_status: status } = phases.at(-1) ?? {};
  if (o.summary === "Timeout" && ["Build", "Test"].includes(phase) && status === "Timeout") return { status: "timeout" };
  if (o.summary === "MissedMutant" && phase === "Test" && status === "Success") return { status: "noUi" };
  const build = o.summary === "Unviable", code = !build && nextest ? 100 : 101;
  if ((!build && o.summary !== "CaughtMutant") || phase !== (build ? "Build" : "Test") || status?.Failure !== code
      || Object.keys(status).length !== 1 || !/^log\/[^/\r\n]+\.log$/.test(o.log_path)) return invalid;
  let log;
  try {
    const path = join(folder, o.log_path), stat = lstatSync(path);
    if (!stat.isFile() || stat.mtimeMs < started) return invalid;
    log = stripVTControlCharacters(readFileSync(path, "utf8")).trimEnd();
  } catch { return { issue: `Cannot read ${o.log_path}.` }; }
  const title = /^\s*\*\*\* (crates\/.+)$/m.exec(log)?.[1];
  if ((title && title !== o.scenario.Mutant.name) || !log.endsWith(`*** result: Failure(${code})`)) return invalid;
  const errors = log.match(/^error: .+$/gm) ?? [];
  if (build) {
    const diagnostic = /^error\[E\d{4}\]: .+$/m.exec(log)?.[0] ?? /^error: `\|\|` operators are not supported in let chain conditions$/m.exec(log)?.[0];
    const other = errors.find((line) => line !== diagnostic && !/^error: (?:could not compile .+ due to \d+ previous error|command `.+cargo .+ test --no-run .+` exited with code 101$)/.test(line));
    if (!diagnostic || other || !errors.some((line) => line.startsWith("error: could not compile ")))
      return { issue: other ?? "No Rust compiler diagnostic." };
    return { status: "unviable", diagnostic };
  }
  const other = errors.find((line) => !/^error: (?:test failed, to rerun pass `[^`]+`|test run failed)$/.test(line));
  if (other) return { issue: other };
  const failed = detectors(log, o.scenario.Mutant.file.split("/")[1], nextest);
  return failed.length ? { status: "caught", detectors: failed } : { issue: "No named test failure." };
}

export function save(path, value) {
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(value) + "\n", { flag: "wx" });
  renameSync(temp, path);
}

// Bind the exact completed subset and its evidence to the inputs. Ignore older, partial or edited records.
export const checksum = (data) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
export function snapshot(inputs, results, proofs, include = () => true) {
  const entries = [...results].filter(([name, status]) => conclusive(status) && include(name));
  const data = { ...inputs, results: Object.fromEntries(entries), proofs: Object.fromEntries(entries.map(([n]) => [n, proofs.get(n)])) };
  return { ...data, checksum: checksum(data) };
}

export function resume(record, key, selected, results, proofs) {
  if (!key || record?.key !== key || !object(record.results) || !object(record.proofs)) return;
  const { checksum: expected, ...data } = record;
  if (checksum(data) !== expected) return;
  for (const name of selected) {
    const status = data.results[name], proof = data.proofs[name];
    if (!conclusive(status) || proof?.status !== status) continue;
    results.set(name, status);
    proofs.set(name, proof);
  }
}

export function evidence(details, first, results, proofs) {
  const selected = [], counts = {}, firstCounts = {}, faults = {}, groups = new Map();
  for (const { name, file, function: fn } of details) {
    selected.push(name);
    const status = results.get(name) ?? "missing", func = fn?.function_name ?? "";
    counts[status] = (counts[status] ?? 0) + 1;
    if (first.has(name)) firstCounts[status] = (firstCounts[status] ?? 0) + 1;
    faults[name] = { ...proofs.get(name), status, pass: first.has(name) ? "first" : "remainder" };
    if (status !== "survived" && status !== "noUi") continue;
    const key = `${file}:${func}`;
    if (!groups.has(key)) groups.set(key, { file, function: func, names: [] });
    groups.get(key).names.push(name);
  }
  return { selected, firstPass: first.size, full: selected.length, firstCounts, counts, faults, groups: [...groups.values()] };
}
