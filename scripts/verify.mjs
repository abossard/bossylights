// Calculations for `npm run verify` (docs/agents/orchestration.md, worker step 5): no files, no processes.
import { posix } from "node:path";

/** The suites `npm test` chains, in order: ["test:checks", ...]. */
export function suitesOf(testScript) {
  return testScript.split("&&").map((part) => part.trim().replace(/^npm run /, ""));
}

// What a change can reach (#315 G4). A path that matches no row reaches everything.
const EVERYTHING = [/^Cargo\.(toml|lock)$/, /^rust-toolchain/, /^\.cargo\//, /^scripts\//, /^package(-lock)?\.json$/, /^\.github\//];
const WORDS = [/^docs\//, /^[^/]+\.md$/, /^mockups\//, /^spikes\//, /^LICENSE$/];
const UI = [/^ui\//, /^e2e\//];
const UI_CRATES = ["shell", "wire"];

/**
 * Which cargo-mutants mode the changed Rust files need. Production or build sources need an in-diff run. Crate
 * tests/examples mutate their owning packages. No Rust means mutants is not applicable, not "nothing in the diff".
 * crates: [{ name, dir }] in cargo metadata order.
 */
export function mutationScopeOf(files, crates) {
  const packages = new Set();
  for (const file of files) {
    const owner = [...crates]
      .sort((a, b) => b.dir.length - a.dir.length)
      .find((crate) => crate.dir === "" || crate.dir === "." || file.startsWith(`${crate.dir}/`));
    const relative = owner && owner.dir !== "" && owner.dir !== "." ? file.slice(owner.dir.length + 1) : file;
    const testOrExample = owner && /^(tests|examples)\//.test(relative);
    const readByTest = crates.some((crate) => crate.reads?.some((read) => file === read || file.startsWith(`${read}/`)));
    if (testOrExample && file.endsWith(".rs")) {
      packages.add(owner.name);
      continue;
    }
    if (testOrExample || readByTest) {
      for (const name of reachOf([file], crates).crates) packages.add(name);
      continue;
    }
    if (file.endsWith(".rs")) return { mode: "diff" };
  }
  if (packages.size === 0) return { mode: "none" };
  return { mode: "package", packages: [...new Set(crates.filter((crate) => packages.has(crate.name)).map((crate) => crate.name))] };
}

/**
 * The cargo-mutants package/test-package pairs needed for each owner of changed tests/examples. Each owner tests
 * itself, then every workspace package in its transitive dependency closure. Cargo metadata package order is not
 * assumed: direct dependency order makes the common, shallow pairs first. `packages` may be full cargo metadata
 * packages or { name, deps } values.
 */
export function mutationPairsOf(owners, packages) {
  const byName = new Map();
  for (const pkg of packages) {
    if (!pkg || typeof pkg.name !== "string" || pkg.name === "" || byName.has(pkg.name)) {
      throw new Error(`invalid or duplicate package in cargo metadata: ${pkg?.name ?? ""}`);
    }
    byName.set(pkg.name, pkg);
  }
  const pairs = [];
  const pairKeys = new Set();
  const add = (name, testPackage) => {
    const key = `${name}\0${testPackage ?? ""}`;
    if (!pairKeys.has(key)) {
      pairs.push({ package: name, testPackage });
      pairKeys.add(key);
    }
  };
  const ownerNames = new Set();
  for (const owner of owners) {
    if (typeof owner !== "string" || owner === "" || !byName.has(owner)) {
      throw new Error(`mutants: package is not in cargo metadata: ${owner}`);
    }
    if (ownerNames.has(owner)) throw new Error(`mutants: duplicate package: ${owner}`);
    ownerNames.add(owner);
    add(owner, null);
    const visited = new Set([owner]);
    const visit = (name) => {
      const pkg = byName.get(name);
      const dependencies = pkg.deps ?? pkg.dependencies ?? [];
      for (const dependency of dependencies) {
        const dependencyName = typeof dependency === "string" ? dependency : dependency?.name;
        if (!byName.has(dependencyName) || visited.has(dependencyName)) continue;
        visited.add(dependencyName);
        add(dependencyName, owner);
        visit(dependencyName);
      }
    };
    visit(owner);
  }
  return pairs;
}

/**
 * What the changed files can reach. crates: [{ name, dir, deps, reads }] with every workspace dependency, dev ones too,
 * and the paths outside its folder it reads (readsOf).
 * everything: a reason when the change reaches every check, else null. crates: the changed crates and every crate
 * that depends on them. ui: the UI, e2e and catalog suites.
 */
export function reachOf(files, crates) {
  const under = (file, path) => file === path || file.startsWith(`${path}/`);
  const readers = (file) => crates.filter((c) => under(file, c.dir) || c.reads.some((r) => under(file, r)));
  const wide = files.find((f) => EVERYTHING.some((r) => r.test(f)) || !(WORDS.some((r) => r.test(f)) || UI.some((r) => r.test(f)) || readers(f).length));
  if (wide) return { everything: wide, crates: crates.map((c) => c.name), ui: true };
  const reached = new Set(files.flatMap(readers).map((c) => c.name));
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of crates) {
      if (!reached.has(c.name) && c.deps.some((d) => reached.has(d))) grew = reached.add(c.name);
    }
  }
  const names = crates.map((c) => c.name).filter((n) => reached.has(n));
  return { everything: null, crates: names, ui: files.some((f) => UI.some((r) => r.test(f))) || names.some((n) => UI_CRATES.includes(n)) };
}

/**
 * The cargo commands of the test:rust script, narrowed to `crates`: --workspace becomes -p of each, a -p list keeps the
 * reached ones (none left: the command goes), any other command stays. [[program, ...args]].
 */
export function rustCommands(script, crates) {
  if (crates.length === 0) return [];
  return script.split("&&").flatMap((part) => {
    const words = part.trim().split(/\s+/);
    if (words.includes("--workspace")) return [words.flatMap((w) => (w === "--workspace" ? crates.flatMap((c) => ["-p", c]) : [w]))];
    if (!words.includes("-p")) return [words];
    const kept = words.filter((w, i) => w !== "-p" && words[i - 1] !== "-p");
    const named = words.filter((_, i) => words[i - 1] === "-p").filter((c) => crates.includes(c));
    return named.length ? [[...kept.slice(0, 2), ...named.flatMap((c) => ["-p", c]), ...kept.slice(2)]] : [];
  });
}

/**
 * The steps of a local check and what it leaves to CI. scripts: package.json scripts. steps: [{ name, command }],
 * left: the suites or crates CI checks alone.
 */
export function stepsOf(reach, scripts, allCrates) {
  const suites = suitesOf(scripts.test);
  const npm = (suite) => ({ name: suite, command: ["npm", "run", suite] });
  if (reach.everything) return { steps: suites.map(npm), left: [] };
  const rust = rustCommands(scripts["test:rust"], reach.crates).map((command) => ({ name: `test:rust: ${command.slice(0, 2).join(" ")}`, command }));
  const ui = ["test:ui", "test:e2e", "test:catalog"];
  const steps = suites.flatMap((s) => (s === "test:checks" ? [npm(s)] : s === "test:rust" ? rust : reach.ui && ui.includes(s) ? [npm(s)] : []));
  const otherCrates = allCrates.filter((c) => !reach.crates.includes(c));
  const left = suites.flatMap((s) => (s === "test:rust" ? (otherCrates.length ? [`test:rust for ${otherCrates.join(", ")}`] : []) : steps.some((t) => t.name === s) ? [] : [s]));
  return { steps, left };
}

/** Arguments: <commit> and an optional --mutants. Throws the usage text otherwise. */
export function parseArgs(argv) {
  const mutants = argv.includes("--mutants");
  const rest = argv.filter((a) => a !== "--mutants");
  if (rest.length !== 1 || rest[0].startsWith("-")) throw new Error("usage: npm run verify -- <commit> [--mutants]");
  return { commit: rest[0], mutants };
}

/** First line of a suite's output that says why it failed. With none, a non-zero exit points at the log; else the last line. */
export function firstFailure(output, status = 0, log = "the log") {
  const lines = output.split("\n").map((l) => l.trim()).filter(Boolean);
  const hit = lines.find((l) => /(^error|^signal:|\bsignal:|\bpanicked\b|\bFAILED\b|\b[1-9]\d* failed\b|✖|not ok|^\d+\) )/.test(l));
  if (hit) return hit.slice(0, 160);
  if (status !== 0) return `exit ${status}, see ${log}`;
  return (lines.at(-1) ?? "no output").slice(0, 160);
}

