// A road merge names one immutable increment. Only this verifier uses the detached checkout.
// The scheduler signals work without waiting for Cargo or the browser. A failed job stays visible.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { roadHome, setupRoad } from "./roads.mjs";
import { covers } from "./run.mjs";
import { checksum } from "./mutation.mjs";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const now = () => new Date().toISOString();
const git = (cwd, ...args) => execFileSync("git", ["--no-optional-locks", ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trimEnd();
const clean = (cwd) => !git(cwd, "status", "--porcelain", "-uall");
const live = (pid) => {
  if (!Number.isSafeInteger(pid) || pid < 1) throw new Error("Invalid verification lock.");
  try { process.kill(pid, 0); return true; } catch (e) { if (e.code !== "ESRCH") throw e; return false; }
};
function save(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(value) + "\n", { flag: "wx" });
  renameSync(temp, file);
}

// Publish a nonempty directory in one rename. Only the contender that unlinks the dead
// owner's own name can recover it. Never remove a replacement owner's lock.
function owner(lock) {
  let entries;
  try { entries = readdirSync(lock); } catch (e) { if (e.code === "ENOENT") return; throw e; }
  if (!entries.length) return;
  if (entries.length !== 1 || !/^[1-9]\d*$/.test(entries[0])) throw new Error("Invalid road check owner.");
  return Number(entries[0]);
}
function claim(lock) {
  const previous = owner(lock);
  if (previous) {
    if (live(previous)) throw new Error(`Road checks are active: ${previous}.`);
    rmSync(join(lock, String(previous)));
  }
  const tmp = `${lock}.${randomUUID()}`;
  mkdirSync(tmp);
  try {
    writeFileSync(join(tmp, String(process.pid)), "");
    renameSync(tmp, lock);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  return () => {
    rmSync(join(lock, String(process.pid)));
    try { rmdirSync(lock); } catch (e) { if (e.code !== "ENOTEMPTY") throw e; }
  };
}

// The request precedes the lock check. The worker checks the request again *after* unlock,
// so a merge during its last job cannot be lost. Concurrent launches compete for one claim.
export function kickChecks() {
  try {
    const root = realpathSync(process.env.HARNESS_ROOT_DIR ?? fileURLToPath(new URL("..", import.meta.url)));
    const { roads } = read(join(root, "harness/config.json"));
    if (!roads?.enabled || !roads.autoChecks || process.env.HARNESS_ROLE) return;
    const dir = join(root, "harness/out/roads");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "requested"), "");
    const pid = owner(join(dir, "checks.lock"));
    if (pid && live(pid)) return;
    const log = openSync(join(dir, "checks.log"), "a");
    try {
      const child = spawn(process.execPath, ["harness/run.mjs", "road-checks", "--auto"], {
        cwd: root, detached: true, stdio: ["ignore", log, log],
      });
      child.on("error", (e) => console.error(e.message));
      child.unref();
    } finally { closeSync(log); }
  } catch (e) { console.error(`Road checks did not start: ${e.message}`); }
}

// Git supplies the order, both parents and the tested tree even after a crash between
// fast-forward and publication. A recovered record never supplies a test result.
function increments(root, head, dir) {
  const log = git(root, "log", "--first-parent", "--merges", "--reverse", "-z", "--format=%H%x00%T%x00%P%x00%B", head).split("\0");
  const queue = join(dir, "queue"), jobs = [];
  for (let i = 0; i + 3 < log.length; i += 4) {
    const commit = log[i], tree = log[i + 1], [base, candidate, extra] = log[i + 2].split(" "), message = log[i + 3];
    if (!/^Road-Item:/m.test(message)) continue;
    const field = (key) => new RegExp(`^Road-${key}: (.+)$`, "m").exec(message)?.[1];
    const item = field("Item"), road = field("Branch"), at = field("At");
    if (extra || candidate !== field("Candidate") || !/^[A-Z][A-Z0-9-]*$/.test(item ?? "") || !/^road-to-[a-z0-9-]+$/.test(road ?? "") || !Number.isFinite(Date.parse(at)))
      throw new Error(`Invalid road merge ${commit}.`);
    const job = { item, base, commit, tree, candidate, road, at };
    const file = join(queue, `${commit}.json`);
    if (existsSync(file)) {
      const record = read(file);
      if (!matches(job, record)) throw new Error(`The queue differs from the road merge ${commit}.`);
    }
    jobs.push(job);
  }
  const integrated = new Set(jobs.map((job) => `${job.commit}.json`));
  if (existsSync(queue) && readdirSync(queue).some((file) => file.endsWith(".json") && !integrated.has(file)))
    throw new Error("A queued road merge is missing from main.");
  return jobs;
}
const matches = (job, entry) => Object.keys(job).every((key) => job[key] === entry?.[key]);
const receipt = (dir, job) => join(dir, "checks", `${job.window ? `full-${job.window}` : job.original ? `repair-${job.original}-${job.commit}` : job.commit}.json`);
const storedCheck = (dir, job) => { const file = receipt(dir, job); return existsSync(file) && read(file); };
const source = (file) => /^crates\/[^/]+\/src\/.+\.rs$/.test(file);
const changed = (root, base, commit, all = false) => git(root, "diff", "--name-only", "--no-renames", ...(all ? [] : ["--diff-filter=ACMT"]), "-z", base, commit, "--").split("\0").filter(Boolean);
const sameFiles = (a, b) => Array.isArray(a) && a.length === b.length && a.every((file, i) => file === b[i]);
const caught = (status) => status === "caught" || status === "caughtUi";

