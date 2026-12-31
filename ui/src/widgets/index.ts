// The table of the widgets. A new widget is 1 file and 1 row.
import { Actions } from "../fabric/Actions";
import { Layouts } from "../fabric/LayoutButtons";
import type { Fabric } from "../fabric/store";
import { createSongDesk } from "../fabric/song";
import type { WidgetRow } from "../fabric/tables";
import { Blackout } from "./Blackout";
import { Channels } from "./Channels";
import { Connections } from "./Connections";
import { Controller } from "./Controller";
import { CueStack } from "./CueStack";
import { DmxMap } from "./DmxMap";
import { FixtureDetails } from "./FixtureDetails";
import { FixtureLibrary } from "./FixtureLibrary";
import { GrandMaster } from "./GrandMaster";
import { Inputs } from "./Inputs";
import { IoDetails } from "./IoDetails";
import { Palettes } from "./Palettes";
import { ProgrammerValues } from "./ProgrammerValues";
import { Release } from "./Release";
import { Rig } from "./Rig";
import { Changes } from "./Changes";
import { Doctor } from "./Doctor";
import { EngineDetails } from "./EngineDetails";
import { EngineMap } from "./EngineMap";
import { whatEngine } from "./engine-actions";
import { Messages } from "./Messages";
import { SessionLog } from "./SessionLog";
import "./engine.css";
import { Selection } from "./Selection";
import { RigState } from "./RigState";
import { Stage } from "./Stage";
import { StageDetails } from "./StageDetails";
import { StageFixtures } from "./StageFixtures";
import { StopAll } from "./StopAll";
import { Tempo } from "./Tempo";
import { Tap } from "./Tap";
import { Undo } from "./Undo";
import { ButtonSettings } from "./ButtonSettings";
import { LightPreview } from "./LightPreview";
import { Page, PageOfLayout } from "./Page";
import { Running } from "./Running";
import { nameOfChosen, nameOfPicked } from "./show-actions";
import { StackLibrary } from "./StackLibrary";
import "./show.css";
import { AutoRule } from "./AutoRule";
import { AutoRules } from "./AutoRules";
import { AutoSong } from "./AutoSong";
import { AutoSongs } from "./AutoSongs";
import { whatAuto } from "./auto-dj-actions";
import { createAutoDj } from "../fabric/today-auto-dj";
import { Phases } from "./Phases";
import { SongCues } from "./SongCues";
import { SongList } from "./SongList";
import { Timeline } from "./Timeline";
import { FxDrives } from "./FxDrives";
import { FxLayers } from "./FxLayers";
import { FxGive } from "./FxGive";
import { FxLibrary } from "./FxLibrary";
import { FxPreview } from "./FxPreview";
import { FxSettings } from "./FxSettings";
import { whatFx } from "./fx-actions";
import "./widgets.css";
import "./programmer.css";
import "./io.css";

const IO = { line: "io", what: ({ io }) => io.what() } as const satisfies Partial<WidgetRow>;

const ENGINE = { line: "engine", what: whatEngine } as const satisfies Partial<WidgetRow>;

/** What the actions for values work on. */
const namesOr = (none: string) => ({ named, targets }: Fabric) => named(targets()) || none;
const selectedNames = namesOr("Programmer");
const STAGE = { line: "stage", what: namesOr("Stage") } as const satisfies Partial<WidgetRow>;

const SHOW = { line: "show", what: nameOfChosen } as const satisfies Partial<WidgetRow>;

const SONG = { line: "song", what: (desk) => desk.part(createSongDesk).what() } as const satisfies Partial<WidgetRow>;

const FX = { line: "fx", what: whatFx } as const satisfies Partial<WidgetRow>;

const AUTO = { line: "autodj", what: whatAuto } as const satisfies Partial<WidgetRow>;

