import { createMemo, createSignal, For, Index, Match, onMount, Show, Switch, type JSX } from "solid-js";
import type { Color, MappingAction } from "../engine-api";
import { UNIVERSE, universesOfRuns } from "../fabric/channels";
import { createEngineDesk } from "../fabric/engine";
import { useFabric, useInside } from "../fabric/store";
import { runsOf } from "../fabric/things";
import { addressRefused, firstRefused, slides, type Control, type FoundNow, type MappingNow, type NetworkNow, type OutputNow } from "../fabric/today-io";
import { View } from "../fabric/View";
import { AudioInput } from "./AudioInput";
import { mapControls } from "./io-actions";
import { MessageTable } from "./Messages";
import { ProfileChoice } from "./ProfileChoice";
import { actionOf, FUNCTION_NAMES, isLevel } from "../mapping";
import { Button, calm, Empty, type Fact, Facts, Field, named, Notice, Picker, readNumber } from "../kit/index";
import { nameFault } from "../refusals";

const COLOURS: Record<Color, string> = { Rgbw: "RGBW", Rgb: "RGB" };
const TYPES: readonly NetworkNow["type"][] = ["DDP", "Art-Net"];

/** The levels of 1 universe as bars, from 0 to 255. */
function Bars(props: { label: string; levels: readonly number[] }) {
  const path = createMemo(() => props.levels.map((level, at) => (level > 0 ? `M${at + 0.5} 255V${255 - level}` : "")).join(""));
  return <svg class="w-bars" role="img" aria-label={props.label} viewBox={`0 0 ${UNIVERSE} 255`} preserveAspectRatio="none"><path d={path()} /></svg>;
}

/** What is selected in I/O: an output, universes or an input, with its settings and what goes through it now. */
export function IoDetails() {
  const { io } = useFabric();
  return (
    <View name="I/O details" reading="">
      <div class="w-details w-io-details">
        <Switch fallback={<Nothing />}>
          <Match when={io.chosen().is === "new"}><NewOutput /></Match>
          <Match when={io.output()?.key} keyed>{(key) => <Output key={key} of={io.output()!} />}</Match>
          <Match when={io.universes().length > 0}><Universes /></Match>
          <Match when={io.input()?.id === "controller"}><ControllerDetails /></Match>
          <Match when={io.input()?.id === "virtualdj"}><VirtualDj /></Match>
          <Match when={io.input()?.id === "audio"}><Audio /></Match>
        </Switch>
      </div>
    </View>
  );
}

function Nothing() {
  const { io } = useFabric();
  return (
    <Empty words="Select an input, output or universe">
      <div class="w-groups">
        <Index each={io.inputs()}>{(input) => <Button label={input().name} onPress={() => io.choose({ is: "input", id: input().id })} />}</Index>
        <Index each={io.outputs()}>{(output) => <Button label={output().name} onPress={() => io.choose({ is: "output", key: output().key })} />}</Index>
      </div>
    </Empty>
  );
}

/** The devices that answer, as buttons: a press takes the address of 1. */
function FoundAddresses(props: { onPick: (device: FoundNow) => void }) {
  const { io } = useFabric();
  return (
    <Show when={io.found().length > 0}>
      <div class="w-groups" role="group" aria-label="Devices found on the network">
        <span class="k-field-label">Found on the network</span>
        <For each={io.found()}>{(device) => <Button label={[...(device.name === "" ? [] : [device.name]), device.to.type, device.to.address].join(", ")} onPress={() => props.onPick(device)} />}</For>
      </div>
    </Show>
  );
}

/** Why the button Add of a new network output is off. */
const NOT_COMPLETE = "Not complete";

