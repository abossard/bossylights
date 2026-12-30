// Draws the Engine view and takes the presses. All meaning comes from Model.
{
  const M = globalThis.Model, { PARTS, PART, EDGES, READING, KEEP, STATE } = M;
  const $ = (id) => document.getElementById(id), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const text = (node, s) => { if (node.textContent !== s) node.textContent = s; };
  const css = getComputedStyle(document.documentElement), colour = (n) => css.getPropertyValue(`--${n}`).trim();
  const INK = Object.fromEntries(["bg", "s1", "s2", "line", "edge", "paper", "mute", "ink", "danger", "warn", "show", "manual", "autopilot", "room"].map((n) => [n, colour(n)]));
  const LEVEL = { light: INK.danger, show: INK.warn, desk: INK.paper };
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // ---- the state of the view
  const START = 240000;
  const engine = M.makeEngine();
  engine.faults.push({ id: "busy", from: 141000, to: 146500 }, { id: "audio", from: 160000, to: 167000 }, { id: "fight", from: 183000, to: 189000 }, { id: "page", from: 204000, to: 210000 }, { id: "usb", from: 231500, to: Infinity });
  M.runTo(engine, START);
  const S = { config: M.parse(M.CONFIG), text: M.CONFIG, at: null, end: null, span: 1200, view: "Signal", picked: null, part: null, low: "time", every: false, open: true };
  const costs = []; // the time of the last projections: the page shows the middle one
  let shown = null, cost = 0, runs = 0, lastRecords = engine.records, stamp = performance.now(), rate = 0, runRate = 0, offset = performance.now() - START;

  const newest = () => engine.reading - 1;
  const last = () => S.end ?? newest();
  const cursor = () => S.at ?? newest();
  const clock = (b) => { const s = 22 * 3600 + 14 * 60 + b / 10, p = (v) => String(Math.floor(v)).padStart(2, "0"); return `${p(s / 3600 % 24)}:${p(s / 60 % 60)}:${p(s % 60)}`; };
  const fine = (b) => `${clock(b)}.${b % 10}`;
  const ms = (v) => (Number.isNaN(v) || v === undefined ? "" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : v >= 100 ? `${v.toFixed(0)} ms` : v >= 1 ? `${v.toFixed(1)} ms` : `${(v * 1000).toFixed(0)} µs`);
  const unit = (metric, v) => (metric === "missed" ? `${v} frame${v === 1 ? "" : "s"}` : metric === "flips" ? `${v} times` : metric === "control" ? `${v}%` : ms(v));
  const value = (part, metric, b) => engine.store[part][metric][((b % KEEP) + KEEP) % KEEP];
  /** The newest value of a part at or before a reading: some parts work only now and then. */
  const recent = (part, metric, b) => { for (let i = b; i > b - 260 && i >= 0; i--) { const v = value(part, metric, i); if (!Number.isNaN(v)) return v; } return NaN; };
  const view = () => S.config.views.find((v) => v.name === S.view) ?? S.config.views[0];

  function projectNow() {
    const t = performance.now(), to = last();
    shown = M.project(engine, S.config, to - S.span, to);
    costs.push(performance.now() - t); if (costs.length > 15) costs.shift(); cost = [...costs].sort((x, y) => x - y)[costs.length >> 1]; runs++;
    if (S.picked && !shown.incidents.some((i) => same(i, S.picked))) S.picked = null;
  }
  // An open incident keeps its name while its start moves out of the window.
  const same = (i, p) => i.id === p.id || (i.first.part === p.part && i.first.rule.name === p.rule && i.start <= p.end && i.end >= p.start);
  const pick = (i) => { S.picked = i && { id: i.id, part: i.first.part, rule: i.first.rule.name, start: i.start, end: i.end }; };
  const picked = () => S.picked && shown.incidents.find((i) => same(i, S.picked));
  const current = () => shown.incidents.filter((i) => i.members.some((m) => m.start <= cursor() && cursor() <= m.end + 3));

  function hold(b) { if (S.end === null) S.end = newest(); S.at = Math.max(S.end - S.span, Math.min(S.end, b)); }
  function live() { S.at = null; S.end = null; }

  // ---- the graph
  const nodes = {}, paths = {}, heads = M.COLUMNS.map((c) => el("h3", { textContent: c }));
  const svg = $("lines"), svgEl = (tag) => document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const e of EDGES) { const p = svgEl("path"); svg.append(p); paths[e.id] = p; }
  const control = svgEl("g"); svg.append(control);
  $("graph").append(...heads);
  for (const p of PARTS) {
    const name = el("b", { textContent: p.name }), sub = el("small"), n = el("button", { className: "node", type: "button" });
    n.dataset.part = p.id;
    if (p.kind === "light") n.append(nodes[`${p.id} disc`] = el("i", { className: "disc" }));
    n.append(el("span", {}, name, sub)); n.sub = sub; nodes[p.id] = n; $("graph").append(n);
    n.onclick = () => { S.part = S.part === p.id ? null : p.id; draw(); $("side").scrollTop = 0; if (S.part && innerWidth <= 1080) $("side").scrollIntoView({ block: "nearest" }); };
  }
  const place = {};
  function layout() { // a view with fewer columns gives its room to the others
    const parts = PARTS.filter((p) => view().parts.has(p.id)), used = [...new Set(parts.map((p) => p.col))];
    const W = $("graph").clientWidth, H = $("graph").clientHeight, col = (W - 24) / used.length, w = Math.min(used.length < 4 ? 240 : 178, col - (W < 900 ? 14 : 26)), top = 22;
    heads.forEach((h, c) => { h.classList.toggle("out", !used.includes(c)); Object.assign(h.style, { left: `${12 + used.indexOf(c) * col}px`, width: `${col}px` }); });
    for (let c = 0; c < used.length; c++) {
      const list = parts.filter((p) => p.col === used[c]), step = (H - top - 8) / Math.max(list.length, 5);
      list.forEach((p, i) => {
        const x = 12 + c * col + (col - w) / 2, y = top + (H - top - 8) / 2 + (i - (list.length - 1) / 2) * step;
        place[p.id] = { x, y, w }; Object.assign(nodes[p.id].style, { left: `${x}px`, top: `${y - 23}px`, width: `${w}px` });
      });
    }
    for (const e of EDGES) if (view().parts.has(e.from) && view().parts.has(e.to)) paths[e.id].setAttribute("d", curve(e.from, e.to));
    delete control.dataset.key;
  }
  /** In a narrow page the graph scrolls: show the part that counts. */
  function reveal(part) { const w = $("graph").parentElement; if (w.scrollWidth > w.clientWidth && place[part]) w.scrollLeft = place[part].x - 30; }
  function curve(from, to, shift = 0) {
    const a = place[from], b = place[to], x = a.x + a.w, d = Math.max(26, (b.x - x) * 0.45);
    return `M${x} ${a.y + shift}C${x + d} ${a.y + shift} ${b.x - d} ${b.y + shift} ${b.x} ${b.y + shift}`;
  }

  const pressBefore = (b) => { const t = (b + 1) * READING; let r = null; for (const p of engine.presses) if (p.at <= t) r = p; return r; };
  const way = (p) => (p ? [p.from, "press", p.play, "mix", "usb", p.play === "prog" ? "strobe" : "mover"] : []);
  const STAGES = [["Read", "#d5f4f8"], ["Wait for the next frame", "#8bdbe7"], ["Engine frame", "#20b2c9"], ["Wait for the output", "#15808f"], ["DMX cable", "#0f5661"]];
  const total = (p) => (p.stages && !p.stops ? p.stages.reduce((x, y) => x + y) : null);

  function sub(p, b, mark, v) {
    if (v.shows === "press") {
      const press = pressBefore(b), i = way(press).indexOf(p.id);
      if (i < 0) return "";
      if (i === 0) return "press"; if (!press.stages) return "waits"; if (press.stops && i > 3) return i === 4 ? "still waits here" : "not there yet";
      return `+${ms(press.stages[i - 1])}`;
    }
    if (v.shows === "control") {
      if (p.kind === "light") { const w = holders(p.id, b); return w.length ? w.map((x) => PART[x].name).join(", ") : "nobody"; }
      const n = M.LIGHTS.filter((l) => holders(l, b).includes(p.id)).length;
      return n ? `controls ${n} light${n > 1 ? "s" : ""}` : "controls no light";
    }
    if (mark?.says) return mark.says;
    if (p.kind === "light") return "as the show says";
    const state = p.metrics.includes("state") ? value(p.id, "state", b) : 0;
    if (state === STATE.idle) return "does not run";
    if (p.id === "apc" || (p.id === "usb" && state === STATE.lost)) return state === STATE.lost ? "not connected" : "connected";
    if (p.id === "prog") return Number.isNaN(value("prog", "control", b)) ? "holds nothing" : "holds a light";
    const metric = p.metrics[0], x = recent(p.id, metric, b);
    return metric === "gap" ? `every ${ms(x)}` : metric === "jitter" ? `± ${ms(x)}` : (WORK[p.id] ?? "takes #").replace("#", ms(x));
  }
  const WORK = { eng: "wakes # late", page: "draws in #", press: "waited #", usb: "sent # late", ddp: "sent # late", file: "saved in #", led: "sent in #" };
  const holders = (light, b) => { const mask = engine.store[light].who[((b % KEEP) + KEEP) % KEEP]; return M.PLAYS.filter((_, i) => mask & (1 << i)); };

  function drawGraph() {
    const b = cursor(), v = view(), one = picked(), list = v.shows === "measure" ? (one ? [one] : current()) : [], m = M.marks(list, b);
    const press = v.lines === "press" ? pressBefore(b) : null, steps = way(press);
    for (const p of PARTS) {
      const n = nodes[p.id], two = v.shows === "control" && p.kind === "light" && holders(p.id, b).length > 1, mark = two ? { role: "hit", level: "light" } : m.parts.get(p.id), i = steps.indexOf(p.id);
      for (const [k, x] of [["role", mark?.role], ["level", mark?.level]]) if (x) n.dataset[k] = x; else delete n.dataset[k];
      if (p.kind === "light" && value(p.id, "state", b) === STATE.held) n.dataset.held = ""; else delete n.dataset.held;
      n.setAttribute("aria-pressed", String(S.part === p.id));
      n.classList.toggle("out", !v.parts.has(p.id)); n.classList.toggle("step", i >= 0 && !(press.stops && i >= 4)); n.classList.toggle("stuck", i === 4 && !!press.stops);
      n.classList.toggle("idle", p.metrics.includes("state") && value(p.id, "state", b) === STATE.idle);
      text(n.sub, sub(p, b, mark, v));
    }
    for (const e of EDGES) {
      const mark = m.lines.get(e.id), i = steps.indexOf(e.from), on = i >= 0 && steps[i + 1] === e.to && !(press.stops && i >= 4);
      const c = paths[e.id]; c.setAttribute("class", mark ? (mark.through ? "through" : "hot") : on ? "way" : e.base ? "base" : ""); if (mark) c.dataset.level = mark.level; else delete c.dataset.level;
      c.style.display = v.lines === "control" ? "none" : "";
    }
    const wires = v.lines === "control" ? M.LIGHTS.flatMap((l) => holders(l, b).map((w, i, all) => [w, l, (i - (all.length - 1) / 2) * 9])) : [];
    const key = JSON.stringify(wires) + place.eng.w;
    if (control.dataset.key !== key) { control.dataset.key = key; control.replaceChildren(...wires.map(([w, l, s]) => { const p = svgEl("path"); p.setAttribute("d", curve(w, l, s)); p.setAttribute("class", "control"); p.style.cssText = `stroke:var(--${M.LAYER[w]});stroke-width:5`; return p; })); }
    $("graph").classList.toggle("focus", m.parts.size > 0 || v.lines === "press");
  }
  function drawLights() {
    const t = S.at === null ? (calm.matches ? Math.floor(engine.frame * M.FRAME / 1000) * 1000 : engine.frame * M.FRAME) : (S.at + 0.5) * READING;
    for (const l of M.LIGHTS) nodes[`${l} disc`].style.background = `rgb(${M.lightAt(engine, l, t)})`;
  }

  // ---- the words at the top
  const ago = (b) => Math.max(0, Math.round((newest() - b) / 10));
  const NEEDS = PARTS.filter((p) => p.need).sort((x, y) => (x.need > y.need) - (x.need < y.need));
  function drawTop() {
    const b = cursor(), list = picked() ? [picked()] : current(), rank = { light: 2, show: 1, desk: 0 };
    const worst = [...list].sort((x, y) => rank[y.level] - rank[x.level] || y.start - x.start)[0], box = $("verdict");
    if (worst) { const w = M.words(worst), others = list.length - 1; box.dataset.level = worst.level; text($("says"), `${w.title}.`); text($("more"), `${w.reach}${others ? ` ${others} more finding${others > 1 ? "s" : ""} now.` : ""}`); }
    else {
      delete box.dataset.level; text($("says"), "All parts run as usual.");
      const before = shown.incidents.filter((i) => i.end < b).at(-1);
      text($("more"), before ? `The last finding ended at ${clock(before.end)}: ${M.words(before).title}.` : "There is no finding in this time.");
    }
    if (S.at !== null) $("more").textContent += ` This is ${clock(S.at)}, ${ago(S.at)} s ago.`;
    for (const p of NEEDS) {
      const li = $(`need-${p.id}`), gone = p.metrics.includes("state") && value(p.id, "state", b) === STATE.lost;
      if (gone) li.dataset.gone = p.need; else delete li.dataset.gone;
    }
  }
  $("needs").append(...NEEDS.map((p) => el("li", { id: `need-${p.id}` }, el("i", { className: "lamp" }), p.name, el("i", { textContent: p.need }))));

  // ---- the side
  const when = (i) => { const s = ((i.end - i.start + 1) / 10).toFixed(1); return i.open && S.at === null ? `now, for ${Math.round((newest() - i.start) / 10)} s` : `${clock(i.start)}, for ${s} s`; };
  let sideKey = "";
  function drawSide() {
    const v = view(), b = cursor(), kids = [];
    if (S.part) kids.push(partPanel(PART[S.part], b));
    if (v.shows === "control") kids.push(...controlPanel(b));
    if (v.shows === "press") kids.push(...pressPanel(b));
    const list = [...shown.incidents].reverse().sort((x, y) => y.open - x.open);
    kids.push(el("h3", { textContent: "Findings" }));
    if (!list.length) kids.push(el("p", { className: "none", textContent: "No finding in this time." }));
    for (const i of list) {
      const w = M.words(i), on = picked() === i, card = el("button", { className: "one", type: "button" });
      card.dataset.level = i.level; card.dataset.id = i.id; card.setAttribute("aria-expanded", String(on));
      card.append(el("span", { className: "t" }, el("i", { className: `lamp${i.open ? "" : " off"}` }), w.title), el("span", { className: "w" }, i.open && S.at === null ? el("em", { textContent: when(i) }) : when(i)), el("span", { className: "w", textContent: w.reach }));
      card.onclick = () => { if (picked() === i) { S.picked = null; live(); } else { pick(i); if (i.open) live(); else hold(Math.min(i.end, Math.max(...firstOf(i).map((m) => m.start)) + 1)); } refresh(); const c = $("side").querySelector('[aria-expanded="true"]'); if (c && innerWidth > 1080) $("side").scrollTop = c.offsetTop - $("side").offsetTop - 8; reveal(i.causes[0]); };
      kids.push(card);
      if (on) kids.push(chain(i));
    }
    const key = kids.map((k) => k.outerHTML).join("");
    if (key !== sideKey) { const top = $("side").scrollTop, id = document.activeElement?.dataset?.id; sideKey = key; $("side").replaceChildren(...kids); $("side").scrollTop = top; if (id) $("side").querySelector(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); }
  }
  const firstOf = (i) => { const seen = new Set(); return [...i.members].sort((x, y) => x.start - y.start || PART[x.part].at - PART[y.part].at).filter((m) => !seen.has(m.part) && seen.add(m.part)); };
  function chain(i) {
    const steps = []; // parts with the same words at the same time share a line
    for (const m of firstOf(i)) { const old = steps.find((s) => s.says === m.rule.says && Math.abs(s.start - m.start) < 2 && m.base === null); if (old) old.parts.push(m.part); else steps.push({ start: m.start, says: m.rule.says, parts: [m.part], m }); }
    const ol = el("ol", { className: "chain" }); ol.dataset.level = i.level;
    if (i.conflict) steps.unshift({ start: i.start, says: "each one sets the colour again", parts: i.causes, m: { base: null } });
    if (i.held) steps.unshift({ start: i.start, says: "holds the Strobe", parts: i.causes, m: { base: null } });
    for (const s of steps) ol.append(el("li", {}, el("span", { className: "mute", textContent: `+${((s.start - i.start) / 10).toFixed(1)} s` }), el("div", {}, el("b", { textContent: M.names(s.parts) }), el("small", { textContent: s.m.base === null ? M.say(s.says, s.parts.length) : `${s.says}: ${unit(s.m.rule.metric, s.m.worst)}, usual ${unit(s.m.rule.metric, s.m.base)}` }))));
    const quiet = [...i.exposed].filter((p) => PART[p].kind === "light");
    if (quiet.length) ol.append(el("li", { style: "--l:var(--edge)" }, el("span"), el("small", { textContent: `${M.names(quiet)} could get it, and did not change.` })));
    return ol;
  }
  const NAMES = { time: "Time", gap: "Gap", jitter: "Not steady by", missed: "Missed", flips: "Changes", control: "Control" };
  function partPanel(p, b) {
    const box = el("div", { className: "part" }), close = el("button", { type: "button", textContent: "Close" }); close.onclick = () => { S.part = null; draw(); };
    box.append(el("h3", {}, p.name, close));
    const rows = p.metrics.filter((m) => m !== "state"), from = last() - S.span;
    if (rows.length) {
      const t = el("table"); t.append(el("tr", {}, ...["", "now", "usual", "most"].map((x) => el("th", { textContent: x }))));
      for (const m of rows) { let most = NaN; for (let i = Math.max(0, from); i <= last(); i++) { const x = value(p.id, m, i); if (!Number.isNaN(x) && !(x <= most)) most = x; } t.append(el("tr", {}, el("td", { textContent: NAMES[m] }), ...[recent(p.id, m, b), M.usual(engine, p.id, m, b), most].map((x) => el("td", { textContent: Number.isNaN(x) ? "none" : unit(m, x) })))); }
      box.append(t, spark(p.id, rows[0], b));
    }
    const near = (to) => M.names(EDGES.filter((e) => !e.base && (to ? e.from : e.to) === p.id).map((e) => (to ? e.to : e.from)));
    const dl = el("dl"); for (const [t, d] of [["Gets its data from", near(false)], ["Gives its data to", near(true)]]) if (d) dl.append(el("dt", { textContent: t }), el("dd", { textContent: d }));
    if (p.need) dl.append(el("dt", { textContent: "For this show" }), el("dd", { textContent: p.need === "needed" ? "needed: without it a light does not follow" : "optional: the show runs without it" }));
    box.append(dl); return box;
  }
  function spark(part, metric, b) {
    const s = svgEl("svg"), W = 340, H = 46, n = 300, base = M.usual(engine, part, metric, b); s.setAttribute("viewBox", `0 0 ${W} ${H}`); s.setAttribute("preserveAspectRatio", "none");
    let d = "", pen = false; for (let i = 0; i < n; i++) { const v = value(part, metric, b - n + i); if (Number.isNaN(v) || b - n + i < 0) continue; const y = H - 3 - (H - 6) * scale(v, base); d += `${pen ? "L" : "M"}${(i / n * W).toFixed(1)} ${y.toFixed(1)}`; pen = true; }
    const p = svgEl("path"); p.setAttribute("d", d); p.setAttribute("style", `fill:none;stroke:${INK.paper};stroke-width:1.5;vector-effect:non-scaling-stroke`); s.append(p); s.setAttribute("role", "img"); s.setAttribute("aria-label", "The last 30 s"); return s;
  }
  // The height of a value against its usual value: usual is at 0.18, and 64 times usual is at 1.
  const scale = (v, base) => (!(base > 0) ? (v > 0 ? 1 : 0) : Math.max(0.03, Math.min(1, 0.18 + (Math.log2(Math.max(v / base, 0.35)) / 6) * 0.82)));

  function controlPanel(b) {
    const t = el("table", { className: "who" }); t.append(el("tr", {}, ...["Light", "Intensity", "Colour", "Position"].map((x) => el("th", { textContent: x }))));
    const cell = (ids) => { const td = el("td", { textContent: ids.map((w) => PART[w].name).join(" / ") }); td.style.setProperty("--c", `var(--${M.LAYER[ids[0]]})`); if (ids.length > 1) { td.className = "two"; td.style.background = ""; } return td; };
    for (const l of M.LIGHTS) { const w = holders(l, b), tr = el("tr", {}, el("th", { textContent: PART[l].name })); if (!w.length) tr.append(el("td", { colSpan: 3, textContent: "nobody" })); else { tr.append(cell([w[0]]), l === "uv" || l === "strobe" ? el("td", { textContent: "" }) : cell(w), l === "mover" ? cell(w) : el("td")); } for (const td of tr.querySelectorAll("td:empty")) td.style.background = INK.s1; t.append(tr); }
    return [el("h3", { textContent: "Who has control" }), t];
  }
  function pressPanel(b) {
    const list = engine.presses.filter((p) => p.at <= (b + 1) * READING && p.at > (last() - S.span) * READING).slice(-9).reverse(), most = Math.max(90, ...list.map((p) => (p.stages ?? [0]).reduce((x, y) => x + y)));
    const all = engine.presses.filter((p) => p.at <= (b + 1) * READING).map(total).filter((x) => x !== null).sort((x, y) => x - y);
    return [el("h3", { textContent: "From the press to the light" }),
      el("p", { className: "stages" }, ...STAGES.map(([n, c]) => el("span", {}, el("i", { style: `background:${c}` }), n))),
      ...list.map((p) => { const sum = total(p), bar = el("div", { className: "b" }); (p.stages ?? []).slice(0, p.stops ? 3 : 5).forEach((s, i) => bar.append(el("i", { style: `width:${s / most * 100}%;background:${STAGES[i][1]}`, title: `${STAGES[i][0]}: ${ms(s)}` }))); return el("div", { className: "way-row" }, el("span", { textContent: clock(p.at / READING) }), bar, el("b", { textContent: sum === null ? "waits" : ms(sum), style: sum === null ? "color:var(--danger)" : "" })); }),
      el("p", { className: "none", textContent: all.length ? `Usual: ${ms(all[all.length >> 1])}. This is the real delay. The desk gives no verdict on it.` : "" })];
  }

  // ---- the timeline
  const canvas = $("time"), g = canvas.getContext("2d"), LEFT = 118, AXIS = 24;
  let ROW = 21; // the rows fit in the room, from 14 to 22 px
  let rows = [], hover = null;
  function timelineRows() {
    const with_ = new Set(shown.incidents.flatMap((i) => [...i.causes, ...i.members.map((m) => m.part)])); if (S.part) with_.add(S.part);
    return PARTS.filter((p) => S.every || with_.has(p.id));
  }
  function drawTime() {
    rows = timelineRows();
    ROW = innerWidth > 1080 ? Math.max(14, Math.min(22, Math.floor((canvas.parentElement.clientHeight - AXIS - 24) / Math.max(1, rows.length)))) : 20;
    const W = canvas.parentElement.clientWidth, H = Math.max(AXIS + rows.length * ROW + 26, canvas.parentElement.clientHeight - 2), dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.height = `${H}px`; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = INK.bg; g.fillRect(0, 0, W, H);
    const to = last(), from = to - S.span, X = (b) => LEFT + ((b - from) / S.span) * (W - LEFT - 14), one = picked();
    g.font = "600 13px Archivo, sans-serif"; g.textBaseline = "middle";
    const every = S.span > 600 ? (W < 700 ? 300 : 150) : (W < 700 ? 100 : 50);
    for (let b = Math.ceil(from / every) * every; b <= to; b += every) { g.fillStyle = INK.s2; g.fillRect(X(b), AXIS - 4, 1, H); if (X(b) > W - 40) continue; g.fillStyle = INK.mute; g.textAlign = X(b) < LEFT + 26 ? "left" : "center"; g.fillText(clock(b), X(b), 10); }
    for (const p of engine.presses) { const b = p.at / READING; if (b >= from && b <= to) { g.fillStyle = INK.edge; g.fillRect(X(b) - 1, AXIS - 6, 2, 6); } }
    g.textAlign = "left";
    const colourOf = new Map(); // part -> its findings with the colour of the incident
    for (const i of shown.incidents) for (const m of i.members) { if (!colourOf.has(m.part)) colourOf.set(m.part, []); colourOf.get(m.part).push({ m, i }); }
    const px = (W - LEFT - 14) / S.span, wide = Math.max(1, px * 0.9), skip = px < 0.75 ? 2 : 1;
    rows.forEach((p, r) => {
      const y = AXIS + r * ROW, base = y + ROW - 2, list = colourOf.get(p.id) ?? [], off = one && !list.some((x) => x.i === one) && !one.causes.includes(p.id);
      g.globalAlpha = off ? 0.35 : 1;
      if (S.part === p.id) { g.fillStyle = INK.s1; g.fillRect(0, y, W, ROW); }
      g.fillStyle = list.length || S.part === p.id ? INK.paper : INK.mute; g.fillText(p.name, 12, y + ROW / 2 + 1);
      g.fillStyle = INK.s2; g.fillRect(LEFT, base + 1, W - LEFT - 14, 1);
      for (const { m, i } of list) { g.fillStyle = LEVEL[i.level]; g.globalAlpha = (off || (one && i !== one) ? 0.12 : 0.24); g.fillRect(X(Math.max(from, m.start)), y + 1, Math.max(3, X(m.end + 1) - X(Math.max(from, m.start))), ROW - 3); }
      const metric = p.metrics[0] === "control" ? "control" : p.metrics[0];
      for (let b = Math.max(0, from); b <= to; b += skip) {
        let v = value(p.id, metric, b); if (skip > 1) { const w = value(p.id, metric, b + 1); if (!(w <= v)) v = Number.isNaN(w) ? v : w; }
        const inside = list.find(({ m }) => m.start <= b && b <= m.end), state = p.metrics.includes("state") ? value(p.id, "state", b) : 0;
        g.globalAlpha = off || (one && inside && inside.i !== one) ? 0.35 : 1; g.fillStyle = inside ? LEVEL[inside.i.level] : INK.edge;
        if (state === STATE.lost || state === STATE.held || state === STATE.waiting) { g.fillRect(X(b), y + (state === STATE.waiting ? 11 : 4), wide * skip, ROW - (state === STATE.waiting ? 13 : 6)); continue; }
        if (Number.isNaN(v) || state === STATE.idle || (metric === "state")) continue;
        const h = metric === "flips" ? (v ? ROW - 6 : 0) : metric === "control" ? (v / 100) * (ROW - 8) : scale(v, M.usual(engine, p.id, metric, b)) * (ROW - 4);
        if (h > 0) g.fillRect(X(b), base - h, wide * skip, h);
      }
      g.globalAlpha = 1;
    });
    const rowOf = (id) => rows.findIndex((p) => p.id === id);
    for (const i of shown.incidents) { // a line joins the cause with each part that it reaches
      const at = firstOf(i), all = [...i.causes.map((c) => ({ part: c, start: i.start })), ...at]; g.globalAlpha = one && i !== one ? 0.2 : 1; g.fillStyle = LEVEL[i.level];
      const ys = all.map((m) => rowOf(m.part)).filter((r) => r >= 0), x = X(Math.max(from, i.start)); if (!ys.length) continue;
      const y0 = AXIS + Math.min(...ys) * ROW + ROW / 2, y1 = AXIS + Math.max(...ys) * ROW + ROW / 2; g.fillRect(x - 1, y0, 2, y1 - y0);
      for (const m of all) { const r = rowOf(m.part); if (r < 0) continue; const y = AXIS + r * ROW + ROW / 2; g.fillRect(x, y - 1, Math.max(0, X(Math.max(from, m.start)) - x), 2); g.beginPath(); g.arc(X(Math.max(from, m.start)), y, i.causes.includes(m.part) ? 5 : 3.5, 0, 7); g.fill(); if (i.causes.includes(m.part)) { g.fillStyle = INK.bg; g.beginPath(); g.arc(X(Math.max(from, m.start)), y, 2, 0, 7); g.fill(); g.fillStyle = LEVEL[i.level]; } }
    }
    g.globalAlpha = 1;
    const quiet = PARTS.length - rows.length; if (!S.every && AXIS + rows.length * ROW + 24 <= Math.max(canvas.parentElement.clientHeight, innerWidth > 1080 ? 0 : H)) { g.fillStyle = INK.mute; g.fillText(rows.length ? `${quiet} other parts have no finding.` : "No part has a finding in this time.", 12, AXIS + rows.length * ROW + 14); }
    const c = X(cursor()); g.fillStyle = INK.paper; g.fillRect(c - 1, 0, 2, H); if (S.at !== null) { g.beginPath(); g.moveTo(c - 7, 0); g.lineTo(c + 7, 0); g.lineTo(c, 9); g.fill(); }
    if (hover) { g.globalAlpha = 0.5; g.fillRect(X(hover.b), AXIS - 4, 1, H); g.globalAlpha = 1; }
    Object.entries({ min: from, max: to, now: cursor() }).forEach(([k, v]) => canvas.setAttribute(`aria-value${k}`, v)); canvas.setAttribute("aria-valuetext", clock(cursor()));
  }
  const spot = (e) => { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, to = last(), b = Math.round(to - S.span + ((x - LEFT) / (r.width - LEFT - 14)) * S.span); return { x, y, b: Math.max(0, to - S.span, Math.min(to, b)), row: rows[Math.floor((y - AXIS) / ROW)] }; };
  let moved = false;
  canvas.onpointerdown = (e) => { const s = spot(e); if (s.x < LEFT) { if (s.row) { S.part = S.part === s.row.id ? null : s.row.id; draw(); } return; } canvas.setPointerCapture(e.pointerId); moved = false; hold(s.b); draw(); };
  canvas.onpointermove = (e) => { const s = spot(e); if (e.buttons && canvas.hasPointerCapture(e.pointerId)) { moved = true; hold(s.b); draw(); } hover = s.x >= LEFT ? s : null; tip(); };
  canvas.onpointerup = (e) => { if (!canvas.hasPointerCapture(e.pointerId)) return; const s = spot(e); if (!moved && s.row) pick(shown.incidents.find((i) => i.members.some((m) => m.part === s.row.id && m.start - 2 <= s.b && s.b <= m.end + 2)) ?? null); refresh(); };
  canvas.onpointerleave = () => { hover = null; tip(); };
  canvas.onkeydown = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) hold(cursor() + d * (e.shiftKey ? 10 : 1)); else if (e.key === "Home") hold(last() - S.span); else if (e.key === "End" || e.key === "Escape") live(); else return; e.preventDefault(); refresh(); };
  function tip() {
    const t = $("tip"); t.hidden = !hover?.row; if (t.hidden) return;
    const p = hover.row, metric = p.metrics[0], v = recent(p.id, metric, hover.b), base = metric === "state" ? NaN : M.usual(engine, p.id, metric, hover.b), hit = shown.findings.find((m) => m.part === p.id && m.start <= hover.b && hover.b <= m.end);
    t.replaceChildren(`${p.name}${hit ? `: ${hit.rule.says}` : ""}`, el("small", { textContent: `${fine(hover.b)}${metric === "state" || Number.isNaN(v) || metric === "flips" ? "" : `  ${NAMES[metric]} ${unit(metric, v)}`}${Number.isNaN(base) || metric === "control" || metric === "flips" ? "" : `, usual ${unit(metric, base)}`}` }));
    const w = t.offsetWidth; t.style.left = `${Math.min(hover.x + 14, canvas.clientWidth - w - 6)}px`; t.style.top = `${Math.max(2, hover.y - 48)}px`;
  }

  // ---- the rules and the data for tests
  function drawRules() {
    const box = $("counts"), kids = S.config.errors.map((e) => el("li", { className: "bad", textContent: `${e.line ? `Line ${e.line}: ` : ""}${e.why}` }));
    for (const r of S.config.rules) { const n = shown.findings.filter((f) => f.rule === r).length; const li = el("li", {}, el("i", { className: `lamp${n ? "" : " off"}` }), r.name, el("b", { textContent: n ? `${n} finding${n > 1 ? "s" : ""}` : "none" })); if (n) li.style.setProperty("--l", INK.paper); kids.push(li); }
    box.replaceChildren(...kids);
  }
  function drawTests() {
    const one = picked(), p = one ? { ...shown, from: one.start, to: one.end, incidents: [one] } : shown, d = M.data(p, fine), json = JSON.stringify(d, null, 1).replace(/\n\s{4,}("(?:rule|after|worst|usual)")/g, " $1").replace(/\n\s+\}/g, " }");
    text($("ask"), `GET /engine/projection?from=${fine(p.from)}&to=${fine(p.to)}`); text($("json"), json);
    const again = M.fingerprint(M.data(M.project(engine, S.config, shown.from, shown.to), fine)), first = M.fingerprint(M.data(shown, fine));
    text($("same"), `Fingerprint ${first}. Projected a second time: ${again === first ? "the same" : `different, ${again}`}.`);
  }
  $("example").textContent = `await desk.press("Chorus");\nconst way = await desk.engine.projection({ since: "the press" });\n\n// nothing irregular on the way to the light\nexpect(way.incidents).toEqual([]);\n\nawait rig.pullTheCable("DMX USB Pro");\nconst after = await desk.engine.projection({ since: "the cable" });\nexpect(after.incidents[0].cause).toEqual(["usb"]);\nexpect(after.incidents[0].reaches).toBe("light");`;
  function setConfig(t) { S.text = t; S.config = M.parse(t); if ($("config").value !== t) $("config").value = t; drawViews(); layout(); refresh(); }
  $("config").oninput = (e) => setConfig(e.target.value);
  $("add").onclick = () => { if (!S.text.includes("rule Slow save")) setConfig(S.text.replace("\n# A view is", '\nrule Slow save            at file          when time > 1.1 x usual                says "saves slowly"\n\n# A view is')); };
  $("strict").onclick = () => setConfig(S.text.replace("time > 20 x usual", "time > 400 x usual"));
  $("reset").onclick = () => setConfig(M.CONFIG);

  // ---- the controls
  const press = (b, on) => b.setAttribute("aria-pressed", String(on));
  function drawViews() { $("views").replaceChildren(...S.config.views.map((v) => { const b = el("button", { type: "button", textContent: v.name }); press(b, v === view()); b.onclick = () => { S.view = v.name; drawViews(); layout(); refresh(); $("side").scrollTop = 0; }; return b; })); drawKey(); }
  function drawKey() {
    const v = view(), item = (l, t) => { const s = el("span", {}, el("i", { className: "lamp" }), t); s.dataset.level = l; return s; };
    $("key").replaceChildren(...(v.shows === "measure" ? [item("light", "reaches a light"), item("show", "reaches the show"), item("desk", "stays at the desk"), "Dashed: can get it, and did not change."] : [v.shows === "control" ? "Each line goes from a part that plays to a light that it controls." : "The way of the last press, with the time of each step."]));
  }
  $("faults").append(...M.FAULTS.map((f) => { const b = el("button", { type: "button", id: `fault-${f.id}` }); b.onclick = () => { M.turn(engine, f.id, engine.frame * M.FRAME); S.picked = null; live(); drawFaults(); refresh(); }; return b; }), el("button", { type: "button", id: "shut", textContent: "Close the view" }));
  function drawFaults() { for (const f of M.FAULTS) { const on = !!M.active(engine, f.id, engine.frame * M.FRAME), b = $(`fault-${f.id}`); text(b, on && f.off ? f.off : f.on); press(b, on); b.disabled = f.id === "restart" && on; } }
  const shut = (closed) => { S.open = !closed; $("cover").hidden = !closed; $("shut").hidden = closed; if (!closed) refresh(); };
  $("shut").onclick = () => shut(true); $("open").onclick = () => { shut(false); $("shut").focus(); };
  $("lay").append(...["Show", "Programmer", "Patch", "Outputs", "Stage", "Song", "Engine"].map((n) => { const b = el("button", { type: "button", textContent: n }); if (n === "Engine") press(b, true); else { b.setAttribute("aria-disabled", "true"); b.title = "Not in this simulation"; } return b; }));
  for (const b of document.querySelectorAll("[data-low]")) b.onclick = () => { S.low = b.dataset.low; for (const x of document.querySelectorAll("[data-low]")) press(x, x === b); for (const n of ["time", "rules", "tests"]) $(`p-${n}`).hidden = n !== S.low; $("timetools").style.visibility = S.low === "rules" ? "hidden" : ""; refresh(); };
  for (const b of document.querySelectorAll("[data-span]")) b.onclick = () => { S.span = Number(b.dataset.span); for (const x of document.querySelectorAll("[data-span]")) press(x, x === b); if (S.at !== null) hold(S.at); refresh(); };
  $("live").onclick = () => { live(); S.picked = null; refresh(); };
  $("every").onclick = () => { S.every = !S.every; press($("every"), S.every); refresh(); };
  $("copy").onclick = async () => { const b = $("copy"); try { await navigator.clipboard.writeText($("json").textContent); text(b, "Copied"); } catch { text(b, "Select the text and copy it"); } setTimeout(() => text(b, "Copy the data"), 1600); };

  // ---- the loop
  function draw() {
    if (!S.open) return;
    press($("live"), S.at === null); drawTop(); drawGraph(); drawLights(); drawSide();
    if (S.low === "time") { drawTime(); tip(); } else if (S.low === "rules") drawRules(); else drawTests();
  }
  function refresh() { if (S.open) { projectNow(); draw(); } }
  function drawCost() {
    const now = performance.now(), s = (now - stamp) / 1000; rate = (engine.records - lastRecords) / s; runRate = runs / s; stamp = now; lastRecords = engine.records; runs = 0;
    const engineCost = `The engine writes ${Math.round(rate / 10) * 10} records each second, ${(rate * M.RECORD_BYTES / 1000).toFixed(0)} kB`;
    text($("cost"), `${engineCost}. ${Math.round(runRate)} projections each second in this page, ${cost.toFixed(1)} ms each.`);
    text($("closed"), `${engineCost}, as before. Nobody looks, so there are ${Math.round(runRate)} projections. Open the view, and the last minutes are still there.`);
    drawFaults();
  }
  let lastProject = 0, lastLights = 0, lastCost = 0;
  function loop(now) {
    const want = now - offset, have = engine.frame * M.FRAME; // a page that slept does not run after its lost time
    if (want - have > 5000) offset += want - have; else M.runTo(engine, want);
    if (S.end !== null && newest() - S.end > KEEP - 1400) { live(); S.picked = null; }
    if (S.open) {
      if (S.at === null && now - lastProject > 250) { lastProject = now; refresh(); }
      if (now - lastLights > (calm.matches ? 1000 : 45)) { lastLights = now; drawLights(); }
    }
    if (now - lastCost > 1000) { lastCost = now; drawCost(); }
    requestAnimationFrame(loop);
  }
  const start = (kept) => {
    $("config").value = M.CONFIG; if (kept?.config) { S.text = kept.config; S.config = M.parse(S.text); $("config").value = S.text; }
    drawViews(); drawFaults(); projectNow(); layout(); draw(); drawCost(); if (current()[0]) reveal(current()[0].causes[0]);
    const watch = new ResizeObserver(() => { layout(); draw(); }); watch.observe($("graph")); watch.observe($("p-time"));
    document.fonts?.ready.then(draw); requestAnimationFrame(loop);
  };
  window.claude?.hot?.snapshot(() => ({ config: S.text }));
  if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
  globalThis.view = { S, engine, pick: (cause) => { const i = shown.incidents.find((x) => x.causes.includes(cause)); pick(i ?? null); refresh(); return i?.id; }, shown: () => shown };
}