/** results: [{ suite, ok, status, log, output }]. One line per suite (with its log file) plus one for the first failure. */
export function testSummary(commit, results) {
  const lines = results.map(({ suite, ok, log }) => `${ok ? "pass" : "FAIL"}  ${suite}  ${log}`);
  const failed = results.find((r) => !r.ok);
  if (failed) lines.push(`first failure (${failed.suite}): ${firstFailure(failed.output, failed.status, failed.log)}`);
  return [`verify ${commit}: ${failed ? "FAILED" : "all suites passed"}`, ...lines].join("\n");
}

/** The log file of a suite inside the log folder: "test:rust" becomes "<dir>/test-rust.log". */
export function logPath(dir, suite) {
  return `${dir}/${suite.replace(/[^A-Za-z0-9._-]/g, "-")}.log`;
}

/**
 * What still runs from the worktree at `dir` once a step is over, read from `ps -eo pid=,args=`: [{ pid, args }].
 * Only programs started from the worktree itself (a test window, its engine) that were not running before the step
 * (`before`: their pids), never another run's, the owner's or the worker's own.
 */
export function leftovers(ps, dir, before = new Set()) {
  return ps
    .split("\n")
    .map((line) => line.trim().match(/^(\d+) +(.*)$/))
    .filter((row) => row && row[2].startsWith(`${dir}/`) && !before.has(Number(row[1])))
    .map(([, pid, args]) => ({ pid: Number(pid), args }));
}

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

