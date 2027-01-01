// The state of the layout I/O: what is selected there, and the line that waits for its other end. Its widgets and its actions read it.
import { createComputed, createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import type { Engine } from "../engine";
import type { MappingAction, Reading } from "../engine-api";
import { NOTHING, pressed, type How, type Selection } from "./selection";
import { universesText } from "./things";
import { createIoNow, slides, type Control, type ControllerNow, type InputId, type NetworkNow } from "./today-io";

/** What is selected in I/O: 1 kind of thing at a time. `new`: the operator types the address of a new network output. */
export type Chosen = { is: "nothing" } | { is: "new" } | { is: "input"; id: InputId } | { is: "output"; key: string } | { is: "universes"; list: Selection };
/** After Connect, the line waits for an output or for a universe. */
export type Wire = "none" | "to an output" | "to a universe";

export function createIo(engine: Engine, desk: { say: (text: string) => void; /** Says the text of now, while there is one. */ tell: (text: () => string | undefined) => void; failed: (error: unknown) => void; /** How a thing that gets the frame is selected. */ how: () => How; layoutName: (text: string) => string; /** Each layout with its text for the engine. */ layoutsNow: () => readonly { name: string; text: string }[] }) {
  const now = createIoNow(engine, desk.layoutName);
  const [chosen, setChosen] = createSignal<Chosen>({ is: "nothing" });
  const [wire, setWire] = createSignal<Wire>("none");
  /** The output or the universe that has the frame while the line waits. */
  const [aim, setAim] = createSignal<string | number>();
  /** Counts the starts of the line with the action Connect: the frame then goes to the other side. */
  const [starts, setStarts] = createSignal(0);
  const [control, setControl] = createSignal<string>();
  const [shift, setShift] = createSignal(false);

  const universes = createMemo(() => { const at = chosen(); return at.is === "universes" ? at.list.ids : []; });
  const output = createMemo(() => { const at = chosen(); return at.is === "output" ? now.outputs().find(({ key }) => key === at.key) : undefined; });
  const input = createMemo(() => { const at = chosen(); return at.is === "input" ? now.inputs().find(({ id, controller }) => id === at.id && controller === (id === "controller" ? now.controller()?.input : undefined)) : undefined; });
  const stop = () => { setWire("none"); setAim(undefined); };
  const choose = (next: Chosen) => { stop(); setChosen(next); };
  // An output or an input that goes is no longer selected.
  createComputed(() => { const at = chosen(); if ((at.is === "output" && !output()) || (at.is === "input" && !input())) choose({ is: "nothing" }); });
  // The control that he touched last is the selected one. With nothing selected, its controller is selected too, so he sees which one it is.
  createComputed(() => { const last = now.lastHeard(); if (last?.control !== undefined) { now.showController(last.controller); setControl(last.control); if (untrack(chosen).is === "nothing") setChosen({ is: "input", id: "controller" }); } });

  // The line of actions says why the fader that moved last does not control its level yet.
  createEffect(on(now.lastHeard, (last) => {
    const control = now.controls().find(({ name }) => name === last?.control);
    if (last && control && (slides(control) || control.kind === "Any")) desk.tell(() => (now.lastHeard() === last ? now.waitOf(last.controller, last.control) : undefined));
  }));

  const hear = (answer: Promise<string | undefined>) => answer.then((why) => { if (why !== undefined) desk.say(why); return why; }, (error: unknown) => { desk.failed(error); return undefined; });

  /** What the line of actions offers while it says `say`: to add the controllers that he plugged in now. */
  const [offer, setOffer] = createSignal<{ say: string; run: () => void }>();
  const addControllers = async (found: readonly ControllerNow[]) => {
    const names = found.map(({ name }) => name).join(", ");
    const why = await hear(now.addControllers(found));
    if (why !== undefined) return;
    choose({ is: "input", id: "controller" });
    desk.say(`In use: ${names}`);
  };
  /** 2 controllers of the same kind have the same name of the port, and each one its own number. */
  const portKey = ({ port }: ControllerNow) => `${port?.name}#${port?.id}`;
  /** The ports that were there before. None while the engine is not connected: the first list is no news. */
  let before: ReadonlySet<string> | undefined;
  createEffect(() => {
    const there = now.devices().filter(({ state }) => state !== "Lost");
    const come = before ? there.filter((each) => each.state === "Found" && !before!.has(portKey(each))) : [];
    before = engine.ready() && engine.picture() ? new Set(there.map(portKey)) : undefined;
    if (come.length === 0) return;
    const say = `${come.map(({ name }) => name).join(", ")} found`;
    setOffer({ say, run: () => void addControllers(come) });
    desk.say(say);
  });

  /** The universes that a connect of `list` takes to the output `key`: also the others of their pixel panels, but not with `alone`. A DMX USB Pro has 1 universe. */
  const brings = (list: readonly number[], key: string, alone: boolean) => (alone || !now.outputs().find((each) => each.key === key)?.network ? list : now.withPanels(list));

  /** The line gets its end at an output or at a universe. `alone`: the operator holds Shift. */
  const connect = (to: string | number, alone = false) => {
    const waits = untrack(wire);
    const from = untrack(chosen);
    if (waits === "to an output" && typeof to === "string" && from.is === "universes") {
      const list = brings(from.list.ids, to, alone);
      choose({ is: "output", key: to });
      void hear(now.connect(to, list));
    } else if (waits === "to a universe" && typeof to === "number" && from.is === "output") {
      stop();
      void hear(now.connect(from.key, brings([to], from.key, alone)));
    }
  };
  const chooseUniverse = (universe: number, how: How, count: number) => {
    const at = chosen();
    choose({ is: "universes", list: pressed(at.is === "universes" ? at.list : NOTHING, universe, how, Array.from({ length: count }, (_, each) => each + 1)) });
  };
  /** Starts the line at what is selected. */
  const start = () => { setAim(undefined); setWire(chosen().is === "output" ? "to a universe" : "to an output"); };

  return {
    ...now, chosen, wire, starts, control, shift, universes, output, input, brings, connect, start, stop, setShift,
    choose,
    chooseUniverse,
    offer, addControllers, portKey,
    chooseController: (id: number) => { now.showController(id); setControl(undefined); choose({ is: "input", id: "controller" }); },
    setController: (to: { name?: string; port?: ControllerNow["port"]; page?: number | null }) => void hear(now.setController(to)),
    setProfile: (profile: string, own: string | null = null) => { setControl(undefined); return hear(now.setProfile(profile, own)); },
    setTest: (to: { functions_off?: boolean; leds?: boolean }) => void hear(now.setTest(to)),
    removeController: () => void hear(now.removeController()),
    chooseControl: (name: string) => { choose({ is: "input", id: "controller" }); setControl(name); },
    /** A thing gets the frame: it is selected, or while the line waits it is the end that Enter takes. */
    reach: (to: string | number, count: number) => {
      if (wire() !== "none") return setAim(to);
      if (typeof to === "string") return choose({ is: "output", key: to });
      if (desk.how() === "row" || !universes().includes(to)) chooseUniverse(to, desk.how(), count);
    },
    leave: () => setAim(undefined),
    /** The action Connect: it starts the line, gives it the end that has the frame, or ends it. */
    pressConnect: () => {
      const end = aim();
      if (wire() === "none") { start(); setStarts((count) => count + 1); }
      else if (end !== undefined) connect(end);
      else stop();
    },
    /** What Escape ends here. It answers whether there was something. */
    escape: () => {
      if (wire() !== "none") { stop(); return true; }
      if (chosen().is === "nothing") return false;
      choose({ is: "nothing" });
      return true;
    },
    pressDisconnect: () => { const at = output(); void hear(at ? now.disconnect(at.universes, at.key) : now.disconnect(universes())); },
    send: (universe: number, key: string | undefined) => void hear(now.route(key === undefined ? [universe] : brings([universe], key, false), key)),
    take: (universe: number, key: string) => void hear(now.disconnect([universe], key)),
    add: async (addresses: readonly string[], withPanel = false) => {
      const { key, why } = await now.addNetwork(addresses, withPanel);
      if (why !== undefined) desk.say(why);
      if (key !== undefined) choose({ is: "output", key });
      return why;
    },
    addPanel: (key: string) => void hear(now.addPanel(key)),
    change: (key: string, part: Partial<NetworkNow>) => hear(now.setNetwork(key, part)),
    nameOutput: (key: string, name: string) => hear(now.nameOutput(key, name)),
    remove: () => { const at = output(); if (at) void hear(now.removeOutput(at.key)); },
    /** The functions that only a control of a controller can have. The others also go on a page. */
    ownFunctions: (): readonly { name: string; action: MappingAction }[] => [
      { name: "Blackout", action: "Blackout" },
      { name: "Grand Master", action: { Level: "GrandMaster" } },
      ...desk.layoutsNow().map(({ name, text }) => ({ name: `Screen ${name}`, action: { Layout: { name: text } } })),
    ],
    /** Gives the control the function of a thing that he dropped on it. A fader sets a level, and a button does the rest. */
    give: (control: Control, action: MappingAction | undefined) => {
      if (action === undefined) return desk.say("Only for a page");
      const isLevel = typeof action === "object" && "Level" in action;
      if (control.kind !== "Any" && isLevel !== slides(control)) return desk.say(isLevel ? "Put it on a fader" : "Put it on a pad or a button");
      void hear(now.map(control.name, shift(), action));
    },
    learn: (name: string, action: MappingAction | undefined, withShift = shift()) => void hear(now.map(name, withShift, action)),
    /** The beat of the press is beat 1 of the bar. */
    setDownbeat: () => void hear(now.setDownbeat()),
    /** After a tap: the tempo comes from VirtualDJ or from the audio input again. */
    automatic: () => void hear(now.automaticTempo()),
    setBpmRange: (range: Reading["bpm_range"]) => void hear(now.setBpmRange(range)),
    listenTo: (device: string | null) => void hear(now.setAudioInput(device)),
    /** The words for the line of actions. */
    what: () => {
      if (wire() === "to a universe") return "Click a universe";
      if (wire() === "to an output") return "Click an output";
      const at = chosen();
      if (at.is === "universes") { const text = universesText(at.list.ids); return text[0]!.toUpperCase() + text.slice(1); }
      if (at.is === "new") return "New network output";
      if (at.is === "input" && at.id === "controller" && control() !== undefined) return control()!;
      return output()?.name ?? input()?.name ?? "Inputs and outputs";
    },
    /** The universes that this output would send no more. A DMX USB Pro has 1 universe. */
    replaced: (key: string) => { const to = now.outputs().find((each) => each.key === key); const [first] = universes(); return to && !to.network && first !== undefined ? to.universes.filter((each) => each !== first) : []; },
    wordsOf: universesText,
  };
}
export type Io = ReturnType<typeof createIo>;
