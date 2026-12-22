// Opt-in scheduler. Each road owns one ordinary build-plan process. Only this process advances main.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import * as plan from "./plan.mjs";

const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
function save(file, data) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  renameSync(tmp, file);
}
function check(ok, message) { if (!ok) throw new Error(message); }
const out = (cwd, file) => join(cwd, "harness/out", file);
function command(cwd, args, input, allowed = [0]) {
  const r = spawnSync("git", args, { cwd, input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  check(!r.error && allowed.includes(r.status), r.error?.message || r.stderr?.trim() || `git ${args[0]} failed`);
  return r;
}
const git = (cwd, ...args) => command(cwd, args).stdout.trim();
const rev = (cwd, ref = "HEAD") => git(cwd, "rev-parse", "--verify", ref);
const branch = (cwd) => git(cwd, "branch", "--show-current");
const changed = (cwd, base, head) => git(cwd, "diff", "--no-renames", "--name-only", "-z", base, head).split("\0").filter(Boolean);
const childEnv = (cwd) => ({ ...process.env, HARNESS_ROOT_DIR: cwd, CARGO_TARGET_DIR: join(cwd, "target"), CARGO_BUILD_BUILD_DIR: undefined, E2E_PROGRAMS: undefined, E2E_PORTS: undefined });
function run(cwd, binary, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { cwd, stdio: ["ignore", "inherit", "inherit"], env: childEnv(cwd), ...options });
    child.on("error", reject);
    child.on("close", (code, signal) => code === 0 ? resolve() : reject(new Error(`${binary} in ${cwd} exited ${signal ?? code}.`)));
  });
}

// A pre-existing directory with no matching marker is not a harness site.
export function roadHome(root) {
  const main = realpathSync(root), home = `${main}-roads`, marker = join(home, ".owner");
  if (!existsSync(home)) {
    mkdirSync(home, { mode: 0o700 });
    writeFileSync(marker, main, { flag: "wx" });
  }
  check(lstatSync(home).isDirectory() && lstatSync(marker).isFile() && read(marker) === main, `Unowned road site: ${home}`);
  return home;
}

const entry = (file) => lstatSync(file, { throwIfNoEntry: false });
function regular(file) {
  const stat = entry(file);
  check(stat?.isFile() && stat.nlink === 1 && realpathSync(file) === file, `Expected a local regular file: ${file}`);
  return file;
}

// The verifier also uses setupRoad. Its detached config cannot select other files on main.
function linkMusic(cwd, music) {
  const common = git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"), main = dirname(common);
  check(common === join(main, ".git") && realpathSync(common) === common && realpathSync(cwd) === cwd
    && dirname(cwd) === `${main}-roads` && read(regular(join(dirname(cwd), ".owner"))) === main
    && isDeepStrictEqual(music, JSON.parse(git(main, "show", "HEAD:harness/config.json")).roads.music), "Unexpected road fixture source.");
  check(Array.isArray(music) && music.length === 3 && new Set(music).size === 3
    && music.every((name) => typeof name === "string" && /^[^./\\\x00-\x1f][^/\\\x00-\x1f]*\.mp3$/.test(name)), "Expected three audio file names.");
  const src = join(main, ".music"), dest = join(cwd, ".music"), dir = entry(dest);
  check(entry(src)?.isDirectory() && (!dir || dir.isDirectory()), "Expected local .music directories.");
  const paths = music.map((name) => `.music/${name}\0`).join("");
  for (const root of [main, cwd]) check(command(root, ["check-ignore", "--stdin", "-z"], paths).stdout === paths,
    `The audio files must be ignored in ${root}.`);
  // Check the entire set before creating any link. lstat also finds a dangling collision.
  const missing = [];
  for (const name of music) {
    const source = regular(join(src, name)), link = join(dest, name), found = entry(link);
    if (!found) missing.push([source, link]);
    else check(found.isSymbolicLink() && readlinkSync(link) === source, `Unexpected audio file: ${link}`);
  }
  if (!dir) mkdirSync(dest);
  for (const [source, link] of missing) symlinkSync(source, link);
}

