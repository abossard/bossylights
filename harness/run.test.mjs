// Tests of the agent harness at its command line. A stub takes the place of the agents.
// Each case builds a small repository with a plan, runs the harness, and reads the plan and the git history.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { refuse } from "./hook.mjs";
import { nextItem, parsePlan } from "./run.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// The stub agent: it does the next step of its role from the scenario file, then prints the answer.
const STUB = `
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const role = process.env.HARNESS_ROLE, id = process.env.HARNESS_ITEM, root = process.env.HARNESS_ROOT, dir = process.env.STUB_DIR;
const steps = JSON.parse(readFileSync(join(dir, "scenario.json"), "utf8"))[role] ?? [{}];
const counter = join(dir, "count-" + role);
const n = existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0;
writeFileSync(counter, String(n + 1));
writeFileSync(join(dir, "args-" + role + "-" + (n + 1) + ".json"), JSON.stringify(process.argv.slice(2)));
const step = steps[Math.min(n, steps.length - 1)];
const fill = (text) => text.replaceAll("{ID}", id);
for (const [path, content] of Object.entries(step.files ?? {})) {
  const target = join(root, fill(path));
  if (content === null) { rmSync(target, { force: true }); continue; }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, fill(content));
}
if (step.tick) writeFileSync(join(root, "PLAN.md"), readFileSync(join(root, "PLAN.md"), "utf8").replace("- [ ] " + step.tick, "- [x] " + step.tick));
console.log(JSON.stringify({ session_id: "stub", total_cost_usd: 0.01, structured_output: step.answer ?? { status: "done" } }));
`;

// The gate and the item test of the small repository: each test file names a file that must exist.
const CHECK = `
import { existsSync, readdirSync, readFileSync } from "node:fs";
const dir = "e2e/workflows";
const files = process.argv.length > 2 ? process.argv.slice(2) : existsSync(dir) ? readdirSync(dir).map((f) => dir + "/" + f) : [];
for (const f of files) { const need = readFileSync(f, "utf8").trim(); if (!existsSync(need)) { console.log("ERROR: " + f + " needs " + need); process.exit(1); } }
`;

const sh = (command, cwd, env = {}) => spawnSync(command, { cwd, shell: true, encoding: "utf8", env: { ...process.env, ...env } });

function makeRepo(items, scenario) {
  const base = mkdtempSync(join(tmpdir(), "harness-"));
  const root = join(base, "repo"), stub = join(base, "stub");
  mkdirSync(join(root, "harness"), { recursive: true });
  mkdirSync(stub);
  for (const part of ["run.mjs", "hook.mjs", "prompts", "schemas"]) cpSync(join(HERE, part), join(root, "harness", part), { recursive: true });
  const config = { ...JSON.parse(readFileSync(join(HERE, "config.json"), "utf8")), first: [], sequence: ["W", "H", "N"], before: {}, gate: ["node check.mjs"], itemTest: "node check.mjs {files}" };
  writeFileSync(join(root, "harness/config.json"), JSON.stringify(config));
  writeFileSync(join(root, "check.mjs"), CHECK);
  writeFileSync(join(root, ".gitignore"), "/harness/out\n");
  writeFileSync(join(root, "PLAN.md"), `# Plan\n\n${items.map((it) => `- [ ] ${it}`).join("\n")}\n\n## 5. Handover log\n\n## 6. Removed code\n`);
  writeFileSync(join(stub, "agent.mjs"), STUB);
  writeFileSync(join(stub, "scenario.json"), JSON.stringify(scenario));
  sh(`git init -q --bare "${join(base, "origin.git")}"`, base);
  sh(`git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m start && git remote add origin "${join(base, "origin.git")}" && git push -q origin main`, root);
  const env = { HARNESS_AGENT: `node ${join(stub, "agent.mjs")}`, STUB_DIR: stub, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  return {
    root,
    run: (args = "") => sh(`node harness/run.mjs ${args}`, root, env),
    step: (command) => JSON.parse(sh(`node harness/run.mjs ${command}`, root, env).stdout),
    file: (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); },
    plan: () => Object.fromEntries(parsePlan(readFileSync(join(root, "PLAN.md"), "utf8")).map((it) => [it.id, it.done])),
    model: (role, n) => { const args = JSON.parse(readFileSync(join(stub, `args-${role}-${n}.json`), "utf8")); return `${args[args.indexOf("--model") + 1]} ${args[args.indexOf("--effort") + 1]}`; },
    calls: (role) => (existsSync(join(stub, `count-${role}`)) ? Number(readFileSync(join(stub, `count-${role}`), "utf8")) : 0),
    git: (args) => sh(`git ${args}`, root, env).stdout.trim(),
  };
}

