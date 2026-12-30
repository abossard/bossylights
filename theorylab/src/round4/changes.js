// The severe changes: what is different between the show that he accepted (`a`) and the show of now (`b`), and how to take it back. Only calculations: data in, data out.
import { baseOf, boardOf, FIXED, groupOf, hasColour, isLetter, kindOf, lacksChoice, LETTERS, lettersOf, nameOf, nameOn, ownerOf, place, reach, refusal, repaint, rescale, runs, says, span, typeName, uni, ungroup, universes } from "./model.js";
import { isChoice } from "./ranges.js";

const copy = (x) => JSON.parse(JSON.stringify(x)), get = (list, id) => list.find((x) => x.id === id), many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`, flat = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([p], [q]) => (p < q ? -1 : 1))) : v)) ?? "";
const values = (p) => ({ rgb: p.rgb, v: p.v, each: p.each }), cellOf = (d, id) => { for (const [page, p] of d.pages.entries()) for (const [n, c] of Object.entries(p.cells)) if (c.stack === id) return { page, n: Number(n), c }; };
/** The groups of a fixture, and All. */
const groupsWith = (d, f) => [...d.groups.filter((x) => x.ids.includes(f.id)), ...(kindOf(f) === "Haze" ? [] : [{ id: "all" }])];
/** What the real fixture must have too, in the words of the screen. */
const SETTINGS = [["Address", (f) => place(f.at)], ["Type", typeName], ["Mode", (f) => f.mode], ["Size", (f) => f.panel && `${f.panel.cols} x ${f.panel.rows}`], ["Colour order", (f) => f.panel?.px], ["Start corner", (f) => f.panel?.corner], ["Wire", (f) => f.panel?.wire], ["Direction", (f) => f.panel?.dir], ["Split", (f) => f.panel?.split]];
/** What cues use of fixture `f` and cannot use of `g`, the same fixture with its new type or mode: [the name, the cue]. */
function losses(d, f, g) {
  const has = lettersOf(g), colour = hasColour(g), groups = groupsWith(d, f), name = (l) => (l[0] === "!" ? `${l.slice(1)} FX` : "PT".includes(l) ? "Pan and tilt" : !colour && groupOf(l) === "Colour" ? "Colour" : nameOn(f, l)), gone = (v, l) => (lacksChoice(g, l, v[l]) ? v[l].name : null);
  return d.stacks.flatMap((x) => x.cues.flatMap((c) => [
    ...Object.entries(c.values).filter(([k]) => ownerOf(k) === f.id).flatMap(([, v]) => Object.keys(v).filter(isLetter).flatMap((l) => gone(v, l) ?? (!isChoice(v[l]) && !has.includes(l) ? name(l) : []))),
    ...groups.flatMap(({ id }) => { const v = c.values[id], now = v && reach(g, v); return v ? reach(f, v).filter((l) => !(colour && isLetter(l) && groupOf(l) === "Colour")).flatMap((l) => (v[l] && gone(v, l)) ?? (now.includes(l) || isChoice(v[l]) ? [] : name(l))) : []; }),
  ].map((what) => [what, c.id])));
}
/** The values of each cue, by its id. */
export const valuesOf = (d) => new Map(d.stacks.flatMap((x) => x.cues.map((c) => [c.id, c.values])));
/** What uses a cue stack and does not work without it: songs, and controls of the controller. `then`: the show with the controls, when he removed it. */
export function useOf(d, id, then = d) {
  const at = cellOf(d, id), by = Object.values(then.learn).filter((j) => j.stack === id || (j.job === FIXED && at && j.page === at.page && j.cell === at.n)).length, { all, by: songs } = d.songs, has = (of = {}) => Object.values(of).some((list) => list.includes(id)), n = Object.values(songs).filter((x) => has(x.of) || x.cues?.some((c) => c.stack === id)).length;
  return [by && `used by ${many(by, "control")} of the controller${then.inputs.length > 1 ? "s" : ""}`, has(all) ? "used in all songs" : n && `used in ${many(n, "song")}`].filter(Boolean).join(", ");
}
/** The mappings of a controller: [the control, its function]. */
const mappings = (d, id) => Object.entries(d.learn).filter(([key]) => key.startsWith(`${id}/`));
/** THE LIMIT: which changes are severe. All others are accepted at once, and only Undo takes them back. Each one is { kind, id, x: the thing, how, used: what used it, rows: [what, was, now], lost }. */
export function severe(a, b) {
  const out = [], stacks = (test) => { const n = a.stacks.filter((x) => get(b.stacks, x.id) && x.cues.some((c) => Object.entries(c.values).some(test))).length; return n ? `used in ${many(n, "cue stack")}` : ""; }, of = (ids) => stacks(([k]) => ids.includes(ownerOf(k))), palette = (p) => stacks(([, v]) => v[`@${p.kind}`] === p.id);
  const add = (kind, x, how, used, rows = [], lost = []) => out.push({ kind, id: x.id, x, how, used, rows, lost });
  for (const f of a.fixtures) {
    const g = get(b.fixtures, f.id); if (!g) { const used = of([f.id, ...groupsWith(a, f).map((x) => x.id)]); if (used) add("Fixture", f, "Removed", used); continue; }
    if (f.at === g.at && f.type === g.type && f.mode === g.mode && flat(f.panel) === flat(g.panel)) continue;
    add("Fixture", g, "", "", SETTINGS.map(([what, say]) => [what, say(f), say(g)]).filter(([, was, now]) => was !== now).map(([what, was, now]) => [what, was ?? "none", now ?? "none"]), f.type === g.type && f.mode === g.mode ? [] : losses(b, f, g));
  }
  for (const g of a.groups) if (!get(b.groups, g.id)) { const used = of([g.id]); if (used) add("Group", g, "Removed", used); }
  for (const p of a.palettes) { const q = get(b.palettes, p.id), used = (!q || flat(values(p)) !== flat(values(q))) && palette(p); if (used && !q) add("Palette", p, "Removed", used); else if (used && !used.includes(" 1 ")) add("Palette", q, "", used, [["Values", ...[p, q].map((x) => (x.rgb ? { rgb: x.rgb } : Object.entries(x.v).map(([l, n]) => `${LETTERS[l[0]][0]} ${says(n)}`).join(", ")))]]); }
  for (const x of a.stacks) if (!get(b.stacks, x.id)) { const used = useOf(a, x.id, b); if (used) add("Cue stack", x, "Removed", used); }
  for (const o of a.outputs) if (!get(b.outputs, o.id) && o.unis.length) add("Output", o, "Removed", `used by ${universes(o.unis)}`);
  for (const i of a.inputs) if (!get(b.inputs, i.id)) { const n = mappings(a, i.id).length; if (n) add("Controller", i, "Removed", `with ${many(n, "mapping")}`); }
  const list = (d, u) => d.outputs.filter((o) => o.unis.includes(u)), busy = new Set(b.fixtures.flatMap((f) => span(f, f.at).map(([at]) => uni(at))));
  for (const u of [...busy].sort((x, y) => x - y)) { const now = list(b, u); if (list(a, u).some((o) => get(b.outputs, o.id) && !get(now, o.id))) add("Universe", { id: u, name: `${u}` }, "", "", [["Output", ...[a, b].map((d) => list(d, u).map((o) => (get(b.outputs, o.id) ?? o).name).join(", ") || "no output")]]); }
  return out;
}
/** The severe changes for the screen: fixtures of 1 name with the same kind of change are 1 entry, and so are universes. */
export function grouped(list) {
  const by = new Map(), range = (l) => (new Set(l.map(flat)).size === 1 ? l[0] : `${l[0]} to ${l.at(-1)}`); for (const x of list) { const key = [x.kind, x.how, x.kind === "Fixture" ? baseOf(x.x) : x.kind === "Universe" ? flat(x.rows) : x.id, x.rows.map((r) => r[0])].join("|"); by.set(key, [...(by.get(key) ?? []), x]); }
  return [...by.values()].map((all) => { const [{ kind, how, used, rows }] = all, lost = new Map(); for (const [what, cue] of all.flatMap((x) => x.lost)) lost.set(what, (lost.get(what) ?? new Set()).add(cue));
    return { all, kind, how, used, title: `${how} ${kind}${all.length > 1 ? "s" : ""}`.trim().replace(/ (.)/, (m) => (how ? m.toLowerCase() : m)), name: kind === "Fixture" ? nameOf(all.map((x) => x.x)) : kind === "Universe" ? runs(all.map((x) => x.id)) : all[0].x.name, rows: rows.map(([what], i) => [what, range(all.map((x) => x.rows[i][1])), range(all.map((x) => x.rows[i][2]))]), lost: [...lost].map(([what, cues]) => `${what} (${many(cues.size, "cue")})`).join(", ") }; });
}

const part = (v, ids) => Object.fromEntries(Object.entries(v).filter(([k]) => ids.includes(ownerOf(k))));
const swap = (v, old, ids) => { for (const k of Object.keys(part(v, ids))) delete v[k]; Object.assign(v, copy(part(old, ids))); };
/** The values of a fixture when its board goes from the size `was` to `now`. `old`: the accepted values, for the size `first`. When he set no other values after that, they come from these, so 2 changes of the size lose no more than 1. True when there are values to change. */
export function resize(v, id, old, first, was, now) { const from = old && copy(part(old, [id])); if (from) rescale(from, id, first, was); const same = from && flat(from) === flat(part(v, [id])); if (same) swap(v, old, [id]); return rescale(v, id, same ? first : was, now); }
/** Puts 1 thing of `all` back in `list`, at its old place. */
const put = (list, all, id) => { const n = all.findIndex((x) => x.id === id), before = all.slice(0, n).findLast((x) => get(list, x.id)), x = copy(all[n]); list.splice(before ? list.findIndex((y) => y.id === before.id) + 1 : 0, 0, x); return x; };
/** Show `b` with these severe changes taken back to show `a`, and all other work as it is: { show, why: the reason when it cannot be done }. `thing(id)`: a fixture or a group of now. */
export function restore(b, a, list, thing) {
  const out = copy(b), of = (kind) => list.filter((x) => x.kind === kind).map((x) => x.id), was = valuesOf(a), cues = () => out.stacks.flatMap((x) => x.cues), who = (id) => thing(id) ?? get(out.fixtures, id) ?? { id, group: true, letters: Object.keys(LETTERS) }; let why = "";
  for (const id of of("Fixture")) {
    const f = get(a.fixtures, id), g = get(out.fixtures, id);
    if (g) { const [x, y] = [boardOf(f), boardOf(g)]; if (g.name === f.name.replace(typeName(f), typeName(g))) g.name = f.name; for (const l of ["at", "type", "mode", "panel"]) if (f[l] === undefined) delete g[l]; else g[l] = copy(f[l]); if (x.join() !== y.join()) for (const c of cues()) resize(c.values, id, was.get(c.id), x, y, x); continue; }
    const h = put(out.fixtures, a.fixtures, id); while (out.fixtures.some((x) => x !== h && x.no === h.no)) h.no++; for (const c of cues()) if (was.has(c.id) && Object.keys(part(c.values, [id])).length) swap(c.values, was.get(c.id), [id]);
    for (const x of a.groups) if (x.ids.includes(id)) { let y = get(out.groups, x.id); if (!y && x.made && !x.ids.some((n) => get(b.fixtures, n))) { y = put(out.groups, a.groups, x.id); y.ids = []; } if (y && !y.ids.includes(id)) y.ids.splice(y.ids.indexOf(x.ids.slice(0, x.ids.indexOf(id)).findLast((n) => y.ids.includes(n))) + 1, 0, id); }
  }
  out.fixtures.sort((x, y) => x.no - y.no);
  for (const id of of("Group")) {
    const g = put(out.groups, a.groups, id), all = [...g.ids], ways = [a, b].flatMap((d) => [all, all.filter((x) => get(b.fixtures, x))].map((ids) => ids.map((x) => get(d.fixtures, x)).filter(Boolean))); g.ids = all.filter((x) => get(out.fixtures, x));
    // The values went to the fixtures. They come back to the group in each cue in which these fixtures still have them.
    for (const c of cues()) { const old = was.get(c.id); if (!old || !Object.keys(part(old, [id])).length) continue; const did = ways.map((lamps) => { const v = copy(part(old, [id, ...all])); for (const p of b.palettes) repaint(v, p, who); ungroup(v, id, lamps); return v; }); if (all.every((n) => !get(b.fixtures, n) || did.some((v) => flat(part(v, [n])) === flat(part(c.values, [n]))))) swap(c.values, old, [id, ...all]); }
  }
  for (const id of of("Palette")) { const p = get(a.palettes, id), q = get(out.palettes, id) ?? put(out.palettes, a.palettes, id); Object.assign(q, copy(values(p))); }
  // A palette with new values also gives them to what came back.
  for (const p of out.palettes) if (of("Palette").includes(p.id) || [a, b].some((d) => { const q = get(d.palettes, p.id); return q && flat(values(q)) !== flat(values(p)); })) for (const c of cues()) repaint(c.values, p, who);
  for (const id of of("Cue stack")) {
    put(out.stacks, a.stacks, id);
    for (const [page, p] of a.pages.entries()) for (const [n, c] of Object.entries(p.cells)) {
      const cells = out.pages[page]?.cells, now = cells?.[n]; if (c.stack !== id || !cells) continue; if (!now) cells[n] = copy(c); else if (flat({ ...c, stack: undefined }) === flat({ ...now, stack: undefined }) && !now.stack) now.stack = id;
      else why ||= `Cell ${page + 1}/${Number(n) + 1} is not free: ${get(out.stacks, now.stack)?.name ?? "a control"}`;
    }
  }
  for (const id of of("Output")) put(out.outputs, a.outputs, id);
  for (const id of of("Controller")) { put(out.inputs, a.inputs, id); Object.assign(out.learn, copy(Object.fromEntries(mappings(a, id)))); }
  for (const u of of("Universe")) for (const o of out.outputs) { const had = get(a.outputs, o.id)?.unis.includes(u); if (had && !o.unis.includes(u)) o.unis = o.kind === "DMX USB Pro" ? [u] : [...o.unis, u].sort((x, y) => x - y); else if (!had) o.unis = o.unis.filter((x) => x !== u); }
  for (const id of of("Fixture")) { const f = get(out.fixtures, id), no = refusal([{ f, at: f.at }], out.fixtures.filter((x) => x.id !== id)); if (no) why ||= `${f.name} cannot go back to ${place(f.at)}: ${no}`; }
  return { show: out, why };
}
