// The trace (#506): what a client of the engine sees, as lines of a log file. Calculations only:
// trace-run.mjs feeds the events and does the acts. The rows are those of docs/history/process/plans/506.md, part 2.
import { posix, win32 } from "node:path";

/** The first line of each file: what the trace cannot see. */
export const NOTE =
  "note this trace is a client of the engine. It sees changes of state, not the commands or refusals of other clients, not each frame (about 11 ms merge). No Mixer bytes: they come with #510";

/** `<data folder of the app>/traces`, as the shell finds its data folder (`shell/src/main.rs`). */
export function traceFolder(env, platform, home) {
  const path = platform === "win32" ? win32 : posix;
  if (env.BOSSYLIGHTS_DATA_DIR) return path.join(env.BOSSYLIGHTS_DATA_DIR, "traces");
  const data =
    platform === "darwin" ? path.join(home, "Library", "Application Support")
    : platform === "win32" ? env.APPDATA ?? path.join(home, "AppData", "Roaming")
    : env.XDG_DATA_HOME ?? path.join(home, ".local", "share");
  return path.join(data, "app.bossylights.desk", "traces");
}

const two = (n) => String(n).padStart(2, "0");
const local = (date, east) => new Date(date.getTime() + east * 60_000);

/** The time of a line, `hh:mm:ss.mmm`, at `east` minutes east of UTC. */
export function stamp(date, east) {
  const t = local(date, east);
  return `${two(t.getUTCHours())}:${two(t.getUTCMinutes())}:${two(t.getUTCSeconds())}.${String(t.getUTCMilliseconds()).padStart(3, "0")}`;
}

/** The name of the file of a session that starts at `date`. */
export function fileName(date, east) {
  const t = local(date, east);
  return `trace-${t.getUTCFullYear()}-${two(t.getUTCMonth() + 1)}-${two(t.getUTCDate())}_${two(t.getUTCHours())}-${two(t.getUTCMinutes())}-${two(t.getUTCSeconds())}.log`;
}

