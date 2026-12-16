// Round 3: a layout is data, and the operator changes it in the desk.
// A layout: its name, the columns and rows of the desk grid, then one region for each view.
// `at` is [column, row, columns, rows], as a control on a page of Execute.
// A view shows one time in a layout at most, so the name of the view is the name of its region.
// A region can hold options of its view, for example `mode` of the Visualizer.

// The views that a layout can show, in the order of the list in the Layout options.
export const VIEW_NAMES = {
  execute: "Execute",
  running: "Running",
  masters: "Masters",
  tempo: "Tempo",
  visualizer: "Visualizer",
  centre: "Programmer",
  rail: "Attribute",
  selection: "Fixture selection",
  patch: "Patch",
  why: "Why",
  monitor: "DMX monitor",
  outputs: "Outputs",
  showfile: "Show file",
  layoutdata: "Layout as data",
};

const layout = (name, regions) => ({ name, columns: 12, rows: 8, regions });

// The layouts of the desk. The operator cannot change them: Store layout keeps a change under a new name.
export const DESK_LAYOUTS = [
  layout("Show", [
    { view: "execute", at: [1, 1, 9, 8] },
    { view: "visualizer", at: [10, 1, 3, 3], mode: "2D" },
    { view: "running", at: [10, 4, 3, 5] },
  ]),
  layout("Programmer", [
    { view: "centre", at: [1, 1, 10, 6] },
    { view: "rail", at: [11, 1, 2, 6] },
    { view: "selection", at: [1, 7, 12, 2] },
  ]),
  layout("Patch", [
    { view: "patch", at: [1, 1, 8, 8] },
    { view: "why", at: [9, 1, 4, 5] },
    { view: "monitor", at: [9, 6, 4, 3] },
  ]),
  layout("Outputs", [
    { view: "outputs", at: [1, 1, 6, 5] },
    { view: "showfile", at: [1, 6, 6, 3] },
    { view: "monitor", at: [7, 1, 6, 8] },
  ]),
  layout("Stage", [
    { view: "visualizer", at: [1, 1, 9, 4], mode: "3D" },
    { view: "execute", at: [1, 5, 9, 4] },
    { view: "running", at: [10, 1, 3, 8] },
  ]),
  layout("Why", [
    { view: "why", at: [1, 1, 5, 6] },
    { view: "monitor", at: [6, 1, 7, 3] },
    { view: "running", at: [6, 4, 7, 3] },
    { view: "selection", at: [1, 7, 12, 2] },
  ]),
];
export const MOST_STORED = 16;
export const isDeskLayout = (name) => DESK_LAYOUTS.some((l) => l.name === name);

// How much a view shows comes from its region: one row is a strip, a small region is compact.
const FULL = { execute: [5, 5], visualizer: [5, 4], patch: [6, 6] };
export function sizeOf(region) {
  const [, , cols, rows] = region.at;
  if (rows === 1) return "strip";
  const [needCols, needRows] = FULL[region.view] ?? [3, 3];
  return cols >= needCols && rows >= needRows ? "full" : "compact";
}

// ---- calculations on a layout. Each gives a new layout, or a refusal as text.
const copy = (value) => JSON.parse(JSON.stringify(value));
const covers = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const nameOf = (view) => VIEW_NAMES[view] ?? view;
export const regionOf = (l, view) => l.regions.find((r) => r.view === view);
export const viewAt = (l, col, row) => l.regions.find((r) => covers(r.at, [col, row, 1, 1]));

export function freeCells(l) {
  const cells = [];
  for (let row = 1; row <= l.rows; row += 1) for (let col = 1; col <= l.columns; col += 1) if (!viewAt(l, col, row)) cells.push({ col, row });
  return cells;
}

// The largest free region that starts at a free cell: to the right first, then down.
export function freeRegion(l, col, row) {
  let cols = 0;
  while (col + cols <= l.columns && !viewAt(l, col + cols, row)) cols += 1;
  let rows = 1;
  const rowFree = (r) => Array.from({ length: cols }, (_, i) => col + i).every((c) => !viewAt(l, c, r));
  while (row + rows <= l.rows && rowFree(row + rows)) rows += 1;
  return [col, row, cols, rows];
}

const inGrid = (l, col, row) => Number.isInteger(col) && Number.isInteger(row) && col >= 1 && col <= l.columns && row >= 1 && row <= l.rows;

// Show a view at a free cell. It fills the free region there.
export function place(l, view, col, row) {
  if (regionOf(l, view)) return `${nameOf(view)} shows in this layout.`;
  if (!inGrid(l, col, row)) return "The cell is outside the desk.";
  if (viewAt(l, col, row)) return "The cell is not free.";
  const next = copy(l);
  next.regions.push({ view, at: freeRegion(l, col, row) });
  return next;
}

