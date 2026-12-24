// The data and the calculations of the Engine view. No clock, no page, no random source:
// the same faults and the same rules always give the same findings.
//
//   recording   what the engine writes: one small record for each piece of work of a part
//   config      rules and views, as text
//   project()   recording + rules -> findings -> incidents (cause, what it reaches)
(() => {
  const FRAME = 1000 / 44; // ms, one engine frame
  const READING = 100; // ms, one reading of the projection
  const KEEP = 6000; // readings in memory: 10 minutes
  const RECORD_BYTES = 24; // time 8, part 2, kind 2, value 4, cause 8
  const BEAT = 60000 / 126;
  const STATE = { ok: 0, waiting: 1, lost: 2, held: 3, idle: 4 };

  // id, name, column, kind, what the engine measures there (the first one is drawn), need of the show
  const PARTS = [
    ["eng", "Engine", 0, "engine", "time state", "needed"],
    ["page", "Desk window", 0, "input", "time"],
    ["apc", "APC mini mk2", 0, "input", "state", "optional"],
    ["vdj", "VirtualDJ", 0, "input", "gap state", "optional"],
    ["aud", "Audio input", 0, "input", "gap", "optional"],
    ["press", "Presses", 1, "read", "time state"],
    ["tempo", "Tempo", 1, "read", "jitter state"],
    ["head", "Playhead", 1, "read", "time state"],
    ["prog", "Programmer", 2, "play", "control"],
    ["chorus", "Chorus", 2, "play", "time control state"],
    ["verse", "Verse", 2, "play", "time control state"],
    ["pulse", "Strobe pulse", 2, "play", "jitter control state"],
    ["song", "Purple Hat", 2, "play", "time control state"],
    ["mix", "Engine frame", 3, "frame", "time state"],
    ["usb", "DMX USB Pro", 4, "output", "time missed state", "needed"],
    ["ddp", "DDP strips", 4, "output", "time missed state", "needed"],
    ["file", "Show file", 4, "desk", "time"],
    ["pic", "Desk picture", 4, "desk", "gap"],
    ["led", "APC lamps", 4, "desk", "time state"],
    ["mover", "Mover", 5, "light", "flips state"],
    ["ball", "Ball", 5, "light", "flips state"],
    ["uv", "UV wash", 5, "light", "state"],
    ["strobe", "Strobe", 5, "light", "jitter state"],
    ["matrix", "LED Matrix", 5, "light", "state"],
    ["strip", "Strips", 5, "light", "state"],
  ].map(([id, name, col, kind, metrics, need], at) => ({ id, name, col, kind, metrics: metrics.split(" "), need, at }));
  const PART = Object.fromEntries(PARTS.map((p) => [p.id, p]));
  const COLUMNS = ["Comes in", "Reads", "Plays", "Frame", "Goes out", "Lights"];
  const DMX = ["mover", "ball", "uv", "strobe", "matrix"];
  const LIGHTS = [...DMX, "strip"];
  const PLAYS = ["prog", "chorus", "verse", "pulse", "song"];
  const LAYER = { prog: "manual", chorus: "show", verse: "show", pulse: "show", song: "autopilot" };

  const EDGES = [
    ..."page>press apc>press vdj>tempo vdj>head aud>tempo press>prog press>chorus press>verse press>pulse press>file tempo>pulse head>song prog>mix chorus>mix verse>mix pulse>mix song>mix mix>usb mix>ddp mix>pic mix>led page>pic".split(" "),
    ...DMX.map((l) => `usb>${l}`), "ddp>strip",
    // The engine program carries all of these. The view draws these lines only when they matter.
    ..."eng>press eng>tempo eng>head eng>mix eng>pic".split(" "),
  ].map((e) => { const [from, to] = e.split(">"); return { id: e, from, to, base: from === "eng" }; });

  const below = {}, above = {};
  for (const p of PARTS) { below[p.id] = new Set(); above[p.id] = new Set(); }
  const walk = (from, at) => { for (const e of EDGES) if (e.from === at && !below[from].has(e.to)) { below[from].add(e.to); above[e.to].add(from); walk(from, e.to); } };
  for (const p of PARTS) walk(p.id, p.id);

  // A fixed number from 0 to 1 for two whole numbers: the only "noise" of the simulation.
  const noise = (a, b) => {
    let x = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
    x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15;
    return (x >>> 0) / 4294967296;
  };

  // ---- the simulated engine -------------------------------------------------------------

  const FAULTS = [
    ["usb", "Pull the DMX cable", "Plug the DMX cable in"],
    ["busy", "Load the computer", "Free the computer"],
    ["audio", "Break the audio", "Repair the audio"],
    ["fight", "Start Verse over Chorus", "Stop Verse"],
    ["hold", "Hold the Strobe by hand", "Release the Strobe"],
    ["vdj", "Close VirtualDJ", "Open VirtualDJ"],
    ["page", "Slow the desk window", "Free the desk window"],
    ["apc", "Unplug the APC", "Plug the APC in"],
    ["restart", "Restart the engine", null],
  ].map(([id, on, off]) => ({ id, on, off }));
  const RESTART = { engine: 1200, frame: 1500, ddp: 1800, usb: 2300, end: 2400 };

  function makeEngine() {
    const store = {};
    for (const p of PARTS) { store[p.id] = {}; for (const m of p.metrics) store[p.id][m] = new Float32Array(KEEP).fill(NaN); store[p.id].who = new Uint8Array(KEEP); }
    return { store, faults: [], presses: [], frame: 0, reading: -1, records: 0, usual: new Map() };
  }

  const active = (engine, id, t) => engine.faults.find((f) => f.id === id && f.from <= t && t < f.to);

  /** Switches a fault at the time `t`. A restart ends by itself. */
  function turn(engine, id, t) {
    const now = active(engine, id, t);
    if (now) now.to = t;
    else engine.faults.push({ id, from: t, to: id === "restart" ? t + RESTART.end : Infinity });
  }

  const WORST = new Set(["time", "gap", "jitter"]), SUM = new Set(["missed", "flips"]);
  function put(engine, part, metric, value) {
    const slot = engine.store[part][metric], at = engine.reading % KEEP, old = slot[at];
    engine.records++;
    slot[at] = Number.isNaN(old) ? value : WORST.has(metric) ? Math.max(old, value) : SUM.has(metric) ? old + value : metric === "state" ? (value === STATE.idle ? value : Math.max(old === STATE.idle ? 0 : old, value)) : value;
  }

  const pressAt = (k) => k * 1700 + noise(k, 11) * 900;

  /** Runs one engine frame and writes its records. */
  function step(engine) {
    const f = engine.frame++, t = f * FRAME, b = Math.floor(t / READING), n = (k) => noise(f, k);
    if (b !== engine.reading) {
      engine.reading = b;
      for (const p of PARTS) { for (const m of p.metrics) engine.store[p.id][m][b % KEEP] = m === "state" || m === "missed" || m === "flips" ? 0 : NaN; engine.store[p.id].who[b % KEEP] = 0; }
    }
    const on = (id) => active(engine, id, t), set = (p, m, v) => put(engine, p, m, v);
    const again = on("restart"), since = again ? t - again.from : Infinity;
    const down = since < RESTART.engine, noFrame = since < RESTART.frame;
    const usbGone = !!on("usb"), usbOff = usbGone || since < RESTART.usb, ddpOff = since < RESTART.ddp;

    // The computer wakes the engine late in bursts, as another program takes its turn.
    const late = on("busy") && noise(Math.floor(t / 380), 7) > 0.35 ? 4 + n(1) * 46 : 0.03 + n(1) * 0.09;
    const missed = late > FRAME && n(3) < 0.55 ? Math.floor(late / FRAME) : 0;
    if (down) set("eng", "state", STATE.lost); else set("eng", "time", late);

    const pageMs = on("page") ? 420 + noise(b, 21) * 520 : (6 + n(4) * 5) * (on("busy") ? 2.4 : 1);
    set("page", "time", pageMs);
    if (on("apc")) { set("apc", "state", STATE.lost); set("led", "state", STATE.lost); } else if (f % 6 === 0 && !noFrame) set("led", "time", 0.4 + n(5) * 0.3);
    if (on("vdj")) set("vdj", "state", STATE.lost); else set("vdj", "gap", 10 + n(6) * 4);
    const broken = on("audio") && noise(Math.floor(t / 300), 8) > 0.25;
    set("aud", "gap", broken ? 120 + noise(b, 9) * 700 : 10 + n(9) * 3);

    if (noFrame) { for (const p of ["press", "tempo", "head", "mix"]) set(p, "state", STATE.waiting); }
    else {
      const jitter = on("audio") && t - on("audio").from > 300 ? 14 + noise(Math.floor(t / BEAT), 12) * 60 : 0.8 + n(10) * 1.2;
      set("tempo", "jitter", jitter);
      set("pulse", "jitter", jitter * (0.94 + n(13) * 0.06));
      if (on("vdj")) { set("head", "state", STATE.waiting); set("song", "state", STATE.waiting); }
      else { set("head", "time", 0.0046 + n(14) * 0.003); set("song", "time", 0.011 + n(15) * 0.005); }
      set("chorus", "time", 0.012 + n(16) * 0.005);
      if (on("fight")) set("verse", "time", 0.012 + n(17) * 0.005); else set("verse", "state", STATE.idle);
      set("mix", "time", 0.18 + n(18) * 0.06 + late);
      if (!usbOff && !on("hold")) set("strobe", "jitter", jitter);
      if (f % 4 === 0) set("pic", "gap", on("page") ? 480 + noise(b, 22) * 900 : 91 + n(19) * 14 + (on("busy") ? late * 1.5 : 0));
    }
    if (f % 880 === 60) set("file", "time", 4 + n(20) * 3);

    if (usbGone) set("usb", "state", STATE.lost); else { set("usb", "time", 0.1 + n(23) * 0.2 + late); set("usb", "missed", usbOff ? 1 : missed); }
    set("ddp", "time", 0.05 + n(24) * 0.08 + late); set("ddp", "missed", ddpOff ? 1 : missed);

    // Who controls each light. Verse and Chorus take the colour from each other with each half beat.
    const half = Math.floor(t / (BEAT / 2)), flip = Math.floor((t - FRAME) / (BEAT / 2)) !== half;
    const who = { mover: [1], ball: [1], uv: [1], strobe: [on("hold") ? 0 : 3], matrix: [4], strip: [4] };
    if (on("fight")) for (const l of ["mover", "ball"]) { who[l] = [1, 2]; if (flip) set(l, "flips", 1); }
    for (const l of LIGHTS) {
      if (!noFrame) for (const w of who[l]) engine.store[l].who[b % KEEP] |= 1 << w;
      if (l === "strip" ? ddpOff || missed > 0 : usbOff || missed > 0) set(l, "state", STATE.held);
    }
    if (!noFrame) {
      if (on("hold")) set("prog", "control", 100);
      set("chorus", "control", on("fight") ? 60 : 100); if (on("fight")) set("verse", "control", 40);
      set("pulse", "control", on("hold") ? 0 : 100); set("song", "control", 100);
    }

    // A press and the times of its way to the light.
    const k = Math.floor(t / 1700);
    for (const i of [k - 1, k]) {
      const at = i >= 0 ? pressAt(i) : -1;
      if (at <= t - FRAME || at > t) continue;
      const from = i % 3 && !on("apc") ? "apc" : "page", wait = t - at + late;
      const press = { at, from, play: i % 4 === 3 ? "prog" : "chorus", stages: noFrame ? null : [0.12 + n(30) * 0.2, wait, 0.18 + n(31) * 0.06, 1 + n(32) * 7 + late * 0.3, 22.7], stops: usbOff ? "usb" : null };
      engine.presses.push(press); if (engine.presses.length > 500) engine.presses.shift();
      if (press.stages) set("press", "time", press.stages[0] + wait);
    }
  }

  const runTo = (engine, t) => { while (engine.frame * FRAME <= t) step(engine); };

  // The colour of a light at a time: a calculation, so the view can show each moment again.
  const hue = (h) => { const c = (k) => { const x = (k + h * 6) % 6; return Math.round(255 * Math.max(0, Math.min(1, x < 3 ? 2 - Math.abs(x - 2) + 0 : 0))); }; return [c(2), c(0), c(4)].map((v) => Math.max(v, 20)); };
  const dim = (rgb, k) => rgb.map((v) => Math.round(v * k));
  function lightAt(engine, id, time) {
    const at = (f) => active(engine, f, time);
    let t = time;
    const gone = id !== "strip" && at("usb"), again = at("restart");
    if (gone) t = gone.from;
    else if (again && time - again.from < (id === "strip" ? RESTART.ddp : RESTART.usb)) t = again.from;
    else if (at("busy")) t -= t % (60 + noise(Math.floor(t / 380), 7) * 160);
    const was = (f) => active(engine, f, Math.max(0, t - (gone || again ? 1 : 0)));
    const beat = Math.floor(t / BEAT), song = was("vdj") ? was("vdj").from : t, bar = Math.floor(song / BEAT / 4);
    const SONG = [[255, 60, 30], [255, 150, 0], [230, 30, 160], [40, 90, 255]];
    if (id === "mover" || id === "ball") {
      if (was("fight") && Math.floor(t / (BEAT / 2)) % 2) return [255, 120, 16];
      return id === "mover" ? dim([24, 190, 220], 0.75 + 0.25 * Math.sin(t / 900)) : dim(hue(0.52 + 0.12 * Math.sin(t / 2600)), 0.9);
    }
    if (id === "uv") return dim([120, 50, 255], 0.65 + 0.3 * Math.sin(t / 1300));
    if (id === "strobe") {
      if (was("hold")) return [255, 236, 200];
      const off = was("audio") ? noise(beat, 12) * 0.45 : 0;
      return dim([255, 250, 240], Math.max(0.05, Math.exp(-Math.max(0, (t / BEAT) % 1 - off) * 5) * ((t / BEAT) % 1 < off ? 0.05 : 1)));
    }
    if (id === "matrix") return SONG[bar % 4];
    return dim(SONG[(bar + 1) % 4], 0.6 + 0.4 * Math.exp(-((song / BEAT) % 1) * 2));
  }

  // ---- the configuration: rules and views as text ---------------------------------------

  const CONFIG = `# A rule gives findings. It never changes the light.
# "usual" is the middle value of the same part in the 2 minutes before.
# "for" is the number of readings. One reading is 0.1 s.

rule Engine starts again  at engine        when state is lost               says "starts again"
rule Not connected        at input output desk  when state is lost          says "not connected"
rule Computer is busy     at engine        when time > 20 x usual for 2     says "the computer is busy"
rule Misses frames        at output        when missed >= 1                 says "misses frames"
rule Slower               at input read frame output desk  when time > 6 x usual for 2  says "slower than usual"
rule Nothing new          at input desk    when gap > 4 x usual for 2       says "nothing new comes"
rule Not steady           at read play light  when jitter > 5 x usual for 3 says "not steady"
rule Waits                at read play frame  when state is waiting for 2   says "waits"
rule Keeps the light      at light         when state is held               says "keeps its last values"
rule Two want one light   at light         when flips >= 1 for 4            says "changes hands"
rule Controls nothing     at play          when control < 1 for 5           says "controls no light"

# A view is one picture of the same data.
view Signal   parts all         lines data     shows measure
view Control  parts play light  lines control  shows control
view Delay    parts all         lines press    shows press
`;
  const METRICS = ["time", "gap", "jitter", "missed", "flips", "control", "state"];
  const KINDS = ["any", ...new Set(PARTS.map((p) => p.kind)), ...PARTS.map((p) => p.id)];
  const RULE = /^rule\s+(.+?)\s+at\s+([a-z ]+?)\s+when\s+([a-z]+)\s+(>=|<=|>|<|is)\s+([\d.]+|[a-z]+)(\s+x\s+usual)?(?:\s+for\s+(\d+))?\s+says\s+"([^"]+)"$/;
  const VIEW = /^view\s+(.+?)\s+parts\s+([a-z ]+?)\s+lines\s+(data|control|press)\s+shows\s+(measure|control|press)$/;

  function parse(text) {
    const rules = [], views = [], errors = [];
    text.split("\n").forEach((raw, i) => {
      const line = raw.trim(), bad = (why) => errors.push({ line: i + 1, why });
      if (!line || line.startsWith("#")) return;
      const r = RULE.exec(line), v = VIEW.exec(line);
      if (r) {
        const [, name, at, metric, op, value, rel, count, says] = r, where = at.split(/\s+/);
        const wrong = where.find((w) => !KINDS.includes(w));
        if (wrong) return bad(`There is no part or kind "${wrong}".`);
        if (!METRICS.includes(metric)) return bad(`The engine does not measure "${metric}".`);
        const limit = metric === "state" ? STATE[value] : Number(value);
        if (limit === undefined || Number.isNaN(limit)) return bad(`"${value}" is no value of ${metric}.`);
        const parts = PARTS.filter((p) => p.metrics.includes(metric) && where.some((w) => w === "any" || w === p.kind || w === p.id));
        if (!parts.length) return bad(`No part at "${at}" has ${metric}.`);
        rules.push({ line: i + 1, name, metric, op: metric === "state" ? "is" : op, limit, rel: !!rel, count: Number(count || 1), says, parts });
      } else if (v) {
        const where = v[2].split(/\s+/), wrong = where.find((w) => w !== "all" && !KINDS.includes(w));
        if (wrong) return bad(`There is no part or kind "${wrong}".`);
        views.push({ name: v[1], parts: new Set(PARTS.filter((p) => where.includes("all") || where.includes(p.kind) || where.includes(p.id)).map((p) => p.id)), lines: v[3], shows: v[4] });
      } else bad(line.startsWith("rule") ? 'A rule is: rule NAME at PARTS when MEASURE > NUMBER says "TEXT"' : line.startsWith("view") ? "A view is: view NAME parts PARTS lines data shows measure" : "A line starts with rule, view or #.");
    });
    if (!views.length) errors.push({ line: 0, why: "There is no view, so the default view shows." });
    return { rules, views: views.length ? views : [{ name: "Signal", parts: new Set(PARTS.map((p) => p.id)), lines: "data", shows: "measure" }], errors };
  }

  // ---- the projection ------------------------------------------------------------------

  const SPARSE = new Set(["press", "file", "led"]);
  /** The middle value of a part in the 2 minutes before the reading `b`, kept for each second. */
  function usual(engine, part, metric, b) {
    const second = Math.floor(b / 10), key = `${part} ${metric} ${second}`, known = engine.usual.get(key);
    if (known !== undefined) return known;
    const slot = engine.store[part][metric], values = [], stride = SPARSE.has(part) ? 1 : 5;
    for (let i = Math.max(0, second * 10 - 1200, engine.reading - KEEP + 10); i < second * 10; i += stride) { const v = slot[i % KEEP]; if (!Number.isNaN(v)) values.push(v); }
    values.sort((x, y) => x - y);
    const middle = values.length < 5 ? NaN : values[values.length >> 1];
    if (engine.usual.size > 40000) engine.usual.clear();
    engine.usual.set(key, middle);
    return middle;
  }

  const OPS = { ">": (a, b) => a > b, ">=": (a, b) => a >= b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, is: (a, b) => a === b };
  const QUIET = 6; // readings without the fault that end a finding

  function findings(engine, rules, from, to) {
    const all = [];
    for (const rule of rules) for (const part of rule.parts) {
      const slot = engine.store[part.id][rule.metric], test = OPS[rule.op];
      let run = null, quiet = 0;
      const end = (open) => { if (run && run.count >= rule.count) all.push({ ...run, open }); run = null; quiet = 0; };
      for (let b = from; b <= to; b++) {
        const v = slot[b % KEEP];
        // The usual value stays as it was while a finding is open, so a long fault never becomes normal.
        const base = rule.rel ? (run ? run.base : usual(engine, part.id, rule.metric, b)) : 1;
        if (!Number.isNaN(v) && !Number.isNaN(base) && test(v, rule.limit * base)) {
          if (!run) run = { rule, part: part.id, start: b, end: b, count: 0, worst: v, base: rule.rel ? base : null, who: 0 };
          run.end = b; run.count++; run.worst = rule.op.startsWith("<") ? Math.min(run.worst, v) : Math.max(run.worst, v); run.who |= engine.store[part.id].who[b % KEEP]; quiet = 0;
        } else if (run && (quiet += Number.isNaN(v) ? 0.25 : 1) > QUIET) end(false);
      }
      end(true);
    }
    return all.sort((x, y) => PART[x.part].col - PART[y.part].col || x.start - y.start || PART[x.part].at - PART[y.part].at || x.rule.line - y.rule.line);
  }

  const levelOf = (parts) => (parts.some((p) => PART[p].kind === "light") ? "light" : parts.some((p) => ["play", "frame"].includes(PART[p].kind)) ? "show" : "desk");

  /** Joins findings to incidents. The cause is the finding with no earlier finding on the way to it. */
  function incidents(found) {
    const list = [];
    const open = (causes, first) => { const one = { causes, first, members: [first] }; list.push(one); return one; };
    for (const f of found) {
      if (f.rule.metric === "flips") { // a conflict: the causes are the parts that had control
        const causes = PLAYS.filter((_, i) => f.who & (1 << i));
        const same = list.find((i) => i.conflict && i.causes.join() === causes.join() && f.start <= i.members[0].end + 10);
        if (same) same.members.push(f); else open(causes, f).conflict = true;
        continue;
      }
      if (f.rule.metric === "control" && f.part !== "prog") { open(["prog"], f).held = true; continue; } // a hand took the light: no part before it is the cause
      let best = null, distance = Infinity;
      for (const i of list) if (!i.conflict && !i.held) for (const m of i.members) {
        const near = m.part === f.part || above[f.part].has(m.part);
        if (!near || f.start < m.start - 4 || f.start > m.end + 12) continue;
        const d = Math.abs(f.start - m.start) * 10 + PART[f.part].col - PART[m.part].col;
        if (d < distance) { distance = d; best = i; }
      }
      if (best) best.members.push(f);
      else open([f.part], f);
    }
    return list.map((i) => {
      const members = i.members, parts = [...new Set(members.map((m) => m.part))], start = Math.min(...members.map((m) => m.start));
      const isOpen = members.some((m) => m.open), all = [...new Set([...i.causes, ...parts])];
      const exposed = new Set(i.conflict || i.held ? [] : i.causes.flatMap((c) => [...below[c]]).filter((p) => !all.includes(p)));
      return { id: `${i.first.rule.name}/${i.first.part}/${start}`, causes: i.causes, conflict: !!i.conflict, held: !!i.held, first: i.first, members, parts: all, exposed, start, end: Math.max(...members.map((m) => m.end)), open: isOpen, level: levelOf(parts) };
    }).sort((x, y) => x.start - y.start || PART[x.first.part].at - PART[y.first.part].at);
  }

  /** What the graph marks at the reading `at`: the parts with a finding, and the lines between them, also through quiet parts. */
  function marks(list, at) {
    const parts = new Map(), lines = new Map(), rank = { desk: 0, show: 1, light: 2 };
    const put = (map, key, value) => { const old = map.get(key); if (!old || rank[value.level] > rank[old.level] || (value.role === "cause" && old.role !== "cause")) map.set(key, value); };
    for (const i of list) {
      const now = i.members.filter((m) => m.start <= at && at <= m.end + 3);
      if (!now.length) continue;
      const hit = new Set([...i.causes, ...now.map((m) => m.part)]);
      for (const c of i.causes) put(parts, c, { role: "cause", level: i.level, says: now.find((m) => m.part === c)?.rule.says ?? (i.held ? "holds the Strobe" : i.conflict ? "wants the same lights" : "") });
      for (const m of now) if (!i.causes.includes(m.part)) put(parts, m.part, { role: "hit", level: i.level, says: m.rule.says });
      for (const p of i.exposed) if (!hit.has(p) && !parts.has(p)) parts.set(p, { role: "exposed", level: i.level });
      for (const p of hit) if (!i.causes.includes(p)) { // the shortest way back to a marked part
        const from = new Map([[p, null]]), queue = [p];
        for (let q = queue.shift(); q; q = queue.shift()) {
          if (q !== p && hit.has(q)) { for (let n = q; from.get(n); n = from.get(n).to) put(lines, from.get(n).id, { level: i.level, through: from.get(n).to !== p || n !== q }); break; }
          for (const e of EDGES) if (e.to === q && !from.has(e.from)) { from.set(e.from, e); queue.push(e.from); }
        }
      }
    }
    return { parts, lines };
  }

  // The same words for one part and for more than one.
  const PLURAL = { "keeps its last values": "keep their last values", "changes hands": "change hands" };
  const say = (says, count, verb = false) => (count > 1 ? PLURAL[says] ?? (verb ? says.replace(/^not/, "are not") : says) : verb ? says.replace(/^not/, "is not") : says);
  const names = (ids) => ids.map((p) => PART[p].name).join(", ").replace(/, ([^,]*)$/, " and $1");
  /** The title and the reach of an incident, from its data alone. */
  function words(i) {
    const lights = [...new Set(i.members.filter((m) => PART[m.part].kind === "light").map((m) => m.part))], says = (p) => i.members.find((m) => m.part === p)?.rule.says;
    const title = i.conflict ? `${names(i.causes)} take ${lights.length === 1 ? "the same light" : "the same lights"} from each other` : i.held ? `The Programmer holds the Strobe, so ${PART[i.first.part].name} ${i.first.rule.says}` : `${PART[i.first.part].name}: ${i.first.rule.says}`;
    const group = {};
    for (const l of lights) (group[says(l)] ??= []).push(l);
    const rest = [...new Set(i.members.map((m) => m.part))].filter((p) => !lights.includes(p) && !i.causes.includes(p));
    const reach = lights.length
      ? Object.entries(group).map(([s, ls]) => `${names(ls)} ${say(s, ls.length, true)}.`).join(" ")
      : i.level === "show" ? `It reaches ${names(rest.length ? rest : [i.first.part])}. No light has a fault.` : "It reaches no light.";
    return { title, reach, lights };
  }

  /** The whole projection: a calculation of the recording, the rules and a span of time. */
  function project(engine, config, from, to) {
    const found = findings(engine, config.rules, Math.max(0, from), to);
    return { from, to, findings: found, incidents: incidents(found) };
  }

  /** The same data for a test or another program. */
  function data(p, clock) {
    return {
      from: clock(p.from), to: clock(p.to),
      incidents: p.incidents.map((i) => ({
        cause: i.causes, says: i.conflict ? "take the same lights from each other" : i.first.rule.says, start: clock(i.start), seconds: Number(((i.end - i.start + 1) / 10).toFixed(1)), open: i.open, reaches: i.level,
        findings: [...i.members].sort((x, y) => x.start - y.start).map((m) => ({ part: m.part, rule: m.rule.name, after: Number(((m.start - i.start) / 10).toFixed(1)), ...(m.base === null ? {} : { worst: round(m.worst), usual: round(m.base) }) })),
      })),
    };
  }
  const round = (v) => Number(v.toPrecision(3));
  const fingerprint = (value) => { let h = 0x811c9dc5; for (const c of JSON.stringify(value)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; return h.toString(16).padStart(8, "0"); };

  globalThis.Model = { FRAME, READING, KEEP, RECORD_BYTES, STATE, PARTS, PART, COLUMNS, DMX, LIGHTS, PLAYS, LAYER, EDGES, FAULTS, CONFIG, below, above, makeEngine, turn, active, runTo, lightAt, parse, usual, project, marks, words, say, names, data, fingerprint };
})();
