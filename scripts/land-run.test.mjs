// `npm run land` as a worker runs it (#335): the real script in a throwaway repository, with fake gh and npm.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { approvalPath, messageHash } from "./approve.mjs";
import { recordPath } from "./verify.mjs";

const script = join(import.meta.dirname, "land-run.mjs");
const fakes = {
  // every call logged; the branch has no open pull request yet, then #9
  gh: `const args = process.argv.slice(2);
require("node:fs").appendFileSync(process.env.FAKE_GH, JSON.stringify(args) + "\\n");
if (args[1] === "list") console.log("[]");
if (args[1] === "view") console.log(JSON.stringify({ number: 9, url: "https://github.com/o/r/pull/9" }));`,
  // land runs no check: any npm call is logged
  npm: `require("node:fs").appendFileSync(process.env.FAKE_NPM, process.argv.slice(2).join(" ") + "\\n");
process.exit(1);`,
};

/**
 * origin, its main checkout, wip-x on wip/x (one commit, pushed), main moved past it by mainFile, and the worktree other.
 * moveFrom: a file on main before the branch, which main then moves to mainFile.
 */
function world(mainFile = "moved", moveFrom = null) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "land-run-")));
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const [name, body] of Object.entries(fakes)) {
    writeFileSync(join(bin, name), `#!${process.execPath}\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  Object.assign(env, { PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", FAKE_NPM: join(root, "npm.log"), FAKE_GH: join(root, "gh.log") });
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = (cwd, file) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), `${file}\n`);
    git(cwd, "add", ".");
    git(cwd, "commit", "-q", "-m", file);
  };
  const main = join(root, "main");
  const wip = join(root, "wip-x");
  const other = join(root, "other");
  git(root, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(root, "clone", "-q", "origin.git", "main");
  commit(main, "first");
  if (moveFrom) commit(main, moveFrom);
  git(main, "push", "-q", "origin", "main");
  git(main, "worktree", "add", "-q", "-b", "wip/x", wip, "origin/main");
  commit(wip, "slice");
  git(wip, "push", "-q", "origin", "wip/x");
  if (moveFrom) {
    mkdirSync(dirname(join(main, mainFile)), { recursive: true });
    git(main, "mv", moveFrom, mainFile);
    git(main, "commit", "-q", "-m", "move");
  } else commit(main, mainFile);
  git(main, "push", "-q", "origin", "main");
  git(main, "worktree", "add", "-q", "--detach", other, "main");
  writeFileSync(join(root, "message"), "#335 a slice\n");
  const base = git(main, "rev-parse", "main");
  const tip = git(wip, "rev-parse", "HEAD");
  return {
    root, env, git, base,
    squash: git(main, "merge-tree", "--write-tree", base, tip),
    tipTree: git(wip, "rev-parse", "HEAD^{tree}"),
    // reach: what the branch's verify reached (#616), with the workspace of one crate a; null: a record from before #616
    record: (tree, reach = null) => {
      const path = recordPath(join(main, ".git"), tree); // the git folder every worktree shares, where verify writes it
      mkdirSync(join(path, ".."), { recursive: true });
      const covers = reach ? { reach, crates: [{ name: "a", dir: "crates/a", deps: [], reads: [] }] } : {};
      writeFileSync(path, JSON.stringify({ tree, commit: tip, base, suites: ["test:checks"], left: [], ...covers }));
    },
    // what npm run approve writes for tree; report: the text of the check report, or null for no file
    approve: (tree, report) => {
      const path = approvalPath(join(main, ".git"), tree);
      const reportFile = join(root, "x-check.md");
      if (report !== null) writeFileSync(reportFile, report);
      mkdirSync(join(path, ".."), { recursive: true });
      const message = messageHash(readFileSync(join(root, "message")));
      writeFileSync(path, JSON.stringify({ tree, commit: tip, branch: "wip/x", approver: "planner", report: reportFile, message }));
    },
    // land from the worktree other: neither the branch's own nor the main checkout
    land: () => {
      const child = spawn(process.execPath, [script, "wip/x", join(root, "message")], { cwd: other, env, stdio: "pipe" });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      return { child, ended: new Promise((ended) => child.on("close", (status) => ended({ status, out }))) };
    },
    originMain: () => git(main, "ls-remote", "origin", "refs/heads/main").split("\t")[0],
    gh: () => (existsSync(env.FAKE_GH) ? readFileSync(env.FAKE_GH, "utf8") : "").split("\n").filter(Boolean).map((l) => JSON.parse(l)),
  };
}

// [name, the tree verify recorded: squash or tip, the tree approved: squash, tip or null, the check report or null,
//  the land message after the approval or null, refusal pattern or null (lands)]. Only the rows that read a file:
//  the other refusals are rows of land.test.mjs.
const landCases = [
  ["recorded and approved is the squash onto the moved main", "squash", "squash", "Verdict: MERGE\n", null, null],
  ["T3 (#616): the tip is recorded and approved, main changed only a doc: trusted", "tip", "tip", "Verdict: MERGE\n", null, null, "docs/moved.md"],
  ["T4 (#616): the tip is recorded and approved, main changed the crate the branch verified", "tip", "tip", "Verdict: MERGE\n", null, /both reach a/, "crates/a/src/moved.rs"],
  ["T7e (#616): main moved a file of the verified crate to docs/", "tip", "tip", "Verdict: MERGE\n", null, /both reach a/, "docs/x.rs", "crates/a/src/x.rs"],
  ["recorded is the branch alone", "tip", "squash", "Verdict: MERGE\n", null, /another tree than wip\/x/],
  ["no approval (#609)", "squash", null, "Verdict: MERGE\n", null, /no approval for the tree of wip\/x/],
  ["an approval of the branch alone (#609)", "squash", "tip", "Verdict: MERGE\n", null, /no approval for the tree of wip\/x/],
  ["the check report of the approval is gone (#610)", "squash", "squash", null, null, /check report .* missing or empty/],
  ["the land message changed after the approval (#609)", "squash", "squash", "Verdict: MERGE\n", "#335 another text\n", /land message differs/],
];
// A hang limit, not a speed check: under a load average of 60 one row took more than 60 s (#605).
const HANG_MS = 600_000;
for (const [name, recorded, approved, report, edited, refused, mainFile, moveFrom] of landCases) {
  test(`land run: ${name}: ${refused ? "refused, no pull request" : "a pull request with auto-merge, main untouched, no check run again"}`, { timeout: HANG_MS }, async (t) => {
    const w = world(mainFile, moveFrom);
    try {
      assert.notEqual(w.squash, w.tipTree);
      const trees = { squash: w.squash, tip: w.tipTree };
      w.record(trees[recorded], mainFile ? { everything: null, crates: ["a"], ui: false } : null);
      if (approved) w.approve(trees[approved], report);
      if (edited) writeFileSync(join(w.root, "message"), edited);
      const landing = w.land();
      t.signal.addEventListener("abort", () => landing.child.kill());
      const ran = await landing.ended;
      const out = ran.out;
      assert.equal(existsSync(w.env.FAKE_NPM), false, "land ran npm");
      assert.equal(w.originMain(), w.base, "land pushed to main");
      const asked = w.gh().map((args) => args.slice(0, 2).join(" "));
      if (!refused) {
        assert.equal(ran.status, 0, out);
        assert.deepEqual(asked, ["pr list", "pr create", "pr merge", "pr view"]);
        assert.match(out, /pull request #9, auto-merge on/);
        if (mainFile) assert.match(out, /its record is trusted \(#616\)/);
      } else {
        assert.equal(ran.status, 1, out);
        assert.match(out, refused);
        assert.deepEqual(asked, []);
      }
    } finally {
      rmSync(w.root, { recursive: true, force: true });
    }
  });
}
