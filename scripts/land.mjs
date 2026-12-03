// Calculations for `npm run land` (skill `land-ticket`): no files, no processes.
import { verdictOf } from "./approve.mjs";

/** Arguments: <wip/branch> <message-file>. Throws the usage text otherwise. */
export function parseArgs(argv) {
  if (argv.length !== 2 || !/^wip\/[A-Za-z0-9][\w.-]*$/.test(argv[0]) || argv[1].startsWith("-")) {
    throw new Error("usage: npm run land -- <wip/branch> <message-file>");
  }
  return { branch: argv[0], messageFile: argv[1] };
}

/** The folder of the worktree that has `branch` checked out, from `git worktree list --porcelain`, or null. */
export function worktreeOf(porcelain, branch) {
  const entry = porcelain.split("\n\n").find((block) => block.split("\n").includes(`branch refs/heads/${branch}`));
  return entry?.match(/^worktree (.+)$/m)?.[1] ?? null;
}

/**
 * Why the passed check does not cover what land would push, or null. tree: the tree of the squash onto origin/main,
 * tipTree: the tree of the branch alone, record: what `npm run verify` recorded for `tree`, or null.
 */
export function recordRefusal({ branch, tree, tipTree, record }) {
  if (record?.tree === tree && record.suites?.length > 0) return null;
  if (tree !== tipTree) return `${branch} squashed onto origin/main is another tree than ${branch}: merge origin/main into it, push, verify again`;
  return `no passed "npm run verify -- <commit>" for the tree of ${branch}: verify its tip, then land`;
}

/**
 * Why the approval does not cover what land would push, or null (#609, #610). approval: what `npm run approve` wrote
 * for `tree`, or null. report: the text of the approval's check report now, or null. message: messageHash of the
 * land message that land got.
 */
export function approvalRefusal({ branch, tree, approval, report, message }) {
  if (approval === null) return `no approval for the tree of ${branch}: the planner runs npm run approve -- ${branch} <sha> <message-file>`;
  if (approval.tree !== tree) return `the approval names another tree than ${branch}`;
  if (approval.branch !== branch) return `the approval is for ${approval.branch}, not ${branch}`;
  if (report === null || verdictOf(report) !== "MERGE") return `the check report ${approval.report} of the approval is missing or empty, or its last verdict is not MERGE`;
  if (approval.message !== message) return "the land message differs from the approved one: approve again";
  return null;
}

/**
 * Why `branch` may not land, or null. Facts, all read before anything is written:
 * remoteTip, localTip (null when absent), here (this checkout's folder), worktree (the branch's folder or null),
 * dirty, conflict, empty (the merge leaves origin/main's tree as it is), what recordRefusal and approvalRefusal read.
 * CI and mutants on the pull request are GitHub's to require (#383), not land's.
 */
export function refusal({ branch, remoteTip, localTip, here, worktree, dirty, conflict, empty, tree, tipTree, record, approval, report, message }) {
  const folder = branch.replaceAll("/", "-");
  if (remoteTip === null) return `origin has no ${branch}: push it, the review reads the pushed branch`;
  if (localTip !== null && localTip !== remoteTip) return `local ${branch} differs from origin: push it or drop the local commits`;
  if (worktree !== null && worktree.split("/").at(-1) !== folder) return `the worktree of ${branch} is ${worktree}: its folder must be named ${folder}`;
  if (worktree === here) return `this is the worktree of ${branch}: run land from another checkout`;
  if (dirty) return `the worktree of ${branch} has uncommitted changes`;
  if (conflict) return `${branch} does not merge cleanly onto origin/main: rebase it`;
  if (empty) return `${branch} changes nothing on origin/main: landed already, or no change`;
  return recordRefusal({ branch, tree, tipTree, record }) ?? approvalRefusal({ branch, tree, approval, report, message });
}

/** The pull request's title and body from the landing message: its first line, and the rest. */
export function prMessage(message) {
  const [title, ...rest] = message.trim().split("\n");
  return { title: title.trim(), body: rest.join("\n").trim() };
}

/**
 * The gh calls that hand `branch` to GitHub (#383): a pull request onto main (or its open one, retitled), then
 * auto-merge as one squashed commit with the landing message. GitHub merges once the required checks are green.
 * pr: the number of the branch's open pull request, or null.
 */
export function prSteps({ branch, pr, title, body }) {
  const open = pr === null
    ? ["pr", "create", "--base", "main", "--head", branch, "--title", title, "--body", body]
    : ["pr", "edit", String(pr), "--title", title, "--body", body];
  const target = pr === null ? branch : String(pr);
  return [open, ["pr", "merge", target, "--auto", "--squash", "--subject", title, "--body", body]];
}