export const WIDGETS: Record<string, WidgetRow> = {
  autoSong: { name: "Auto-DJ", view: AutoSong, least: [4, 2.5], ...AUTO, leads: { isBusy: (desk) => { const auto = desk.part(createAutoDj); return auto.playing() || auto.rule() !== undefined; }, spares: ["things", "rig"] } },
  autoRule: { name: "Rule", view: AutoRule, least: [4, 3], ...AUTO },
  autoRules: { name: "Rules", view: AutoRules, least: [2.5, 3], ...AUTO },
  autoSongs: { name: "All songs", view: AutoSongs, least: [3, 1.5], ...AUTO },
  library: { name: "Fixture library", view: FixtureLibrary, least: [2, 3], line: "patch", goals: ["search"] },
  map: { name: "DMX map", view: DmxMap, least: [3, 2], line: "patch" },
  details: { name: "Fixture details", view: FixtureDetails, least: [2, 3], line: "patch", goals: ["name", "address"] },
  rig: { name: "Rig", view: Rig, least: [2, 1.5] },
  channels: { name: "Channels", view: Channels, least: [4, 2.5], line: "values", what: selectedNames },
  selection: { name: "Selection", view: Selection, least: [3, 1], line: "values", goals: ["search"], what: selectedNames },
  hand: { name: "Programmer values", view: ProgrammerValues, least: [2, 1], line: "values", what: selectedNames },
  cues: { name: "Cue stack", view: CueStack, least: [3, 1.5], ...SHOW },
  palettes: { name: "Palettes", view: Palettes, least: [2, 1.5], line: "values", joins: "stage", what: selectedNames },
  fx: { name: "FX", view: FxGive, least: [2, 1.5], line: "values", joins: "stage", what: selectedNames },
  inputs: { name: "Inputs", view: Inputs, least: [2, 1], ...IO },
  connections: { name: "Connections", view: Connections, least: [4, 2], ...IO },
  ioDetails: { name: "I/O details", view: IoDetails, least: [2.5, 3], ...IO, goals: ["device name"] },
  controller: { name: "Controller", view: Controller, least: [3, 3], ...IO },
  stageFixtures: { name: "Stage fixtures", view: StageFixtures, least: [2, 3], ...STAGE, goals: ["search"] },
  stage: { name: "Stage", view: Stage, least: [3, 3], ...STAGE },
  stageDetails: { name: "Stage details", view: StageDetails, least: [2, 3], ...STAGE },
  things: { name: "Library", view: StackLibrary, least: [2, 3], line: "library", what: nameOfPicked, joins: "io", goals: ["search"] },
  page: { name: "Page", view: Page, setting: PageOfLayout, least: [4, 4], ...SHOW },
  running: { name: "Running", view: Running, least: [2, 1], ...SHOW },
  preview: { name: "Preview", view: LightPreview, least: [2, 1.5] },
  button: { name: "Button settings", view: ButtonSettings, least: [2, 1.5], ...SHOW },
  songs: { name: "Song list", view: SongList, least: [2, 2], ...SONG, goals: ["search"] },
  timeline: { name: "Timeline", view: Timeline, least: [5, 1.5], ...SONG, leads: { isBusy: (desk) => { const song = desk.part(createSongDesk); return song.runs() || song.isRecording() || song.perform(); }, spares: ["page", "running"] } },
  phases: { name: "Phases", view: Phases, least: [2, 2.5], ...SONG },
  songCues: { name: "Cues of the song", view: SongCues, least: [2.5, 1.5], ...SONG },
  fxLibrary: { name: "FX library", view: FxLibrary, least: [2, 3], ...FX, goals: ["search"] },
  fxPreview: { name: "FX preview", view: FxPreview, least: [3, 2], ...FX, goals: ["name"] },
  fxDrives: { name: "FX channels", view: FxDrives, least: [3, 1], ...FX },
  fxLayers: { name: "Layers", view: FxLayers, least: [3, 1], ...FX },
  fxSettings: { name: "FX settings", view: FxSettings, least: [2, 3], ...FX },
  engine: { name: "Engine map", view: EngineMap, least: [3, 2], ...ENGINE },
  engineDetails: { name: "Engine details", view: EngineDetails, least: [2, 3], ...ENGINE },
  log: { name: "Session log", view: SessionLog, least: [2, 1], ...ENGINE },
  messages: { name: "Messages", view: Messages, least: [2, 1], ...ENGINE },
  tempo: { name: "Tempo", view: Tempo, least: [2, 2] },
  doctor: { name: "Doctor", view: Doctor, least: [2, 2] },
  changes: { name: "Changes", view: Changes, least: [3, 2] },
  actions: { name: "Actions", view: Actions, least: [24, 1], dock: true },
  blackout: { name: "Blackout", view: Blackout, least: [3, 1], dock: true, stays: true },
  layouts: { name: "Screens", view: Layouts, least: [14, 1], dock: true, stays: true },
  tap: { name: "Tap tempo", view: Tap, least: [3, 1], dock: true },
  undo: { name: "Undo and Redo", view: Undo, least: [4, 1], dock: true },
  state: { name: "State of the rig", view: RigState, least: [3, 1], dock: true },
  stop: { name: "Stop all", view: StopAll, least: [3, 1], dock: true },
  release: { name: "Release", view: Release, least: [2, 1], dock: true, stays: true },
  master: { name: "Grand Master", view: GrandMaster, least: [3, 1], dock: true, stays: true },
};
