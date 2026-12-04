// Calculations for `scripts/agents/crew-watch` (#473): facts and memory in, effects and memory out.
// No processes, no clock: the time comes in as `now` (ms). Rules and their tables: plans/473.md.

export const REVIEW_WAIT_MS = 15 * 60_000;
export const CONTEXT_LIMIT_PERCENT = 30;
const WINDOW_TOKENS = 1_000_000;
const AT_REST = new Set(["idle", "done"]);
const FREEHAND_AT_REST = new Set(["none", ...AT_REST]);
const FREEHAND_IDLE = "› Ask anything · / commands · @ files";
const NAMES_TICKET = /#\d+|wip\/\d+|plans\/\d+/;
const ASKS = /\b(verify|review|verdict)\b|\bplan #\d+/i;
const RULE_LINE = /^─{10,}$/;
// eslint-disable-next-line no-control-regex
const COLOUR = /\x1b\[[0-9;]*m/g;

export const emptyMemory = () => ({ started: false, freehand: {}, woken: {}, waiting: {}, focused: {}, drafts: {}, persons: {}, pending: {}, reported: [], blockedReported: [], contextReported: [] });

const plain = (line) => line.replace(COLOUR, "").trimEnd();
const short = (id) => id.slice(0, 8);
const ms = (ns) => ns / 1e6;

// The text typed in Claude Code's prompt box, white space and line breaks as one space, "" for an empty box,
// null when the screen shows no box or a grey suggestion (it starts with a colour code).
export function draftOf(screen) {
  const lines = (screen ?? "").split("\n");
  const rules = lines.flatMap((line, i) => (RULE_LINE.test(plain(line)) ? [i] : []));
  const top = rules.findLast((i) => plain(lines[i + 1] ?? "").startsWith("❯"));
  if (top === undefined) return null;
  const end = rules.find((i) => i > top) ?? lines.length;
  const first = lines[top + 1].replace(/^.*?❯ ?/, "");
  if (first.startsWith("\x1b[")) return null;
  return [first, ...lines.slice(top + 2, end)].map(plain).join(" ").replace(/\s+/g, " ").trim();
}

/** Freehand can have no harness id in tuios. Use only the explicitly named panes. */
export const isFreehandPane = (agent, names) =>
  names.includes(agent.name) && (!agent.harness_id || agent.harness_id === "freehand");

function freehandScreen(screen) {
  const lines = (screen ?? "").split("\n").map(plain);
  while (lines.at(-1) === "") lines.pop();
  const lower = lines.findLastIndex((line) => RULE_LINE.test(line));
  const upper = lower < 0 ? -1 : lines.findLastIndex((line, i) => i < lower && RULE_LINE.test(line));
  const footer = lines.at(-1) ?? "";
  const box = upper >= 0 && lower === lines.length - 2;
  const history = box ? lines.slice(0, upper) : lines;
  const turn = history.findLastIndex((line) => /^ › \S/.test(line));
  const active = history.slice(turn + 1).some((line) => /^ ● (?:Running|Thinking)….*esc to interrupt/.test(line));
  const idle = box && lower === upper + 2 && lines[upper + 1] === FREEHAND_IDLE && !active &&
    /^\s+.*\? for shortcuts(?:\s|$)/.test(footer);
  if (turn < 0) return { idle };
  const last = history.findLast((line) => line !== "");
  if (/^ ╰─ ✓ (?:Worked for |Done$)/.test(last)) return { idle, recovered: true };
  const providerError = /^ ╰─ error: (?:[a-z\d.:-]+ answered HTTP [45]\d\d: |could not reach the service: )/i.test(last);
  return { idle, error: providerError ? `${history[turn]}\n${last}` : null };
}

function freehandReports(agent, screen, prior, lead, effects) {
  const view = freehandScreen(screen);
  const label = `${agent.name} (${short(agent.window_id)})`;
  const sessionId = agent.agent_session_id || null;
  const old = prior?.sessionId === sessionId ? prior : {};
  let error = view.recovered ? null : old.error ?? null;
  if (view.error && view.error !== error) {
    effects.push({ kind: "mail", to: lead, text: `crew-watch: the last Freehand turn in ${label} ended on an API error.` });
    error = view.error;
  }
  const unread = agent.unread > 0;
  const eligible = unread && view.idle && FREEHAND_AT_REST.has(agent.state) && agent.ready && !agent.focused &&
    !agent.draft_held && !agent.queued && !agent.needs_you && !agent.blocked_by && !agent.subagents;
  let reported = unread && !!old.reported;
  if (eligible && old.eligible && !reported) {
    const count = agent.unread;
    effects.push({ kind: "mail", to: lead, text: `crew-watch: ${label} is at rest with ${count} unread message${count === 1 ? "" : "s"}.` });
    reported = true;
  }
  return { sessionId, error, eligible: !!eligible, reported };
}

// Requests to the reviewer panes (names or ids) that name a ticket and ask (verify, review, verdict, plan #N):
// mail, and prompts in their agent logs (`ask-agent`). Mail from `self`, the pane of the watch, is never one.
// Status words that look like an ask: pane names (ux-review-2) and a verify run ("verify green", "run verify").
const NOT_ASKS = /[\w-]+-review[\w-]*|\brun verify\b|\bverify (green|passed|running)\b/gi;
// A report is never a request (#484): a report of the watch, a landing report, a hand-over.
const REPORT = /^crew-watch:|\bauto-merge[ =]on\b|^[^:]+: hand-over\b/i;
const isRequest = (text) => !REPORT.test(text) && NAMES_TICKET.test(text) && ASKS.test(text.replace(NOT_ASKS, ""));

// A mail answers the receiver when the receiver's last request to the sender (a reviewer) came before it and
// the sender has not mailed back since: then it is an answer, not a new request.
const answersAsk = (m, mail) => {
  const ask = mail.findLast((r) => r.from === m.to && r.to === m.from && r.sent_at < m.sent_at && isRequest(r.text));
  return !!ask && !mail.some((r) => r.from === m.from && r.to === m.to && r.sent_at > ask.sent_at && r.sent_at < m.sent_at);
};

// A mail request is answered by mail back from the reviewer, a prompt by the end of a turn in the reviewer's pane.
// Both are looked for in what is there now, so a request whose own entry has left the ring is answered too.
export const isAnswered = (request, mail, logs) =>
  request.key.startsWith("mail:")
    ? mail.some((r) => r.from === request.pane && r.to === request.fromPane && ms(r.sent_at) > request.at)
    : (logs[request.pane] ?? []).some((t) => t.kind === "turn_end" && ms(t.at) > request.at);

export function reviewRequests(reviewers, agents, mail, logs, self) {
  const panes = new Map(
    agents
      .filter((a) => reviewers.some((r) => r === a.name || (r.length >= 8 && a.window_id.startsWith(r))))
      .map((a) => [a.window_id, a.name]),
  );
  const mailed = mail
    .filter((m) => m.from !== self && panes.has(m.to) && isRequest(m.text) && !(panes.has(m.from) && answersAsk(m, mail)))
    .map((m) => ({
      key: `mail:${m.id}`,
      pane: m.to,
      name: panes.get(m.to),
      text: m.text,
      at: ms(m.sent_at),
      from: m.from_label,
      fromPane: m.from,
    }));
  const asked = [...panes].flatMap(([pane, name]) =>
    (logs[pane] ?? [])
      .filter((e) => e.kind === "prompt" && isRequest(e.text))
      .map((e) => ({ key: `prompt:${pane}:${e.seq}`, pane, name, text: e.text, at: ms(e.at), from: null, fromPane: null })),
  );
  return [...mailed, ...asked].map((r) => ({ ...r, answered: isAnswered(r, mail, logs) }));
}

// Decide review reports independently of the composer, unread mail and context reports.
function reviewReports(memory, facts, agents, now, effects) {
  const { reviewers, mail, logs, self, lead, planner } = facts;
  const reported = new Set(memory.reported);
  const live = new Map(agents.map((a) => [a.window_id, a]));
  const blocked = (pane) => live.get(pane)?.state === "needs_input";
  const blockedReported = new Set(memory.blockedReported.filter(blocked));
  const pending = Object.fromEntries(Object.entries(memory.pending).filter(([, r]) => live.has(r.pane)));
  for (const r of reviewRequests(reviewers, agents, mail, logs, self)) {
    if (r.answered || reported.has(r.key)) delete pending[r.key];
    else pending[r.key] = r;
  }

  const eligible = [];
  for (const r of Object.values(pending)) {
    if (isAnswered(r, mail, logs)) delete pending[r.key];
    else if (now - r.at >= REVIEW_WAIT_MS) eligible.push(r);
  }
  const markReported = (r) => {
    reported.add(r.key);
    delete pending[r.key];
  };

  if (!memory.started && eligible.length) {
    const count = eligible.length;
    const panes = new Set(eligible.map((r) => r.pane)).size;
    const text = `crew-watch: ${count} old review request${count === 1 ? "" : "s"} for ${panes} pane${panes === 1 ? "" : "s"} at startup. These requests will not be repeated.`;
    effects.push({ kind: "mail", to: lead, text });
    eligible.forEach(markReported);
  } else {
    const waiting = new Map();
    for (const r of eligible) {
      if (blocked(r.pane)) {
        if (!blockedReported.has(r.pane)) {
          const requests = waiting.get(r.pane) ?? [];
          requests.push(r);
          waiting.set(r.pane, requests);
        }
        continue;
      }
      const from = r.from ? ` from ${r.from}` : "";
      const text = `crew-watch: ${r.name} has not answered for ${Math.floor((now - r.at) / 60_000)} min a request${from}: "${r.text.slice(0, 100)}"`;
      effects.push({ kind: "mail", to: lead, text }, { kind: "mail", to: planner, text });
      markReported(r);
    }
    for (const [pane, requests] of waiting) {
      const count = requests.length;
      const text = `crew-watch: ${live.get(pane).name} (${short(pane)}) waits for input with ${count} unanswered review request${count === 1 ? "" : "s"}.`;
      effects.push({ kind: "mail", to: lead, text });
      blockedReported.add(pane);
      requests.forEach(markReported);
    }
  }
  return { pending, reported: [...reported], blockedReported: [...blockedReported] };
}

const contextPercent = (agent) =>
  agent.context?.percent ?? (agent.context?.tokens ? (agent.context.tokens * 100) / WINDOW_TOKENS : 0);

const wakeLine = (session, agent) =>
  `You have ${agent.unread} unread tuios message${agent.unread === 1 ? "" : "s"}. ` +
  `Read them: tuios read-agent-messages -s ${session} -w ${short(agent.window_id)} --unread`;

// One pass. facts: { session, self, lead, planner, reviewers, agents, screens, mail, logs }.
// Effects: { kind: "queue", pane, text } | { kind: "mail", to, text }. The watch never sends a draft.
export function tick(memory, facts, now) {
  const { session, self, lead, screens, freehandPanes = [] } = facts;
  const agents = facts.agents.filter((a) => a.window_id !== self);
  const effects = [];
  const freehand = {};
  const woken = {};
  const waiting = {};
  const focused = {};
  const drafts = {};
  const persons = {};

  for (const a of agents) {
    const id = a.window_id;
    if (isFreehandPane(a, freehandPanes)) {
      freehand[id] = freehandReports(a, screens[id], memory.freehand[id], lead, effects);
      continue;
    }
    const atRest = AT_REST.has(a.state);
    const typable = atRest && !a.focused;
    if (a.unread > 0) woken[id] = memory.woken[id] ?? 0;
    const draft = atRest && a.harness_id === "claude-code" ? draftOf(screens[id]) : null;
    // Drafts are compared with no white space: a pane of another width breaks the text at other places.
    const key = draft === null ? null : draft.replace(/ /g, "");
    // A focus is kept until the box is read at rest once, so a draft typed into a busy pane is the person's too.
    if (a.focused || (memory.focused[id] && key === null)) focused[id] = true;
    // A draft seen while its pane has the focus, or had it since the box was last read, is the person's: no report.
    // It stays the person's through turns and busy scans, until the box shows another text.
    let person = memory.persons[id];
    if (key !== null && key !== person) person = undefined;
    // At the first scan after a start, the watch knows no focus: every draft it sees then is the person's.
    if (key && (a.focused || memory.focused[id] || !memory.started)) person = key;
    if (person !== undefined) persons[id] = person;
    if (key) {
      const held = memory.drafts[id];
      const same = held && held.text === key && held.seq === a.completion_seq;
      if (key === person) continue;
      if (same && typable && !held.reported) {
        const text = `crew-watch: a draft waits unsent in ${a.name} (${short(id)}): "${draft.slice(0, 80)}"`;
        effects.push({ kind: "mail", to: lead, text });
        drafts[id] = { ...held, reported: true };
      } else drafts[id] = same ? held : { text: key, seq: a.completion_seq, reported: !!(held?.text === key && held.reported) };
      continue;
    }
    // Only a box read empty takes the wake line: in a box the watch cannot read, the person may have typed.
    if (!typable || draft !== "" || a.unread <= (woken[id] ?? 0)) continue;
    // tuios wakes a pane itself once; crew-watch wakes it when the mail is still unread a scan later.
    if (memory.waiting[id] && !a.queued) {
      effects.push({ kind: "queue", pane: id, text: wakeLine(session, a) });
      woken[id] = a.unread;
    } else waiting[id] = true;
  }

  const reviews = reviewReports(memory, facts, agents, now, effects);

  const contextReported = new Set(memory.contextReported);
  for (const a of agents) {
    const key = a.agent_session_id || a.window_id;
    const percent = contextPercent(a);
    if (percent < CONTEXT_LIMIT_PERCENT || contextReported.has(key)) continue;
    const text = `crew-watch: ${a.name} (${short(a.window_id)}) is at ${Math.round(percent)}% context. Hand-over is due at ${CONTEXT_LIMIT_PERCENT}%.`;
    effects.push({ kind: "mail", to: lead, text });
    contextReported.add(key);
  }

  return {
    memory: { started: true, freehand, woken, waiting, focused, drafts, persons, ...reviews, contextReported: [...contextReported] },
    effects,
  };
}
