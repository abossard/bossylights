// The numbers of the fixtures that the operator sees and selects by. No 2 fixtures have the same one. Calculations only.
import { LIMITS } from "../engine-api";
import { rangeFault, readNumber } from "../kit/number";
import { startOf } from "./address";
import type { Edit, Ref, Things } from "./things";

type Fixture = Things["Fixture"];

/** The number that a new fixture gets when nobody types one. */
export const nextNumber = (all: readonly Fixture[]) => Math.max(0, ...all.map(({ number }) => number)) + 1;
/** Why `count` fixtures cannot have the numbers from the text on. `but`: the ids of the fixtures that get them. */
export function numberFault(text: string, all: readonly Fixture[], count: number, but: readonly number[] = []): string | undefined {
  const [least, most] = LIMITS.fixture_number;
  const fault = rangeFault(text, { least, most: most - count + 1, whole: true });
  if (fault !== undefined) return fault;
  const first = readNumber(text)!;
  const used = all.find(({ id, number }) => !but.includes(id) && number >= first && number < first + count);
  return used && `The fixture ${used.name} already has the number ${used.number}`;
}
/** The fixtures get the numbers from the typed one on. */
export const numbersFrom = (fixtures: readonly Ref[], text: string): Edit[] => [{ Do: { Number: { fixtures, first: readNumber(text)! } } }];
/** The first number when the names end in numbers that follow each other, are free and are not the numbers of now, as for Wash 101 to 112. */
export function numberInName(fixtures: readonly Fixture[], all: readonly Fixture[]): number | undefined {
  const list = [...fixtures].sort((a, b) => startOf(a) - startOf(b));
  const numbers = list.map(({ name }) => Number(/ (\d+)$/.exec(name)?.[1]));
  const [first = 0] = numbers;
  const isNew = numbers.some((number, at) => number !== list[at]!.number);
  return first > 1 && isNew && numbers.every((number, at) => number === first + at) && numberFault(String(first), all, list.length, list.map(({ id }) => id)) === undefined ? first : undefined;
}
