// A rule says where in a song something happens. Data and calculations only: no screen, no clock, and nothing of the desk or of Auto-DJ.
//
// A rule: { id, where, then }. `then` is what the user of the library does there, and no function here reads it.
// where: { path: [step], at, span, nth, bpm }
//   step: { is: "Drop" | ... | "any", not?: true }. `path` is a row of phases that follow each other. `at` is the step where the rule plays.
//   span: null (the full phase) | { edge: "start" | "end", bars }
//   nth: null | 2 (only the second phase of this kind in the song) | -1 (only the last one)
//   bpm: null | [least, most], each can be null
// A song: { bpm, parts: [{ is, from, to }] }, in bars from 0.
// The top rule of the list wins. `placeFor` puts a new rule below each rule with fewer bars, and above the first rule that says no more than it.

export const LABELS = ["Intro", "Buildup", "Drop", "Breakdown", "Outro"];
export const WHERE = { path: [{ is: "Drop" }], at: 0, span: null, nth: null, bpm: null };

const isKind = (step, part) => step.is === "any" || part?.is === step.is;
/** A step fits a phase. A step with `not` also fits where the song has no phase: before the first and after the last. */
export const fits = (step, part) => (step.not ? !isKind(step, part) : !!part && isKind(step, part));
/** Which phase of its kind the phase `i` is: 1 for the first Drop. */
export const countOf = (parts, i) => parts.slice(0, i + 1).filter((p) => p.is === parts[i].is).length;
const isLast = (parts, i) => parts.findLastIndex((p) => p.is === parts[i].is) === i;

/** The bars of the phase `i` where `where` plays, as { from, to }, or why it does not: { why, step, bpm }. */
export function inPart(where, song, i) {
  const { path, at, span, nth, bpm } = where, { parts } = song, part = parts[i];
  if (!fits(path[at], part)) return { why: "phase", step: path[at] };
  for (const [k, step] of path.entries()) if (k !== at && !fits(step, parts[i + k - at])) return { why: k < at ? "after" : "before", step };
  if (nth && (nth < 0 ? !isLast(parts, i) : countOf(parts, i) !== nth)) return { why: "nth", nth };
  if (bpm && ((bpm[0] && song.bpm < bpm[0] - 0.5) || (bpm[1] && song.bpm > bpm[1] + 0.5))) return { why: "bpm", bpm };
  if (!span) return { from: part.from, to: part.to };
  return span.edge === "start" ? { from: part.from, to: Math.min(part.to, part.from + span.bars) } : { from: Math.max(part.from, part.to - span.bars), to: part.to };
}

/** The song as pieces from its start to its end: { from, to, part, rule, under }. `rule` is the id of the rule that plays, or null. `under`: the ids of the rules that also fit there. */
export function plan(rules, song) {
  return song.parts.flatMap((part, i) => {
    const here = rules.filter((r) => !r.off).map((r) => ({ id: r.id, ...inPart(r.where, song, i) })).filter((x) => x.why === undefined);
    const cuts = [...new Set([part.from, part.to, ...here.flatMap((x) => [x.from, x.to])])].sort((a, b) => a - b);
    const pieces = cuts.slice(0, -1).map((from, k) => {
      const [rule = null, ...under] = here.filter((x) => x.from <= from && from < x.to).map((x) => x.id);
      return { from, to: cuts[k + 1], part: i, rule, under };
    });
    return pieces.reduce((out, x) => { const last = out.at(-1); if (last?.rule === x.rule) out[out.length - 1] = { ...last, to: x.to, under: [...new Set([...last.under, ...x.under])] }; else out.push(x); return out; }, []);
  });
}
export const pieceAt = (pieces, bar) => pieces.find((x) => x.from <= bar && bar < x.to) ?? null;
/** The next piece after `bar` with another rule than now, with `inBars` until it starts. */
export function nextPiece(pieces, bar) {
  const now = pieceAt(pieces, bar)?.rule ?? null, next = pieces.find((x) => x.from > bar && x.rule !== null && x.rule !== now);
  return next ? { ...next, inBars: next.from - bar } : null;
}
/** What the rule does at `bar`: { is: "plays" } | { is: "off" } | { is: "under", by } | { is: "later", inBars } | { is: "not", why, step, bpm, nth }. */
export function explain(rule, pieces, song, bar) {
  if (rule.off) return { is: "off" };
  const now = pieceAt(pieces, bar);
  if (now?.rule === rule.id) return { is: "plays" };
  if (now?.under.includes(rule.id)) return { is: "under", by: now.rule };
  const next = pieces.find((x) => x.from > bar && x.rule === rule.id);
  if (next) return { is: "later", inBars: next.from - bar };
  if (!now) return { is: "not", why: "end" };
  const here = inPart(rule.where, song, now.part);
  return { is: "not", ...(here.why === undefined ? { why: "bars" } : here) };
}

