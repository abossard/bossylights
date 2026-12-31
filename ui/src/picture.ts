// What the engine reported last, kept in step with its replies. A calculation.
import { LIMITS, VALUES } from "./engine-api.ts";
import type { Button, ChannelLevel, ChannelNumbers, ColourPalette, Grouped, GroupMaster, HeldLight, Levels, Library, LitNow, MadeType, StackChaseOrder, StackFadeOut, StackPriority, StackSoloGroup, SavedTiming, Steps, Mapping, Output, Patched, PositionPalette, Project, ProjectOutput, Rate, Reply, RoomPicture, SavedCue, ShowFile, State, Status, StoredLayout, Unopened, View, WaitingChange } from "./engine-api";

/** The Record option of the programmer (A 126): what Record stores. */
/** What a client stored in the show for its own use. */
type Screen = Extract<Reply, { Picture: unknown }>["Picture"]["screens"][number];
type OutputDevice = Extract<Reply, { Picture: unknown }>["Picture"]["devices"][number];
type HeldChannels = Extract<Reply, { Picture: unknown }>["Picture"]["held_channels"][number];
export type RecordOption = Extract<Reply, { Picture: unknown }>["Picture"]["record_option"];

/** The work of the running parts of the engine: the Playhead of the open song, the audio hash and the link to VirtualDJ, each `null` until it has run, else the `Summary` of its times. The link has 2 such times and the number of messages that it refused. */
export type Load = Extract<Reply, { Picture: unknown }>["Picture"]["load"];
export type AudioInput = Extract<Reply, { Picture: unknown }>["Picture"]["audio_input"];

type ReportedSong = Extract<Reply, { Picture: unknown }>["Picture"]["songs"][number];
type ReadData = Extract<ReportedSong["data"], object>["Read"];
/** One song of the Song list: its file path, its audio hash, its title and its beat grids. Its data has what a window shows of it, because a song with no data can have phases of the operator. */
export type Song = Omit<ReportedSong, "data"> & { data: Extract<ReportedSong["data"], string> | { Read: Pick<ReadData, "phases" | "left_out" | "grid_confidence"> } };

/** The open song of the layout Song: its place in the Song list, counted from 0, or `null` while no song is open, and the Playhead in ms from its start (SONG-OPEN). */
export type OpenSong = Extract<Reply, { Picture: unknown }>["Picture"]["open_song"];
/** The cues of the show of one song: the audio hash of the song, and the song time and the note of each cue. */
export type SongCues = Extract<Reply, { Picture: unknown }>["Picture"]["song_cues"][number];
/** The phases of one song with the corrections that are not saved: the audio hash of the song, and its phases. */
export type SongPhases = Extract<Reply, { Picture: unknown }>["Picture"]["song_phases"][number];
/** `song` with the corrections that are not saved, and the same object while it has none. */
export function correctedSong(corrected: SongPhases[] | undefined, song: Song): Song {
  const phases = corrected?.find((each) => each.song === song.hash)?.phases;
  const read = typeof song.data === "object" ? song.data.Read : { left_out: [], grid_confidence: null };
  return phases ? { ...song, data: { Read: { ...read, phases } } } : song;
}
/** The open song as its data gives it, with no correction that is not saved, or `undefined` while no song is open. */
export const openSongData = (picture: Picture | undefined): Song | undefined => {
  const place = picture?.open_song.song;
  return place === null || place === undefined ? undefined : picture?.songs[place];
};
/** Whether `song` has corrections that are not saved. */
export const notSaved = (corrected: SongPhases[] | undefined, song: Song): boolean => corrected?.some((each) => each.song === song.hash) ?? false;
/** The open song, or `undefined` while no song is open. */
export const openSongOf = (picture: Picture | undefined): Song | undefined => {
  const song = openSongData(picture);
  return song && correctedSong(picture?.song_phases, song);
};
/** Record live, the take that the open song plays and the actions that are in no take yet. */
type RecordLive = Extract<Reply, { Picture: unknown }>["Picture"]["record_live"];
export type Controller = Extract<Reply, { Picture: unknown }>["Picture"]["controller"];
/** The choice of the operator for the session log, its file and its collector (SESSION-LOG). */
export type SessionLog = Extract<Reply, { Picture: unknown }>["Picture"]["session_log"];
/** The Musicky folder of this computer, and what the desk reads below it (SETTINGS). */
export type Musicky = Extract<Reply, { Picture: unknown }>["Picture"]["musicky"];
/** Doctor with each result and each sentence (DOCTOR). `null` when the engine has none. */
export type Doctor = NonNullable<Extract<Reply, { Picture: unknown }>["Picture"]["doctor"]>;
export type LogChoice = SessionLog["choice"];
/** Each choice with its term. */
export const LOG_CHOICES: Record<LogChoice, string> = { Off: "Off", Metrics: "Metrics", Traces: "Metrics and traces" };
/** Whether `text` is an IP address with its port: four numbers 0 to 255 and a port 1 to 65535. As in the engine, no number starts with a 0 that it does not need. */
export const isIpAddress = (text: string): boolean => {
  const numbers = /^(\d+)\.(\d+)\.(\d+)\.(\d+):(\d+)$/.exec(text)?.slice(1) ?? [];
  const plain = numbers.every((number) => number === String(Number(number)));
  const port = Number(numbers.pop() ?? 0);
  return plain && port >= 1 && port <= 65535 && numbers.every((number) => Number(number) <= 255);
};
const HTTP = "http://";
/** The text of the field Collector for an address, and the address in such a text. `undefined`: the text does not fit. */
export const collectorText = (address: string | null | undefined): string => (address ? HTTP + address : "");
export const collectorIn = (text: string): string | undefined => {
  const address = text.trim().replace(/\/$/, "").replace(/^http:\/\/localhost:/, `${HTTP}127.0.0.1:`);
  return address.startsWith(HTTP) && isIpAddress(address.slice(HTTP.length)) ? address.slice(HTTP.length) : undefined;
};
/** What the tab Session log says of the collector. */
export function collectorSays({ choice, collector, answers }: SessionLog): string {
  if (collector === null) return "none in this session";
  if (choice === "Off") return "gets nothing at Off";
  if (answers === null) return "no request yet";
  return answers ? "answers" : "no answer";
}

/** The link to VirtualDJ: the time between two reports in ms, and the decks with the crossfader, `null` while VirtualDJ is not connected (VDJ-DECKS). */
export type VirtualDj = Extract<Reply, { Picture: unknown }>["Picture"]["virtualdj"];
export type Deck = NonNullable<VirtualDj["mixer"]>["decks"][number];

/** Each cue stack of `cues`, one time, in the order of the show. A cue stack has one row of `cues` for each of its cues. */
export const stacksOf = (cues: readonly SavedCue[]): SavedCue[] => cues.filter((each, at) => "cue" in each && cues.findIndex((other) => other.stack === each.stack) === at);

/** The attribute that the Programmer shows, and the selection: each window and the MIDI controller share them (APC-PROGRAMMER). */
export type Programmed = Extract<Reply, { Picture: unknown }>["Picture"]["programmer"];
/** The programmer before the first picture. */
export const NOTHING_SELECTED: Programmed = { attribute: "Intensity", fixtures: [], group: null, applied: false, alike: [], channel: 1, shows: null, light: null, coloured: 0, groups: [], controls: [], ring: [] };

/** The Speed of one saved cue stack (A 132). */
export type StackSpeed = Extract<Reply, { Picture: unknown }>["Picture"]["speeds"][number];
/** The Time unit of one saved cue stack (CHASE-BEATS). */
export type StackTimeUnit = Extract<Reply, { Picture: unknown }>["Picture"]["time_units"][number];

/** The cue stacks of the phases: of the show file, and of This song for the open song (SONG-SHOW). */
export type PhaseStacks = Extract<Reply, { Picture: unknown }>["Picture"]["phase_stacks"];

/** A cue stack of the show of the open song that sounds now: its level, its control in percent and its load in values (SONG-SHOW). */
export type SongStack = Extract<Reply, { Picture: unknown }>["Picture"]["song_stacks"][number];
/** A cue stack that plays with no light of its own: the newer one `under` has all of its channels. */
export type CoveredStack = Extract<Reply, { Picture: unknown }>["Picture"]["covered"][number];
/** A cue stack that others override now: the cue stacks of `by`, where null is the programmer. `all`: they have all of its channels. */
export type OverriddenStack = Extract<Reply, { Picture: unknown }>["Picture"]["overridden"][number];

/** The colour of one saved cue stack that has one (A 242): `set` when the operator chose it, else it comes from Cue 1. */
export type StackColour = Extract<Reply, { Picture: unknown }>["Picture"]["colours"][number];

/** A control in a cell of Execute that is not a cue stack, on its page and its cell (A 138). */
export type ExecuteControl = Extract<Reply, { Picture: unknown }>["Picture"]["controls"][number];

/** The columns and the rows of a page of Execute, its id, and its name when the operator gave it one. The id stays when another page goes, and a later page has a higher id. */
export type ExecutePage = Extract<Reply, { Picture: unknown }>["Picture"]["pages"][number];

/** The page of Execute that a window keeps: its number while the engine is not there, because the next engine can give other ids, else its id. With `above`, the window waits for the page that it added: the first one with a higher id than `above`. */
export type KeptPage = { number: number } | { id: number; above?: number };

/** The number of the page that shows. When the page is gone, it is the last page before it, else the first page. */
export const shownPage = (kept: KeptPage, pages: readonly ExecutePage[]): number =>
  Math.max(1, "id" in kept ? pages.filter(([, , id]) => id <= kept.id).length : Math.min(kept.number, pages.length));

/** What the window keeps of `kept` with the pages `pages` of the engine, when it is there. It is `kept` itself when nothing changes. */
export function keptPage(kept: KeptPage, pages: readonly ExecutePage[], ready: boolean): KeptPage {
  if (!ready) return "id" in kept ? { number: shownPage(kept, pages) } : kept;
  const { above } = "id" in kept ? kept : {};
  const to = "id" in kept ? above !== undefined && pages.find(([, , id]) => id > above) : pages[shownPage(kept, pages) - 1];
  return to ? { id: to[2] } : kept;
}

/** What the desk reads of the state: the frame number, Blackout and its hold, the Grand Master, the outputs, the plays and the clock (`isState`). */
type StateRead = Pick<State, "frame" | "blackout" | "blackout_hold" | "master" | "outputs" | "plays" | "stops" | "clock">;

