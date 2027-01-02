// The state of the layout Engine and of Doctor: the list of what is wrong, which part is selected, and what each part of the map says now. The Engine map, Doctor and the dock read the same list, so an error has the same name and the same colour in all of them.
import { createMemo, createSignal, onCleanup } from "solid-js";
import type { Engine, LogSetting } from "../engine";
import { doesOf, factOf, headOf, listOf, measureName, measureText, reachOf, samePart, shortened, timeText, titleOfAll, wayOf, type Incident, type Part } from "../incidents";
import type { Fact } from "../kit/Facts.tsx";
import { ABOUT, MAP_PARTS, PLACE_OF, type EnginePart, type MapPart } from "./engine-map";
import { grouped } from "./grouped";
import { createKept } from "./kept";
import { createLit } from "./lit";
import type { Fabric } from "./store";
import { universesText } from "./things";
import type { InputId } from "./today-io";
import { createEngineNow, type Press } from "./today-engine";

/** `danger`: a light has an error. `warn`: the show has one, or the operator did it himself. */
export type Lamp = "danger" | "warn";
export interface RigError {
  key: string;
  at: MapPart;
  lamp: Lamp;
  /** The thing, and what is wrong with it. */
  thing: string;
  wrong: string;
  /** Both in 1 line, for the dock, the Engine map and the action of the dock. */
  name: string;
  /** What it does to the light, and what to check. */
  facts: readonly Fact[];
  /** Several things with the same facts, 1 row for each: the parts that need the most time. */
  rows?: readonly (readonly Fact[])[];
  /** What the button says, and what it does. It names what it opens. `repairs`: it changes the show or the light, and shows no place. */
  button: string;
  press: () => void;
  repairs?: true;
  /** Its place is the Engine map, so Engine details needs no button for it. */
  inMap?: true;
}
/** What a part of the map says: its main number with the unit, and a second line. */
export interface Says { main: string; unit: string; more: string }
/** A row of the session log. `took`: how long the press needed to the light. */
export interface Story { key: string; at: number; text: string; took: string; place: MapPart; lamp?: Lamp }

/** The presses whose name is a verb. */
const VERBS = new Set(["Start", "Stop", "Go", "Back", "Play", "Pause"]);
const INPUTS: Partial<Record<Part["kind"], InputId>> = { controller: "controller", virtualdj: "virtualdj", audio: "audio" };
/** A script that misses more frames than this in 1 second is too slow: the eye sees it. */
const FEW_MISSED = 2;
/** Below this Grand Master, in percent, the light is almost off. */
const LOW_MASTER = 10;
/** Above this load, in percent of an engine frame, the computer is too slow. The incident "High load" of the engine has the same limit. */
const TOO_SLOW = 70;
/** Nobody sees that DMX values are late by less than this. */
const LATE_MS = 1;
/** A fader or a drag sends many presses in a row. The session log has 1 row for them. */
const DRAGS = new Set(["Fader", "Grand Master", "Group master", "Programmer", "Priority level", "BPM range", "Beat offset"]);
/** Each part of the map keeps its main number for so long, 1 time in a second. */
const KEPT_MS = 300_000;
const SECOND_MS = 1000;
type Values = readonly (readonly [at: number, value: number])[];
/** The values of a number over time. `span`: the time that the graph shows. */
export interface Graph { name: string; values: Values; span: number; text: (value: number | null) => string }
const countText = (value: number | null) => (value === null ? "none" : Math.round(value).toLocaleString("en"));
const msText = (value: number | null) => (value === null ? "none" : timeText(value));
/** The number of each part of the map that its graph shows. */
const GRAPHS: Record<MapPart, Pick<Graph, "name" | "text">> = {
  widgets: { name: "Pictures of the rig in 1 second", text: countText },
  fabric: { name: "Time to draw", text: msText },
  controls: { name: "Messages in 1 second", text: countText },
  desk: { name: "Commands in 1 second", text: countText },
  show: { name: "Fixtures", text: countText },
  values: { name: "Fixtures in the Programmer", text: countText },
  preview: { name: "Time for all previews", text: msText },
  light: { name: "Time for 1 frame", text: msText },
  output: { name: "Load", text: (value) => measureText("load", value) },
  devices: { name: "Frames in 1 second, all outputs", text: countText },
};
const shown = (name: string) => `Show ${name}`;
/** 2 or more cue stacks control the same fixture. The operator started them himself. */
const isShared = ({ cause }: Incident) => cause.length > 1 && cause.every(({ kind }) => kind === "cuestack");
const lampOf = (incident: Incident): Lamp => (incident.reaches === "light" && !isShared(incident) ? "danger" : "warn");
const rigError = (error: Omit<RigError, "name">): RigError => ({ ...error, name: `${error.thing}: ${error.wrong}` });
/** "16.7 ms" as the number and the unit. */
const split = (ms: number | null | undefined, unit: string): Pick<Says, "main" | "unit"> => {
  if (ms === null || ms === undefined) return { main: "–", unit };
  const [main = "", of = ""] = timeText(ms).split(" ");
  return { main, unit: `${of} ${unit}` };
};