// The selection is independent of execution order. A first pass or an empty report cannot prove the rest.
function complete(record, finding = false) {
  const proof = record.evidence;
  if (!proof || record.checksum !== checksum(proof)) return false;
  const { files, results, practice } = proof, { selected, faults } = practice ?? {};
  if (!Array.isArray(files) || !results || typeof results !== "object" || Array.isArray(results)) return false;
  if (!files.some(source)) return !Object.keys(results).length && !practice;
  if (!Array.isArray(selected) || practice.full !== selected.length || !faults || selected.length !== Object.keys(faults).length
    || selected.length !== Object.keys(results).length || new Set(selected).size !== selected.length) return false;
  const sources = new Set(files.filter(source));
  return selected.every((name) => {
    const fault = faults[name], status = results[name];
    if (!sources.has(/^([^:]+):\d+:\d+: .+/.exec(name)?.[1]) || fault?.status !== status || !["cargo", "nextest"].includes(fault.runner)) return false;
    if (status === "caught") return Array.isArray(fault.detectors) && fault.detectors.some((d) => d?.binary && d.test);
    if (status === "caughtUi") return Array.isArray(fault.uiFailures) && fault.uiFailures.some((f) => f?.file && f.title);
    if (status === "unviable") return !!fault.diagnostic;
    return finding && status === "survived";
  });
}

function result(job, record) {
  if (!matches(job, record) || !record.attempt || !record.started) return { ...job, status: "pending" };
  if (record.status === "running") return { ...job, status: live(record.pid) ? "running" : "interrupted" };
  if (record.status === "failed") return { ...job, status: "failed", why: record.why };
  const proof = record.evidence;
  if (record.status !== "passed" || !record.finished || proof?.tree !== job.tree || proof.commit !== job.commit || proof.attempt !== record.attempt
      || (job.window ? proof.scope !== "full" || proof.window !== job.window || !proof.at : proof.base !== job.base || proof.failure || !complete(record)))
    return { ...job, status: "pending" };
  return { ...job, status: "passed" };
}

// Reuse neither a later item's green result nor a compiler rejection as proof of a catch.
function closes(original, proof) {
  const before = original.evidence;
  return proof.originalAttempt === original.attempt && proof.original === original.commit && proof.originalTree === original.tree
    && sameFiles(proof.files.filter(source), before.files.filter(source)) && proof.practice.selected.length === before.practice.selected.length
    && before.practice.selected.every((name) => before.results[name] === "unviable" ? Object.hasOwn(proof.results, name) : caught(proof.results[name]));
}