// Put another view in the region of a view. Two views that show change places.
export function swap(l, view, other) {
  if (view === other) return l;
  const next = copy(l);
  const mine = regionOf(next, view);
  const theirs = regionOf(next, other);
  if (theirs) [mine.at, theirs.at] = [theirs.at, mine.at];
  else next.regions[next.regions.indexOf(mine)] = { view: other, at: mine.at };
  return next;
}

export function hide(l, view) {
  const next = copy(l);
  next.regions = next.regions.filter((r) => r.view !== view);
  return next;
}

// Move a view: its first cell goes to a free cell. The rule of a control in Execute (A 33).
export function move(l, view, col, row) {
  const next = copy(l);
  const region = regionOf(next, view);
  const at = [col, row, region.at[2], region.at[3]];
  if (col + at[2] - 1 > l.columns || row + at[3] - 1 > l.rows) return "The view goes past the edge of the desk.";
  if (next.regions.some((r) => r !== region && covers(r.at, at))) return "The view covers another view.";
  region.at = at;
  return next;
}

// Change the size of a view by one column or one row. `axis` 0 is columns, 1 is rows.
// A view grows to the right or down. At that edge of the desk it grows to the left or up.
// The view at that side gives its column or row. A view that gets smaller leaves free cells.
export function size(l, view, axis, by) {
  const next = copy(l);
  const region = regionOf(next, view);
  const most = axis === 0 ? l.columns : l.rows;
  const word = axis === 0 ? "column" : "row";
  const start = region.at[axis];
  const span = region.at[axis + 2];
  const atEnd = start + span - 1 === most;
  if (by < 0) {
    if (span === 1) return `A view has 1 ${word} at least.`;
    if (atEnd && start > 1) region.at[axis] += 1;
    region.at[axis + 2] -= 1;
    return next;
  }
  if (atEnd && start === 1) return `${nameOf(view)} fills each ${word} of the desk.`;
  const forward = !atEnd;
  const line = forward ? start + span : start - 1;
  const strip = [...region.at];
  strip[axis] = line;
  strip[axis + 2] = 1;
  for (const other of next.regions) {
    if (other === region || !covers(other.at, strip)) continue;
    if (other.at[axis + 2] === 1) return `No room: ${nameOf(other.view)} has 1 ${word}. Hide it or move it first.`;
    if (forward) other.at[axis] += 1;
    other.at[axis + 2] -= 1;
  }
  if (!forward) region.at[axis] -= 1;
  region.at[axis + 2] += 1;
  return next;
}

// The grid of a layout: its columns and rows. A new column or row is free. A column or row with a view stays.
export const GRID_LIMITS = [[6, 16], [4, 12]];
export function grid(l, axis, by) {
  const key = axis === 0 ? "columns" : "rows";
  const word = axis === 0 ? "column" : "row";
  const to = l[key] + by;
  if (to < GRID_LIMITS[axis][0] || to > GRID_LIMITS[axis][1]) return `A layout has ${GRID_LIMITS[axis][0]} to ${GRID_LIMITS[axis][1]} ${word}s.`;
  if (by < 0 && l.regions.some((r) => r.at[axis] + r.at[axis + 2] - 1 > to)) return `A view is in the last ${word}. Make it smaller first.`;
  return { ...copy(l), [key]: to };
}

// Why a text is not a layout. The view "Layout as data" and the stored layouts use it.
export function faultOf(l) {
  if (!l || typeof l.name !== "string" || !l.name.trim()) return "A layout has a name.";
  if (!Number.isInteger(l.columns) || !Number.isInteger(l.rows)) return "A layout has columns and rows.";
  if (!Array.isArray(l.regions)) return "A layout has a list of regions.";
  for (const [i, r] of l.regions.entries()) {
    if (!VIEW_NAMES[r.view]) return `The desk has no view "${r.view}".`;
    if (!Array.isArray(r.at) || r.at.length !== 4 || r.at.some((n) => !Number.isInteger(n) || n < 1)) return `${nameOf(r.view)}: "at" is column, row, columns, rows.`;
    if (r.at[0] + r.at[2] - 1 > l.columns || r.at[1] + r.at[3] - 1 > l.rows) return `${nameOf(r.view)} goes past the edge of the desk.`;
    if (l.regions.findIndex((x) => x.view === r.view) !== i) return `${nameOf(r.view)} shows 2 times.`;
    if (l.regions.some((x, j) => j < i && covers(x.at, r.at))) return `${nameOf(r.view)} covers another view.`;
  }
  return "";
}

export const sameLayout = (a, b) => JSON.stringify({ ...a, name: "" }) === JSON.stringify({ ...b, name: "" });