const testStep = { files: { "e2e/workflows/{ID}-a.spec.ts": "impl-{ID}" } };
const buildStep = { files: { "impl-{ID}": "x" } };
const pass = { answer: { verdict: "pass", findings: [] } };
const fail = { answer: { verdict: "fail", findings: [{ severity: "blocker", file: "impl", text: "The value is fixed." }] } };
const one = { answer: { slices: [{ text: "one" }] } };

const cases = [
  {
    name: "a workflow goes from a failing test to a commit that is pushed",
    items: ["W1 First workflow. (Q1)", "N1 The night."],
    scenario: { plan: [one], test: [testStep], build: [buildStep], review: [pass] },
    check: (r, out) => {
      assert.deepEqual(r.plan(), { W1: true, N1: false });
      assert.match(r.git("log --format=%s -3"), /^Add the handover entry of the harness run\nW1: First workflow/);
      assert.equal(r.git("status --porcelain"), "");
      assert.equal(r.git("rev-parse HEAD"), r.git("rev-parse origin/main"));
      assert.equal(out.status, 0);
    },
  },
  {
    name: "a test that passes before the build goes back to the test agent",
    items: ["W1 First workflow."],
    scenario: { plan: [one], test: [{ files: { "e2e/workflows/{ID}-a.spec.ts": "PLAN.md" } }, testStep], build: [buildStep], review: [pass] },
    check: (r) => { assert.equal(r.calls("test"), 2); assert.equal(r.plan().W1, true); },
  },
  {
    name: "a build agent that changes the test does not pass the gate",
    items: ["W1 First workflow."],
    scenario: { plan: [one], test: [testStep], build: [{ files: { "e2e/workflows/{ID}-a.spec.ts": "PLAN.md" } }, { files: { "e2e/workflows/{ID}-a.spec.ts": "impl-{ID}", "impl-{ID}": "x" } }], review: [pass] },
    check: (r) => { assert.equal(r.calls("build"), 2); assert.equal(r.calls("review"), 1); assert.equal(r.plan().W1, true); },
  },
  {
    name: "an item that does not pass the gate in three tries is blocked and put away",
    items: ["W1 First workflow.", "W2 Second workflow."],
    scenario: { plan: [one], test: [testStep], build: [{}], review: [pass] },
    check: (r, out) => {
      assert.deepEqual(r.plan(), { W1: false, W2: false });
      assert.equal(r.calls("build"), 3);
      assert.equal(r.calls("review"), 0);
      assert.ok(existsSync(join(r.root, "harness/out/W1/BLOCKED.md")));
      assert.match(r.git("stash list"), /harness: W1 blocked/);
      assert.match(readFileSync(join(r.root, "PLAN.md"), "utf8"), /W1 is blocked/);
      assert.equal(out.status, 1);
    },
  },
  {
    name: "a blocker of the review goes back to the build agent",
    items: ["W1 First workflow."],
    scenario: { plan: [one], test: [testStep], build: [buildStep], review: [fail, pass] },
    check: (r) => { assert.equal(r.calls("build"), 2); assert.equal(r.plan().W1, true); assert.match(r.git("log --format=%b -2"), /Tries: 2/); },
  },
  {
    name: "an agent cannot set a checkbox",
    items: ["W1 First workflow.", "W2 Second workflow."],
    scenario: { plan: [one], test: [testStep], build: [{ ...buildStep, tick: "W2" }], review: [pass] },
    args: "--once",
    check: (r) => assert.deepEqual(r.plan(), { W1: true, W2: false }),
  },
  {
    name: "a large item becomes slices, and the parent is done with its last slice",
    items: ["W1 Large workflow. (Q1, M2)"],
    scenario: { plan: [{ answer: { slices: [{ text: "Thin slice." }, { text: "Second slice." }] } }], test: [testStep], build: [buildStep], review: [pass] },
    check: (r) => {
      assert.deepEqual(r.plan(), { W1: true, W1a: true, W1b: true });
      assert.match(readFileSync(join(r.root, "PLAN.md"), "utf8"), / {2}- \[x\] W1a Thin slice\. \(Q1, M2\)/);
      assert.equal(r.calls("plan"), 1);
    },
  },
  {
    name: "an item that is not a workflow needs no test",
    items: ["H1 A harness tool."],
    scenario: { build: [{ files: { tool: "x" } }], review: [pass] },
    check: (r) => { assert.equal(r.calls("test"), 0); assert.equal(r.plan().H1, true); },
  },
  {
    name: "the size of an item selects the model, and a second try gets the next size",
    items: ["W1 First workflow."],
    scenario: { plan: [{ answer: { slices: [{ text: "one", size: "small" }] } }], test: [testStep], build: [{}, buildStep], review: [pass] },
    check: (r) => {
      assert.equal(r.model("plan", 1), "opus medium");
      assert.equal(r.model("test", 1), "sonnet medium");
      assert.equal(r.model("build", 1), "sonnet medium");
      assert.equal(r.model("build", 2), "opus high");
      assert.equal(r.model("review", 1), "opus high");
      assert.equal(r.plan().W1, true);
    },
  },
  {
    name: "an agent that needs the owner stops the item",
    items: ["W1 First workflow."],
    scenario: { plan: [one], test: [{ answer: { status: "needs_owner", question: "Which colour?" } }] },
    check: (r) => { assert.equal(r.plan().W1, false); assert.match(readFileSync(join(r.root, "harness/out/W1/BLOCKED.md"), "utf8"), /Which colour\?/); },
  },
];