export interface Picture {
  state: StateRead;
  project: Pick<Project, "outputs">;
  /** Undefined while the first `Picture` has a bad `show`: the desk does not know the save state. */
  show: ShowFile | undefined;
  /** Whether changes are lost when the engine stops now. */
  lost_at_quit?: boolean;
  /** A change of show invalidates selections even if both shows use the same fixture numbers. */
  show_id?: number;
  /** The name of the open show file. Null while the show has no file, and until the engine tells the file of a new show. */
  show_name?: string | null;
  recent_files?: string[];
  /** The name of the file that the first save of a show from an older desk kept beside the new one. */
  old_file?: string | null;
  /** The copies of the show file: the time of each in ms since 1970, the newest first. `failed` while the last saved state has no copy. Null as `show_name`, and when the engine keeps no copies. */
  copies?: { times: number[]; failed: boolean } | null;
  /** The files and the folders that the engine waits for, because macOS asks the operator about them or a disk is slow or gone. The oldest wait is first. */
  file_waits?: string[];
  /** The cue stacks that Play again starts, in the order of their starts. */
  play_again?: number[];
  /** The cue stacks of the show of the open song that sound now (SONG-SHOW). */
  song_stacks?: SongStack[];
  covered?: CoveredStack[];
  overridden?: OverriddenStack[];
  library: Library;
  universes: Levels[];
  /** The bytes of the last frame, every universe: what the outputs send. Whole in each reply. */
  frame: Levels[];
  cues: SavedCue[];
  /** The page, the cell and the size of each button in Execute. */
  buttons: Button[];
  /** The page, the cell and the group master of each control in a cell of Execute that is not a cue stack (A 138). */
  controls: ExecuteControl[];
  /** The columns, the rows, the id and the name of each page of Execute, Page 1 first (A 149, PAGE-NAMES). A show has at least one page. */
  pages: ExecutePage[];
  /** Whether Execute is locked (Q23). */
  locked: boolean;
  /** Whether Undo has a change to take back (UNDO). */
  steps: Steps;
  lit: LitNow;
  /** The cue stack that the last Record made, until the programmer holds a value again (RECORD-RESULT). */
  recorded: number | null;
  /** The priority level of each saved cue stack. */
  priorities: StackPriority[];
  /** The Fade out of each saved cue stack, in seconds. */
  fade_outs: StackFadeOut[];
  /** The solo group of each saved cue stack in a solo group (A 48). */
  solo_groups: StackSoloGroup[];
  /** The order of each saved cue stack (A 52). */
  chase_orders: StackChaseOrder[];
  /** The timing of each saved cue stack (A 54). */
  timings: SavedTiming[];
  /** The Speed of each saved cue stack (A 132). */
  speeds: StackSpeed[];
  /** The Time unit of each saved cue stack (CHASE-BEATS). */
  time_units: StackTimeUnit[];
  /** The cue stacks of the phases (SONG-SHOW). */
  phase_stacks: PhaseStacks;
  /** The colour of each saved cue stack that has one (A 242). */
  colours: StackColour[];
  /** The Default Fade out: the Fade out of each new cue stack, in seconds. */
  default_fade_out: number;
  /** The layouts that the operator stored, in the order of storing (A 72). */
  layouts: StoredLayout[];
  /** The screens that clients stored, in the order of their ids. The text of a screen has a meaning only for the client that stored it. */
  screens?: Screen[];
  /** The room of the Visualizer with the place of each fixture (VISUALIZER-ROOM). */
  room: RoomPicture;
  /** What the operator gave the controls of the MIDI controllers with Learn (Q37). */
  mappings: Mapping[];
  /** The changes that wait until he accepts or rejects them. */
  waiting: WaitingChange[];
  /** The cues of the show of each song that has one. */
  song_cues: SongCues[];
  /** The corrected phases of each song that says Not saved. The phases in `songs` have the saved corrections. */
  song_phases: SongPhases[];
  /** Every song of the Song list, in the order of adding. */
  songs: Song[];
  /** The open song of the layout Song and its Playhead. */
  open_song: OpenSong;
  record_live: RecordLive;
  /** The MIDI controller, the layout and the page of Execute that it mirrors (Q37). */
  controller: Controller;
  /** What the engine writes of this session, and its file. */
  session_log: SessionLog;
  musicky: Musicky;
  doctor: Doctor | null;
  /** The decks of VirtualDJ, and the time between two of their reports (VDJ-DECKS). */
  virtualdj: VirtualDj;
  /** The attribute that the Programmer shows, and the selection. */
  programmer: Programmed;
  /** Every patched fixture, by number. */
  patch: Patched[];
  /** Every group, in the order they were made. */
  groups: Grouped[];
  /** What a value can set on each group, in the order of the groups. */
  group_properties: Extract<Reply, { Picture: unknown }>["Picture"]["group_properties"];
  /** Every group master of Playback, in the order they were added (A 37). */
  group_masters: GroupMaster[];
  /** Every colour palette, in the order they were made. */
  palettes: ColourPalette[];
  /** Every position palette, in the order they were made. */
  position_palettes: PositionPalette[];
  /** The fixture types that the operator made. */
  types: MadeType[];
  /** Every light that holds a part in the programmer, by number. */
  lights: HeldLight[];
  /** Every channel that the programmer holds in Channels, as runs of channels (PROGRAMMER-CHANNELS). */
  held_channels: HeldChannels[];
  /** The Record option of the programmer (A 126). */
  record_option: RecordOption;
  /** The work of the running parts of the engine. */
  load: Load;
  /** The number of the last DMX USB Pro that the engine finds now, 0 when there is none: its place in the order of the USB serial numbers of all adapters that are found or in the show. */
  adapters: number;
  /** The IP address of each DDP device that the engine finds now, with its port, in order. */
  ddp: string[];
  /** The devices that an output can send to: those of the outputs, then the others. */
  devices: OutputDevice[];
  /** The operator asked for a search of the network, and it runs. */
  searching: boolean;
  /** The audio inputs that the engine finds now, the one that the operator selected, and its state. */
  audio_input: AudioInput;
  /** The parts that the desk could not read in the last reply that had them (FR10.1). The picture keeps the last good value of each, or the value of `blank` when the first `Picture` had none. Each place that reads a part shows a fault (A 112, A 114). */
  unread: Part[];
}

/**
 * A reply as the engine sends it: a unit variant as a string, any other as an object of exactly one key
 * (serde's externally tagged form). `Picture` and `Changed` also carry the parts the picture is made of.
 * Anything else is undefined: the engine said something this UI cannot read.
 * A bad part of Execute, of the outputs, of the show, of the rig or of the programmer in a `Changed` or a `Picture` reply does not make the reply unreadable: `receive` takes each part on its own (FR10.1).
 * The first `Picture` too: the part has no last good value, and its view shows none (A 113).
 */
export function decode(text: string): Reply | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof value === "string") return value as Reply;
  if (!isObject(value)) return undefined;
  const keys = Object.keys(value);
  if (keys.length !== 1) return undefined;
  const body = value[keys[0] ?? ""];
  if ((keys[0] === "Picture" || keys[0] === "Changed") && !isParts(body)) return undefined;
  if (keys[0] === "Started" && !(isObject(body) && isPlayId(body.play))) return undefined;
  if (keys[0] === "OpenFailed" && !(isObject(body) && isUnopened(body.why))) return undefined;
  if (keys[0] === "SaveFailed" && !(isObject(body) && typeof body.why === "string" && Object.hasOwn(SAVE_FAILURE, body.why))) return undefined;
  return value as Reply;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPlayId = (id: unknown): boolean =>
  isObject(id) && Number.isSafeInteger(id.slot) && Number.isSafeInteger(id.generation);

/** A cue entry: the desk reads its values, the numbers of its palettes. */
const isEntry = (entry: unknown): boolean => isObject(entry) && isObject(entry.values);

/** A group entry: the options of a cue stack read the name of its group (A 128). */
const isGroupEntry = (entry: unknown): boolean => isEntry(entry) && isObject(entry) && typeof entry.group === "string";

/** The path of a movement FX. */
const isFxMove = (move: unknown): boolean => isObject(move) && typeof move.shape === "string" && [move.width, move.height, move.turn, move.spread].every((value) => typeof value === "number");

/** The script of an FX: the desk reads its file. */
const isFxScript = (script: unknown): boolean => isObject(script) && typeof script.file === "string";

/** An FX of a cue: its group, its colour, its movement or its script, its speed and its size. */
const isFx = (fx: unknown): boolean => isObject(fx) && typeof fx.group === "string" && isObject(fx.kind) && (isObject(fx.kind.Colour) || isFxMove(fx.kind.Move) || isFxScript(fx.kind.Script)) && typeof fx.speed === "number" && typeof fx.size === "number";

/** A channel value of a cue: the Patch reads its fixture (PROGRAMMER-CHANNELS). */
const isChannelValue = (held: unknown): boolean => isObject(held) && Number.isSafeInteger(held.fixture);

/** A cue: the options of a cue stack read its Fade in, its Hold, its note and its group entries, Used by reads its entries and `refers_to`. */
const isCue = (cue: unknown): boolean =>
  isObject(cue) && Array.isArray(cue.entries) && cue.entries.every(isEntry) && (cue.groups === undefined || (Array.isArray(cue.groups) && cue.groups.every(isGroupEntry))) && (cue.channels === undefined || (Array.isArray(cue.channels) && cue.channels.every(isChannelValue))) && (cue.fx === undefined || (Array.isArray(cue.fx) && cue.fx.every(isFx))) && typeof cue.fade_in === "number" && typeof cue.hold === "number" && typeof cue.note === "string" && (cue.refers_to === undefined || Number.isSafeInteger(cue.refers_to));

/** Execute, Running, Programmer and Why read the name and number of each cue stack. */
function isSavedCue(stack: unknown): boolean {
  if (!isObject(stack) || !Number.isSafeInteger(stack.stack) || typeof stack.name !== "string") return false;
  return "cue" in stack && isCue(stack.cue);
}

const areSavedCues = (cues: unknown): boolean => Array.isArray(cues) && cues.every(isSavedCue);

/** A whole number from 1. */
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;

/** A page of Execute: from 1. */
const isPage = positive;

/** Execute reads the columns, the rows, the id and the name of each page, Page 1 first: a show has at least one page (A 149, PAGE-NAMES). */
const isPages = (pages: unknown): boolean =>
  Array.isArray(pages) && pages.length >= 1 && pages.every((page) => Array.isArray(page) && positive(page[0]) && positive(page[1]) && positive(page[2]) && (page.length === 3 || (page.length === 4 && typeof page[3] === "string")));

/** Whether `value` is one of the `values` of an enum of the engine. */
const isOneOf = (values: readonly string[], value: unknown): boolean => values.some((each) => each === value);

const isPress = (press: unknown): boolean => isOneOf(VALUES.Press, press);

const isHeld = (held: unknown): boolean => isOneOf(VALUES.HeldPress, held);

const isPlayback = (playback: unknown): boolean => isOneOf(VALUES.Playback, playback);

const isStart = (start: unknown): boolean => isOneOf(VALUES.When, start);

/** Execute reads the cue stack of each button, its page, its cell (column and row), its size in columns and rows, its settings "Press", "Held press" and "Start", and its choice "Playback". */
const isButton = (button: unknown): boolean =>
  isObject(button) && Number.isSafeInteger(button.stack) && isPage(button.page) && Array.isArray(button.cell) && button.cell.length === 2 && button.cell.every(Number.isSafeInteger) &&
  Number.isSafeInteger(button.columns) && Number.isSafeInteger(button.rows) && isPress(button.press) && isHeld(button.held) && isPlayback(button.playback) && isStart(button.start);

const isButtons = (buttons: unknown): boolean => Array.isArray(buttons) && buttons.every(isButton);

/** Execute reads the page and the cell of each control that is not a cue stack, and the group of its group master (A 138), the Tap of the tempo (A 140), the group of its XY pad (A 143), the group of its colour palettes (A 145) or the cue stack of its speed (CELL-SPEED). */
const isControl = (control: unknown): boolean =>
  isObject(control) && isPage(control.page) && Array.isArray(control.cell) && control.cell.length === 2 && control.cell.every(Number.isSafeInteger) &&
  (control.control === "TapTempo" || (singleTag(control.control) && ([control.control.GroupMaster, control.control.XyPad, control.control.ColourPalettes].some((kind) => isObject(kind) && typeof kind.group === "string") ||
    (isObject(control.control.Speed) && Number.isSafeInteger(control.control.Speed.stack)) || typeof control.control.Do === "string" || isObject(control.control.Do))));

const isControls = (controls: unknown): boolean => Array.isArray(controls) && controls.every(isControl);

const isLevel = (level: unknown): boolean => isOneOf(VALUES.PriorityLevel, level);

/** The options of a cue stack read its priority level. */
const isPriorities = (priorities: unknown): boolean =>
  Array.isArray(priorities) && priorities.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && isLevel(each.priority));

/** The options of a cue stack read its Fade out in seconds. */
const isFadeOuts = (fadeOuts: unknown): boolean =>
  Array.isArray(fadeOuts) && fadeOuts.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && typeof each.seconds === "number");

