// A channel is a number over all universes, counted from 0. An address is its text: the universe and the channel in it. Calculations only.
import type { ChannelNumbers, ChannelRun } from "../engine-api";
import { grouped } from "./grouped";

/** The channels of a universe. */
export const UNIVERSE = 512;

export const addressOf = (channel: number): ChannelNumbers => ({ universe: Math.floor(channel / UNIVERSE) + 1, address: (channel % UNIVERSE) + 1 });
export const channelOf = ({ universe, address }: ChannelNumbers) => (universe - 1) * UNIVERSE + address - 1;
export const universeOf = (channel: number) => addressOf(channel).universe;
/** The universes with a channel of these runs. A panel can leave channels free at the end of a universe, so its number of channels does not say this. */
export const universesOfRuns = (runs: readonly ChannelRun[]) => runs.flatMap(({ start, count }) => Array.from({ length: universeOf(start + count - 1) - universeOf(start) + 1 }, (_, at) => universeOf(start) + at));
/** As in "1/27". */
export const textOf = (channel: number) => { const { universe, address } = addressOf(channel); return `${universe}/${address}`; };
/** The channel of a typed address, or nothing when the text is none: 1/27, 1.27, 1,27 and 01/027 are the same. With `inUniverse`, a number alone is a channel of this universe. */
export function channelIn(text: string, inUniverse?: number): number | undefined {
  const [, typed, address] = /^(?:(\d+)[/.,])?(\d+)$/.exec(text.trim()) ?? [];
  const at = { universe: Number(typed ?? inUniverse), address: Number(address) };
  // The engine reads a universe number up to 65535.
  return at.universe >= 1 && at.universe <= 0xffff && at.address >= 1 && at.address <= UNIVERSE ? channelOf(at) : undefined;
}
/** Why a text is no address. */
export const addressFault = (text: string, inUniverse?: number) => (channelIn(text, inUniverse) === undefined ? `Address: 1 to ${UNIVERSE} · Example: 1/100` : undefined);

/** The channels of a fixture, from `start` to the one before `end`. */
export interface Used {
  id: number;
  start: number;
  end: number;
}
/** Whether free channels are between 2 fixtures. The rest of a universe is no gap when the next fixture has no room in it. */
const isGap = (before: Used, next: Used) => next.start !== before.end && !(next.start === Math.ceil(before.end / UNIVERSE) * UNIVERSE && next.start - before.end < next.end - next.start);
/** The fixtures of each universe where some of them have a gap between them, by their addresses. `over`: they are 1 line over the universes. */
export function withGaps(fixtures: readonly Used[], over: boolean): Used[][] {
  const line = [...fixtures].sort((a, b) => a.start - b.start);
  const lines = over ? [line] : [...grouped(line, ({ start }) => universeOf(start)).values()];
  return lines.filter((each) => each.some((next, at) => at > 0 && isGap(each[at - 1]!, next)));
}
