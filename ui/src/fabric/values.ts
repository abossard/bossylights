// The values that the operator sets for the selected fixtures and groups. The engine says which controls they have (`choices`), and this file sends what the hand did with one of them.
import { batch, createComputed, createEffect, createMemo, createSignal, on, untrack, type Accessor } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Engine } from "../engine";
import type { Command } from "../engine-api";
import { shownValue, targetStep, type Target } from "../kit/machines";
import { readNumber } from "../kit/number";
import { EVERY, groupOf } from "./channel-tab";
import { amountIn, HALF, hasSlider, rangeOf, valueAt } from "./ranges";
import type { Control, PercentColour, Range, Ref, Taker, What } from "./things";
import type { createCueLines, CueRow } from "./cue-lines";
import { createOrders, NEAR, type Aim, type Aimed } from "./today-values";
import { createUses } from "./uses";
import { rangeNow } from "./value-words";
import type { Topics } from "./watch";

const keyOf = ({ of, part }: Control) => JSON.stringify(part === undefined ? of : [of, part]);
type Part = keyof PercentColour;
export type Axis = keyof Aim;
const PARTS: Record<Part, string> = { red: "Red", green: "Green", blue: "Blue" };
const AXES: Record<Axis, string> = { pan: "Pan", tilt: "Tilt" };
const keysOf = <Key extends string>(names: Record<Key, string>) => Object.keys(names) as Key[];
export const COLOUR_PARTS = keysOf(PARTS);
/** The axes that the fixtures have. */
export const axesOf = ({ travel }: Control) => keysOf(AXES).filter((axis) => (travel?.[axis] ?? 0) > 0);

/** What a control shows: the value of the hand until the engine has it, else the value of the light. */
export interface Shown {
  now: Control["now"];
  mixed: boolean;
  held: boolean;
}
/** A number that he can set with a fader, or type in the value field. */
export interface Dial {
  key: string;
  name: string;
  most: number;
  set: (at: number) => void;
  /** Gives the first fixture `from`, the last one `to`, and the others even steps between them. */
  spread?: ((from: number, to: number) => void) | undefined;
  /** Selects a range by its name or by its number. False: no range has it. */
  choose?: ((text: string) => boolean) | undefined;
}
/** How a control shows: a fader, the colour wheel, the pad, or ranges that he selects. */
export type Look = "amount" | "channel" | "colour" | "position" | "ranges";
const FULL = 255;
const isWhole = (values: readonly [number, number] | undefined) => values?.[0] === 0 && values[1] === FULL;
export const lookOf = ({ of, ranges }: Control): Look => {
  if (of === "Colour") return "colour";
  if (of === "Position") return "position";
  if (typeof of === "object" && "Raw" in of && (ranges.length === 0 || (ranges.length === 1 && isWhole(ranges[0]!.values)))) return "channel";
  return ranges.length > 0 ? "ranges" : "amount";
};

/** What a control sets in: a cue while a line of it is selected. */
type CueLines = ReturnType<typeof createCueLines>;