/** The options of a cue stack read the name of its solo group. */
const isSoloGroups = (groups: unknown): boolean =>
  Array.isArray(groups) && groups.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && typeof each.group === "string");

/** The options of a cue stack read its order. */
const isChaseOrders = (orders: unknown): boolean =>
  Array.isArray(orders) && orders.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && isOneOf(VALUES.ChaseOrder, each.order));

/** The options of a cue stack read its timing. */
const isTimings = (timings: unknown): boolean =>
  Array.isArray(timings) && timings.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && isOneOf(VALUES.StackTiming, each.timing));

/** The options of a cue stack read its Speed. */
const isSpeeds = (speeds: unknown): boolean =>
  Array.isArray(speeds) && speeds.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && isOneOf(VALUES.Speed, each.speed));

/** The options of a cue stack read its Time unit. */
const isTimeUnits = (units: unknown): boolean =>
  Array.isArray(units) && units.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && isOneOf(VALUES.TimeUnit, each.unit));

/** The view Phases shows the cue stacks of each list, and a press there reads them. */
const isPhaseStacks = (stacks: unknown): boolean => {
  const stackNumbers = (list: unknown): boolean => Array.isArray(list) && list.every((stack) => Number.isSafeInteger(stack));
  const rows = (list: unknown, row: (each: Record<string, unknown>) => boolean): boolean => Array.isArray(list) && list.every((each) => isObject(each) && stackNumbers(each.cue_stacks) && row(each));
  return isObject(stacks) &&
    rows(stacks.show, (each) => typeof each.label === "string" && stackNumbers(each.hit)) &&
    rows(stacks.song, (each) => (each.of === "Whole" || isObject(each.of)) && (each.hit === null || stackNumbers(each.hit)) && typeof each.instead === "boolean");
};

/** Execute and Running read the colour of a cue stack, and its options read whether the operator chose it. */
const isColours = (colours: unknown): boolean =>
  Array.isArray(colours) && colours.every((each) => isObject(each) && Number.isSafeInteger(each.stack) && isRgb(each.colour) && typeof each.set === "boolean");

/** A step of Undo or Redo with its name, or null. */
const isStep = (did: unknown): boolean => did === null || (typeof did === "object" && did !== undefined && "act" in did && typeof did.act === "string" && "of" in did && typeof did.of === "string" && "name" in did && typeof did.name === "string" && "count" in did && typeof did.count === "number");
const isSteps = (steps: unknown): boolean => typeof steps === "object" && steps !== null && "undo" in steps && isStep(steps.undo) && "redo" in steps && isStep(steps.redo) && "live" in steps && typeof steps.live === "boolean";

/** Each part of Execute in a reply, with its check (FR10.1). */
const EXECUTE = {
  buttons: isButtons,
  controls: isControls,
  pages: isPages,
  locked: (locked: unknown): boolean => typeof locked === "boolean",
  steps: isSteps,
  lit: (lit) => typeof lit === "object" && lit !== null && "find" in lit && "highlight" in lit && [lit.find, lit.highlight].every((each) => Array.isArray(each) && each.every(number16)),
  priorities: isPriorities,
  fade_outs: isFadeOuts,
  solo_groups: isSoloGroups,
  chase_orders: isChaseOrders,
  timings: isTimings,
  speeds: isSpeeds,
  time_units: isTimeUnits,
  phase_stacks: isPhaseStacks,
  colours: isColours,
  default_fade_out: (seconds: unknown): boolean => typeof seconds === "number",
} satisfies Partial<Record<keyof Picture, (value: unknown) => boolean>>;

/** A part of Execute in a reply. */
export type ExecutePart = keyof typeof EXECUTE;

const EXECUTE_PARTS = Object.keys(EXECUTE) as ExecutePart[];

/** The views by name. A view that is not here is not a view of the desk. */
const VIEW_NAMES: Record<View, true> = { Execute: true, Masters: true, Running: true, Programmer: true, Patch: true, Outputs: true, "Show file": true, Why: true, "Song list": true, Attribute: true, "Fixture selection": true, Phases: true, Timeline: true, Engine: true, Visualizer: true };

/** The columns and the rows that a layout has at least and at most (A 79). */
const between = (value: unknown, least: number, most: number): value is number => Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= most;

/** A region of a layout: a view of the desk, at a column, a row, a width and a height that are inside the grid. */
const isRegion = (region: unknown, columns: number, rows: number): boolean => {
  if (!isObject(region) || typeof region.view !== "string" || !Object.hasOwn(VIEW_NAMES, region.view) || !Array.isArray(region.at) || region.at.length !== 4) return false;
  if (region.draws !== undefined && region.draws !== "2D" && region.draws !== "3D") return false;
  const [column, row, width, height] = region.at as unknown[];
  return positive(column) && positive(row) && positive(width) && positive(height) && column + width - 1 <= columns && row + height - 1 <= rows;
};

/** The desk draws each stored layout from its name, its columns, its rows and its regions (A 78). */
const isLayouts = (layouts: unknown): boolean =>
  Array.isArray(layouts) &&
  layouts.every(
    (each) => isObject(each) && typeof each.name === "string" && between(each.columns, 6, 16) && between(each.rows, 4, 12) && Array.isArray(each.regions) && each.regions.every((region) => isRegion(region, each.columns as number, each.rows as number)),
  );

/** A deck of VirtualDJ that plays the open song has a number from 1, a pitch in millionths, and a link or a lost link. */
const isFollows = (follows: unknown): boolean =>
  follows === null || (isObject(follows) && between(follows.deck, 1, 255) && typeof follows.pitch === "number" && typeof follows.linked === "boolean" && typeof follows.other_grid === "boolean");

/** The song that gives the light beside the open song is a place in the Song list, with its Playhead. */
const isSongOfLight = (light: unknown): boolean => light === null || (isObject(light) && unsigned(light.song, 0xffff_ffff) && unsigned(light.playhead, 0xffff_ffff) && typeof light.runs === "boolean");

/** The open song is a place in the Song list or none, the Playhead is a time in ms, it runs or holds, PERFORM is on or off, and it follows a deck or none. */
const isOpenSong = (open: unknown): boolean =>
  isObject(open) && (open.song === null || unsigned(open.song, 0xffff_ffff)) && unsigned(open.playhead, 0xffff_ffff) && typeof open.runs === "boolean" &&
  (open.perform === undefined || typeof open.perform === "boolean") && (open.follows === undefined || isFollows(open.follows)) && (open.light === undefined || isSongOfLight(open.light));

/** `length` whole numbers: the coordinates or the angles of a place, or the sides or the size of a thing. */
const isWhole = (values: unknown, length: number): boolean => Array.isArray(values) && values.length === length && values.every(Number.isSafeInteger);
/** The form of a strip or a panel: its segments and rows, its lengths, how the wire goes, the head of each segment, and what does not fit. */
const isShape = (shape: unknown): boolean =>
  isObject(shape) && number16(shape.fixture) && typeof shape.own === "boolean" && between(shape.segments, 1, 0xffff) && between(shape.rows, 1, 0xffff) &&
  [shape.length, shape.width, shape.row_spacing, shape.row_step, shape.segment_length].every(Number.isSafeInteger) && typeof shape.start === "string" && typeof shape.zigzag === "boolean" &&
  (shape.order === null || (Array.isArray(shape.order) && shape.order.every((head) => head === null || between(head, 0, WORD)))) && between(shape.unused, 0, WORD) && between(shape.unpatched, 0, WORD);
/** The room of the Visualizer: its size, its walls and booths, the rows of the fixtures, their places and the forms of the strips and panels. */
const isRoom = (room: unknown): boolean =>
  isObject(room) &&
  isObject(room.size) && isWhole(room.size.sides, 4) && Number.isSafeInteger(room.size.height) &&
  isByte(room.haze) &&
  Array.isArray(room.things) && room.things.every((thing) => isObject(thing) && number16(thing.thing) && typeof thing.kind === "string" && isWhole(thing.at, 2) && Number.isSafeInteger(thing.turn) && isWhole(thing.size, 3)) &&
  Array.isArray(room.rows) && room.rows.every((row) => isObject(row) && (row.group === null || typeof row.group === "string") && Array.isArray(row.fixtures) && row.fixtures.every(number16)) &&
  Array.isArray(room.places) && room.places.every((place) => isObject(place) && number16(place.fixture) && isWhole(place.at, 3) && isWhole(place.turn, 3) && typeof place.own === "boolean") &&
  Array.isArray(room.shapes) && room.shapes.every(isShape) &&
  Array.isArray(room.stand_ins) && room.stand_ins.every((each) => isObject(each) && unsigned(each.group, 0xffff_ffff) && isWhole(each.at, 3) && isWhole(each.turn, 3));

/** A thing of a take is a word, a group master, a cue stack, a palette or values of the programmer. What the operator did with it is a word, or 1 word with its values or with the points of a line. */
const isPoint = (point: unknown): boolean => Array.isArray(point) && point.length === 2 && unsigned(point[0], 0xffff_ffff) && between(point[1], 0, 255);
const isLine = (line: unknown): boolean => Array.isArray(line) && line.length > 0 && line.every(isPoint);
/** The values of the programmer in an action, each with its time. */
const isValues = (values: unknown): boolean => Array.isArray(values) && values.length > 0 && values.every((each) => Array.isArray(each) && each.length === 2 && unsigned(each[0], 0xffff_ffff) && isObject(each[1]));
const isDone = (action: unknown): action is Record<string, unknown> =>
  isObject(action) && unsigned(action.at, 0xffff_ffff) && (action.did === "Release all" || action.did === "Release" || (isObject(action.did) && Object.entries(action.did).every(([word, values]) => (word === "Line" ? isLine(values) : word === "Values" ? isValues(values) : isObject(values)))));
const isThing = (thing: unknown): boolean =>
  ["All", "Blackout", "Grand Master"].includes(thing as string) ||
  (isObject(thing) && (typeof thing.GroupMaster === "string" || isObject(thing.Programmer) || (isObject(thing.Palette) && isText(thing.Palette.name) && isObject(thing.Palette.target)) || (isObject(thing.Stack) && typeof thing.Stack.name === "string" && (thing.Stack.stack === undefined || number16(thing.Stack.stack)))));
const isTake = (take: unknown): boolean => {
  if (!isObject(take) || !Array.isArray(take.things) || !Array.isArray(take.actions)) return false;
  const { things, actions } = take;
  return typeof take.name === "string" && things.every(isThing) && actions.every((action: unknown) => isDone(action) && between(action.thing, 0, things.length - 1));
};
const isNamedTake = (take: unknown): boolean => isObject(take) && number16(take.take) && typeof take.name === "string" && typeof take.plays === "boolean";
const isTakeTime = (time: unknown): boolean => isObject(time) && unsigned(time.thing, 0xffff) && unsigned(time.start, 0xffff_ffff) && (time.end === null || unsigned(time.end, 0xffff_ffff));
/** Where Record live puts what he does: into a song, or nowhere with the reason. */
const isStores = (stores: unknown): boolean =>
  isObject(stores) && ((isObject(stores.Into) && typeof stores.Into.song === "string" && (stores.Into.deck === null || number16(stores.Into.deck))) || (isObject(stores.Not) && typeof stores.Not.why === "string"));
/** Record live is on or off. A message with no take has only the actions that are other. */
const isRecordLive = (live: unknown): boolean =>
  isObject(live) && (live.takes === undefined || (Array.isArray(live.takes) && live.takes.every(isNamedTake))) && (live.times === undefined || (Array.isArray(live.times) && live.times.every(isTakeTime))) && typeof live.on === "boolean" && isStores(live.stores) && (live.take === undefined || live.take === null || isTake(live.take)) && Array.isArray(live.tail) &&
  live.tail.every((action: unknown) => isDone(action) && unsigned(action.number, 0xffff_ffff) && isThing(action.thing));

