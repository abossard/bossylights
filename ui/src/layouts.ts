import type { StoredLayout, View } from "./engine-api";

/** The layouts of the desk, in the order of their buttons in the bar. The desk starts in the first one (A 66). */
export const LAYOUTS = ["Show", "Programmer", "Patch", "Outputs", "Stage", "Song", "Engine"] as const;

/** A layout has 12 columns and 8 rows at first (A 78). */
const COLUMNS = 12;
const ROWS = 8;

type Region = StoredLayout["regions"][number];

/** The layout `name` of the desk as data: its grid, and the region of each view that it shows (A 67, A 78). Outputs is the output list with its setup and the frame. Show file and Why are views of their own. */
const desk = (name: string, regions: Region[]): StoredLayout => ({ name, columns: COLUMNS, rows: ROWS, regions });

/** The layouts of the desk are data like the layouts that the operator stored (A 78). */
const BUILT_IN: Record<(typeof LAYOUTS)[number], StoredLayout> = {
  Show: desk("Show", [
    { view: "Execute", at: [1, 1, 9, 8] },
    { view: "Masters", at: [10, 1, 3, 3] },
    { view: "Running", at: [10, 4, 3, 5] },
  ]),
  Programmer: desk("Programmer", [
    { view: "Programmer", at: [1, 1, 10, 6] },
    { view: "Attribute", at: [11, 1, 2, 6] },
    { view: "Fixture selection", at: [1, 7, 12, 2] },
  ]),
  Patch: desk("Patch", [
    { view: "Patch", at: [1, 1, 8, 8] },
    { view: "Why", at: [9, 1, 4, 8] },
  ]),
  Outputs: desk("Outputs", [
    { view: "Outputs", at: [1, 1, 12, 5] },
    { view: "Show file", at: [1, 6, 12, 3] },
  ]),
  Stage: desk("Stage", [
    { view: "Execute", at: [1, 1, 9, 8] },
    { view: "Running", at: [10, 1, 3, 8] },
  ]),
  Song: desk("Song", [
    { view: "Timeline", at: [1, 1, 12, 3] },
    { view: "Song list", at: [1, 4, 3, 5] },
    { view: "Phases", at: [4, 4, 4, 5] },
    { view: "Execute", at: [8, 4, 5, 3] },
    { view: "Running", at: [8, 7, 5, 2] },
  ]),
  Engine: desk("Engine", [{ view: "Engine", at: [1, 1, 12, 8] }]),
};

/** Whether `name` is the name of a layout of the desk. */
export const isDesk = (name: string): boolean => (LAYOUTS as readonly string[]).includes(name);

/** The layout `name` of the desk with its default regions. The operator gets them back with Reset layout (A 88). */
export const deskLayout = (name: string): StoredLayout | undefined => (isDesk(name) ? BUILT_IN[name as (typeof LAYOUTS)[number]] : undefined);

/**
 * The layouts of the bar, in the order of their buttons: the layouts of the desk, then the layouts that the operator stored.
 * A layout of the desk that the operator stored in place has its stored regions (A 86). The show file keeps it with the stored layouts, and the bar has one button for it.
 */
export function layoutsOf(stored: readonly StoredLayout[]): StoredLayout[] {
  return [...LAYOUTS.map((name) => stored.find((each) => each.name === name) ?? BUILT_IN[name]), ...stored.filter((each) => !isDesk(each.name))];
}

/** The name that "+" gives to a new layout: the smallest whole number, from the count of the layouts of the desk plus 1, that no layout button has as its name (A 87). */
export function nextNumber(names: readonly string[]): string {
  let number = LAYOUTS.length + 1;
  while (names.includes(String(number))) number += 1;
  return String(number);
}

/** The region of the view `view` in the layout `layout`: its column, its row, its columns and its rows. `undefined` when the layout does not show the view. */
export const regionOf = (layout: StoredLayout | undefined, view: View): Region["at"] | undefined => layout?.regions.find((region) => region.view === view)?.at;