function NewOutput() {
  const { io } = useFabric();
  let field: HTMLDivElement | undefined;
  onMount(() => field?.querySelector("input")?.focus());
  const [text, setText] = createSignal("");
  const input = () => field!.querySelector("input")!;
  return (
    <>
      <h3>New network output</h3>
      {/* The field hears Escape after this, so a changed text is still in it here. */}
      {/* He leaves the field with a press on Add. The field then puts the old text back, and here a text that is not complete stays. */}
      <div class="w-new-output" ref={(element) => { field = element; }} on:input={() => setText(input().value)} on:focusout={() => { input().value = text(); }} on:keydown={(event: KeyboardEvent) => { if (event.key !== "Escape") return; if ((event.target as HTMLInputElement).value === "") io.escape(); else setText(""); }}>
        <Field kind="text" saves="enter" label="IP address" placeholder="192.168.1.50" value="" refuse={addressRefused} onText={(address) => io.add([address])} />
        <Button label="Add" reasons={[NOT_COMPLETE]} {...(addressRefused(text()) === undefined ? {} : { off: NOT_COMPLETE })} onPress={() => void io.add([text().trim()])} />
      </div>
      <FoundAddresses onPick={({ key }) => void io.add([key])} />
    </>
  );
}

const ledsText = ({ last, all }: NonNullable<OutputNow["leds"]>) => `${last === 0 ? "none" : `1 to ${last}`}${all === null ? "" : ` of ${all}`}`;
function Output(props: { key: string; of: OutputNow }) {
  const { io, part } = useFabric();
  const { framesOf } = part(createEngineDesk);
  // The details keep the last output while its row goes.
  const now = createMemo<OutputNow>((was) => io.output() ?? was, props.of);
  const sent = io.createSent(() => props.key);
  const runs = createMemo(() => { let from = 0; return (sent()?.universes ?? []).map(([universe, count]) => { const run = { universe, from, count }; from += count; return run; }); });
  const tooFew = () => { const leds = now().leds; return leds && leds.all !== null && leds.last > leds.all ? leds : undefined; };
  const isArtNet = () => now().network?.type === "Art-Net";
  const facts = (): readonly Fact[] => [
    ["State", now().state],
    ...(now().serial ? [["Serial number", now().serial ?? ""] as const] : []),
    ...(now().maker ? [["Manufacturer", now().maker ?? ""] as const] : []),
    ...(now().size ? [["Device", `${now().size!.form}, ${now().size!.size}, ${now().size!.colours}`] as const] : []),
    ...(now().otherPanel ? [["Panel", now().otherPanel!.panel] as const] : []),
    ["Universes", runsOf(now().universes).join(", ") || "none"],
    ...(now().leds === undefined ? [] : [["LEDs in use", ledsText(now().leds!)] as const]),
    ["Frame rate", String(framesOf(now().number) ?? "Not known")],
    ["Rate setting", now().rate ?? "None"],
    ...(now().failed > 0 ? [["Lost frames", String(now().failed)] as const] : []),
  ];
  return (
    <>
      <h3>{now().name}</h3>
      <Show when={now().id !== undefined}>
        <div data-goal="device name"><Field kind="text" saves="enter or leave" label="Name" value={now().name} refuse={(text) => (text.trim() === "" ? "Type a name" : nameFault(text))} onText={(name) => io.nameOutput(now().key, name)} /></div>
      </Show>
      <Show when={now().network} fallback={<Facts of={[[["Universes", "1"]]]} />}>
        {(network) => (
          <>
            <Field kind="text" saves="enter or leave" label="IP address" value={network().address} refuse={addressRefused} onText={(address) => io.change(now().key, { address })} />
            <Show when={now().lamp === "warn" || now().lamp === "danger"}><FoundAddresses onPick={({ to }) => void io.change(now().key, to)} /></Show>
            <Picker kind="segments" label="Type" options={named(TYPES)} picked={network().type} onPick={(word) => { const type = TYPES.find((each) => each === word); if (type && type !== network().type) void io.change(now().key, { type }); }} />
            <Show when={network().type === "DDP"} fallback={<Field kind="text" saves="enter or leave" label="First Art-Net universe" value={String(network().first)} refuse={firstRefused} onText={(first) => io.change(now().key, { first: readNumber(first)! })} />}>
              <Picker kind="segments" label="Pixels" options={named(Object.values(COLOURS))} picked={COLOURS[network().color]} onPick={(word) => { const color: Color = word === COLOURS.Rgb ? "Rgb" : "Rgbw"; if (color !== network().color) void io.change(now().key, { color }); }} />
            </Show>
          </>
        )}
      </Show>
      <Facts of={[facts()]} />
      <Show when={now().offersPanel}><Button label="Add panel" onPress={() => io.addPanel(now().key)} /></Show>
      <Show when={now().otherPanel}>{(other) => <Button label={`Set panel to ${other().device}`} onPress={() => io.addPanel(now().key)} />}</Show>
      <Show when={now().noLed}>{(facts) => <Facts of={[facts()]} />}</Show>
      <Show when={tooFew()}>{(leds) => <Notice thing={`LEDs: ${leds().all}`} wrong="too few" facts={[["Correct", "Close gaps in Patch, or fewer universes"]]} />}</Show>
      <Show when={now().network && now().lamp === "warn" && now().rate}>
        <Show when={now().universes.length > 0} fallback={<Facts of={[[["Check", "address, type, cable"]]]} />}><Notice thing="Device" wrong="no answer" facts={[["Check", "address, type, cable"]]} /></Show>
      </Show>
      <Show when={now().universes.length > 0 && runs().length > 0}>
        <table class="f-table w-goes">
          <thead><tr><th>Universe</th><th>{isArtNet() ? "Art-Net universe" : now().network ? "Channels on the LED controller" : "Channels"}</th></tr></thead>
          <tbody><Index each={runs()}>{(run, at) => <tr><td>{run().universe}</td><td>{isArtNet() ? now().network!.first + at : `${run().from + 1} to ${run().from + run().count}`}</td></tr>}</Index></tbody>
        </table>
        <Show when={now().network && runs().some(({ count }) => count < UNIVERSE)}><p>Free channels at universe end: not sent</p></Show>
        <Index each={runs().slice(0, 6)}>{(run) => <div class="w-values"><b>DMX values sent in universe {run().universe}</b><Bars label={`DMX values sent in universe ${run().universe}`} levels={sent()!.bytes.slice(run().from, run().from + run().count)} /></div>}</Index>
      </Show>
    </>
  );
}

