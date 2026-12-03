// `npm run approve` as the planner runs it (#609, #610): the real script in a throwaway repository.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { approvalPath, messageHash } from "./approve.mjs";

const script = join(import.meta.dirname, "approve-run.mjs");

/** A repository with one commit, its crew folder, and a land message. */
function world() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "approve-run-")));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  Object.assign(env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", TUIOS_PANE_ID: "pane-1" });
  const git = (...args) => spawnSync("git", args, { cwd: root, env, encoding: "utf8" }).stdout.trim();
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "a"), "a\n");
  git("add", "a");
  git("commit", "-q", "-m", "a");
  const reports = join(root, ".claude/decisions/crew/reports");
  mkdirSync(reports, { recursive: true });
  writeFileSync(join(root, "message"), "#609 a slice\n");
  return {
    root, reports,
    commit: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    approve: (sha, cwd = root) => spawnSync(process.execPath, [script, "wip/609", sha, join(root, "message")], { cwd, env, encoding: "utf8" }),
    // a linked worktree, as the planner's or a builder's: approve finds the report and the record folder of the main checkout
    linked: () => {
      git("worktree", "add", "-q", "--detach", join(root, "linked"), "HEAD");
      return join(root, "linked");
    },
  };
}

// [name, check reports by file name, refusal pattern or null (writes the approval), run from a linked worktree]
const runCases = [
  ["the report of the ticket says MERGE: writes the approval", { "609-check.md": "Verdict: **MERGE**\n" }, null],
  ["from a linked worktree: the report and the record folder of the main checkout", { "609-check.md": "Verdict: **MERGE**\n" }, null, true],
  ["no report (#610)", {}, /no check report at .*609-check\.md/],
  ["an empty report (#610)", { "609-check.md": "" }, /is empty/],
  ["only the report of another ticket (#610)", { "608-check.md": "Verdict: **MERGE**\n" }, /no check report at .*609-check\.md/],
  ["the report says MERGE AFTER CHANGES", { "609-check.md": "Verdict: **MERGE AFTER CHANGES**\n" }, /approve needs MERGE/],
];
for (const [name, reports, refused, linked = false] of runCases) {
  test(`approve run: ${name}`, () => {
    const w = world();
    try {
      for (const [file, text] of Object.entries(reports)) writeFileSync(join(w.reports, file), text);
      const ran = w.approve(w.commit.slice(0, 8), linked ? w.linked() : undefined);
      const path = approvalPath(join(w.root, ".git"), w.tree);
      if (refused) {
        assert.equal(ran.status, 1, ran.stdout + ran.stderr);
        assert.match(ran.stderr, refused);
        assert.equal(existsSync(path), false, "a refused approve wrote a record");
      } else {
        assert.equal(ran.status, 0, ran.stderr);
        assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
          tree: w.tree, commit: w.commit, branch: "wip/609", approver: "pane-1",
          report: join(w.reports, "609-check.md"), message: messageHash(readFileSync(join(w.root, "message"))),
        });
      }
    } finally {
      rmSync(w.root, { recursive: true, force: true });
    }
  });
}

test("approve run: a second approval of the tree with a new message replaces the first", () => {
  const w = world();
  try {
    writeFileSync(join(w.reports, "609-check.md"), "Verdict: MERGE\n");
    assert.equal(w.approve(w.commit).status, 0);
    writeFileSync(join(w.root, "message"), "#609 a slice, new text\n");
    assert.equal(w.approve(w.commit).status, 0);
    const record = JSON.parse(readFileSync(approvalPath(join(w.root, ".git"), w.tree), "utf8"));
    assert.equal(record.message, messageHash(Buffer.from("#609 a slice, new text\n")));
  } finally {
    rmSync(w.root, { recursive: true, force: true });
  }
});

test("approve run: no commit", () => {
  const w = world();
  try {
    writeFileSync(join(w.reports, "609-check.md"), "Verdict: MERGE\n");
    const ran = w.approve("0".repeat(40));
    assert.equal(ran.status, 1);
    assert.match(ran.stderr, /is no commit: fetch it/);
  } finally {
    rmSync(w.root, { recursive: true, force: true });
  }
});