// A repair is a separate job, never a replacement for the historical failure. Only a later
// verified test change can trigger it. The original Rust files must still be byte-identical.
function findRepairs(root, dir, checks, records) {
  for (const [i, job] of checks.entries()) {
    const record = records[i], proof = record?.evidence;
    if (job.status !== "failed" || !proof?.failure?.survived?.length || proof.failure.failed || proof.failure.inconclusive) continue;
    // A mixed or interrupted result still needs a retry on its original commit.
    const { survived, noUi, missing, timedOut } = proof.failure;
    if (!record.finished || !matches({ commit: job.commit, tree: job.tree, base: job.base, attempt: record.attempt }, proof)
      || !complete(record, true) || noUi?.length || missing?.length || timedOut?.length
      || !sameFiles(survived, proof.practice.selected.filter((name) => proof.results[name] === "survived"))
      || !sameFiles(proof.files, changed(root, job.base, job.commit))) continue;
    job.survivors = survived;
    const sources = proof.files.filter(source), crates = new Set(job.survivors.map((name) => name.split("/")[1]));
    for (let j = checks.length - 1; j > i; j--) {
      const later = checks[j];
      if (later.status !== "passed" || records[j].evidence.files.some(source)) continue;
      const relevant = records[j].evidence.files.some((f) => crates.has(/^crates\/([^/]+)\/(?:tests|oracle)\/.+\.rs$/.exec(f)?.[1])
        || (/^e2e\/workflows\/.+\.spec\.ts$/.test(f) && covers(git(root, "show", `${later.commit}:${f}`), job.item)));
      if (!relevant) continue;
      const files = changed(root, later.base, later.commit, true);
      if (!files.every((f) => /^(?:plan\/|harness\/locks\.json$|crates\/[^/]+\/(?:tests|oracle)\/|e2e\/|\.cargo\/mutants\.toml$|decisions\/|(?:DECISIONS|GLOSSARY)\.md$)/.test(f))) continue;
      const queued = join(dir, "queue", `${later.commit}.json`);
      if (!existsSync(queued) || !["focused", "full"].includes(read(queued).scope) || !sameFiles(records[j].evidence.files, changed(root, later.base, later.commit))
        || git(root, "diff", "--name-only", "--no-renames", "-z", job.commit, later.commit, "--", ...sources)) break;
      const repair = { item: job.item, original: job.commit, originalTree: job.tree, originalAttempt: record.attempt, base: job.base,
        commit: later.commit, tree: later.tree, fixBase: later.base, fixAttempt: records[j].attempt };
      const stored = storedCheck(dir, repair);
      job.repair = result(repair, stored);
      if (job.repair.status === "passed") {
        if (closes(record, stored.evidence)) job.resolvedBy = { commit: later.commit, tree: later.tree };
        else job.repair.status = "pending";
      }
      break;
    }
  }
}

function snapshot(root, h, dir) {
  const [head, tree] = git(root, "rev-parse", "HEAD", "HEAD^{tree}").split("\n"), window = h.windowAt();
  if (!window || h.config.daily.length !== 2) throw new Error("Set two daily hours for road checks.");
  const jobs = increments(root, head, dir);
  const records = jobs.map((job) => storedCheck(dir, job));
  const checks = jobs.map((job, i) => result(job, records[i]));
  findRepairs(root, dir, checks, records);
  const target = { commit: head, tree, window }, file = receipt(dir, target), stored = existsSync(file) && read(file);
  // A later merge does not buy a second automatic run in this window. It also does not
  // inherit a full pass. Use --full for an immediate release check on the new tip.
  const prior = jobs.find((j) => j.commit === stored?.commit);
  const full = result(prior ? { commit: prior.commit, tree: prior.tree, window } : target, stored);
  const { push } = h.config;
  const current = git(root, "symbolic-ref", "--short", "HEAD") === "main" && clean(root) && git(root, "rev-parse", "HEAD") === head
    && (!push || git(root, "rev-parse", `refs/remotes/${push.remote}/${push.branch}`) === head);
  const releaseReady = current && !existsSync(join(h.out, "state.json")) && !existsSync(join(h.out, "mutants-guard.json"))
    && checks.length > 0 && checks.every((job) => job.status === "passed" || job.resolvedBy) && full.status === "passed" && matches(target, full);
  return { releaseReady, checks, full, current, target };
}

function idle(out, scheduler = false) {
  for (const name of ["state.json", "mutants-guard.json", "check-command.lock"]) {
    if (existsSync(join(out, name))) throw new Error(`An unfinished step needs attention: ${join(out, name)}.`);
  }
  const lock = join(out, "run.lock");
  if (!existsSync(lock)) return;
  const pid = Number(readFileSync(lock, "utf8"));
  if (scheduler && existsSync(join(out, "roads.json")) && read(join(out, "roads.json")).pid === pid) return;
  if (live(pid)) throw new Error(`A run is active in ${out}: ${pid}.`);
  if (!scheduler) rmSync(lock);
}

