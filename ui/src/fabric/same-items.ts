import { createMemo } from "solid-js";

/** A list whose items stay the same objects while nothing in them is other, and that stays the same list while each item stays at its place. So a row, a button that he holds, a drag on it and the place of a scrolled list stay. A `For` with a `fallback` makes the fallback new for each new empty list, so an empty list also stays the same one. */
export const createSameItems = <T>(of: () => readonly T[]) => createMemo<readonly T[]>((was) => {
  const known = new Map(was.map((item) => [JSON.stringify(item), item]));
  const now = of().map((item) => known.get(JSON.stringify(item)) ?? item);
  return now.length === was.length && now.every((item, at) => item === was[at]) ? was : now;
}, []);