/** Whether two layouts have the same columns, rows and regions. The order of the regions and the name do not count. */
export function sameLayout(a: StoredLayout, b: StoredLayout): boolean {
  return a.columns === b.columns && a.rows === b.rows && a.regions.length === b.regions.length && a.regions.every((region) => regionOf(b, region.view)?.join() === region.at.join());
}

/** The layout that shows: the layout with the changes of the operator while it differs from the layout as the show file holds it, else the layout as the show file holds it (A 86). */
export const shownOf = (edited: StoredLayout | undefined, held: StoredLayout | undefined): StoredLayout | undefined => (edited && (!held || !sameLayout(edited, held)) ? edited : (held ?? edited));

/** Whether the layout that shows has a change that is not stored. */
export const changedOf = (edited: StoredLayout | undefined, held: StoredLayout | undefined): boolean => edited !== undefined && held !== undefined && !sameLayout(edited, held);

/** The views of the desk, in the order of the list "View in this region". */
export const VIEWS: readonly View[] = ["Execute", "Masters", "Running", "Programmer", "Patch", "Outputs", "Show file", "Why", "Song list", "Attribute", "Fixture selection", "Phases", "Timeline", "Engine"];

/** A region with 1 row shows its view as a strip. */
export const isStrip = (at: Region["at"] | undefined): boolean => at?.[3] === 1;

/** Whether two regions share a cell. */
const covers = (a: Region["at"], b: Region["at"]): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** The regions of a layout as new values, so that a change of a region leaves the layout as it was. */
const copied = (layout: StoredLayout): StoredLayout["regions"] => layout.regions.map((region) => ({ view: region.view, at: [...region.at] as Region["at"] }));

/** The columns or the rows of a view: its first cell and its size. `axis` 0 is the columns and 1 is the rows. */
export type Axis = 0 | 1;

/**
 * The layout after a change of the size of `view` by 1 column or 1 row (`by` is 1 or -1), or the refusal as a text. These are the rules of `theorylab/src/round3/layouts.js`.
 * A view grows to the right or down. At that edge of the desk it grows to the left or up. The view at that side gives its column or its row: no view changes before each one can give.
 * A view that gets smaller leaves free cells. A view that touches the right edge or the bottom edge stays there when it gets smaller. A view has 1 column and 1 row at least.
 */
export function sizeView(layout: StoredLayout, view: View, axis: Axis, by: 1 | -1): StoredLayout | string {
  const regions = copied(layout);
  const region = regions.find((each) => each.view === view);
  if (!region) return `${view} does not show.`;
  const word = axis === 0 ? "column" : "row";
  const start = region.at[axis];
  const span = region.at[axis + 2];
  const atEnd = start + span - 1 === (axis === 0 ? layout.columns : layout.rows);
  if (by < 0) {
    if (span === 1) return `A view has 1 ${word} at least.`;
    if (atEnd && start > 1) region.at[axis] += 1;
    region.at[axis + 2] -= 1;
    return { ...layout, regions };
  }
  if (atEnd && start === 1) return `${view} fills each ${word} of the desk.`;
  const forward = !atEnd;
  const line = forward ? start + span : start - 1;
  const strip: Region["at"] = [...region.at];
  strip[axis] = line;
  strip[axis + 2] = 1;
  const giving = regions.filter((other) => other !== region && covers(other.at, strip));
  const full = giving.find((other) => other.at[axis + 2] === 1);
  if (full) return `No room: ${full.view} has 1 ${word}. Hide it or move it first.`;
  for (const other of giving) {
    if (forward) other.at[axis] += 1;
    other.at[axis + 2] -= 1;
  }
  if (!forward) region.at[axis] -= 1;
  region.at[axis + 2] += 1;
  return { ...layout, regions };
}

/** A layout has 6 to 16 columns and 4 to 12 rows. The first entry is the columns and the second entry is the rows. */
const GRID_LIMITS = [[6, 16], [4, 12]] as const;