/** Record live after a message: with a take, `now` has all of it. With none, the take stays, and each action of `now` comes at its number. */
function recordedAfter(before: RecordLive, now: RecordLive): RecordLive {
  if (now.take !== undefined) return now;
  const tail = [...before.tail];
  for (const action of now.tail) tail[action.number] = action;
  return { ...now, take: before.take, takes: before.takes, times: now.times ?? before.times, tail };
}

/** A value of VirtualDJ that did not come is null. */
const isTextOrNull = (text: unknown): boolean => text === null || typeof text === "string";
const isNumberOrNull = (number: unknown): boolean => number === null || typeof number === "number";

/** Why the engine refuses: only its externally tagged shape is needed here. */
const isReason = (reason: unknown): boolean =>
  typeof reason === "string" ? reason.length > 0 : singleTag(reason) && isObject(Object.values(reason)[0]);

const isDeck = (deck: unknown): boolean =>
  isObject(deck) &&
  [deck.loaded, deck.playing, deck.master].every((flag) => typeof flag === "boolean") &&
  [deck.title, deck.artist].every(isTextOrNull) &&
  [deck.length, deck.bpm, deck.elapsed, deck.remains, deck.beat].every(isNumberOrNull) &&
  isOnDeck(deck.song) &&
  (deck.link === undefined || (Array.isArray(deck.link) && deck.link.every(number16))) &&
  (deck.no_room === undefined || isReason(deck.no_room)) &&
  (deck.show_level === undefined || between(deck.show_level, 0, 100));

const isOnDeck = (song: unknown): boolean =>
  song === null || song === "Reading" || song === "Unread" || song === "NotInList" || song === "NotMp3" || (isObject(song) && isObject(song.InList) && unsigned(song.InList.song, 0xffff_ffff));

/** The decks show each value of the link to VirtualDJ. */
const isVirtualDj = (virtualdj: unknown): boolean =>
  isObject(virtualdj) && positive(virtualdj.report_period) &&
  (virtualdj.mixer === null || (isObject(virtualdj.mixer) && isNumberOrNull(virtualdj.mixer.crossfader) && Array.isArray(virtualdj.mixer.decks) && virtualdj.mixer.decks.every(isDeck)));

/** The level of a mapping: Grand Master, or the cue stack or the group of its fader. */
const isMappedLevel = (level: unknown): boolean =>
  level === "GrandMaster" || (isObject(level) && ((isObject(level.Stack) && number16(level.Stack.stack)) || (isObject(level.GroupMaster) && isText(level.GroupMaster.group))));

/** The function of a mapping: its name, or its name with the layout, the page, the cue stack or the level. */
/** A function of a button: its name, or a group. */
const isButtonFunction = (deed: unknown): boolean => typeof deed === "string" || (isObject(deed) && isObject(deed.Group) && isText(deed.Group.group));
const isMappingAction = (action: unknown): boolean => {
  if (!isObject(action)) return action === "Blackout" || action === "TapTempo" || action === "Nothing";
  const { Layout, Page, Stack, Cell, Level, Do } = action;
  return isButtonFunction(Do) || (isObject(Layout) && isText(Layout.name)) || [Page, Cell].some((on) => isObject(on) && number16(on.page)) || (isObject(Stack) && number16(Stack.stack)) || isMappedLevel(Level);
};

/** Learn shows each mapping with its settings. */
const isMappings = (mappings: unknown): boolean =>
  Array.isArray(mappings) &&
  mappings.every((each) => isObject(each) && unsigned(each.input, 0xffff_ffff) && isText(each.control) && typeof each.shift === "boolean" && isMappingAction(each.action) && (each.colour === null || isRgb(each.colour)) && [each.press, each.ready, each.running].every((setting) => setting === null || isText(setting)));

/** The attributes by name, in the order of the view Attribute. */
const ATTRIBUTE_NAMES: Record<Programmed["attribute"], true> = { Intensity: true, Colour: true, Position: true, Beam: true, FX: true, Channels: true, Palettes: true };
export const ATTRIBUTES = Object.keys(ATTRIBUTE_NAMES) as Array<Programmed["attribute"]>;

const isFixtureNumbers = (fixtures: unknown): boolean => Array.isArray(fixtures) && fixtures.every(number16);

/** What the controller set: a value of a fader by its name, a control by its number, a channel of the fixture with its values, or a level. */
const isRing = (value: unknown): boolean => isText(value) || isMappedLevel(value) || (isObject(value) && number16(value.Control)) || (isObject(value) && isObject(value.Channel) && number16(value.Channel.channel) && isObject(value.Channel.band));

/** The Programmer draws a control by its kind, from 0 to `most`, at the value from which a move starts, with a button for each of its steps. */
const isShownControl = (control: unknown): boolean =>
  isObject(control) && number16(control.number) && isText(control.name) && typeof control.kind === "string" && number16(control.most) && typeof control.unit === "string" && typeof control.start === "number" && Array.isArray(control.steps) && control.steps.every((each) => isObject(each) && unsigned(each.step, 255) && isText(each.name)) && (control.picked === null || unsigned(control.picked, 255)) && [control.lowest, control.highest].every((value) => value === null || typeof value === "number") && typeof control.held === "boolean" && typeof control.off === "boolean" && typeof control.step === "number" && control.step > 0 && unsigned(control.fixtures, WORD) && unsigned(control.of, WORD);
/** The three views of the programmer read the attribute, the selection, the page of Channels, the controls and the ring. */
const isProgrammed = (programmer: unknown): boolean =>
  isObject(programmer) && typeof programmer.attribute === "string" && Object.hasOwn(ATTRIBUTE_NAMES, programmer.attribute) && isFixtureNumbers(programmer.fixtures) && (programmer.group === null || isText(programmer.group)) && typeof programmer.applied === "boolean" && isFixtureNumbers(programmer.alike) && number16(programmer.channel) && (programmer.shows == null || number16(programmer.shows)) && (programmer.light == null || number16(programmer.light)) && (programmer.coloured == null || unsigned(programmer.coloured, WORD)) && Array.isArray(programmer.groups) && programmer.groups.every((each) => isObject(each) && isText(each.group) && isObject(each.held)) && (programmer.controls == null || (Array.isArray(programmer.controls) && programmer.controls.every(isShownControl))) && Array.isArray(programmer.ring) && programmer.ring.every(isRing);

const isPort = (port: unknown): boolean => isObject(port) && typeof port.name === "string" && Number.isSafeInteger(port.id);
/** A MIDI controller that is plugged in or in the show. */
const isDevice = (device: unknown): boolean =>
  isObject(device) && (device.port === null || isPort(device.port)) && ["Found", "Opening", "Answers", "Lost"].includes(device.state as string) && (device.input === null || unsigned(device.input, 0xffff_ffff)) && typeof device.name === "string" && typeof device.profile === "string" && (device.page === null || unsigned(device.page, 0xffff_ffff));
/** The desk shows the layout and the page of the controller when its turn goes up. */
const isController = (controller: unknown): boolean =>
  isObject(controller) && (controller.name === null || typeof controller.name === "string") && Array.isArray(controller.devices) && controller.devices.every(isDevice) && unsigned(controller.turn, 0xffff_ffff) && typeof controller.layout === "string" && number16(controller.page);

/** The tab Session log marks the choice and shows the file and the collector. */
const isSessionLog = (log: unknown): boolean =>
  isObject(log) && typeof log.choice === "string" && Object.hasOwn(LOG_CHOICES, log.choice) && (log.file === null || typeof log.file === "string") && (log.collector === null || typeof log.collector === "string") && (log.answers === null || typeof log.answers === "boolean") && typeof log.refused === "boolean";

/** The dialog Settings shows the folder and what is below it. */
const isFolder = (folder: unknown): boolean => isObject(folder) && typeof folder.path === "string" && (folder.songs === "NotFound" || folder.songs === "Unread" || (isObject(folder.songs) && unsigned(folder.songs.Count, 0xffff_ffff)));
const isMusicky = (musicky: unknown): boolean => isObject(musicky) && typeof musicky.folder === "string" && typeof musicky.is_default === "boolean" && isFolder(musicky.analysis) && isFolder(musicky.corrections);

/** Doctor shows what the engine says: the 1 thing that is open, the step, the show of tonight and the checks. */
const isDoctor = (doctor: unknown): boolean =>
  doctor === null || (isObject(doctor) && typeof doctor.open === "string" && typeof doctor.reads === "boolean" && Array.isArray(doctor.stays) && Array.isArray(doctor.checks) && Array.isArray(doctor.found) && Array.isArray(doctor.later) && typeof doctor.facts === "boolean" && (doctor.now === "Nothing" || isObject(doctor.now)) && isObject(doctor.tonight));

/** The Timeline shows each cue of the show of a song at its time, for its length, with its cue stack or its note, its phase and Pin. */
const isSongCues = (shows: unknown): boolean =>
  Array.isArray(shows) && shows.every((show) => isObject(show) && typeof show.song === "string" && (show.take === null || typeof show.take === "string") && Array.isArray(show.cues) && show.cues.every((cue) => isObject(cue) && unsigned(cue.cue, 0xffff) && unsigned(cue.time, 0xffff_ffff) && (cue.length === null || unsigned(cue.length, 0xffff_ffff)) && (cue.stack === null || number16(cue.stack)) && typeof cue.note === "string" && (cue.phase === null || (isObject(cue.phase) && typeof cue.phase.label === "string" && number16(cue.phase.number))) && typeof cue.pinned === "boolean"));

/** The corrected phases of a song take the place of the phases of its data. */
const isSongPhases = (songs: unknown): boolean => Array.isArray(songs) && songs.every((song) => isObject(song) && typeof song.song === "string" && Array.isArray(song.phases));

/** The data of a song is a reason for no phases, or its grid and its phases. */
const isSongData = (data: unknown): boolean => typeof data === "string" || (isObject(data) && isObject(data.Read) && isObject(data.Read.grid) && Array.isArray(data.Read.phases) && Array.isArray(data.Read.left_out));

/** The Song list shows the title, the length and the phases of each song. */
const isSongs = (songs: unknown): boolean => Array.isArray(songs) && songs.every((song) => isObject(song) && typeof song.title === "string" && (song.artist === undefined || typeof song.artist === "string") && unsigned(song.length, 0xffff_ffff) && isSongData(song.data) && Array.isArray(song.all_grids));

/** A row of Go and Back of a play: the cue stack that it steps, its cue and its next cue (A 58, A 146, A 147). */
const isActiveRow = (row: unknown): boolean => isObject(row) && Number.isSafeInteger(row.stack) && positive(row.cue) && (row.next === null || positive(row.next));

/** The fader of a cue stack reads the level of its play. The cell of a cue stack with Cue timing reads the rows of Go and Back of its play (A 147). */
const isPlay = (play: unknown): boolean =>
  isObject(play) && isPlayId(play.play) && Number.isSafeInteger(play.stack) &&
  isLevel(play.priority) && isByte(play.level) && Array.isArray(play.rows) && play.rows.every(isActiveRow) && (play.cue === null || positive(play.cue)) && (play.next_in === undefined || play.next_in === null || Number.isSafeInteger(play.next_in)) &&
  typeof play.waits === "boolean";

const singleTag = (value: unknown): value is Record<string, unknown> =>
  isObject(value) && Object.keys(value).length === 1;

const unsigned = (value: unknown, maximum: number): boolean =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;

/** A time as the engine sends it: whole seconds and whole ns. */
const isSpan = (span: unknown): boolean => isObject(span) && unsigned(span.secs, Number.MAX_SAFE_INTEGER) && unsigned(span.nanos, 999_999_999);

