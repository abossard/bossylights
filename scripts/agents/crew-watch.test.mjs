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
  ["two lines: one space between", box("❯ first line", "  second line"), "first line second line"],
  ["grey suggestion", box("❯ \x1b[2mTry \"fix lint errors\"\x1b[m"), null],
  ["box cut off at the bottom", [RULE, "❯ half typed"].join("\n"), "half typed"],
  ["no box", "$ ls\nfoo bar", null],
  ["no screen", undefined, null],
  ["old prompt only, no rule above it", OLD_PROMPT, null],
  ["an old box above the box: the last box", [RULE, "❯ old", RULE, "⏺ Done.", box("❯ new")].join("\n"), "new"],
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
const run = (memory, f, now = 0) => tick({ ...emptyMemory(), started: true, ...memory }, f, now);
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
  [
    "one message",
    { waiting: { w1: true } },
    { unread: 1 },
    [{ ...WAKE, text: "You have 1 unread tuios message. Read them: tuios read-agent-messages -s crew -w w1 --unread" }],
    { woken: { w1: 1 }, waiting: {} },
  ],
  ["not Claude Code: the box cannot be read", { waiting: { w1: true } }, { harness_id: "codex" }, [], { woken: { w1: 0 }, waiting: {} }],
  ["Claude Code pane, no box on the screen", { waiting: { w1: true } }, {}, [], { woken: { w1: 0 }, waiting: {} }, "$ ls"],
  ["Claude Code pane, a grey suggestion in the box", { waiting: { w1: true } }, {}, [], { woken: { w1: 0 }, waiting: {} }, box("❯ \x1b[2mTry it\x1b[m")],
  ["crew-watch's own pane", { waiting: { watch: true } }, { window_id: "watch" }, [], { woken: {}, waiting: {} }],
];
for (const [name, memory, over, effects, after, screen = box("❯ ")] of wakeCases) {
  test(`wake: ${name}`, () => {
    const out = run(memory, facts([agent("w1", { unread: 2, ...over })], { screens: { w1: screen } }));
    assert.deepEqual(out.effects, effects);
    assert.deepEqual({ woken: out.memory.woken, waiting: out.memory.waiting }, after);
  });
}

