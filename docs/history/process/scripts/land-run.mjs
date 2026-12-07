// `npm run land -- <wip/branch> <message-file>`: a reviewed WIP branch goes to GitHub as a pull request onto main
// with auto-merge on: one squashed commit, the message as its text (#383). GitHub merges it once the required checks
// (CI, mutants of the diff) are green; land does not wait. Reads every fact first (land.mjs decides), then writes.
// It runs no check. The verify must cover the squash tree or the tip after a clean, disjoint change on main (#616).
// After the merge the next slice starts from origin/main: `git -C ../wip-<ticket> merge origin/main`.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { landingOf, parseArgs, prMessage, prSteps, worktreeOf } from "./land.mjs";
import { recordPath } from "./verify.mjs";

const run = (command, args) => spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 26 });
const failure = (command, args, r) => `${command} ${args.join(" ")}: ${(r.error?.message ?? r.stderr).trim()}`;
const out = (command, ...args) => {
  const r = run(command, args);
  if (r.status !== 0) throw new Error(failure(command, args, r));
  return r.stdout.trim();
};
const git = (...args) => out("git", ...args);
const tipOf = (ref) => run("git", ["rev-parse", "--verify", "-q", `${ref}^{commit}`]).stdout.trim() || null;

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
const { branch, messageFile } = args;
try {
  const message = readFileSync(messageFile, "utf8");
  git("fetch", "--no-tags", "--prune", "origin", "+refs/heads/main:refs/remotes/origin/main", `+refs/heads/wip/*:refs/remotes/origin/wip/*`);
  const base = git("rev-parse", "refs/remotes/origin/main");
  const remoteTip = tipOf(`refs/remotes/origin/${branch}`);
  const worktree = worktreeOf(git("worktree", "list", "--porcelain"), branch);
  const merge = remoteTip && run("git", ["merge-tree", "--write-tree", base, remoteTip]);
  if (merge && merge.status > 1) throw new Error(`git merge-tree: ${merge.stderr.trim()}`);
  const tree = merge?.status === 0 ? merge.stdout.split("\n")[0] : null;
  const commonDir = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  const readRecord = (hash) => {
    const path = hash && recordPath(commonDir, hash);
    return path && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
  };
  const tipTree = remoteTip && git("rev-parse", `${remoteTip}^{tree}`);
  const tipRecord = tree !== null && tree !== tipTree ? readRecord(tipTree) : null;
  const since = tipRecord ? git("merge-base", base, remoteTip) : null;
  const { why, trusted } = landingOf({
    branch,
    remoteTip,
    localTip: tipOf(`refs/heads/${branch}`),
    here: git("rev-parse", "--show-toplevel"),
    worktree,
    dirty: worktree !== null && git("-C", worktree, "status", "--porcelain") !== "",
    conflict: merge?.status === 1,
    empty: tree !== null && tree === git("rev-parse", `${base}^{tree}`),
    tree,
    tipTree,
    record: readRecord(tree),
    tipRecord,
    // A moved file can affect tests at both its paths.
    mainFiles: since ? git("diff", "--name-only", "--no-renames", since, base).split("\n").filter(Boolean) : [],
  });
  if (why) throw new Error(why);
  if (trusted) console.log(`land: main changed only what the verify of ${branch} did not reach: its record is trusted (#616)`);

  const open = JSON.parse(out("gh", "pr", "list", "--head", branch, "--base", "main", "--state", "open", "--json", "number"));
  const { title, body } = prMessage(message);
  for (const step of prSteps({ branch, pr: open[0]?.number ?? null, title, body })) out("gh", ...step);
  const pr = JSON.parse(out("gh", "pr", "view", branch, "--json", "number,url"));
  console.log(`land: ${branch} (${remoteTip.slice(0, 7)}) is pull request #${pr.number}, auto-merge on: ${pr.url}`);
  console.log("land: GitHub squashes it onto main once CI and mutants are green. Nothing to wait for here.");
} catch (error) {
  console.error(`land: ${error.message}`);
  process.exit(1);
}
