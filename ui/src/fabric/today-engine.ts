// The messages of today for the layout Engine and for Doctor: the incidents, the parts with their times, the last presses, the load and the session log. No widget of the layout knows a message.
import { createEffect, createMemo, createSignal, untrack, type Accessor } from "solid-js";
import type { Engine, EngineLoad, LogSetting } from "../engine";
import { samePart, timeText, type EngineAnswer, type Part } from "../incidents";
import { collectorSays, fxFaultText, stacksOf } from "../picture";
import { commandError } from "../refusals";
import { createSaving } from "../saving";
import type { MapPart } from "./engine-map";
import { nameOfScript } from "./fx-words";

export type Press = EngineAnswer["presses"][number];

/** The times of a part that ran, as text. `count`: how many times it ran. */
export interface Work { key: string; at: MapPart; name: string; ms: number; usual: string; slow: string | undefined; longest: string; count: number }
/** Another number of the load. `isOfAll`: it is for the complete part, and not for 1 output, 1 FX or 1 controller. */
export interface Reading { key: string; at: MapPart; name: string; value: string; isOfAll: boolean }

type Span = { secs: number; nanos: number };
/** An FX has the mean and no 95 %, because there can be thousands of them. */
type Summary = { count: number; mean: Span; median?: Span; p95?: Span; worst: Span };
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isSpan = (value: unknown): value is Span => isObject(value) && "secs" in value && "nanos" in value;
const isSummary = (value: unknown): value is Summary => isObject(value) && isSpan(value.mean) && isSpan(value.worst);
const msOf = ({ secs, nanos }: Span) => secs * 1000 + nanos / 1e6;
const spanText = (span: Span) => timeText(msOf(span));

/** Where the map shows a part of the load. A part that is not here is at the output loop. */
const PLACE_OF_LOAD: Record<string, MapPart> = { outputs: "devices", playhead: "light", playhead_error: "controls", fx: "light", all_scripts: "light", audio_hash: "show", song_data: "show", song_light: "preview", undo: "show", network_search: "devices", audio_input: "controls", controller: "controls", controllers: "controls", link: "controls", previews: "preview", visualizer: "widgets" };
/** The names of the load. A number that is not here shows with the name that the engine gives it. */
const NAMES: Record<string, string> = {
  "outputs.lateness": "Output late", "outputs.press": "Press to the output", "outputs.wait.overdue": "Current delay", "outputs.wait.press": "Oldest press", "outputs.wait.last_gap": "Last delay", "outputs.wait.last_gap.duration": "Last delay", "outputs.wait.last_gap.missed": "Frames missed in the last delay", "outputs.last_press": "Last press",
  playhead: "Playhead", playhead_error: "Playhead error", "fx.work": "time per frame", "fx.picture.took": "time per picture", "fx.picture.age": "age of the picture at the output", "fx.picture.missed": "missed pictures", "all_scripts.took": "All FX scripts, time per picture", "all_scripts.age": "All FX scripts, age of the picture at the output", "all_scripts.waiting": "FX scripts waiting for the processor", "all_scripts.oldest": "Oldest picture of the waiting scripts", "all_scripts.memory": "Memory of the FX scripts", audio_hash: "Audio hash", song_data: "Song data", song_light: "Waveform", audio_input: "Audio input", controller: "MIDI controllers, reading a message", "controllers.latency": "message to command", choices: "Channels of the selection",
  "link.latency": "VirtualDJ, message to engine frame", "link.work": "VirtualDJ, reading a message", "link.refused": "VirtualDJ, messages not readable",
  network_search: "Network search",
  "undo.steps": "Undo steps", "undo.bytes": "Undo memory, bytes",
  "previews.watched": "Previews", "previews.round": "All previews", "previews.age": "Age of a preview", "previews.no_answer": "FX scripts with no answer", "previews.waiting": "FX scripts waiting for the processor", "previews.memory": "Memory of the FX scripts",
  "visualizer.two_d": "Picture of the rig", "visualizer.three_d": "Room in 3D", "visualizer.three_d.frames_per_second": "Pictures of the room in 1 second", "visualizer.three_d.frame_time": "Time to draw the room",
  "visualizer.two_d.frames_per_second": "Pictures of the rig in 1 second", "visualizer.two_d.frame_time": "Time to draw the rig",
};
const wordsOf = (path: readonly string[]) => { const text = path.join(" ").replaceAll("_", " "); return text.charAt(0).toUpperCase() + text.slice(1); };

/** The fields that say whose load it is. The engine gives no name, because the session log has the load too. */
const WHOSE = ["output", "input", "stack", "cue", "place"];
type FxAt = Pick<EngineLoad["fx"][number], "stack" | "cue" | "place">;

