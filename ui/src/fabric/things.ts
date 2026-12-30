// What a widget knows of the show and of the desk. Only data: `today.ts` makes it from the messages of the engine.
import type { ChannelFunction, ChannelNumbers, ChannelRun, Form, ModeSize, Panel, Wiring } from "../engine-api";

/** The things of the show. Each one has an id, which stays while the thing is there. */
export interface Things {
  /** `runs` are its channels over all universes, counted from 0. `form` is its general shape, as soon as the engine told it. `panel`: it is a pixel panel. */
  Fixture: { id: number; name: string; type: TypeName; mode: string; at: ChannelNumbers; channels: number; runs: ChannelRun[]; form: Form | undefined; panel: Panel | null };
  /** `fixtures` are the ids of its fixtures, also of those with only some of their heads in the group. */
  Group: { id: number; name: string; fixtures: number[] };
  /** `works`: the engine sends to it now. */
  Output: { id: number; name: string; universes: number[]; works: boolean };
  Screen: { id: number; name: string; data: string };
}
export type Kind = keyof Things;
export type Ref<K extends Kind = Kind> = { kind: K; id: number };

/** The group of all fixtures. The desk has it always, so it is in no list of groups. */
export const ALL: Ref<"Group"> = { kind: "Group", id: 0 };

/** What a control of the selected fixtures changes. */
export type Of = "Intensity" | "Colour" | "Position" | { Gobo: number } | { Control: number } | { Raw: number };
/** A value for fixtures or groups. The parts of a colour are in percent. */
export type What = { Amount: { of: Of; at: number } } | { Colour: { red: number; green: number; blue: number } };
/** A control that the selected fixtures have, as the engine says it. `has` of the `from` selected fixtures have it. `now` is null when the light has no value of this control. `held`: the programmer has a value for it. */
export interface Control {
  of: Of;
  name: string;
  group: string;
  unit?: string;
  most?: number;
  ranges: readonly { name: string }[];
  travel?: { pan: number; tilt: number };
  has: number;
  from: number;
  now: What | { Choice: unknown } | { Raw: unknown } | { Angles: unknown } | null;
  mixed: boolean;
  held: boolean;
}
export interface Choices {
  id: number;
  controls: readonly Control[];
}

/** The word for each kind of thing that the operator can select and hold. */
export const WORD_OF = { Fixture: "fixture", Group: "group" } as const satisfies Partial<Record<Kind, string>>;
export type Holdable = keyof typeof WORD_OF;

/** A name without its number: "Mover" for "Mover 2". */
export const baseOf = (name: string) => name.replace(/ \d+$/, "");

/** The first name for a new group that no group has. */
export function freeName(groups: readonly { name: string }[]) {
  let number = groups.length + 1;
  while (groups.some(({ name }) => name === `Group ${number}`)) number++;
  return `Group ${number}`;
}

/** What names a fixture type. */
export interface TypeName {
  maker: string;
  model: string;
}
/** A mode of a fixture type, with its channels in their order. */
export interface Mode {
  name: string;
  channels: readonly { name: string; does: ChannelFunction }[];
}
/** A fixture type of the library. `kind` is the name of its kind, for example "Moving Head". `mode` is the place in `modes` of the mode that the engine proposes for a new fixture. */
export interface FixtureType extends TypeName {
  kind: string;
  modes: readonly ModeSize[];
  mode: number;
}
/** Fixtures that are not in the show yet: how many, and a type with its mode, or a pixel panel. `channels` is the size of 1 of them. */
export interface NewFixtures {
  kind: "Fixture";
  name: string;
  of: (TypeName & { mode: string }) | { panel: Panel };
  channels: number;
  quantity: number;
  /** The names of the groups that they go into. A group that is not there is a new one. */
  into: readonly string[];
}
/** What the operator can hold and put down: things of the show, a number of copies of them, or new ones. */
export type Items = { refs: readonly Ref<"Fixture">[] } | { copies: readonly Ref<"Fixture">[]; quantity: number } | { new: NewFixtures };
/** The things of the show that he holds or copies. */
export const refsOf = (items: Items) => ("refs" in items ? items.refs : "copies" in items ? items.copies : undefined);

/** A change of the show. */
export type Edit = { Put: { kind: "Group"; is: Pick<Things["Group"], "name" | "fixtures"> } } | { Set: { of: Ref<"Group">; to: { name: string } } } | { Remove: Ref } | { Do: Deed };
/** The settings of a pixel panel that get another value. */
export type PanelChange = Partial<Omit<Panel, "wiring">> & { wiring?: Partial<Wiring> };
/** What each deed says. */
export interface Deeds {
  Move: { fixtures: readonly Ref[]; at: ChannelNumbers; inLine?: boolean };
  Patch: { fixtures: NewFixtures; at: ChannelNumbers };
  Copy: { fixtures: readonly Ref[]; at: ChannelNumbers; quantity: number };
  Rename: { fixtures: readonly Ref[]; name: string };
  /** The fixtures go into the group, or out of it. The other ones in it stay. */
  Join: { fixtures: readonly Ref[]; group: Ref<"Group"> };
  Leave: { fixtures: readonly Ref[]; group: Ref<"Group"> };
  ChangeType: { fixtures: readonly Ref[]; type: TypeName; mode: string };
  ChangePanel: { fixtures: readonly Ref[]; to: PanelChange };
  CloseGaps: { lines: readonly (readonly Ref[])[] };
}
/**
 * A change that only the engine can calculate, from what the hand did.
 * Move: the first fixture, by its address, goes to `at`, and the others keep their distance to it, or with `inLine` they follow with no gap. Patch: the first new fixture goes to `at`, and each other one to the next free place.
 * Copy: the copies have the type, the mode, the options and the groups of their fixture. Rename: more than 1 fixture get the name with a number.
 * CloseGaps: the first fixture of each line stays, and the others follow it with no gap.
 */
export type Deed = { [K in keyof Deeds]: { [Name in K]: Deeds[K] } }[keyof Deeds];
/** `why`: the engine refused it, in words. `whys` has the words for each edit. `made`: the new things. */
export type Answer = { why?: string | undefined; whys?: readonly (string | undefined)[] | undefined; made?: readonly Ref[] | undefined };

/** What the operator does now. It is no change of the show, but for Undo. */
export type Act = "Blackout" | "Go" | "Grand Master" | "Release" | "Stop all" | "Tap" | "Undo";

/** What the desk does now. Each part is on its own: a widget that reads one draws only when this part changes. */
export interface Live {
  readonly blackout: boolean;
  /** The Grand Master in percent. */
  readonly master: number;
  /** The programmer holds a value. */
  readonly holds: boolean;
  /** The cue stack that Go works on: the one that he started last, of those with cue timing. */
  readonly stack: number | undefined;
  /** A cue stack plays, or an output sends a test. */
  readonly runs: boolean;
  /** The tempo in beats per minute. */
  readonly tempo: number;
  /** The beat of the bar, from 0 to 3. */
  readonly beat: number;
  /** The input that gives the tempo. Undefined while Tap sets it. */
  readonly tempoFrom: string | undefined;
  /** There is a change that Undo takes back. */
  readonly undo: boolean;
  /** How many universes the desk has. */
  readonly universes: number;
  /** The state of the rig: its lamp and its words. */
  readonly rig: { lamp: "ok" | "warn" | "danger"; says: string };
  /** Why an act does nothing now. */
  readonly off: (act: Act) => string | undefined;
}
