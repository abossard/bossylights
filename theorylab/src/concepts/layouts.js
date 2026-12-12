import { roundTwoShow } from "../round2/show.js";

// A layout is data. The desk reads it: columns and rows of the desk, then one region for each view.
// `at` is [column, row, columns, rows], as a control on a page of Execute.
// `size` is how much the view shows: "strip" (one line), "compact" or "full".
// `pin` keeps a region in each layout and out of Move.

const A_FRAME = {
  columns: "88px minmax(0, 1fr) 232px 148px",
  rows: "30px 232px minmax(0, 1fr) 66px 132px",
  regions: [
    { id: "status", view: "status", at: [1, 1, 4, 1], size: "strip", pin: true },
    { id: "rail", view: "views", at: [1, 2, 1, 2], size: "strip", pin: true },
    { id: "lock", view: "lock", at: [1, 4, 1, 2], size: "strip", pin: true },
    { id: "main", view: "execute", at: [2, 2, 1, 2], size: "full" },
    { id: "top", view: "visualizer", at: [3, 2, 2, 1], size: "compact" },
    { id: "context", view: "context", at: [3, 3, 2, 1], size: "compact" },
    { id: "masters", view: "masters", at: [2, 4, 1, 2], size: "compact", pin: true },
    { id: "tempo", view: "tempo", at: [3, 4, 1, 1], size: "strip", pin: true },
    { id: "running", view: "running", at: [3, 5, 1, 1], size: "compact", pin: true },
    { id: "blackout", view: "blackout", at: [4, 4, 1, 2], size: "full", pin: true },
  ],
};
const a = (name, main, changes = {}) => ({
  name,
  columns: A_FRAME.columns,
  rows: A_FRAME.rows,
  regions: A_FRAME.regions.map((r) => (r.id === "main" ? { ...r, view: main } : changes[r.id] ? { ...r, view: changes[r.id] } : r)),
});

export const CONCEPT_A = {
  id: "a",
  name: "Concept A",
  title: "Fixed desk",
  density: "dense",
  switch: "views",
  layouts: [
    a("Execute", "execute"),
    a("Programmer", "programmer", { context: "why" }),
    a("Patch", "patch", { context: "why" }),
    a("Outputs", "outputs", { context: "monitor" }),
    a("Visualizer", "visualizer", { top: "monitor", context: "programmer" }),
    a("DMX monitor", "monitor", { context: "why" }),
    a("Show file", "showfile", { context: "layoutdata" }),
  ],
};

const B_COLUMNS = "repeat(12, minmax(0, 1fr))";
const B_ROWS = "repeat(8, minmax(0, 1fr)) 76px";
const B_BAR = [
  { id: "blackout", view: "blackout", at: [1, 9, 2, 1], size: "strip", pin: true },
  { id: "layouts", view: "layouts", at: [3, 9, 6, 1], size: "strip", pin: true },
  { id: "hand", view: "programmer", at: [9, 9, 2, 1], size: "strip", pin: true },
  { id: "grand", view: "masters", at: [11, 9, 2, 1], size: "strip", pin: true },
];
const b = (name, regions) => ({ name, columns: B_COLUMNS, rows: B_ROWS, regions: [...regions.map((r, i) => ({ id: `r${i + 1}`, size: "full", ...r })), ...B_BAR] });

export const CONCEPT_B = {
  id: "b",
  name: "Concept B",
  title: "Free workspace",
  density: "sparse",
  switch: "layouts",
  layouts: [
    b("Show", [
      { view: "execute", at: [1, 1, 8, 8] },
      { view: "visualizer", at: [9, 1, 4, 3] },
      { view: "masters", at: [9, 4, 4, 3], size: "compact" },
      { view: "running", at: [9, 7, 4, 2], size: "compact" },
    ]),
    b("Program", [
      { view: "programmer", at: [1, 1, 7, 8] },
      { view: "visualizer", at: [8, 1, 5, 5] },
      { view: "execute", at: [8, 6, 5, 3], size: "compact" },
    ]),
    b("Patch", [
      { view: "patch", at: [1, 1, 9, 8] },
      { view: "why", at: [10, 1, 3, 4] },
      { view: "monitor", at: [10, 5, 3, 4], size: "compact" },
    ]),
    b("Outputs", [
      { view: "outputs", at: [1, 1, 6, 5] },
      { view: "showfile", at: [1, 6, 6, 3] },
      { view: "monitor", at: [7, 1, 6, 8] },
    ]),
    b("Stage", [
      { view: "visualizer", at: [1, 1, 12, 6] },
      { view: "execute", at: [1, 7, 8, 2], size: "compact" },
      { view: "tempo", at: [9, 7, 4, 2], size: "compact" },
    ]),
    b("Data", [
      { view: "layoutdata", at: [1, 1, 6, 8] },
      { view: "visualizer", at: [7, 1, 6, 4] },
      { view: "running", at: [7, 5, 6, 4], size: "compact" },
    ]),
  ],
};

// Round 2: the frame of B, a status line under the bar, and a fixed region at the right edge
// of the layouts for a show. It holds Running, and the Cue stack options when that tool is on.
const R2_ROWS = "repeat(8, minmax(0, 1fr)) 76px 40px";
const R2_BAR = [...B_BAR, { id: "status", view: "status", at: [1, 10, 12, 1], size: "strip", pin: true }];
const r2 = (name, regions) => ({ name, columns: B_COLUMNS, rows: R2_ROWS, regions: [...regions.map((r, i) => ({ id: `r${i + 1}`, size: "full", ...r })), ...R2_BAR] });

export const CONCEPT_R2 = {
  id: "r2",
  source: "round-2",
  name: "Round 2",
  title: "Free workspace for show running",
  density: "sparse",
  switch: "layouts",
  store: "bossylights-desk-round-2-layouts",
  show: roundTwoShow,
  layouts: [
    r2("Show", [
      { view: "execute", at: [1, 1, 9, 8] },
      { view: "visualizer", at: [10, 1, 3, 3], size: "compact", mode: "2D" },
      { id: "side", view: "side", at: [10, 4, 3, 5], pin: true },
    ]),
    r2("Programmer", [
      { view: "centre", at: [1, 1, 10, 7] },
      { view: "rail", at: [11, 1, 2, 7] },
      { view: "selection", at: [1, 8, 12, 1], size: "strip" },
    ]),
    r2("Patch", [
      { view: "patch", at: [1, 1, 7, 8] },
      { view: "why", at: [8, 1, 5, 6] },
      { view: "monitor", at: [8, 7, 5, 2], size: "compact" },
    ]),
    r2("Outputs", [
      { view: "outputs", at: [1, 1, 6, 5] },
      { view: "showfile", at: [1, 6, 6, 3] },
      { view: "monitor", at: [7, 1, 6, 8] },
    ]),
    r2("Stage", [
      { view: "visualizer", at: [1, 1, 9, 4], mode: "3D" },
      { view: "execute", at: [1, 5, 9, 4], size: "compact" },
      { id: "side", view: "side", at: [10, 1, 3, 8], pin: true },
    ]),
    r2("Data", [
      { view: "layoutdata", at: [1, 1, 6, 8] },
      { view: "visualizer", at: [7, 1, 6, 4], mode: "2D" },
      { view: "running", at: [7, 5, 6, 4], size: "compact" },
    ]),
  ],
};

export const CONCEPTS = { a: CONCEPT_A, b: CONCEPT_B, r2: CONCEPT_R2 };
