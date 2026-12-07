import assert from "node:assert/strict";
import { test } from "node:test";
import { landingOf, parseArgs, prMessage, prSteps, worktreeOf } from "./land.mjs";
import { reachOf } from "./verify.mjs";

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
const ok = {
  branch: "wip/x", remoteTip: "c".repeat(40), localTip: "c".repeat(40), here: "/p/main", worktree: "/p/wip-x",
  dirty: false, conflict: false, empty: false,
};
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
    const { why } = landingOf({ ...ok, ...same, ...facts });
    if (refused) assert.match(why, refused);
    else assert.equal(why, null);
  });
}

// The workspace as `cargo metadata` gives it (#616), the shape of verify.test.mjs, smaller.
const crates = [
  { name: "engine-core", dir: "crates/engine-core", deps: [], reads: [] },
  { name: "outputs", dir: "crates/outputs", deps: ["engine-core"], reads: [] },
  { name: "engine", dir: "crates/engine", deps: ["engine-core", "outputs"], reads: [] },
  { name: "wire", dir: "crates/wire", deps: ["engine-core"], reads: ["ui/src/engine-api.ts"] },
  { name: "engine-server", dir: "crates/engine-server", deps: ["engine", "wire"], reads: [] },
  { name: "shell", dir: "shell", deps: ["wire"], reads: [] },
  { name: "audio-in", dir: "crates/audio-in", deps: [], reads: [] },
  { name: "looks", dir: "crates/looks", deps: [], reads: [] },
];
const squash = "5".repeat(40);
const tipTree = "7".repeat(40);
const tipRecordOf = (files) => ({ tree: tipTree, commit: "c".repeat(40), suites: ["test:checks"], left: [], reach: reachOf(files, crates), crates });
const moved = { branch: "wip/x", tree: squash, tipTree, record: null, tipRecord: tipRecordOf(["crates/audio-in/src/lib.rs"]), mainFiles: ["docs/a.md"] };
const again = /merge origin\/main into it, push, verify again/;
// [row of plans/616.md, name, facts that differ from a branch whose tip verified audio-in while main changed a doc,
//  the covered tree: "squash", "tip", or a refusal pattern]
const coveredCases = [
  ["T1", "a record of the squash tree", { record: { tree: squash, suites: ["test:checks"] } }, "squash"],
  ["T2", "the same tree, no record", { tree: tipTree }, /no passed/],
  ["T3", "main changed a doc: the tip record is trusted", {}, "tip"],
  ["T4", "main changed the crate the branch verified", { mainFiles: ["crates/audio-in/src/other.rs"] }, /both reach audio-in/],
  ["T4", "main changed a crate under the one the branch verified", { tipRecord: tipRecordOf(["crates/engine/src/a.rs"]), mainFiles: ["crates/outputs/src/a.rs"] }, /both reach engine/],
  ["T5", "both changed the UI", { tipRecord: tipRecordOf(["ui/src/a.ts"]), mainFiles: ["e2e/b.spec.ts"] }, /the UI or the engine that test:e2e runs/],
  ["T6", "main changed a script", { mainFiles: ["scripts/verify.mjs"] }, /main changed scripts\/verify\.mjs, which reaches everything/],
  ["T6", "main changed Cargo.lock", { mainFiles: ["Cargo.lock"] }, /reaches everything/],
  ["T6", "main added a crate the tip does not know", { mainFiles: ["crates/new/src/lib.rs"] }, /crates\/new\/src\/lib\.rs, which reaches everything/],
  ["T7", "main changed another crate", { mainFiles: ["crates/looks/src/a.rs"] }, "tip"],
  ["T7a", "the tip reached nothing (a plan), main changed a crate", { tipRecord: tipRecordOf(["plans/616.md"]), mainFiles: ["crates/engine/src/a.rs"] }, "tip"],
  ["T7b", "the tip reached everything (a script), main changed one crate", { tipRecord: tipRecordOf(["scripts/land.mjs"]), mainFiles: ["crates/looks/src/a.rs"] }, /the verify reached everything/],
  ["T7b", "the tip reached everything (a script), main changed a doc", { tipRecord: tipRecordOf(["scripts/land.mjs"]) }, "tip"],
  ["T7c", "the tip changed an e2e test, main changed the engine that e2e runs", { tipRecord: tipRecordOf(["e2e/a.spec.ts"]), mainFiles: ["crates/outputs/src/a.rs"] }, /the engine that test:e2e runs/],
  ["T7c", "the tip changed an e2e test, main changed a crate e2e does not run", { tipRecord: tipRecordOf(["e2e/a.spec.ts"]), mainFiles: ["crates/audio-in/src/a.rs"] }, "tip"],
  ["T7g", "the tip changed a crate e2e does not run, main changed the UI", { mainFiles: ["ui/src/a.ts"] }, "tip"],
  ["T7d", "the tip changed the engine, main changed the UI", { tipRecord: tipRecordOf(["crates/outputs/src/a.rs"]), mainFiles: ["ui/src/a.ts"] }, /the engine that test:e2e runs/],
  ["T7e", "main moved a file of the verified crate to docs/ (both paths)", { mainFiles: ["crates/audio-in/tests/a.json", "docs/archive/a.json"] }, /both reach audio-in/],
  ["T7f", "a tip record of another tree under the tip's name", { tipRecord: { ...tipRecordOf(["crates/audio-in/src/lib.rs"]), tree: "8".repeat(40) } }, again],
  ["T7f", "a tip record with no suite", { tipRecord: { ...tipRecordOf(["crates/audio-in/src/lib.rs"]), suites: [] } }, again],
  ["T8", "a tip record from before #616 (no reach)", { tipRecord: { tree: tipTree, suites: ["test:checks"] } }, again],
  ["T9", "no tip record", { tipRecord: null }, again],
];
for (const [row, name, facts, covered] of coveredCases) {
  test(`land covered ${row}: ${name}`, () => {
    const made = landingOf({ ...ok, ...moved, ...facts });
    if (covered instanceof RegExp) {
      assert.match(made.why, covered);
      assert.equal(made.tree, null);
    } else {
      assert.deepEqual(made, { tree: covered === "squash" ? squash : tipTree, trusted: covered === "tip", why: null });
    }
  });
}

test("land: T10 conflict refuses even with a record that another clean merge could trust", () => {
  assert.deepEqual(landingOf({ ...ok, ...moved, conflict: true }), {
    tree: null, trusted: false, why: "wip/x does not merge cleanly onto origin/main: rebase it",
  });
});

// [name, facts that differ from a branch ready to merge, refusal pattern or null]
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
];
for (const [name, facts, refused] of branchCases) {
  test(`land: ${name}`, () => {
    const { why } = landingOf({ ...ok, ...same, ...facts });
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