const NO_OUTPUT = "no output";
function Universes() {
  const { all, io } = useFabric();
  const list = createMemo(() => [...io.universes()].sort((a, b) => a - b));
  const fixtures = (universe: number) => all("Fixture").filter(({ runs }) => universesOfRuns(runs).includes(universe)).length;
  /** An output with its address, because 2 network outputs have the same name. */
  const wordsOf = ({ name, network }: OutputNow) => (network ? `${name}, ${network.address}` : name);
  const outputs = (universe: number) => io.outputs().filter(({ universes }) => universes.includes(universe));
  const picked = (universe: number) => outputs(universe).map(wordsOf).join(", ") || NO_OUTPUT;
  const pick = (universe: number, name: string) => { if (name !== picked(universe)) io.send(universe, io.outputs().find((output) => wordsOf(output) === name)?.key); };
  return (
    <>
      <h3>{io.what()}</h3>
      <Show when={list().length === 1 ? list()[0] : undefined} keyed fallback={
        <table class="f-table w-goes">
          <thead><tr><th>Universe</th><th>Fixtures</th><th>Output</th></tr></thead>
          <tbody><For each={list()}>{(universe) => <tr><td>{universe}</td><td>{fixtures(universe)}</td><td>{picked(universe)}</td></tr>}</For></tbody>
        </table>
      }>
        {(universe) => (
          <>
            <Picker kind="list" label="Output" options={named([NO_OUTPUT, ...io.outputs().map(wordsOf)])} picked={picked(universe)} onPick={(name) => pick(universe, name)} />
            <Facts of={[[["Fixtures", String(fixtures(universe))]]]} />
          </>
        )}
      </Show>
      <For each={list().slice(0, 6)}>{(universe) => <div class="w-values"><b>Live values of universe {universe}</b><Bars label={`Live values of universe ${universe}`} levels={io.levels(universe)} /></div>}</For>
    </>
  );
}