/** cargo-mutants action evidence is exactly one trimmed code 0, 2 or 3. */
export function mutationExitOf(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!/^(0|2|3)$/.test(trimmed)) throw new Error("invalid mutation exit file");
  return Number(trimmed);
}

// What the mutants job on GitHub's machine left (#340): cargo-mutants' exit code (null when the job left no
// result), its outcomes (or none), and the run's address. Missing outcomes are never evidence that it ran; a
// timeout is a failed report. counts: caught, missed, timeout, unviable, or null when it did not run through.
export function mutantsReport({ status, outcomes, run }) {
  const RAN = [0, 2, 3]; // exit codes of cargo-mutants: 0 all caught, 2 missed, 3 timeout
  const fail = (why) => ({ ok: false, text: `mutants: ${why}: ${run}`, counts: null });
  if (status === null) return fail("the job left no result");
  if (!RAN.includes(status)) return fail(`cargo mutants failed (exit ${status})`);
  if (outcomes) {
    const { caught, missed, timeout, unviable } = outcomes;
    const counts = [caught, missed, timeout, unviable];
    if (!counts.every((count) => Number.isInteger(count) && count >= 0) || !Array.isArray(outcomes.outcomes)) {
      return fail(`invalid outcomes file (cargo mutants exit ${status})`);
    }
    let text;
    try {
      text = `${mutantsSummary(outcomes)}\n  run     ${run}`;
    } catch {
      return fail(`invalid outcomes file (cargo mutants exit ${status})`);
    }
    const actual = { caught: 0, missed: 0, timeout: 0, unviable: 0 };
    const summaries = { CaughtMutant: "caught", MissedMutant: "missed", Timeout: "timeout", Unviable: "unviable" };
    let exact = true;
    for (const outcome of outcomes.outcomes) {
      const count = summaries[outcome?.summary];
      if (!count) exact = false;
      else actual[count]++;
    }
    exact = exact && ["caught", "missed", "timeout", "unviable"].every((key) => actual[key] === outcomes[key]);
    const exitMatches = (status === 0 && missed === 0 && timeout === 0)
      || (status === 2 && missed > 0 && timeout === 0)
      || (status === 3 && timeout > 0);
    const hasEvidence = caught + missed + timeout + unviable > 0;
    return { ok: status !== 3 && exact && exitMatches && hasEvidence, text, counts: { caught, missed, timeout, unviable } };
  }
  return fail(`no outcomes file (cargo mutants exit ${status})`);
}

