import assert from "node:assert/strict";
import { test } from "node:test";
import { draftOf, emptyMemory, reviewRequests, tick } from "./crew-watch.mjs";

const RULE = "\x1b[38;2;136;136;136m────────────────────────────────────────────────\x1b[m";
const OLD_PROMPT = "\x1b[38;2;255;255;255;48;2;55;55;55m❯ You have 1 unread tuios message.\x1b[39m \x1b[m";
const box = (...inside) => ["⏺ Done.", OLD_PROMPT, RULE, ...inside, RULE, "  ⏵⏵ auto mode on"].join("\n");

// [case, screen, draft] (the real screen of 2 Dec: an old prompt above the box)
const draftCases = [
  ["empty box", box("❯                                               "), ""],
  ["one line", box("❯ run the tests   "), "run the tests"],
  ["two lines", box("❯ first line", "  second line"), "first line\n  second line"],
  ["grey suggestion", box("❯ \x1b[2mTry \"fix lint errors\"\x1b[m"), null],
  ["box cut off at the bottom", [RULE, "❯ half typed"].join("\n"), "half typed"],
  ["no box", "$ ls\nfoo bar", null],
  ["no screen", undefined, null],
  ["old prompt only, no rule above it", OLD_PROMPT, null],
];
for (const [name, screen, draft] of draftCases) {
  test(`draft: ${name}`, () => assert.equal(draftOf(screen), draft));
}

const NS = 1e6; // tuios times are ns, crew-watch times ms
const MIN = 60_000;
const agent = (window_id, over = {}) => ({
  window_id,
  name: window_id,
  state: "idle",
  focused: false,
  unread: 0,
  queued: 0,
  harness_id: "claude-code",
  completion_seq: 5,
  agent_session_id: `s-${window_id}`,
  context: { tokens: 100_000 },
  ...over,
});
const facts = (agents, over = {}) => ({
  session: "crew",
  self: "watch",
  lead: "lead",
  planner: "planner",
  reviewers: ["planner", "ux-review"],
  agents,
  screens: {},
  mail: [],
  logs: {},
  ...over,
});
const run = (memory, f, now = 0) => tick({ ...emptyMemory(), ...memory }, f, now);
const WAKE = { kind: "queue", pane: "w1", text: "You have 2 unread tuios messages. Read them: tuios read-agent-messages -s crew -w w1 --unread" };

// [case, memory before, pane, effects, memory.woken and memory.waiting after]
const wakeCases = [
  ["at rest with mail, first scan: waits for the tuios wake", {}, {}, [], { woken: { w1: 0 }, waiting: { w1: true } }],
  ["at rest with mail, second scan: one line", { waiting: { w1: true } }, {}, [WAKE], { woken: { w1: 2 }, waiting: {} }],
  ["done counts as at rest", { waiting: { w1: true } }, { state: "done" }, [WAKE], { woken: { w1: 2 }, waiting: {} }],
  ["mail not grown since the wake", { woken: { w1: 2 } }, {}, [], { woken: { w1: 2 }, waiting: {} }],
  ["mail grown since the wake", { woken: { w1: 1 }, waiting: { w1: true } }, {}, [WAKE], { woken: { w1: 2 }, waiting: {} }],
  ["mail read: memory forgets the pane", { woken: { w1: 2 } }, { unread: 0 }, [], { woken: {}, waiting: {} }],
  ["needs_input", { waiting: { w1: true } }, { state: "needs_input" }, [], { woken: { w1: 0 }, waiting: {} }],
  ["working", { waiting: { w1: true } }, { state: "working" }, [], { woken: { w1: 0 }, waiting: {} }],
  ["errored", { waiting: { w1: true } }, { state: "errored" }, [], { woken: { w1: 0 }, waiting: {} }],
  ["limit_reached", { waiting: { w1: true } }, { state: "limit_reached" }, [], { woken: { w1: 0 }, waiting: {} }],
  ["none", { waiting: { w1: true } }, { state: "none" }, [], { woken: { w1: 0 }, waiting: {} }],
  ["focused: the person may type", { waiting: { w1: true } }, { focused: true }, [], { woken: { w1: 0 }, waiting: {} }],
  ["a line is queued already", { waiting: { w1: true } }, { queued: 1 }, [], { woken: { w1: 0 }, waiting: { w1: true } }],
  ["crew-watch's own pane", { waiting: { watch: true } }, { window_id: "watch" }, [], { woken: {}, waiting: {} }],
];
for (const [name, memory, over, effects, after] of wakeCases) {
  test(`wake: ${name}`, () => {
    const out = run(memory, facts([agent("w1", { unread: 2, ...over })]));
    assert.deepEqual(out.effects, effects);
    assert.deepEqual({ woken: out.memory.woken, waiting: out.memory.waiting }, after);
  });
}