/** The `Summary` of a running part, or `null` for a part that has not run. */
const isSummary = (summary: unknown): boolean =>
  summary === null || (isObject(summary) && unsigned(summary.count, Number.MAX_SAFE_INTEGER) && [summary.mean, summary.median, summary.p95, summary.p99, summary.worst].every(isSpan));

/** The load of the link to VirtualDJ: 2 `Summary` or `null`, and the number of refused messages (VDJ-LINK-LATENCY, A 186). */
const isLink = (link: unknown): boolean => isObject(link) && isSummary(link.latency) && isSummary(link.work) && unsigned(link.refused, 0xffff_ffff);

/** A time of the Load in whole ns: the engine sends `{ secs, nanos }`. */
const nsOf = ({ secs, nanos }: { secs: number; nanos: number }): number => secs * 1_000_000_000 + nanos;

type OutputWait = Extract<Reply, { Load: unknown }>["Load"]["outputs"][number]["wait"];

function isWait(wait: unknown): wait is OutputWait {
  if (!isObject(wait) || !isSpan(wait.overdue) || !(wait.press === null || isSpan(wait.press))) return false;
  const gap = wait.last_gap;
  return gap === null || (isObject(gap) && isSpan(gap.duration) && positive(gap.missed));
}

/** A positive delay must not read as zero, even on the first late observation. */
function waitTime(span: OutputWait["overdue"]): string {
  const ms = nsOf(span) / 1_000_000;
  if (ms === 0) return "0 ms";
  return ms < 0.1 ? "<0.1 ms" : `${ms.toFixed(1)} ms`;
}

/** Unlike the summary lines, Outputs shows the current wait. An unreadable row has no reading. */
export function outputWaits(reply: Reply | undefined): ReadonlyMap<number, string> {
  const lines = new Map<number, string>();
  if (typeof reply !== "object" || !("Load" in reply) || !isObject(reply.Load) || !Array.isArray(reply.Load.outputs)) return lines;
  for (const row of reply.Load.outputs) {
    if (!isObject(row) || !positive(row.output) || !isWait(row.wait)) continue;
    const { last_press: taken } = row;
    if (!(taken === null || isSpan(taken))) continue;
    const { overdue, press, last_gap: gap } = row.wait;
    const last = gap === null ? "none" : `${waitTime(gap.duration)} (${gap.missed} ${gap.missed === 1 ? "period" : "periods"} missed)`;
    lines.set(row.output, `Output late: ${waitTime(overdue)} · Oldest press: ${press === null ? "none" : waitTime(press)} · Last gap: ${last} · Last press: ${taken === null ? "none" : waitTime(taken)}`);
  }
  return lines;
}

/** One part of a Load line: its name, then its Count, Median, 95th percentile and Worst (LOAD-SUMMARY, A 184). `undefined` for a part that has not run. `time` writes each of the 3 times, from ms. Without it they are in ns. */
export function loadPart(name: string, report: Load["playhead"], time?: (ms: number) => string): string | undefined {
  if (report === null) return undefined;
  const text = (span: { secs: number; nanos: number }) => (time ? time(nsOf(span) / 1_000_000) : `${nsOf(span)} ns`);
  return `${name}: Count ${report.count}, Median ${text(report.median)}, 95th percentile ${text(report.p95)}, Worst ${text(report.worst)}`;
}

/** What is wrong with the script of an FX. */
export function fxFaultText(fault: Extract<Reply, { FxScripts: unknown }>["FxScripts"]["failures"][number]["why"]): string {
  if (fault === "NotAFile") return "This script is not a file. Select another script.";
  if (fault === "Limit") return "The script needs too much work, so it stopped. Start the cue stack again, or select another script.";
  if ("CannotRead" in fault) return "The desk cannot read the file of the script.";
  if ("Syntax" in fault) return `The file of the script is not JavaScript. ${fault.Syntax.text}`;
  if ("Setting" in fault) return `The script does not take the setting "${fault.Setting.name}". It draws with the other settings.`;
  if ("Contract" in fault) return `The script does not work with the desk. ${fault.Contract.text}`;
  if ("ThrownAtStart" in fault) return `The script has an error when it starts, so it is black. ${fault.ThrownAtStart.text}`;
  return `The script has an error when it draws, so its picture does not change. ${fault.Thrown.text}`;
}

const isNamed = (thing: unknown): boolean => isObject(thing) && Number.isSafeInteger(thing.id) && isText(thing.name);
const isWrongThing = (thing: unknown): boolean => isNamed(thing) && isObject(thing) && isText(thing.kind) && isText(thing.field) && (thing.stack === null || isNamed(thing.stack));

/** The file reader reports line, column and size as u32, and fixture and numbers as u16. */
function isUnopened(why: unknown): boolean {
  if (why === "CannotRead") return true;
  if (!singleTag(why)) return false;
  const tag = Object.keys(why)[0];
  const fields = why[tag];
  if (tag === "Thing") return isWrongThing(fields);
  if (!isObject(fields) || Object.keys(fields).length !== (tag === "Broken" ? 2 : 1)) return false;
  switch (tag) {
    case "Broken": return unsigned(fields.line, 0xffff_ffff) && unsigned(fields.column, 0xffff_ffff);
    case "Taken": return unsigned(fields.fixture, 0xffff);
    case "StackTaken": return unsigned(fields.stack, 0xffff);
    case "Refused": {
      // The notice summarizes the refusal.
      return isReason(fields.reason);
    }
    default: return false;
  }
}

const isShowFile = (show: unknown): boolean =>
  show === "Kept" || show === "Saving" || show === "None" || show === "NotSaved" ||
  (singleTag(show) && singleTag(show.LeftAlone) && isUnopened(show.LeftAlone.why));

/** A byte: a whole number from 0 to 255. */
const isByte = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 255;

/** The bytes of each universe: the frame and the universes. */
const isLevels = (levels: unknown): boolean => Array.isArray(levels) && levels.every((each) => Array.isArray(each) && each.every(isByte));

/** The universes of an output, from 1. An output can have none. */
const areUniverses = (list: unknown): boolean => Array.isArray(list) && list.every(positive);

/** The word of each status of an output, but "reconnecting", which comes with a count. */
const STATE_WORDS: Record<Extract<Status, string>, string> = { NotFound: "not found", Connecting: "connecting", Running: "running" };

/** Each rate of an output. */
const RATES: Record<Rate, true> = { "30": true, "44": true, "60": true };

/** The state of an output: its rate and its status. The lines of Outputs read both. */
const isOutput = (output: unknown): boolean =>
  output === null ||
  (isObject(output) && typeof output.testing === "boolean" && typeof output.rate === "string" && Object.hasOwn(RATES, output.rate) &&
    ((typeof output.status === "string" && Object.hasOwn(STATE_WORDS, output.status)) ||
      (singleTag(output.status) && isObject(output.status.Reconnecting) && unsigned(output.status.Reconnecting.failures, Number.MAX_SAFE_INTEGER))));

/** An output as the show sets it up: a test device, a DDP output or a DMX USB Pro, with its universes. */
const isProjectOutput = (output: unknown): boolean => {
  if (output === null) return true;
  if (!singleTag(output)) return false;
  if ("Attached" in output) return isObject(output.Attached) && areUniverses(output.Attached.universes);
  if (!("Kind" in output) || !isObject(output.Kind) || !areUniverses(output.Kind.universes) || !singleTag(output.Kind.kind)) return false;
  const kind = output.Kind.kind;
  if ("Ddp" in kind) return isObject(kind.Ddp) && typeof kind.Ddp.address === "string" && isOneOf(VALUES.Color, kind.Ddp.color);
  if ("ArtNet" in kind) return isObject(kind.ArtNet) && typeof kind.ArtNet.address === "string" && unsigned(kind.ArtNet.first, 32767);
  return isObject(kind.DmxUsbPro) && unsigned(kind.DmxUsbPro.adapter, 255) && kind.DmxUsbPro.adapter !== 0;
};

/** The tempo in charge and its beat, who sets it, and the source of the tempo that the operator selected. */
const isClock = (clock: unknown): boolean =>
  isObject(clock) &&
  typeof clock.bpm === "number" &&
  Number.isFinite(clock.bpm) &&
  isOneOf(VALUES.Source, clock.source) &&
  isOneOf(VALUES.TempoSource, clock.selected) &&
  typeof clock.beat_offset === "number" &&
  Number.isInteger(clock.beat_offset) &&
  typeof clock.start_on_audio === "boolean" &&
  typeof clock.no_beat === "boolean" &&
  typeof clock.beat === "number" &&
  Number.isFinite(clock.beat) &&
  isOneOf(VALUES.BpmRange, clock.bpm_range);

/** The state reads the Grand Master, Blackout and its hold, the plays, the clock and the frame number. Each output of it is a part on its own. */
const isState = (state: unknown): state is Record<string, unknown> & { outputs: unknown[] } =>
  isObject(state) &&
  isByte(state.master) &&
  unsigned(state.frame, Number.MAX_SAFE_INTEGER) &&
  Array.isArray(state.outputs) &&
  typeof state.blackout === "boolean" &&
  isObject(state.blackout_hold) && typeof state.blackout_hold.latched === "boolean" &&
  unsigned(state.blackout_hold.holders, Number.MAX_SAFE_INTEGER) &&
  Array.isArray(state.plays) && state.plays.every(isPlay) &&
  isClock(state.clock);

/** The project reads its outputs. Each output of it is a part on its own. */
const isProject = (project: unknown): project is Record<string, unknown> & { outputs: unknown[] } => isObject(project) && Array.isArray(project.outputs);

/** The IP address of each DDP device that the engine finds. */
const isDdp = (devices: unknown): boolean => Array.isArray(devices) && devices.every((device) => typeof device === "string");

/** The audio inputs that the engine finds, the selected one and its state. */
const isAudioInput = (input: unknown): boolean =>
  isObject(input) &&
  Array.isArray(input.devices) &&
  input.devices.every((device) => typeof device === "string") &&
  (input.chosen === null || typeof input.chosen === "string") &&
  isOneOf(VALUES.InputState, input.state) &&
  typeof input.level === "number";

/** Each part of the outputs and the show that a reply brings whole, with its check (FR10.1). `state` and `project` come after: each of their outputs is a part. */
const OUTPUT = {
  show: isShowFile,
  frame: isLevels,
  adapters: (found: unknown): boolean => unsigned(found, 255),
  ddp: isDdp,
  audio_input: isAudioInput,
} satisfies Partial<Record<keyof Picture, (value: unknown) => boolean>>;

type OutputPart = keyof typeof OUTPUT | "state" | "state.outputs" | "project" | "project.outputs";

const OUTPUT_PARTS = Object.keys(OUTPUT) as Array<keyof typeof OUTPUT>;

/** The parts of the outputs and the show in `body` that the desk cannot read: a part that is bad, or an output of `state` or `project` that is bad. */
function unreadOutputs(body: Record<string, unknown>): OutputPart[] {
  const { state, project } = body;
  return [
    ...OUTPUT_PARTS.filter((part) => !OUTPUT[part](body[part])),
    ...(!isState(state) ? ["state" as const] : state.outputs.every(isOutput) ? [] : ["state.outputs" as const]),
    ...(!isProject(project) ? ["project" as const] : project.outputs.every(isProjectOutput) ? [] : ["project.outputs" as const]),
  ];
}

/** A number of 16 bits: a 16-bit word of the programmer, a light, an address and a count. */
const WORD = 0xffff;

const isText = (value: unknown): value is string => typeof value === "string";

/** A number of the wire from 1, in 16 bits: a fixture, a light, a universe, a count. */
const number16 = (value: unknown): value is number => positive(value) && value <= WORD;

const isCopies = (value: unknown): value is NonNullable<Picture["copies"]> =>
  isObject(value) && Array.isArray(value.times) && value.times.every(Number.isSafeInteger) && typeof value.failed === "boolean";

const isLimits = (limits: unknown): boolean => limits === null || (isObject(limits) && unsigned(limits.min, WORD) && unsigned(limits.max, WORD));