/** The tempo and the beat that the desk uses while this input gives them, else what gives them. */
const beatOf = ({ clock, tempo }: ReturnType<typeof useFabric>["io"], source: "Audio" | "VirtualDJ") => {
  const now = clock();
  if (now?.from !== source) return [["Tempo", `From ${now?.from === "Audio" ? "the audio input" : now?.from === "VirtualDJ" ? "VirtualDJ" : now?.from === "Song" ? "the song" : "Tap"}`] as const];
  return now.bpm_state === "NoBeat" ? [["Beat", "No beat"] as const] : [["Tempo", tempo()] as const, ["Beat", `${(((Math.floor(now.beat) % 4) + 4) % 4) + 1} of 4`] as const];
};

/** The programs and players that can send the song on a deck. The desk reads only the first one. */
const DECK_PROGRAMS = [{ name: "VirtualDJ" }, { name: "Rekordbox", off: "Not available" }, { name: "Players on the network", off: "Not available" }];

/** Puts `text` on the clipboard. A window with no clipboard of its own copies the selected text of a field. */
async function copied(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the field below */ }
  const field = document.body.appendChild(Object.assign(document.createElement("textarea"), { value: text }));
  field.select();
  const done = document.execCommand("copy");
  field.remove();
  return done;
}

/** The 2 options of VirtualDJ that connect it to this desk. */
function ConnectVirtualDj(props: { port: number }) {
  const { say } = useFabric();
  const address = () => `127.0.0.1:${props.port}`;
  return (
    <>
      <p>VirtualDJ options</p>
      <dl class="w-options" aria-label="Options of VirtualDJ">
        <dt>os2l</dt><dd>Yes</dd>
        <dt>os2lDirectIp</dt><dd>{address()}<Button label="Copy" says={`Copy ${address()}`} onPress={() => void copied(address()).then((done) => say(done ? `Copied ${address()}` : "Not copied: type it in VirtualDJ"))} /></dd>
      </dl>
    </>
  );
}

function VirtualDj() {
  const { io } = useFabric();
  const rows = calm(createMemo((): readonly Fact[] => [
    ...(io.decks() ?? []).flatMap((deck, at) => (deck.loaded ? [[`Deck ${at + 1}`, `${deck.title ?? "Untitled"}${deck.playing ? "" : ", stopped"}`] as const, ...(deck.bpm === null ? [] : [[`Tempo of deck ${at + 1}`, `${deck.bpm.toFixed(1)} BPM`] as const])] : [[`Deck ${at + 1}`, "Empty"] as const])),
    ...beatOf(io, "VirtualDJ"),
  ]));
  return (
    <>
      <h3>VirtualDJ</h3>
      <Show when={io.decks()} fallback={<><p>VirtualDJ: not connected</p><Show when={io.virtualDjPort()}>{(port) => <ConnectVirtualDj port={port()} />}</Show></>}><Facts of={[rows()]} /></Show>
      <Picker kind="list" label="Deck program" options={DECK_PROGRAMS} picked="VirtualDJ" onPick={() => {}} />
      <Facts of={[[["Start song show", "PERFORM in the Timeline"]]]} />
    </>
  );
}

function Audio() {
  const { io } = useFabric();
  const facts = calm(createMemo((): readonly Fact[] => [["State", io.sound().says], ...(io.audio()?.state === "Sound" ? [["Sound level", `${io.soundLevel()} dB`] as const] : []), ...beatOf(io, "Audio")]));
  return (
    <>
      <h3>Audio input</h3>
      <AudioInput />
      <Facts of={[facts()]} />
    </>
  );
}