/** How much a rule says about the phases, the number and the tempo. */
export const exactness = ({ path, nth, bpm }) => path.filter((s) => s.is !== "any").length + (nth ? 1 : 0) + (bpm ? 1 : 0);
/** How many bars of a phase a rule takes. */
const width = ({ span }) => span?.bars ?? Infinity;
/** The place of a new rule in the list. A rule with fewer bars stays above it. Among the others, it goes above the first one with more bars, or with the same bars that says no more. */
export const placeFor = (rules, where) => {
  const bars = width(where), says = exactness(where), i = rules.findIndex((r) => width(r.where) > bars || (width(r.where) === bars && exactness(r.where) <= says));
  return Math.max(i < 0 ? rules.length : i, rules.findLastIndex((r) => width(r.where) < bars) + 1);
};

// ---- the choice from a list
const mix = (a, b) => { let x = Math.imul((a ^ (b * 0x9e3779b1)) >>> 0, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; return (x ^ (x >>> 16)) >>> 0; };
export const PICKS = { chance: "Random", order: "In order", fresh: "Random, no repeat" };
/** The item of turn `n` (from 0). The same `seed` and `n` give the same item, so the desk can say the next one before it comes. */
export function choose(list, pick, n, seed = 1) {
  if (list.length < 2) return list[0] ?? null;
  if (pick === "order") return list[n % list.length];
  if (pick === "chance") return list[mix(seed, n) % list.length];
  let at = mix(seed, 0) % list.length;
  for (let turn = 1; turn <= n; turn++) at = (at + 1 + (mix(seed, turn) % (list.length - 1))) % list.length;
  return list[at];
}

// ---- what a hand draws
/** Do the 2 places say the same? */
export const sameWhere = (x, y) => flat(x) === flat(y);
const flat = ({ path, at, span, nth, bpm }) => JSON.stringify([path.map((s) => [s.is, !!s.not]), at, span && [span.edge, span.bars], nth, bpm]);
/** The span for the bars `from` to `to` of a phase of `n` bars. It counts from the nearer end, and all bars are no span. */
export const spanOf = (from, to, n) => { const span = from <= n - to ? { edge: "start", bars: to } : { edge: "end", bars: n - from }; return span.bars >= n ? null : span; };
/** Music comes in phrases: a hand that draws over a song means 1, 2, 4, 8, 16 or 32 bars. */
const phrase = (bars) => [1, 2, 4, 8, 16, 32, 64].reduce((best, x) => (Math.abs(x - bars) < Math.abs(best - bars) ? x : best));
/** The place that a hand draws over `parts`, from bar `b0` of the phase `i0` to bar `b1` of the phase `i1`. Over 2 phases or more it is the row of them, and it plays where the hand ends. */
export function drawn(parts, i0, b0, i1, b1) {
  if (i0 !== i1) return { ...WHERE, path: parts.slice(Math.min(i0, i1), Math.max(i0, i1) + 1).map((p) => ({ is: p.is })), at: i1 - Math.min(i0, i1) };
  const part = parts[i0], n = part.to - part.from, near = (b) => Math.max(0, Math.min(n, Math.round(b - part.from)));
  let [from, to] = [near(b0), near(b1)].sort((x, y) => x - y);
  if (from === to) to === n ? (from -= 1) : (to += 1);
  const span = spanOf(from, to, n);
  return { ...WHERE, path: [{ is: part.is }], span: span && (phrase(span.bars) < n ? { edge: span.edge, bars: phrase(span.bars) } : null) };
}
/** The phase that most often comes before (`by` -1) or after (`by` 1) a phase with this label in these songs. */
export function usual(songs, label, by) {
  const count = new Map();
  for (const { parts } of songs) parts.forEach((p, i) => { const next = p.is === label && parts[i + by]?.is; if (next && next !== label) count.set(next, (count.get(next) ?? 0) + 1); });
  return [...count].sort((x, y) => y[1] - x[1])[0]?.[0] ?? (by < 0 ? "Buildup" : "Breakdown");
}

// ---- a rule while the song plays
/** Why `where` does not fit the phase that the song is in at `bar`: { k: the block of the row that says it, text }, or null when it fits this phase. */
export function reason(where, song, bar) {
  const { parts } = song, i = parts.findIndex((p) => p.from <= bar && bar < p.to), { path, at } = where;
  if (i < 0) return { k: at, text: "The song is over" };
  const x = inPart(where, song, i), part = parts[i];
  if (x.why === undefined) return null;
  if (x.why === "phase") return { k: at, text: `Not now: the song is in ${a(part.is)}` };
  if (x.why === "nth") return { k: at, text: `Not now: this is ${part.is} ${countOf(parts, i)}` };
  if (x.why === "bpm") return { k: at, text: `This song has ${Math.round(song.bpm)} BPM` };
  const k = path.indexOf(x.step), far = Math.abs(k - at), { is, not } = x.step, gap = `${far} phases ${x.why === "after" ? "before" : "after"}`;
  if (not) return { k, text: far > 1 ? `${a(is, true)} is ${gap} this ${part.is}` : x.why === "after" ? `This ${part.is} comes after ${a(is)}` : `${a(is, true)} comes after this ${part.is}` };
  return { k, text: far > 1 ? `No ${is} is ${gap} this ${part.is}` : x.why === "after" ? `This ${part.is} does not come after ${a(is)}` : `No ${is === "any" ? "phase" : is} comes after this ${part.is}` };
}
/** Which blocks of the row fit at `bar`: { on, part: the phase of the lit block }.
 * With `ahead` the row is under way: the lit block is a later phase, and the blocks before it are over or play now. */
export function along(where, song, bar, ahead) {
  const { path, at } = where, { parts } = song, now = parts.findIndex((p) => p.from <= bar && bar < p.to);
  if (now < 0) return { on: path.map(() => false), part: -1 };
  let part = now;
  if (ahead && !fits(path[at], parts[now])) for (let k = at - 1; k >= 0; k--) if (path.slice(0, k + 1).every((step, j) => fits(step, parts[now + j - k]))) { part = now + at - k; break; }
  return { on: path.map((step, k) => fits(step, parts[part + k - at])), part };
}

// ---- in words
const ORDINALS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
export const ordinal = (n) => (n < 0 ? "last" : ORDINALS[n] ?? `${n}th`);
export const bars = (n) => (n === 1 ? "bar" : `${n} bars`);
export const a = (label, first) => { const words = label === "any" ? "any phase" : `${/^[AEIOU]/.test(label) ? "an" : "a"} ${label}`; return first ? words[0].toUpperCase() + words.slice(1) : words; };
export const tempo = ([least, most]) => (least && most ? (least === most ? `${least} BPM` : `${least} to ${most} BPM`) : least ? `${least} BPM or more` : `${most} BPM or less`);
/** The phases beside the lit one, the nearest first, so the sentence keeps their order. */
const beside = (steps, word, far) => steps.map((s, i) => (i === 0 ? (s.not ? ` that does not come ${word} ${a(s.is)}` : ` ${word} ${a(s.is)}`) : `, with ${s.not ? `no ${s.is === "any" ? "phase" : s.is}` : a(s.is)} ${far}`)).join("");
/** "In the last 4 bars of a Buildup before a Drop" */
export function say({ path, at, span, nth, bpm }) {
  const lit = path[at], before = beside(path.slice(0, at).reverse(), "after", "before that"), after = beside(path.slice(at + 1), "before", "after that");
  const name = lit.is === "any" ? (nth ? `the ${ordinal(nth)} phase of its kind` : "each phase") : lit.not ? `each phase but ${a(lit.is)}` : nth ? `the ${ordinal(nth)} ${lit.is}` : a(lit.is);
  // Some bars before or after a phase, in any phase: "In the last 4 bars before a Drop".
  const free = lit.is === "any" && span && !nth && (before || after);
  return `In ${span ? `the ${span.edge === "start" ? "first" : "last"} ${bars(span.bars)}` : ""}${free ? "" : `${span ? " of " : ""}${name}`}${before}${before && after ? "," : ""}${after}${bpm ? `, at ${tempo(bpm)}` : ""}`;
}
