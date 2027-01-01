// A place in a song: where something happens. Data and calculations only. The engine decides where a place fits.

export type Label = "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro";
/** `is: null` is any phase. */
type Step = { is: Label | null; not: boolean };
/** As a rule of the engine has it. `path` is a row of phases that follow each other, `at` the one in which it plays. */
export type Place = {
  path: Step[];
  at: number;
  span: { edge: "Start" | "End"; bars: number } | null;
  nth: { Number: number } | "Last" | null;
  bpm: { least: number | null; most: number | null } | null;
};
/** A phase of a song, in bars from 0. */
export type Part = { is: Label | null; from: number; to: number };
/** Why the engine says that a place does not fit a phase. */
type WhyNot = { Step: number } | "Nth" | "Tempo";

export const LABELS: readonly Label[] = ["Intro", "Buildup", "Drop", "Breakdown", "Outro"];

/** A step fits a phase. A step with `not` also fits where the song has no phase: before the first and after the last. */
const fits = (step: Step, part: Part | undefined) => {
  if (!part) return step.not;
  if (part.is === null) return step.is === null && !step.not;
  return (step.is === null || step.is === part.is) !== step.not;
};

// ---- in words
const ORDINALS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
const barWords = (n: number) => (n === 1 ? "bar" : `${n} bars`);
/** "a Drop", "an Intro", "any phase" */
export const aPhase = (label: Label | null) => (label === null ? "any phase" : `${/^[AEIOU]/.test(label) ? "an" : "a"} ${label}`);
const tempoWords = ({ least, most }: NonNullable<Place["bpm"]>) => {
  if (least && most) return least === most ? `${least} BPM` : `${least} to ${most} BPM`;
  return least ? `${least} BPM or more` : `${most} BPM or less`;
};
/** The phases beside the lit one, the nearest first, so the sentence keeps their order. */
const beside = (steps: Step[], word: string, far: string) => steps.map((step, i) => {
  if (i === 0) return step.not ? ` that does not come ${word} ${aPhase(step.is)}` : ` ${word} ${aPhase(step.is)}`;
  return `, with ${step.not ? `no ${step.is ?? "phase"}` : aPhase(step.is)} ${far}`;
}).join("");

/** "In the last 4 bars of a Buildup before a Drop" */
export function say({ path, at, span, nth, bpm }: Place): string {
  const lit = path[at]!;
  const before = beside(path.slice(0, at).reverse(), "after", "before that");
  const after = beside(path.slice(at + 1), "before", "after that");
  const number = nth === null ? "" : nth === "Last" ? "last" : (ORDINALS[nth.Number] ?? `${nth.Number}th`);
  let name = number ? `the ${number} ${lit.is}` : aPhase(lit.is);
  if (lit.not) name = number ? `the ${number} phase of each kind but ${aPhase(lit.is)}` : `each phase but ${aPhase(lit.is)}`;
  if (lit.is === null) name = number ? `the ${number} phase of its kind` : "each phase";
  // Some bars before or after a phase, in any phase: "In the last 4 bars before a Drop".
  const free = lit.is === null && span !== null && !number && (before !== "" || after !== "");
  const bars = span ? `the ${span.edge === "Start" ? "first" : "last"} ${barWords(span.bars)}` : "";
  return `In ${bars}${free ? "" : `${span ? " of " : ""}${name}`}${before}${before && after ? "," : ""}${after}${bpm ? `, at ${tempoWords(bpm)}` : ""}`;
}

const flat = ({ path, at, span, nth, bpm }: Place) => JSON.stringify([path.map((step) => [step.is, step.not]), at, span && [span.edge, span.bars], nth, bpm && [bpm.least, bpm.most]]);
/** Do the 2 places say the same? */
export const samePlace = (a: Place, b: Place) => flat(a) === flat(b);

// ---- what the operator draws
/** The span for the bars `from` to `to` of a phase of `n` bars. It counts from the nearer end, and all bars are no span. */
export function spanOf(from: number, to: number, n: number): Place["span"] {
  const span = from <= n - to ? { edge: "Start" as const, bars: to } : { edge: "End" as const, bars: n - from };
  return span.bars >= n ? null : span;
}
/** An end of the bars that the operator can move. The start of the first bars stays, and so does the end of the last bars. */
export type End = "start" | "end";
export const movingEnds = (span: Place["span"]): readonly End[] => (span === null ? ["start", "end"] : span.edge === "Start" ? ["end"] : ["start"]);
/** The span after the operator draws the bars `from` to `to` over `span`. An end that stays keeps its place, so the first bars never become the last bars in 1 step. */
export const redrawn = (span: Place["span"], from: number, to: number, n: number): Place["span"] => spanOf(span?.edge === "Start" ? 0 : from, span?.edge === "End" ? n : to, n);
/** Music comes in phrases: a drag over a song means 1, 2, 4, 8, 16 or 32 bars. */
const phrase = (bars: number) => [2, 4, 8, 16, 32, 64].reduce((best, each) => (Math.abs(each - bars) < Math.abs(best - bars) ? each : best), 1);