export async function setupRoad(cwd, config) {
  if (config.roads.music !== undefined) linkMusic(cwd, config.roads.music);
  const setup = config.roads.setup ?? [];
  if (!setup.length) return;
  const file = out(cwd, "road-setup.json"), hash = createHash("sha256").update(JSON.stringify(setup));
  for (const name of ["package.json", "package-lock.json"]) if (existsSync(join(cwd, name))) hash.update(readFileSync(join(cwd, name)));
  const key = hash.digest("hex");
  if (existsSync(file) && json(file).key === key && existsSync(join(cwd, "node_modules"))) return;
  mkdirSync(out(cwd, ""), { recursive: true });
  for (const cmd of setup) await run(cwd, "/bin/sh", ["-c", cmd], { env: { ...childEnv(cwd), npm_config_ignore_scripts: "true" } });
  save(file, { key });
}

function claim(item, options) {
  const rule = options.items?.[item.id];
  const files = rule?.files ?? [];
  check(Array.isArray(files) && files.every((f) => typeof f === "string" && /^[\w.-][\w./-]*$/.test(f)
    && !/(^|\/)\.{1,2}(\/|$)|\/\//.test(f)), `Invalid declaration for ${item.id}.`);
  const screen = rule?.screen?.trim().toLowerCase();
  const exclusive = !screen || !files.length || rule.shared || /^(shared|unknown|global|common)$/.test(screen)
    || files.some((f) => !/^(ui\/src\/|e2e\/workflows\/|crates\/[^/]+\/(src|tests|oracle)\/)/.test(f)
      || /^(crates\/(wire|engine-core|engine-server)\/|ui\/src\/(main|engine|engine-api|connection|port|socket-port|layouts)\.)/.test(f));
  return { screen, files, exclusive, group: item.parent ?? item.id };
}
const contains = (area, f) => f === area || (area.endsWith("/") && f.startsWith(area));
function conflict(a, b) {
  return a.exclusive || b.exclusive || a.group === b.group || a.screen === b.screen
    || a.files.some((x) => b.files.some((y) => contains(x, y) || contains(y, x)));
}
const slotName = (i) => [null, "road-to-rome", "road-to-amsterdam"][i] ?? `road-to-${i}`;
function clean(cwd, wantedBranch, head) {
  check(realpathSync(git(cwd, "rev-parse", "--show-toplevel")) === realpathSync(cwd) && branch(cwd) === wantedBranch
    && (!head || rev(cwd) === head), `The checkout or revision changed: ${cwd}`);
  check(!git(cwd, "status", "--porcelain", "-uall"), `Uncommitted work in ${cwd}.`);
  const dir = git(cwd, "rev-parse", "--absolute-git-dir");
  for (const name of ["index.lock", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-apply", "rebase-merge", "sequencer"])
    check(!existsSync(join(dir, name)), `Git operation in progress: ${cwd}`);
  for (const name of ["state.json", "mutants-guard.json"]) check(!entry(out(cwd, name)), `Active work in ${cwd}.`);
}
function owned(root, r) {
  check(r.branch === slotName(r.slot) && r.path === join(roadHome(root), r.branch) && lstatSync(r.path).isDirectory()
    && realpathSync(join(r.path, ".git")) === join(r.path, ".git") && lstatSync(join(r.path, ".git")).isFile()
    && git(r.path, "rev-parse", "--absolute-git-dir") === r.gitDir && realpathSync(join(r.gitDir, "..", "..")) === realpathSync(join(root, ".git")),
  `The harness does not own ${r.path}.`);
  check(!entry(out(r.path, "run.lock")), `The road has a run lock: ${r.path}`);
}

// Two independent tests may add adjacent keys to the generated manifest. Never resolve a source conflict.
function combined(root, base, candidate, original) {
  const merged = command(root, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", base, candidate], undefined, [0, 1]);
  const [tree, ...paths] = merged.stdout.split("\0").filter(Boolean);
  if (!merged.status) return tree;
  const file = "harness/locks.json";
  check(paths.length === 1 && paths[0] === file, `Merge conflict: ${paths.join(", ")}`);
  const locks = JSON.parse(git(root, "show", `${base}:${file}`)), next = JSON.parse(git(root, "show", `${candidate}:${file}`));
  for (const f of changed(root, original, candidate)) {
    if (!/^(e2e\/|crates\/[^/]+\/(tests|oracle)\/)/.test(f)) continue;
    if (Object.hasOwn(next, f)) locks[f] = next[f]; else delete locks[f];
  }
  const body = JSON.stringify(locks, Object.keys(locks).sort(), 2) + "\n";
  const blob = command(root, ["hash-object", "-w", "--stdin"], body).stdout.trim();
  function replace(dir, name, oid) {
    const rows = command(root, ["ls-tree", "-z", dir]).stdout.split("\0");
    const i = rows.findIndex((row) => row.endsWith(`\t${name}`));
    check(i >= 0, `Missing entry: ${name}`);
    rows[i] = rows[i].replace(/[0-9a-f]+\t/, `${oid}\t`);
    return command(root, ["mktree", "-z"], rows.join("\0")).stdout.trim();
  }
  return replace(tree, "harness", replace(`${tree}:harness`, "locks.json", blob));
}

// The pilot stopped after the gate failed and the second write-tests answer asked for the inputs.
// Neither a blocked item alone nor an arbitrary needs_owner answer permits this transition.
function fixtureBlock(root, config, r, oid, replay) {
  const { item: id, path, original, branch } = r;
  check(id === "FRAME-PROGRESS" && r.status === "repair" && !r.candidate && !r.detached && !r.replayStash
    && (replay ? /^[a-f0-9]{40}$/.test(r.fixtureStash) && r.fixtureStash !== oid : !r.fixtureStash)
    && r.why?.endsWith(` in ${path} exited 4.`) && /^[a-f0-9]{40}$/.test(original), "Not the blocked test road.");
  owned(root, r);
  check(realpathSync(path) === path && realpathSync(r.gitDir) === r.gitDir
    && read(regular(join(r.gitDir, "gitdir"))).trimEnd() === join(path, ".git")
    && realpathSync(out(path, id)) === out(path, id) && !entry(out(path, "check-command.lock")), "Unexpected road checkout.");
  clean(path, branch, original);
  git(root, "merge-base", "--is-ancestor", original, "HEAD");
  const old = json(regular(join(path, "harness/config.json"))), files = [...r.claim.files, "harness/locks.json"].sort();
  for (const [cwd, cfg] of [[path, old], [root, config]]) {
    const item = plan.items(cwd).find((it) => it.id === id);
    check(!plan.problem(cwd) && item?.state === "open" && /\(test item\)/.test(item.text) && !cfg.owner.includes(id)
      && cfg.roads.enabled && isDeepStrictEqual(claim(item, cfg.roads), r.claim), "The test assignment changed.");
  }
  check(files.length === 6 && !changed(root, original, "HEAD").some((file) => files.includes(file) || file.startsWith("plan/")),
    "Main changed the blocked work.");
  const evidence = (name) => read(regular(out(path, name)));
  const wake = JSON.parse(evidence("wake.json")), progress = JSON.parse(evidence("progress.json"));
  const why = 'The write-tests agent stopped with "needs_owner".\n' + (replay
    ? "Can the lead arrange two separate harness replays on this revision with the migrated tests?"
    : "Can you make the original audio test files available in this checkout?");
  const failure = evidence(`${id}/failures-write-tests-1.txt`).trimEnd().split("\n");
  check(wake.why === "blocked" && wake.receipt?.id === id && wake.receipt.result === "blocked" && wake.receipt.why === why
    && progress.blocked.includes(id) && evidence(`${id}/BLOCKED.md`) === `# ${id} is blocked\n\n${why}\n`
    && failure.at(-3) === "The failed tests:"
    && failure.at(-2) === "- crates/engine-server/tests/audio_hash.rs:111 a_second_request_for_the_same_file_reads_no_file_and_a_new_change_time_hashes_again"
    && failure.at(-1) === `    ${config.roads.music[0]}: No such file or directory (os error 2)`, "No matching audio fixture block.");
  const tally = JSON.parse(evidence(`${id}/tally.json`));
  check(tally.tries === (replay ? 4 : 2) && tally.blocks === (replay ? 2 : 1), "Unexpected blocked attempts.");
  const stashes = replay ? [oid, r.fixtureStash] : [oid];
  const expected = stashes.map((hash) => `${hash}\0On ${branch}: harness: ${id} blocked`).join("\n");
  check(git(root, "stash", "list", `-${stashes.length}`, "--format=%H%x00%gs") === expected, "Unexpected blocked stashes.");
  for (const hash of stashes) {
    const parents = git(root, "show", "-s", "--format=%P", hash).split(" ");
    check(parents.length === 3 && parents[0] === original && rev(root, `${hash}^2^{tree}`) === rev(root, `${original}^{tree}`)
      && !git(root, "ls-tree", `${hash}^3`) && !git(root, "diff", "--no-renames", "--summary", original, hash)
      && isDeepStrictEqual(changed(root, original, hash).sort(), files), "Not the original blocked test stash.");
  }
  if (replay) {
    check(rev(root, `${oid}^{tree}`) === rev(root, `${r.fixtureStash}^{tree}`) && !entry(out(path, `${id}/review-answer.json`))
      && Array.isArray(config.roads.items[id].replays) && config.roads.items[id].replays.length === 2, "The saved tests or replay request changed.");
    regular(join(path, "crates/engine/src/tick.rs"));
    git(root, "diff", "--quiet", original, "HEAD", "--", "crates/engine/src/tick.rs");
  }
  for (const file of files) regular(join(path, file));
  return tally;
}

export async function runRoads(root, h, args, nextItem, makeHarness) {
  const { config } = h, options = config.roads, count = options.count ?? 2;
  const value = (flag) => args.includes(flag) ? args[args.indexOf(flag) + 1] : null;
  const want = value("--item"), retry = value("--retry"), panes = args.includes("--panes");
  const replay = args[0] === "--resume-replays", resume = replay || args[0] === "--resume-fixtures";
  if (resume && (args.length !== 6 || !/^[A-Z][A-Z0-9-]*$/.test(args[1]) || !/^[a-f0-9]{40}$/.test(args[2])
    || args[3] !== "--panes" || args[4] !== "tuios" || args[5] !== "--once" || process.env.HARNESS_ROLE)) return 2;
  if (!Number.isSafeInteger(count) || count < 1 || !config.push || config.push.branch !== "main" || !/^[\w][\w.-]*$/.test(config.push.remote)
    || (want && retry) || (!resume && !args.join(" ").match(/^(?:(?:--once|--panes tuios|--(?:item|retry) [A-Z0-9-]+)(?: |$))*$/))
    || (process.env.HARNESS_FREEHAND_MODEL !== undefined && !panes && !retry)) return 2;
  root = realpathSync(root);
  check(lstatSync(join(root, ".git")).isDirectory() && git(root, "rev-parse", "--absolute-git-dir") === join(root, ".git"), "Start roads from the main checkout.");
  clean(root, "main");
  const home = roadHome(root), ledger = out(root, "roads.json"), queue = out(root, "roads/queue");
  if (resume) {
    regular(ledger);
    check(!entry(out(root, "check-command.lock")) && !h.progress().blocked.includes(args[1]), "Main is blocked or active.");
  }
  mkdirSync(queue, { recursive: true });
  const state = existsSync(ledger) ? json(ledger) : { root: realpathSync(root), roads: [], history: [] };
  check(state.root === realpathSync(root), "The road ledger names another checkout.");
  const roads = state.roads;
  const persist = () => save(ledger, state);
  function update(r, status, data = {}) {
    Object.assign(r, data, { status });
    persist();
    h.log(`${r.branch} ${r.item}: ${status}${r.why ? `: ${r.why}` : ""}`);
  }
  const kick = async () => {
    if (options.autoChecks === true) await (await import("./road-checks.mjs")).kickChecks();
  };
  function enqueue(entry) {
    const file = join(queue, `${entry.commit}.json`);
    if (existsSync(file)) {
      const prior = json(file);
      for (const key of ["commit", "base", "tree", "item", "candidate"]) check(prior[key] === entry[key], `Different queue receipt: ${file}`);
    } else save(file, entry);
  }
  function proof(r, commit, token, scopes) {
    const evidence = json(out(r.path, "verification.json"));
    check(evidence.commit === commit && evidence.tree === rev(root, `${commit}^{tree}`) && evidence.item === r.item
      && evidence.token === token && scopes.includes(evidence.scope), `No fresh verification of ${commit}.`);
    return evidence;
  }
  function invoke(r, changes) {
    const { path, branch, item } = r;
    // The saved checkout can predate the review-only guard. Use the scheduler's runner for that review.
    const reviewOnly = !changes && !!r.replayStash;
    const job = { path, branch, item, changes, reviewOnly, token: changes ? r.checkToken : r.token };
    const command = changes ? ["gate"] : ["build-plan", ...(panes ? ["--panes", "tuios"] : [])];
    return run(path, process.execPath, [reviewOnly ? join(root, "harness/run.mjs") : "harness/run.mjs", ...command, "--item", item], { env: { ...childEnv(path),
      HARNESS_ROAD: JSON.stringify(job), HARNESS_INTEGRATION: changes ? item : undefined } });
  }
  async function worker(r, previous) {
    if (!previous) {
      check(!existsSync(r.path) && command(root, ["show-ref", "--verify", "--quiet", `refs/heads/${r.branch}`], undefined, [0, 1]).status === 1,
        `A path or branch already exists: ${r.branch}`);
      git(root, "worktree", "add", "-b", r.branch, r.path, r.original);
      r.gitDir = git(r.path, "rev-parse", "--absolute-git-dir");
    } else {
      owned(root, previous);
      clean(previous.path, previous.branch, previous.commit);
      git(r.path, "merge", "--ff-only", "--no-overwrite-ignore", r.original);
    }
    owned(root, r);
    clean(r.path, r.branch, r.original);
    await setupRoad(r.path, config);
    clean(r.path, r.branch, r.original);
    update(r, "working");
    await invoke(r);
    accept(r);
  }
  function accept(r) {
    owned(root, r);
    clean(r.path, r.branch);
    const candidate = rev(r.path);
    check(git(root, "show", "-s", "--format=%P", candidate) === r.original, "Expected one new reviewed commit.");
    const review = proof(r, candidate, r.token, r.fixtureStash ? ["full", "focused"] : ["full", "focused", "docs"]);
    if (r.fixtureStash) git(root, "diff", "--quiet", r.fixtureStash, candidate, "--", ".", ":(exclude)plan");
    const it = plan.items(r.path).find((x) => x.id === r.item);
    const split = review.scope === "docs" && plan.items(r.path).some((x) => x.parent === r.item);
    check(it && (it.done || split), `The worker did not finish ${r.item}.`);
    for (const f of changed(root, r.original, candidate)) {
      if (f.startsWith("plan/") || f === "harness/locks.json") continue;
      check(!split && !/^harness\/|^\.git/.test(f) && (!r.claim.files.length || r.claim.files.some((area) => contains(area, f))),
        `Change outside the declaration for ${r.item}: ${f}`);
    }
    update(r, "ready", { candidate, split });
  }
  function retained(r) {
    owned(root, r);
    check(rev(root, `refs/heads/${r.branch}`) === r.candidate, "The candidate branch changed.");
    clean(r.path, r.detached ? "" : r.branch, r.detached ?? r.candidate);
  }
  async function integrate(r) {
    retained(r);
    clean(root, "main");
    const base = rev(root), at = new Date().toISOString();
    git(root, "merge-base", "--is-ancestor", r.original, base);
    const delta = changed(root, r.original, r.candidate).filter((f) => f !== "harness/locks.json");
    const newer = new Set(changed(root, r.original, base));
    check(!delta.some((f) => newer.has(f)), "Main changed a file of this candidate.");
    const tree = combined(root, base, r.candidate, r.original);
    const subject = `Integrate ${r.item} from ${r.branch}\n\nRoad-Item: ${r.item}\nRoad-Branch: ${r.branch}\nRoad-Candidate: ${r.candidate}\nRoad-At: ${at}`;
    const commit = git(root, "commit-tree", tree, "-p", base, "-p", r.candidate, "-m", subject);
    const changes = changed(root, base, commit).filter((f) => !f.startsWith("plan/"));
    const token = randomUUID();
    update(r, "combining", { base, tree, commit, checkToken: token, at, why: null });
    git(r.path, "switch", "--detach", "--no-overwrite-ignore", commit);
    update(r, "checking", { detached: commit });
    retained(r);
    await setupRoad(r.path, config);
    await invoke(r, changes);
    const evidence = proof(r, commit, token, ["focused", "full"]);
    retained(r);
    clean(root, "main", base);
    update(r, "promoting", { evidence });
    git(root, "merge", "--ff-only", "--no-overwrite-ignore", commit);
    await publish(r);
  }
  async function publish(r) {
    clean(root, "main", r.commit);
    const { commit, base, item, tree, candidate, at, branch: road } = r;
    check(rev(root, `${commit}^{tree}`) === tree && git(root, "show", "-s", "--format=%P", commit) === `${base} ${candidate}`,
      "The merged commit differs from the tested candidate.");
    const evidence = proof(r, commit, r.checkToken, ["focused", "full"]);
    const entry = { item, road, base, commit, candidate, tree, at, scope: evidence.scope };
    enqueue(entry);
    update(r, "pushing", { why: null });
    h.markGatePass(evidence);
    clean(root, "main", commit);
    await run(root, "git", ["push", config.push.remote, "main:main"]);
    check(rev(root, `refs/remotes/${config.push.remote}/main`) === commit, "Remote main has not accepted the tested commit.");
    update(r, "pushed");
    await kick();
    finish(r, entry);
  }
  function finish(r, entry) {
    owned(root, r);
    if (branch(r.path) === "") {
      retained(r);
      git(r.path, "switch", "--no-overwrite-ignore", r.branch);
    }
    if (rev(r.path) === r.candidate) {
      clean(r.path, r.branch, r.candidate);
      git(r.path, "merge", "--ff-only", "--no-overwrite-ignore", r.commit);
    }
    clean(r.path, r.branch, r.commit);
    if (!state.history.some((e) => e.commit === r.commit)) state.history.push(entry);
    update(r, "merged", { detached: null });
  }
  state.pid = process.pid;
  // A manual resume neither recovers nor dispatches other roads. The original worker may predate this fix.
  if (resume) {
    const [, id, oid] = args, matches = roads.filter((r) => r.item === id), [r] = matches;
    check(matches.length === 1 && roads.every((other) => other === r || other.slot !== r.slot), "Expected one retained road.");
    fixtureBlock(root, config, r, oid, replay);
    await setupRoad(r.path, config);
    clean(root, "main");
    const tally = fixtureBlock(root, config, r, oid, replay), lock = out(r.path, "run.lock");
    writeFileSync(lock, String(process.pid), { flag: "wx" });
    try {
      update(r, "working", { [replay ? "replayStash" : "fixtureStash"]: oid, token: randomUUID(), why: null });
      try {
        const { path, branch, item, token } = r;
        const worker = makeHarness(path, { path, branch, item, token });
        worker.reviewFixtures(id, tally, () => {
          git(path, "stash", "apply", "--quiet", oid);
          git(path, "diff", "--quiet", oid);
        }, replay ? { specs: options.items[id].replays, stash: oid } : undefined);
        git(path, "diff", "--quiet", oid, "--", ".", ":(exclude)plan");
      } finally {
        check(read(regular(lock)) === String(process.pid), "The road lock changed.");
        rmSync(lock);
      }
      await invoke(r);
      accept(r);
      await integrate(r);
    } catch (e) { fail(r, e); }
    return r.status === "merged" ? 0 : 1;
  }
  persist();
  for (const entry of state.history) {
    git(root, "merge-base", "--is-ancestor", entry.commit, "main");
    enqueue(entry);
  }
  const active = new Map(), slots = new Set();
  function fail(r, e) {
    if (["pushing", "pushed"].includes(r.status) || (r.status === "promoting" && rev(root, "main") === r.commit)) {
      update(r, r.status, { why: e.message }); throw e;
    }
    update(r, "repair", { why: e.message });
  }
  // A crash never authorizes another worker. Recover a complete receipt or keep the checkout for repair.
  for (const r of roads) {
    if (r.status === "merged") { owned(root, r); clean(r.path, r.branch, r.commit); }
    else if (r.status === "pushed") finish(r, json(join(queue, `${r.commit}.json`)));
    else if (r.status === "pushing" || (r.status === "promoting" && rev(root) === r.commit)) await publish(r);
    else if (r.status === "working") {
      try { accept(r); } catch (e) { fail(r, e); }
    } else if (r.status === "combining" && rev(r.path) === r.commit) update(r, "ready", { detached: r.commit });
    else if (["combining", "checking", "promoting"].includes(r.status)) update(r, "ready");
    else if (r.status !== "repair" && r.status !== "ready") update(r, "repair", { why: "Interrupted checkout setup." });
  }
  await kick();
  const attempt = async (r) => { try { await integrate(r); } catch (e) { fail(r, e); } };
  if (retry) {
    const r = roads.find((r) => r.item === retry && r.status === "repair");
    check(r?.candidate, `No retained reviewed candidate for ${retry}.`);
    await attempt(r);
  } else {
    for (const r of roads.filter((r) => r.status === "ready")) await attempt(r);
    const once = args.includes("--once");
    // Give unused slots the first choice on an unfiltered start. Keep numeric order after dispatch.
    const order = Array.from({ length: count }, (_, i) => i + 1), used = new Set(roads.map((r) => r.slot));
    const initial = want ? order : order.toSorted((a, b) => Number(used.has(a)) - Number(used.has(b)));
    let assigned = false;
    try {
      for (;;) {
        for (const slot of assigned ? order : initial) {
          if (want && assigned) break;
          const previous = roads.find((r) => r.slot === slot);
          if ((previous && previous.status !== "merged") || (once && slots.has(slot))) continue;
          clean(root, "main");
          const list = plan.items(root), busy = roads.filter((r) => r.status !== "merged");
          const skip = (it) => {
            if (want && it.id !== want) return true;
            const c = claim(it, options);
            return busy.some((r) => r.item === it.id || conflict(c, r.claim) || config.before[r.claim.group] === c.group
              || new RegExp(`(?<![A-Z0-9-])${r.item}(?![A-Z0-9-])`).test(it.text));
          };
          const { item } = nextItem(list, config, h.progress().blocked, skip);
          if (!item) break;
          const name = slotName(slot), r = { slot, branch: name, path: join(home, name), gitDir: previous?.gitDir,
            item: item.id, original: rev(root), claim: claim(item, options), token: randomUUID() };
          if (previous) roads[roads.indexOf(previous)] = r; else roads.push(r);
          update(r, "preparing");
          slots.add(slot); assigned = true;
          active.set(slot, worker(r, previous).then(() => r, (e) => { fail(r, e); return r; }));
        }
        if (!active.size) break;
        // Do not wait for the slower road. Only promotion is serial.
        const r = await Promise.race(active.values());
        active.delete(r.slot);
        if (r.status === "ready") await attempt(r);
      }
    } finally { await Promise.allSettled(active.values()); }
    if (want && !assigned) return 1;
  }
  await kick();
  return roads.every((r) => r.status === "merged") ? 0 : 1;
}
