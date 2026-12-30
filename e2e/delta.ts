// The reads of the DMX output of a workflow test.
import { sent } from "./api";

/** Each channel that is not 0, with its value, for example { "1/21": 5 }. */
export type Lit = Record<string, number>;

/** The channels of `bytes` that are not 0: the values of an output from address 1 of universe `first` on. */
export const litOf = (first: number, bytes: number[]): Lit =>
  Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`${first + Math.floor(at / 512)}/${(at % 512) + 1}`, value]] : [])));

/**
 * What `output` sends: its first universe, whether it sends each channel of `universes`, and each channel that is not 0. With no `universes`, it sends 1 or more.
 * A set of universes can have a gap: each channel has the universe that the engine names.
 */
export async function litAt(engine: string, output: number, universes?: number[]) {
  const { universes: parts, bytes } = await sent(engine, output);
  const from = parts.map((_, n) => parts.slice(0, n).reduce((sum, [, channels]) => sum + channels, 0));
  const lit: Lit = Object.assign({}, ...parts.map(([universe, channels], n) => litOf(universe, bytes.slice(from[n], from[n] + channels))));
  return { first: parts[0][0], full: universes ? bytes.length === universes.length * 512 : bytes.length >= 512, lit };
}
