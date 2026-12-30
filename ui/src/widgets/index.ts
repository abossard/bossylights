// The table of the widgets. A new widget is 1 file and 1 row.
import { Actions } from "../fabric/Actions";
import type { WidgetRow } from "../fabric/store";
import { Blackout } from "./Blackout";
import { DmxMap } from "./DmxMap";
import { GrandMaster } from "./GrandMaster";
import { Release } from "./Release";
import { RigState } from "./RigState";
import { Undo } from "./Undo";
import "./widgets.css";

export const WIDGETS: Record<string, WidgetRow> = {
  map: { name: "DMX map", view: DmxMap, least: [3, 2], line: "patch" },
  actions: { name: "Actions", view: Actions, least: [20, 1] },
  blackout: { name: "Blackout", view: Blackout, least: [3, 1], stays: true },
  undo: { name: "Undo and Redo", view: Undo, least: [4, 1] },
  state: { name: "State of the rig", view: RigState, least: [3, 1] },
  release: { name: "Release", view: Release, least: [2, 1], stays: true },
  master: { name: "Grand Master", view: GrandMaster, least: [3, 1], stays: true },
};
