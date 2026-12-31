// What Auto-DJ plays in a song. Only calculations: data in, data out.
import { choose, placeFor, plan, WHERE } from "../rules/rules.js";
import { barLong, barOf } from "../songs.js";

/** The time of a bar counted from 0, and the other way. */
export const timeAt = (song, bar) => (bar <= 0 ? 0 : song.first + bar * barLong(song));
export const barAt = (song, t) => Math.max(0, barOf(song, t) - 1);
/** A song with its phases in bars from 0, for the matcher of rules.js. */
export function inBars(song, phases) {
  const at = (t) => Math.round(barAt(song, t)), end = at(song.length);
  return { bpm: song.bpm, bars: end, parts: phases.map((x, i) => ({ is: x.label, from: i ? at(x.from) : 0, to: i + 1 < phases.length ? at(phases[i + 1].from) : end })) };
}

const hash = (text) => [...text].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);
/** The song from start to end: { from, to, part, rule, under, stack, turn }. A rule chooses 1 time for each phase, or again after `every` bars.
 * A rest of less than 4 bars at the end of a phase stays with the choice before it. A rule with no cue stack plays nowhere.
 * `turns`: the turns of each rule so far in the set, so call it for the songs in their order with the same Map. */
export function segments(rules, song, id, turns) {
  const pieces = plan(rules.map((r) => (r.then.stacks.length ? r : { ...r, off: true })), song);
  return pieces.flatMap((piece) => {
    const r = rules.find((x) => x.id === piece.rule);
    if (!r) return [{ ...piece, stack: null }];
    const { stacks, pick, every } = r.then, mine = pieces.filter((x) => x.part === piece.part && x.rule === r.id), start = mine[0].from, end = mine.at(-1).to;
    const last = every ? Math.max(0, Math.ceil((end - start) / every) - 1) : 0, slots = last && end - start - last * every < 4 ? last - 1 : last;
    const taken = turns.get(r.id) ?? turns.set(r.id, new Map()).get(r.id), out = [];
    for (let from = piece.from; from < piece.to;) {
      const slot = every ? Math.min(slots, Math.floor((from - start) / every)) : 0, to = slot < slots ? Math.min(piece.to, start + (slot + 1) * every) : piece.to, key = `${id} ${piece.part} ${slot}`;
      const turn = taken.get(key) ?? taken.set(key, taken.size).get(key);
      out.push({ ...piece, from, to, stack: choose(stacks, pick, turn, hash(`rule ${r.id}`)), turn });
      from = to;
    }
    return out;
  });
}
/** Where each of these rules fits on its own: { from, to, rule }. For a function, which no other rule stops. */
export const stretches = (rules, song) => rules.flatMap((r) => plan([r], song).filter((x) => x.rule !== null).map(({ from, to }) => ({ from, to, rule: r.id })));

// ---- the rules that are there at the start, for the buttons of a filled page
const where = (more) => ({ ...WHERE, ...more }), of = (is) => [{ is }];
const READY = [
  [where({ path: [{ is: "any" }, { is: "Drop" }], span: { edge: "end", bars: 4 } }), ["Chase", "Sparkle"], "fresh", 0],
  [where({ span: { edge: "start", bars: 2 } }), ["Strobe"], "order", 0],
  [where({}), ["Colour chase", "Rainbow", "Red"], "fresh", 16],
  [where({ path: of("Buildup") }), ["Violet", "Wave"], "order", 0],
  [where({ path: of("Breakdown") }), ["Cyan", "Blue"], "fresh", 16],
  [where({ path: of("Intro") }), ["Amber", "Warm white"], "chance", 0],
];
/** { rules, functions } with ids from `next()`. A name that the show does not have is left out. */
export function ready(stacks, next) {
  const id = (name) => stacks.find((x) => x.name === name)?.id;
  const rules = READY.reduce((list, [at, names, pick, every]) => list.toSpliced(placeFor(list, at), 0, { id: next(), where: at, then: { stacks: names.map(id).filter((x) => x !== undefined), pick, every } }), []);
  return { rules, functions: [{ id: next(), where: where({ span: { edge: "start", bars: 4 } }), then: { fn: "haze" } }] };
}
