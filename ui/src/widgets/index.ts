// The table of the widgets. A new widget is 1 file and 1 row.
import { Actions } from "../fabric/Actions";
import { Layouts } from "../fabric/LayoutButtons";
import type { WidgetRow } from "../fabric/tables";
import { Blackout } from "./Blackout";
import { DmxMap } from "./DmxMap";
import { FixtureDetails } from "./FixtureDetails";
import { FixtureLibrary } from "./FixtureLibrary";
import { GrandMaster } from "./GrandMaster";
import { Release } from "./Release";
import { Rig } from "./Rig";
import { RigState } from "./RigState";
import { StopAll } from "./StopAll";
import { Tap } from "./Tap";
import { Undo } from "./Undo";
import "./widgets.css";

export const WIDGETS: Record<string, WidgetRow> = {
  library: { name: "Fixture library", view: FixtureLibrary, least: [2, 3], line: "patch", goals: ["search"] },
  map: { name: "DMX map", view: DmxMap, least: [3, 2], line: "patch" },
  details: { name: "Fixture details", view: FixtureDetails, least: [2, 3], line: "patch", goals: ["name", "address"] },
  rig: { name: "Rig", view: Rig, least: [2, 1.5] },
  actions: { name: "Actions", view: Actions, least: [20, 1], dock: true },
  blackout: { name: "Blackout", view: Blackout, least: [3, 1], dock: true, stays: true },
  layouts: { name: "Layouts", view: Layouts, least: [9, 1], dock: true },
  tap: { name: "Tap tempo", view: Tap, least: [3, 1], dock: true },
  undo: { name: "Undo and Redo", view: Undo, least: [4, 1], dock: true },
  state: { name: "State of the rig", view: RigState, least: [3, 1], dock: true },
  stop: { name: "Stop all", view: StopAll, least: [3, 1], dock: true },
  release: { name: "Release", view: Release, least: [2, 1], dock: true, stays: true },
  master: { name: "Grand Master", view: GrandMaster, least: [3, 1], dock: true, stays: true },
};
