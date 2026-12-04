// `npm run land` as a worker runs it (#335): the real script in a throwaway repository, with fake gh and npm.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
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

/** Real Git branches, with main moving one file after the branch was verified. */
function world({ mainFile = "docs/moved.md", moveFrom = null, conflict = false } = {}) {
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
  const commit = (cwd, file, text = file) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), `${text}\n`);
    git(cwd, "add", ".");
    git(cwd, "commit", "-q", "-m", file);
  };
  const main = join(root, "main");
  const wip = join(root, "wip-x");
  const other = join(root, "other");
  git(root, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(root, "clone", "-q", "origin.git", "main");
  commit(main, "first");
  if (moveFrom) {
    // Keep the crate directory in place: this row tests a file rename, not a directory rename.
    commit(main, "crates/a/src/stays.rs");
    commit(main, moveFrom);
  }
  if (conflict) commit(main, mainFile, "base");
  git(main, "push", "-q", "origin", "main");
  const fork = git(main, "rev-parse", "HEAD");
  git(main, "worktree", "add", "-q", "-b", "wip/x", wip, "origin/main");
  if (conflict) commit(wip, mainFile, "branch");
  else commit(wip, "crates/a/src/slice.rs");
  git(wip, "push", "-q", "origin", "wip/x");
  if (moveFrom) {
    mkdirSync(dirname(join(main, mainFile)), { recursive: true });
    git(main, "mv", moveFrom, mainFile);
    git(main, "commit", "-q", "-m", "move");
  } else commit(main, mainFile, "main");
  git(main, "push", "-q", "origin", "main");
  git(main, "worktree", "add", "-q", "--detach", other, "main");
  writeFileSync(join(root, "message"), "#335 a slice\n");
  const base = git(main, "rev-parse", "main");
  const tip = git(wip, "rev-parse", "HEAD");
  return {
    root, env, git, base,
    squash: conflict ? null : git(main, "merge-tree", "--write-tree", base, tip),
    tipTree: git(wip, "rev-parse", "HEAD^{tree}"),
    record: (tree, reach) => {
      const path = recordPath(join(main, ".git"), tree); // the git folder every worktree shares, where verify writes it
      mkdirSync(join(path, ".."), { recursive: true });
      const crates = [{ name: "a", dir: "crates/a", deps: [], reads: [] }];
      const scope = reach ? { reach, crates } : {};
      writeFileSync(path, JSON.stringify({ tree, commit: tip, base: fork, suites: ["test:checks"], left: [], ...scope }));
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

const checkedA = { everything: null, crates: ["a"], ui: false };
const checkedDocs = { everything: null, crates: [], ui: false };
// An old record can only cover its exact tree. The other rows use the record that #616 adds.
const landCases = [
  ["recorded is the squash onto the moved main", {}, "squash", null, null],
  ["the branch has an old tip record", {}, "tipTree", null, /another tree than wip\/x/],
  ["T3: main changed only a doc", {}, "tipTree", checkedA, null],
  ["T4: main changed a covered crate", { mainFile: "crates/a/src/moved.rs" }, "tipTree", checkedA, /both reach a/],
  ["T7e: main moved a covered file to docs", { mainFile: "docs/moved.rs", moveFrom: "crates/a/src/moved.rs" }, "tipTree", checkedA, /both reach a/],
  ["T10: main and the branch change the same doc", { conflict: true }, "tipTree", checkedDocs, /does not merge cleanly/],
];
// A hang guard, not a speed check (#605).
const HANG_MS = 600_000;
for (const [name, change, recorded, reach, refused] of landCases) {
  test(`land run: ${name}: ${refused ? "refused, no pull request" : "pull request, main untouched, no new verify"}`, { timeout: HANG_MS }, async (t) => {
    const w = world(change);
    try {
      if (!change.conflict) assert.notEqual(w.squash, w.tipTree);
      w.record(w[recorded], reach);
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
        if (reach) assert.match(out, /its record is trusted \(#616\)/);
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