const DRAFTED = box("❯ go on");
const HELD = { w1: { text: "go on", seq: 5, person: false } };
const PERSONS = { w1: { text: "go on", seq: 5, person: true } };
// [case, memory before, pane, screen, effects, memory.drafts after]
const enterCases = [
  ["draft seen once", {}, {}, DRAFTED, [], HELD],
  ["same draft, second scan", { drafts: HELD }, {}, DRAFTED, [{ kind: "enter", pane: "w1" }], {}],
  ["draft changed", { drafts: { w1: { text: "go", seq: 5, person: false } } }, {}, DRAFTED, [], HELD],
  ["a turn finished between", { drafts: { w1: { text: "go on", seq: 4, person: false } } }, {}, DRAFTED, [], HELD],
  ["draft gone", { drafts: HELD }, {}, box("❯ "), [], {}],
  ["needs_input", { drafts: HELD }, { state: "needs_input" }, DRAFTED, [], {}],
  ["working", { drafts: HELD }, { state: "working" }, DRAFTED, [], {}],
  ["not Claude Code", { drafts: HELD }, { harness_id: "codex" }, DRAFTED, [], {}],
  ["focused: kept, not sent", { drafts: HELD }, { focused: true }, DRAFTED, [], HELD],
  ["first seen in focus: the person's", {}, { focused: true }, DRAFTED, [], PERSONS],
  ["first seen a scan after the focus: the person's", { focused: { w1: true } }, {}, DRAFTED, [], PERSONS],
  ["the person's draft is never sent", { drafts: PERSONS }, {}, DRAFTED, [], PERSONS],
  ["the person's draft changed by an agent", { drafts: { w1: { text: "go", seq: 5, person: true } } }, {}, DRAFTED, [], HELD],
  ["a draft holds back the mail wake", { drafts: HELD }, { unread: 3 }, DRAFTED, [{ kind: "enter", pane: "w1" }], {}],
];
for (const [name, memory, over, screen, effects, after] of enterCases) {
  test(`enter: ${name}`, () => {
    const out = run({ waiting: { w1: true }, ...memory }, facts([agent("w1", over)], { screens: { w1: screen } }));
    assert.deepEqual(out.effects, effects);
    assert.deepEqual(out.memory.drafts, after);
  });
}

const reviewer = agent("rv", { name: "ux-review", state: "working" });
const worker = agent("wk", { name: "dev-codex", state: "working" });
const mail = (id, from, to, text, minute) => ({ id, from, to, from_label: from === "wk" ? "dev-codex" : "ux-review", text, sent_at: minute * MIN * NS });
const ASK = mail(1, "wk", "rv", "dev-codex: verify wip/395 at 05bc6c2 for #395", 0);
const log = (kind, text, minute, seq) => ({ kind, text, at: minute * MIN * NS, seq });

// [case, mail, logs of the reviewer, keys of open requests]
const requestCases = [
  ["mail request", [ASK], [], ["mail:1"]],
  ["mail answered", [ASK, mail(2, "rv", "wk", "LAND", 20)], [], []],
  ["a mail back after the reviewer's mail is an answer", [mail(2, "rv", "wk", "LAND", -1), ASK], [], []],
  ["the request after an answer is a new request", [mail(2, "rv", "wk", "LAND", -2), mail(3, "wk", "rv", "thanks", -1), ASK], [], ["mail:1"]],
  ["mail with no ticket", [mail(1, "wk", "rv", "please verify my branch", 0)], [], []],
  ["a ticket, no ask: status mail", [mail(1, "wk", "rv", "#395 merged, plan done", 0)], [], []],
  ["verdict", [mail(1, "wk", "rv", "cite head 909a8c2 in your verdict on #394", 0)], [], ["mail:1"]],
  ["plan #N", [mail(1, "wk", "rv", "dev-ux plan #432: plans/432.md", 0)], [], ["mail:1"]],
  ["verified is no ask", [mail(1, "wk", "rv", "verified (LAND) on #398", 0)], [], []],
  ["mail to a pane that is no reviewer", [mail(1, "rv", "wk", "review #395 done", 0)], [], []],
  ["plan path", [mail(1, "wk", "rv", "plan ready for review: crew/plans/250.md", 0)], [], ["mail:1"]],
  ["asked prompt", [], [log("prompt", "dev-codex plan #395: plans/395.md", 0, 7)], ["prompt:rv:7"]],
  ["asked prompt with no ask", [], [log("prompt", "#395 merged", 0, 7)], []],
  ["asked prompt, turn ended", [], [log("prompt", "review #395", 0, 7), log("turn_end", "LAND", 3, 9)], []],
  ["asked prompt, older turn end", [], [log("turn_end", "x", -1, 6), log("prompt", "review #395", 0, 7)], ["prompt:rv:7"]],
  ["mail wake prompt", [], [log("prompt", "You have 1 unread tuios message.", 0, 7)], []],
];
for (const [name, mails, entries, open] of requestCases) {
  test(`review request: ${name}`, () => {
    const found = reviewRequests(["ux-review"], [reviewer, worker], mails, { rv: entries });
    assert.deepEqual(found.filter((r) => !r.answered).map((r) => r.key), open);
  });
}

