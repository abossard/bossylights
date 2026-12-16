// What the engine reported last, kept in step with its replies. A calculation.
import type { Button, ChannelLevel, ColourPalette, Grouped, GroupMaster, HeldLight, Levels, Library, LookChaseOrder, LookFadeOut, LookPriority, LookSoloGroup, LookTiming, Output, Patched, PositionPalette, Project, ProjectOutput, Reply, SavedLook, ShowFile, State, Status, StoredLayout, Unopened, View } from "./engine-api";

export interface Picture {
  state: State;
  project: Project;
  show: ShowFile;
  library: Library;
  universes: Levels[];
  /** The bytes of the last frame, every universe: what the outputs send. Whole in each reply. */
  frame: Levels[];
  looks: SavedLook[];
  /** The page, the cell and the size of each button in Execute. */
  buttons: Button[];
  /** The number of pages of Execute. */
  pages: number;
  /** Whether Execute is locked (Q23). */
  locked: boolean;
  /** The priority level of each saved look. */
  priorities: LookPriority[];
  /** The Fade out of each saved look, in seconds. */
  fade_outs: LookFadeOut[];
  /** The solo group of each saved look in a solo group (A 48). */
  solo_groups: LookSoloGroup[];
  /** The order of each saved cue stack (A 52). */
  chase_orders: LookChaseOrder[];
  /** The timing of each saved cue stack (A 54). */
  timings: LookTiming[];
  /** The Default Fade out: the Fade out of each new cue stack, in seconds. */
  default_fade_out: number;
  /** The layouts that the operator stored, in the order of storing (A 72). */
  layouts: StoredLayout[];
  /** Every patched fixture, by number. */
  patch: Patched[];
  /** Every group, in the order they were made. */
  groups: Grouped[];
  /** Every group master of Playback, in the order they were added (A 37). */
  group_masters: GroupMaster[];
  /** Every colour palette, in the order they were made. */
  palettes: ColourPalette[];
  /** Every position palette, in the order they were made. */
  position_palettes: PositionPalette[];
  /** Every light that holds a part in the programmer, by number. */
  lights: HeldLight[];
  /** How many DMX USB Pro adapters the engine finds now: adapters 1 to this number, in the order of their USB serial numbers. */
  adapters: number;
  /** The IP address of each DDP device that the engine finds now, with its port, in order. */
  ddp: string[];
  /** The parts that the desk could not read in the last reply that had them (FR10.1). The picture keeps the last good value of each, and each view that reads a part shows a fault (A 112). */
  unread: Part[];
}

/**
 * A reply as the engine sends it: a unit variant as a string, any other as an object of exactly one key
 * (serde's externally tagged form). `Picture` and `Changed` also carry the parts the picture is made of.
 * Anything else is undefined: the engine said something this UI cannot read.
 * A bad part of Execute, of the outputs or of the show in a `Changed` reply does not make the reply unreadable: `receive` takes each part on its own (FR10.1).
 * The same holds for a `Picture` reply when `known` is true: the desk has a picture already, so it can keep the last good value of a bad part of the outputs and the show.
 * A first `Picture` with a bad part is unreadable.
 */
