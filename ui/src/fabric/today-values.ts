// The messages of today for the values of the programmer. The engine will take a value of `choices` as it is (Values 5): then most of this file goes.
import { createMemo, untrack, type Accessor } from "solid-js";
import type { Engine } from "../engine";
import type { Command, HeldLight, Member, Position, Target, Value } from "../engine-api";
import type { Picture } from "../picture";
import { commandError } from "../refusals";
import { grouped } from "./grouped";
import { ALL, placeOf, type Control, type Is, type Of, type PercentColour, type Ref, type Taker, type What } from "./things";
import { fixturesOf, memberOf, type Now } from "./today";
import type { Topics } from "./watch";

export type { Taker } from "./things";
const MOST = 65535;
/** A part of `most` as the engine takes it today: from 0 to 65535. */
const wide = (at: number, most = 100) => (most > 0 ? Math.max(0, Math.min(MOST, Math.round((at * MOST) / most))) : 0);
const FLASHES = ["Strobe", "Pulse", "RampUp", "RampDown"];

/** Where a value goes. */
export const takerOf = ({ kind, id, parts }: Taker, { picture: { patch }, nameOf, inAll }: Now): Target => {
  const own = parts && patch.find(({ fixture }) => fixture === id);
  if (own) return { Members: { members: membersOf({ ...own, parts }) } };
  if (kind === "Fixture") return { Fixture: { fixture: id } };
  return id === ALL.id ? { Members: { members: (inAll?.() ?? patch.map(({ fixture }) => fixture)).map(memberOf) } } : { Group: { group: nameOf({ kind, id }) } };
};
/** The patched fixtures of these targets, each 1 time, with the selected pixels of a panel: in the order of the show, or of the group when it is the only target. */
function patchedOf(to: readonly Taker[], { picture: { patch, groups }, nameOf, inAll }: Now) {
  const ids = new Set(to.flatMap(({ kind, id }) => {
    if (kind === "Fixture") return [id];
    if (id === ALL.id) return inAll?.() ?? patch.map(({ fixture }) => fixture);
    const group = groups.find(({ name }) => name === nameOf({ kind, id }));
    return group ? fixturesOf(group, patch) : [];
  }));
  const places = new Map([...ids].map((id, at) => [id, at]));
  const own = patch.filter(({ fixture }) => ids.has(fixture));
  if (to.length === 1) own.sort((one, other) => places.get(one.fixture)! - places.get(other.fixture)!);
  return own.map((patched): Patched => ({ ...patched, parts: to.find(({ kind, id }) => kind === "Fixture" && id === patched.fixture)?.parts }));
}
/** A patched fixture. `parts`: only these pixels of it. */
type Patched = Picture["patch"][number] & { parts?: readonly number[] | undefined };
const lightsOf = ({ first, lights, panel, parts }: Patched) => (parts && panel ? parts.map((part) => { const { column, row } = placeOf(part); return first + row * panel.columns + column; }) : Array.from({ length: lights }, (_, each) => first + each));
/** The fixture, or its selected pixels. */
const membersOf = (patched: Patched): Member[] => (patched.parts ? lightsOf(patched).map((light) => ({ Light: { light } })) : [memberOf(patched.fixture)]);
/** The groups of these targets that have no fixture. The engine keeps a value for the group itself, and a fixture that comes into the group takes it. */
const emptyOf = (to: readonly Taker[], now: Now) => to.filter((ref) => ref.kind === "Group" && ref.id !== ALL.id && patchedOf([ref], now).length === 0).map((ref) => ({ Group: { group: now.nameOf(ref as Ref<"Group">) } }));
/** A fixture, a light, or a group with no fixture. */
export type Place = Member | ReturnType<typeof emptyOf>[number];
const heldIn = (picture: Pick<Picture, "lights">, patched: Patched): HeldLight[] => { const own = new Set(lightsOf(patched)); return picture.lights.filter(({ light }) => own.has(light)); };

/** The lamp `part` of each fixture. */
const lampsOf = (fixtures: readonly Patched[], part: number): Target => ({ Members: { members: fixtures.flatMap(({ first, lights }) => (part <= lights ? [{ Light: { light: first + part - 1 } }] : [])) } });

