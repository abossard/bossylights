// The selected things: 1 list of ids for each kind. Calculations only.

/** `from` is the thing of the last press: Shift selects the row from it. */
export interface Selection {
  ids: readonly number[];
  from?: number;
}
export const NOTHING: Selection = { ids: [] };

/** `more`: Command, for 1 more thing or 1 less. `row`: Shift, for all things from the last press to this one. */
export type How = "only" | "more" | "row";

/** The selection after a press on `id`. `row` has the things in the order in which the operator sees them. */
export function pressed(was: Selection, id: number, how: How, row: readonly number[]): Selection {
  const [from, to] = [row.indexOf(was.from ?? id), row.indexOf(id)];
  if (how === "row" && from >= 0 && to >= 0) return { ids: row.slice(Math.min(from, to), Math.max(from, to) + 1), from: was.from ?? id };
  if (how === "more") return { ids: was.ids.includes(id) ? was.ids.filter((each) => each !== id) : [...was.ids, id], from: id };
  return { ids: [id], from: id };
}

/** The selection with only the things that `isThere`. */
export const kept = (was: Selection, isThere: (id: number) => boolean): Selection => (was.ids.every(isThere) ? was : { ...was, ids: was.ids.filter(isThere) });