function detached(root, path) {
  if (realpathSync(path) !== path || !lstatSync(join(path, ".git")).isFile()) throw new Error("Unexpected verification path.");
  const [top, gitDir, common, commit, tree, branch] = git(path, "rev-parse", "--show-toplevel", "--absolute-git-dir", "--path-format=absolute",
    "--git-common-dir", "HEAD", "HEAD^{tree}", "--abbrev-ref", "HEAD").split("\n");
  if (top !== path || common !== join(root, ".git") || branch !== "HEAD" || !gitDir.startsWith(join(common, "worktrees") + "/")
    || readFileSync(join(gitDir, "gitdir"), "utf8").trimEnd() !== join(path, ".git")
    || readFileSync(join(gitDir, "locked"), "utf8").trimEnd() !== "Bossylights road checks") throw new Error("Not the detached verification checkout.");
  for (const name of ["index.lock", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-apply", "rebase-merge", "sequencer"]) {
    if (existsSync(join(gitDir, name))) throw new Error(`An operation is active in ${path}.`);
  }
  if (!clean(path)) throw new Error("The verification checkout has changes. Keep it for inspection.");
  for (const name of ["harness", "harness/out", "node_modules", "target", "test-results", "reports", "playwright-report"]) {
    if (lstatSync(join(path, name), { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`Unexpected link in verification: ${name}.`);
  }
  return { commit, tree };
}

function verify(path, h, job, attempt) {
  if (job.window) {
    const gate = h.gate(null, false, true);
    if (!gate.ok || gate.proof?.scope !== "full" || gate.proof.window !== job.window) throw new Error(gate.why ?? "The full check window changed.");
    return gate.proof;
  }
  const problem = h.testGuard(job.item);
  if (problem) throw new Error(problem.why);
  const files = job.original ? [...changed(path, job.base, job.original).filter(source), ...changed(path, job.fixBase, job.commit).filter((f) => f.startsWith("crates/"))]
    : changed(path, job.base, job.commit);
  for (const file of files) if (file.endsWith(".rs") && !lstatSync(join(path, file)).isFile()) throw new Error(`Not a regular Rust file: ${file}.`);
  const increment = { base: job.base, commit: job.commit, attempt, files };
  const m = h.mutate({ item: { id: job.item } }, 0, increment);
  const failed = m && (m.failed || m.inconclusive || m.survived.length || m.noUi.length || m.missing.length || m.timedOut.length);
  return { base: job.base, files, results: increment.results ?? {}, practice: increment.practice, failure: failed ? m : undefined };
}

async function runJob(root, dir, makeHarness, job) {
  const path = join(roadHome(root), "verification"), out = join(path, "harness/out"), lock = join(out, "run.lock");
  if (!lstatSync(path, { throwIfNoEntry: false })) git(root, "worktree", "add", "-q", "--detach", "--lock", "--reason", "Bossylights road checks", path, job.commit);
  detached(root, path);
  mkdirSync(out, { recursive: true });
  idle(out);
  const file = receipt(dir, job), attempt = randomUUID();
  const record = { ...job, status: "running", attempt, pid: process.pid, started: now() };
  delete record.why;
  writeFileSync(lock, String(process.pid), { flag: "wx" });
  try {
    save(file, record);
    const exact = () => {
      const { commit, tree } = detached(root, path);
      if (commit !== job.commit || tree !== job.tree || readFileSync(lock, "utf8") !== String(process.pid))
        throw new Error("The verification checkout changed.");
    };
    git(path, "checkout", "-q", "--detach", "--no-overwrite-ignore", job.commit);
    exact();
    process.env.CARGO_TARGET_DIR = join(path, "target");
    const h = makeHarness(path);
    const lease = join(out, "check-command.lock");
    writeFileSync(lease, String(process.pid), { flag: "wx" });
    try { await setupRoad(path, h.config); } finally { rmSync(lease); }
    process.env.HARNESS_VERIFY_OWNER = String(process.pid);
    exact();
    const proof = verify(path, h, job, attempt);
    exact();
    record.evidence = { ...proof, attempt, tree: job.tree, commit: job.commit };
    if (!job.window) {
      const { original, originalTree, originalAttempt } = job;
      if (original) Object.assign(record.evidence, { original, originalTree, originalAttempt });
      record.checksum = checksum(record.evidence);
      if (proof.failure) throw new Error(JSON.stringify(proof.failure));
      if (!complete(record)) throw new Error("Incomplete mutation evidence.");
      if (original && !closes(storedCheck(dir, { commit: original }), record.evidence)) throw new Error("The repair did not catch the original faults.");
    }
    record.status = "passed";
  } catch (e) {
    record.status = "failed";
    record.why = e.message;
    console.error(`${job.item ?? job.window} ${job.commit}: ${e.message}`);
  } finally {
    delete process.env.HARNESS_VERIFY_OWNER;
    if (readFileSync(lock, "utf8") === String(process.pid)) rmSync(lock);
  }
  save(file, { ...record, finished: now() });
  return record.status === "passed";
}

export async function roadChecks(root, h, args, makeHarness) {
  const [mode, retry] = args, dir = join(h.out, "roads"), requested = join(dir, "requested");
  let release;
  try {
    if (!h.config.roads?.enabled || process.env.HARNESS_ROLE || (mode === "--auto" && !h.config.roads.autoChecks)) throw new Error("Road checks are not enabled here.");
    if (!(args.length === 0 || args.length === 1 && ["--auto", "--once", "--status", "--full"].includes(mode) || args.length === 2 && mode === "--retry" && /^[a-f0-9]{40}$/.test(retry)))
      throw new Error("Use road-checks [--status | --once | --retry COMMIT | --full].");
    root = realpathSync(root);
    for (const key of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "GIT_COMMON_DIR"]) delete process.env[key];
    if (git(root, "rev-parse", "--absolute-git-dir", "--abbrev-ref", "HEAD") !== `${join(root, ".git")}\nmain`) throw new Error("Start road checks from main.");
    if (mode === "--status") {
      const state = snapshot(root, h, dir);
      console.log(JSON.stringify(state));
      return 0;
    }
    mkdirSync(join(dir, "checks"), { recursive: true });
    release = claim(join(dir, "checks.lock"));
    for (const key of ["E2E_PORTS", "E2E_PROGRAMS", "HARNESS_INTEGRATION", "HARNESS_EVENT_RUN", "HARNESS_ROOT_DIR"]) delete process.env[key];
    let ok = true, window;
    do {
      if (mode === "--auto") rmSync(requested, { force: true });
      idle(h.out, true);
      const state = snapshot(root, h, dir);
      window = state.target.window;
      if (!state.current) throw new Error("Road checks need a clean, pushed main.");
      if (!state.checks.length) break;
      // With `when: "idle"`, mutation checks run on the side: a harness run that is active comes first. A command by hand does not wait.
      const busy = () => mode === "--auto" && h.config.mutants?.when === "idle" && existsSync(join(h.out, "run.lock")) && live(Number(readFileSync(join(h.out, "run.lock"), "utf8")));
      const due = (job) => retry ? job.commit === retry && ["failed", "interrupted"].includes(job.status) : ["pending", "interrupted"].includes(job.status);
      const jobs = mode === "--full" ? [state.target] : state.checks.filter(due).flatMap((job) => {
        if (!job.survivors) return [job];
        return job.repair && ["pending", "interrupted", "failed"].includes(job.repair.status) ? [job.repair] : [];
      });
      if (mode === "--once") jobs.splice(1);
      if (mode !== "--full" && due(state.full)) jobs.unshift(state.full);
      if (retry && !jobs.length) throw new Error("No failed job for this exact commit.");
      for (const job of jobs) {
        if (!job.window && busy()) break;
        if (!await runJob(root, dir, makeHarness, job)) ok = false;
        if (mode === "--auto" && window !== h.windowAt()) break;
      }
      // A test-only job in this batch may now qualify. Do not consume a pending notification or retry a failed repair here.
      const room = mode !== "--once" || !jobs.some((job) => !job.window);
      if (!retry && mode !== "--full" && !busy() && room && (!ok || state.checks.some((job) => job.survivors)) && window === h.windowAt()) {
        const after = jobs.length ? snapshot(root, h, dir) : state;
        if (after.current) for (const { repair } of after.checks) {
          if (!repair || !due(repair)) continue;
          if (!await runJob(root, dir, makeHarness, repair)) ok = false;
          if (mode === "--once" || (mode === "--auto" && window !== h.windowAt())) break;
        }
      }
    } while (mode === "--auto" && (existsSync(requested) || window !== h.windowAt()));
    return ok ? 0 : 1;
  } catch (e) {
    console.error(e.message);
    if (mode === "--status") console.log(JSON.stringify({ releaseReady: false, error: e.message }));
    return 2;
  } finally {
    if (release) {
      release();
      if (existsSync(requested)) kickChecks();
    }
  }
}
