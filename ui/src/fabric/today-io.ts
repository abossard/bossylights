// The messages of today for the layout I/O: the outputs, the inputs, the controls of the MIDI controller and the commands for them. No other file of this layout knows a message.
import { createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor } from "solid-js";
import { engineAddress, type Engine } from "../engine";
import type { Color, Command, MappingAction, OutputKind, Reply, Rgb } from "../engine-api";
import { actionName, masterName, pageNames } from "../mapping";
import { adapterName, isIpAddress, type Picture } from "../picture";
import { commandError } from "../refusals";
import { until } from "./today";

/** An output of the show, or a DMX USB Pro that is plugged in and that no universe uses. An adapter keeps its key when it gets its first universe. */
export interface OutputNow {
  key: string;
  name: string;
  /** Its number in the engine. An adapter with no universe has none. */
  number?: number;
  /** Of an output on the network. */
  network?: { address: string; color: Color };
  universes: readonly number[];
  lamp: "ok" | "warn" | "danger" | "off";
  state: string;
  /** Frames in 1 second, while it sends. */
  rate?: string;
  failed: number;
  /** The adapter is plugged in, so it stays in the list. */
  plugged: boolean;
}
export type InputId = "controller" | "virtualdj" | "audio";
export interface InputNow {
  id: InputId;
  name: string;
  says: string;
  lamp: OutputNow["lamp"];
}
/** A control of a MIDI profile, with its place on the controller. */
export interface Control {
  name: string;
  kind: "Pad" | "Key" | "Shift" | "Fader";
  place: readonly [column: number, row: number];
  sends: string;
  /** What it does with no mapping, when its profile says it. */
  first?: string;
}
/** 1 row for each control that sent something, the newest first. More messages of the same control one after the other are 1 row. */
export interface Heard {
  control: string | undefined;
  sends: string;
  value: string;
  did: string;
}
export interface MappingNow {
  control: string;
  shift: boolean;
  action: MappingAction;
  does: string;
  /** The colour of the mapping, else that of its cue stack. */
  colour?: string | undefined;
}
/** What the output sent last: each universe with the number of its channels, one after the other in `bytes`. */
export type SentNow = Extract<Reply, { Sent: unknown }>["Sent"];

/** A DMX USB Pro has 1 universe. The engine refuses more. */
const UNIVERSES_OF_USB = 1;
/** The port of DDP. The operator types an address without it. */
const DDP_PORT = ":4048";
export const shortAddress = (address: string) => (address.endsWith(DDP_PORT) ? address.slice(0, -DDP_PORT.length) : address);
const longAddress = (text: string) => (text.includes(":") ? text.trim() : `${text.trim()}${DDP_PORT}`);
export const addressRefused = (text: string) => (isIpAddress(longAddress(text)) ? undefined : "Type an IP address, for example 192.168.1.50");

interface Profile { name: string; controls: { name: string; kind: Control["kind"]; place: [number, number]; address: { Note: number } | { Controller: number }; function?: "Blackout" | "GrandMaster" | { Page: number } }[] }
/** The profiles that are in the engine. The files are the same. */
const PROFILES = Object.values(import.meta.glob<Profile>("../../../crates/midi/profiles/*.json", { eager: true, import: "default" }));
const FIRST = { Blackout: "Blackout", GrandMaster: "Grand Master" } as const;
const controlsOf = (profile: string | undefined): Control[] =>
  (PROFILES.find(({ name }) => name === profile)?.controls ?? []).map(({ name, kind, place, address, function: first }) => ({ name, kind, place, sends: "Note" in address ? `Note ${address.Note}` : `CC ${address.Controller}`, ...(first === undefined ? {} : { first: typeof first === "string" ? FIRST[first] : `Page ${first.Page}` }) }));

const cssOf = (colour: Rgb | null | undefined) => (colour ? `rgb(${colour.red} ${colour.green} ${colour.blue})` : undefined);
const adapterKey = (adapter: number | string) => `usb ${adapter}`;
/** Each adapter that is there or in the show. One that no output has is there. */
const adaptersOf = ({ adapters }: Picture) => Array.from({ length: adapters }, (_, at) => at + 1);

const STATES = { Running: ["ok", "Connected"], Connecting: ["warn", "Connecting"], NotFound: ["danger", "Not found"], Reconnecting: ["danger", "No connection. The desk tries again"] } as const;

