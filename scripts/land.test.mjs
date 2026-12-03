import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalRefusal, parseArgs, prMessage, prSteps, recordRefusal, refusal, worktreeOf } from "./land.mjs";

// [argv, parsed or null]
const argCases = [
  [["wip/ci-one-command", "msg.txt"], { branch: "wip/ci-one-command", messageFile: "msg.txt" }],
  [["wip/250-big-cut", "/tmp/m"], { branch: "wip/250-big-cut", messageFile: "/tmp/m" }],
  [["wip/x", "msg.txt", "--last"], null],
  [["wip/x", "--last"], null],
  [["wip/x", "msg.txt", "--keep"], null],
  [["main", "msg.txt"], null],
  [["feature/x", "msg.txt"], null],
  [["wip/", "msg.txt"], null],
  [["wip/a b", "msg.txt"], null],
  [["wip/x"], null],
  [["wip/x", "-m"], null],
  [["wip/x", "msg.txt", "extra"], null],
];
for (const [argv, parsed] of argCases) {
  test(`land args ${JSON.stringify(argv)}`, () => {
    if (parsed) assert.deepEqual(parseArgs(argv), parsed);
    else assert.throws(() => parseArgs(argv), /usage/);
  });
}

const porcelain = [
  "worktree /p/bossylights\nHEAD 1111\nbranch refs/heads/main",
  "worktree /p/wip-ci-one-command\nHEAD 2222\nbranch refs/heads/wip/ci-one-command",
  "worktree /tmp/copy\nHEAD 3333\ndetached",
].join("\n\n");
// [branch, its worktree or null]
const worktreeCases = [
  ["wip/ci-one-command", "/p/wip-ci-one-command"],
  ["wip/ci-one", null],
  ["wip/theory-channels", null],
];
for (const [branch, folder] of worktreeCases) {
  test(`worktree of ${branch}`, () => assert.equal(worktreeOf(porcelain, branch), folder));
}

const tree = "f".repeat(40);
const passed = { tree, commit: "c".repeat(40), suites: ["test:checks"] };
const same = { branch: "wip/x", tree, tipTree: tree, record: passed };
// [name, record facts that differ from a verified branch on the newest main, refusal pattern or null]
const recordCases = [
  ["same tree, its record: no check again", {}, null],
  ["same tree, no record", { record: null }, /no passed "npm run verify -- <commit>" for the tree of wip\/x/],
  ["another tree: main moved since the branch left it", { tree: "9".repeat(40), record: null }, /merge origin\/main into it, push, verify again/],
  ["another tree with the record of the branch alone", { tree: "9".repeat(40) }, /merge origin\/main into it, push, verify again/],
  ["a record of another tree under this tree's name", { record: { ...passed, tree: "8".repeat(40) } }, /no passed/],
  ["a record with no suite (by hand)", { record: { ...passed, suites: [] } }, /no passed/],
];
for (const [name, facts, refused] of recordCases) {
  test(`land record: ${name}`, () => {
    const why = recordRefusal({ ...same, ...facts });
    if (refused) assert.match(why, refused);
    else assert.equal(why, null);
  });
}

