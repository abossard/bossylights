// Tests of the plan folders (harness/plan.mjs) on a folder: no git, no harness run. Only headItem reads a commit.

import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { convert, finish, headItem, index, items, move, problem, split } from "./plan.mjs";

const PLAN = `# Plan

Text of the plan.

## 1. Harness

- [x] TOOL A harness tool.

## 3. Operator workflows

Each workflow has an end-to-end test.

- [x] FIRST First workflow. (Q1)
- [ ] CUE Record a cue. (Q2, M3)
  - [x] CUE-REC Record it.
  - [ ] CUE-PLAY Play it.
Text below a slice.
- [ ] FADE Fade a cue.

## 5. Handover log

### 2026-12-10, old

- Old entry.

### 2026-12-11, new

- Next: CUE-PLAY.
`;

/** A folder with the plan as folders. `change` changes it before the test. */
function folder(change = () => {}) {
  const root = mkdtempSync(join(tmpdir(), "plan-"));
  for (const [path, text] of convert(PLAN)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  change(root);
  return root;
}
const file = (root, path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
const states = (root) => Object.fromEntries(items(root).map((it) => [it.id, it.state]));

test("convert: each item gets a folder with its place, its section, its parent and its text", () => {
  const root = folder();
  assert.deepEqual(items(root).map(({ id, done, text, section, parent, dir }) => ({ id, done, text, section, parent, dir })), [
    { id: "TOOL", done: true, text: "A harness tool.", section: "Harness", parent: null, dir: "plan/done/01-0010-TOOL" },
    { id: "FIRST", done: true, text: "First workflow. (Q1)", section: "Operator workflows", parent: null, dir: "plan/done/03-0010-FIRST" },
    { id: "CUE", done: false, text: "Record a cue. (Q2, M3)", section: "Operator workflows", parent: null, dir: "plan/open/03-0020-CUE" },
    { id: "CUE-REC", done: true, text: "Record it.", section: "Operator workflows", parent: "CUE", dir: "plan/done/03-0020.01-CUE-REC" },
    { id: "CUE-PLAY", done: false, text: "Play it.", section: "Operator workflows", parent: "CUE", dir: "plan/open/03-0020.02-CUE-PLAY" },
    { id: "FADE", done: false, text: "Fade a cue.", section: "Operator workflows", parent: null, dir: "plan/open/03-0030-FADE" },
  ]);
  assert.equal(readFileSync(join(root, "plan/sections/03.md"), "utf8"), "## 3. Operator workflows\n\nEach workflow has an end-to-end test.\n\nText below a slice.\n", "a line that is not an item is text of its section");
  assert.equal(readFileSync(join(root, "plan/handover/002.md"), "utf8"), "### 2026-12-11, new\n\n- Next: CUE-PLAY.\n");
  assert.throws(() => convert("## 3. W\n\n- [ ] A One.\n- [ ] A Two.\n"), /Two items with one name: A/);
});

test("items: a task.md of more lines is one text", () => {
  const root = folder((r) => file(r, "plan/open/03-0030-FADE/task.md", "Fade a cue.\nAfter CUE. (re-implementation)\n"));
  assert.equal(items(root).find((it) => it.id === "FADE").text, "Fade a cue. After CUE. (re-implementation)");
});

const moves = [
  { name: "an item goes to the folder of its step", id: "FADE", to: "_process/scout", want: { FADE: "_process/scout" } },
  { name: "a move to the state that the item has does nothing", id: "FADE", to: "open", want: { FADE: "open" } },
  { name: "a folder with only .DS_Store in the way does not stop the move", id: "FADE", to: "done", change: (r) => file(r, "plan/done/03-0030-FADE/.DS_Store", "x"), want: { FADE: "done" } },
  { name: "an item with no folder is an error", id: "GONE", to: "done", error: /GONE: no folder/ },
  { name: "an item with 2 folders is an error", id: "FADE", to: "done", change: (r) => file(r, "plan/done/03-0030-FADE/task.md", "Fade a cue.\n"), error: /FADE: more than one folder/ },
];
for (const c of moves) {
  test(`move: ${c.name}`, () => {
    const root = folder(c.change);
    if (c.error) return assert.throws(() => move(root, c.id, c.to), c.error);
    move(root, c.id, c.to);
    for (const [id, state] of Object.entries(c.want)) assert.equal(states(root)[id], state);
  });
}

test("finish: the last slice takes its parent to done; a slice that is not the last does not", () => {
  const root = folder((r) => split(r, "CUE", [{ name: "CUE-STOP", text: "Stop it." }]));
  finish(root, "CUE-PLAY");
  assert.equal(states(root).CUE, "open");
  finish(root, "CUE-STOP");
  assert.deepEqual([states(root).CUE, states(root)["CUE-STOP"]], ["done", "done"]);
});

test("split: the slices come after the slices that are there, with the references of the parent", () => {
  const root = folder();
  split(root, "FADE", [{ name: "FADE-IN", text: "Fade in. (X9)" }, { name: "FADE-OUT", text: "Fade out." }]);
  assert.deepEqual(items(root).filter((it) => it.parent === "FADE").map((it) => it.dir), ["plan/open/03-0030.01-FADE-IN", "plan/open/03-0030.02-FADE-OUT"]);
  split(root, "CUE", [{ name: "CUE-STOP", text: "Stop it." }]);
  assert.equal(readFileSync(join(root, "plan/open/03-0020.03-CUE-STOP/task.md"), "utf8"), "Stop it. (Q2, M3)\n");
});

const problems = [
  { name: "a plan that keeps the rules", want: null },
  { name: "the item of the step that runs is in _process/", change: (r) => move(r, "FADE", "_process/write-code"), active: "FADE", want: null },
  { name: "an item in _process/ that is not the item of the step", change: (r) => move(r, "FADE", "_process/write-code"), want: /only the item of the step that runs is in plan\/_process\/\. These items are there too: FADE\./ },
  { name: "an item in the archive is no item of the plan", change: (r) => file(r, "plan/archive/done/03-0030-FADE/task.md", "x\n"), want: null },
  { name: "a folder that is not a state", change: (r) => file(r, "plan/blocked/03-0030-FADE/task.md", "x\n"), want: /not a state or an item: plan\/blocked/ },
  { name: "a folder in a state that is not an item", change: (r) => file(r, "plan/open/notes/a.md", "x\n"), want: /not a state or an item: plan\/open\/notes/ },
  { name: "an empty folder is no problem: git keeps no empty folder", change: (r) => mkdirSync(join(r, "plan/open/03-0040-EMPTY")), want: null },
  { name: "an item with 2 folders", change: (r) => file(r, "plan/done/03-0030-FADE/task.md", "x\n"), want: /These items have more than one: FADE\./ },
  { name: "an open parent with each slice done", change: (r) => move(r, "CUE-PLAY", "done"), want: /each slice of these items is done, but the item is not in plan\/done\/: CUE\./ },
];
for (const c of problems) {
  test(`problem: ${c.name}`, () => {
    const root = folder(c.change);
    const got = problem(root, c.active ?? null);
    if (c.want === null) assert.equal(got, null); else assert.match(got, c.want);
  });
}

test("index: the open items with their folder and the done items, from the folders only", () => {
  const root = folder((r) => move(r, "FADE", "_process/review"));
  const text = index(root);
  assert.match(text, /^## Operator workflows\n\n- CUE: Record a cue\. \(`03-0020-CUE`\)\n {2}- CUE-PLAY: Play it\. \(`03-0020\.02-CUE-PLAY`\)\n- FADE: Fade a cue\. \(`03-0030-FADE`\)\n\nDone: FIRST, CUE-REC\.$/m);
  assert.equal(existsSync(join(root, "PLAN.md")), false, "the index is no file");
});

test("headItem: the item as the commit HEAD has it, not as the folder on disk has it", () => {
  const root = folder();
  execSync("git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m plan", { cwd: root });
  renameSync(join(root, "plan/open/03-0030-FADE"), join(root, "plan/open/03-0020.03-FADE"));
  assert.deepEqual(headItem(root, "FADE"), { id: "FADE", parent: null, text: "Fade a cue." });
  assert.deepEqual(headItem(root, "CUE-PLAY"), { id: "CUE-PLAY", parent: "CUE", text: "Play it." });
  assert.equal(headItem(root, "GONE"), null);
});