const NONE = "No mapping";
/** The functions of a control that need no more choice, and those with one. */
const FUNCTIONS = { stack: "Cue stack", page: "Page", layout: "Screen", cell: "Button of a page", tap: "Tap", master: "Grand Master", level: "Fader of a cue stack", group: "Group master", select: "Group", ...FUNCTION_NAMES, none: "No function" } as const;
type Kind = keyof typeof FUNCTIONS;
/** What a control does with no mapping, when its profile gives it no function. */
const WITH_NONE = { Pad: "button at this position", Fader: "first fader of this column", Key: "", Knob: "", Any: "", Shift: "" } as const;
const DEEDS = Object.keys(FUNCTION_NAMES) as (keyof typeof FUNCTION_NAMES)[];
const isDeed = (kind: string): kind is keyof typeof FUNCTION_NAMES => kind in FUNCTION_NAMES;
const FOR_BUTTON: readonly Kind[] = ["stack", "select", ...DEEDS, "tap", "page", "cell", "layout", "none"];
const FOR_FADER: readonly Kind[] = ["master", "stack", "group", "none"];
function kindOf(action: MappingAction | undefined): Kind | undefined {
  if (action === undefined) return undefined;
  if (action === "Blackout") return action;
  if (action === "TapTempo") return "tap";
  if (action === "Nothing") return "none";
  if ("Do" in action) return typeof action.Do === "string" ? action.Do : "select";
  if ("Stack" in action) return "stack";
  if ("Page" in action) return "page";
  if ("Layout" in action) return "layout";
  if ("Cell" in action) return "cell";
  if (isLevel(action) && "Level" in action) return action.Level === "GrandMaster" ? "master" : "Stack" in action.Level ? "stack" : "group";
  return undefined;
}
/** The function of the selected control. A change goes to the show at once. */
function Function(props: { control: Control }) {
  const { io, layouts } = useInside();
  const isFader = () => slides(props.control);
  /** A controller change of Generic MIDI can be a button or a fader: the function that he selects decides it. */
  const isAny = () => props.control.kind === "Any";
  const now = createMemo(() => io.mappings().find(({ control, shift }) => control === props.control.name && shift === io.shift()));
  const learn = (action: MappingAction | undefined) => io.learn(props.control.name, action);
  const ofStack = (stack: number): MappingAction => (isFader() ? { Level: { Stack: { stack } } } : { Stack: { stack } });
  /** The first choice of each function. With none, the show has nothing for it yet. */
  const first = (kind: Kind): MappingAction | undefined => {
    const [stack] = io.stacks();
    if (isDeed(kind)) return actionOf({ Do: kind });
    const [all] = io.groups();
    switch (kind) {
      case "none": return "Nothing";
      case "select": return all === undefined ? undefined : { Do: { Group: { group: all } } };
      case "stack": return stack && ofStack(stack.stack);
      case "level": return stack && { Level: { Stack: { stack: stack.stack } } };
      case "page": return { Page: { page: 1 } };
      case "cell": return { Cell: { page: 1, cell: [1, 1] } };
      case "layout": return { Layout: { name: layouts.textOf(layouts.list()[0]!) } };
      case "tap": return "TapTempo";
      case "master": return { Level: "GrandMaster" };
      case "group": return all === undefined ? undefined : { Level: { GroupMaster: { group: all } } };
    }
  };
  const kind = () => { const found = kindOf(now()?.action); return found === "stack" && isAny() && isLevel(now()!.action) ? "level" : found; };
  const OFF: Partial<Record<Kind, string>> = { stack: "Cue stacks: none", level: "Cue stacks: none", select: "Groups: none", group: "Groups: none" };
  const kinds = () => (isAny() ? [...FOR_BUTTON.slice(0, -1), "master", "level", "group", "none"] as const : isFader() ? FOR_FADER : FOR_BUTTON).map((kind) => ({ kind, name: FUNCTIONS[kind], ...(first(kind) === undefined ? { off: OFF[kind]! } : {}) }));
  const pick = (name: string) => {
    if (name === (kind() ? FUNCTIONS[kind()!] : NONE)) return;
    const next = kinds().find((each) => each.name === name)?.kind;
    learn(next && first(next));
  };
  // 2 cue stacks can have 1 name, so the number stands before it.
  const nameOf = ({ stack, name }: { stack: number; name: string }) => `${stack}. ${name}`;
  const stackNow = () => { const action = now()?.action; const id = typeof action !== "object" ? undefined : "Stack" in action ? action.Stack.stack : "Level" in action && typeof action.Level === "object" && "Stack" in action.Level ? action.Level.Stack.stack : undefined; const found = io.stacks().find(({ stack }) => stack === id); return found ? nameOf(found) : ""; };
  const withNone = (): readonly Fact[] => {
    if (props.control.first) return [["Default", props.control.first]];
    const [text, does] = [WITH_NONE[props.control.kind], io.doesOf(props.control, io.shift())];
    return text === "" ? [] : [["Default", `${text}${does ? `, now ${does}` : ""}`]];
  };
  const place = () => { const action = now()?.action; return typeof action === "object" && "Cell" in action ? [action.Cell.page, ...action.Cell.cell].join(", ") : ""; };
  const isPlace = (text: string) => (/^\s*[1-9]\d*\s*,\s*[1-9]\d*\s*,\s*[1-9]\d*\s*$/.test(text) ? undefined : "Example 1, 2, 4: page 1, column 2, row 4");
  return (
    <section class="w-learn" aria-label={props.control.name}>
      <h4>{io.shift() ? "Shift and " : ""}{props.control.name}</h4>
      <Picker kind="list" label="Function" options={[{ name: NONE }, ...kinds()]} picked={kind() ? FUNCTIONS[kind()!] : (now()?.does ?? NONE)} onPick={pick} />
      <Show when={kind() === "stack" || kind() === "level"}><Picker kind="list" label="Cue stack" options={named(io.stacks().map(nameOf))} picked={stackNow()} onPick={(name) => { const found = io.stacks().find((each) => nameOf(each) === name); if (found) learn(kind() === "level" ? { Level: { Stack: { stack: found.stack } } } : ofStack(found.stack)); }} /></Show>
      <Show when={kind() === "select"}><Picker kind="list" label="Group" options={named(io.groups())} picked={now()!.does} onPick={(group) => learn({ Do: { Group: { group } } })} /></Show>
      <Show when={kind() === "group"}><Picker kind="list" label="Group" options={named(io.groups())} picked={now()!.does.replace(/^Group master of /, "")} onPick={(group) => learn({ Level: { GroupMaster: { group } } })} /></Show>
      <Show when={kind() === "page"}><Picker kind="list" label="Page" options={named(io.pages())} picked={now()!.does} onPick={(name) => learn({ Page: { page: io.pages().indexOf(name) + 1 } })} /></Show>
      <Show when={kind() === "layout"}><Picker kind="list" label="Screen" options={named(layouts.list().map(({ name }) => name))} picked={now()!.does} onPick={(name) => learn({ Layout: { name: layouts.textOf(layouts.list().find((each) => each.name === name)!) } })} /></Show>
      <Show when={kind() === "cell"}><Field kind="text" saves="enter or leave" label="Page, column, row" value={place()} refuse={isPlace} onText={(text) => { const [page, column, row] = text.split(",").map(Number); learn({ Cell: { page: page!, cell: [column!, row!] } }); }} /></Show>
      <Facts of={[[...(now() ? [] : withNone()), ["Sends", props.control.sends]]]} />
      <Show when={io.waitOf(io.controller()?.input, props.control.name)}>{(text) => <p>{text()}</p>}</Show>
    </section>
  );
}