// [case, reviewer list, open requests]
const reviewerCases = [
  ["by name", ["ux-review"], 1],
  ["by short id", ["rv-00000"], 1],
  ["a short id under 8 characters is no id", ["rv"], 0],
  ["not listed", ["planner"], 0],
];
for (const [name, reviewers, count] of reviewerCases) {
  test(`reviewer list: ${name}`, () => {
    const pane = agent("rv-0000000-1111", { name: "ux-review" });
    const ask = { ...ASK, to: "rv-0000000-1111" };
    assert.equal(reviewRequests(reviewers, [pane, worker], [ask], {}).length, count);
  });
}

const SILENT = 'crew-watch: ux-review has not answered for 15 min a request from dev-codex: "dev-codex: verify wip/395 at 05bc6c2 for #395"';
// [case, memory before, mail, now in minutes, effects, memory.reported after]
const reportCases = [
  ["14 min: nothing", {}, [ASK], 14, [], []],
  ["15 min: lead and planner", {}, [ASK], 15, [{ kind: "mail", to: "lead", text: SILENT }, { kind: "mail", to: "planner", text: SILENT }], ["mail:1"]],
  ["reported already", { reported: ["mail:1"] }, [ASK], 40, [], ["mail:1"]],
  ["answered", {}, [ASK, mail(2, "rv", "wk", "LAND", 20)], 40, [], []],
  [
    "kept in memory after the mail is gone",
    { pending: { "mail:1": { key: "mail:1", pane: "rv", name: "ux-review", text: "verify #395", at: 0, from: null } } },
    [],
    16,
    [
      { kind: "mail", to: "lead", text: 'crew-watch: ux-review has not answered for 16 min a request: "verify #395"' },
      { kind: "mail", to: "planner", text: 'crew-watch: ux-review has not answered for 16 min a request: "verify #395"' },
    ],
    ["mail:1"],
  ],
  ["the watch's own pane is no reviewer", {}, [{ ...ASK, to: "watch" }], 40, [], []],
  ["dropped when the reviewer pane is gone", { pending: { "mail:9": { key: "mail:9", pane: "gone", name: "x", text: "y", at: 0 } } }, [], 30, [], []],
];
for (const [name, memory, mails, minute, effects, reported] of reportCases) {
  test(`silent reviewer: ${name}`, () => {
    const out = run(memory, facts([reviewer, worker], { mail: mails }), minute * MIN);
    assert.deepEqual(out.effects, effects);
    assert.deepEqual(out.memory.reported, reported);
  });
}

// [case, context, reported before, effects]
const contextCases = [
  ["29% by tokens", { tokens: 290_000 }, [], []],
  ["30% by tokens", { tokens: 300_000 }, [], ["crew-watch: w1 (w1) is at 30% context. Hand-over is due at 30%."]],
  ["percent known wins", { tokens: 500_000, percent: 12 }, [], []],
  ["31% by percent", { tokens: 62_000, percent: 31 }, [], ["crew-watch: w1 (w1) is at 31% context. Hand-over is due at 30%."]],
  ["no context", null, [], []],
  ["reported for this session", { tokens: 400_000 }, ["s-w1"], []],
  ["new session in the same pane", { tokens: 400_000 }, ["s-old"], ["crew-watch: w1 (w1) is at 40% context. Hand-over is due at 30%."]],
];
for (const [name, context, contextReported, texts] of contextCases) {
  test(`context: ${name}`, () => {
    const out = run({ contextReported }, facts([agent("w1", { state: "working", context })]));
    assert.deepEqual(out.effects, texts.map((text) => ({ kind: "mail", to: "lead", text })));
  });
}
