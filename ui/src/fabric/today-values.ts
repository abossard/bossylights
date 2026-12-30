// The messages of today for the values of the programmer. The engine will take a value of `choices` as it is (Values 5): then most of this file goes.
import { createMemo, untrack, type Accessor } from "solid-js";
import type { Engine } from "../engine";
import type { Command, HeldLight, Member, Position, Target, Value } from "../engine-api";
import type { Picture } from "../picture";
import { commandError } from "../refusals";
import { grouped } from "./grouped";
import { ALL, type Control, type Of, type PercentColour, type Ref, type What } from "./things";
import { fixturesOf, memberOf, type Now } from "./today";
import type { Topics } from "./watch";

export type Taker = Ref<"Fixture" | "Group">;
const MOST = 65535;
/** A part of `most` as the engine takes it today: from 0 to 65535. */
const wide = (at: number, most = 100) => (most > 0 ? Math.max(0, Math.min(MOST, Math.round((at * MOST) / most))) : 0);
const FLASHES = ["Strobe", "Pulse", "RampUp", "RampDown"];

/** Where a value goes. */
export const takerOf = ({ kind, id }: Taker, { picture: { patch }, nameOf }: Now): Target => {
  if (kind === "Fixture") return { Fixture: { fixture: id } };
  return id === ALL.id ? { Members: { members: patch.map(({ fixture }) => memberOf(fixture)) } } : { Group: { group: nameOf({ kind, id }) } };
};
/** The patched fixtures of these targets, each 1 time. */
function patchedOf(to: readonly Taker[], { picture: { patch, groups }, nameOf }: Now) {
  const ids = new Set(to.flatMap(({ kind, id }) => {
    if (kind === "Fixture") return [id];
    if (id === ALL.id) return patch.map(({ fixture }) => fixture);
    const group = groups.find(({ name }) => name === nameOf({ kind, id }));
    return group ? fixturesOf(group, patch) : [];
  }));
  return patch.filter(({ fixture }) => ids.has(fixture));
}
type Patched = ReturnType<typeof patchedOf>[number];
const heldIn = (picture: Picture, { first, lights }: Patched): HeldLight[] => picture.lights.filter(({ light }) => light >= first && light < first + lights);

/** The commands for 1 value of each member. Members with the same value share 1 command, and when all have the same one, it goes to the targets themselves: a group then has it too. */
function eachOf(to: readonly Taker[], now: Now, values: readonly (readonly [Member, Value])[]): Command[] {
  const same = [...grouped(values, ([, value]) => JSON.stringify(value)).values()];
  if (same.length === 1) return to.map((ref) => ({ SetProperty: { target: takerOf(ref, now), value: same[0]![0]![1] } }));
  return same.map((list) => ({ SetProperty: { target: { Members: { members: list.map(([member]) => member) } }, value: list[0]![1] } }));
}

const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
/** The number of the slot of a gobo, or of the step of a control, on 1 fixture type. Undefined: the type does not have it. Open is the slot before the first gobo of the list. */
function settingOf({ of, is, amount }: Extract<What, { Choice: unknown }>["Choice"], own: Control): Value | undefined {
  const choices = own.ranges.flatMap(({ what }) => ("Choice" in what ? [what.Choice.is] : []));
  if (typeof of === "object" && "Gobo" in of) {
    const slots = choices.map((each) => (typeof each === "object" && "Gobo" in each ? each.Gobo : undefined));
    const open = choices.indexOf("Open");
    const next = slots[open + 1]?.slot;
    const wanted = typeof is === "object" && "Gobo" in is ? is.Gobo : undefined;
    const slot = wanted ? slots.find((each) => each && (wanted.picture ? each.picture === wanted.picture : each.slot === wanted.slot))?.slot : open < 0 ? undefined : next === undefined ? (slots[open - 1]?.slot ?? 0) + 1 : next - 1;
    return slot === undefined ? undefined : { Gobo: { wheel: of.Gobo, slot } };
  }
  if (typeof of !== "object" || !("Control" in of)) return undefined;
  const { Control: control } = of;
  if (is === "Open") return { Control: { control, setting: "Off" } };
  // A flash has the same number on each type. Another step has its place on its own type.
  const step = typeof is === "object" && "Flash" in is ? FLASHES.indexOf(is.Flash.kind) + 1 + (is.Flash.random ? FLASHES.length : 0) : choices.filter((each) => each !== "Open").findIndex((each) => isSame(each, is)) + 1;
  if (step === 0) return undefined;
  return { Control: { control, setting: amount === undefined ? { Step: step } : { In: { step, amount: Math.round((amount * 255) / 100) } } } } as Value;
}
function valueOn(what: What, most: number | undefined, own: Control | undefined): Value | undefined {
  if ("Colour" in what) { const { red, green, blue } = what.Colour; return { Colour: { red: wide(red), green: wide(green), blue: wide(blue) } }; }
  if ("Position" in what) { const { pan, tilt } = what.Position.Angles; return own?.travel && { Position: { pan: wide(pan, own.travel.pan), tilt: wide(tilt, own.travel.tilt) } }; }
  if ("Choice" in what) return own && settingOf(what.Choice, own);
  if ("Raw" in what) return undefined;
  const { of, at } = what.Amount;
  return typeof of === "object" && "Control" in of ? { Control: { control: of.Control, setting: { Amount: wide(at, most) } } } : { Intensity: wide(at, most) };
}

