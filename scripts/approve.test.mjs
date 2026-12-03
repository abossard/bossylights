import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalOf, approvalPath, messageHash, parseArgs, refusal, reportPath, verdictOf } from "./approve.mjs";

const sha = "c".repeat(40);
// [argv, parsed or null]
const argCases = [
  [["wip/609", sha, "m.md"], { branch: "wip/609", sha, messageFile: "m.md" }],
  [["wip/546-part2", "c79a728", "/tmp/m"], { branch: "wip/546-part2", sha: "c79a728", messageFile: "/tmp/m" }],
  [["wip/609", sha], null],
  [["wip/609", sha, "m.md", "extra"], null],
  [["main", sha, "m.md"], null],
  [["wip/", sha, "m.md"], null],
  [["wip/609", "-f", "m.md"], null],
  [["wip/609", sha, "--force"], null],
];
for (const [argv, parsed] of argCases) {
  test(`approve args ${JSON.stringify(argv)}`, () => {
    if (parsed) assert.deepEqual(parseArgs(argv), parsed);
    else assert.throws(() => parseArgs(argv), /usage: npm run approve -- wip\/<N> <sha> <message-file>/);
  });
}

// [branch, its check report] (#610: the report of this ticket)
const reportCases = [
  ["wip/609", "/p/crew/reports/609-check.md"],
  ["wip/546-part2", "/p/crew/reports/546-part2-check.md"],
];
for (const [branch, path] of reportCases) {
  test(`approve report of ${branch}`, () => assert.equal(reportPath("/p/crew", branch), path));
}

test("approve record path: beside the verify record of the tree", () => {
  assert.equal(approvalPath("/p/.git", "f".repeat(40)), `/p/.git/bossylights-verified/${"f".repeat(40)}.approved.json`);
});

// [name, message bytes, sha-256]
const hashCases = [
  ["empty", "", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
  ["abc", "abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
  ["a new line counts", "abc\n", "edeaaff3f1774ad2888673770c6d64097e391bc362d7d6fb34982ddf0efd18cb"],
];
for (const [name, bytes, hash] of hashCases) {
  test(`approve message hash: ${name}`, () => assert.equal(messageHash(Buffer.from(bytes)), hash));
}

// [name, report text, its last verdict or null]
const verdictCases = [
  ["bold", "# Check\n\nVerdict: **MERGE**\n", "MERGE"],
  ["a heading", "## Verdict: MERGE AFTER CHANGES (text only)\n", "MERGE AFTER CHANGES"],
  ["do not merge", "Verdict: DO NOT MERGE\n", "DO NOT MERGE"],
  ["the last round decides", "Verdict: **MERGE AFTER CHANGES**\n\n## Round 2\n\nVerdict: **MERGE**\n", "MERGE"],
  ["a later round can take it back", "Verdict: MERGE\n\nVerdict: DO NOT MERGE\n", "DO NOT MERGE"],
  ["the word in a sentence is no verdict", "The checker says MERGE when it is done.\n", null],
  ["a verdict inside a sentence", "All rows pass. Verdict: **MERGE**, with one note.\n", "MERGE"],
  ["a later round in a heading takes it back", "Verdict: MERGE\n\n## Round 2 verdict: DO NOT MERGE\n", "DO NOT MERGE"],
  ["two verdicts in one line: the last decides", "Verdict: MERGE AFTER CHANGES, then verdict: MERGE\n", "MERGE"],
  ["prose after a verdict is no verdict (merge order)", "Verdict: DO NOT MERGE\n\nWhy the verdict:\n\nMerge order: first #608\n", "DO NOT MERGE"],
  ["a table header Verdict above a row is no verdict", "Verdict: DO NOT MERGE\n\n| Row | Verdict\n|---|---|\nmerge-guard | ok\n", "DO NOT MERGE"],
  ["a verdict heading above a line that starts with MERGE", "Verdict: DO NOT MERGE\n\n## Why the verdict\n\nMERGE would hide row 3\n", "DO NOT MERGE"],
  ["a lower-case merge is no verdict", "Verdict: DO NOT MERGE\nthe verdict: merge it later\n", "DO NOT MERGE"],
  ["no verdict line", "a report\n", null],
];
for (const [name, report, verdict] of verdictCases) {
  test(`approve verdict: ${name}`, () => assert.equal(verdictOf(report), verdict));
}

const ok = { sha, commit: sha, reportPath: "/p/crew/reports/609-check.md", report: "Verdict: **MERGE**\n", message: "#609 a slice\n" };
// [name, facts that differ from an approvable commit, refusal pattern or null]
const refusalCases = [
  ["ready", {}, null],
  ["no commit", { commit: null }, new RegExp(`${sha} is no commit: fetch it`)],
  ["no check report (#610)", { report: null }, /no check report at \/p\/crew\/reports\/609-check\.md: the checker writes it/],
  ["an empty check report (#610)", { report: "" }, /the check report \/p\/crew\/reports\/609-check\.md is empty/],
  ["a check report of white space (#610)", { report: " \n\t\n" }, /is empty/],
  ["a report that says MERGE AFTER CHANGES", { report: "Verdict: MERGE AFTER CHANGES\n" }, /the last verdict of the check report \/p\/crew\/reports\/609-check\.md is MERGE AFTER CHANGES: approve needs MERGE/],
  ["a report that says DO NOT MERGE", { report: "Verdict: DO NOT MERGE\n" }, /is DO NOT MERGE: approve needs MERGE/],
  ["a report with no verdict line", { report: "notes\n" }, /is missing: approve needs MERGE/],
  ["no land message", { message: null }, /no land message/],
  ["an empty land message", { message: "\n" }, /no land message/],
];
for (const [name, facts, refused] of refusalCases) {
  test(`approve: ${name}`, () => {
    const why = refusal({ ...ok, ...facts });
    if (refused) assert.match(why, refused);
    else assert.equal(why, null);
  });
}

const facts = { tree: "f".repeat(40), commit: sha, branch: "wip/609", approver: "planner", report: "/p/crew/reports/609-check.md", message: "a".repeat(64) };
// [field, value in the record]
const fieldCases = Object.entries(facts);
for (const [field, value] of fieldCases) {
  test(`approve record field: ${field}`, () => assert.equal(approvalOf(facts)[field], value));
}
test("approve record: no other field", () => assert.deepEqual(Object.keys(approvalOf(facts)).sort(), Object.keys(facts).sort()));
