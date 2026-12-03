// Calculations for `npm run land` (skill `land-ticket`): no files, no processes.
import { verdictOf } from "./approve.mjs";
import { reachOf } from "./verify.mjs";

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

/** engine-server and each crate it depends on: test:e2e runs `cargo run -p engine-server` (playwright.config.ts). */
function e2eCrates(crates) {
  const runs = new Set(["engine-server"]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of crates) if (runs.has(c.name)) for (const d of c.deps) if (!runs.has(d)) grew = runs.add(d);
  }
  return runs;
}

/** What main's reach shares with the reach of the branch's verify, as words, or null (#616). crates: the tip's list. */
function shared(main, tip, crates) {
  if (!main.everything && main.crates.length === 0 && !main.ui) return null;
  if (main.everything) return `main changed ${main.everything}, which reaches everything`;
  if (tip.everything) return `the verify reached everything (${tip.everything})`;
  const crate = main.crates.find((c) => tip.crates.includes(c));
  if (crate) return `main and the branch both reach ${crate}`;
  const e2e = e2eCrates(crates);
  const engine = (reach) => reach.crates.some((c) => e2e.has(c));
  if ((main.ui && (tip.ui || engine(tip))) || (tip.ui && engine(main))) return "main and the branch both reach the UI or the engine that test:e2e runs";
  return null;
}

/**
 * Which tree the passed verify covers (#616): { tree, trusted, why }. why: the refusal, else null. tree: the tree of the
 * squash onto origin/main, tipTree: of the branch alone, record and tipRecord: what `npm run verify` recorded for them,
 * mainFiles: what main changed since the branch last took it in. The tip record is trusted when main's reach over the
 * tip's crate list shares nothing with the tip's reach (owner choice A3). A record from before #616 has no reach.
 */
export function coveredTree({ branch, tree, tipTree, record, tipRecord = null, mainFiles = [] }) {
  if (record?.tree === tree && record.suites?.length > 0) return { tree, trusted: false, why: null };
  if (tree === tipTree) return { tree: null, trusted: false, why: `no passed "npm run verify -- <commit>" for the tree of ${branch}: verify its tip, then land` };
  const again = `${branch} squashed onto origin/main is another tree than ${branch}: merge origin/main into it, push, verify again`;
  if (!(tipRecord?.tree === tipTree && tipRecord.suites?.length > 0 && tipRecord.reach && tipRecord.crates)) return { tree: null, trusted: false, why: again };
  const both = shared(reachOf(mainFiles, tipRecord.crates), tipRecord.reach, tipRecord.crates);
  if (both) return { tree: null, trusted: false, why: `${again} (${both})` };
  return { tree: tipTree, trusted: true, why: null };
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
 * dirty, conflict, empty (the merge leaves origin/main's tree as it is), what coveredTree reads, and approval, report,
 * message for approvalRefusal: the approval of the tree that coveredTree gives.
 * CI and mutants on the pull request are GitHub's to require (#383), not land's.
 */
export function refusal({ branch, remoteTip, localTip, here, worktree, dirty, conflict, empty, tree, tipTree, record, tipRecord, mainFiles, approval, report, message }) {
  const folder = branch.replaceAll("/", "-");
  if (remoteTip === null) return `origin has no ${branch}: push it, the review reads the pushed branch`;
  if (localTip !== null && localTip !== remoteTip) return `local ${branch} differs from origin: push it or drop the local commits`;
  if (worktree !== null && worktree.split("/").at(-1) !== folder) return `the worktree of ${branch} is ${worktree}: its folder must be named ${folder}`;
  if (worktree === here) return `this is the worktree of ${branch}: run land from another checkout`;
  if (dirty) return `the worktree of ${branch} has uncommitted changes`;
  if (conflict) return `${branch} does not merge cleanly onto origin/main: rebase it`;
  if (empty) return `${branch} changes nothing on origin/main: landed already, or no change`;
  const covered = coveredTree({ branch, tree, tipTree, record, tipRecord, mainFiles });
  return covered.why ?? approvalRefusal({ branch, tree: covered.tree, approval, report, message });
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
