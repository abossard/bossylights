// Calculations for `npm run approve` (skill `land-ticket`, #609, #610): no files, no processes.
import { createHash } from "node:crypto";

/** Arguments: <wip/branch> <sha> <message-file>. Throws the usage text otherwise. */
export function parseArgs(argv) {
  if (argv.length !== 3 || !/^wip\/[A-Za-z0-9][\w.-]*$/.test(argv[0]) || argv.some((a) => a.startsWith("-"))) {
    throw new Error("usage: npm run approve -- wip/<N> <sha> <message-file>");
  }
  return { branch: argv[0], sha: argv[1], messageFile: argv[2] };
}

/** The check report of the ticket of `branch` (#610): <crew>/reports/<N>-check.md, <N> the name after wip/. */
export function reportPath(crew, branch) {
  return `${crew}/reports/${branch.slice("wip/".length)}-check.md`;
}

/** Where the approval of a tree lives: beside its verify record, in the git folder every worktree shares. */
export function approvalPath(commonDir, tree) {
  return `${commonDir}/bossylights-verified/${tree}.approved.json`;
}

/** The sha-256 of the land message's bytes: land compares it with the message it gets. */
export function messageHash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The last verdict of a check report: MERGE, MERGE AFTER CHANGES, DO NOT MERGE, or null. "Verdict: <word>" in one line, the words in capitals. */
export function verdictOf(report) {
  const verdicts = [...report.matchAll(/\b[Vv]erdict[^\w\n]*(DO NOT MERGE|MERGE AFTER CHANGES|MERGE)\b/g)];
  return verdicts.at(-1)?.[1] ?? null;
}

/** Why the commit may not be approved, or null. commit: the full sha or null; report, message: file text or null. */
export function refusal({ sha, commit, reportPath, report, message }) {
  if (commit === null) return `${sha} is no commit: fetch it`;
  if (report === null) return `no check report at ${reportPath}: the checker writes it`;
  if (report.trim() === "") return `the check report ${reportPath} is empty`;
  const verdict = verdictOf(report);
  if (verdict !== "MERGE") return `the last verdict of the check report ${reportPath} is ${verdict ?? "missing"}: approve needs MERGE`;
  if (message === null || message.trim() === "") return "no land message: write it first (public-text)";
  return null;
}

/** The approval record. message: messageHash of the land message. */
export function approvalOf({ tree, commit, branch, approver, report, message }) {
  return { tree, commit, branch, approver, report, message };
}
