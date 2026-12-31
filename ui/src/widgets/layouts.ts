// The layouts that come with the desk, and its dock. Only data. A stored layout takes the place of one of them.
import type { Layout } from "../fabric/grid";
import type { DeskLayout } from "../fabric/tables";

export const LAYOUTS: readonly [DeskLayout, ...DeskLayout[]] = [
  { of: "Show", columns: 24, rows: 16, widgets: [{ key: 1, widget: "things", at: [0, 0, 4, 16] }, { key: 2, widget: "page", at: [4, 0, 12, 16] }, { key: 3, widget: "rig", at: [16, 0, 4, 3] }, { key: 4, widget: "running", at: [20, 0, 4, 3] }, { key: 7, widget: "cues", at: [16, 3, 8, 8] }, { key: 5, widget: "preview", at: [16, 11, 4, 5] }, { key: 6, widget: "button", at: [20, 11, 4, 5] }] },
  { of: "Programmer", columns: 24, rows: 16, controller: "programmer", widgets: [{ key: 8, widget: "things", at: [0, 0, 4, 16], closed: true }, { key: 1, widget: "rig", at: [0, 0, 18, 4] }, { key: 2, widget: "channels", at: [0, 4, 18, 9] }, { key: 3, widget: "selection", at: [0, 13, 12, 3] }, { key: 4, widget: "hand", at: [12, 13, 6, 3] }, { key: 5, widget: "cues", at: [18, 0, 6, 10] }, { key: 6, widget: "palettes", at: [18, 10, 6, 6] }, { key: 7, widget: "fx", at: [18, 10, 6, 6], closed: true }] },
  { of: "Patch", columns: 24, rows: 16, widgets: [{ key: 2, widget: "library", at: [0, 0, 4, 16] }, { key: 1, widget: "map", at: [4, 0, 16, 16] }, { key: 3, widget: "details", at: [20, 0, 4, 16] }] },
  { of: "I/O", columns: 24, rows: 16, widgets: [{ key: 1, widget: "inputs", at: [0, 0, 4, 16] }, { key: 2, widget: "things", at: [0, 6, 4, 10], closed: true }, { key: 3, widget: "controller", at: [4, 0, 7, 16], closed: true }, { key: 4, widget: "connections", at: [4, 0, 15, 16] }, { key: 5, widget: "ioDetails", at: [19, 0, 5, 16] }] },
  { of: "Stage", columns: 24, rows: 16, widgets: [{ key: 2, widget: "stageFixtures", at: [0, 0, 4, 16] }, { key: 1, widget: "stage", at: [4, 0, 15, 12] }, { key: 5, widget: "fx", at: [4, 12, 7, 4] }, { key: 4, widget: "palettes", at: [11, 12, 8, 4] }, { key: 3, widget: "stageDetails", at: [19, 0, 5, 16] }] },
  { of: "Song", columns: 24, rows: 16, widgets: [{ key: 1, widget: "songs", at: [0, 0, 4, 16] }, { key: 2, widget: "things", at: [0, 0, 4, 16], closed: true }, { key: 3, widget: "timeline", at: [4, 0, 20, 4] }, { key: 4, widget: "phases", at: [4, 4, 5, 12] }, { key: 5, widget: "page", at: [9, 4, 9, 12] }, { key: 6, widget: "rig", at: [18, 4, 6, 5] }, { key: 7, widget: "songCues", at: [18, 9, 6, 7] }] },
  { of: "FX", columns: 24, rows: 16, widgets: [{ key: 1, widget: "fxLibrary", at: [0, 0, 5, 16] }, { key: 2, widget: "fxPreview", at: [5, 0, 14, 9] }, { key: 3, widget: "fxDrives", at: [5, 9, 14, 2] }, { key: 4, widget: "fxLayers", at: [5, 11, 14, 5] }, { key: 5, widget: "fxSettings", at: [19, 0, 5, 16] }] },
  { of: "Engine", columns: 24, rows: 16, widgets: [{ key: 1, widget: "engine", at: [0, 0, 19, 11] }, { key: 2, widget: "engineDetails", at: [19, 0, 5, 16] }, { key: 3, widget: "log", at: [0, 11, 10, 5] }, { key: 4, widget: "messages", at: [10, 11, 9, 5] }] },
  { of: "Auto-DJ", columns: 24, rows: 16, widgets: [{ key: 1, widget: "things", at: [0, 0, 4, 16] }, { key: 2, widget: "autoSong", at: [4, 0, 14, 5] }, { key: 3, widget: "autoRule", at: [4, 5, 14, 8] }, { key: 4, widget: "autoSongs", at: [4, 13, 14, 3] }, { key: 5, widget: "rig", at: [18, 0, 6, 4] }, { key: 6, widget: "autoRules", at: [18, 4, 6, 12] }] },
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
    { key: 3, widget: "undo", at: [25, 1, 7, 1] },
    { key: 4, widget: "state", at: [32, 1, 5, 1] },
    { key: 9, widget: "stop", at: [37, 1, 3, 1] },
    { key: 5, widget: "release", at: [40, 1, 3, 1] },
    { key: 6, widget: "master", at: [43, 1, 5, 1] },
  ],
};