export function decode(text: string, known = false): Reply | undefined {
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
  if (keys[0] === "Picture" && !(isParts(body) && isLooks(body.looks) && EXECUTE_PARTS.every((part) => EXECUTE[part](body[part])) && isLayouts(body.layouts) && (known || (isLevels(body.universes) && unreadOutputs(body).length === 0)))) return undefined;
  if (keys[0] === "Changed" && !(isParts(body) && (body.looks === null || isLooks(body.looks)) && (body.layouts === null || isLayouts(body.layouts)))) return undefined;
  if (keys[0] === "Started" && !(isObject(body) && isPlayId(body.play))) return undefined;
  if (keys[0] === "SaveFailed" && !(isObject(body) && typeof body.why === "string" && Object.hasOwn(SAVE_FAILURE, body.why))) return undefined;
  return value as Reply;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPlayId = (id: unknown): boolean =>
  isObject(id) && Number.isSafeInteger(id.slot) && Number.isSafeInteger(id.generation);

const isColour = (value: unknown): boolean =>
  isObject(value) && Number.isInteger(value.red) && Number.isInteger(value.green) && Number.isInteger(value.blue);

const isSwatches = (value: unknown): boolean => Array.isArray(value) && value.every(isColour);

/** Execute reads the name and number of each cue stack. */
function isLook(look: unknown): boolean {
  if (!isObject(look) || !Number.isSafeInteger(look.look) || typeof look.name !== "string") return false;
  if ("pattern" in look) {
    const pattern = look.pattern;
    if (!isObject(pattern) || !isObject(pattern.Wave) || !isObject(pattern.Wave.palette)) return false;
    const palette = pattern.Wave.palette;
    return "Inline" in palette ? isSwatches(palette.Inline) : isObject(palette.Cue);
  }
  return "cue" in look && isObject(look.cue) && Array.isArray(look.cue.entries);
}

const isLooks = (looks: unknown): boolean => Array.isArray(looks) && looks.every(isLook);

/** A whole number from 1. */
const positive = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 1;

/** A page of Execute, or the number of pages: from 1. */
const isPage = positive;

const isPress = (press: unknown): boolean => press === "Hybrid" || press === "Toggle" || press === "Flash";

const isHeld = (held: unknown): boolean => held === "AtOnce" || held === "FadeTimes";

const isPlayback = (playback: unknown): boolean => playback === "Button" || playback === "Fader";

/** Execute reads the look of each button, its page, its cell (column and row), its size in columns and rows, its settings "Press" and "Held press", and its choice "Playback". */
const isButton = (button: unknown): boolean =>
  isObject(button) && Number.isSafeInteger(button.look) && isPage(button.page) && Array.isArray(button.cell) && button.cell.length === 2 && button.cell.every(Number.isSafeInteger) &&
  Number.isSafeInteger(button.columns) && Number.isSafeInteger(button.rows) && isPress(button.press) && isHeld(button.held) && isPlayback(button.playback);

const isButtons = (buttons: unknown): boolean => Array.isArray(buttons) && buttons.every(isButton);

const isLevel = (level: unknown): boolean => level === "Low" || level === "Normal" || level === "High";

/** The options of a cue stack read its priority level. */
const isPriorities = (priorities: unknown): boolean =>
  Array.isArray(priorities) && priorities.every((each) => isObject(each) && Number.isSafeInteger(each.look) && isLevel(each.priority));

/** The options of a cue stack read its Fade out in seconds. */
const isFadeOuts = (fadeOuts: unknown): boolean =>
  Array.isArray(fadeOuts) && fadeOuts.every((each) => isObject(each) && Number.isSafeInteger(each.look) && typeof each.seconds === "number");

/** The options of a cue stack read the name of its solo group. */
const isSoloGroups = (groups: unknown): boolean =>
  Array.isArray(groups) && groups.every((each) => isObject(each) && Number.isSafeInteger(each.look) && typeof each.group === "string");

/** The options of a cue stack read its order. */
const isChaseOrders = (orders: unknown): boolean =>
  Array.isArray(orders) && orders.every((each) => isObject(each) && Number.isSafeInteger(each.look) && (each.order === "Loop" || each.order === "OneTime" || each.order === "PingPong" || each.order === "Random"));

/** The options of a cue stack read its timing. */
const isTimings = (timings: unknown): boolean =>
  Array.isArray(timings) && timings.every((each) => isObject(each) && Number.isSafeInteger(each.look) && (each.timing === "Chase" || each.timing === "Cue"));

/** Each part of Execute in a reply, with its check (FR10.1). */
const EXECUTE = {
  buttons: isButtons,
  pages: isPage,
  locked: (locked: unknown): boolean => typeof locked === "boolean",
  priorities: isPriorities,
  fade_outs: isFadeOuts,
  solo_groups: isSoloGroups,
  chase_orders: isChaseOrders,
  timings: isTimings,
  default_fade_out: (seconds: unknown): boolean => typeof seconds === "number",
} satisfies Partial<Record<keyof Picture, (value: unknown) => boolean>>;

/** A part of Execute in a reply. */
export type ExecutePart = keyof typeof EXECUTE;

const EXECUTE_PARTS = Object.keys(EXECUTE) as ExecutePart[];

/** The desk draws each stored layout from its name, its columns, its rows and its regions (A 78). */
const isLayouts = (layouts: unknown): boolean =>
  Array.isArray(layouts) &&
  layouts.every(
    (each) =>
      isObject(each) &&
      typeof each.name === "string" &&
      Number.isSafeInteger(each.columns) &&
      Number.isSafeInteger(each.rows) &&
      Array.isArray(each.regions) &&
      each.regions.every((region) => isObject(region) && typeof region.view === "string" && Array.isArray(region.at) && region.at.length === 4 && region.at.every(Number.isSafeInteger)),
  );

/** The fader of a cue stack reads the level of its play. */
const isPlay = (play: unknown): boolean =>
  isObject(play) && isPlayId(play.play) && Number.isSafeInteger(play.look) &&
  isLevel(play.priority) && isByte(play.level) && positive(play.cue) &&
  (play.state === "Playing" || play.state === "Kept" || (isObject(play.state) && (isObject(play.state.Waiting) || isObject(play.state.FadingOut))));

const singleTag = (value: unknown): value is Record<string, unknown> =>
  isObject(value) && Object.keys(value).length === 1;

const unsigned = (value: unknown, maximum: number): boolean =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;

/** The file reader reports line, column and size as u32, and fixture and look numbers as u16. */
function isUnopened(why: unknown): boolean {
  if (why === "CannotRead") return true;
  if (!singleTag(why)) return false;
  const tag = Object.keys(why)[0];
  const fields = why[tag];
  if (!isObject(fields) || Object.keys(fields).length !== (tag === "Broken" ? 2 : 1)) return false;
  switch (tag) {
    case "Broken": return unsigned(fields.line, 0xffff_ffff) && unsigned(fields.column, 0xffff_ffff);
    case "Taken": return unsigned(fields.fixture, 0xffff);
    case "LookTaken": return unsigned(fields.look, 0xffff);
    case "TooBig": return unsigned(fields.most, 0xffff_ffff);
    case "Refused": {
      // The notice summarizes the refusal. Only its externally tagged shape is needed here.
      const reason = fields.reason;
      return typeof reason === "string" ? reason.length > 0 : singleTag(reason) && isObject(Object.values(reason)[0]);
    }
    default: return false;
  }
}

const isShowFile = (show: unknown): boolean =>
  show === "Kept" || show === "None" || show === "NotSaved" ||
  (singleTag(show) && singleTag(show.LeftAlone) && isUnopened(show.LeftAlone.why));

/** A byte: a whole number from 0 to 255. */
const isByte = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 255;

/** The bytes of each universe: the frame and the universes. */
const isLevels = (levels: unknown): boolean => Array.isArray(levels) && levels.every((each) => Array.isArray(each) && each.every(isByte));

/** A run of universes: from universe 1, at least 1 universe. */
const isRun = (run: unknown): boolean => isObject(run) && positive(run.first) && positive(run.count);

/** The state of an output: its rate and its status. The lines of Outputs read both. */
const isOutput = (output: unknown): boolean =>
  output === null ||
  (isObject(output) && (output.rate === "30" || output.rate === "44" || output.rate === "60") &&
    (output.status === "NotFound" || output.status === "Connecting" || output.status === "Running" ||
      (singleTag(output.status) && isObject(output.status.Reconnecting) && unsigned(output.status.Reconnecting.failures, Number.MAX_SAFE_INTEGER))));

/** An output as the show sets it up: a test device, a DDP output or a DMX USB Pro, with its universes. */
const isProjectOutput = (output: unknown): boolean => {
  if (output === null) return true;
  if (!singleTag(output)) return false;
  if ("Attached" in output) return isObject(output.Attached) && isRun(output.Attached.universes);
  if (!("Kind" in output) || !isObject(output.Kind) || !isRun(output.Kind.universes) || !singleTag(output.Kind.kind)) return false;
  const kind = output.Kind.kind;
  if ("Ddp" in kind) return isObject(kind.Ddp) && typeof kind.Ddp.address === "string" && (kind.Ddp.color === "Rgb" || kind.Ddp.color === "Rgbw");
  return isObject(kind.DmxUsbPro) && unsigned(kind.DmxUsbPro.adapter, 255) && kind.DmxUsbPro.adapter !== 0;
};

/** The state reads the Grand Master, Blackout and its hold, the plays and the frame number. Each output of it is a part on its own. */
const isState = (state: unknown): state is Record<string, unknown> & { outputs: unknown[] } =>
  isObject(state) &&
  isByte(state.master) &&
  unsigned(state.frame, Number.MAX_SAFE_INTEGER) &&
  Array.isArray(state.outputs) &&
  typeof state.blackout === "boolean" &&
  isObject(state.blackout_hold) && typeof state.blackout_hold.latched === "boolean" &&
  unsigned(state.blackout_hold.holders, Number.MAX_SAFE_INTEGER) &&
  Array.isArray(state.plays) && state.plays.every(isPlay);

/** The project reads its outputs. Each output of it is a part on its own. */
const isProject = (project: unknown): project is Record<string, unknown> & { outputs: unknown[] } => isObject(project) && Array.isArray(project.outputs);

/** The IP address of each DDP device that the engine finds. */
const isDdp = (devices: unknown): boolean => Array.isArray(devices) && devices.every((device) => typeof device === "string");

/** Each part of the outputs and the show that a reply brings whole, with its check (FR10.1). `state` and `project` come after: each of their outputs is a part. */
const OUTPUT = {
  show: isShowFile,
  frame: isLevels,
  adapters: (found: unknown): boolean => unsigned(found, 255),
  ddp: isDdp,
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

/** A part of a reply that the desk reads. */
export type Part = ExecutePart | OutputPart;

/** The views that read each part: a bad part shows one fault in each of them, and in no other place (A 112). */
const READERS: Record<Part, View[]> = {
  ...(Object.fromEntries(EXECUTE_PARTS.map((part) => [part, ["Execute"]])) as Record<ExecutePart, View[]>),
  show: ["Show file"],
  frame: ["Outputs"],
  adapters: ["Outputs"],
  ddp: ["Outputs"],
  state: ["Masters", "Execute", "Running", "Outputs"],
  "state.outputs": ["Outputs"],
  project: ["Outputs"],
  "project.outputs": ["Outputs"],
};

/** Whether the view reads a part that the desk could not read in its last reply. */
export const unreadIn = (picture: Picture | undefined, view: View): boolean => picture?.unread.some((part) => READERS[part].includes(view)) ?? false;

/** The fault that a view shows while `unreadIn` is true. */
export const unreadText = (view: View): string => `The desk cannot read a change of ${view} from the engine. ${view} shows the last good values.`;

/** A reply is an object that holds the library. Each other part has a check of its own. */
const isParts = (value: unknown): value is Record<string, unknown> => isObject(value) && value.library !== undefined;

/** A channel at its level: universe, address and value from the wire. */
const isChannel = (value: unknown): boolean => isObject(value) && positive(value.universe) && positive(value.address) && isByte(value.value);

/** The picture after a reply. `undefined` until the first `Picture`. Answers to a request change nothing. */
export function receive(picture: Picture | undefined, reply: Reply): Picture | undefined {
  if (typeof reply === "string") return picture;
  if ("Picture" in reply) return picture === undefined ? { ...reply.Picture, unread: [] } : reconnected(picture, reply.Picture);
  if (!("Changed" in reply) || picture === undefined) return picture;
  const { library, channels, looks, layouts, patch, groups, group_masters, palettes, position_palettes, lights } = reply.Changed;
  const read = execute(picture, reply.Changed);
  const outputs = readOutputs(picture, reply.Changed);
  return { ...outputs.parts, library, looks: looks ?? picture.looks, ...read.parts, layouts: layouts ?? picture.layouts, universes: Array.isArray(channels) && channels.every(isChannel) ? merge(picture.universes, channels) : picture.universes, patch: patch ?? picture.patch, groups: groups ?? picture.groups, group_masters: group_masters ?? picture.group_masters, palettes: palettes ?? picture.palettes, position_palettes: position_palettes ?? picture.position_palettes, lights: hold(picture.lights, lights), unread: [...read.unread, ...outputs.unread] };
}

/** A `Picture` after the first: the desk had a picture before the connection went. Its parts of the outputs and the show and its universes are each on their own, as in a `Changed` reply (FR10.1, A 113). */
function reconnected(picture: Picture, body: Extract<Reply, { Picture: unknown }>["Picture"]): Picture {
  const outputs = readOutputs(picture, body);
  return { ...body, ...outputs.parts, universes: isLevels(body.universes) ? body.universes : picture.universes, unread: outputs.unread };
}

/**
 * The parts of Execute after a `Changed` reply, each on its own (FR10.1). A good part replaces the part before, and its fault goes.
 * A bad part keeps the last good value and is unread. A part with no new value (null) keeps its value, and its fault stays.
 */
function execute(picture: Picture, changed: Record<ExecutePart, unknown>): { parts: Pick<Picture, ExecutePart>; unread: ExecutePart[] } {
  const good = (part: ExecutePart) => changed[part] !== null && EXECUTE[part](changed[part]);
  const parts = Object.fromEntries(EXECUTE_PARTS.map((part) => [part, good(part) ? changed[part] : picture[part]])) as Pick<Picture, ExecutePart>;
  return { parts, unread: EXECUTE_PARTS.filter((part) => (changed[part] === null ? picture.unread.includes(part) : !good(part))) };
}

/**
 * The parts of the outputs and the show after a reply, each on its own (FR10.1). A good part replaces the part before, and its fault goes with the next good part.
 * A bad part keeps the last good value and is unread. An output of `state` or `project` that is bad keeps the output before, at its number.
 */
function readOutputs(picture: Picture, body: Record<string, unknown>): { parts: Pick<Picture, "show" | "frame" | "adapters" | "ddp" | "state" | "project">; unread: OutputPart[] } {
  const unread = unreadOutputs(body);
  const whole = Object.fromEntries(OUTPUT_PARTS.map((part) => [part, unread.includes(part) ? picture[part] : body[part]])) as Pick<Picture, keyof typeof OUTPUT>;
  const kept = <T>(before: Array<T | null>, now: unknown[], each: (output: unknown) => boolean): Array<T | null> => now.map((output, at) => (each(output) ? (output as T | null) : (before[at] ?? null)));
  const { state, project } = body;
  return {
    parts: {
      ...whole,
      state: isState(state) ? { ...(state as State), outputs: kept(picture.state.outputs, state.outputs, isOutput) } : picture.state,
      project: isProject(project) ? { ...(project as Project), outputs: kept(picture.project.outputs, project.outputs, isProjectOutput) } : picture.project,
    },
    unread,
  };
}

/** The lights after a change: a changed light replaces the one before, and a light that holds no part goes. */
export function hold(lights: HeldLight[], changed: HeldLight[]): HeldLight[] {
  if (changed.length === 0) return lights;
  const by = new Map(lights.map((light) => [light.light, light]));
  for (const light of changed) {
    if (light.intensity === null && light.colour === null && light.position === null) by.delete(light.light);
    else by.set(light.light, light);
  }
  return [...by.values()].sort((a, b) => a.light - b.light);
}

function unopenedReason(why: Unopened): string {
  if (why === "CannotRead") return "The engine could not read the show file.";
  if ("Broken" in why) return `The show file has an error at line ${why.Broken.line}, column ${why.Broken.column}.`;
  if ("Taken" in why) return `Fixture ${why.Taken.fixture} repeats a fixture or light number.`;
  if ("LookTaken" in why) return `More than one look uses number ${why.LookTaken.look}.`;
  if ("Refused" in why) return "The engine could not apply the settings in this show.";
  return `The show file exceeds the size limit of ${why.TooBig.most.toLocaleString("en-US")} bytes.`;
}

/** A healthy file needs no trouble notice. Kept includes an automatic write still in progress. */
export function showTrouble(show: ShowFile): string | undefined {
  if (typeof show === "object") return `${unopenedReason(show.LeftAlone.why)} Changes are unsaved.`;
  switch (show) {
    case "Kept": return undefined;
    case "None": return "No show file chosen. Changes are unsaved.";
    case "NotSaved": return "Changes are unsaved.";
  }
}

const SAVE_FAILURE = {
  ChooseFile: "Choose a new show file with Save as.",
  InvalidPath: "Enter a full path ending in .bossylights.",
  AlreadyExists: "A file already exists there. Choose a new name.",
  CannotWrite: "Could not write the show. Choose a writable folder or check the disk space.",
} satisfies Record<Extract<Reply, { SaveFailed: unknown }>["SaveFailed"]["why"], string>;

/** Some system file choosers return the bare name even when a file type was selected. */
export function nativeShowPath(path: string): string {
  const name = path.split(/[\\/]/).at(-1);
  return name && !name.includes(".") ? `${path}.bossylights` : path;
}

/** What the engine reported about this attempt. The subscription supplies the current file state. */
export function saveError(reply: Reply | undefined): string | undefined {
  if (reply === "Accepted") return undefined;
  if (!reply) return "The engine disconnected before confirming the save.";
  if (reply === "Stopping") return "The engine is stopping.";
  if (typeof reply === "object" && "SaveFailed" in reply) return SAVE_FAILURE[reply.SaveFailed.why];
  return "Save failed. Try again.";
}

/** Lists each channel of `frame` that is not at 0, in channel order. It counts from 1, as the engine does. */
export function litChannels(frame: Levels[]): ChannelLevel[] {
  return frame.flatMap((levels, u) => levels.flatMap((value, a) => (value === 0 ? [] : [{ universe: u + 1, address: a + 1, value }])));
}

/** Lists each channel that an output sent and that is not at 0. Its bytes start at address 1 of universe `first`, 512 to a universe. */
export function sentLevels(first: number, bytes: number[]): ChannelLevel[] {
  const frame = Array.from({ length: Math.ceil(bytes.length / 512) }, (_, u) => bytes.slice(u * 512, (u + 1) * 512));
  return litChannels(frame).map((channel) => ({ ...channel, universe: channel.universe + first - 1 }));
}

/** What the debug mode of an output shows: "1/1 255 · 1/3 40". */
export function sentText(first: number, bytes: number[]): string {
  if (bytes.length === 0) return "No values sent yet";
  return sentLevels(first, bytes).map(({ universe, address, value }) => `${universe}/${address} ${value}`).join(" · ") || "Every channel at 0";
}

/**
 * The number of channels that the outputs send in each universe, from channel 1. 0: no output sends the universe.
 * A DDP output sends whole pixels of its run: RGB sends 510 of 512 channels in one universe (RunNumbers::span).
 */
export function sentChannels(outputs: Array<ProjectOutput | null>, universes: number): number[] {
  return Array.from({ length: universes }, (_, u) => Math.max(0, ...outputs.map((output) => (output ? sentIn(output, u + 1) : 0))));
}

function sentIn(output: ProjectOutput, universe: number): number {
  const { first, count } = "Kind" in output ? output.Kind.universes : output.Attached.universes;
  if (universe < first || universe >= first + count) return 0;
  const kind = "Kind" in output ? output.Kind.kind : undefined;
  const whole = kind && "Ddp" in kind ? (kind.Ddp.color === "Rgb" ? 3 : 4) : 1;
  const run = count * 512 - ((count * 512) % whole);
  return Math.min(512, run - (universe - first) * 512);
}

/** The universes with these channels at their new levels. Counts from 1, as the engine does. */
export function merge(universes: Levels[], channels: ChannelLevel[]): Levels[] {
  if (channels.length === 0) return universes;
  const next = universes.map((levels) => [...levels]);
  for (const { universe, address, value } of channels) {
    const levels = next[universe - 1];
    if (levels !== undefined && address >= 1 && address <= levels.length) levels[address - 1] = value;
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

/** The first output number with no output set, counted from 1. Undefined when each number has one. */
export function freeOutput(picture: Picture): number | undefined {
  const at = picture.project.outputs.findIndex((output) => !output);
  return at < 0 ? undefined : at + 1;
}

/** "DMX USB Pro, running, 44 a second", "DDP to 10.0.0.5:4048, reconnecting". Seen before: "state not known". */
export function outputLine(output: Output, setUp: ProjectOutput | null | undefined, seen: Seen): string {
  if (seen === "before") return `${where(setUp)}, state not known`;
  const state = stateWord(output.status);
  return [where(setUp), state, ...(state === "running" ? [`${output.rate} a second`] : [])].join(", ");
}

function where(setUp: ProjectOutput | null | undefined): string {
  if (!setUp) return "an output";
  if ("Attached" in setUp) return "a test device";
  const kind = setUp.Kind.kind;
  if ("Ddp" in kind) return `DDP to ${kind.Ddp.address}`;
  return adapterName(kind.DmxUsbPro.adapter);
}

/** The name of a DMX USB Pro adapter in the UI: "DMX USB Pro" for adapter 1, "DMX USB Pro 2" for adapter 2. */
export function adapterName(adapter: number): string {
  return adapter === 1 ? "DMX USB Pro" : `DMX USB Pro ${adapter}`;
}

function stateWord(status: Status): string {
  if (typeof status !== "string") return "reconnecting";
  switch (status) {
    case "NotFound":
      return "not found";
    case "Connecting":
      return "connecting";
    case "Running":
      return "running";
  }
}