const hash = "a".repeat(64);
const approval = { tree, commit: "c".repeat(40), branch: "wip/x", approver: "planner", report: "/p/crew/reports/x-check.md", message: hash };
const approved = { branch: "wip/x", tree, approval, report: "Verdict: MERGE\n", message: hash };
// [name, approval facts that differ from an approved branch (#609, #610), refusal pattern or null]
const approvalCases = [
  ["approved: its tree, its branch, its report, its message", {}, null],
  ["no approval of the tree", { approval: null }, /no approval for the tree of wip\/x: .*npm run approve/],
  ["an approval of another tree under this tree's name", { approval: { ...approval, tree: "8".repeat(40) } }, /the approval names another tree than wip\/x/],
  ["an approval of another branch", { approval: { ...approval, branch: "wip/y" } }, /the approval is for wip\/y, not wip\/x/],
  ["the report of the approval is gone", { report: null }, /check report .*x-check\.md.* missing or empty/],
  ["the report of the approval is empty", { report: " \n" }, /check report .*x-check\.md.* missing or empty/],
  ["a later round of the report says MERGE AFTER CHANGES", { report: "Verdict: MERGE\n\nRound 2 verdict: MERGE AFTER CHANGES\n" }, /its last verdict is not MERGE/],
  ["a later round of the report says DO NOT MERGE", { report: "Verdict: MERGE\n\nRound 2 verdict: DO NOT MERGE\n" }, /check report .*x-check\.md.*its last verdict is not MERGE/],
  ["the land message differs from the approved one", { message: "b".repeat(64) }, /the land message differs from the approved one/],
];
for (const [name, facts, refused] of approvalCases) {
  test(`land approval: ${name}`, () => {
    const why = approvalRefusal({ ...approved, ...facts });
    if (refused) assert.match(why, refused);
    else assert.equal(why, null);
  });
}

const tip = "c".repeat(40);
const ready = {
  branch: "wip/x", remoteTip: tip, localTip: tip, empty: false, here: "/p/bossylights",
  worktree: "/p/wip-x", dirty: false, conflict: false, ...same, ...approved,
};
// [name, facts that differ from a branch ready to land, refusal pattern or null]
const branchCases = [
  ["ready", {}, null],
  ["ready, no local branch or worktree", { localTip: null, worktree: null }, null],
  ["not pushed", { remoteTip: null }, /origin has no wip\/x/],
  ["local commits not pushed", { localTip: "d".repeat(40) }, /differs from origin/],
  ["nothing to land: the merge leaves main's tree as it is (landed already, or no change)", { empty: true }, /changes nothing on origin\/main/],
  ["worktree folder named otherwise", { worktree: "/p/ci" }, /wip-x/],
  ["worktree folder keeps the slash's place", { worktree: "/p/wip/x" }, /wip-x/],
  ["run from its own worktree", { here: "/p/wip-x" }, /another checkout/],
  ["uncommitted changes", { dirty: true }, /uncommitted/],
  ["conflict with main", { conflict: true }, /rebase/],
  ["not verified", { record: null }, /no passed/],
  ["not verified, not approved: verify first", { record: null, approval: null }, /no passed/],
  ["verified, not approved", { approval: null }, /no approval/],
];
for (const [name, facts, refused] of branchCases) {
  test(`land: ${name}`, () => {
    const why = refusal({ ...ready, ...facts });
    if (refused) assert.match(why, refused);
    else assert.equal(why, null);
  });
}

// [name, landing message, title, body]
const messageCases = [
  ["one line", "#383: land opens a pull request\n", "#383: land opens a pull request", ""],
  ["title and body", "#9: a fix (closes #9)\n\nWhy it was wrong.\nWhat changed.\n", "#9: a fix (closes #9)", "Why it was wrong.\nWhat changed."],
  ["blank lines around", "\n\n#9: a fix\n\n", "#9: a fix", ""],
];
for (const [name, message, title, body] of messageCases) {
  test(`land message: ${name}`, () => assert.deepEqual(prMessage(message), { title, body }));
}

// [name, open pull request or null, gh calls]
const prCases = [
  ["no pull request yet: create it, then auto-merge the branch", null, [
    ["pr", "create", "--base", "main", "--head", "wip/x", "--title", "t", "--body", "b"],
    ["pr", "merge", "wip/x", "--auto", "--squash", "--subject", "t", "--body", "b"],
  ]],
  ["an open pull request: retitle it, then auto-merge it", 12, [
    ["pr", "edit", "12", "--title", "t", "--body", "b"],
    ["pr", "merge", "12", "--auto", "--squash", "--subject", "t", "--body", "b"],
  ]],
];
for (const [name, pr, steps] of prCases) {
  test(`land pull request: ${name}`, () => assert.deepEqual(prSteps({ branch: "wip/x", pr, title: "t", body: "b" }), steps));
}