function outputsOf(picture: Picture, ready: boolean): OutputNow[] {
  const { adapters, ddp, project, state } = picture;
  const outputs = project.outputs.flatMap((output, at): OutputNow[] => {
    if (!output || !("Kind" in output)) return [];
    const { kind, universes } = output.Kind;
    const now = state.outputs[at];
    const status = now?.status ?? "Connecting";
    const [lamp, words] = STATES[typeof status === "string" ? status : "Reconnecting"];
    const base = { number: at + 1, universes, failed: now?.counters.failed ?? 0, ...(status === "Running" && now ? { rate: now.rate } : {}) };
    const seen = ready ? { lamp, state: words } : { lamp: "off" as const, state: "Not known" };
    if ("DmxUsbPro" in kind) {
      const { adapter } = kind.DmxUsbPro;
      return [{ ...base, ...seen, key: adapterKey(adapter), name: adapterName(adapter), plugged: status === "Running" || status === "Connecting", ...(ready && status === "NotFound" ? { state: "Not plugged in" } : {}) }];
    }
    const { address, color } = kind.Ddp;
    // DDP has no answer to a frame, so only the search tells whether a device is there.
    const answers = ddp.includes(address) || !ready || status !== "Running";
    return [{ ...base, ...seen, key: `net ${at + 1}`, name: "LED controller", network: { address, color }, plugged: false, ...(answers ? {} : { lamp: "warn" as const, state: `No answer from ${shortAddress(address)}` }) }];
  });
  const free = ready && adapters > 0 ? adaptersOf(picture).filter((adapter) => !outputs.some(({ key }) => key === adapterKey(adapter))) : [];
  return [...outputs, ...free.map((adapter): OutputNow => ({ key: adapterKey(adapter), name: adapterName(adapter), universes: [], lamp: "ok", state: "Connected", failed: 0, plugged: true }))];
}

const SOUND = { Off: ["off", "No input selected"], Lost: ["danger", "The device is not there"], Silent: ["warn", "No sound"], Sound: ["ok", "Receives sound"] } as const;

/** What the commands of 1 message did, in words. A page that the controller turned is no command. */
function didOf(commands: readonly Command[], picture: Picture | undefined): string {
  const [command] = commands;
  if (command === undefined || !picture) return "";
  if (typeof command === "string") return command === "TapTempo" ? "Tap" : "";
  const [[name, of]] = Object.entries(command) as [[string, { stack?: number; play?: { slot?: number }; group?: string; action?: MappingAction }]];
  if (name === "MapControl" && of.action !== undefined) return `New mapping: ${actionName(of.action, picture)}`;
  if (name === "Blackout") return "Blackout";
  if (name === "SetMaster") return "Grand Master";
  if (of.group !== undefined) return masterName(of.group);
  return picture.cues.find(({ stack }) => stack === of.stack)?.name ?? "";
}

type Line = { MidiIn: { message: [number, number, number]; control: string | null; commands: Command[] } } | { MidiOut: unknown } | { MidiMissed: number };
const MOST_ROWS = 40;
const NOTE_OFF = 0x80;
const CONTROLLER = 0xb0;
/** The messages of the MIDI controller while `isUsed`. The engine sends each one on its own connection. */
function createHeard(engine: Engine, isUsed: Accessor<boolean>) {
  const [rows, setRows] = createSignal<readonly Heard[]>([]);
  const [arrived, setArrived] = createSignal<ReadonlySet<string>>(new Set());
  const add = ({ message: [status, number, value], control, commands }: Extract<Line, { MidiIn: unknown }>["MidiIn"]) => {
    const kind = status & 0xf0;
    const isCc = kind === CONTROLLER;
    const now: Heard = { control: control ?? undefined, sends: `${isCc ? "CC" : "Note"} ${number}`, value: String(kind === NOTE_OFF ? 0 : value), did: didOf(commands, untrack(engine.picture)) };
    if (control !== null) setArrived((was) => (was.has(control) ? was : new Set(was).add(control)));
    setRows(([last, ...rest]) => {
      if (last === undefined) return [now];
      if (last.sends !== now.sends) return [now, last, ...rest].slice(0, MOST_ROWS);
      // The end of a press belongs to its press.
      const value = now.value === "0" && last.value !== "0" && !last.value.includes(",") ? `${last.value}, 0` : now.value;
      return [{ ...now, value, did: now.did || last.did }, ...rest];
    });
  };
  createEffect(() => {
    const address = engineAddress();
    if (!isUsed() || !engine.ready() || !("url" in address)) return;
    const socket = new WebSocket(new URL("/controller", address.url));
    socket.onmessage = ({ data }) => { const line = JSON.parse(String(data)) as Line; if ("MidiIn" in line) add(line.MidiIn); };
    onCleanup(() => socket.close());
  });
  return { rows, arrived, clear: () => { setRows([]); setArrived(new Set<string>()); } };
}

