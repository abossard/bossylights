// Calculations for `npm run land` (skill `land-ticket`): no files, no processes.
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

/**
 * What main's reach shares with the reach of the branch's verify, as words, or null (#616). test:e2e runs
 * `cargo run -p engine-server` (playwright.config.ts), so the UI also meets each reach that holds engine-server: a reach
 * holds each crate that depends on its crates.
 */
function shared(main, tip) {
  if (!main.everything && main.crates.length === 0 && !main.ui) return null;
  if (main.everything) return `main changed ${main.everything}, which reaches everything`;
  if (tip.everything) return `the verify reached everything (${tip.everything})`;
  const crate = main.crates.find((c) => tip.crates.includes(c));
  if (crate) return `main and the branch both reach ${crate}`;
  const engine = (reach) => reach.crates.includes("engine-server");
  if ((main.ui && (tip.ui || engine(tip))) || (tip.ui && engine(main))) return "main and the branch both reach the UI or the engine that test:e2e runs";
  return null;
}

/**
 * Which tree the passed verify covers (#616): { tree, trusted, why }. why: the refusal, else null. tree: the tree of the
 * squash onto origin/main, tipTree: of the branch alone, record and tipRecord: what `npm run verify` recorded for them,
 * mainFiles: what main changed since the branch last took it in. The tip record is trusted when main's reach over the
 * tip's crate list shares nothing with the tip's reach (owner choice A3). A record from before #616 has no reach.
 */
function coveredTree({ branch, tree, tipTree, record, tipRecord = null, mainFiles = [] }) {
  if (record?.tree === tree && record.suites?.length > 0) return { tree, trusted: false, why: null };
  if (tree === tipTree) return { tree: null, trusted: false, why: `no passed "npm run verify -- <commit>" for the tree of ${branch}: verify its tip, then land` };
  const again = `${branch} squashed onto origin/main is another tree than ${branch}: merge origin/main into it, push, verify again`;
  if (!(tipRecord?.tree === tipTree && tipRecord.suites?.length > 0 && tipRecord.reach && tipRecord.crates)) return { tree: null, trusted: false, why: again };
  const both = shared(reachOf(mainFiles, tipRecord.crates), tipRecord.reach);
  if (both) return { tree: null, trusted: false, why: `${again} (${both})` };
  return { tree: tipTree, trusted: true, why: null };
}

/** Check the worktree and merge before deciding whether a verify record covers it. */
export function landingOf(facts) {
  const why = branchRefusal(facts);
  return why ? { tree: null, trusted: false, why } : coveredTree(facts);
}

// CI and mutants on the pull request are GitHub's to require (#383), not land's.
function branchRefusal({ branch, remoteTip, localTip, here, worktree, dirty, conflict, empty }) {
  const folder = branch.replaceAll("/", "-");
  if (remoteTip === null) return `origin has no ${branch}: push it, the review reads the pushed branch`;
  if (localTip !== null && localTip !== remoteTip) return `local ${branch} differs from origin: push it or drop the local commits`;
  if (worktree !== null && worktree.split("/").at(-1) !== folder) return `the worktree of ${branch} is ${worktree}: its folder must be named ${folder}`;
  if (worktree === here) return `this is the worktree of ${branch}: run land from another checkout`;
  if (dirty) return `the worktree of ${branch} has uncommitted changes`;
  if (conflict) return `${branch} does not merge cleanly onto origin/main: rebase it`;
  if (empty) return `${branch} changes nothing on origin/main: landed already, or no change`;
  return null;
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