/** The commands for 1 value of each place. Fixtures with the same value share 1 command, and when all have the same one, it goes to the targets themselves: a group then has it too. */
function eachOf(to: readonly Taker[], now: Now, values: readonly (readonly [Place, Value])[]): Command[] {
  const same = [...grouped(values, ([, value]) => JSON.stringify(value)).values()];
  if (same.length === 1) return to.map((ref) => ({ SetProperty: { target: takerOf(ref, now), value: same[0]![0]![1] } }));
  return same.flatMap((list) => {
    const members = list.flatMap(([place]) => ("Group" in place ? [] : [place]));
    const groups = list.flatMap(([place]) => ("Group" in place ? [place] : []));
    const targets: Target[] = [...(members.length > 0 ? [{ Members: { members } }] : []), ...groups];
    return targets.map((target) => ({ SetProperty: { target, value: list[0]![1] } }));
  });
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

/** The channel and the byte of a choice that moves a wheel or a prism. */
function byteOf(what: What, own: Control | undefined): readonly [number, number] | undefined {
  if (!("Choice" in what)) return undefined;
  const { is, amount } = what.Choice;
  const pictureOf = (each: Is) => (typeof each === "object" && "Shake" in each ? each.Shake.picture : undefined);
  const range = own?.ranges.find(({ what: each }) => "Choice" in each && (pictureOf(is) ? pictureOf(each.Choice.is) === pictureOf(is) : isSame(each.Choice.is, is)));
  if (range?.channel === undefined || !range.values) return undefined;
  const [from, to] = range.values;
  return [range.channel, Math.round(from + ((to - from) * (range.amount ? (amount ?? 50) : 50)) / 100)];
}
/** The channel of the wheel or the prism that a choice moves. */
const movedBy = (own: Control | undefined) => own?.ranges.find(({ channel }) => channel !== undefined)?.channel;

/** 1 axis or both of where a fixture looks, as parts of its travel from 0 to 1. */
export type Aim = { pan: number; tilt: number };
export type Aimed = readonly [Place, Aim];
/** The travel in degrees of the 2 positions of `Spread`. */
const SPREAD_TRAVEL: Aim = { pan: 540, tilt: 270 };
/** Aims that are this near to a line are on it: the engine rounds each one. */
export const NEAR = 0.0001;

/** What the hand did with the values of the selected fixtures and groups, as commands. */
export function createOrders(engine: Engine, once: Topics["once"], nameOf: Now["nameOf"], inAll?: Now["inAll"]) {
  const now = (): Now | undefined => { const picture = untrack(engine.picture); return picture && { picture, nameOf, inAll }; };
  const controlsOf = async (fixture: number) => { const answer = await once({ choices: [{ kind: "Fixture", id: fixture }] }); return answer && "Choices" in answer ? answer.Choices.controls : []; };
  /** The fixtures of the targets, and the control `of` as each of their types has it. */
  const typesOf = async (to: readonly Taker[], of: Of, from: Now, part?: number) => {
    const types = [...grouped(patchedOf(to, from), ({ maker, model, mode }) => JSON.stringify([maker, model, mode])).values()];
    return Promise.all(types.map(async (fixtures) => ({ fixtures, own: (await controlsOf(fixtures[0]!.fixture)).find((control) => isSame(control.of, of) && control.part === part) })));
  };

  /** The spread of a group whose fixtures look along a line in its order. Undefined: they do not, or 2 types have different travels. */
  const lineOf = async (to: readonly Taker[], aims: readonly Aimed[], from: Now): Promise<Command | undefined> => {
    const [group, ...more] = to;
    const [first, last] = [aims[0]?.[1], aims.at(-1)?.[1]];
    if (group?.kind !== "Group" || group.id === ALL.id || more.length > 0 || !first || !last || aims.length !== patchedOf(to, from).length) return undefined;
    const isLine = (axis: keyof Aim) => aims.every(([, aim], at) => Math.abs(aim[axis] - first[axis] - ((last[axis] - first[axis]) * at) / Math.max(1, aims.length - 1)) < NEAR);
    if (isSame(first, last) || !isLine("pan") || !isLine("tilt")) return undefined;
    const [travel, ...others] = (await typesOf(to, "Position", from)).map(({ own }) => own?.travel);
    if (!travel || others.some((other) => !isSame(other, travel))) return undefined;
    const ends = [first, last].map(({ pan, tilt }) => ({ pan: (pan * travel.pan) / SPREAD_TRAVEL.pan, tilt: (tilt * travel.tilt) / SPREAD_TRAVEL.tilt }));
    if (ends.some(({ pan, tilt }) => pan > 1 || tilt > 1)) return undefined;
    const [start, end] = ends.map(({ pan, tilt }): Value => ({ Position: { pan: wide(pan, 1), tilt: wide(tilt, 1) } }));
    return { Spread: { group: nameOf(group as Ref<"Group">), from: start!, to: end! } };
  };

  /** Sets a value as `choices` has it. */
  const set = async (to: readonly Taker[], control: Control, what: What): Promise<Command[]> => {
    const { of, most, part } = control;
    const from = now();
    if (!from) return [];
    if (part !== undefined) {
      const types = await typesOf(to, of, from, part);
      return types.flatMap(({ fixtures, own }) => { const value = valueOn(what, most, own); return value ? [{ SetProperty: { target: lampsOf(fixtures, part), value } }] : []; });
    }
    if ("Raw" in what) { const { channel, value } = what.Raw; return to.map((ref) => ({ SetChannels: { target: takerOf(ref, from), channels: [[channel, channel]], value } })); }
    const isPlain = "Amount" in what || "Colour" in what;
    if (isPlain) { const value = valueOn(what, most, undefined)!; return to.map((ref) => ({ SetProperty: { target: takerOf(ref, from), value } })); }
    const types = await typesOf(to, of, from);
    const members = (fixtures: readonly Patched[]): Target => ({ Members: { members: fixtures.flatMap(membersOf) } });
    const bytes = types.flatMap(({ fixtures, own }) => { const byte = byteOf(what, own); return byte ? [{ SetChannels: { target: members(fixtures), channels: [[byte[0], byte[0]]], value: byte[1] } } satisfies Command] : []; });
    // A value of the channel is above the gobo, so it goes when the gobo comes.
    const still = types.flatMap(({ fixtures, own }) => { const channel = movedBy(own); return channel !== undefined && !byteOf(what, own) ? [{ ReleaseFixtureChannels: { target: members(fixtures), channels: [[channel, channel]], fade: 0 } } satisfies Command] : []; });
    const values: (readonly [Place, Value])[] = types.flatMap(({ fixtures, own }) => { const value = byteOf(what, own) ? undefined : valueOn(what, most, own); return value ? fixtures.flatMap(membersOf).map((member) => [member, value] as const) : []; });
    const planned = types.length === 0 ? valueOn(what, most, control) : undefined;
    if (planned) values.push(...emptyOf(to, from).map((group) => [group, planned] as const));
    return [...bytes, ...still, ...(values.length > 0 ? eachOf(to, from, values) : [])];
  };

  return {
    set,
    /** Sets a value for each fixture: `what` gets its place in the row, from 0 to 1. A group with no fixture gets the first one. */
    spread: async (to: readonly Taker[], control: Control, what: (part: number) => What): Promise<Command[]> => {
      const from = now();
      const row = from ? patchedOf(to, from).flatMap(({ fixture, parts }): Taker[] => (parts ? parts.map((part) => ({ kind: "Fixture", id: fixture, parts: [part] })) : [{ kind: "Fixture", id: fixture }])) : [];
      const [group, ...more] = to;
      const ends = [valueOn(what(0), control.most, undefined), valueOn(what(1), control.most, undefined)] as const;
      // The engine keeps the 2 ends for a group, so a cue has them for the fixtures of the group at each time.
      if (from && row.length > 1 && more.length === 0 && group?.kind === "Group" && group.id !== ALL.id && control.part === undefined && movedBy(control) === undefined && ends[0] && ends[1])
        return [{ Spread: { group: nameOf(group as Ref<"Group">), from: ends[0], to: ends[1] } }];
      const each = await Promise.all(row.map((each, at) => set([each], control, what(row.length > 1 ? at / (row.length - 1) : 0))));
      const planned = from ? to.filter((ref) => emptyOf([ref], from).length > 0) : [];
      return [...each.flat(), ...(planned.length > 0 ? await set(planned, control, what(0)) : [])];
    },
    release: async (to: readonly Taker[], control: Control): Promise<Command[]> => {
      const from = now();
      if (!from) return [];
      const { of, part } = control;
      if (part !== undefined) return [{ ReleaseProperty: { target: lampsOf(patchedOf(to, from), part), property: of } } as Command];
      const types = movedBy(control) === undefined ? [] : await typesOf(to, of, from);
      const moved = types.flatMap(({ fixtures, own }) => { const channel = movedBy(own); return channel === undefined ? [] : [{ ReleaseFixtureChannels: { target: { Members: { members: fixtures.flatMap(membersOf) } }, channels: [[channel, channel]], fade: 0 } } as Command]; });
      return [...moved, ...to.map((ref) => {
        const target = takerOf(ref, from);
        return typeof of === "object" && "Raw" in of ? { ReleaseFixtureChannels: { target, channels: [[of.Raw, of.Raw]], fade: 0 } } : { ReleaseProperty: { target, property: of } };
      })] as Command[];
    },
    /** Sets 1 part of the colour. Each light keeps the other parts that it has, and a light with no value starts from no colour. */
    part: async (to: readonly Taker[], part: keyof PercentColour, at: number): Promise<Command[]> => {
      const from = now();
      if (!from) return [];
      const colours = new Map(from.picture.lights.map(({ light, colour }) => [light, colour]));
      const lights = patchedOf(to, from).flatMap(lightsOf);
      const next = (colour: HeldLight["colour"] | undefined): Value => ({ Colour: { ...(colour ?? { red: 0, green: 0, blue: 0 }), [part]: wide(at) } });
      const ofGroup = (name: string) => from.picture.programmer.groups.find(({ group }) => group === name)?.held.colour;
      return eachOf(to, from, [...lights.map((light) => [{ Light: { light } }, next(colours.get(light))] as const), ...emptyOf(to, from).map((place) => [place, next(ofGroup(place.Group.group))] as const)]);
    },
    /** Sets where each fixture looks. A group whose fixtures look along a line gets the 2 ends, so a cue has them for the fixtures of the group at each time. */
    aim: async (to: readonly Taker[], aims: readonly Aimed[]): Promise<Command[]> => {
      const from = now();
      if (!from) return [];
      const line = await lineOf(to, aims, from);
      return line ? [line] : eachOf(to, from, aims.map(([place, { pan, tilt }]) => [place, { Position: { pan: wide(pan, 1), tilt: wide(tilt, 1) } satisfies Position }]));
    },
    /** Where each fixture with pan or tilt looks now. A group with no fixture and no position is in the middle. */
    aims: async (to: readonly Taker[]): Promise<readonly Aimed[]> => {
      const from = now();
      if (!from) return [];
      const moving = await Promise.all(patchedOf(to, from).map(async (patched) => {
        const held = heldIn(from.picture, patched).find(({ position }) => position)?.position;
        if (held) return [memberOf(patched.fixture), { pan: held.pan / MOST, tilt: held.tilt / MOST }] as const;
        const own = (await controlsOf(patched.fixture)).find(({ of }) => of === "Position");
        if (!own?.travel || !own.now || !("Position" in own.now)) return undefined;
        const { travel, now: { Position: { Angles } } } = own;
        return [memberOf(patched.fixture), { pan: travel.pan > 0 ? Angles.pan / travel.pan : 0, tilt: travel.tilt > 0 ? Angles.tilt / travel.tilt : 0 }] as const;
      }));
      const groups = emptyOf(to, from).map((place) => {
        const held = from.picture.programmer.groups.find(({ group }) => group === place.Group.group)?.held.position;
        return [place, held ? { pan: held.pan / MOST, tilt: held.tilt / MOST } : { pan: 0.5, tilt: 0.5 }] as const;
      });
      return [...moving.filter((each) => each !== undefined), ...groups];
    },
    /** The pan or tilt of each fixture with a position in the programmer, as a part of its travel. */
    heldAxis: (to: readonly Taker[], axis: keyof Aim): number[] => {
      const picture = engine.picture();
      return picture ? patchedOf(to, { picture, nameOf }).flatMap((patched) => heldIn(picture, patched).flatMap(({ position }) => (position ? [position[axis] / MOST] : [])).slice(0, 1)) : [];
    },
    /** The part of the colour that the programmer has for these fixtures, in percent. Undefined: they differ. `has`: how many of them have a colour. */
    heldPart: (to: readonly Taker[], part: keyof PercentColour, has: number): number | undefined => {
      const picture = engine.picture();
      if (!picture) return undefined;
      const colours = patchedOf(to, { picture, nameOf }).map((patched) => heldIn(picture, patched).flatMap(({ colour }) => (colour ? [Math.round((colour[part] * 100) / MOST)] : []))).filter((list) => list.length > 0);
      const values = new Set([...colours.flat(), ...(colours.length < has ? [0] : [])]);
      return values.size === 1 ? [...values][0] : undefined;
    },
    /** Sends the commands of the gesture `step`. A fixture that does not have the control refuses it. The answer says why only when the engine refused each command. */
    send: async (commands: readonly Command[], step: number): Promise<string | undefined> => {
      const whys = (await Promise.all(commands.map((command) => engine.command(command, step)))).map((reply) => commandError(reply));
      return whys.includes(undefined) ? undefined : whys[0];
    },
  };
}

/** How many cues have values or an FX for this group. */
export const cuesOf = (picture: Picture | undefined, group: number) => (picture?.cues ?? []).filter((saved) => "cue" in saved && saved.groups.includes(group)).length;

/** What the programmer has a value for: the ids of the fixtures, and the names of the groups with a value of their own. */
export function createHeld(engine: Engine, counts: (held: HeldLight) => boolean = () => true): Accessor<{ fixtures: ReadonlySet<number>; groups: ReadonlySet<string> }> {
  // Each part in its own memo: a picture with new DMX values alone calculates nothing here.
  const patch = createMemo(() => engine.picture()?.patch);
  const lights = createMemo(() => engine.picture()?.lights ?? []);
  const groups = createMemo(() => engine.picture()?.programmer.groups);
  return createMemo(() => ({
    fixtures: new Set((patch() ?? []).filter((patched) => heldIn({ lights: lights() }, patched).some(counts)).map(({ fixture }) => fixture)),
    groups: new Set((groups() ?? []).filter(({ held }) => counts(held)).map(({ group }) => group)),
  }));
}
