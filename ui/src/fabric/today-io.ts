// The messages of today for the layout I/O: the outputs, the inputs, the controls of the MIDI controller and the commands for them. No other file of this layout knows a message.
import { createEffect, createMemo, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";
import { engineAddress, hearControllers, type Engine, type ShowEdits, type ShowThings } from "../engine";
import { LIMITS, type ButtonFunction, type Color, type Command, type ControlFunction, type ControlNow, type MappingAction, type PadNow, type OutputKind, type Panel, type Patched, type Reading, type Reply } from "../engine-api";
import { rangeFault } from "../kit/number";
import { calm } from "../kit/playing";
import { actionName, deedOf, masterName, pageNames } from "../mapping";
import { adapterName, isIpAddress, PORTS, shortAddress, type Picture } from "../picture";
import { commandError } from "../refusals";
import { universesOfRuns } from "./channels";
import { PANEL } from "./library";
import { wayOf } from "./panel";
import { until } from "./today";
import { cssOf } from "./today-show";
import type { Fact } from "../kit/Facts.tsx";

/** Where an output on the network sends, and how. `address` has its port only when it is not the usual one of the type. */
export interface NetworkNow { type: "DDP" | "Art-Net"; address: string; color: Color; /** The Art-Net universe of its lowest universe. */ first: number }
/** A device that answers on the network and that no output uses. `key` is its address with its port. */
export interface FoundNow { key: string; to: Pick<NetworkNow, "type" | "address" | "first">; name: string; leds: number | null; /** What it says about its pixels. */ size?: SizeNow }
/** The pixels of a device, each as a fact. `panel` is the pixel panel that fits. */
export interface SizeNow { form: "LED matrix" | "LED strip"; size: string; colours: string; panel: Panel }
/** An output of the show, or a DMX USB Pro that is plugged in and that no universe uses. An adapter keeps its key when it gets its first universe. */
export interface OutputNow {
  key: string;
  name: string;
  /** Its number in the engine. An adapter with no universe has none. */
  number?: number;
  /** Its id in the show. */
  id?: number;
  /** Of an output on the network. */
  network?: NetworkNow;
  /** Who made the device on the network, when it says it. */
  maker?: string;
  /** The number of the last LED that a fixture uses, and the number of LEDs of the device, when it says it. */
  leds?: { last: number; all: number | null };
  /** What the device says about its pixels. */
  size?: SizeNow;
  /** The only pixel panel in its universes, when the device has another size or other colours. */
  otherPanel?: OtherPanel;
  /** No fixture uses its universes, and the device has a size: a press adds the pixel panel. */
  offersPanel?: boolean;
  /** Of an output for LED pixels: which fixtures of its universes are no LED pixel fixtures. */
  noLed?: readonly Fact[];
  /** The USB serial number of an adapter. */
  serial?: string;
  universes: readonly number[];
  lamp: "ok" | "warn" | "danger" | "off";
  state: string;
  /** Frames in 1 second, while it sends. */
  rate?: string;
  failed: number;
  /** The adapter is plugged in, so it stays in the list. */
  plugged: boolean;
}
/** What the LED of a control shows. */
export interface LedNow { control: string; colour: [number, number, number]; blinks: boolean }
export type InputId = "controller" | "virtualdj" | "audio";
export interface InputNow {
  id: InputId;
  /** The id of a MIDI controller in the show. */
  controller?: number;
  name: string;
  says: string;
  lamp: OutputNow["lamp"];
}
/** A MIDI controller that is plugged in, or that the show has. */
export type ControllerNow = Picture["controller"]["devices"][number];
type ProfileControls = Extract<Reply, { ProfileControls: unknown }>["ProfileControls"]["controls"];
/** A control of a MIDI controller. `Any`: a controller change of Generic MIDI, which can be a button or a fader. */
export interface Control {
  name: string;
  kind: NonNullable<ProfileControls>[number]["kind"] | "Any";
  /** Its place in the drawing of the profile. */
  place?: readonly [column: number, row: number];
  sends: string;
  /** What it does with no mapping, when its profile says it. */
  first?: string;
}
/** 1 row for each control that sent something, the newest first. More messages of the same control one after the other are 1 row. */
export interface Heard {
  /** The id of the controller in the show. */
  controller: number;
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
const longAddress = (text: string, type: NetworkNow["type"] = "DDP") => (text.includes(":") ? text.trim() : `${text.trim()}${PORTS[type]}`);
export const addressRefused = (text: string) => (isIpAddress(longAddress(text)) ? undefined : "IP address, example: 192.168.1.50");
export const firstRefused = (text: string) => rangeFault(text, { least: LIMITS.art_net_universe[0], most: LIMITS.art_net_universe[1], whole: true });
const NEW_NETWORK: NetworkNow = { type: "DDP", address: "", color: "Rgbw", first: 0 };
const networkOf = (device: OutputKind | null, ddpColor: Color | null): NetworkNow | undefined => {
  if (device === null) return NEW_NETWORK;
  if ("Ddp" in device) return { ...NEW_NETWORK, address: shortAddress(device.Ddp.address), color: device.Ddp.color };
  if ("ArtNet" in device) return { ...NEW_NETWORK, type: "Art-Net", address: shortAddress(device.ArtNet.address, "Art-Net"), color: ddpColor ?? NEW_NETWORK.color, first: device.ArtNet.first };
  return undefined;
};
const kindOf = ({ type, address, color, first }: NetworkNow): OutputKind => (type === "DDP" ? { Ddp: { address: longAddress(address, type), color } } : { ArtNet: { address: longAddress(address, type), first } });

/** Whether a function of the control sets a level. */
export const slides = ({ kind }: Control) => kind === "Fader" || kind === "Knob";
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** The controls of Generic MIDI are the ones that he used and the ones with a mapping. The name of each one is its message. */
const genericControls = (names: Iterable<string>): Control[] => [...new Set(names)].sort(byName).map((name) => ({ name, kind: name.startsWith("CC") ? "Any" : "Key", sends: name }));

const adapterKey = (serial: string) => `usb ${serial}`;
type DeviceNow = Picture["devices"][number];
/** Where a device of the network takes its frames. `undefined` for an adapter. */
const placeOf = ({ kind, address, first }: DeviceNow): FoundNow["to"] | undefined => {
  if (kind === "DmxUsbPro") return undefined;
  const type = kind === "Ddp" ? "DDP" : "Art-Net";
  return { type, address: shortAddress(address, type), first: first ?? 0 };
};
const sizeText = ({ columns, rows }: Panel) => `${columns} x ${rows}`;
const sizeOfDevice = ({ panel }: DeviceNow): { size: SizeNow } | undefined => (panel ? { size: { form: panel.rows > 1 ? "LED matrix" : "LED strip", size: sizeText(panel), colours: wayOf(panel, "color"), panel } } : undefined);
/** A pixel panel that does not fit its device: both as facts, and the panel that fits, with the wiring of now. */
export interface OtherPanel { panel: string; device: string; to: Panel }
const formatOf = (panel: Panel) => `${sizeText(panel)} ${wayOf(panel.color.length === 4 ? { ...panel, color: "Rgbw" } : { ...panel, color: "Rgb" }, "color")}`;
/** The only pixel panel in these universes, when its size or its number of colours is not that of the device. With several panels, each one is a part of the device. */
function otherPanelOf(universes: readonly number[], { panel: device }: SizeNow, { patch }: Picture): { otherPanel: OtherPanel } | undefined {
  const [only, ...more] = patch.filter((each) => each.panel && universesOf(each).some((universe) => universes.includes(universe)));
  if (!only?.panel || more.length > 0) return undefined;
  const { color, wiring } = only.panel;
  const to = { ...device, wiring, color: color.length === device.color.length ? color : device.color };
  return formatOf(only.panel) === formatOf(device) ? undefined : { otherPanel: { panel: formatOf(only.panel), device: formatOf(device), to } };
}
type OutputRecord = { id: number } & Extract<ShowThings["things"][number]["is"], { Output: unknown }>["Output"];
const STATES = { Found: ["ok", "Connected"], Answers: ["ok", "Connected"], Opening: ["warn", "Connecting"], NoAnswer: ["warn", ""], InUse: ["danger", ""], Lost: ["danger", "Not connected"] } as const;
/** An output that works and has no universe: nothing plays on its device. */
const NO_UNIVERSE = { lamp: "off", state: "No universe" } as const;
/** The USB serial number of the adapter of an output. An old show can have the place of the adapter in its place. */
const serialOf = (device: OutputKind | null) => { const adapter: unknown = device && "DmxUsbPro" in device ? device.DmxUsbPro.adapter : undefined; return typeof adapter === "string" ? adapter : ""; };
const deviceOf = ({ address, adapter }: DeviceNow) => ({ DmxUsbPro: { adapter: address === "" ? adapter ?? 1 : address } }) as unknown as OutputKind;

const universesOf = ({ runs }: Patched) => universesOfRuns(runs);

/** What an output for LED pixels does with the fixtures of its universes that are no LED pixel fixtures. */
function noLedFacts(universes: readonly number[], { patch, no_led }: Picture): readonly Fact[] | undefined {
  const others = new Set(no_led);
  const [first, ...more] = patch.filter((each) => others.has(each.fixture) && universesOf(each).some((universe) => universes.includes(universe)));
  if (first === undefined) return undefined;
  return [["Not an LED pixel fixture", more.length === 0 ? first.name : `${first.name}, ${more.length} more`], ["Channels shown as", "colours"]];
}

/** The universes that have fixtures, and only LED pixel fixtures, from the lowest one. */
function ledUniversesOf({ patch, no_led }: Picture): number[] {
  const others = new Set(no_led);
  const spoiled = new Set(patch.filter((each) => others.has(each.fixture)).flatMap(universesOf));
  const clean = patch.flatMap(universesOf).filter((universe) => !spoiled.has(universe));
  return [...new Set(clean)].sort((a, b) => a - b);
}

/** These universes, and each other universe of a pixel panel that has a channel in one of them. A panel shows 1 picture, so its universes go to the same output. */
function panelUniversesOf(universes: readonly number[], { patch }: Picture): number[] {
  const panels = patch.filter((each) => each.panel && universesOf(each).some((universe) => universes.includes(universe)));
  return [...new Set([...universes, ...panels.flatMap(universesOf)])].sort((a, b) => a - b);
}

/** The outputs of the show, then each adapter that no output uses. */
function outputsOf(records: readonly OutputRecord[], picture: Picture, ready: boolean): OutputNow[] {
  const { devices, state } = picture;
  const outputs = records.map(({ id, number, name, device, universes, ddp_color }): OutputNow => {
    const at = devices.find((each) => each.output === number);
    const now = state.outputs[number - 1];
    const network = networkOf(device, ddp_color);
    const user = records.find((other) => other.number === at?.used_by)?.name;
    const says = { NoAnswer: `No answer from ${network?.address}`, InUse: `In use by ${user}`, Lost: network ? STATES.Lost[1] : "Not connected" };
    const [lamp, words] = device === null ? (["warn", "Needs an address"] as const) : STATES[at?.state ?? "Opening"];
    const answer = { lamp, state: at && at.state in says ? says[at.state as keyof typeof says] : words };
    const seen = !ready ? { lamp: "off" as const, state: "Not known" } : universes.length === 0 && lamp === "ok" ? NO_UNIVERSE : answer;
    const serial = at?.address ?? serialOf(device);
    const kind = network ? { network } : { serial };
    const noLed = network?.type === "DDP" ? noLedFacts(universes, picture) : undefined;
    const about = network && at ? { maker: at.maker, ...(at.pixels === null ? {} : { leds: { last: at.pixels, all: at.leds } }) } : {};
    const sized = network?.type === "DDP" && at ? sizeOfDevice(at) : undefined;
    const ofPanel = sized && { ...sized, ...otherPanelOf(universes, sized.size, picture), offersPanel: at?.pixels === 0 };
    return { id, number, name, universes, ...about, ...ofPanel, ...(noLed === undefined ? {} : { noLed }), failed: now?.counters.failed ?? 0, ...(now?.status === "Running" ? { rate: now.rate } : {}), ...seen, ...kind, key: network ? `net ${id}` : adapterKey(serial), plugged: !network && at?.state === "Answers" };
  });
  // The outputs and the state of the devices arrive in 2 messages, so an adapter belongs to its output by its serial number.
  const free = ready ? devices.filter(({ kind, address }) => kind === "DmxUsbPro" && !outputs.some(({ serial }) => serial === address)) : [];
  return [...outputs, ...free.map(({ address, adapter }): OutputNow => ({ key: adapterKey(address), name: adapterName(adapter ?? 1), serial: address, universes: [], ...NO_UNIVERSE, failed: 0, plugged: true }))];
}

type AudioNow = Picture["audio_input"];
/** The lowest sound level that the engine sends, in dB. */
const SILENT_DB = -60;
/** What the desk hears of the audio input, and what the operator can do while no sound arrives. */
function soundOf({ state, chosen }: AudioNow): { lamp: OutputNow["lamp"]; says: string; help?: string } {
  switch (state) {
    case "Off": return { lamp: "off", says: "No input selected" };
    case "Lost": return { lamp: "danger", says: "Audio device not connected" };
    case "Asked": return { lamp: "warn", says: "macOS: asks for the microphone", help: "Press Allow" };
    case "Refused": return { lamp: "danger", says: "Microphone: not allowed by macOS", help: "System Settings, Privacy & Security, Microphone: Bossylights on" };
    case "Silent": return { lamp: "warn", says: "No signal", help: `Check: music plays to ${chosen}` };
    case "Sound": return { lamp: "ok", says: "Signal" };
  }
}

/** The name of what a control does now. */
function nameOfFunction(does: ControlFunction, now: Picture, layoutName: (text: string) => string): string {
  if ("Record" in does) return does.Record.stack === null ? "Record here" : `Add a cue to ${actionName({ Stack: { stack: does.Record.stack } }, now)}`;
  if ("Act" in does) return typeof does.Act === "object" && "Layout" in does.Act ? layoutName(does.Act.Layout.name) : actionName(does.Act, now);
  if ("Button" in does) return actionName({ Stack: does.Button }, now);
  if ("Shows" in does) return actionName({ Level: does.Shows }, now);
  if ("Speed" in does) return `Speed of ${actionName({ Stack: does.Speed }, now)}`;
  if ("Colour" in does) return `Colour ${does.Colour.map((part) => Math.round((part / 255) * 100)).join(", ")} %`;
  if ("Value" in does) return "Control" in does.Value ? now.programmer.controls.find(({ number }) => "Value" in does && "Control" in does.Value && number === does.Value.Control)?.name ?? "" : `Channel ${does.Value.Channel.channel}`;
  const of = does.Select;
  if ("Attribute" in of) return of.Attribute.attribute;
  if ("Group" in of) return of.Group.group;
  return now.patch.find(({ fixture }) => fixture === of.Fixture.fixture)?.name ?? "";
}

/** What the commands of 1 message did, in words. A page that the controller turned is no command. */
function didOf(commands: readonly Command[], picture: Picture | undefined): string {
  const [command] = commands;
  if (command === undefined || !picture) return "";
  if (typeof command === "string") return command === "TapTempo" ? "Tap" : "";
  const [[name, of]] = Object.entries(command) as [[string, { stack?: number; cell?: number; play?: { slot?: number }; group?: string; action?: MappingAction }]];
  if (name === "MapControl" && of.action !== undefined) return `New mapping: ${actionName(of.action, picture)}`;
  if (name === "Blackout") return "Blackout";
  if (name === "SetMaster") return "Grand Master";
  if (of.group !== undefined) return masterName(of.group);
  const id = name === "PressCell" || name === "ReleaseCell" ? picture.buttons.find((button) => button.id === of.cell)?.stack : of.stack;
  return picture.cues.find(({ stack }) => stack === id)?.name ?? "";
}

type Line = { MidiIn: { input: number; message: [number, number, number]; control: string | null; commands: Command[] } } | { MidiOut: unknown } | { MidiMissed: number } | { Leds: { input: number; lit: LedNow[]; dark: string[] } } | { Does: { input: number; shift: boolean; controls: ControlNow[]; pads: PadNow[] } };
const MOST_ROWS = 40;
const NOTE_OFF = 0x80;
const CONTROLLER = 0xb0;
/** The messages of the MIDI controllers since the window opened. The engine sends each one on its own connection. */
function createHeard(engine: Engine) {
  const [rows, setRows] = createSignal<readonly Heard[]>([]);
  /** The controls that sent something, by the id of their controller. */
  const [arrived, setArrived] = createSignal<ReadonlyMap<number, ReadonlySet<string>>>(new Map());
  const [last, setLast] = createSignal<Heard>();
  /** What the LEDs show, by the id of the controller and the name of the control. */
  const [leds, setLeds] = createSignal<ReadonlyMap<number, ReadonlyMap<string, LedNow>>>(new Map());
  /** What the controls of each controller do, by its id. */
  const [does, setDoes] = createSignal<ReadonlyMap<number, { shift: boolean; controls: ReadonlyMap<string, ControlNow>; pads: readonly PadNow[] }>>(new Map());
  const paint = ({ input, lit, dark }: Extract<Line, { Leds: unknown }>["Leds"]) => setLeds((was) => {
    const next = new Map(was.get(input));
    for (const control of dark) next.delete(control);
    for (const led of lit) next.set(led.control, led);
    return new Map(was).set(input, next);
  });
  const add = ({ input: controller, message: [status, number, value], control, commands }: Extract<Line, { MidiIn: unknown }>["MidiIn"]) => {
    const kind = status & 0xf0;
    const isCc = kind === CONTROLLER;
    const channel = (status & 0x0f) + 1;
    const now: Heard = { controller, control: control ?? undefined, sends: `${isCc ? "CC" : "Note"} ${number}${channel === 1 ? "" : `, channel ${channel}`}`, value: String(kind === NOTE_OFF ? 0 : value), did: didOf(commands, untrack(engine.picture)) };
    if (control !== null) setArrived((was) => (was.get(controller)?.has(control) ? was : new Map(was).set(controller, new Set(was.get(controller)).add(control))));
    setLast(now);
    setRows(([last, ...rest]) => {
      if (last === undefined) return [now];
      if (last.sends !== now.sends || last.controller !== controller) return [now, last, ...rest].slice(0, MOST_ROWS);
      // The end of a press belongs to its press.
      const value = now.value === "0" && last.value !== "0" && !last.value.includes(",") ? `${last.value}, 0` : now.value;
      return [{ ...now, value, did: now.did || last.did }, ...rest];
    });
  };
  createEffect(() => {
    const address = engineAddress();
    if (!engine.ready() || !("url" in address)) return;
    setLeds(new Map());
    setDoes(new Map());
    onCleanup(hearControllers(address.url, (text) => { const line = JSON.parse(text) as Line; if ("MidiIn" in line) add(line.MidiIn); else if ("Leds" in line) paint(line.Leds); else if ("Does" in line) { const { input, shift, controls, pads } = line.Does; setDoes((was) => new Map(was).set(input, { shift, pads, controls: new Map(controls.map((each) => [each.control, each])) })); } }));
  });
  /** What the controller `of` sent. */
  const from = (of: Accessor<number | undefined>) => ({
    rows: createMemo(() => rows().filter(({ controller }) => controller === of())),
    arrived: createMemo((): ReadonlySet<string> => arrived().get(of() ?? 0) ?? new Set()),
    clear: () => { const gone = untrack(of); setRows((was) => was.filter(({ controller }) => controller !== gone)); setArrived((was) => new Map([...was].filter(([id]) => id !== gone))); },
  });
  return { rows, last, leds, does, from };
}

const NO_TEST: ControllerNow["test"] = { functions_off: false, leds: false };
/** What the layout I/O shows, and the commands for what the operator does there. Each command answers why the engine refused it. */
export function createIoNow(engine: Engine, layoutName: (text: string) => string) {
  const { picture, ready } = engine;
  const isSearching = createMemo(() => picture()?.searching ?? false);
  const [records, setRecords] = createSignal<readonly OutputRecord[]>([]);
  engine.onThings(({ all, things, removed }) => {
    const now = new Map(all ? [] : untrack(records).map((output) => [output.id, output]));
    for (const { kind, id } of removed) if (kind === "Output") now.delete(id);
    for (const { id, is } of things) if ("Output" in is) now.set(id, { id, ...is.Output });
    setRecords([...now.values()].sort((a, b) => a.number - b.number));
  });
  const outputs = createMemo(() => { const now = picture(); return now ? outputsOf(records(), now, ready()) : []; }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const of = (key: string) => untrack(outputs).find((output) => output.key === key);

  /** Changes the show with `edits`, all of them or none, as 1 step of Undo. */
  const inShow = async (edits: ShowEdits) => { const reply = await engine.change(edits, engine.newStep()); return { why: commandError(reply, "output", { picture: untrack(picture) }), made: typeof reply === "object" && "Made" in reply ? reply.Made.made : [] }; };
  const inOutput = (id: number, to: Record<string, unknown>): ShowEdits[number] => ({ Set: { of: { kind: "Output", id }, to } });
  const GONE = "Output: not connected";
  const sent = async (edits: ShowEdits) => (edits.length === 0 ? undefined : (await inShow(edits)).why);

  /** The edit that gives the output `key` these universes too. A DMX USB Pro has 1 universe. */
  const added = (key: string, universes: readonly number[]): ShowEdits[number] | undefined => {
    const output = of(key);
    if (!output) return undefined;
    const list = [...new Set([...(output.network ? output.universes : []), ...universes])].sort((a, b) => a - b);
    const now = output.network ? list : list.slice(0, UNIVERSES_OF_USB);
    if (output.id !== undefined) return inOutput(output.id, { universes: now });
    const device = untrack(picture)?.devices.find(({ address, kind }) => kind === "DmxUsbPro" && address === output.serial);
    return device && { Put: { new: 1, is: { Output: { name: output.name, device: deviceOf(device), universes: now } } } };
  };
  const connect = async (key: string, universes: readonly number[]) => { const edit = added(key, universes); return edit ? sent([edit]) : GONE; };
  /** Takes the universes from this output, or from each output. An adapter with no universe leaves the show: its device gets the dark frame. */
  const taken = (universes: readonly number[], key?: string) => untrack(outputs).flatMap((output): ShowEdits => {
    if (output.id === undefined || (key !== undefined && output.key !== key) || !output.universes.some((each) => universes.includes(each))) return [];
    const rest = output.universes.filter((each) => !universes.includes(each));
    return [rest.length === 0 && !output.network ? { Remove: { kind: "Output", id: output.id } } : inOutput(output.id, { universes: rest })];
  });
  const disconnect = (universes: readonly number[], key?: string) => sent(taken(universes, key));
  /** The universes go only to this output, or to none, in 1 change. */
  const route = (universes: readonly number[], key: string | undefined) => {
    const others = untrack(outputs).filter((output) => output.key !== key).flatMap((output) => taken(universes, output.key));
    const edit = key === undefined || universes.every((universe) => of(key)?.universes.includes(universe)) ? undefined : added(key, universes);
    return sent([...(edit ? [edit] : []), ...others]);
  };
  const colorOf = ({ color }: Panel): Color => (color.length === 4 ? "Rgbw" : "Rgb");
  /** The edit that patches the pixel panel of a device for the output `id`. The engine selects its universes. */
  const panelFor = (id: number | { New: number }, name: string, panel: Panel): ShowEdits[number] => ({ Do: { Panel: { on: { kind: "Output", id }, name: name || PANEL, panel } } });
  /** Adds an output for each address, and `withPanel` the pixel panel of each device. A device that answers there gives the output its type, its name and its colours. Gives the key of the first one. */
  const addNetwork = async (addresses: readonly string[], withPanel = false): Promise<{ why?: string | undefined; key?: string | undefined }> => {
    const editsFor = (text: string, at: number): ShowEdits => {
      const device = untrack(picture)?.devices.find((each) => each.address === text.trim() || placeOf(each)?.address === text.trim());
      const { name = "", panel } = device ?? {};
      const output = { name, device: kindOf({ ...NEW_NETWORK, address: text, ...(panel && { color: colorOf(panel) }), ...(device && placeOf(device)) }) };
      return [{ Put: { new: at + 1, is: { Output: output } } }, ...(withPanel && panel ? [panelFor({ New: at + 1 }, name, panel)] : [])];
    };
    const { why, made } = await inShow(addresses.flatMap(editsFor));
    const [first] = made;
    if (why !== undefined || !first) return { why };
    const key = `net ${first.id}`;
    await until(() => !ready() || outputs().some((output) => output.key === key));
    return { key };
  };
  const setNetwork = (key: string, part: Partial<NetworkNow>) => {
    const output = of(key);
    if (!output?.network || output.id === undefined) return Promise.resolve(GONE);
    const next = { ...output.network, ...part };
    return sent([inOutput(output.id, { device: kindOf(next), ddp_color: next.color })]);
  };
  /** Gives the pixel panel of an output the size and the colours of its device: it patches one for an output that has no fixture. */
  const addPanel = (key: string) => {
    const output = of(key);
    if (!output?.network || output.id === undefined || !output.size) return Promise.resolve(GONE);
    const panel = output.otherPanel?.to ?? output.size.panel;
    const network = { ...output.network, color: colorOf(panel) };
    return sent([inOutput(output.id, { device: kindOf(network), ddp_color: network.color }), panelFor(output.id, untrack(picture)?.devices.find((each) => each.output === output.number)?.name || output.name, panel)]);
  };
  const nameOutput = (key: string, name: string) => { const id = of(key)?.id; return id === undefined ? Promise.resolve(GONE) : sent([inOutput(id, { name })]); };
  const removeOutput = (key: string) => { const id = of(key)?.id; return id === undefined ? Promise.resolve(undefined) : sent([{ Remove: { kind: "Output", id } }]); };

  /** What the output sent last, asked again with each new picture while a widget shows it. */
  const createSent = (key: Accessor<string>) => {
    const [sent, setSent] = createSignal<SentNow>();
    let asking = false;
    createEffect(() => {
      picture();
      const number = outputs().find((output) => output.key === key())?.number;
      if (number === undefined) return setSent(undefined);
      if (asking || !ready()) return;
      asking = true;
      void engine.sent(number).then((reply) => { asking = false; setSent(typeof reply === "object" && "Sent" in reply ? reply.Sent : undefined); });
    });
    return sent;
  };

  const devices = createMemo((): ControllerNow[] => (ready() ? (picture()?.controller.devices ?? []) : []), [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const controllers = createMemo(() => devices().flatMap((device) => (device.input === null ? [] : [{ ...device, input: device.input }])));
  /** The controllers that are plugged in and that nothing uses. */
  const foundControllers = createMemo(() => devices().filter(({ state }) => state === "Found"));
  const [shown, setShown] = createSignal<number>();
  /** The controller that the drawing and the details show: the one that he selected or used last. */
  const controller = createMemo(() => controllers().find(({ input }) => input === shown()) ?? controllers()[0]);
  const idNow = createMemo(() => controller()?.input);
  const messages = createHeard(engine);
  const heard = messages.from(idNow);
  const mappings = createMemo((): MappingNow[] => {
    const now = picture();
    const colourOf = (action: MappingAction) => now?.colours.find(({ stack }) => typeof action === "object" && "Stack" in action && action.Stack.stack === stack)?.colour;
    return (now?.mappings ?? []).filter((each) => each.input === idNow()).map(({ control, shift, action, colour: own }) => {
      const colour = own ?? colourOf(action);
      return { control, shift, action, does: typeof action === "object" && "Layout" in action ? layoutName(action.Layout.name) : actionName(action, now!), colour: colour ? cssOf(colour) : undefined };
    });
  }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });

  const [answered, setAnswered] = createSignal<{ of: number; controls: ProfileControls }>();
  const [loads, setLoads] = createSignal(0);
  createEffect(on([idNow, () => controller()?.profile, loads], ([of]) => {
    if (of === undefined) return;
    void engine.profileControls(of).then((reply) => { if (of === untrack(idNow) && typeof reply === "object" && "ProfileControls" in reply) setAnswered({ of, controls: reply.ProfileControls.controls }); });
  }));
  const controls = createMemo((): Control[] => {
    const now = answered();
    const names = picture();
    if (now === undefined || now.of !== idNow() || !names) return [];
    if (now.controls === null) return genericControls([...mappings().map(({ control }) => control), ...heard.arrived()]);
    return now.controls.map(({ name, kind, place, sends, first }) => ({ name, kind, sends, ...(place === null ? {} : { place }), ...(first === null ? {} : { first: actionName(first, names) }) }));
  }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });

  /** What a control does now, on its page and in this layout. The engine says it, so the press, the LED and the drawing are the same. */
  const functionOf = ({ name }: Control, shift: boolean) => { const now = messages.does().get(idNow() ?? 0)?.controls.get(name); return (shift ? now?.with_shift : now?.does) ?? undefined; };
  /** The cue stack that a button starts. */
  const stackOf = (control: Control, shift: boolean) => {
    const now = functionOf(control, shift);
    if (typeof now !== "object") return undefined;
    if ("Button" in now) return now.Button.stack;
    return "Act" in now && typeof now.Act === "object" && "Stack" in now.Act ? now.Act.Stack.stack : undefined;
  };
  const doesOf = (control: Control, shift: boolean) => {
    const [does, now] = [functionOf(control, shift), picture()];
    return does && now ? nameOfFunction(does, now, layoutName) : undefined;
  };

  /** The cells of the page `page` whose pad on a connected controller plays something else, each with its words and its functions. */
  const padsOn = (page: number): readonly { cell: readonly [number, number]; says: string; does: readonly ButtonFunction[] }[] => {
    const now = picture();
    if (!now) return [];
    const cells = new Map<string, { cell: readonly [number, number]; names: Set<string>; does: ButtonFunction[] }>();
    for (const { input } of controllers().filter(({ state }) => state === "Answers")) {
      for (const pad of messages.does().get(input)?.pads ?? []) {
        if (pad.page !== page) continue;
        const key = String(pad.cell);
        const at = cells.get(key) ?? { cell: pad.cell, names: new Set<string>(), does: [] };
        cells.set(key, at);
        const deed = pad.does !== null && "Act" in pad.does ? deedOf(pad.does.Act) : undefined;
        if (deed !== undefined) at.does.push(deed);
        at.names.add(pad.does === null ? actionName("Nothing", now) : nameOfFunction(pad.does, now, layoutName));
      }
    }
    return [...cells.values()].map(({ cell, names, does }) => ({ cell, says: `Pad: ${[...names].join(", ")}`, does }));
  };

  /** The faders of the controllers that have another function than the value of the programmer at their place, each as "Fader 1 = Group master of Spots". */
  const elsewhere = createMemo(() => [...messages.does().values()].flatMap(({ controls }) => [...controls.values()].flatMap(({ control, does, instead }) => { const now = picture(); return instead && does && now ? [`${control} = ${nameOfFunction(does, now, layoutName)}`] : []; })), [], { equals: (was, now) => was.join() === now.join() });

  /** How the operator gives this fader the control of its level. Nothing while it has the control. */
  const waitOf = (input: number | undefined, control: string | undefined) => {
    const now = picture();
    const waits = devices().find((each) => each.input !== null && each.input === input)?.waits.find((each) => each.control === control);
    return now && waits && `${waits.control}: move ${waits.up ? "up" : "down"} to ${Math.round((waits.level / 255) * 100)}% · For: ${actionName({ Level: waits.sets }, now)}`;
  };

  const setController = async (to: Record<string, unknown>) => { const id = untrack(idNow); return id === undefined ? undefined : (await inShow([{ Set: { of: { kind: "Input", id }, to } }])).why; };
  /** Puts the controllers into the show, each with the profile that the desk proposes, and shows the first one. */
  const addControllers = async (found: readonly ControllerNow[]) => {
    const { why, made } = await inShow(found.map(({ name, port, profile }, at) => ({ Put: { new: at + 1, is: { Input: { port, profile, ...(name === profile ? {} : { name }) } } } })));
    const [first] = made;
    if (first) { await until(() => !ready() || controllers().some(({ input }) => input === first.id)); setShown(first.id); }
    return why;
  };
  /** Another profile, or the text of a profile file. It says how many mappings have a control in it. */
  const setProfile = async (profile: string, own: string | null) => {
    const had = untrack(mappings).length;
    const was = untrack(controller)?.profile;
    const why = await setController({ profile, own });
    if (why !== undefined) return why;
    if (was !== profile) await until(() => !ready() || controller()?.profile !== was);
    setLoads((count) => count + 1);
    return had === 0 ? undefined : `Mappings kept: ${untrack(mappings).length} of ${had}`;
  };
  const profiles = async () => { const reply = await engine.profiles(); return typeof reply === "object" && "Profiles" in reply ? reply.Profiles.profiles : []; };

  const clock = () => picture()?.state.clock;
  /** The tempo in words. A tempo that an input gives has 1 decimal place, so that he can compare it with his player. */
  const bpm = createMemo(() => { const now = clock(); return `${now ? now.bpm.toFixed(now.from === "Number" ? 0 : 1) : 0} BPM`; });
  /** The tempo, and when the clock has no confirmed BPM from its source, what is missing. */
  const tempo = createMemo(() => ({ Confirmed: bpm(), NotConfirmed: `${bpm()}, not confirmed`, NoBeat: "no beat" })[clock()?.bpm_state ?? "Confirmed"]);
  const inputs = createMemo((): InputNow[] => {
    const now = picture();
    if (!now) return [];
    const { from } = now.state.clock;
    const source = `Tempo source, ${tempo()}`;
    const { lamp, says: sound } = soundOf(now.audio_input);
    return [
      ...controllers().map(({ input, name, state }): InputNow => {
        const last = messages.rows().find(({ controller: from }) => from === input);
        const says = { Answers: last ? `${last.control ?? last.sends}, value ${last.value}` : "MIDI controller", Opening: "Connecting", Lost: "Not connected", Found: "" }[state];
        return { id: "controller", controller: input, name, lamp: state === "Answers" ? "ok" : "warn", says };
      }),
      { id: "virtualdj", name: "VirtualDJ", lamp: now.virtualdj.mixer ? "ok" : "off", says: from === "VirtualDJ" ? source : now.virtualdj.mixer ? "Beat and song time" : "Not connected" },
      { id: "audio", name: "Audio input", lamp, says: from === "Audio" && lamp === "ok" ? source : sound },
    ];
  }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });

  /** The things of the show that a control can get, each with its name. */
  const cues = createMemo(() => picture()?.cues);
  const stacks = createMemo(() => (cues() ?? []).map(({ stack, name }) => ({ stack, name })));
  const pages = createMemo(() => pageNames(picture()?.pages ?? []));
  const answer = async (reply: Promise<Reply | undefined>) => commandError(await reply, "mapping");
  const map = (control: string, shift: boolean, action: MappingAction | undefined) => {
    const input = untrack(idNow);
    if (input === undefined) return Promise.resolve("MIDI controller: none");
    return answer(engine.command(action === undefined ? { UnmapControl: { input, control, shift } } : { MapControl: { input, control, shift, action, press: null, colour: null, ready: null, running: null } }));
  };

  return {
    outputs, connect, disconnect, route, addNetwork, addPanel, setNetwork, nameOutput, removeOutput, createSent,
    /** The devices that answer on the network and that no output uses. A search that the operator starts hides them until it ends. */
    found: createMemo((): FoundNow[] => (ready() && !isSearching() ? (picture()?.devices ?? []) : []).flatMap((device) => { const to = device.state === "Found" ? placeOf(device) : undefined; return to ? [{ key: device.address, to, name: device.name, leds: device.leds, ...sizeOfDevice(device) }] : []; }), [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) }),
    isSearching, search: engine.searchNetwork,
    withPanels: (universes: readonly number[]) => { const now = picture(); return now ? panelUniversesOf(universes, now) : [...universes]; },
    /** The universes that fit an LED controller. */
    ledUniverses: createMemo(() => { const now = picture(); return now ? ledUniversesOf(now) : []; }),
    /** The levels of a universe in the last frame, from 0 to 255. */
    levels: (universe: number) => picture()?.frame[universe - 1] ?? [],
    inputs, controls, mappings, heard, map, stacks, pages,
    /** The last message of all controllers. */
    lastHeard: messages.last,
    stackOf, doesOf, functionOf, padsOn, waitOf, elsewhere,
    /** The operator holds Shift on the controller. */
    isShifted: () => messages.does().get(idNow() ?? 0)?.shift ?? false,
    /** What the LED of this control shows now, as on the controller. */
    led: (control: string) => messages.leds().get(idNow() ?? 0)?.get(control),
    test: createMemo(() => controller()?.test ?? NO_TEST),
    setTest: async (to: Partial<ControllerNow["test"]>) => { const now = untrack(controller); return now ? commandError(await engine.testController(now.input, { ...now.test, ...to })) : undefined; },
    groups: createMemo(() => (picture()?.groups ?? []).map(({ name }) => name)),
    devices, controllers, controller, foundControllers, addControllers, setController, setProfile, profiles, showController: setShown,
    removeController: async () => { const id = untrack(idNow); return id === undefined ? undefined : (await inShow([{ Remove: { kind: "Input", id } }])).why; },
    isPlugged: () => controller()?.state === "Answers",
    /** The page that the controller shows. */
    page: createMemo(() => { const now = picture(); return now && pageNames(now.pages)[now.pages.findIndex(([, , id]) => id === (controller()?.page ?? now.controller.page))]; }),
    /** The ids of the pages, in the order of `pages`. */
    pageIds: createMemo(() => (picture()?.pages ?? []).map(([, , id]) => id)),
    clock, bpm, tempo, SILENT_DB, audio: createMemo(() => picture()?.audio_input), soundLevel: calm(createMemo(() => picture()?.audio_input.level ?? SILENT_DB)), sound: createMemo(() => soundOf(picture()?.audio_input ?? { devices: [], chosen: null, state: "Off", level: SILENT_DB })), decks: createMemo(() => picture()?.virtualdj.mixer?.decks),
    /** The TCP port of the desk for VirtualDJ. Undefined while the desk does not listen. */
    virtualDjPort: () => picture()?.virtualdj.port ?? undefined,
    setDownbeat: () => answer(engine.command("SetDownbeat")),
    automaticTempo: () => answer(engine.command("AutomaticTempo")),
    setBpmRange: (range: Reading["bpm_range"]) => answer(engine.command({ SetBpmRange: { range } })),
    setAudioInput: (input: string | null) => answer(engine.command({ SetAudioInput: { input } })),
  };
}
