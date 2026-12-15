import type { StoredLayout, View } from "./engine-api";

/** The layouts of the desk, in the order of their buttons in the bar. The desk starts in the first one (A 66). */
export const LAYOUTS = ["Show", "Programmer", "Patch", "Outputs", "Stage"] as const;

/** A layout has 12 columns and 8 rows at first (A 78). */
const COLUMNS = 12;
const ROWS = 8;

type Region = StoredLayout["regions"][number];

/** The layout `name` of the desk as data: its grid, and the region of each view that it shows (A 67, A 78). Outputs is the output list with its setup, the show file controls and the frame. */
const desk = (name: string, regions: Region[]): StoredLayout => ({ name, columns: COLUMNS, rows: ROWS, regions });

const WHOLE = (view: View): Region[] => [{ view, at: [1, 1, COLUMNS, ROWS] }];

/** The layouts of the desk are data like the layouts that the operator stored (A 78). */
const BUILT_IN: Record<(typeof LAYOUTS)[number], StoredLayout> = {
  Show: desk("Show", [
    { view: "Execute", at: [1, 1, 9, 8] },
    { view: "Masters", at: [10, 1, 3, 3] },
    { view: "Running", at: [10, 4, 3, 5] },
  ]),
  Programmer: desk("Programmer", WHOLE("Programmer")),
  Patch: desk("Patch", WHOLE("Patch")),
  Outputs: desk("Outputs", WHOLE("Outputs")),
  Stage: desk("Stage", [
    { view: "Execute", at: [1, 1, 9, 8] },
    { view: "Running", at: [10, 1, 3, 8] },
  ]),
};

/** The layouts of the bar, in the order of their buttons: the layouts of the desk, then the layouts that the operator stored. The engine stores no layout with the name of a layout of the desk (A 76). */
export function layoutsOf(stored: readonly StoredLayout[]): StoredLayout[] {
  return [...LAYOUTS.map((name) => BUILT_IN[name]), ...stored];
}

/** The region of the view `view` in the layout `layout`: its column, its row, its columns and its rows. `undefined` when the layout does not show the view. */
export const regionOf = (layout: StoredLayout | undefined, view: View): Region["at"] | undefined => layout?.regions.find((region) => region.view === view)?.at;

/** A region with 1 row shows its view as a strip. */
export const isStrip = (at: Region["at"] | undefined): boolean => at?.[3] === 1;

/** Whether two regions share a cell. */
const covers = (a: Region["at"], b: Region["at"]): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** The columns or the rows of a view: its first cell and its size. `axis` 0 is the columns and 1 is the rows. */
export type Axis = 0 | 1;

/**
 * The layout after a change of the size of `view` by 1 column or 1 row (`by` is 1 or -1), or the refusal as a text. These are the rules of `theorylab/src/round3/layouts.js`.
 * A view grows to the right or down. At that edge of the desk it grows to the left or up. The view at that side gives its column or its row: no view changes before each one can give.
 * A view that gets smaller leaves free cells. A view that touches the right edge or the bottom edge stays there when it gets smaller. A view has 1 column and 1 row at least.
 */
export function sizeView(layout: StoredLayout, view: View, axis: Axis, by: 1 | -1): StoredLayout | string {
  const regions = layout.regions.map((region) => ({ view: region.view, at: [...region.at] as Region["at"] }));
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