for (const c of cases) {
  test(c.name, () => {
    const r = makeRepo(c.items, c.scenario);
    const out = r.run(c.args);
    c.check(r, out);
  });
}

// The step commands: a session gets each step with `next` and reports with `done`. The test does the work of the sessions.
const steps = [
  {
    name: "the steps of a workflow go from plan to test, build and review",
    work: [
      { want: { phase: "plan", worker: "Check", model: "opus", fresh: true }, answer: { slices: [{ text: "one", size: "hard" }] } },
      { want: { phase: "test", worker: "Test", model: "opus", effort: "xhigh", attempt: 1 }, files: { "e2e/workflows/W1-a.spec.ts": "impl-W1" }, answer: { status: "done" } },
      { want: { phase: "build", worker: "Build", fresh: true }, files: { "impl-W1": "x" }, answer: { status: "done", notes: "The cue model is in one file." } },
      { want: { phase: "review", worker: "Check", fresh: true }, answer: { verdict: "pass", findings: [] } },
      { want: { result: "done", id: "W1" } },
    ],
    check: (r) => { assert.equal(r.plan().W1, true); assert.equal(r.git("rev-parse HEAD"), r.git("rev-parse origin/main")); assert.match(r.git("log --format=%b -1"), /The cue model is in one file\./); },
  },
  {
    name: "a build that fails the gate gets the same step again, with the reason and a warm session",
    work: [
      { want: { phase: "plan" }, answer: { slices: [{ text: "one", size: "normal" }] } },
      { want: { phase: "test" }, files: { "e2e/workflows/W1-a.spec.ts": "impl-W1" } },
      { want: { phase: "build", attempt: 1, fresh: true } },
      { want: { phase: "build", attempt: 2, fresh: false, effort: "xhigh" }, files: { "impl-W1": "x" } },
      { want: { phase: "review" }, answer: { verdict: "fail", findings: [{ severity: "blocker", text: "Fixed value." }] } },
      { want: { phase: "build", attempt: 3, fresh: false } },
      { want: { phase: "review" }, answer: { verdict: "pass", findings: [] } },
      { want: { result: "done" } },
    ],
    check: (r) => { assert.equal(r.plan().W1, true); assert.match(readFileSync(join(r.root, "harness/out/W1/build-prompt.md"), "utf8"), /Fixed value\./); },
  },
];
for (const c of steps) {
  test(`steps: ${c.name}`, () => {
    const r = makeRepo(["W1 First workflow."], {});
    let got = r.step("next");
    assert.deepEqual(r.step("next"), got, "next gives the same step again");
    for (const w of c.work) {
      for (const [key, value] of Object.entries(w.want)) assert.equal(got[key], value, `${key} of ${JSON.stringify(got)}`);
      if (got.result) break;
      assert.ok(existsSync(join(r.root, got.prompt)));
      for (const [path, text] of Object.entries(w.files ?? {})) r.file(path, text);
      if (w.answer) r.file(got.answer, JSON.stringify(w.answer));
      got = r.step("done");
    }
    c.check(r);
  });
}

test("steps: retest gives a blocked item back with its work, and the test agent changes a locked test", () => {
  const r = makeRepo(["W1 First workflow.", "H2 A test fixture."], { plan: [one], test: [testStep], build: [buildStep, { files: { fixture: "x" }, answer: { status: "needs_owner", question: "Can W1 use the fixture?" } }], review: [pass] });
  assert.equal(r.run().status, 1);
  let got = r.step("retest H2");
  assert.equal(got.phase, "retest");
  assert.equal(got.worker, "Test");
  assert.ok(existsSync(join(r.root, "fixture")), "the blocked work is back");
  r.file("e2e/workflows/W1-a.spec.ts", "fixture");
  r.file(got.answer, JSON.stringify({ status: "done" }));
  got = r.step("done");
  assert.equal(got.phase, "build");
  r.file(got.answer, JSON.stringify({ status: "done" }));
  got = r.step("done");
  r.file(got.answer, JSON.stringify({ verdict: "pass", findings: [] }));
  assert.deepEqual(r.step("done"), { result: "done", id: "H2", commit: r.git("rev-parse --short HEAD") });
  assert.equal(r.plan().H2, true);
  assert.doesNotMatch(r.git("stash list"), /H2/);
});

