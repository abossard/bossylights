// Where the buttons of a page go when one of them moves or gets another size, or when the page does. Calculations only. The engine checks the result.
import type { GridCell } from "../engine-api";

export interface Spot { id: number; cell: GridCell; columns: number; rows: number }
export interface Size { columns: number; rows: number }

const fits = ({ cell: [column, row], columns, rows }: Spot, size: Size) => column >= 1 && row >= 1 && column + columns - 1 <= size.columns && row + rows - 1 <= size.rows;
const cross = (a: Spot, b: Spot) => a.cell[0] < b.cell[0] + b.columns && b.cell[0] < a.cell[0] + a.columns && a.cell[1] < b.cell[1] + b.rows && b.cell[1] < a.cell[1] + a.rows;

const cellsOf = ({ columns, rows }: Size) => Array.from({ length: columns * rows }, (_, at): GridCell => [1 + (at % columns), 1 + Math.floor(at / columns)]);

/** The free place for `spot` that is nearest to where it is. */
function nearest(spot: Spot, taken: readonly Spot[], size: Size): Spot | undefined {
  const far = ({ cell }: Spot) => Math.abs(cell[0] - spot.cell[0]) + Math.abs(cell[1] - spot.cell[1]);
  const free = cellsOf(size).map((cell): Spot => ({ ...spot, cell })).filter((each) => fits(each, size) && !taken.some((other) => cross(each, other)));
  return free.reduce<Spot | undefined>((best, each) => (best && far(best) <= far(each) ? best : each), undefined);
}

/** Each of `loose` at the nearest free place beside `fixed`, the largest first. Undefined: they need more room. */
function settle(loose: readonly Spot[], fixed: readonly Spot[], size: Size): readonly Spot[] | undefined {
  const done = [...fixed];
  for (const spot of [...loose].sort((a, b) => b.columns * b.rows - a.columns * a.rows)) {
    const to = nearest(spot, done, size);
    if (!to) return undefined;
    done.push(to);
  }
  return done;
}

/** The spot at its place on the page: one that hangs over the right or the lower edge goes back onto it. */
const onPage = (spot: Spot, size: Size): Spot => ({ ...spot, cell: [Math.max(1, Math.min(spot.cell[0], size.columns - spot.columns + 1)), Math.max(1, Math.min(spot.cell[1], size.rows - spot.rows + 1))] });

/** The spot on a cell that `spot` needs for its new size. A change of the size moves no other button. */
export function inTheWay(spot: Spot, spots: readonly Spot[], size: Size): Spot | undefined {
  const was = spots.find(({ id }) => id === spot.id);
  if (!was || (was.columns === spot.columns && was.rows === spot.rows)) return undefined;
  const to = onPage(spot, size);
  return spots.find((each) => each.id !== spot.id && cross(each, to));
}

/** The spots of the page after `spot` went to its new place, with those that made room. 2 of the same size change places. Undefined: there is no room. */
export function placed(spot: Spot, spots: readonly Spot[], size: Size): readonly Spot[] | undefined {
  const to = onPage(spot, size);
  if (!fits(to, size)) return undefined;
  const was = spots.find(({ id }) => id === spot.id);
  const others = spots.filter(({ id }) => id !== spot.id);
  const below = others.filter((each) => cross(each, to));
  const [one] = below;
  if (was && one && below.length === 1 && one.columns === was.columns && one.rows === was.rows && to.columns === was.columns && to.rows === was.rows) {
    const swapped = [...others.filter((each) => each !== one), { ...to, cell: one.cell }, { ...one, cell: was.cell }];
    return swapped;
  }
  return settle(below, [to, ...others.filter((each) => !below.includes(each))], size);
}

/** The spots on a page of another size: those outside of it go to the nearest free place. Undefined: they need more room. */
export const regridded = (spots: readonly Spot[], size: Size) => settle(spots.filter((each) => !fits(each, size)), spots.filter((each) => fits(each, size)), size);

/** The first free place of this size, row by row from the cell `from` on, and then from the start. */
export function nextFree(spots: readonly Spot[], size: Size, need: Size, from?: GridCell): GridCell | undefined {
  const cells = cellsOf(size);
  const start = Math.max(0, cells.findIndex((cell) => cell[0] === from?.[0] && cell[1] === from[1]));
  return [...cells.slice(start), ...cells.slice(0, start)].find((cell) => { const at = { id: 0, cell, ...need }; return fits(at, size) && !spots.some((other) => cross(at, other)); });
}