/** `+01:00` for 60 minutes east of UTC. */
export function utcOffset(east) {
  const size = Math.abs(east);
  return `${east < 0 ? "-" : "+"}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

/** The session before the first event. */
export const begin = (engine, utc) => ({ name: "connecting", engine, utc, last: null });

/** A wire value as one word: `Running`, `Reconnecting(failures=2)`, `Ddp(address=…,color=Rgb)`. */
function word(value) {
  if (value === null || typeof value !== "object") return String(value);
  const keys = Object.keys(value);
  if (keys.length === 1 && /^[A-Z]/.test(keys[0])) return `${keys[0]}(${word(value[keys[0]])})`;
  return keys.map((key) => `${key}=${word(value[key])}`).join(",");
}

const quote = (text) => JSON.stringify(text);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The plays after a `Changed`, which has the new and other ones, and the slots with no play now. */
const playsAfter = (plays, { changed, ended } = { changed: [], ended: [] }) =>
  [...plays.filter(({ play }) => !ended.includes(play.slot) && !changed.some((each) => each.play.slot === play.slot)), ...changed].sort((a, b) => a.play.slot - b.play.slot);

/** What the trace keeps of a picture. */
const view = (m, last) => ({
  frame: m.state.frame,
  blackout: m.state.blackout,
  latch: m.state.blackout_hold,
  master: m.state.master,
  plays: m.channels ? playsAfter(last.plays, m.plays) : m.state.plays,
  outputs: m.state.outputs,
  project: m.project.outputs,
  patch: m.patch ?? last.patch,
  groups: m.groups ?? last.groups,
  cues: m.cues ?? last.cues,
  show: m.show,
});

// Nothing yet: a picture against it lists all that is there. Blackout, latch, master and show
// are always listed.
const NOTHING = { frame: null, blackout: null, latch: null, master: null, plays: [], outputs: [], project: [], patch: [], groups: [], cues: [], show: null };

/** Rows of `before` and `after` by key, in table order: new, gone, then changed. */
function rows(before, after, key, added, removed, changed) {
  const old = new Map(before.map((item) => [key(item), item]));
  const now = new Map(after.map((item) => [key(item), item]));
  return [
    ...[...now].filter(([k]) => !old.has(k)).map(([k, item]) => added(k, item)),
    ...[...old].filter(([k]) => !now.has(k)).map(([k, item]) => removed(k, item)),
    ...[...now].filter(([k, item]) => old.has(k) && changed(k, old.get(k), item) !== null).map(([k, item]) => changed(k, old.get(k), item)),
  ];
}

const playId = (p) => `${p.play.slot}.${p.play.generation}`;
const plays = (a, b) => rows(a, b, playId,
  (k, p) => `play ${k} started look=${p.stack} priority=${p.priority} waits=${p.waits}`,
  (k, p) => `play ${k} ended look=${p.stack}`,
  (k, p, q) => (p.waits === q.waits ? null : `play ${k} waits=${q.waits} look=${q.stack}`));

const patch = (a, b) => rows(a, b, (f) => f.fixture,
  (k, f) => `patch ${k} added name=${quote(f.name)} at=u${f.universe}/${f.address}`,
  (k, f) => `patch ${k} removed name=${quote(f.name)}`,
  (k, f, g) => (f.name === g.name && f.universe === g.universe && f.address === g.address ? null : `patch ${k} name=${quote(g.name)} at=u${g.universe}/${g.address}`));

const looks = (a, b) => rows(a, b, (l) => l.stack,
  (k, l) => `look ${k} saved name=${quote(l.name)}`,
  (k, l) => `look ${k} removed name=${quote(l.name)}`,
  (k, l, m) => (same(l, m) ? null : `look ${k} changed name=${quote(m.name)}`));

const covers = (o) => (o.Kind ?? o.Attached).universes;
const kind = (o) => ("Kind" in o ? word(o.Kind.kind) : "Attached");
// `Reconnecting` counts its failures in each frame: only a new name of the status is a line.
const named = (status) => (typeof status === "string" ? status : Object.keys(status)[0]);
const counters = (s) => `accepted=${s.counters.accepted} dropped=${s.counters.dropped} failed=${s.counters.failed}`;

function outputs(a, b) {
  const lines = [];
  // The arrays count slots from 0; a client counts outputs from 1 (`engine-core/src/api.rs`).
  for (let slot = 0; slot < Math.max(a.project.length, b.project.length, a.outputs.length, b.outputs.length); slot++) {
    const n = slot + 1;
    const [p0, p1, s0, s1] = [a.project[slot] ?? null, b.project[slot] ?? null, a.outputs[slot] ?? null, b.outputs[slot] ?? null];
    const universes = p1 ? covers(p1).join(",") : "";
    if (!p0 && p1) lines.push(`output ${n} added kind=${kind(p1)} universes=${universes}`);
    if (p0 && !p1) lines.push(`output ${n} gone`);
    if (p0 && p1 && !same(p0, p1)) lines.push(`output ${n} set kind=${kind(p1)} universes=${universes}`);
    if (s1 && (!s0 || named(s0.status) !== named(s1.status) || s0.rate !== s1.rate)) lines.push(`output ${n} status=${word(s1.status)} rate=${s1.rate} ${counters(s1)}`);
    if (s0 && !s1 && p1) lines.push(`output ${n} status=none`);
  }
  return lines;
}

/** Changed held levels, one line for each universe, addresses rising. */
function held(channels) {
  const universes = new Map();
  for (const c of [...channels].sort((x, y) => x.universe - y.universe || x.address - y.address)) {
    universes.set(c.universe, [...(universes.get(c.universe) ?? []), `${c.address}=${c.value}`]);
  }
  return [...universes].map(([u, levels]) => `held u${u} ${levels.join(" ")}`);
}

/** The held levels of a picture that are not 0. */
const levels = (universes) =>
  universes.flatMap((row, u) => row.flatMap((value, a) => (value === 0 ? [] : [{ universe: u + 1, address: a + 1, value }])));

const colour = (c) => (c ? `${c.red},${c.green},${c.blue}` : "-");
const lights = (list) => list.map((l) => `light ${l.light} intensity=${l.intensity ?? "-"} colour=${colour(l.colour)}`);

/** The lines of rows P to D, from `a` to `b`. */
const changes = (a, b, channels, held_lights) => [
  ...plays(a.plays, b.plays),
  ...(a.blackout === b.blackout ? [] : [`blackout ${b.blackout ? "on" : "off"}`]),
  ...(same(a.latch, b.latch) ? [] : [`latch ${b.latch.latched ? "on" : "off"} holders=${b.latch.holders}`]),
  ...(a.master === b.master ? [] : [`master ${b.master}`]),
  ...patch(a.patch, b.patch),
  ...looks(a.cues, b.cues),
  ...(same(a.groups, b.groups) ? [] : [`groups ${b.groups.length} names=${b.groups.map((g) => quote(g.name)).join(",")}`]),
  ...(same(a.show, b.show) ? [] : [`show ${word(b.show)}`]),
  ...outputs(a, b),
  ...held(channels),
  ...lights(held_lights),
];

/** Row Z: the counters of each output, at the end. */
const totals = (last) =>
  last.outputs.flatMap((s, slot) => (s ? [`output ${slot + 1} total ${counters(s)} off_beat=${s.counters.off_beat}`] : []));

/** A message between the MIDI controller and the engine: `dmx` is the first engine frame that has the command. */
function midi(event) {
  const bytes = (message) => message.map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (event.MidiIn) {
    const { message, control, commands, frame } = event.MidiIn;
    return `midi in ${bytes(message)} control=${quote(control)} command=${commands.map(word).join(",") || "-"} dmx=${frame ?? "-"}`;
  }
  if (event.MidiOut) return `midi out ${bytes(event.MidiOut.message)} control=${quote(event.MidiOut.control)}`;
  return `midi missed=${event.MidiMissed} messages`;
}

/**
 * One step of the session: the state and an event in, the next state, the lines to write and
 * the act out. An event is `"open"`, a message of the engine, `"close"`, `"deadline"` (10 s after the
 * start) or `"stop"`.
 * The act is `"subscribe"`, `{ exit }` or null.
 */
export function step(state, event, time) {
  const line = (text) => `${time} frame=${state.last?.frame ?? "-"} ${text}`;
  const stay = { state, lines: [], act: null };
  const end = (text, exit) => ({
    state: { ...state, name: "ended" },
    lines: [...(state.name === "tracing" ? totals(state.last) : []), `end ${text}`].map(line),
    act: { exit },
  });
  const known = state.name === "waiting" || state.name === "tracing";
  if (state.name === "ended") return stay;
  if (event === "stop") return end("stopped", 0);
  if (event === "close") return end(known ? "engine closed" : `no engine at ${state.engine}`, 1);
  if (event === "deadline") return state.name === "connecting" ? end(`no engine at ${state.engine}`, 1) : stay;
  if (event === "open") return state.name === "connecting" ? { state: { ...state, name: "waiting" }, lines: [], act: "subscribe" } : stay;
  if (event?.Picture && known) {
    const last = view(event.Picture, NOTHING);
    const at = (text) => `${time} frame=${last.frame} ${text}`;
    const lines = [`start engine=${state.engine} utc=${state.utc}`, ...changes(NOTHING, last, levels(event.Picture.universes), event.Picture.lights)];
    return { state: { ...state, name: "tracing", last }, lines: lines.map(at), act: null };
  }
  if (event?.Changed && state.name === "tracing") {
    const last = view(event.Changed, state.last);
    const at = (text) => `${time} frame=${last.frame} ${text}`;
    return { state: { ...state, last }, lines: changes(state.last, last, event.Changed.channels, event.Changed.lights).map(at), act: null };
  }
  if ((event?.MidiIn || event?.MidiOut || event?.MidiMissed) && state.name === "tracing") return { state, lines: [line(midi(event))], act: null };
  return stay;
}
