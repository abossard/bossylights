// The DMX address as the place of a fixture. A spot is a channel over all universes, counted from 0.
import { createEffect, createSignal, onCleanup, type Accessor } from "solid-js";
import { addressOf, channelIn, textOf, UNIVERSE, universeOf, withGaps } from "./channels";
import type { Ask, DeskHand, Place } from "./hand";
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
/** What a new type or a new mode of these fixtures needs, in words. */
export const newSettings = (before: readonly Things["Fixture"][], shows: Pick<Shows, "get">) => newAddresses(before, shows) ?? `${before.length} ${before.length === 1 ? "fixture needs" : "fixtures need"} new settings. See Fixture details`;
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

export const ADDRESS: Place<number> = {
  name: "DMX map",
  takes: "Fixture",
  room: async (items, spot, { places }) => {
    // A fixture of the show goes exactly there, or the engine says why it cannot.
    if ("refs" in items) return { at: spot ?? 0 };
    const { at: [at, ...more], why } = await places(items, spot);
    return at === undefined ? { at: spot ?? 0, why: why ?? `There is no free place${spot === undefined ? "" : ` from ${textOf(spot)} on`}` } : { at, more };
  },
  edits: (items, at, { get }) => {
    if ("new" in items) return [patch(items.new, at)];
    if ("copies" in items) return [copy(items.copies, items.quantity, at)];
    return at === lowest(items.refs, get) ? [] : [move(items.refs, at)];
  },
};

/** Where things go from a typed address. `instead`: they cannot start there, in words, and `at` is the next free address. */
export type Typed = { at: number; more?: readonly number[] | undefined; instead?: string | undefined } | { why: string };

/** The channels of the first of the things, or 0 when it can continue in the next universe. */
const firstChannels = (items: Items, get: Ask["get"]) => {
  if ("new" in items) return "panel" in items.new.of ? 0 : items.new.channels;
  const [first] = (refsOf(items) ?? []).flatMap(({ id }) => get({ kind: "Fixture", id }) ?? []).sort((a, b) => startOf(a) - startOf(b));
  const channels = first?.runs.reduce((sum, { count }) => sum + count, 0) ?? 0;
  return channels > UNIVERSE ? 0 : channels;
};

/** The rule of a typed address, for Add, Place, Move and Copy: the things start there, or at the next free address, and he sees which before he presses. */
export async function typedRoom(items: Items, at: number, { get, places }: Ask): Promise<Typed> {
  const end = (at % UNIVERSE) + firstChannels(items, get);
  const { at: [first, ...more], why } = await places(items, at);
  if (first === undefined) return { why: why ?? `There is no free place from ${textOf(at)} on` };
  return { at: first, more, instead: first === at ? undefined : `${textOf(at)} ${end > UNIVERSE ? "does not fit" : "is used"}` };
}
/** As in "5/14 is used, next free 5/73". */
export const nextFreeWords = (instead: string, at: number) => `${instead}, next free ${textOf(at)}`;

/** The address that he types for fixtures that wait for a press on a spot. `patch` is another list after each change of the patch. */
export function createHeldAddress(desk: { hand: DeskHand; ask: Ask; patch: Accessor<unknown>; failed: (error: unknown) => void }) {
  const [text, type] = createSignal("");
  createEffect(() => { if (!desk.hand.waits()) type(""); });
  /** A channel alone is in the universe of the first fixture that he holds, as in its address cell. New fixtures: universe 1. */
  const universe = () => { const items = desk.hand.waits(); const held = items && refsOf(items); return held ? universeOf(lowest(held, desk.ask.get)) : 1; };
  const asked = () => { const items = desk.hand.waits(), at = channelIn(text(), universe()); return items && at !== undefined ? { items, at } : undefined; };
  const [room, setRoom] = createSignal<Typed>();
  createEffect(() => {
    desk.patch();
    const now = asked();
    if (!now) { setRoom(undefined); return; }
    let isLast = true;
    onCleanup(() => { isLast = false; });
    typedRoom(now.items, now.at, desk.ask).then((answer) => isLast && setRoom(answer), desk.failed);
  });
  return {
    type, room, universe,
    /** Puts them where the typed address says. False: he still holds them. */
    put: async () => {
      const now = asked();
      const answer = now && (await typedRoom(now.items, now.at, desk.ask));
      return answer !== undefined && "at" in answer && desk.hand.type(ADDRESS, answer.at);
    },
  };
}