/** The MIDI controller: the function of the selected control, its mappings and its messages. */
function ControllerDetails() {
  const desk = useFabric();
  const { io, isOpen } = desk;
  const { isIgnored, setIgnored } = desk.part(createEngineDesk);
  const name = () => io.controller()?.name ?? "";
  const control = createMemo(() => io.controls().find(({ name }) => name === io.control()));
  /** The port that it has, and the ones that nothing uses. 2 controllers of the same kind have ports with the same name, so then each port has the name of its controller. */
  const ports = createMemo(() => {
    const all = [io.controller(), ...io.foundControllers()].flatMap((device) => (device?.port ? [{ port: device.port, of: device.name }] : []));
    return all.map(({ port, of }) => ({ port, name: all.filter((each) => each.port.name === port.name).length > 1 ? of : port.name }));
  });
  const portNow = () => { const now = io.controller()?.port; return ports().find(({ port }) => port.name === now?.name && port.id === now.id)?.name ?? ""; };
  const OPEN_PAGE = "Same page as the window";
  const always = (page: string) => `${page} only`;
  const pageNow = () => { const at = io.pageIds().indexOf(io.controller()?.page ?? -1); return at < 0 ? OPEN_PAGE : always(io.pages()[at]!); };
  const hasShift = () => io.controls().some(({ kind }) => kind === "Shift");
  const Remove = (props: { of: MappingNow }) => <Button glyph="×" label={`Remove the mapping of ${props.of.shift ? "Shift and " : ""}${props.of.control}`} onPress={() => io.learn(props.of.control, undefined, props.of.shift)} />;
  const press = (name: string, shift: boolean) => { io.setShift(shift); io.chooseControl(name); };
  const Row = (props: { control: string | undefined; shift?: boolean; children: JSX.Element }) => <tr aria-selected={props.control !== undefined && io.control() === props.control && (props.shift ?? io.shift()) === io.shift()} onPointerDown={(event) => { if (props.control !== undefined && !(event.target as Element).closest("button")) press(props.control, props.shift ?? io.shift()); }}>{props.children}</tr>;
  return (
    <>
      <h3>{io.controller()?.name}</h3>
      <div data-goal="device name"><Field kind="text" saves="enter or leave" label="Name" value={io.controller()?.name ?? ""} refuse={(text) => (text.trim() === "" ? "Type a name" : nameFault(text))} onText={(name) => io.setController({ name })} /></div>
      <Picker kind="list" label="Port" options={named(ports().map(({ name }) => name))} picked={portNow()} onPick={(name) => { const found = ports().find((each) => each.name === name); if (found) io.setController({ port: found.port }); }} />
      <ProfileChoice />
      <Show when={!io.isPlugged()}><p><b>Not connected</b></p></Show>
      <Show when={io.decks()}><Notice thing="Also used by" wrong="VirtualDJ" facts={[["In VirtualDJ", "Settings, Controllers, Edit Mapping, Ignore"]]}><Button label="I set Ignore" kind="toggle" state={isIgnored(name()) ? "on" : "off"} onPress={() => setIgnored(name(), !isIgnored(name()))} /></Notice></Show>
      <Show when={control() && control()!.kind !== "Shift" ? control() : undefined} fallback={<p>Select a control: press it, or click it in the drawing</p>}>{(at) => <Function control={at()} />}</Show>
      <div class="w-pair">
        <Show when={hasShift()}><Picker kind="segments" label="Shift" options={named(["Off", "On"])} picked={io.shift() ? "On" : "Off"} onPick={(name) => io.setShift(name === "On")} /></Show>
        <Button label="Map controls" kind="toggle" state={isOpen("controller") ? "on" : "off"} onPress={() => mapControls(desk)} />
      </div>
      <Picker kind="list" label="Page" options={named([OPEN_PAGE, ...io.pages().map(always)])} picked={pageNow()} onPick={(name) => io.setController({ page: io.pageIds()[io.pages().findIndex((page) => always(page) === name)] ?? null })} />
      <p>In Programmer: sets values</p>
      <Show when={io.isPlugged()}>
        <div class="w-pair">
          <Picker kind="segments" label="Functions" options={named(["On", "Off"])} picked={io.test().functions_off ? "Off" : "On"} onPick={(name) => io.setTest({ functions_off: name === "Off" })} />
          <Picker kind="segments" label="MIDI controller LEDs" options={named(["Page", "Test"])} picked={io.test().leds ? "Test" : "Page"} onPick={(name) => io.setTest({ leds: name === "Test" })} />
        </div>
        <div class="w-tested">
          <span>Controls tested <b>{io.controller()?.profile === "Generic MIDI" ? io.heard.arrived().size : `${io.heard.arrived().size} of ${io.controls().length}`}</b></span>
          <Button label="Clear" off={io.heard.arrived().size === 0 ? { by: "" } : undefined} onPress={io.heard.clear} />
        </div>
      </Show>
      <Show when={io.mappings().length > 0}>
        <table class="f-table" aria-label="Your mappings">
          <thead><tr><th>Your mappings</th><th>Function</th><th style={{ width: "2.25rem" }} /></tr></thead>
          <tbody><For each={io.mappings()}>{(each) => <Row control={each.control} shift={each.shift}><td>{each.shift ? "Shift and " : ""}{each.control}</td><td>{each.does}</td><td><Remove of={each} /></td></Row>}</For></tbody>
        </table>
      </Show>
      <MessageTable />
    </>
  );
}
