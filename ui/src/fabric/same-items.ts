import { createMemo } from "solid-js";

/** A list whose items stay the same objects while nothing in them is other, so a row, a drag on it and the place of a scrolled list stay. */
export const createSameItems = <T>(of: () => readonly T[]) => createMemo<readonly T[]>((was) => {
  const known = new Map(was.map((item) => [JSON.stringify(item), item]));
  return of().map((item) => known.get(JSON.stringify(item)) ?? item);
}, []);