/** Each number of the load, whatever parts the engine has: a new part of the load shows with no change here. */
export function readLoad(load: EngineLoad, outputNamed: (output: number) => string, controllerNamed: (input: number) => string, fxNamed: (fx: FxAt) => string): { work: Work[]; readings: Reading[] } {
  const work: Work[] = [];
  const readings: Reading[] = [];
  const read = (value: unknown, path: readonly string[], owner: string) => {
    const base = { key: `${owner} ${path.join(".")}`, at: PLACE_OF_LOAD[path[0] ?? ""] ?? "output", name: [owner, NAMES[path.join(".")] ?? wordsOf(path)].filter((word) => word !== "").join(": ") };
    if (isSummary(value)) work.push({ ...base, ms: msOf(value.median ?? value.mean), usual: spanText(value.median ?? value.mean), slow: value.p95 && spanText(value.p95), longest: spanText(value.worst), count: value.count });
    else if (isSpan(value)) readings.push({ ...base, isOfAll: owner === "", value: spanText(value) });
    else if (path.at(-1) === "memory" && typeof value === "number") readings.push({ ...base, isOfAll: owner === "", value: `${(value / 1e6).toFixed(1)} MB` });
    else if (Array.isArray(value)) value.forEach((each: unknown, at) => {
      if (each === null) return;
      read(each, path, path[0] === "fx" ? fxNamed(each as FxAt) : isObject(each) && typeof each.output === "number" ? outputNamed(each.output) : isObject(each) && typeof each.input === "number" ? controllerNamed(each.input) : value.length > 1 ? `Window ${at + 1}` : owner);
    });
    else if (isObject(value)) for (const [key, each] of Object.entries(value)) { if (!WHOSE.includes(key) && key !== "scripts") read(each, [...path, key], owner); }
    else readings.push({ ...base, isOfAll: owner === "", value: value === null ? "none" : typeof value === "string" ? value : JSON.stringify(value) });
  };
  read(load, [], "");
  return { work, readings };
}

const STORED = { None: "The show has no file", Kept: "All changes saved", Saving: "Saving the last changes", NotSaved: "Changes are not saved", Gone: "The show file is gone" } as const;
/** An engine that starts again counts its time from 0. */
const isNewEngine = (was: EngineAnswer | undefined, now: EngineAnswer) => was !== undefined && now.at < was.at;
/** The window keeps so many presses for the session log. */
const MOST_PRESSES = 100;