/** What the layout I/O shows, and the commands for what the operator does there. Each command answers why the engine refused it. `isHeard`: a widget shows the messages of the controller. */
export function createIoNow(engine: Engine, isHeard: Accessor<boolean>) {
  const { picture, ready } = engine;
  const outputs = createMemo(() => { const now = picture(); return now ? outputsOf(now, ready()) : []; }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const of = (key: string) => untrack(outputs).find((output) => output.key === key);
  const setUpOf = (number: number) => { const output = untrack(picture)?.project.outputs[number - 1]; return output && "Kind" in output ? output.Kind : undefined; };

  /** Does the commands of 1 gesture, one after the other, as 1 change for Undo. It stops at the first refusal and answers it. */
  const send = async (commands: readonly Command[]) => {
    const step = engine.newStep();
    for (const command of commands) {
      const why = commandError(await engine.command(command, step), "output", { picture: untrack(picture) });
      if (why !== undefined) return why;
    }
    return undefined;
  };
  /** The output with other universes, and with the rate that it has. */
  const setUp = (number: number, kind: OutputKind, universes: readonly number[]): Command => ({ SetOutput: { output: number, kind, universes: [...universes], rate: untrack(picture)?.state.outputs[number - 1]?.rate ?? null } });
  const kindOfAdapter = (key: string): OutputKind | undefined => { const adapter = adaptersOf(untrack(picture)!).find((each) => adapterKey(each) === key); return adapter === undefined ? undefined : { DmxUsbPro: { adapter } }; };

  const added = (key: string, universes: readonly number[]): Command | undefined => {
    const output = of(key);
    const list = [...new Set([...(output?.network ? output.universes : []), ...universes])].sort((a, b) => a - b);
    const now = output?.network ? list : list.slice(0, UNIVERSES_OF_USB);
    if (output?.number !== undefined) { const { kind } = setUpOf(output.number)!; return setUp(output.number, kind, now); }
    const kind = kindOfAdapter(key);
    return kind && { AddOutput: { kind, universes: now } };
  };
  const connect = (key: string, universes: readonly number[]) => { const command = added(key, universes); return command ? send([command]) : Promise.resolve("This output is not there now"); };
  /** Takes the universes from this output, or from each output. An adapter with no universe is no output of the show: its device gets the dark frame. */
  const taken = (universes: readonly number[], key?: string) => untrack(outputs).flatMap((output): Command[] => {
    if (output.number === undefined || (key !== undefined && output.key !== key) || !output.universes.some((each) => universes.includes(each))) return [];
    const rest = output.universes.filter((each) => !universes.includes(each));
    return [rest.length === 0 && !output.network ? { RemoveOutput: { output: output.number } } : setUp(output.number, setUpOf(output.number)!.kind, rest)];
  });
  const disconnect = (universes: readonly number[], key?: string) => send(taken(universes, key));
  /** The universe goes only to this output, or to none. The new output gets it first, so it is never without one, also when the engine refuses the change. */
  const route = (universe: number, key: string | undefined) => {
    const others = untrack(outputs).filter((output) => output.key !== key).flatMap((output) => taken([universe], output.key));
    const command = key === undefined || of(key)?.universes.includes(universe) ? undefined : added(key, [universe]);
    return send([...(command ? [command] : []), ...others]);
  };
  /** Adds an output for each address, and gives the key of the first one. */
  const addNetwork = async (addresses: readonly string[], color: Color = "Rgbw"): Promise<{ why?: string | undefined; key?: string | undefined }> => {
    const before = new Set(untrack(outputs).map(({ key }) => key));
    const why = await send(addresses.map((address) => ({ AddOutput: { kind: { Ddp: { address: longAddress(address), color } }, universes: [] } })));
    if (why !== undefined) return { why };
    const added = () => outputs().find(({ key, network }) => network && !before.has(key));
    await until(() => !ready() || added() !== undefined);
    return { key: untrack(added)?.key };
  };
  const setNetwork = (key: string, part: { address?: string; color?: Color }) => {
    const output = of(key);
    if (!output?.network || output.number === undefined) return Promise.resolve("This output is not there now");
    const { address, color } = { ...output.network, ...part };
    return send([setUp(output.number, { Ddp: { address: longAddress(address), color } }, output.universes)]);
  };
  const removeOutput = (key: string) => { const number = of(key)?.number; return number === undefined ? Promise.resolve(undefined) : send([{ RemoveOutput: { output: number } }]); };

  /** What the output sent last, asked again with each new picture while a widget shows it. */
  const createSent = (key: Accessor<string>) => {
    const [sent, setSent] = createSignal<SentNow>();
    let asking = false;
    createEffect(() => {
      picture();
      const number = outputs().find((output) => output.key === key())?.number;
      if (number === undefined) return void setSent(undefined);
      if (asking || !ready()) return;
      asking = true;
      void engine.sent(number).then((reply) => { asking = false; setSent(typeof reply === "object" && "Sent" in reply ? reply.Sent : undefined); });
    });
    return sent;
  };

  const controllerName = createMemo(() => (ready() ? (picture()?.controller.name ?? undefined) : undefined));
  const mappingList = createMemo(() => picture()?.mappings);
  /** The profile of the controller, else the first one that has mappings: he can also work on them with no controller. */
  const profile = createMemo(() => controllerName() ?? mappingList()?.[0]?.profile);
  const controls = createMemo(() => controlsOf(profile()));
  const mappings = createMemo((): MappingNow[] => { const now = picture(); return now ? (mappingList() ?? []).filter((each) => each.profile === profile()).map(({ control, shift, action, colour }) => ({ control, shift, action, does: actionName(action, now), colour: cssOf(colour ?? now.colours.find(({ stack }) => typeof action === "object" && "Stack" in action && action.Stack.stack === stack)?.colour) })) : []; }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const heard = createHeard(engine, isHeard);
  const clock = () => picture()?.state.clock;
  const inputs = createMemo((): InputNow[] => {
    const now = picture();
    if (!now) return [];
    const name = controllerName();
    const { selected } = now.state.clock;
    const tempo = `Tempo source, ${Math.round(now.state.clock.bpm)} BPM`;
    const [lamp, sound] = SOUND[now.audio_input.state];
    const [last] = heard.rows();
    const shown = profile();
    return [
      ...(shown === undefined ? [] : [{ id: "controller" as const, name: shown, lamp: name === undefined ? ("warn" as const) : ("ok" as const), says: name === undefined ? "Not connected" : last ? `${last.control ?? last.sends}, value ${last.value}` : "MIDI controller" }]),
      { id: "virtualdj", name: "VirtualDJ", lamp: now.virtualdj.mixer ? "ok" : "off", says: selected === "VirtualDJ" ? tempo : now.virtualdj.mixer ? "Beat and song time" : "Not connected" },
      { id: "audio", name: "Audio input", lamp, says: selected === "Audio" ? tempo : sound },
    ];
  }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });

  /** The things of the show that a control can get, each with its name. */
  const stacks = createMemo(() => (picture()?.cues ?? []).map(({ stack, name }) => ({ stack, name })));
  const pages = createMemo(() => pageNames(picture()?.pages ?? []));
  const masters = createMemo(() => (picture()?.group_masters ?? []).map(({ group }) => group));
  const answer = async (reply: Promise<Reply | undefined>) => commandError(await reply, "mapping");
  const map = (control: string, shift: boolean, action: MappingAction | undefined) => {
    const of = untrack(profile);
    if (of === undefined) return Promise.resolve("No controller is there");
    return answer(engine.command(action === undefined ? { UnmapControl: { profile: of, control, shift } } : { MapControl: { profile: of, control, shift, action, press: null, colour: null, ready: null, running: null } }));
  };

  return {
    outputs, connect, disconnect, route, addNetwork, setNetwork, removeOutput, createSent,
    /** The address of each device that answers on the network and that no output uses. */
    found: createMemo(() => { const used = outputs().map(({ network }) => network?.address); return ready() ? (picture()?.ddp ?? []).filter((address) => !used.includes(address)) : []; }, [], { equals: (was, now) => was.join() === now.join() }),
    /** The levels of a universe in the last frame, from 0 to 255. */
    levels: (universe: number) => picture()?.frame[universe - 1] ?? [],
    inputs, profile, controls, mappings, heard, map, stacks, pages, masters,
    isPlugged: () => controllerName() !== undefined,
    /** The page that the controller shows. */
    page: createMemo(() => { const now = picture(); return now && pageNames(now.pages)[now.pages.findIndex(([, , id]) => id === now.controller.page)]; }),
    clock, audio: createMemo(() => picture()?.audio_input), decks: createMemo(() => picture()?.virtualdj.mixer?.decks),
    setTempoSource: (source: "Number" | "Audio" | "VirtualDJ") => answer(engine.command({ SetTempoSource: { source } })),
    setAudioInput: (input: string | null) => answer(engine.command({ SetAudioInput: { input } })),
  };
}
export type IoNow = ReturnType<typeof createIoNow>;