const DRAFTED = box("❯ go on");
const HELD = { w1: { text: "goon", seq: 5, reported: false } };
const REPORTED = { w1: { text: "goon", seq: 5, reported: true } };
const PERSONS = { w1: "goon" };
const UNSENT = { kind: "mail", to: "lead", text: 'crew-watch: a draft waits unsent in w1 (w1): "go on"' };
// [case, memory before, pane, screen, effects, memory.drafts and memory.persons after]
const draftReportCases = [
  ["draft seen once", {}, {}, DRAFTED, [], [HELD, {}]],
  ["same draft, second scan: mail the lead", { drafts: HELD }, {}, DRAFTED, [UNSENT], [REPORTED, {}]],
  ["reported already: no second mail", { drafts: REPORTED }, {}, DRAFTED, [], [REPORTED, {}]],
  ["reported, a turn finished, same text: no second mail", { drafts: { w1: { text: "goon", seq: 4, reported: true } } }, {}, DRAFTED, [], [REPORTED, {}]],
  ["draft changed", { drafts: { w1: { text: "go", seq: 5, reported: true } } }, {}, DRAFTED, [], [HELD, {}]],
  ["a turn finished between", { drafts: { w1: { text: "goon", seq: 4, reported: false } } }, {}, DRAFTED, [], [HELD, {}]],
  ["draft gone", { drafts: HELD }, {}, box("❯ "), [], [{}, {}]],
  ["needs_input", { drafts: HELD }, { state: "needs_input" }, DRAFTED, [], [{}, {}]],
  ["working", { drafts: HELD }, { state: "working" }, DRAFTED, [], [{}, {}]],
  ["not Claude Code", { drafts: HELD }, { harness_id: "codex" }, DRAFTED, [], [{}, {}]],
  ["seen in focus: the person's", { drafts: HELD }, { focused: true }, DRAFTED, [], [{}, PERSONS]],
  ["seen a scan after the focus: the person's", { focused: { w1: true } }, {}, DRAFTED, [], [{}, PERSONS]],
  ["first scan after a start: the person's", { started: false }, {}, DRAFTED, [], [{}, PERSONS]],
  ["the person's draft is never reported", { persons: PERSONS, drafts: HELD }, {}, DRAFTED, [], [{}, PERSONS]],
  ["the person's draft, pane busy: still the person's", { persons: PERSONS }, { state: "working" }, DRAFTED, [], [{}, PERSONS]],
  ["the person's draft, box emptied: forgotten", { persons: PERSONS }, {}, box("❯ "), [], [{}, {}]],
  ["the person's draft changed by an agent", { persons: { w1: "go" } }, {}, DRAFTED, [], [HELD, {}]],
  ["a draft holds back the mail wake", { drafts: HELD }, { unread: 3 }, DRAFTED, [UNSENT], [REPORTED, {}]],
  ["the person's draft holds back the mail wake", { persons: PERSONS }, { unread: 3 }, DRAFTED, [], [{}, PERSONS]],
  [
    "the mail names the pane",
    { drafts: HELD },
    { name: "dev-codex" },
    DRAFTED,
    [{ ...UNSENT, text: 'crew-watch: a draft waits unsent in dev-codex (w1): "go on"' }],
    [REPORTED, {}],
  ],
  [
    "a long draft: 80 characters in the mail",
    { drafts: { w1: { text: "x".repeat(100), seq: 5, reported: false } } },
    {},
    box(`❯ ${"x".repeat(100)}`),
    [{ ...UNSENT, text: `crew-watch: a draft waits unsent in w1 (w1): "${"x".repeat(80)}"` }],
    [{ w1: { text: "x".repeat(100), seq: 5, reported: true } }, {}],
  ],
];
for (const [name, memory, over, screen, effects, after] of draftReportCases) {
  test(`unsent draft: ${name}`, () => {
    const out = run({ waiting: { w1: true }, ...memory }, facts([agent("w1", over)], { screens: { w1: screen } }));
    assert.deepEqual(out.effects, effects);
    assert.deepEqual([out.memory.drafts, out.memory.persons], after);
  });
}

test("unsent draft over scans from the start: one mail at the third scan", () => {
  let memory = emptyMemory();
  const mails = [box("❯ "), DRAFTED, DRAFTED, DRAFTED].map((screen) => {
    const out = tick(memory, facts([agent("w1")], { screens: { w1: screen } }), 0);
    memory = out.memory;
    return out.effects.length;
  });
  assert.deepEqual(mails, [0, 0, 1, 0]);
});

// Scans in a row, each [pane, screen]: the person's draft is never reported, whatever comes between.
const scanCases = [
  ["a draft there before the start", [[{}, DRAFTED], [{}, DRAFTED], [{}, DRAFTED]]],
  ["focus, then away", [[{ focused: true }, box("❯ ")], [{}, DRAFTED], [{}, DRAFTED], [{}, DRAFTED]]],
  ["typed in focus, a turn ends, same text", [[{ focused: true }, DRAFTED], [{}, DRAFTED], [{ completion_seq: 6 }, DRAFTED], [{ completion_seq: 6 }, DRAFTED]]],
  ["typed in focus, busy, at rest again", [[{ focused: true }, DRAFTED], [{ state: "working" }, ""], [{}, DRAFTED], [{}, DRAFTED]]],
  [
    "typed into a busy pane, focus gone before it rests",
    [[{ focused: true, state: "working" }, ""], [{ state: "working" }, ""], [{ completion_seq: 6 }, DRAFTED], [{ completion_seq: 6 }, DRAFTED]],
  ],
  [
    "the pane wraps the draft again",
    [
      [{ focused: true }, box("❯ please rebase wip/9 on main and then", "  force push it")],
      [{}, box("❯ please rebase wip/9 on main and then", "  force push it")],
      [{}, box("❯ please rebase wip/9 on main and", "  then force push it")],
      [{}, box("❯ please rebase wip/9 on main and", "  then force push it")],
    ],
  ],
  [
    "a word broken at another place",
    [
      [{ focused: true }, box("❯ see pull/473/fi", "  les and push")],
      [{}, box("❯ see pull/473/fi", "  les and push")],
      [{}, box("❯ see pu", "  ll/473/files and push")],
      [{}, box("❯ see pu", "  ll/473/files and push")],
    ],
  ],
];
for (const [name, scans] of scanCases) {
  test(`person's draft over scans: ${name}`, () => {
    let memory = emptyMemory();
    for (const [over, screen] of scans) {
      const out = tick(memory, facts([agent("w1", over)], { screens: { w1: screen } }), 0);
      assert.deepEqual(out.effects, []);
      memory = out.memory;
    }
  });
}

