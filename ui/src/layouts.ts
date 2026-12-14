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

/** The region of the view `view` in the layout `name`: its column, its row, its columns and its rows. `undefined` when the layout does not show the view. */
export const regionOf = (stored: readonly StoredLayout[], name: string, view: View): Region["at"] | undefined =>
  layoutsOf(stored).find((layout) => layout.name === name)?.regions.find((region) => region.view === view)?.at;
