// Calculations for `scripts/agents/crew-watch` (#473): facts and memory in, effects and memory out.
// No processes, no clock: the time comes in as `now` (ms). Rules and their tables: plans/473.md.

export const REVIEW_WAIT_MS = 15 * 60_000;
export const CONTEXT_LIMIT_PERCENT = 30;
const WINDOW_TOKENS = 1_000_000;
const AT_REST = new Set(["idle", "done"]);
const NAMES_TICKET = /#\d+|wip\/\d+|plans\/\d+/;
const ASKS = /\b(verify|review|verdict)\b|\bplan #\d+/i;
const RULE_LINE = /^─{10,}$/;
// eslint-disable-next-line no-control-regex
const COLOUR = /\x1b\[[0-9;]*m/g;

export const emptyMemory = () => ({ woken: {}, waiting: {}, focused: {}, drafts: {}, pending: {}, reported: [], contextReported: [] });

const plain = (line) => line.replace(COLOUR, "").trimEnd();
const short = (id) => id.slice(0, 8);
const ms = (ns) => ns / 1e6;

// The text typed in Claude Code's prompt box, "" for an empty box, null when the screen shows no box
// or the box shows a grey suggestion (it starts with a colour code).
export function draftOf(screen) {
  const lines = (screen ?? "").split("\n");
  const rules = lines.flatMap((line, i) => (RULE_LINE.test(plain(line)) ? [i] : []));
  const top = rules.findLast((i) => plain(lines[i + 1] ?? "").startsWith("❯"));
  if (top === undefined) return null;
  const end = rules.find((i) => i > top) ?? lines.length;
  const first = lines[top + 1].replace(/^.*?❯ ?/, "");
  if (first.startsWith("\x1b[")) return null;
  return [first, ...lines.slice(top + 2, end)].map(plain).join("\n").trim();
}

// A mail is an answer when the last mail between the two panes before it went the other way.
const isAnswer = (m, mail) =>
  mail
    .filter((r) => r.sent_at < m.sent_at && [r.from, r.to].includes(m.from) && [r.from, r.to].includes(m.to))
    .reduce((last, r) => (last && last.sent_at > r.sent_at ? last : r), null)?.from === m.to;

// Requests to the reviewer panes (names or ids) that name a ticket and ask (verify, review, verdict, plan #N):
// mail, and prompts in their agent logs (`ask-agent`). A mail is answered by mail back, a prompt by a turn's end.
const isRequest = (text) => NAMES_TICKET.test(text) && ASKS.test(text);

export function reviewRequests(reviewers, agents, mail, logs) {
  const panes = new Map(
    agents
      .filter((a) => reviewers.some((r) => r === a.name || (r.length >= 8 && a.window_id.startsWith(r))))
      .map((a) => [a.window_id, a.name]),
  );
  const mailed = mail
    .filter((m) => panes.has(m.to) && isRequest(m.text) && !isAnswer(m, mail))
    .map((m) => ({
      key: `mail:${m.id}`,
      pane: m.to,
      name: panes.get(m.to),
      text: m.text,
      at: ms(m.sent_at),
      from: m.from_label,
      answered: mail.some((r) => r.from === m.to && r.to === m.from && r.sent_at > m.sent_at),
    }));
  const asked = [...panes].flatMap(([pane, name]) =>
    (logs[pane] ?? [])
      .filter((e) => e.kind === "prompt" && isRequest(e.text))
      .map((e) => ({
        key: `prompt:${pane}:${e.seq}`,
        pane,
        name,
        text: e.text,
        at: ms(e.at),
        from: null,
        answered: logs[pane].some((t) => t.kind === "turn_end" && t.at > e.at),
      })),
  );
  return [...mailed, ...asked];
}

const contextPercent = (agent) =>
  agent.context?.percent ?? (agent.context?.tokens ? (agent.context.tokens * 100) / WINDOW_TOKENS : 0);

const wakeLine = (session, agent) =>
  `You have ${agent.unread} unread tuios message${agent.unread === 1 ? "" : "s"}. ` +
  `Read them: tuios read-agent-messages -s ${session} -w ${short(agent.window_id)} --unread`;

// One pass. facts: { session, self, lead, planner, reviewers, agents, screens, mail, logs }.
// Effects: { kind: "queue", pane, text } | { kind: "enter", pane } | { kind: "mail", to, text }.
export function tick(memory, facts, now) {
  const { session, self, lead, planner, screens } = facts;
  const agents = facts.agents.filter((a) => a.window_id !== self);
  const effects = [];
  const woken = {};
  const waiting = {};
  const focused = {};
  const drafts = {};

  for (const a of agents) {
    const id = a.window_id;
    if (a.focused) focused[id] = true;
    const atRest = AT_REST.has(a.state);
    const typable = atRest && !a.focused;
    if (a.unread > 0) woken[id] = memory.woken[id] ?? 0;
    const draft = atRest && a.harness_id === "claude-code" ? draftOf(screens[id]) : null;
    if (draft) {
      const held = memory.drafts[id];
      const same = held && held.text === draft && held.seq === a.completion_seq;
      // A draft first seen while its pane had the focus, now or a scan before, is the person's: never sent.
      if (same && typable && !held.person) effects.push({ kind: "enter", pane: id });
      else drafts[id] = same ? held : { text: draft, seq: a.completion_seq, person: !!(a.focused || memory.focused[id]) };
      continue;
    }
    if (!typable || a.unread <= (woken[id] ?? 0)) continue;
    // tuios wakes a pane itself once; crew-watch wakes it when the mail is still unread a scan later.
    if (memory.waiting[id] && !a.queued) {
      effects.push({ kind: "queue", pane: id, text: wakeLine(session, a) });
      woken[id] = a.unread;
    } else waiting[id] = true;
  }

  const reported = new Set(memory.reported);
  const live = new Set(agents.map((a) => a.window_id));
  const pending = Object.fromEntries(Object.entries(memory.pending).filter(([, r]) => live.has(r.pane)));
  for (const r of reviewRequests(facts.reviewers, agents, facts.mail, facts.logs)) {
    if (r.answered || reported.has(r.key)) delete pending[r.key];
    else pending[r.key] = r;
  }
  for (const r of Object.values(pending)) {
    if (now - r.at < REVIEW_WAIT_MS) continue;
    const from = r.from ? ` from ${r.from}` : "";
    const text = `crew-watch: ${r.name} has not answered for ${Math.floor((now - r.at) / 60_000)} min a request${from}: "${r.text.slice(0, 100)}"`;
    effects.push({ kind: "mail", to: lead, text }, { kind: "mail", to: planner, text });
    reported.add(r.key);
    delete pending[r.key];
  }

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
    memory: { woken, waiting, focused, drafts, pending, reported: [...reported], contextReported: [...contextReported] },
    effects,
  };
}
