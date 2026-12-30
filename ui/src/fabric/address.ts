// The DMX address as the place of a fixture. A spot is a channel over all universes, counted from 0.
import { addressOf, channelIn, channelOf, textOf, universeOf, withGaps } from "./channels";
import type { Ask, Place } from "./hand";
import type { Change, Shows } from "./tables";
import { refsOf, type Edit, type Items, type NewFixtures, type Ref, type Things } from "./things";

/** The first channel of a fixture. */
export const startOf = ({ runs }: Things["Fixture"]) => runs[0]?.start ?? 0;
/** The first channel of some fixtures. */
export const lowest = (fixtures: readonly Ref[], get: Ask["get"]) => Math.min(...fixtures.map(({ id }) => { const fixture = get({ kind: "Fixture", id }); return fixture ? startOf(fixture) : Infinity; }));

const patch = (fixtures: NewFixtures, at: number): Edit => ({ Do: { Patch: { fixtures, at: addressOf(at) } } });
const copy = (fixtures: readonly Ref[], quantity: number, at: number): Edit => ({ Do: { Copy: { fixtures, quantity, at: addressOf(at) } } });
const move = (fixtures: readonly Ref[], at: number): Edit => ({ Do: { Move: { fixtures, at: addressOf(at) } } });

/** He types the address of fixtures: the first one goes there, and the others follow with no gap. A channel alone is in the universe `inUniverse`. */
export const typedMove = (fixtures: readonly Ref[], text: string, inUniverse: number): Edit[] => {
  const channel = channelIn(text, inUniverse);
  return channel === undefined ? [] : [{ Do: { Move: { fixtures, at: addressOf(channel), inLine: fixtures.length > 1 } } }];
};

const usedBy = (fixtures: readonly Ref[], { get }: Pick<Shows, "get">) =>
  fixtures.flatMap(({ id }) => { const fixture = get({ kind: "Fixture", id }); const last = fixture?.runs.at(-1); return fixture && last ? [{ id, start: startOf(fixture), end: last.start + last.count }] : []; });
/** How many of these fixtures have another address now than `before`, in words. */
export function newAddresses(before: readonly Things["Fixture"][], { get }: Pick<Shows, "get">): string | undefined {
  const moved = before.filter((fixture) => { const now = get({ kind: "Fixture", id: fixture.id }); return now && startOf(now) !== startOf(fixture); }).length;
  return moved === 0 ? undefined : `${moved} ${moved === 1 ? "fixture has" : "fixtures have"} a new address`;
}
/** Moves the fixtures together in each universe, or with `over` in 1 line over their universes. */
export const closeGaps = (over: boolean): Change => ({
  edits: (refs, show) => {
    const used = usedBy(refs, show);
    const lines = over && new Set(used.map(({ start }) => universeOf(start))).size < 2 ? [] : withGaps(used, over).map((line) => line.map(({ id }) => ({ kind: "Fixture" as const, id })));
    return lines.length > 0 ? [{ Do: { CloseGaps: { lines } } }] : [];
  },
  none: "There are no gaps",
  did: newAddresses,
});

/** The channels of the first new fixture. */
const channelsOf = (items: Items, get: Ask["get"]) => ("new" in items ? items.new.channels : (get(refsOf(items)![0]!)?.channels ?? 1));

export const ADDRESS: Place<number> = {
  name: "DMX map",
  takes: "Fixture",
  first: 0,
  room: async (items, spot, { get, freePlace }) => {
    // A fixture of the show goes exactly there, or the engine says why it cannot.
    if ("refs" in items) return { at: spot };
    const { at, why } = await freePlace(addressOf(spot), channelsOf(items, get));
    return at ? { at: channelOf(at) } : { at: spot, why: why ?? `There is no free place${spot === 0 ? "" : ` from ${textOf(spot)} on`}` };
  },
  edits: (items, at, { get }) => {
    if ("new" in items) return [patch(items.new, at)];
    if ("copies" in items) return [copy(items.copies, items.quantity, at)];
    return at === lowest(items.refs, get) ? [] : [move(items.refs, at)];
  },
};