export function createEngineDesk(engine: Engine, desk: Fabric) {
  const { io } = desk;
  const [looks, setLooks] = createSignal(0);
  const [selected, setSelected] = createSignal<MapPart>();
  const [picked, setPicked] = createSignal<Part>();
  const isLooked = createMemo(() => looks() > 0);
  /** The name of each output as I/O shows it, with its address when 2 outputs have the same name. A removed output stays here, because the session log still names it. */
  const outputNames = createMemo<ReadonlyMap<number, string>>((was) => new Map([...was, ...io.outputs().flatMap(({ name, network, number }, _, all) => (number === undefined ? [] : [[number, network && all.filter((each) => each.name === name).length > 1 ? `${name} ${network.address}` : name] as const]))]), new Map());
  const outputNamed = (output: number) => outputNames().get(output) ?? `Output ${output}`;
  const now = createEngineNow(engine, () => (isLooked() ? curved() : undefined), outputNamed);
  const { nameOf } = now;

  /** Shows a part in the Engine map and in Engine details. */
  const show = (at: MapPart, part?: Part) => { setSelected(at); setPicked(part); };
  const showOutput = (key: string) => { desk.goTo("connections"); io.choose({ is: "output", key }); };
  const open = createMemo(() => now.incidents().filter((incident) => incident.open));

  /** What waits at an output: it has a universe, and its device does not get the frames. */
  const outputErrors = createMemo(() => io.outputs().flatMap(({ key, lamp, number, name, state, universes }): (RigError & { output: number | undefined })[] => {
    if (universes.length === 0 || (lamp !== "danger" && lamp !== "warn") || state === "Connecting") return [];
    const incident = open().find(({ cause }) => cause.some((part) => part.kind === "output" && part.number === number));
    const reach: readonly Fact[] = incident ? reachOf(incident, nameOf) : [["Can be dark", universesText(universes)]];
    const called = number === undefined ? name : outputNamed(number);
    return [{ output: number, ...rigError({ key: `output ${key}`, at: "devices", lamp, thing: called, wrong: state, facts: [...reach, ["Check", "power, cable, address"]], button: shown(called), press: () => showOutput(key) }) }];
  }));
  /** The universes that the outputs send. Before the first output, he did not start with the outputs yet: then it is `undefined`, and nothing is an error. */
  const sentUniverses = createMemo(() => { const sent = new Set(io.outputs().flatMap(({ universes }) => universes)); return sent.size > 0 ? sent : undefined; });
  /** The universes of these fixtures that no output sends, and what these fixtures get: no DMX. Left out: each patched fixture. */
  const unsentOf = (fixtures?: ReadonlySet<number>) => {
    const sent = new Set(io.outputs().flatMap(({ universes }) => universes));
    const without = now.patched().filter(({ id }) => !fixtures || fixtures.has(id))
      .flatMap(({ name, universes }) => universes.map((universe) => ({ universe, name }))).filter(({ universe }) => !sent.has(universe));
    if (without.length === 0) return undefined;
    const names = [...new Set(without.map(({ name }) => name))];
    return {
      fixtures: listOf(shortened(names, 3)),
      universes: [...new Set(without.map(({ universe }) => universe))].sort((a, b) => a - b),
    };
  };
  const universeErrors = createMemo(() => {
    const unsent = sentUniverses() && unsentOf();
    if (!unsent) return [];
    const { universes, fixtures } = unsent;
    const words = universesText(universes);
    return [rigError({ key: "universes", at: "devices", lamp: "warn", thing: words.replace(/^u/, "U"), wrong: "no output", facts: [["No DMX", fixtures]], button: shown(words), press: () => { desk.goTo("connections"); io.reach(universes[0]!, desk.live().universes); } })];
  });
  const inputErrors = createMemo(() => now.needs().flatMap(({ part, connected }): RigError[] => {
    const id = INPUTS[part.kind];
    if (connected || id === undefined) return [];
    return [rigError({ key: `input ${id}`, at: "controls", lamp: "warn", thing: nameOf(part), wrong: "not connected", facts: id === "controller" ? [["Check", "USB cable"]] : [], button: shown(nameOf(part)), press: () => { desk.goTo("inputs"); io.choose({ is: "input", id }); } })];
  }));
  /** A test hides the show, so it comes first. */
  const testErrors = createMemo((): RigError[] => {
    const tested = io.controllers().filter(({ test }) => test.functions_off || test.leds).map(({ name }) => name);
    const { found, names, toggle } = desk.part(createLit);
    const finds = found().length > 0 ? [rigError({ key: "find", at: "output", lamp: "warn", thing: "Find", wrong: "on", facts: [["Blinking white", names()]], button: "Stop Find", press: () => toggle([]), repairs: true })] : [];
    return tested.length > 0 ? [...finds, rigError({ key: "test", at: "controls", lamp: "warn", thing: tested.join(", "), wrong: "test mode", facts: [io.controllers().some(({ test }) => test.functions_off) ? ["Controls", "off for the show"] : ["LEDs", "test colours"]], button: "End the test", press: () => desk.act("Stop all"), repairs: true })] : finds;
  });
  const ownErrors = createMemo((): RigError[] => {
    const live = desk.live();
    return [
      ...(live.blackout ? [rigError({ key: "blackout", at: "output", lamp: "warn", thing: "Blackout", wrong: "on", facts: [], button: "End Blackout", press: () => desk.act("Blackout"), repairs: true })] : []),
      ...(live.master < LOW_MASTER ? [rigError({ key: "master", at: "output", lamp: "warn", thing: "Grand Master", wrong: `${live.master}%`, facts: [], button: "Set it to 100%", press: () => desk.act("Grand Master", 100), repairs: true })] : []),
      ...(now.isStored() ? [] : [rigError({ key: "file", at: "show", lamp: "warn", thing: "Show file", wrong: "cannot write", facts: [["Changes", "not saved"]], button: "Retry save", press: () => void now.retrySave().then(desk.say), repairs: true })]),
    ];
  });
  /** A pixel panel with another size or other colours than the device of its output. */
  const panelErrors = createMemo(() => io.outputs().flatMap(({ key, number, name, otherPanel }): RigError[] => {
    if (!otherPanel) return [];
    const { panel, device } = otherPanel;
    return [rigError({ key: `panel ${key}`, at: "devices", lamp: "warn", thing: number === undefined ? name : outputNamed(number), wrong: "panel does not fit", facts: [["Panel", panel], ["Device", device]], button: `Set panel to ${device}`, press: () => io.addPanel(key), repairs: true })];
  }));
  /** A script that does not answer, that has an error, or that is too slow. */
  const scriptErrors = createMemo(() => [...new Map(now.scripts().flatMap(({ file, name, preview, stack, missed, answers, error }): RigError[] => {
    if (answers && error === undefined && missed <= FEW_MISSED) return [];
    const at = preview ? "preview" as const : "light" as const;
    const [waiting, place] = [now.waitingScripts(), { at, button: shown(ABOUT[at].name), press: () => { desk.goTo("engine"); show(at); }, inMap: true as const }];
    // 1 cause for all of them, so 1 error
    if (answers && error === undefined && waiting > 0) return [rigError({ key: "scripts wait", lamp: "warn", thing: "FX scripts", wrong: `${waiting.toLocaleString("en")} ${waiting === 1 ? "waits" : "wait"}`, facts: [["FX", "not smooth"], ["Correct", "play fewer FX"]], ...place })];
    const used: Fact[] = preview ? [["Used by", "preview only"]] : [...(stack === null ? [] : [["Used by", factOf([{ kind: "cuestack", number: stack }], nameOf)] as const]), ["FX", answers && error === undefined ? "not smooth" : "does not move"]];
    const [wrong, why]: [string, Fact[]] = !answers ? ["no answer for 1 s", [["Correct", "another script"]]]
      : error !== undefined ? ["error", [["Message", error]]]
      : ["too slow", [["Missed frames", `${missed} in 1 second`], ["Correct", "fewer pixels, or another script"]]];
    return [rigError({ key: `script ${at} ${file} ${stack}`, lamp: preview || (answers && error === undefined) ? "warn" : "danger", thing: name, wrong, facts: [...used, ...why], ...place })];
  }).map((error) => [error.key, error])).values()]);
  const valueOf = (kind: Part["kind"]) => now.parts().find((each) => each.kind === kind)?.value;
  /** The parts that need the most time in a frame, the slowest first. */
  const slowest = () => now.parts().filter(({ kind, runs }) => runs && (kind === "cuestack" || kind === "fx" || kind === "song")).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  /** How late the last DMX values went out: the output with the longest time. */
  const lateNow = () => now.parts().reduce<number | undefined>((most, { kind, value }) => (kind === "output" && value !== null ? Math.max(most ?? 0, value) : most), undefined);
  /** Whether the computer has enough power for the show. "busy": the engine needs little time, but it starts its frames late, because other programs use the computer. */
  const power = (): "enough" | "slow" | "busy" => ((valueOf("frame") ?? 0) > TOO_SLOW ? "slow" : open().some(({ cause }) => cause.some(({ kind }) => kind === "engine")) ? "busy" : "enough");
  /** How late the light is because of the load, and why. */
  const loadFacts = (): Pick<RigError, "facts" | "rows"> => {
    const [late, stacks] = [lateNow(), slowest().filter(({ kind }) => kind === "cuestack").length];
    const lateFact: Fact[] = late === undefined ? [] : [["DMX values late", late < LATE_MS ? "0 ms" : timeText(late)]];
    if (power() === "busy") return { facts: [...lateFact, ["Computer", "busy with other programs"], ["Correct", "close programs that you do not need"]] };
    return { facts: [...lateFact, ...(stacks > 1 ? [["Cue stacks that play", stacks.toLocaleString("en")] as const] : [])], rows: slowest().slice(0, 3).map((one): Fact[] => [["Most time", factOf([one], nameOf)], ["Time", timeText(one.value ?? 0)]]) };
  };
  /** 2 or more cue stacks control the same fixtures: the thing is the fixtures. */
  const sharedHead = (incident: Incident): Pick<RigError, "thing" | "wrong" | "facts"> => ({ thing: "Same fixtures", wrong: headOf(incident, nameOf).thing, facts: [["Cue stacks", listOf(incident.cause.map(nameOf))], ["Correct", "stop 1 cue stack"]] });
  /** An incident that no other error of the list names. */
  const others = createMemo(() => {
    const outputs = new Set(outputErrors().map(({ output }) => output));
    const isNamed = ({ cause }: Incident) => cause.some(({ kind, number }) => (kind === "output" && outputs.has(number)) || (INPUTS[kind] !== undefined && now.needs().some(({ part, connected }) => part.kind === kind && !connected)));
    return open().filter((incident) => !isNamed(incident)).map((incident) => {
      const [cause] = incident.cause;
      const at = cause ? PLACE_OF[cause.kind] : "output";
      const output = cause?.kind === "output" ? io.outputs().find(({ number }) => number === cause.number) : undefined;
      const place = output ? { button: shown(outputNamed(cause!.number)), press: () => showOutput(output.key) } : { button: shown(ABOUT[at].name), press: () => { desk.goTo("engine"); show(at, cause); }, inMap: true as const };
      const told = cause?.kind === "frame" || cause?.kind === "engine" ? { ...headOf(incident, nameOf), ...loadFacts() } : isShared(incident) ? sharedHead(incident) : { ...headOf(incident, nameOf), facts: reachOf(incident, nameOf) };
      return { reaches: incident.reaches, error: rigError({ key: `incident ${incident.id}`, at, lamp: lampOf(incident), ...told, ...place }) };
    });
  });
  /** The controllers for which he set Ignore in VirtualDJ. The desk cannot see that setting, so it warns until he says it. */
  const [ignored, setIgnored] = createKept<string[]>(() => "bossylights.virtualdj-ignore", []);
  const isIgnored = (name: string) => ignored().includes(name);
  const sharedErrors = createMemo((): RigError[] => (io.decks() ? io.controllers().flatMap(({ name, state, input }): RigError[] => {
    if (state !== "Answers" || isIgnored(name)) return [];
    return [rigError({ key: `virtualdj ${name}`, at: "controls", lamp: "warn", thing: name, wrong: "also used by VirtualDJ", facts: [["A pad press", "can also start a deck"]], button: shown(name), press: () => { desk.goTo("inputs"); io.chooseController(input); } })];
  }) : []));
  /** All that is wrong with the light or with the show, the worst first. */
  const errors = createMemo((): RigError[] => {
    if (!now.ready()) return [];
    const all: RigError[] = [...testErrors(), ...ownErrors(), ...outputErrors(), ...panelErrors(), ...scriptErrors(), ...others().flatMap(({ reaches, error }) => (reaches === "desk" ? [] : [error])), ...universeErrors(), ...sharedErrors(), ...inputErrors()];
    return [...all.filter(({ lamp }) => lamp === "danger"), ...all.filter(({ lamp }) => lamp === "warn")];
  });
  /** The error that the dock shows: the one of the selected part, else the first. A repair changes the light, so the dock only shows its part. */
  const shownError = createMemo(() => {
    const error = errors().find((each) => each.at === selected()) ?? errors()[0];
    return error?.repairs ? { name: error.name, button: shown(ABOUT[error.at].name), press: () => show(error.at) } : error;
  });
  /** What is not as usual and reaches neither a light nor the show. Only the Engine map and Engine details show it. */
  const notes = createMemo(() => (now.ready() ? others().flatMap(({ reaches, error }) => (reaches === "desk" ? [error] : [])) : []));
  const at = (place: MapPart) => [...errors(), ...notes()].filter((error) => error.at === place);

  /** The part of Engine details: the selected one, else the one with the first error, else the output loop. */
  const part = createMemo<MapPart>(() => selected() ?? errors()[0]?.at ?? "output");
  const isFound = (one: Part) => open().some(({ findings }) => findings.some((finding) => samePart(finding.part, one)));
  /** The parts of the engine at this place of the map. A light shows only while it has a finding. */
  const members = (place: MapPart) => now.parts().filter((each) => PLACE_OF[each.kind] === place && ((each.kind !== "light" && each.kind !== "group") || isFound(each)));
  /** The part of the engine whose values the curve shows. */
  const curved = createMemo<Part | undefined>(() => {
    const list = members(part());
    const one = list.find((each) => now.isPart(each, picked())) ?? list.find(isFound) ?? list.find(({ value }) => value !== null) ?? list[0];
    return one && { kind: one.kind, number: one.number };
  }, undefined, { equals: now.isPart });
  /** What the engine says of a part now: its finding, or its time. */
  const does = (one: EnginePart) => open().flatMap(({ findings }) => findings).find((finding) => samePart(finding.part, one))?.says ?? doesOf(one);
  const curve = createMemo((): Graph | undefined => {
    const [first] = now.answer()?.readings ?? [];
    const one = curved();
    return first && one && first.values.length > 0 ? { name: `${nameOf(one)}: ${measureName(one.kind, first.measure)}`, values: first.values, span: 120_000, text: (value) => measureText(first.measure, value) } : undefined;
  });

  const workAt = (place: MapPart) => now.load().work.filter((each) => each.at === place);
  const readingsAt = (place: MapPart) => now.load().readings.filter((each) => each.at === place);
  const heldLights = () => members("values").reduce((sum, { controls }) => sum + controls.length, 0);
  /** The messages of all inputs since the engine started. */
  const messages = createMemo(() => workAt("controls").reduce((sum, { count }) => sum + count, 0));
  /** The number of a part that its graph shows, `seconds` after the last one. */
  const numberOf = (place: MapPart, more: number, seconds: number): number | null | undefined => {
    switch (place) {
      case "widgets": return now.drawn();
      case "fabric": return valueOf("window");
      case "controls": return Math.max(0, more) / seconds;
      case "desk": return now.commands();
      case "show": return now.counts()?.fixtures;
      case "values": return heldLights();
      case "preview": return workAt(place)[0]?.ms;
      case "light": return slowest().reduce((sum, { value }) => sum + (value ?? 0), 0);
      case "output": return valueOf("frame");
      case "devices": return now.frames();
    }
  };
  /** The number of each part in the last 5 minutes. It starts with the window, so the graph is there before the operator looks. */
  const past = createMemo<{ at: number; messages: number; of: ReadonlyMap<MapPart, Values> }>((was) => {
    const at = now.answer()?.at;
    if (at === undefined || !now.ready() || (at >= was.at && at - was.at < SECOND_MS)) return was;
    // The engine started again.
    const isNew = at < was.at;
    const [sum, seconds] = [messages(), was.at === 0 || isNew ? Infinity : (at - was.at) / 1000];
    return { at, messages: sum, of: new Map(MAP_PARTS.map((place) => {
      const kept = isNew ? [] : (was.of.get(place) ?? []).filter(([each]) => at - each <= KEPT_MS);
      const value = numberOf(place, sum - was.messages, seconds);
      return [place, value === undefined || value === null ? kept : [...kept, [at, value]]];
    })) };
  }, { at: 0, messages: 0, of: new Map() });
  const graph = createMemo((): Graph => ({ ...GRAPHS[part()], values: past().of.get(part()) ?? [], span: KEPT_MS }));
  const [isWhy, setWhy] = createSignal(false);
  const sender = ({ from }: Press) => (from === null ? "engine" : from.kind === "window" ? "window" : nameOf(from));
  /** "Pause song", "Go Chase", "Chase: Fader", "Patch changed". */
  const target = ({ act, play }: Press) => {
    if (act === "Patch") return "Patch changed";
    if (act === "Open song" || (play?.kind !== "cuestack" && play?.kind !== "song")) return act;
    const name = nameOf(play);
    if (VERBS.has(act)) return `${act} ${play.kind === "song" ? "song" : name}`;
    return `${name}: ${act !== "Cue stack" ? act : play.kind === "song" ? "cue stacks changed" : "changed"}`;
  };
  /** The time of a press to the light, or the outputs that have no frame with it yet. While no output sends, there is no time. */
  const tookText = (press: Press) => { const { total } = wayOf(press, now.parts()); return total !== null ? timeText(total) : press.waits.length > 0 ? `waits for ${press.waits.map(nameOf).join(", ")}` : "not sent"; };
  /** The last press with the time of each step to the light. */
  const last = createMemo(() => {
    const [press] = now.presses();
    return press && { press, target: target(press), sender: sender(press), took: tookText(press), ...wayOf(press, now.parts()) };
  });
  const says = (place: MapPart): Says => {
    switch (place) {
      case "widgets": return { main: String(desk.inView().length), unit: "in view", more: "" };
      case "fabric": return { ...split(valueOf("window"), "to draw"), more: "" };
      case "controls": { const list = members(place).filter(({ state }) => state === "ok"); return { main: String(list.length), unit: "connected", more: list.map((each) => `${nameOf(each)} ${does(each)}`).join(", ") }; }
      case "desk": { const press = last(); return { main: String(now.commands()), unit: "commands/s", more: press ? `${press.target} (${press.sender})` : "Presses: none" }; }
      case "show": return { main: String(now.counts()?.fixtures ?? 0), unit: now.counts()?.fixtures === 1 ? "fixture" : "fixtures", more: now.stored() };
      case "values": { const held = heldLights(); return { main: String(held), unit: held === 1 ? "fixture" : "fixtures", more: "In the Programmer" }; }
      case "preview": { const [round] = workAt(place); return { main: readingsAt(place).find(({ key }) => key.endsWith("previews.watched"))?.value ?? "0", unit: "in view", more: round ? `${round.name}: ${round.usual}` : "" }; }
      case "light": {
        const [first, ...rest] = slowest();
        return { main: (first ? rest.length + 1 : 0).toLocaleString("en"), unit: "running", more: first?.value ? `Slowest: ${nameOf(first)}, ${timeText(first.value)}` : "" };
      }
      case "output": { const late = lateNow() ?? valueOf("engine"); const load = valueOf("frame"); return { main: typeof load === "number" ? measureText("load", load) : "–", unit: "load", more: typeof late === "number" ? `Late by ${timeText(late)}` : "" }; }
      case "devices": { const used = io.outputs().filter(({ universes }) => universes.length > 0).length; return { main: String(used), unit: "in use", more: used === 0 ? "Outputs in use: none" : "" }; }
    }
  };

  const story = createMemo<Story[]>((was) => {
    // A press keeps its words, also when the operator renames or deletes its cue stack.
    const told = new Map(was.map(({ key, text }) => [key, text]));
    // The same error of many fixtures at the same time is 1 row. A note that comes again and again is 1 row too: the last one, with the number of times.
    const second = (ms: number) => Math.round(ms / SECOND_MS);
    const same = grouped(now.incidents(), ({ id, cause, held, says, start, end, open }) => (cause.length === 1 && held.length === 0 ? `${says} ${second(start)} ${open ? "open" : second(end)}` : String(id)));
    const events = [...same.values()].map((all) => ({ all, first: all[0]!, text: titleOfAll(all, nameOf) }));
    const again = grouped(events, ({ first, text }) => (first.reaches === "desk" || isShared(first) ? text : String(first.id)));
    const rows = [...again.values()].flatMap((list): Story[] => {
      const { first, text } = list.at(-1)!;
      const place = first.cause[0] ? PLACE_OF[first.cause[0].kind] : "output";
      const times = list.length > 1 ? ` (${list.length} times since ${now.clock(list[0]!.first.start)})` : "";
      return [
        { key: `${first.id} starts`, at: first.start, text: `${text}${times}`, took: "", place, lamp: lampOf(first) },
        ...(first.open ? [] : [{ key: `${first.id} ends`, at: first.end, text: `Ended: ${text.replace(": ", ", ")}`, took: "", place }]),
      ];
    });
    const isSameDrag = (press: Press, newer: Press | undefined) => newer !== undefined && DRAGS.has(press.act) && newer.act === press.act && newer.play?.number === press.play?.number && newer.at - press.at < SECOND_MS;
    const presses = now.presses().filter((press, at, all) => !isSameDrag(press, all[at - 1])).map((press): Story => {
      const key = `press ${press.at}`;
      return { key, at: press.at, text: told.get(key) ?? `${target(press)} (${sender(press)})`, took: tookText(press), place: "desk" };
    });
    return [...rows, ...presses].sort((a, b) => b.at - a.at);
  }, []);

  return {
    ...now, frameLoad: () => valueOf("frame"), power, errors, shownError, notes, at, part, selected, show, members, does, curved, curve, graph, isWhy, setWhy, workAt, readingsAt, last, says, story,
    pick: (one: Part) => { show(PLACE_OF[one.kind], one); },
    leave: () => { setSelected(undefined); setPicked(undefined); },
    /** The state of a part of the map: its worst error, or it works, or the show uses nothing there. */
    stateOf: (place: MapPart): { lamp: Lamp | "ok" | "off"; words: string } => {
      const list = at(place);
      const worst = list.find(({ lamp }) => lamp === "danger") ?? list[0];
      if (!now.ready()) return { lamp: "off", words: "Not known" };
      if (worst) return { lamp: worst.lamp, words: worst.name };
      const isEmpty = place === "devices" ? io.outputs().every(({ universes }) => universes.length === 0) : place === "controls" && members(place).every(({ state }) => state !== "ok");
      return isEmpty ? { lamp: "off", words: "Not in use" } : { lamp: "ok", words: "Good" };
    },
    /** A controller that VirtualDJ also uses. The dock shows it beside the first error, because a press on a pad can start a deck. */
    shared: () => (now.ready() ? sharedErrors()[0] : undefined),
    isIgnored, setIgnored: (name: string, is: boolean) => setIgnored(is ? [...ignored(), name] : ignored().filter((each) => each !== name)),
    /** What the dock says of the rig: the first error. `more`: it is 1 of several. */
    rig: createMemo((): { lamp: Lamp | "ok" | "plain"; says: string; more?: string } => {
      if (!now.ready()) return { lamp: "danger", says: "Not connected" };
      const first = errors().find((error) => !sharedErrors().includes(error)) ?? errors()[0];
      if (first) return { lamp: first.lamp, says: first.name, ...(errors().length > 1 ? { more: `1 of ${errors().length}` } : {}) };
      return io.outputs().some(({ universes }) => universes.length > 0) ? { lamp: "ok", says: "OK" } : { lamp: "plain", says: "No output in use" };
    }, undefined, { equals: (was, next) => was.says === next.says && was.lamp === next.lamp && was.more === next.more }),
    /** A widget shows the numbers until it goes. */
    look: () => { setLooks((count) => count + 1); onCleanup(() => setLooks((count) => count - 1)); },
    unsentOf,
    /** The fixtures with a channel in a universe that no output sends. */
    withNoOutput: createMemo((): ReadonlySet<number> => {
      const sent = sentUniverses();
      return new Set(sent ? now.patched().flatMap(({ id, universes }) => (universes.every((universe) => sent.has(universe)) ? [] : [id])) : []);
    }),
    choose: (setting: LogSetting) => void now.writeLog(setting).then(desk.say),
    what: () => ABOUT[part()].name,
  };
}