const reviewer = agent("rv", { name: "ux-review", state: "working" });
const plannerPane = agent("pl", { name: "planner", state: "working" });
const worker = agent("wk", { name: "dev-codex", state: "working" });
const mail = (id, from, to, text, minute) => ({ id, from, to, from_label: from === "wk" ? "dev-codex" : "ux-review", text, sent_at: minute * MIN * NS });
const ASK = mail(1, "wk", "rv", "dev-codex: verify wip/395 at 05bc6c2 for #395", 0);
const log = (kind, text, minute, seq) => ({ kind, text, at: minute * MIN * NS, seq });
// Real mail of 2 Dec that the watch took for requests (#484).
const WATCH_REPORT = 'crew-watch: ux-review-2 has not answered for 15 min a request from dev-codex-3: "dev-codex-3: #454 window part for your review when you are free. branch=wip/454 sha=ee8ff41f plan=pl"';
const LANDED_496 = "dev-codex-2: #415 part 2 slice 1 is PR #496 at 9257760, auto-merge on. verify all 7 suites pass (tree e689f20). Message has your Approval edit.";
const LANDED_497 = "dev-codex-3: pr=#497 issue=454 sha=f97e661f auto-merge=on verify=green checkers: Opus MERGE AFTER CHANGES (fixed e4b64f28), Fable MERGE AFTER CHANGES (fixed f97e661f), ux-review-2 not needed (owner via lead mail 196). Not merged yet: GitHub squashes when CI and mutants are green. At rest.";
const HAND_OVER = "dev-codex-3: hand-over at the context limit. #454: wip/454 f97e661f, verify green (tree 55f1e1f). Opus checker MERGE AFTER CHANGES (fixed), Fable checker MERGE AFTER CHANGES (fixed). Planner GO when ux-review-2 says MERGE or the owner says the Fable verdict is enough. Land msg crew/reports/454-land-msg.txt (replace THIRD_VERDICT). Hand-over: https://github.com/abossard/bossylights/issues/454#issuecomment-7355812953. Card t223 released. Follow-ups #489, #492. Next after #454: #455.";
const APPROVAL_ASK = "dev-ux #433: sha=d920440 verify=green checker=MERGE report=crew/reports/433-check.md message=crew/plans/433-merge.txt";