/** 1 axis or both of where a fixture looks, as parts of its travel from 0 to 1. */
export type Aim = { pan: number; tilt: number };

/** What the hand did with the values of the selected fixtures and groups, as commands. */
export function createOrders(engine: Engine, once: Topics["once"], nameOf: Now["nameOf"]) {
  const now = (): Now | undefined => { const picture = untrack(engine.picture); return picture && { picture, nameOf }; };
  const controlsOf = async (fixture: number) => { const answer = await once({ choices: [{ kind: "Fixture", id: fixture }] }); return answer && "Choices" in answer ? answer.Choices.controls : []; };
  /** The fixtures of the targets, and the control `of` as each of their types has it. */
  const typesOf = async (to: readonly Taker[], of: Of, from: Now) => {
    const types = [...grouped(patchedOf(to, from), ({ maker, model, mode }) => JSON.stringify([maker, model, mode])).values()];
    return Promise.all(types.map(async (fixtures) => ({ fixtures, own: (await controlsOf(fixtures[0]!.fixture)).find((control) => isSame(control.of, of)) })));
  };

  return {
    /** Sets a value as `choices` has it. */
    set: async (to: readonly Taker[], { of, most }: Control, what: What): Promise<Command[]> => {
      const from = now();
      if (!from) return [];
      if ("Raw" in what) { const { channel, value } = what.Raw; return to.map((ref) => ({ SetChannels: { target: takerOf(ref, from), channels: [[channel, channel]], value } })); }
      const isPlain = "Amount" in what || "Colour" in what;
      if (isPlain) { const value = valueOn(what, most, undefined)!; return to.map((ref) => ({ SetProperty: { target: takerOf(ref, from), value } })); }
      const types = await typesOf(to, of, from);
      return eachOf(to, from, types.flatMap(({ fixtures, own }) => { const value = valueOn(what, most, own); return value ? fixtures.map(({ fixture }) => [memberOf(fixture), value] as const) : []; }));
    },
    release: async (to: readonly Taker[], { of }: Control): Promise<Command[]> => {
      const from = now();
      if (!from) return [];
      return to.map((ref) => {
        const target = takerOf(ref, from);
        return typeof of === "object" && "Raw" in of ? { ReleaseFixtureChannels: { target, channels: [[of.Raw, of.Raw]], fade: 0 } } : { ReleaseProperty: { target, property: of } };
      });
    },
    /** Sets 1 part of the colour. Each light keeps the other parts that it has, and a light with no value starts from no colour. */
    part: async (to: readonly Taker[], part: keyof PercentColour, at: number): Promise<Command[]> => {
      const from = now();
      if (!from) return [];
      const colours = new Map(from.picture.lights.map(({ light, colour }) => [light, colour]));
      const lights = patchedOf(to, from).flatMap(({ first, lights: count }) => Array.from({ length: count }, (_, each) => first + each));
      return eachOf(to, from, lights.map((light) => [{ Light: { light } }, { Colour: { ...(colours.get(light) ?? { red: 0, green: 0, blue: 0 }), [part]: wide(at) } }]));
    },
    /** Sets where each fixture looks. */
    aim: async (to: readonly Taker[], aims: ReadonlyMap<number, Aim>): Promise<Command[]> => {
      const from = now();
      return from ? eachOf(to, from, [...aims].map(([fixture, { pan, tilt }]) => [memberOf(fixture), { Position: { pan: wide(pan, 1), tilt: wide(tilt, 1) } satisfies Position }])) : [];
    },
    /** Where each fixture with pan or tilt looks now. */
    aims: async (to: readonly Taker[]): Promise<ReadonlyMap<number, Aim>> => {
      const from = now();
      if (!from) return new Map();
      const moving = await Promise.all(patchedOf(to, from).map(async (patched) => {
        const held = heldIn(from.picture, patched).find(({ position }) => position)?.position;
        if (held) return [patched.fixture, { pan: held.pan / MOST, tilt: held.tilt / MOST }] as const;
        const own = (await controlsOf(patched.fixture)).find(({ of }) => of === "Position");
        if (!own?.travel || !own.now || !("Position" in own.now)) return undefined;
        const { travel, now: { Position: { Angles } } } = own;
        return [patched.fixture, { pan: travel.pan > 0 ? Angles.pan / travel.pan : 0, tilt: travel.tilt > 0 ? Angles.tilt / travel.tilt : 0 }] as const;
      }));
      return new Map(moving.filter((each) => each !== undefined));
    },
    /** The pan of each fixture with a position in the programmer, as a part of its travel. */
    heldPans: (to: readonly Taker[]): number[] => {
      const picture = engine.picture();
      return picture ? patchedOf(to, { picture, nameOf }).flatMap((patched) => heldIn(picture, patched).flatMap(({ position }) => (position ? [position.pan / MOST] : [])).slice(0, 1)) : [];
    },
    /** Gives the fixtures with no intensity 100%, so that a colour shows. An intensity that the programmer has stays, also when it is 0. */
    light: async (to: readonly Taker[], intensity: Control): Promise<Command[]> => {
      const from = now();
      const isDark = ({ held, now: value }: Control) => !held && value !== null && "Amount" in value && value.Amount.at === 0;
      if (!from || (!intensity.mixed && !isDark(intensity))) return [];
      const full: Value = { Intensity: MOST };
      if (!intensity.mixed) return to.map((ref) => ({ SetProperty: { target: takerOf(ref, from), value: full } }));
      const dark = await Promise.all(patchedOf(to, from).map(async (patched) => {
        if (heldIn(from.picture, patched).some((light) => light.intensity !== null)) return [];
        const own = (await controlsOf(patched.fixture)).find(({ of }) => of === "Intensity");
        return own && isDark(own) ? [memberOf(patched.fixture)] : [];
      }));
      const members = dark.flat();
      return members.length > 0 ? [{ SetProperty: { target: { Members: { members } }, value: full } }] : [];
    },
    /** The part of the colour that the programmer has for these fixtures, in percent. Undefined: they differ. `has`: how many of them have a colour. */
    heldPart: (to: readonly Taker[], part: keyof PercentColour, has: number): number | undefined => {
      const picture = engine.picture();
      if (!picture) return undefined;
      const colours = patchedOf(to, { picture, nameOf }).map((patched) => heldIn(picture, patched).flatMap(({ colour }) => (colour ? [Math.round((colour[part] * 100) / MOST)] : []))).filter((list) => list.length > 0);
      const values = new Set([...colours.flat(), ...(colours.length < has ? [0] : [])]);
      return values.size === 1 ? [...values][0] : undefined;
    },
    /** Sends the commands of 1 gesture. A fixture that does not have the control refuses it. The answer says why only when the engine refused each command. */
    send: async (commands: readonly Command[]): Promise<string | undefined> => {
      const step = engine.newStep();
      const whys = (await Promise.all(commands.map((command) => engine.command(command, step)))).map((reply) => commandError(reply));
      return whys.includes(undefined) ? undefined : whys[0];
    },
  };
}

/** How many cues have values or an FX for this group. */
export const cuesOf = (picture: Picture | undefined, group: string) => (picture?.cues ?? []).filter((saved) => "cue" in saved && [...(saved.cue.groups ?? []), ...(saved.cue.fx ?? [])].some((entry) => entry.group === group)).length;

/** What the programmer has a value for: the ids of the fixtures, and the names of the groups with a value of their own. */
export function createHeld(engine: Engine): Accessor<{ fixtures: ReadonlySet<number>; groups: ReadonlySet<string> }> {
  return createMemo(() => {
    const picture = engine.picture();
    return {
      fixtures: new Set((picture?.patch ?? []).filter((patched) => heldIn(picture!, patched).length > 0).map(({ fixture }) => fixture)),
      groups: new Set((picture?.programmer.groups ?? []).map(({ group }) => group)),
    };
  });
}