/** The options of a fixture: the Patch shows each, and the Programmer reads the home values and the limits. */
const isOptions = (options: unknown): boolean =>
  isObject(options) && typeof options.exclude_grand_master === "boolean" && typeof options.exclude_blackout === "boolean" &&
  Array.isArray(options.home) && options.home.every((home) => isObject(home) && unsigned(home.channel, WORD) && isByte(home.value)) &&
  isLimits(options.pan) && isLimits(options.tilt) && isOneOf(VALUES.DimmerCurve, options.dimmer_curve) && unsigned(options.maximum_intensity, 100);

/** Channels one after the other over all universes. */
const isChannelRun = (run: unknown): boolean => isObject(run) && unsigned(run.start, Number.MAX_SAFE_INTEGER) && unsigned(run.count, Number.MAX_SAFE_INTEGER);

/** The size, the pixels and the wiring of a pixel panel, and `null` for each other fixture. */
const isPanel = (panel: unknown): boolean =>
  panel === null ||
  (isObject(panel) && number16(panel.columns) && number16(panel.rows) && isOneOf(VALUES.PixelOrder, panel.color) && isObject(panel.wiring) && isOneOf(VALUES.Corner, panel.wiring.corner) &&
    isOneOf(VALUES.Wire, panel.wiring.wire) && isOneOf(VALUES.Along, panel.wiring.along) && isOneOf(VALUES.Split, panel.wiring.split));

/** The Patch, the Programmer and Why read each fixture: its numbers, its names, its address in a universe of 512 channels, its lights and its options. */
const isPatched = (fixture: unknown): boolean =>
  isObject(fixture) && number16(fixture.fixture) && isText(fixture.name) && isText(fixture.maker) && isText(fixture.model) && isText(fixture.mode) &&
  number16(fixture.universe) && number16(fixture.address) && fixture.address <= 512 && number16(fixture.channels) && Array.isArray(fixture.runs) && fixture.runs.every(isChannelRun) && isPanel(fixture.panel) && unsigned(fixture.first, WORD) && unsigned(fixture.lights, WORD) &&
  (fixture.layout === null || (isObject(fixture.layout) && unsigned(fixture.layout.width, WORD) && unsigned(fixture.layout.height, WORD))) && isOptions(fixture.options);

const isPatch = (patch: unknown): boolean => Array.isArray(patch) && patch.every(isPatched);

const isMember = (member: unknown): boolean =>
  singleTag(member) && ("Fixture" in member ? isObject(member.Fixture) && number16(member.Fixture.fixture) : isObject(member.Light) && number16(member.Light.light));

/** The grid of a group: a cell for each of its `members`, and no more cells than a grid has at most. */
const isGrid = (grid: unknown, members: number): boolean =>
  isObject(grid) && number16(grid.columns) && number16(grid.rows) && grid.columns * grid.rows <= LIMITS.grid_cells &&
  Array.isArray(grid.cells) && grid.cells.length === members && grid.cells.every((cell) => Array.isArray(cell) && cell.length === 2 && number16(cell[0]) && number16(cell[1]));

const isGroups = (groups: unknown): boolean =>
  Array.isArray(groups) && groups.every((group) => isObject(group) && positive(group.id) && isText(group.name) && Array.isArray(group.members) && group.members.every(isMember) && isGrid(group.grid, group.members.length));

const isGroupProperties = (groups: unknown): boolean =>
  Array.isArray(groups) && groups.every((each) => isObject(each) && isText(each.group) && Array.isArray(each.properties) && each.properties.every((property) => isText(property) || singleTag(property)));

const isGroupMasters = (masters: unknown): boolean => Array.isArray(masters) && masters.every((master) => isObject(master) && isText(master.group) && isByte(master.level));

/** A colour in 16-bit words. */
const isRgb = (colour: unknown): boolean => isObject(colour) && unsigned(colour.red, WORD) && unsigned(colour.green, WORD) && unsigned(colour.blue, WORD);

const isPalettes = (palettes: unknown): boolean => Array.isArray(palettes) && palettes.every((palette) => isObject(palette) && isText(palette.name) && isRgb(palette.colour) && (palette.light === undefined || isRgb(palette.light)));

const isTypes = (types: unknown): boolean => Array.isArray(types) && types.every((type) => isObject(type) && isText(type.name) && Array.isArray(type.channels));
const isPositionPalettes = (palettes: unknown): boolean => Array.isArray(palettes) && palettes.every((palette) => isObject(palette) && isText(palette.name));

/** The Programmer shows the intensity, the colour and the position that a light holds, or none of them, whether the light holds each gobo wheel, and its controls. */
const isHeldLight = (light: unknown): boolean =>
  isObject(light) && number16(light.light) && (light.intensity === null || unsigned(light.intensity, WORD)) && (light.colour === null || isRgb(light.colour)) &&
  (light.position === null || (isObject(light.position) && unsigned(light.position.pan, WORD) && unsigned(light.position.tilt, WORD))) &&
  Array.isArray(light.gobos) && light.gobos.every((held) => typeof held === "boolean") && (light.controls === undefined || isObject(light.controls));

const isLights = (lights: unknown): lights is HeldLight[] => Array.isArray(lights) && lights.every(isHeldLight);

/** Each part of the rig and the programmer that a reply brings whole or as `null`, with its check (FR10.1, A 114). `lights` comes after: it is a list of changes. */
const RIG = {
  patch: isPatch,
  groups: isGroups,
  group_properties: isGroupProperties,
  group_masters: isGroupMasters,
  palettes: isPalettes,
  position_palettes: isPositionPalettes,
  types: isTypes,
  cues: areSavedCues,
  layouts: isLayouts,
  room: isRoom,
  mappings: isMappings,
  waiting: (waiting: unknown): boolean => Array.isArray(waiting) && waiting.every((each) => isObject(each) && isObject(each.of) && typeof each.name === "string" && typeof each.removed === "boolean" && isObject(each.used) && Array.isArray(each.lost)),
  song_cues: isSongCues,
  song_phases: isSongPhases,
  songs: isSongs,
  open_song: isOpenSong,
  record_live: isRecordLive,
  controller: isController,
  session_log: isSessionLog,
  musicky: isMusicky,
  doctor: isDoctor,
  virtualdj: isVirtualDj,
  programmer: isProgrammed,
  held_channels: (runs: unknown): boolean => Array.isArray(runs) && runs.every((run) => isObject(run) && number16(run.universe) && number16(run.address) && number16(run.count)),
  record_option: (option: unknown): boolean => isOneOf(VALUES.RecordOption, option),
  load: (load: unknown): boolean => isObject(load) && isSummary(load.playhead) && isSummary(load.playhead_error) && isSummary(load.audio_hash) && isSummary(load.song_data) && isLink(load.link),
} satisfies Partial<Record<keyof Picture, (value: unknown) => boolean>>;

type RigPart = keyof typeof RIG | "lights" | "recorded";

/** A part of a reply that the desk reads. */
export type Part = ExecutePart | OutputPart | RigPart;

/** A place that shows a fault: a view, or the bar. The bar holds the layout buttons. */
export type Place = View | "Bar";

/** The places that read each part: a bad part shows one fault in each of them, and in no other place (A 112, A 114). */
const READERS: Record<Part, Place[]> = {
  ...(Object.fromEntries(EXECUTE_PARTS.map((part) => [part, ["Execute"]])) as Record<ExecutePart, Place[]>),
  colours: ["Execute", "Running"],
  phase_stacks: ["Phases"],
  show: ["Show file"],
  frame: ["Outputs", "Visualizer"],
  adapters: ["Outputs"],
  ddp: ["Outputs"],
  audio_input: ["Execute"],
  state: ["Masters", "Execute", "Running", "Outputs"],
  "state.outputs": ["Outputs"],
  project: ["Outputs"],
  "project.outputs": ["Outputs"],
  patch: ["Patch", "Programmer", "Fixture selection", "Why", "Visualizer"],
  groups: ["Programmer", "Fixture selection", "Masters", "Visualizer"],
  group_properties: ["Execute"],
  group_masters: ["Masters"],
  palettes: ["Programmer"],
  position_palettes: ["Programmer"],
  types: ["Patch"],
  lights: ["Programmer", "Fixture selection"],
  held_channels: ["Programmer", "Fixture selection"],
  cues: ["Execute", "Running", "Programmer", "Why"],
  layouts: ["Bar"],
  room: ["Visualizer"],
  mappings: [],
  waiting: [],
  song_cues: ["Timeline"],
  song_phases: ["Song list", "Timeline"],
  songs: ["Song list", "Timeline"],
  open_song: ["Song list", "Timeline"],
  record_live: ["Timeline"],
  controller: [],
  session_log: ["Engine"],
  musicky: [],
  doctor: [],
  virtualdj: ["Song list"],
  programmer: ["Programmer", "Attribute", "Fixture selection"],
  record_option: ["Programmer"],
  recorded: ["Programmer"],
  load: [],
};

/** The fault that a place shows while it reads a part that the desk could not read in its last reply. */
export const unreadOf = (picture: Picture | undefined, place: Place): string | undefined =>
  !picture?.unread.some((part) => READERS[part].includes(place)) ? undefined
  : place === "Bar" ? "The desk cannot read the layouts from the engine. The bar shows only the layouts that the desk can read." : `The desk cannot read ${place} from the engine. ${place} shows only the values that the desk can read.`;

/** A reply is an object that holds the library. Each other part has a check of its own. */
const isParts = (value: unknown): value is Record<string, unknown> => isObject(value) && value.library !== undefined;

/** A channel at its level: universe, address and value from the wire. */
const isChannel = (value: unknown): boolean => isObject(value) && positive(value.universe) && positive(value.address) && isByte(value.value);

/** The room before the first picture. */
export const NO_ROOM: RoomPicture = { size: { sides: [-2000, 2000, -2000, 2000], height: 4000 }, haze: 0, things: [], trusses: [], rows: [], places: [], shapes: [], stand_ins: [] };

/** The picture before the first `Picture`: no part has a value. A part that is bad in the first `Picture` keeps its value here (A 113). The Grand Master is at full, as the bar shows it with no picture. */
const blank = (library: Library): Picture => ({
  state: { frame: 0, blackout: false, blackout_hold: { latched: false, holders: 0 }, master: 255, outputs: [], plays: [], stops: false, clock: { bpm: 124, feed: 124, source: "Feed", selected: "Number", beat_offset: 0, no_beat: false, start_on_audio: false, bpm_range: "From72To144", beat: 0, elapsed: 0 } },
  project: { outputs: [] },
  show: undefined,
  library,
  universes: [],
  frame: [],
  cues: [],
  buttons: [],
  controls: [],
  pages: [[8, 8, 1]],
  locked: false,
  steps: { undo: null, redo: null, live: false },
  lit: { find: [], highlight: [] },
  recorded: null,
  priorities: [],
  fade_outs: [],
  solo_groups: [],
  chase_orders: [],
  timings: [],
  speeds: [],
  time_units: [],
  phase_stacks: { show: [], song: [] },
  colours: [],
  default_fade_out: 0,
  layouts: [],
  room: NO_ROOM,
  mappings: [],
  waiting: [],
  song_cues: [],
  song_phases: [],
  songs: [],
  open_song: { song: null, playhead: 0, runs: false, perform: false, follows: null, light: null },
  record_live: { on: false, stores: { Not: { why: "NoSong" } }, take: null, refused: null, tail: [] },
  controller: { name: null, devices: [], turn: 0, layout: "Show", page: 1, selected: 0, go: null, records: false, recorded: 0 },
  session_log: { choice: "Off", file: null, collector: null, answers: null, refused: false },
  musicky: { folder: "", is_default: true, analysis: { path: "", songs: "NotFound" }, corrections: { path: "", songs: "NotFound" } },
  doctor: null,
  virtualdj: { report_period: 10, mixer: null },
  programmer: NOTHING_SELECTED,
  patch: [],
  groups: [],
  group_properties: [],
  group_masters: [],
  palettes: [],
  position_palettes: [],
  types: [],
  lights: [],
  held_channels: [],
  record_option: "ChangedAttributes",
  load: { audio_hash: null, song_data: null, playhead: null, playhead_error: null, link: { latency: null, work: null, refused: 0 }, undo: { steps: 0, bytes: 0 }, network_search: null },
  adapters: 0,
  ddp: [],
  devices: [],
  searching: false,
  audio_input: { devices: [], chosen: null, state: "Off", level: -60 },
  unread: [],
});