// [case, mail, logs of the reviewer, keys of open requests]
const requestCases = [
  ["mail request", [ASK], [], ["mail:1"]],
  ["mail answered", [ASK, mail(2, "rv", "wk", "LAND", 20)], [], []],
  ["a re-verify after the verdict is a new request", [mail(2, "rv", "wk", "LAND", -1), ASK], [], ["mail:1"]],
  ["a reviewer's answer to a reviewer's ask is no request", [mail(2, "pl", "rv", "review #398", -1), mail(3, "rv", "pl", "verdict on #398: LAND", 0)], [], []],
  ["a reviewer's own ask to a reviewer is a request", [mail(3, "rv", "pl", "verify #398 please", 0)], [], ["mail:3"]],
  ["a reviewer mail to another pane is no answer", [ASK, mail(2, "rv", "pl", "LAND", 20)], [], ["mail:1"]],
  ["a reply at the same time is no answer", [ASK, mail(2, "rv", "wk", "LAND", 0)], [], ["mail:1"]],
  ["the asker mailed again before the verdict", [mail(1, "pl", "rv", "review #398", -2), mail(2, "pl", "rv", "#398 notes added", -1), mail(3, "rv", "pl", "verdict on #398: LAND", 0)], [], []],
  ["after a status mail of the receiver, a reviewer's ask is a request", [mail(1, "pl", "rv", "#398 notes", -1), mail(2, "rv", "pl", "verify #398 please", 0)], [], ["mail:2"]],
  ["a reviewer's second ask after its answer is a request", [mail(1, "pl", "rv", "review #398", -2), mail(2, "rv", "pl", "verdict #398 LAND", -1), mail(3, "rv", "pl", "verify #400 please", 0)], [], ["mail:3"]],
  ["two asks, two answers", [mail(1, "pl", "rv", "review #1", -3), mail(2, "rv", "pl", "verdict #1 LAND", -2), mail(3, "pl", "rv", "review #2", -1), mail(4, "rv", "pl", "verdict #2 LAND", 0)], [], []],
  ["an ask from another pane makes no answer", [mail(1, "wk", "rv", "review #1", -1), mail(2, "rv", "pl", "verify #1 please", 0)], [], ["mail:1", "mail:2"]],
  ["an ask at the same time makes no answer", [mail(1, "pl", "rv", "review #1", 0), mail(2, "rv", "pl", "verify #1 please", 0)], [], ["mail:1", "mail:2"]],
  ["VERIFY GREEN is no ask", [mail(1, "wk", "rv", "#1 merged, VERIFY GREEN", 0)], [], []],
  ["verify passed is no ask", [mail(1, "wk", "rv", "#1: verify passed", 0)], [], []],
  ["wip/N names a ticket", [mail(1, "wk", "rv", "verify wip/395 at 4f070ec", 0)], [], ["mail:1"]],
  ["the ask in capitals", [mail(1, "wk", "rv", "VERIFY wip/395", 0)], [], ["mail:1"]],
  ["reviewed is no ask", [mail(1, "wk", "rv", "reviewed #395", 0)], [], []],
  ["verify green is no ask", [mail(1, "wk", "rv", "#428: pull request #452, auto-merge on (verify green)", 0)], [], []],
  ["run verify is no ask", [mail(1, "wk", "rv", "#396: npm run verify 22795a1", 0)], [], []],
  ["a pane name is no ask", [mail(1, "wk", "rv", "#395 has ux-review-2 LAND", 0)], [], []],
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
  ["asked prompt, a tool after it", [], [log("prompt", "review #395", 0, 7), log("tool", "Bash", 3, 8)], ["prompt:rv:7"]],
  ["asked prompt, turn end at the same time", [], [log("prompt", "review #395", 0, 7), log("turn_end", "x", 0, 8)], ["prompt:rv:7"]],
  ["asked prompt, older turn end", [], [log("turn_end", "x", -1, 6), log("prompt", "review #395", 0, 7)], ["prompt:rv:7"]],
  ["mail wake prompt", [], [log("prompt", "You have 1 unread tuios message.", 0, 7)], []],
  ["a report of the watch is no request", [mail(1, "watch", "pl", WATCH_REPORT, 0)], [], []],
  ["a report of an older watch is no request", [mail(1, "old", "pl", WATCH_REPORT, 0)], [], []],
  ["mail from the pane of the watch is no request", [mail(1, "watch", "rv", "verify wip/395 at 05bc6c2 for #395", 0)], [], []],
  ["a landing report (auto-merge on) is no request", [mail(1, "wk", "pl", LANDED_496, 0)], [], []],
  ["a landing report (auto-merge=on) is no request", [mail(1, "wk", "pl", LANDED_497, 0)], [], []],
  ["a hand-over mail is no request", [mail(1, "wk", "pl", HAND_OVER, 0)], [], []],
  ["the approval ask of land-ticket is a request", [mail(1, "wk", "pl", APPROVAL_ASK, 0)], [], ["mail:1"]],
  ["a prompt that is a report of the watch", [], [log("prompt", WATCH_REPORT, 0, 7)], []],
  ["an ask that names a hand-over later is a request", [mail(1, "wk", "rv", "dev-codex: verify wip/395 before my hand-over", 0)], [], ["mail:1"]],
  ["an ask that names a report of the watch later is a request", [mail(1, "wk", "rv", "dev-codex-3: verify wip/454 at f97e661f for #454 (see crew-watch: report 177)", 0)], [], ["mail:1"]],
  ["a hand-over mail with a capital is no request", [mail(1, "wk", "pl", HAND_OVER.replace("hand-over at", "Hand-over at"), 0)], [], []],
  ["a hand-over mail with a sender of more words is no request", [mail(1, "wk", "pl", HAND_OVER.replace("dev-codex-3:", "lead, from planner:"), 0)], [], []],
];
for (const [name, mails, entries, open] of requestCases) {
  test(`review request: ${name}`, () => {
    const found = reviewRequests(["ux-review", "planner"], [reviewer, plannerPane, worker], mails, { rv: entries }, "watch");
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
  ["answered while pending", { pending: { "mail:1": { key: "mail:1", pane: "rv", name: "ux-review", text: "verify #395", at: 0, from: "dev-codex", fromPane: "wk" } } }, [mail(2, "rv", "wk", "LAND", 10)], 40, [], []],
  [
    "a prompt gone from the log, its turn ended",
    { pending: { "prompt:rv:7": { key: "prompt:rv:7", pane: "rv", name: "ux-review", text: "review #395", at: 0, from: null, fromPane: null } } },
    [],
    16,
    [],
    [],
    { rv: [log("turn_end", "LAND", 10, 80)] },
  ],
  [
    "a long request is cut to 100 characters",
    {},
    [mail(1, "wk", "rv", `verify #1 ${"x".repeat(150)}`, 0)],
    15,
    [`verify #1 ${"x".repeat(90)}`].flatMap((t) =>
      ["lead", "planner"].map((to) => ({ kind: "mail", to, text: `crew-watch: ux-review has not answered for 15 min a request from dev-codex: "${t}"` })),
    ),
    ["mail:1"],
  ],
  ["the watch's own pane is no reviewer", {}, [{ ...ASK, to: "watch" }], 40, [], []],
  ["a report of the watch to the planner", {}, [mail(1, "watch", "pl", WATCH_REPORT, 0)], 16, [], [], {}, [plannerPane]],
  ["an ask from the pane of the watch", {}, [mail(1, "watch", "rv", "verify wip/395 at 05bc6c2 for #395", 0)], 16, [], []],
  ["dropped when the reviewer pane is gone", { pending: { "mail:9": { key: "mail:9", pane: "gone", name: "x", text: "y", at: 0 } } }, [], 30, [], []],
];
for (const [name, memory, mails, minute, effects, reported, logs = {}, more = []] of reportCases) {
  test(`silent reviewer: ${name}`, () => {
    const out = run(memory, facts([reviewer, worker, ...more], { mail: mails, logs }), minute * MIN);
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

// Composer and terminal turn footers recorded in the Freehand loopback fixtures (#516).
const FH_IDLE = "› Ask anything · / commands · @ files";
const FH_BUSY = "› Write to the model; it reads this before its next step";
const fhBox = (turn = [], prompt = FH_IDLE, footer = "  fixture · xhigh   ? for shortcuts") =>
  [...turn, "", RULE, prompt, RULE, footer].join("\n");
const refusal = [" › Run the local refusal fixture", " │", " ╰─ error: 127.0.0.1 answered HTTP 400: watcher fixture refusal."];
const success = [" › Run the local success fixture", " │", " ├─ Fixture recovered.", " │", " ╰─ ✓ Worked for 0s"];
const freehand = (over = {}) => agent("fh", { harness_id: "", state: "none", ready: true, unread: 2, ...over });
const fhFacts = (a, screen = fhBox(), names = ["fh"]) => facts([a], { freehandPanes: names, screens: { [a.window_id]: screen } });
const unreadNote = { kind: "mail", to: "lead", text: "crew-watch: fh (fh) is at rest with 2 unread messages." };
const errorNote = { kind: "mail", to: "lead", text: "crew-watch: the last Freehand turn in fh (fh) ended on an API error." };
const scans = (first, second = first) => run(run({}, first).memory, second);

for (const [name, a, screen, names, expected] of [
  ["an empty idle composer", freehand(), fhBox(), ["fh"], [unreadNote]],
  ["a named Freehand harness", freehand({ harness_id: "freehand" }), fhBox(), ["fh"], [unreadNote]],
  ["a pane not on the list", freehand(), fhBox(), [], []],
  ["another harness", freehand({ harness_id: "copilot" }), fhBox(), ["fh"], []],
  ["the watcher's own pane", freehand({ window_id: "watch" }), fhBox(), ["fh"], []],
  ["busy composer with misleading ready state", freehand(), fhBox([" ● Running…  2h · esc to interrupt"], FH_BUSY), ["fh"], []],
  ["active turn drawn above an idle-looking box", freehand(), fhBox([" ● Thinking…  20s · esc to interrupt"]), ["fh"], []],
  ["idle text printed in a shell", freehand(), `${FH_IDLE}\n$`, ["fh"], []],
  ["a printed idle box before an active composer", freehand(), `${fhBox()}\n${fhBox([], FH_BUSY)}`, ["fh"], []],
  ["a modal overlay", freehand(), `${fhBox()}\nDo you trust the files in this folder?\n↑↓ move · enter select · esc cancel`, ["fh"], []],
  ["draft text in the box", freehand(), fhBox([], "› do not send this"), ["fh"], []],
  ...Object.entries({ state: "needs_input", ready: false, focused: true, queued: 1, draft_held: true, needs_you: true,
    blocked_by: "approval", subagents: 1 }).map(([field, value]) => [field, freehand({ [field]: value }), fhBox(), ["fh"], []]),
]) test(`Freehand unread: ${name}`, () => assert.deepEqual(scans(fhFacts(a, screen, names)).effects, expected));

function scanTimeline(timeline) {
  let memory = emptyMemory();
  return timeline.map((f) => {
    const out = tick(memory, f, 0);
    memory = out.memory;
    return out.effects;
  });
}

test("Freehand unread: one report per backlog, with two consecutive eligible scans", () => {
  const idle = fhFacts(freehand());
  const busy = fhFacts(freehand(), fhBox([], FH_BUSY));
  const zero = fhFacts(freehand({ unread: 0 }));
  const more = fhFacts(freehand({ unread: 3 }));
  assert.deepEqual(scanTimeline([idle, busy, idle, idle, more, busy, idle, zero, idle, idle]),
    [[], [], [], [unreadNote], [], [], [], [], [], [unreadNote]]);
});

test("Freehand terminal API error: separate from mail and composer readiness", () => {
  const errored = fhFacts(freehand({ unread: 0, state: "needs_input", ready: false }), refusal.join("\n"));
  const unknown = fhFacts(freehand({ unread: 0 }), "");
  const newer = fhFacts(freehand({ unread: 0 }), fhBox([...refusal, ...success]));
  assert.deepEqual(scanTimeline([errored, errored, unknown, errored, newer, errored]), [[errorNote], [], [], [], [], [errorNote]]);
});

for (const [name, terminal] of [
  ["the newest turn succeeded", [...refusal, ...success]],
  ["a newer turn is still starting", [...refusal, " › New turn", " │"]],
  ["the error appears in command output", [" › Run a command", " ├─ ╰─ error: host answered HTTP 400: old text"]],
  ["the turn heading is out of view", refusal.slice(1)],
  ["the failure is not from the provider", [" › Run a command", " │", " ╰─ error: local file not found"]],
]) test(`Freehand terminal API error: no alert when ${name}`, () => {
  assert.deepEqual(run({}, fhFacts(freehand({ unread: 0 }), fhBox(terminal))).effects, []);
});

// Old requests named in #516, with a fresh request and two negative controls.
const FRESH = mail(23, "wk", "pl", "review #516", 10);
const OLD_REVIEW_MAIL = [
  mail(20, "wk", "rv", "dev-ux plan #433: plans/433.md", -265),
  mail(21, "wk", "rv", "review #454", -260),
  mail(22, "wk", "pl", "review #504", -240),
  FRESH,
  mail(24, "other", "rv", "review #395", -250),
  mail(25, "rv", "other", "reviewed #395", -240),
  mail(26, "watch", "pl", "verify #507", -230),
];
const startupSummary = { kind: "mail", to: "lead", text: "crew-watch: 3 old review requests for 2 panes at startup. These requests will not be repeated." };
const blockedSummary = (name, pane, count = 1) => ({
  kind: "mail", to: "lead", text: `crew-watch: ${name} (${pane}) waits for input with ${count} unanswered review request${count === 1 ? "" : "s"}.`,
});
const reviewTick = (memory, mails, minute, { pl = "needs_input", rv = "needs_input" } = {}) =>
  tick(memory, facts([{ ...reviewer, state: rv }, { ...plannerPane, state: pl }, worker], { mail: mails }), minute * MIN);

test("startup report: two blocked panes and old requests send one summary total, with no replay", () => {
  const first = reviewTick(emptyMemory(), OLD_REVIEW_MAIL, 15);
  assert.deepEqual(first.effects, [startupSummary]);
  assert.deepEqual(first.memory.reported, ["mail:20", "mail:21", "mail:22"]);
  assert.deepEqual(Object.keys(first.memory.pending), ["mail:23"]);
  assert.deepEqual(reviewTick(first.memory, OLD_REVIEW_MAIL, 24).effects, []);
  assert.deepEqual(reviewTick(first.memory, OLD_REVIEW_MAIL, 25).effects, [blockedSummary("planner", "pl")]);
});

test("startup report: only fresh, answered or watcher mail sends nothing on startup", () => {
  assert.deepEqual(reviewTick(emptyMemory(), OLD_REVIEW_MAIL.slice(3), 15).effects, []);
});

test("blocked reviewer: group multiple requests and hold later requests during the same wait", () => {
  const a = mail(30, "wk", "rv", "review #530", 1);
  const b = mail(31, "other", "rv", "verify #531", 2);
  const c = mail(32, "wk", "rv", "review #532", 3);
  const letters = [a, b, c];
  const first = reviewTick({ ...emptyMemory(), started: true }, letters, 17);
  assert.deepEqual(first.effects, [blockedSummary("ux-review", "rv", 2)]);
  const later = reviewTick(first.memory, letters, 18);
  assert.deepEqual(later.effects, []);
  assert.deepEqual(Object.keys(later.memory.pending), ["mail:32"]);
});

for (const [name, later, expected] of [
  ["only reported request ids", mail(40, "wk", "pl", "plan #516", 15), []],
  ["one eligible unreported id", mail(41, "wk", "pl", "plan #516", 11), [blockedSummary("planner", "pl")]],
]) test(`blocked reviewer: a new wait with ${name}`, () => {
  const letters = [...OLD_REVIEW_MAIL.filter((m) => m.id !== FRESH.id), later];
  const first = reviewTick(emptyMemory(), letters, 16);
  const left = reviewTick(first.memory, letters, 25, { pl: "working" });
  assert.deepEqual(left.effects, []);
  assert.deepEqual(reviewTick(left.memory, letters, 26).effects, expected);
});