export function createValues(desk: { engine: Engine; topics: Topics; targets: Accessor<readonly Ref<"Fixture" | "Group">[]>; nameOf: (group: Ref<"Group">) => string; inAll: () => readonly number[]; say: (text: string) => void; failed: (error: unknown) => void; cueLines: () => CueLines; fixturesOf: (group: number) => readonly number[] }) {
  const { engine, targets } = desk;
  const orders = createOrders(engine, desk.topics.once, desk.nameOf, desk.inAll);
  const { count, use } = createUses();
  const answer = desk.topics.watch(() => (count() > 0 && targets().length > 0 ? { choices: targets() } : undefined));
  // 1 store for the window: a control that changes draws only its own fader. The key is the text of `of`, because `of` can be an object.
  const [store, setStore] = createStore<{ controls: (Control & { key: string })[] }>({ controls: [] });
  createComputed(() => {
    const now = answer();
    setStore("controls", reconcile(targets().length > 0 && now && "Choices" in now ? now.Choices.controls.map((control) => ({ ...control, key: keyOf(control) })) : [], { key: "key" }));
  });

  /** The value that the hand gave last, until the engine has it: a value of a control, or the number of a dial. */
  const [hand, setHand] = createSignal<Target<{ key: string; what: What | number } | undefined>>({ sent: 0 });
  const frame = () => engine.picture()?.state.frame;
  const inHand = createMemo(() => shownValue(targetStep(hand(), { picture: frame() }), undefined));
  /** What he used last: the value field sets it. */
  const [last, setLast] = createSignal<Dial>();
  /** The tab of Channels: All, or 1 attribute. Palettes marks the palettes of this attribute. */
  const [tab, setTab] = createSignal(EVERY);
  createEffect(on(targets, () => batch(() => {
    setLast(undefined);
    setHand(({ sent }) => ({ sent }));
  }), { defer: true }));

  /** What waits while 1 change is on its way. Only the newest value of a control waits, so a slow engine gets no queue from a drag. */
  const waiting: { to: ReturnType<typeof targets>; key: string; sent: number; step: number; go: () => Promise<string | undefined> }[] = [];
  let isSending = false;
  const run = async () => {
    isSending = true;
    try {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const why = await next.go();
        const { sent: reply } = next;
        setHand((before) => targetStep(before, { reply, accepted: why === undefined, frame: untrack(frame) }));
        if (why !== undefined) desk.say(why);
      }
    } finally {
      isSending = false;
    }
  };
  /** The cue that the controls change, in place of the Programmer. */
  const editor = () => { const lines = desk.cueLines(); return lines.edited() ? lines : undefined; };
  /** 1 value for each of the fixtures: `what` gets its place in the row, from 0 to 1. A group alone gets the 2 ends. */
  const spreadRows = (to: ReturnType<typeof targets>, what: (part: number) => What): CueRow[] => {
    if (to.length === 1 && to[0]!.kind === "Group") return [{ on: to, what: what(0), to: what(1) }];
    const places = to.flatMap(({ kind, id }) => (kind === "Fixture" ? [id] : desk.fixturesOf(id)));
    return places.map((id, at) => ({ on: [{ kind: "Fixture", id }], what: what(places.length > 1 ? at / (places.length - 1) : 0) }));
  };
  const change = (key: string, what: What | number | undefined, commands: (to: ReturnType<typeof targets>) => Promise<Command[]>, inCue: (to: ReturnType<typeof targets>, lines: CueLines, step: number) => Promise<string | undefined>) => {
    const to = untrack(targets);
    if (to.length === 0) return;
    const { sent } = setHand((before) => targetStep(before, { send: what === undefined ? undefined : { key, what } }));
    const older = waiting.at(-1);
    if (older?.key === key && older.to === to) waiting.pop();
    // The step is the one of the gesture that gives the value, also when the value goes out after its end.
    const [step, lines] = [engine.gesture(), untrack(editor)];
    waiting.push({ to, key, sent, step, go: lines ? () => inCue(to, lines, step) : async () => orders.send(await commands(to), step) });
    if (!isSending) run().catch(desk.failed);
  };

  const shown = (control: Control): Shown => {
    const mine = inHand();
    return mine?.key === keyOf(control) && typeof mine.what === "object" ? { now: mine.what, mixed: false, held: true } : editor()?.shown(control, targets()) ?? control;
  };
  /** Sets the control for the selected fixtures and groups. */
  const give = (control: Control, what: What) => change(keyOf(control), what, (to) => orders.set(to, control, what), (to, lines, step) => lines.give([{ on: to, what }], step));

  const amountOf = ({ of }: Control, at: number): What => ({ Amount: { of, at } });
  /** The dial of an amount, or of the value that `what` makes of it. */
  const dialOf = (control: Control, what: (at: number) => What = (at) => amountOf(control, at)): Dial => ({
    key: keyOf(control), name: control.name, most: control.most ?? 100, set: (at) => give(control, what(at)),
    spread: (from, to) => change(keyOf(control), undefined, (places) => orders.spread(places, control, (part) => what(from + (to - from) * part)), (places, lines, step) => lines.give(spreadRows(places, (part) => what(from + (to - from) * part)), step)),
  });
  const firstAmount = (controls: readonly Control[]) => controls.find((control) => lookOf(control) === "amount");
  /** Sets the first amount of the selection, also when the engine did not say yet which controls the selection has. */
  const early = (commands: (to: ReturnType<typeof targets>, control: Control) => Promise<Command[]>, rows: (to: ReturnType<typeof targets>, control: Control) => CueRow[]) => {
    const first = async (to: ReturnType<typeof targets>) => {
      const now = await desk.topics.once({ choices: to });
      const control = now && "Choices" in now ? firstAmount(now.Choices.controls) : undefined;
      if (!control) desk.say("Channels to set: none");
      return control;
    };
    change("early", undefined, async (to) => { const control = await first(to); return control ? commands(to, control) : []; }, async (to, lines, step) => { const control = await first(to); return control && lines.give(rows(to, control), step); });
  };
  const EARLY: Dial = {
    key: "early", name: "Value", most: 100, set: (at) => early((to, control) => orders.set(to, control, amountOf(control, at)), (to, control) => [{ on: to, what: amountOf(control, at) }]),
    spread: (from, to) => early((places, control) => orders.spread(places, control, (part) => amountOf(control, from + (to - from) * part)), (places, control) => spreadRows(places, (part) => amountOf(control, from + (to - from) * part))),
  };

  /** The number of the hand on a dial, until the engine has it. */
  const numberIn = (key: string) => { const mine = inHand(); return mine?.key === key && typeof mine.what === "number" ? mine.what : undefined; };
  /** Where the fixtures look, from the start of a drag to its end: a drag moves each one by the same way. */
  let start: { shown: Aim; aims: Promise<readonly Aimed[]> } | undefined;
  const limited = (part: number) => Math.max(0, Math.min(1, part));

  const setPart = (part: Part, at: number) => change(part, at, (to) => orders.part(to, part, at), (to, lines, step) => {
    const colour = store.controls.find((control) => control.of === "Colour");
    const now = colour && lines.shown(colour, to);
    const base = now?.held && now.now && "Colour" in now.now ? now.now.Colour : { red: 0, green: 0, blue: 0 };
    return lines.give([{ on: to, what: { Colour: { ...base, [part]: at } } }], step);
  });
  const setAxis = (position: Control, axis: Axis, at: number) => change(axis, at, async (to) => orders.aim(to, (await orders.aims(to)).map(([place, aim]) => [place, { ...aim, [axis]: at / (position.travel?.[axis] || 1) }])), (to, lines, step) => {
    const { now } = lines.shown(position, to);
    const angles = now && "Position" in now ? now.Position.Angles : { pan: 0, tilt: 0 };
    return lines.give([{ on: to, what: { Position: { Angles: { ...angles, [axis]: at } } } }], step);
  });
  /** Opens the fixtures to the left and to the right of the middle where they look now, in the order of the show or of the group. */
  const setFan = (wide: number) => change("fan", wide, async (to) => {
    const aims = await orders.aims(to);
    const middle = aims.reduce((sum, [, { pan }]) => sum + pan, 0) / Math.max(1, aims.length);
    const half = Math.min(wide / 200, middle, 1 - middle);
    return orders.aim(to, aims.map(([place, { tilt }], at) => [place, { pan: aims.length > 1 ? middle - half + (2 * half * at) / (aims.length - 1) : middle, tilt }]));
  }, async (to, lines, step) => {
    const position = store.controls.find((control) => control.of === "Position");
    if (!position) return undefined;
    const travel = { pan: position.travel?.pan || 1, tilt: position.travel?.tilt || 1 };
    // With no position in the cue, the middle is where the fixtures look now.
    const own = lines.angles(to);
    const now = own.length > 0 ? own : (await orders.aims(to)).map(([, { pan, tilt }]) => ({ pan: pan * travel.pan, tilt: tilt * travel.tilt }));
    const mean = (numbers: readonly number[]) => numbers.reduce((sum, each) => sum + each, 0) / Math.max(1, numbers.length);
    const [middle, tilt] = [mean(now.map(({ pan }) => pan / travel.pan)), mean(now.map((each) => each.tilt))];
    const half = Math.min(wide / 200, middle, 1 - middle);
    return lines.give(spreadRows(to, (part) => ({ Position: { Angles: { pan: (middle - half + 2 * half * part) * travel.pan, tilt } } })), step);
  });

  /** The range that the light has, and the slider of the control: of its amount, or of this range. */
  const sliderOf = (control: Control): { at: number; says: string | undefined; set: ((at: number) => void) | undefined } => {
    const { now, mixed } = shown(control);
    const set = control.most === undefined ? undefined : dialOf(control).set;
    if (mixed) return { at: 0, says: "mixed", set };
    if (set) return { at: now && "Amount" in now ? now.Amount.at : 0, says: undefined, set };
    const range = rangeNow(control.ranges, now);
    return range && hasSlider(range) ? { at: amountIn(range, now), says: undefined, set: (at) => give(control, valueAt(range, at)) } : { at: 0, says: "–", set: undefined };
  };
  const pickRange = (control: Control, range: Range) => {
    const { now, mixed } = shown(control);
    const isPicked = !mixed && rangeNow(control.ranges, now) === range;
    give(control, hasSlider(range) ? valueAt(range, isPicked ? sliderOf(control).at : HALF) : range.what);
  };
  /** Selects a range, and sets the slider when no range has the text. */
  const choiceDial = (control: Control): Dial => ({
    ...dialOf(control),
    choose: (text) => {
      const [range, { set }, at] = [rangeOf(control.ranges, text), sliderOf(control), readNumber(text)];
      if (range) pickRange(control, range);
      else if (set && at !== undefined && at >= 0 && at <= 100) set(at);
      else return false;
      return true;
    },
  });
  const channelDial = (control: Control) => {
    const { of } = control;
    const channel = typeof of === "object" && "Raw" in of ? of.Raw : undefined;
    return dialOf(control, channel === undefined ? undefined : (at) => ({ Raw: { channel, value: Math.round((at * FULL) / 100) } }));
  };
  const partDial = (key: Part): Dial => ({ key, name: PARTS[key], most: 100, set: (at) => setPart(key, at) });
  const axisDial = (position: Control, key: Axis): Dial => ({ key, name: AXES[key], most: position.travel?.[key] ?? 0, set: (at) => setAxis(position, key, at) });
  const fanDial: Dial = { key: "fan", name: "Fan", most: 100, set: setFan };
  /** All dials of a control. Fan is the last one: it is no channel. */
  const dialsOf = (control: Control): Dial[] => {
    switch (lookOf(control)) {
      case "colour": return COLOUR_PARTS.map(partDial);
      case "position": return [...axesOf(control).map((axis) => axisDial(control, axis)), fanDial];
      case "ranges": return [choiceDial(control)];
      case "amount":
      case "channel": return [channelDial(control)];
    }
  };

  /** The dial that a typed number sets. The tab always shows it: the one that he used last, or else the first one of the tab. On All, the first one is the first amount. */
  const target = createMemo((): Dial | undefined => {
    const [open, used] = [tab(), last()];
    const dials = open === EVERY ? [] : store.controls.filter((control) => groupOf(control) === open).flatMap(dialsOf);
    if (dials.length > 0) return dials.find(({ key }) => key === used?.key) ?? dials[0];
    if (used) return used;
    const first = firstAmount(store.controls);
    if (first) return dialOf(first);
    return targets().length > 0 && !answer() && [EVERY, "Intensity"].includes(open) ? EARLY : undefined;
  });
  /** Opens a tab of Channels. The dial of the value field stays when the new tab shows it. */
  const openTab = (to: string) => batch(() => {
    const now = untrack(target);
    if (now !== EARLY) setLast(now);
    setTab(to);
  });

  return {
    /** The controls that the selected fixtures and groups have, in the order of the engine. While no widget calls it, the window does not ask for them. */
    controls: (): Accessor<readonly Control[]> => { use(); return () => store.controls; },
    shown, give,
    /** Takes the value of this control out of the programmer, for the selected fixtures and groups. */
    takeOut: (control: Control) => change(keyOf(control), undefined, (to) => orders.release(to, control), (to, lines, step) => lines.takeOut(to, step, control.of)),
    /** Takes 1 value of these places out of the programmer, also while a line of a cue is selected. */
    releaseHeld: async (to: readonly Taker[], of: Control["of"], step: number) => { await orders.send(await orders.release(to, { of, ranges: [] } as unknown as Control), step); },
    /** The dial of the value field. */
    typed: (): Accessor<Dial | undefined> => { use(); return target; },
    tab, openTab, sliderOf, pickRange, choiceDial, channelDial, partDial, axisDial, fanDial,
    /** Red, green or blue of the colour. `at` is undefined while the fixtures differ. */
    part: (colour: Control, part: Part) => {
      const { now, mixed } = shown(colour);
      const held = () => (editor() ? undefined : orders.heldPart(targets(), part, colour.has));
      return numberIn(`${part}`) ?? (mixed ? held() : now && "Colour" in now ? Math.round(now.Colour[part]) : held());
    },
    /** Pan or tilt in degrees. */
    axis: (position: Control, axis: Axis) => { const { now } = shown(position); return numberIn(axis) ?? (now && "Position" in now ? Math.round(now.Position.Angles[axis]) : 0); },
    /** Whether the fixtures have different values of pan or of tilt. Heads that look apart to the sides can have 1 tilt. */
    mixedAxis: (position: Control, axis: Axis) => {
      if (numberIn(axis) !== undefined || !shown(position).mixed) return false;
      if (editor()) return true;
      const held = orders.heldAxis(targets(), axis);
      return held.length < position.has || Math.max(...held) - Math.min(...held) >= NEAR;
    },
    /** The mouse goes down on the pad. */
    startTurn: (position: Control) => {
      const { now } = untrack(() => shown(position));
      start = { shown: now && "Position" in now ? { ...now.Position.Angles } : { pan: 0, tilt: 0 }, aims: orders.aims(untrack(targets)) };
    },
    /** Turns each fixture by the same part of its travel, from where it looked at the start of the drag. */
    turn: (position: Control, by: Aim) => {
      if (!start) return;
      const { shown: first, aims: from } = start;
      const travel = untrack(() => position.travel ?? { pan: 0, tilt: 0 });
      const at: What = { Position: { Angles: { pan: limited((first.pan / (travel.pan || 1)) + by.pan) * travel.pan, tilt: limited((first.tilt / (travel.tilt || 1)) + by.tilt) * travel.tilt } } };
      change(keyOf(position), { Position: { Angles: { pan: first.pan + by.pan * travel.pan, tilt: first.tilt + by.tilt * travel.tilt } } }, async (to) => orders.aim(to, (await from).map(([place, { pan, tilt }]) => [place, { pan: limited(pan + by.pan), tilt: limited(tilt + by.tilt) }])), (to, lines, step) => lines.give([{ on: to, what: at }], step));
    },
    /** How far the fixtures look apart from side to side, in percent of their travel. */
    fan: () => {
      const lines = editor();
      const travel = store.controls.find((control) => control.of === "Position")?.travel?.pan || 1;
      const pans = lines ? lines.angles(targets()).map(({ pan }) => pan / travel) : orders.heldAxis(targets(), "pan");
      return numberIn("fan") ?? (pans.length > 1 ? Math.round((Math.max(...pans) - Math.min(...pans)) * 100) : 0);
    },
    setLast,
  };
}
export type Values = ReturnType<typeof createValues>;
