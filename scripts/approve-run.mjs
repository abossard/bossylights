// `npm run approve -- wip/<N> <sha> <message-file>` (#609, #610): the approval of a checked commit for `npm run land`.
// It refuses without the check report of the ticket, crew/reports/<N>-check.md, and without a land message.
// It writes the approval of the commit's tree beside its verify record: land refuses a tree with no approval, an
// approval of another branch, a report that is gone, or a land message that differs from the approved one.
// It does not check who approves (#618).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { approvalOf, approvalPath, messageHash, parseArgs, refusal, reportPath } from "./approve.mjs";

const git = (...args) => spawnSync("git", args, { encoding: "utf8" });
const read = (path) => (existsSync(path) ? readFileSync(path) : null);

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
const { branch, sha, messageFile } = args;
const commonDir = git("rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim();
const report = reportPath(join(dirname(commonDir), ".claude/decisions/crew"), branch);
const commit = git("rev-parse", "--verify", "-q", `${sha}^{commit}`).stdout.trim() || null;
const message = read(messageFile);
const why = refusal({ sha, commit, reportPath: report, report: read(report)?.toString("utf8") ?? null, message: message?.toString("utf8") ?? null });
if (why) {
  console.error(`approve: ${why}`);
  process.exit(1);
}
const tree = git("rev-parse", `${commit}^{tree}`).stdout.trim();
const path = approvalPath(commonDir, tree);
const approver = process.env.TUIOS_PANE_ID || userInfo().username;
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, `${JSON.stringify(approvalOf({ tree, commit, branch, approver, report, message: messageHash(message) }), null, 2)}\n`);
console.log(`approve: ${branch} at ${commit.slice(0, 8)} (tree ${tree.slice(0, 7)}) approved in ${path}: land trusts it with this message`);