/**
 * The layout after a change of its columns or its rows by 1 (`by` is 1 or -1), or the refusal as a text. These are the rules of `theorylab/src/round3/layouts.js`.
 * A new column or row is free. The limits have priority: a step past a limit gives the text of the limit, also when a view is in the last column or row.
 * A step to fewer columns or rows refuses when a view is in the last one, so no view changes.
 */
export function sizeGrid(layout: StoredLayout, axis: Axis, by: 1 | -1): StoredLayout | string {
  const [least, most] = GRID_LIMITS[axis];
  const word = axis === 0 ? "column" : "row";
  const to = (axis === 0 ? layout.columns : layout.rows) + by;
  if (to < least || to > most) return `A layout has ${least} to ${most} ${word}s.`;
  if (by < 0 && layout.regions.some((region) => region.at[axis] + region.at[axis + 2] - 1 > to)) return `A view is in the last ${word}. Move it or hide it first.`;
  return axis === 0 ? { ...layout, columns: to } : { ...layout, rows: to };
}

/** One cell of the grid of a layout: its column and its row, counted from 1. */
export type Cell = [column: number, row: number];

/** Whether a view covers the cell `cell`. */
const covered = (layout: StoredLayout, cell: Cell): boolean => layout.regions.some((region) => covers(region.at, [...cell, 1, 1]));

/** The cells of the grid that no view covers, row by row. */
export function freeCells(layout: StoredLayout): Cell[] {
  const cells: Cell[] = [];
  for (let row = 1; row <= layout.rows; row += 1) for (let column = 1; column <= layout.columns; column += 1) if (!covered(layout, [column, row])) cells.push([column, row]);
  return cells;
}

/** The layout without the view `view`. Its cells are free then. */
export const hideView = (layout: StoredLayout, view: View): StoredLayout => ({ ...layout, regions: copied(layout).filter((region) => region.view !== view) });

/** The free region at the free cell `cell`: from the cell to the right across the free cells of its row, then down across the free cells of all these columns. */
function freeRegion(layout: StoredLayout, [column, row]: Cell): Region["at"] {
  let columns = 0;
  while (column + columns <= layout.columns && !covered(layout, [column + columns, row])) columns += 1;
  const free = (at: number) => Array.from({ length: columns }, (_, each) => column + each).every((each) => !covered(layout, [each, at]));
  let rows = 1;
  while (row + rows <= layout.rows && free(row + rows)) rows += 1;
  return [column, row, columns, rows];
}

/** The layout after `view`, a view that does not show, takes the free region at the free cell `cell`, or the refusal as a text. */
export function showView(layout: StoredLayout, view: View, cell: Cell): StoredLayout | string {
  if (regionOf(layout, view)) return `${view} shows.`;
  if (covered(layout, cell)) return "The cell is not free.";
  return { ...layout, regions: [...copied(layout), { view, at: freeRegion(layout, cell) }] };
}

/** The layout after the view `other`, a view that is not `view`, takes the region of `view`. A view that shows changes places with `view`, and a view that does not show takes the region of `view` and `view` does not show then. */
export function putView(layout: StoredLayout, view: View, other: View): StoredLayout {
  const regions = copied(layout);
  const mine = regions.find((region) => region.view === view);
  const theirs = regions.find((region) => region.view === other);
  if (!mine) return layout;
  if (theirs) [mine.at, theirs.at] = [theirs.at, mine.at];
  else mine.view = other;
  return { ...layout, regions };
}

/** The layout after the first cell of `view` goes to the cell `cell`, or the refusal as a text. The view keeps its columns and its rows, and its new region may have cells of its old region. */
export function moveView(layout: StoredLayout, view: View, cell: Cell): StoredLayout | string {
  const regions = copied(layout);
  const region = regions.find((each) => each.view === view);
  if (!region) return `${view} does not show.`;
  const at: Region["at"] = [cell[0], cell[1], region.at[2], region.at[3]];
  if (at[0] + at[2] - 1 > layout.columns || at[1] + at[3] - 1 > layout.rows) return "The view goes past the edge of the desk.";
  if (regions.some((other) => other !== region && covers(other.at, at))) return "The view covers another view.";
  region.at = at;
  return { ...layout, regions };
}
