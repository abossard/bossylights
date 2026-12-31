// The selected things: 1 list of ids for each kind. The fixtures and the groups belong together. Calculations only.
import { ALL, type Taker, type Ref } from "./things";

/** `from` is the thing of the last press: Shift selects the row from it. */
export interface Selection<Id = number> {
  ids: readonly Id[];
  from?: Id;
}
export const NOTHING: Selection<never> = { ids: [] };

/** `more`: Command, for 1 more thing or 1 less. `row`: Shift, for all things from the last press to this one. */
export type How = "only" | "more" | "row";

/** The selection after a press on `id`. `row` has the things in the order in which the operator sees them. */
export function pressed<Id>(was: Selection<Id>, id: Id, how: How, row: readonly Id[]): Selection<Id> {
  const [from, to] = [row.indexOf(was.from ?? id), row.indexOf(id)];
  if (how === "row" && from >= 0 && to >= 0) return { ids: row.slice(Math.min(from, to), Math.max(from, to) + 1), from: was.from ?? id };
  if (how === "more") return { ids: was.ids.includes(id) ? was.ids.filter((each) => each !== id) : [...was.ids, id], from: id };
  return { ids: [id], from: id };
}

/** The selection with only the things that `isThere`. */
export const kept = (was: Selection, isThere: (id: number) => boolean): Selection => (was.ids.every(isThere) ? was : { ...was, ids: was.ids.filter(isThere) });

/** The selected fixtures and groups. A group is selected with its fixtures. */
export type Rig = Readonly<Record<"Fixture" | "Group", Selection>>;
type FixturesOf = (group: number) => readonly number[];

/**
 * The fixtures and the groups after `next` is the selection of 1 of them. `more`: he added to the selection from before, or took from it.
 * A press on a fixture ends the selected groups. With `more`, a group with no fixture stays, because only its own card can select it.
 */
export function together(was: Rig, kind: keyof Rig, next: Selection, more: boolean, fixturesOf: FixturesOf): Rig {
  if (kind === "Fixture") return { Fixture: next, Group: more ? kept(was.Group, (id) => fixturesOf(id).length === 0) : NOTHING };
  const inGroups = new Set(was.Group.ids.flatMap(fixturesOf));
  const single = more ? was.Fixture.ids.filter((id) => !inGroups.has(id)) : [];
  return { Fixture: { ids: [...new Set([...single, ...next.ids.flatMap(fixturesOf)])] }, Group: next };
}

/** What a value goes to: the selected groups, then the selected fixtures that are in none of them. A value of a group is also for the fixtures that come into it later. */
export function targetsOf({ Fixture, Group }: Rig, fixturesOf: FixturesOf): Ref<"Fixture" | "Group">[] {
  const inGroups = new Set(Group.ids.flatMap(fixturesOf));
  return [...Group.ids.map((id) => (id === ALL.id ? ALL : { kind: "Group" as const, id })), ...Fixture.ids.filter((id) => !inGroups.has(id)).map((id) => ({ kind: "Fixture" as const, id }))];
}

/** The same things as the engine takes them: 1 for each selected pixel. */
export const eachPart = (to: readonly Taker[]) => to.flatMap(({ kind, id, parts }) => (parts ? parts.map((part) => ({ kind, id, part })) : [{ kind, id }]));

/** 1 number or 1 range, for example "101", "101 to 112" or "112-101". */
const NAMED = String.raw`\d+(?:\s*(?:to|-)\s*\d+)?`;
const NUMBERS = new RegExp(String.raw`^[\s,]*${NAMED}(?:[\s,]+${NAMED})*[\s,]*$`, "i");

/** The fixtures that `text` names, in its order, so "132 to 101" goes down. A wrong text names no fixture: `why` says what is wrong with it. */
export function idsIn(text: string, fixtures: readonly { id: number; number: number }[]): { ids: number[] } | { why: string } {
  if (!NUMBERS.test(text)) return { why: "Type numbers, for example 1 to 4, 9" };
  const named = [...text.matchAll(new RegExp(NAMED, "gi"))].map(([written]) => {
    const [from, to = from] = written.match(/\d+/g)!.map(Number) as [number, number?];
    const [low, high, way] = from <= to ? [from, to, 1] : [to, from, -1];
    const ids = fixtures.filter(({ number }) => number >= low && number <= high).sort((a, b) => way * (a.number - b.number)).map(({ id }) => id);
    return { written, ids };
  });
  const missing = named.filter(({ ids }) => ids.length === 0).map(({ written }) => written);
  return missing.length > 0 ? { why: `No fixture has the number ${missing.join(", ")}` } : { ids: [...new Set(named.flatMap(({ ids }) => ids))] };
}

/** The thing after the last selected one, or with -1 the one before it. After the last one comes the first one. */
export function beside(was: readonly number[], ids: readonly number[], by: 1 | -1): number | undefined {
  const at = ids.indexOf(was.at(-1) ?? 0);
  return at < 0 ? ids.at(by > 0 ? 0 : -1) : ids[(at + by + ids.length) % ids.length];
}