test("steps: the harness waits for the items of a different session", () => {
  const r = makeRepo(["C11 A cut.", "H1 A harness tool."], {});
  const path = join(r.root, "harness/config.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), external: ["C11"], sequence: ["C", "H"] }));
  r.git("commit -q -am config");
  assert.match(r.step("next").wait, /^C11/);
  r.file("PLAN.md", readFileSync(join(r.root, "PLAN.md"), "utf8").replace("- [ ] C11", "- [x] C11"));
  r.git("commit -q -am cut");
  assert.equal(r.step("next").id, "H1");
});

const config = { first: ["C9", "F1", "H1", "W1"], sequence: ["W", "N"], before: { F3: "W16", H6: "N1" }, owner: ["N1"] };
const plan = (ids) => parsePlan(ids.map((id) => `${id.startsWith(" ") ? "  " : ""}- [${id.endsWith("!") ? "x" : " "}] ${id.trim().replace("!", "")} text`).join("\n"));
const order = [
  { name: "the first list comes before the workflows", ids: ["C9", "H1", "W1", "W2"], want: "C9" },
  { name: "the workflows follow the order of the file", ids: ["C9!", "H1!", "W1!", "W23", "W2"], want: "W23" },
  { name: "an item that must come before a workflow comes first", ids: ["W1!", "W16", "F3"], want: "F3" },
  { name: "a slice comes before the next item", ids: ["W1!", "W5", " W5a!", " W5b", "W6"], want: "W5b" },
  { name: "the run stops at the item of the owner", ids: ["W1!", "H6!", "N1", "W22"], want: "owner: N1" },
  { name: "the item before the night comes first", ids: ["W1!", "H6", "N1"], want: "H6" },
  { name: "a blocked item stops the run", ids: ["W1!", "W2", "W3"], blocked: ["W2"], want: "blocked: W2" },
];
for (const c of order) {
  test(`next item: ${c.name}`, () => {
    const n = nextItem(plan(c.ids), config, c.blocked);
    assert.equal(n.item?.id ?? n.stop, c.want);
  });
}

const ctx = (role, mayChangeGate = false) => ({ role, root: "/repo", item: "W5", testDir: "e2e/workflows", mayChangeGate });
const tools = [
  { name: "no agent pushes", role: "build", tool: "Bash", input: { command: "git push origin main" }, refused: true },
  { name: "no agent commits", role: "build", tool: "Bash", input: { command: "cd x && git commit -m a" }, refused: true },
  { name: "an agent reads the history", role: "build", tool: "Bash", input: { command: "git log --oneline -5 && git diff" }, refused: false },
  { name: "the build agent does not change a test", role: "build", tool: "Edit", input: { file_path: "/repo/e2e/workflows/W5-cue.spec.ts" }, refused: true },
  { name: "the build agent changes the code", role: "build", tool: "Write", input: { file_path: "/repo/crates/engine/src/cue.rs" }, refused: false },
  { name: "the test agent writes a test", role: "test", tool: "Write", input: { file_path: "/repo/e2e/workflows/W5-cue.spec.ts" }, refused: false },
  { name: "the retest agent changes a locked test", role: "retest", tool: "Edit", input: { file_path: "/repo/e2e/workflows/W1-a.spec.ts" }, refused: false },
  { name: "the retest agent does not write the implementation", role: "retest", tool: "Edit", input: { file_path: "/repo/ui/src/main.tsx" }, refused: true },
  { name: "the test agent does not write the implementation", role: "test", tool: "Edit", input: { file_path: "/repo/ui/src/main.tsx" }, refused: true },
  { name: "the review agent changes no file", role: "review", tool: "Edit", input: { file_path: "/repo/ui/src/main.tsx" }, refused: true },
  { name: "the review agent writes its answer file", role: "review", tool: "Write", input: { file_path: "/repo/harness/out/W5/review-answer.json" }, refused: false },
  { name: "no agent writes the state of the harness", role: "build", tool: "Write", input: { file_path: "/repo/harness/out/state.json" }, refused: true },
  { name: "no agent changes the harness", role: "build", tool: "Edit", input: { file_path: "/repo/harness/run.mjs" }, refused: true },
  { name: "a harness item can change the gate command", role: "build", gate: true, tool: "Edit", input: { file_path: "/repo/harness/config.json" }, refused: false },
  { name: "no agent writes outside the repository", role: "build", tool: "Write", input: { file_path: "/Users/someone/notes.txt" }, refused: true },
];
for (const c of tools) {
  test(`hook: ${c.name}`, () => assert.equal(refuse(ctx(c.role, c.gate), c.tool, c.input) !== null, c.refused));
}