/** What the engine says of its parts. It is asked while the window is open, because the dock shows the first fault. */
export function createEngineNow(engine: Engine, part: Accessor<Part | undefined>, outputNamed: (output: number) => string) {
  const { picture, ready } = engine;
  const newest = engine.observeEngine(() => true, () => ({ part: part(), text: false }));
  /** The last answer stays while no new one comes. */
  const answer = createMemo<EngineAnswer | undefined>((was) => newest() ?? was);
  const newestLoad = engine.observeLoad(() => true);
  const loadNow = createMemo<EngineLoad | undefined>((was) => newestLoad() ?? was);
  const controllerNamed = (id: number) => picture()?.controller.devices.find(({ input }) => input === id)?.name ?? "MIDI controller";
  const cues = createMemo(() => picture()?.cues ?? []);
  const stackNames = createMemo(() => new Map(cues().map(({ stack, name }) => [stack, name])));
  const stackCount = createMemo(() => stacksOf(cues()).length);
  const nameOf = ({ kind, number }: Part): string => {
    switch (kind) {
      case "engine": return "Engine";
      case "window": return "Window";
      case "controller": return picture()?.controller.devices.find(({ input }) => input !== null)?.name ?? "MIDI controller";
      case "virtualdj": return "VirtualDJ";
      case "audio": return "Audio input";
      case "press": return "Presses";
      case "tempo": return "Tempo";
      case "playhead": return "Playhead";
      case "programmer": return "Programmer";
      case "cuestack": return stackNames().get(number) ?? `Cue stack ${number}`;
      case "song": return "Song";
      case "fx": return `FX ${number}`;
      case "frame": return "Engine frame";
      case "output": return outputNamed(number);
      case "light": return picture()?.patch.find(({ fixture }) => fixture === number)?.name ?? "A removed fixture";
      case "group": return picture()?.groups[number - 1]?.name ?? `Group ${number}`;
    }
  };
  const fxNamed = ({ stack, cue, place }: FxAt) => `${stack === null ? "Song" : nameOf({ kind: "cuestack", number: stack })}, cue ${cue}, FX ${place}`;
  const load = createMemo(() => { const now = loadNow(); return now ? readLoad(now, outputNamed, controllerNamed, fxNamed) : { work: [], readings: [] }; });

  /** The names of the scripts by their files. It asks again when a script runs that it does not know. */
  const [names, setNames] = createSignal<ReadonlyMap<string, string>>(new Map());
  const files = createMemo(() => (loadNow()?.scripts ?? []).map(({ file }) => file).sort().join("\n"));
  createEffect(() => {
    if (files() === "" || files().split("\n").every((file) => untrack(names).has(file))) return;
    void engine.fxScripts().then((reply) => { if (typeof reply === "object" && "FxScripts" in reply) setNames(new Map(reply.FxScripts.scripts.map(({ file, name }) => [file, name]))); });
  });
  /** The scripts of the FX that run, and those of a preview that do not answer. */
  const scripts = createMemo(() => (loadNow()?.scripts ?? []).map((script) => ({ ...script, name: nameOfScript({ file: script.file, name: names().get(script.file) ?? script.file }), fault: script.fault === null ? undefined : fxFaultText(script.fault) })));

  /** The last presses, the newest first: also those that the engine no longer tells. */
  const presses = createMemo<{ from: EngineAnswer | undefined; list: readonly Press[] }>((was) => {
    const now = answer();
    if (!now || now === was.from) return was;
    const kept = isNewEngine(was.from, now) ? [] : was.list;
    // The engine also updates its channel tables by itself, for example at its start. Nobody pressed anything.
    const told = now.presses.filter(({ from, act }) => from !== null || act !== "Patch");
    return { from: now, list: [...new Map([...kept, ...told].map((press) => [press.at, press])).values()].sort((a, b) => b.at - a.at).slice(0, MOST_PRESSES) };
  }, { from: undefined, list: [] });
  /** The time of this computer when the engine time was 0. An answer can come late and never early, so the earliest time is the right one until the engine starts again. */
  const started = createMemo<{ from: EngineAnswer | undefined; at: number }>((was) => {
    const now = answer();
    if (!now) return was;
    const at = Date.now() - now.at;
    return { from: now, at: was.from === undefined || isNewEngine(was.from, now) ? at : Math.min(was.at, at) };
  }, { from: undefined, at: 0 }, { equals: (was, now) => was.at === now.at && was.from === now.from });
  const shown = createMemo(() => picture()?.show);
  const saving = createSaving(shown);
  const log = createMemo(() => picture()?.session_log);
  return {
    answer, load, scripts, nameOf, ready,
    /** How many scripts of the FX that run wait for the processor. */
    waitingScripts: () => loadNow()?.all_scripts.waiting ?? 0,
    /** The frames that the device of an output took in the last second. The engine counts them, and it has no count of an output whose device never took one. */
    framesOf: (output: number | undefined) => { const now = answer(); return ready() && now ? (now.sent.find(({ part: of }) => of.number === output)?.frames ?? 0) : undefined; },
    /** The frames that all outputs sent in the last second. */
    frames: () => (answer()?.sent ?? []).reduce((sum, { frames }) => sum + frames, 0),
    /** The pictures of the rig that the windows drew in the last second. */
    drawn: () => { const now = loadNow()?.visualizer; return now ? [...now.two_d, ...now.three_d].reduce((sum, { frames_per_second }) => sum + frames_per_second, 0) : 0; },
    /** The commands of the operator in the last second. */
    commands: () => answer()?.commands ?? 0,
    parts: () => answer()?.parts ?? [],
    incidents: () => answer()?.incidents ?? [],
    needs: () => answer()?.needs ?? [],
    presses: () => presses().list,
    /** The time of the day at `ms` of the engine time. */
    clock: (ms: number) => new Date(started().at + ms).toTimeString().slice(0, 8),
    isStored: () => shown() !== "NotSaved" && shown() !== "Gone",
    stored: () => { const now = shown(); return typeof now === "string" ? STORED[now === "Kept" && saving() ? "Saving" : now] : now ? "The desk did not open the show file" : ""; },
    retrySave: async () => commandError(await engine.save("RetrySave")),
    patched: createMemo(() => (picture()?.patch ?? []).map(({ fixture, name, universe, address, channels }) => ({ id: fixture, name, first: universe, last: universe + Math.floor((address + channels - 2) / 512) })), [], { equals: (was: Patched[], now) => JSON.stringify(was) === JSON.stringify(now) }),
    /** The parts of the show with their numbers. */
    counts: createMemo(() => { const now = picture(); return now ? { fixtures: now.patch.length, groups: now.groups.length, stacks: stackCount(), pages: now.pages.length } : undefined; }, undefined, { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) }),
    log, collector: () => { const now = log(); return now ? collectorSays(now) : ""; },
    /** Selects what the engine writes to the file of the session log. It answers why the engine refused it. */
    writeLog: async (setting: LogSetting) => { const reply = await engine.logSession(setting); return reply === "Accepted" ? undefined : reply === undefined ? "The engine gave no answer" : "The engine cannot write a file in the folder of the session logs"; },
    isPart: (a: Part | undefined, b: Part | undefined) => a === b || (a !== undefined && b !== undefined && samePart(a, b)),
  };
}
/** A fixture with the first and the last universe of its channels. */
interface Patched { id: number; name: string; first: number; last: number }