/** The run that `gh workflow run` started, from what it printed: { id, url }, or null. */
export function runOf(printed) {
  const found = printed.match(/https:\/\/\S+\/actions\/runs\/(\d+)/);
  return found ? { id: found[1], url: found[0] } : null;
}

/**
 * The record of a passed run, which `npm run land` trusts for the same tree, or why there is none.
 * Every suite must pass. Applicable mutations must run through with no missed or timed out mutants; an explicit
 * not-applicable result can record normal checks for a non-Rust change.
 * results: [{ suite, ok }], left: what the run left to CI. mutants: what mutantsReport gave, an explicit
 * { applicable: false } report, or null when --mutants was not asked.
 */
export function recordOf({ commit, tree, base, results, left, mutants }) {
  if (results.length === 0 || results.some((r) => !r.ok)) return { record: null, why: "a suite failed" };
  if (!mutants) return { record: null, why: "mutants did not run: verify with --mutants" };
  if (mutants.ok !== true) return { record: null, why: "mutants did not run through" };
  const counts = mutants.counts;
  if (mutants.applicable === false) {
    if (counts?.missed > 0) return { record: null, why: `${counts.missed} mutant(s) missed: kill each, or pin it where it lives with why (#[mutants::skip], .cargo/mutants.toml)` };
    if (counts?.timeout > 0) return { record: null, why: `${counts.timeout} mutant(s) timed out` };
    const completeNA = counts && ["caught", "missed", "timeout", "unviable"].every((key) => counts[key] === 0);
    if (!completeNA) return { record: null, why: "mutants did not run through: incomplete not-applicable evidence" };
    return { record: {
      tree, commit, base, suites: results.map((r) => r.suite), left,
      mutants: { applicable: false, caught: 0, missed: 0, timeout: 0, unviable: 0 },
    }, why: null };
  }
  if (mutants.applicable !== undefined) return { record: null, why: "mutants did not run through: incomplete mutation evidence" };
  if (!counts || !["caught", "missed", "timeout", "unviable"].every((key) => Number.isInteger(counts[key]) && counts[key] >= 0)) {
    return { record: null, why: "mutants did not run through: missing mutation evidence" };
  }
  if (counts.caught + counts.missed + counts.timeout + counts.unviable === 0) {
    return { record: null, why: "mutants did not run through: no mutation evidence" };
  }
  if (counts.missed > 0) return { record: null, why: `${counts.missed} mutant(s) missed: kill each, or pin it where it lives with why (#[mutants::skip], .cargo/mutants.toml)` };
  if (counts.timeout > 0) return { record: null, why: `${counts.timeout} mutant(s) timed out` };
  return { record: { tree, commit, base, suites: results.map((r) => r.suite), left, mutants: counts }, why: null };
}

/**
 * What a run does with the record of its tree at its end (#335): the newest run of a tree decides, so a run that a newer
 * one overtook leaves the record to it. me: this run, newest: the run that started last, or null. record: recordOf's.
 */
export function recordStep({ me, newest, record }) {
  if (newest !== me) return "leave";
  return record ? "write" : "remove";
}

/** Where the record of a tree lives: in the git folder every worktree shares, outside any tree. */
export function recordPath(commonDir, tree) {
  return `${commonDir}/bossylights-verified/${tree}.json`;
}