/** The picture after a reply. `undefined` until the first `Picture`. Answers to a request change nothing. */
export function receive(picture: Picture | undefined, reply: Reply): Picture | undefined {
  if (typeof reply === "string") return picture;
  if ("Picture" in reply) return restated(picture ?? blank(reply.Picture.library), reply.Picture);
  if (!("Changed" in reply) || picture === undefined) return picture;
  const { library, channels } = reply.Changed;
  const read = delta(EXECUTE, picture, reply.Changed);
  const rig = delta(RIG, picture, reply.Changed);
  const lights = readLights(picture, reply.Changed.lights, false);
  const made = readRecorded(picture, reply.Changed.recorded, false);
  const outputs = readOutputs(picture, reply.Changed, false);
  const screens = screensAfter(picture.screens, reply.Changed.screens);
  const record_live = rig.parts.record_live === picture.record_live ? picture.record_live : recordedAfter(picture.record_live, rig.parts.record_live);
  return { ...outputs.parts, library, ...read.parts, ...rig.parts, ...(screens && { screens }), record_live, lights: lights.lights, recorded: made.recorded, universes: Array.isArray(channels) && channels.every(isChannel) ? merge(picture.universes, channels) : picture.universes, unread: [...read.unread, ...rig.unread, ...lights.unread, ...made.unread, ...outputs.unread] };
}

/** A `Picture`: the first, or one after the connection went. `picture` is what the desk had before (`blank` for the first). Its parts are each on their own, as in a `Changed` reply (FR10.1, A 113, A 114). */
function restated(picture: Picture, body: Extract<Reply, { Picture: unknown }>["Picture"]): Picture {
  const outputs = readOutputs(picture, body, true);
  const read = delta(EXECUTE, picture, body, true);
  const rig = delta(RIG, picture, body, true);
  const lights = readLights(picture, body.lights, true);
  const made = readRecorded(picture, body.recorded, true);
  const screens = isScreens(body.screens) ? body.screens : picture.screens;
  return { ...body, ...outputs.parts, ...read.parts, ...rig.parts, ...(screens && { screens }), lights: lights.lights, recorded: made.recorded, universes: isLevels(body.universes) ? body.universes : picture.universes, unread: [...read.unread, ...rig.unread, ...lights.unread, ...made.unread, ...outputs.unread] };
}

/**
 * The parts of `checks` after a reply, each on its own (FR10.1). A good part replaces the part before, and its fault goes.
 * A bad part keeps the last good value and is unread. A part with no new value (null) keeps its value, and its fault stays.
 * `whole` is true for a `Picture`: it has each part, so the check decides about null as about each value.
 */
function delta<Name extends Part & keyof Picture>(checks: Record<Name, (value: unknown) => boolean>, picture: Picture, changed: NoInfer<Record<Name, unknown>>, whole = false): { parts: Pick<Picture, Name>; unread: Name[] } {
  const names = Object.keys(checks) as Name[];
  const good = (part: Name) => (whole || changed[part] !== null) && checks[part](changed[part]);
  const parts = Object.fromEntries(names.map((part) => [part, good(part) ? changed[part] : picture[part]])) as Pick<Picture, Name>;
  return { parts, unread: names.filter((part) => (changed[part] === null && !whole ? picture.unread.includes(part) : !good(part))) };
}

/**
 * The lights after a reply. `whole` is true for a `Picture`: its lights replace the lights before. A `Changed` reply has the lights that changed (A 114): an empty list is no new value, and its fault stays.
 * A bad list keeps the last good lights and is unread.
 */
function readLights(picture: Picture, lights: unknown, whole: boolean): { lights: HeldLight[]; unread: Array<"lights"> } {
  if (!isLights(lights)) return { lights: picture.lights, unread: ["lights"] };
  if (whole) return { lights, unread: [] };
  return { lights: hold(picture.lights, lights), unread: lights.length === 0 && picture.unread.includes("lights") ? ["lights"] : [] };
}

const isScreens = (screens: unknown): screens is Screen[] => Array.isArray(screens) && screens.every((screen) => isObject(screen) && Number.isSafeInteger(screen.id) && isText(screen.name) && isText(screen.data));

/** The screens after a `Changed` reply: it has only those that changed. A bad part keeps the screens before. */
function screensAfter(screens: Screen[] | undefined, changed: unknown): Screen[] | undefined {
  if (!isObject(changed) || !isScreens(changed.put) || !Array.isArray(changed.gone)) return screens;
  const { put, gone } = changed;
  return [...(screens ?? []).filter(({ id }) => !gone.includes(id) && !put.some((each) => each.id === id)), ...put].sort((a, b) => a.id - b.id);
}

/** The recorded cue stack after a reply. A `Changed` reply with no key `recorded` has no new value, because null says that there is none. A bad one keeps the one before and is unread. */
function readRecorded(picture: Picture, recorded: unknown, whole: boolean): { recorded: number | null; unread: Array<"recorded"> } {
  if (recorded === undefined && !whole) return { recorded: picture.recorded, unread: picture.unread.includes("recorded") ? ["recorded"] : [] };
  return recorded === null || number16(recorded) ? { recorded, unread: [] } : { recorded: picture.recorded, unread: ["recorded"] };
}

const isCovered = (stack: unknown): boolean => isObject(stack) && Number.isSafeInteger(stack.stack) && Number.isSafeInteger(stack.under);
const isOverridden = (stack: unknown): boolean => isObject(stack) && Number.isSafeInteger(stack.stack) && Array.isArray(stack.by) && typeof stack.all === "boolean";
const isSongStack = (stack: unknown): boolean =>
  isObject(stack) && typeof stack.level === "string" && Number.isSafeInteger(stack.stack) && Number.isSafeInteger(stack.control) && Number.isSafeInteger(stack.load) &&
  (stack.take === null || between(stack.take, 0, 255)) &&
  (stack.deck === undefined || Number.isSafeInteger(stack.deck)) &&
  (stack.show_level === undefined || between(stack.show_level, 0, 100));

/**
 * The parts of the outputs and the show after a reply, each on its own (FR10.1). A good part replaces the part before, and its fault goes with the next good part.
 * A bad part keeps the last good value and is unread. An output of `state` or `project` that is bad keeps the output before, at its number.
 * `restates` is true for a `Picture`: with no name in it, the show has no file. In a `Changed` reply no name is no new name, but a new show has not the name of the show before it.
 */
function readOutputs(picture: Picture, body: Record<string, unknown>, restates: boolean): { parts: Pick<Picture, "show" | "lost_at_quit" | "show_id" | "show_name" | "recent_files" | "old_file" | "copies" | "file_waits" | "play_again" | "song_stacks" | "covered" | "overridden" | "frame" | "adapters" | "ddp" | "devices" | "searching" | "audio_input" | "state" | "project">; unread: OutputPart[] } {
  const unread = unreadOutputs(body);
  const whole = Object.fromEntries(OUTPUT_PARTS.map((part) => [part, unread.includes(part) ? picture[part] : body[part]])) as Pick<Picture, keyof typeof OUTPUT>;
  const kept = <T>(before: Array<T | null>, now: unknown[], each: (output: unknown) => boolean): Array<T | null> => now.map((output, at) => (each(output) ? (output as T | null) : (before[at] ?? null)));
  const { state, project } = body;
  const recent = Array.isArray(body.recent_files) && body.recent_files.every(isText) ? body.recent_files : picture.recent_files;
  const waits = Array.isArray(body.file_waits) && body.file_waits.every(isText) ? body.file_waits : picture.file_waits;
  const again = Array.isArray(body.play_again) && body.play_again.every(number16) ? body.play_again : picture.play_again;
  const songStacks = Array.isArray(body.song_stacks) && body.song_stacks.every(isSongStack) ? (body.song_stacks as SongStack[]) : picture.song_stacks;
  const covered = Array.isArray(body.covered) && body.covered.every(isCovered) ? (body.covered as CoveredStack[]) : picture.covered;
  const overridden = Array.isArray(body.overridden) && body.overridden.every(isOverridden) ? (body.overridden as OverriddenStack[]) : picture.overridden;
  const devices = Array.isArray(body.devices) && body.devices.every(isObject) ? (body.devices as OutputDevice[]) : picture.devices;
  const searching = typeof body.searching === "boolean" ? body.searching : picture.searching;
  const lost = typeof body.lost_at_quit === "boolean" ? body.lost_at_quit : picture.lost_at_quit;
  const id = typeof body.show_id === "number" && unsigned(body.show_id, 0xffff_ffff) ? body.show_id : picture.show_id;
  const gone = restates || id !== picture.show_id;
  const name = isText(body.show_name) ? body.show_name : gone ? null : picture.show_name;
  const old = isText(body.old_file) ? body.old_file : gone ? null : picture.old_file;
  const copies = isCopies(body.copies) ? body.copies : gone ? null : picture.copies;
  return {
    parts: {
      ...whole,
      ...((lost !== undefined || "lost_at_quit" in body) && { lost_at_quit: lost }),
      ...((id !== undefined || "show_id" in body) && { show_id: id }),
      ...((name || "show_name" in body) && { show_name: name }),
      ...((recent || "recent_files" in body) && { recent_files: recent }),
      ...((old || "old_file" in body) && { old_file: old }),
      ...((copies || "copies" in body) && { copies }),
      devices,
      searching,
      ...((waits || "file_waits" in body) && { file_waits: waits }),
      ...((again || "play_again" in body) && { play_again: again }),
      ...((songStacks || "song_stacks" in body) && { song_stacks: songStacks }),
      ...((covered || "covered" in body) && { covered }),
      ...((overridden || "overridden" in body) && { overridden }),
      state: isState(state) ? { ...(state as StateRead), outputs: kept(picture.state.outputs, state.outputs, isOutput) } : picture.state,
      project: isProject(project) ? { ...(project as Pick<Project, "outputs">), outputs: kept(picture.project.outputs, project.outputs, isProjectOutput) } : picture.project,
    },
    unread,
  };
}

/** The lights after a change: a changed light replaces the one before, and a light that holds no part goes. */
export function hold(lights: HeldLight[], changed: HeldLight[]): HeldLight[] {
  if (changed.length === 0) return lights;
  const by = new Map(lights.map((light) => [light.light, light]));
  for (const light of changed) {
    if (light.intensity === null && light.colour === null && light.position === null && !light.gobos.includes(true) && light.controls === undefined) by.delete(light.light);
    else by.set(light.light, light);
  }
  return [...by.values()].sort((a, b) => a.light - b.light);
}

/** Names the record as the operator finds it. He does not see the number of a cue in the show. */
function wrongThing({ kind, id, name, stack, field }: Extract<Unopened, { Thing: unknown }>["Thing"]): string {
  const cueStack = (of: { id: number; name: string }) => `cue stack ${of.id} "${of.name}"`;
  const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  const what = capital(kind === "Stack" ? cueStack({ id, name }) : `${kind}${name && ` "${name}"`}${stack ? ` of ${cueStack(stack)}` : ""}`);
  return kind === "Cue" && field === "stack" ? `${what} has no cue stack.` : `${what} has a wrong value: ${capital(field.replaceAll("_", " "))}.`;
}