/** The place that a drag draws over `parts`, from bar `b0` of the phase `i0` to bar `b1` of the phase `i1`. Over 2 phases or more it is the row of them, and it plays where the drag ends. */
export function drawn(parts: readonly Part[], i0: number, b0: number, i1: number, b1: number): Place {
  const rest = { nth: null, bpm: null };
  const first = Math.min(i0, i1);
  if (i0 !== i1) return { ...rest, path: parts.slice(first, Math.max(i0, i1) + 1).map(({ is }) => ({ is, not: false })), at: i1 - first, span: null };
  const part = parts[i0]!;
  const n = part.to - part.from;
  const near = (bar: number) => Math.max(0, Math.min(n, Math.round(bar - part.from)));
  let from = Math.min(near(b0), near(b1));
  let to = Math.max(near(b0), near(b1));
  if (from === to) {
    if (to === n) from -= 1;
    else to += 1;
  }
  const span = spanOf(from, to, n);
  return { ...rest, path: [{ is: part.is, not: false }], at: 0, span: span && phrase(span.bars) < n ? { edge: span.edge, bars: phrase(span.bars) } : null };
}

/** The bars of the phase `part` that the span of the place takes. */
export function barsOf({ span }: Place, part: { from: number; to: number }): { from: number; to: number } {
  if (!span) return { from: part.from, to: part.to };
  return span.edge === "Start" ? { from: part.from, to: Math.min(part.to, part.from + span.bars) } : { from: Math.max(part.from, part.to - span.bars), to: part.to };
}

/** How much a place says about the phases, the number and the tempo. */
const says = ({ path, nth, bpm }: Place) => path.filter((step) => step.is !== null).length + (nth ? 1 : 0) + (bpm ? 1 : 0);
const width = ({ span }: Place) => span?.bars ?? Infinity;
/** The position of a new place in the list, as `place_for` of the engine: a place with fewer bars stays above it. Among the others, it goes above the first one with more bars, or with the same bars that says no more. */
export function placeFor(places: readonly Place[], place: Place): number {
  const bars = width(place);
  const first = places.findIndex((each) => width(each) > bars || (width(each) === bars && says(each) <= says(place)));
  const below = places.reduce((after, each, i) => (width(each) < bars ? i + 1 : after), 0);
  return Math.max(first < 0 ? places.length : first, below);
}

/** The phase that most often comes before (`by` -1) or after (`by` 1) a phase with this label in these songs. */
export function usual(songs: readonly { parts: readonly Part[] }[], label: Label | null, by: -1 | 1): Label {
  const count = new Map<Label, number>();
  for (const { parts } of songs) {
    parts.forEach((part, i) => {
      const next = label !== null && part.is === label ? parts[i + by]?.is : undefined;
      if (next && next !== label) count.set(next, (count.get(next) ?? 0) + 1);
    });
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (by < 0 ? "Buildup" : "Breakdown");
}

// ---- while the song plays
/** Which blocks of the row fit at `bar`: `on`, and `part`, the phase of the lit block.
 * With `ahead` the row is under way: the lit block is a later phase, and the blocks before it are over or play now. */
export function along({ path, at }: Place, parts: readonly Part[], bar: number, ahead: boolean): { on: boolean[]; part: number } {
  const now = parts.findIndex((part) => part.from <= bar && bar < part.to);
  if (now < 0) return { on: path.map(() => false), part: -1 };
  let part = now;
  if (ahead && !fits(path[at]!, parts[now])) {
    for (let k = at - 1; k >= 0; k--) {
      if (path.slice(0, k + 1).every((step, j) => fits(step, parts[now + j - k]))) {
        part = now + at - k;
        break;
      }
    }
  }
  return { on: path.map((step, k) => fits(step, parts[part + k - at])), part };
}

/** Why the place does not fit the phase `part`, as names with values: what the song has there. `k`: the block of the row that says it. */
export function whyNot({ path, at }: Place, why: WhyNot, parts: readonly Part[], part: number, bpm: number | undefined): { k: number; text: string } {
  const here = parts[part];
  if (!here) return { k: at, text: "Song: over" };
  const nameOf = (of: Part | undefined) => (of ? (of.is ?? "no name") : "none");
  if (why === "Nth") return { k: at, text: `Not now · Phase: ${nameOf(here)} ${parts.slice(0, part + 1).filter(({ is }) => is === here.is).length}` };
  if (why === "Tempo") return { k: at, text: bpm === undefined ? "Tempo: none" : `Tempo: ${Math.round(bpm)} BPM` };
  const k = why.Step;
  if (k === at) return { k, text: `Not now · Phase: ${nameOf(here)}` };
  // The rule and what the engine says about it come in 2 messages: for a moment they can be of 2 places.
  if (!path[k]) return { k: at, text: "" };
  const far = Math.abs(k - at);
  const where = far > 1 ? `${far} phases ${k < at ? "before" : "after"}` : k < at ? "Before it" : "After it";
  return { k, text: `Not now · ${where}: ${nameOf(parts[part + k - at])}` };
}
