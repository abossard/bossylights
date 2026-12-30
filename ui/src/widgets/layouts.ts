// The layouts that come with the desk, and its dock. Only data. A stored layout takes the place of one of them.
import type { Layout } from "../fabric/grid";
import type { DeskLayout } from "../fabric/tables";

export const LAYOUTS: readonly [DeskLayout, ...DeskLayout[]] = [
  { of: "Patch", columns: 24, rows: 16, widgets: [{ key: 2, widget: "library", at: [0, 0, 4, 16] }, { key: 1, widget: "map", at: [4, 0, 16, 16] }, { key: 3, widget: "details", at: [20, 0, 4, 16] }] },
];

export const DOCK: Layout = {
  dock: true,
  columns: 48,
  rows: 2,
  widgets: [
    { key: 1, widget: "actions", at: [0, 0, 48, 1] },
    { key: 2, widget: "blackout", at: [0, 1, 4, 1] },
    { key: 7, widget: "layouts", at: [4, 1, 18, 1] },
    { key: 8, widget: "tap", at: [22, 1, 3, 1] },
    { key: 3, widget: "undo", at: [25, 1, 5, 1] },
    { key: 4, widget: "state", at: [32, 1, 5, 1] },
    { key: 9, widget: "stop", at: [37, 1, 3, 1] },
    { key: 5, widget: "release", at: [40, 1, 3, 1] },
    { key: 6, widget: "master", at: [43, 1, 5, 1] },
  ],
};