function unopenedReason(why: Unopened, by: "engine" | "desk"): string {
  if (why === "CannotRead") return `The ${by} could not read the show file.`;
  if ("Thing" in why) return wrongThing(why.Thing);
  if ("Broken" in why) return `The show file has an error at line ${why.Broken.line}, column ${why.Broken.column}.`;
  if ("Taken" in why) return `Fixture ${why.Taken.fixture} repeats a fixture or light number.`;
  if ("StackTaken" in why) return `More than one cue stack uses number ${why.StackTaken.stack}.`;
  return `The ${by} could not apply the settings in this show.`;
}

/** A healthy file needs no trouble notice. */
export function showTrouble(show: ShowFile): string | undefined {
  if (typeof show === "object") return `${unopenedReason(show.LeftAlone.why, "engine")} Changes are unsaved.`;
  switch (show) {
    case "Kept":
    case "Saving": return undefined;
    case "None": return "No show file chosen. Changes are unsaved.";
    case "NotSaved": return "Changes are unsaved.";
  }
}

const COPY_TIME = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium" });

/** The date and the time of a copy of the show, on the clock of this computer. */
export const copyTime = (time: number): string => COPY_TIME.format(time);

/** The line at the bottom of the desk: the name of the show file and its state, for example "Saturday, saved". `known` is false with no engine: then only the name. `saving`: the desk shows that a save waits or runs. Empty until the engine tells the name of a new show. */
export function showLine({ show, show_name }: Picture, known: boolean, saving: boolean): string {
  const name = show_name ?? (show === "None" || typeof show === "object" ? "No show file" : "");
  if (name === "" || show === undefined || !known) return name;
  return `${name}, ${showTrouble(show) ? "changes are unsaved" : saving ? "saving…" : "saved"}`;
}

const SAVE_FAILURE = {
  ChooseFile: "Choose a new show file with Save as.",
  InvalidPath: "Enter a full path ending in .bossylights.",
  AlreadyExists: "A file already exists there. Choose a new name.",
  CannotWrite: "Could not write the show. Choose a writable folder or check the disk space.",
  EmptyName: "Type a name.",
  SlashInName: "A name cannot have the character /.",
} satisfies Record<Extract<Reply, { SaveFailed: unknown }>["SaveFailed"]["why"], string>;

/** Some system file choosers return the bare name even when a file type was selected. */
export function nativeShowPath(path: string): string {
  return path.endsWith(".bossylights") ? path : `${path}.bossylights`;
}

/** What the engine reported about this attempt. The subscription supplies the current file state. */
export function saveError(reply: Reply | undefined): string | undefined {
  if (reply === "Accepted") return undefined;
  if (!reply) return "The engine disconnected before confirming the save.";
  if (reply === "Stopping") return "The engine is stopping.";
  if (typeof reply === "object" && "OpenFailed" in reply) return unopenedReason(reply.OpenFailed.why, "desk");
  if (typeof reply === "object" && "SaveFailed" in reply) return SAVE_FAILURE[reply.SaveFailed.why];
  return "Save failed. Try again.";
}

/** A universe has 512 channels. */
export const CHANNELS = 512;

/** A channel counted from 0 over all universes. */
export const flat = (at: ChannelNumbers): number => (at.universe - 1) * CHANNELS + at.address - 1;

/** The fixture that uses the channel `at`, counted from 0 over all universes. A free channel has none. */
export const fixtureAt = (patch: readonly Patched[], at: number): Patched | undefined => patch.find(({ runs }) => runs.some(({ start, count }) => start <= at && at < start + count));

/** The place of the channel `channel` of `fixture`, from 1, counted from 0 over all universes. -1 when it has no such channel. */
export function channelAt({ runs }: Patched, channel: number): number {
  let before = channel - 1;
  for (const { start, count } of runs) {
    if (before < count) return start + before;
    before -= count;
  }
  return -1;
}

/** Whether the programmer holds a value: of a light, or a channel. */
export const holdsValue = (picture: Picture | undefined): boolean => picture !== undefined && (picture.lights.length > 0 || picture.held_channels.length > 0 || picture.programmer.groups.length > 0);

/** Whether `runs`, the held channels of the picture, have a channel of the `count` channels from `at`, counted from 0 over all universes. */
export const holdsChannel = (runs: Picture["held_channels"], at: number, count = 1): boolean => runs.some((run) => flat(run) < at + count && flat(run) + run.count > at);

/** Lists each channel of `frame` that is not at 0, in channel order. It counts from 1, as the engine does. */
export function litChannels(frame: Levels[]): ChannelLevel[] {
  return frame.flatMap((levels, u) => levels.flatMap((value, a) => (value === 0 ? [] : [{ universe: u + 1, address: a + 1, value }])));
}

/** Lists each channel that an output sent and that is not at 0. Its bytes are those of `universes`: each one with how many of its channels it has there. */
export function sentLevels(universes: [number, number][], bytes: number[]): ChannelLevel[] {
  let from = 0;
  const frame = universes.map(([, count]) => bytes.slice(from, (from += count)));
  return litChannels(frame).map((channel) => ({ ...channel, universe: universes[channel.universe - 1]![0] }));
}

/**
 * The engine frame of the picture that the page shows. Each open debug cell and the light of the fixtures show the picture at which their answer was asked, so the page shows the oldest of them.
 * It shows no frame while one of them waits for its first answer: the result is undefined.
 */
export function shownFrame(picture: number, cells: ReadonlyArray<number | undefined>): number | undefined {
  const answered = cells.filter((cell): cell is number => cell !== undefined);
  return answered.length < cells.length ? undefined : Math.min(picture, ...answered);
}

/** What the debug mode of an output shows: "1/1 255 · 1/3 40". */
export function sentText(universes: [number, number][], bytes: number[]): string {
  if (bytes.length === 0) return "No values sent yet";
  return sentLevels(universes, bytes).map(({ universe, address, value }) => `${universe}/${address} ${value}`).join(" · ") || "Every channel at 0";
}

/**
 * The number of channels that the outputs send in each universe, from channel 1. 0: no output sends the universe.
 * A DDP output sends whole pixels: RGB sends 510 of 512 channels in one universe.
 */
export function sentChannels(outputs: Array<ProjectOutput | null>, universes: number): number[] {
  return Array.from({ length: universes }, (_, u) => Math.max(0, ...outputs.map((output) => (output ? sentIn(output, u + 1) : 0))));
}

function sentIn(output: ProjectOutput, universe: number): number {
  const universes = universesOf(output);
  const at = universes.indexOf(universe);
  if (at < 0) return 0;
  const kind = "Kind" in output ? output.Kind.kind : undefined;
  const whole = kind && "Ddp" in kind ? (kind.Ddp.color === "Rgb" ? 3 : 4) : 1;
  const all = universes.length * 512;
  return Math.min(512, all - (all % whole) - at * 512);
}

/** The universes with these channels at their new levels. Counts from 1, as the engine does. */
export function merge(universes: Levels[], channels: ChannelLevel[]): Levels[] {
  if (channels.length === 0) return universes;
  const next = universes.map((levels) => [...levels]);
  for (const { universe, address, value } of channels) {
    if (universe < 1 || address < 1 || address > 512) continue;
    // a universe that nothing used before has an empty list, or none
    while (next.length < universe) next.push([]);
    const levels = next[universe - 1]!;
    while (levels.length < 512) levels.push(0);
    levels[address - 1] = value;
  }
  return next;
}

/** Whether the picture is what the engine says now, or the last one before the connection went. */
export type Seen = "now" | "before";

/** Every output the engine runs, by its number from 1, in plain words: where it sends, its state, and how often while it runs. `running` is true only when the engine says now that the output runs. */
export function outputLines(picture: Picture, seen: Seen): Array<{ output: number; text: string; running: boolean }> {
  return picture.state.outputs.flatMap((output, at) =>
    output ? [{ output: at + 1, text: outputLine(output, picture.project.outputs[at], seen), running: seen === "now" && output.status === "Running" }] : [],
  );
}

/**
 * Every output with a fault, in the order of the output numbers: "DMX USB Pro, reconnecting · DMX USB Pro 2, not found". Empty with no fault.
 * A new output is not found until its first frame, so not found is a fault only after a frame failed.
 */
export function outputFaults(picture: Picture): string {
  return picture.state.outputs
    .flatMap((output, at) => {
      const fault = output && (typeof output.status !== "string" || (output.status === "NotFound" && output.counters?.failed > 0));
      return fault ? [`${outputName(picture.project.outputs[at])}, ${stateWord(output.status)}`] : [];
    })
    .join(" · ");
}

/** "DMX USB Pro, running, 44 a second", "DDP to 10.0.0.5:4048, reconnecting". Seen before: "state not known". */
export function outputLine(output: Pick<Output, "status" | "rate">, setUp: ProjectOutput | null | undefined, seen: Seen): string {
  if (seen === "before") return `${outputName(setUp)}, state not known`;
  const state = stateWord(output.status);
  return [outputName(setUp), state, ...(state === "running" ? [`${output.rate} a second`] : [])].join(", ");
}

/** Each state that an output can have: each status with each rate. Only "running" says its rate. */
const EACH_STATE: Array<Pick<Output, "status" | "rate">> = [
  ...(Object.keys(STATE_WORDS) as Array<keyof typeof STATE_WORDS>).flatMap((status) => (Object.keys(RATES) as Rate[]).map((rate) => ({ status, rate }))),
  { status: { Reconnecting: { failures: 1 } }, rate: "44" },
];

/** Each text that `outputLine` can give for the output with `setUp`. A line keeps the room of each one, so a new state moves no control. */
export function outputLineTexts(setUp: ProjectOutput | null | undefined): string[] {
  return [...new Set((["now", "before"] as const).flatMap((seen) => EACH_STATE.map((output) => outputLine(output, setUp, seen))))];
}

/** The name of an output in the UI: where it sends. */
export function outputName(setUp: ProjectOutput | null | undefined): string {
  if (!setUp) return "an output";
  if ("Attached" in setUp) return "a test device";
  const kind = setUp.Kind.kind;
  if ("Ddp" in kind) return `DDP to ${kind.Ddp.address}`;
  if ("ArtNet" in kind) return `Art-Net to ${kind.ArtNet.address}`;
  return adapterName(kind.DmxUsbPro.adapter);
}

export const universesOf = (output: ProjectOutput): number[] => ("Kind" in output ? output.Kind : output.Attached).universes;

/** The universes that an output sends: "universe 1", "universes 1, 3 to 5", "no universe". */
export function outputUniverses(setUp: ProjectOutput): string {
  const runs: [number, number][] = [];
  for (const universe of universesOf(setUp)) {
    const last = runs.at(-1);
    if (last?.[1] === universe - 1) last[1] = universe;
    else runs.push([universe, universe]);
  }
  const names = runs.map(([first, last]) => (first === last ? `${first}` : `${first} to ${last}`)).join(", ");
  return names === "" ? "no universe" : `universe${universesOf(setUp).length === 1 ? "" : "s"} ${names}`;
}

/** The byte that a master fader sends at `percent`. It takes 0 to 100 and gives 0 to 255, with one rounding (50% = 128). */
export const masterLevel = (percent: number): number => Math.round((percent * 255) / 100);

/** The percent that a master fader shows for the byte that the engine reports. */
export const masterPercent = (level: number): number => Math.round((level * 100) / 255);

/** The name of a DMX USB Pro adapter in the UI: "DMX USB Pro" for adapter 1, "DMX USB Pro 2" for adapter 2. */
export function adapterName(adapter: number): string {
  return adapter === 1 ? "DMX USB Pro" : `DMX USB Pro ${adapter}`;
}

function stateWord(status: Status): string {
  return typeof status === "string" ? STATE_WORDS[status] : "reconnecting";
}
