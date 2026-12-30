// The DMX address as the place of a fixture. A spot is a channel over all universes, counted from 0.
import type { ChannelNumbers } from "../engine-api";
import type { Ask, Place } from "./hand";
import type { Edit, NewFixtures, Ref, Things } from "./things";

/** The channels of a universe. */
export const UNIVERSE = 512;

const addressOf = (channel: number): ChannelNumbers => ({ universe: Math.floor(channel / UNIVERSE) + 1, address: (channel % UNIVERSE) + 1 });
const channelOf = ({ universe, address }: ChannelNumbers) => (universe - 1) * UNIVERSE + address - 1;
/** As in "1/27": the universe and the address in it. */
export const textOf = (channel: number) => { const { universe, address } = addressOf(channel); return `${universe}/${address}`; };
/** The channel of a typed address, or nothing when the text is none. */
export function channelIn(text: string): number | undefined {
  const [, universe, address] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(text) ?? []).map(Number);
  return universe !== undefined && address !== undefined && address <= UNIVERSE ? channelOf({ universe, address }) : undefined;
}

export const universeOf = (channel: number) => addressOf(channel).universe;
/** The first channel of a fixture. */
export const startOf = ({ runs }: Things["Fixture"]) => runs[0]?.start ?? 0;
/** The first channel of some fixtures. */
export const lowest = (fixtures: readonly Ref[], get: Ask["get"]) => Math.min(...fixtures.map(({ id }) => { const fixture = get({ kind: "Fixture", id }); return fixture ? startOf(fixture) : Infinity; }));

const patch = (fixtures: NewFixtures, at: number): Edit => ({ Do: { Patch: { fixtures, at: addressOf(at) } } });
const move = (fixtures: readonly Ref[], at: number): Edit => ({ Do: { Move: { fixtures, at: addressOf(at) } } });

export const ADDRESS: Place<number> = {
  name: "DMX map",
  takes: "Fixture",
  first: 0,
  room: async (items, spot, { freePlace }) => {
    // A fixture of the show goes exactly there, or the engine says why it cannot.
    if ("refs" in items) return { at: spot };
    const { at, why } = await freePlace(addressOf(spot), items.new.channels);
    return at ? { at: channelOf(at) } : { at: spot, why: why ?? `There is no free place${spot === 0 ? "" : ` from ${textOf(spot)} on`}` };
  },
  edits: (items, at, { get }) => {
    if ("new" in items) return [patch(items.new, at)];
    return at === lowest(items.refs, get) ? [] : [move(items.refs, at)];
  },
};
