// The table of all widgets. A new widget is 1 component and 1 row here. `least`: the minimum in cells of a 12 x 8 grid, and in the dock of its own 48 x 2 grid.
// `space`: it has the key Space in each layout where it is, and while it is `busy`, a press on 1 of the widgets `spares` does not change the line of actions.
// `actions`: what the line of actions shows after he used this widget. `hand`: it changes the values of the Programmer. `stays`: he cannot remove it. `search`: Command K goes to its search. `side`: it can collapse to this side from each place.
import { Actions } from "./parts.jsx";
import { Changes } from "./Changes.jsx";
import { CueStack } from "./Cues.jsx";
import { Blackout, GrandMaster, Layouts, Release, RigState, StopAll, Tempo, UndoRedo } from "./Dock.jsx";
import { Doctor } from "./Doctor.jsx";
import { EngineDetails, EngineMap, engineActions, SessionLog } from "./Engine.jsx";
import { Connections, Controller, Device, deviceActions, Inputs, Messages } from "./InOut.jsx";
import { Drives, fxActions, FxLayers, FxLibrary, FxPreview, FxSettings } from "./Fx.jsx";
import { ButtonSettings } from "./Button.jsx";
import { Page, playActions } from "./page.jsx";
import { Details, DmxMap, Library, patchActions } from "./Patch.jsx";
import { Channels, Fx, Hand, Palettes, Selection, valueActions } from "./Programmer.jsx";
import { Preview, Rig } from "./Rig.jsx";
import { Running } from "./Running.jsx";
import { Stage, stageActions, StageDetails, StageFixtures } from "./Stage.jsx";
import { Phases, songActions, SongCues, Songs, Timeline } from "./Song.jsx";
import { play, songBusy } from "./song-store.js";
import { widgetsAre } from "./store.js";
import { thingActions, Things } from "./Things.jsx";
import { autoActions, AutoRule, AutoRules, AutoSong, AutoSongs } from "./autodj/AutoDj.jsx";
import { djPlay } from "./autodj/store.js";

export const WIDGETS = {
  library: { name: "Fixture library", view: Library, least: [2, 3], actions: patchActions, search: true },
  map: { name: "DMX map", view: DmxMap, least: [3, 2], actions: patchActions },
  details: { name: "Fixture details", view: Details, least: [2, 3], actions: patchActions },
  rig: { name: "Rig", view: Rig, least: [2, 1.5] },
  selection: { name: "Selection", view: Selection, least: [3, 1], actions: valueActions, search: true },
  channels: { name: "Channels", view: Channels, least: [4, 2.5], actions: valueActions, hand: true },
  hand: { name: "Programmer values", view: Hand, least: [2, 1], actions: valueActions, hand: true },
  palettes: { name: "Palettes", view: Palettes, least: [2, 1.5], actions: valueActions, hand: true },
  fx: { name: "FX", view: Fx, least: [2, 1.5], actions: valueActions, hand: true },
  fxLibrary: { name: "FX library", view: FxLibrary, least: [2, 3], actions: fxActions, search: true },
  fxPreview: { name: "FX preview", view: FxPreview, least: [3.5, 2], actions: fxActions },
  drives: { name: "Drives", view: Drives, least: [2, 1], actions: fxActions },
  fxLayers: { name: "Layers", view: FxLayers, least: [3, 1.5], actions: fxActions },
  fxSettings: { name: "FX settings", view: FxSettings, least: [2, 2], actions: fxActions },
  cues: { name: "Cue stack", view: CueStack, least: [3, 1.5], actions: playActions },
  page: { name: "Page", view: Page, least: [4, 4], actions: playActions },
  button: { name: "Button settings", view: ButtonSettings, least: [2, 1.5], actions: playActions },
  things: { name: "Library", view: Things, least: [2, 3], actions: thingActions, search: true },
  preview: { name: "Preview", view: Preview, least: [2, 1.5] },
  running: { name: "Running", view: Running, least: [2, 1], actions: playActions },
  inputs: { name: "Inputs", view: Inputs, least: [2, 1], actions: deviceActions },
  controller: { name: "Controller", view: Controller, least: [3, 3], actions: deviceActions, side: "right" },
  connections: { name: "Connections", view: Connections, least: [4, 2], actions: deviceActions },
  device: { name: "I/O details", view: Device, least: [2.5, 3], actions: deviceActions },
  messages: { name: "Messages", view: Messages, least: [3, 1.5], actions: deviceActions },
  songs: { name: "Song list", view: Songs, least: [2, 2], actions: songActions, search: true },
  timeline: { name: "Timeline", view: Timeline, least: [5, 1.5], actions: songActions, space: play, busy: songBusy, spares: ["page", "running"] },
  phases: { name: "Phases", view: Phases, least: [2, 2.5], actions: songActions },
  songCues: { name: "Cues of the song", view: SongCues, least: [2.5, 1.5], actions: songActions },
  doctor: { name: "Doctor", view: Doctor, least: [2, 1] },
  engine: { name: "Engine map", view: EngineMap, least: [3, 2.5], actions: engineActions },
  engineDetails: { name: "Engine details", view: EngineDetails, least: [2, 2], actions: engineActions },
  log: { name: "Session log", view: SessionLog, least: [2, 1.5] },
  changes: { name: "Changes", view: Changes, least: [2.5, 2] },
  stageFixtures: { name: "Stage fixtures", view: StageFixtures, least: [2, 2], actions: stageActions, search: true },
  stage: { name: "Stage", view: Stage, least: [3, 2], actions: stageActions, hand: true },
  stageDetails: { name: "Stage details", view: StageDetails, least: [2, 2], actions: stageActions },
  autoSong: { name: "Auto-DJ song", view: AutoSong, least: [4, 2.5], actions: autoActions, space: djPlay, busy: songBusy, spares: ["running"] },
  autoRule: { name: "Auto-DJ rule", view: AutoRule, least: [4, 3], actions: autoActions },
  autoRules: { name: "Auto-DJ rules", view: AutoRules, least: [2.5, 3], actions: autoActions },
  autoSongs: { name: "Auto-DJ songs", view: AutoSongs, least: [3, 1.5], actions: autoActions },
  actions: { name: "Actions", view: Actions, least: [20, 1], dock: true },
  blackout: { name: "Blackout", view: Blackout, least: [3, 1], dock: true, stays: true },
  layouts: { name: "Screens", view: Layouts, least: [9, 1], dock: true },
  tempo: { name: "Tempo", view: Tempo, least: [2, 1], dock: true },
  undo: { name: "Undo and Redo", view: UndoRedo, least: [4, 1], dock: true },
  state: { name: "State of the rig", view: RigState, least: [3, 1], dock: true },
  stopAll: { name: "Stop all", view: StopAll, least: [2, 1], dock: true },
  release: { name: "Release", view: Release, least: [2, 1], dock: true },
  master: { name: "Grand Master", view: GrandMaster, least: [3, 1], dock: true },
};
widgetsAre(WIDGETS);
