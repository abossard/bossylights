// What a widget knows of the show and of the desk. Only data: `today.ts` makes it from the messages of the engine.
import type { outputParts } from "../picture";
import type { ChannelFunction, ChannelNumbers, ChannelRun, Form, MadeChannel, ModeSize, Naming, Panel, Steps, Wiring } from "../engine-api";

/** What a step of Undo did. */
export type Did = NonNullable<Steps["undo"]>;

/** The things of the show. Each one has an id, which stays while the thing is there. */
export interface Things {
  /** `runs` are its channels over all universes, counted from 0. `form` is its general shape, as soon as the engine told it. `panel`: it is a pixel panel. */
  /** `number`: the operator sees it and selects by it. `stacks`: the cue stacks with a value for it, also by one of its groups. */
  Fixture: { id: number; number: number; stacks: number[]; name: string; type: TypeName; mode: string; at: ChannelNumbers; channels: number; runs: ChannelRun[]; form: Form | undefined; panel: Panel | null };
  /** `fixtures` are the ids of its fixtures, also of those with only some of their heads in the group. */
  Group: { id: number; name: string; fixtures: number[] };
  /** `works`: the engine sends to it now. `parts`: the name for a narrow place, see `outputParts`. */
  Output: { id: number; name: string; parts: ReturnType<typeof outputParts>; universes: number[]; works: boolean };
  Screen: { id: number; name: string; data: string };
}
export type Kind = keyof Things;
export type Ref<K extends Kind = Kind> = { kind: K; id: number };

/** The number of a pixel of a panel, as the engine counts them. The column and the row count from 0. */
const ROW = 1024;
export const pixelAt = (column: number, row: number) => 1 + row * ROW + column;
export const placeOf = (pixel: number) => ({ column: (pixel - 1) % ROW, row: Math.floor((pixel - 1) / ROW) });
/** What a value goes to. `parts`: only these pixels of the panel. */
export type Taker = Ref<"Fixture" | "Group"> & { parts?: readonly number[] };

/** The group of all fixtures. The desk has it always, so it is in no list of groups. */
export const ALL: Ref<"Group"> = { kind: "Group", id: 0 };

/** What a control of the selected fixtures changes. */
export type Of = "Intensity" | "Colour" | "Position" | { Gobo: number } | { Control: number } | { Raw: number };
/** What a range of a control does, as the engine says it. */
export type Is = "Open" | { Gobo: { picture: string | null; slot: number } } | { Shake: { picture?: string | null; slot: number } } | { Turn: string } | { Prism: { faces: number } } | { Flash: { kind: string; random?: boolean } } | { Named: string };
export interface PercentColour { red: number; green: number; blue: number }
export interface Angles { pan: number; tilt: number }
/** A value for fixtures or groups. The parts of a colour and each amount are in percent, but the most of a control can be another number. Angles are in degrees from the start of the travel. */
export type What = { Amount: { of: Of; at: number } } | { Colour: PercentColour } | { Position: { Angles: Angles } } | { Choice: { of: Of; is: Is; amount?: number } } | { Raw: { channel: number; value: number } };
/** Values that he selects by a name, a colour or a picture. `amount`: a slider sets how much. `values`: the bytes at 0 and at 100 %. `channel`: the channel of a choice that moves a wheel or a prism. */
export interface Range {
  what: What;
  name: string;
  picture?: string;
  colours?: readonly (readonly [number, number, number])[];
  values?: readonly [number, number];
  channel?: number;
  amount?: boolean;
}
/** A control that the selected fixtures have, as the engine says it. `has` of the `from` selected fixtures have it. `now` is null when the light has no value of this control. `held`: the programmer has a value for it. `part`: the lamp of each fixture that it sets, from 1, when the lamps have a channel each. */
export interface Control {
  of: Of;
  part?: number;
  name: string;
  group: string;
  unit?: string;
  most?: number;
  ranges: readonly Range[];
  travel?: Angles;
  has: number;
  from: number;
  now: What | null;
  mixed: boolean;
  held: boolean;
}
export interface Choices {
  id: number;
  controls: readonly Control[];
  /** The colour wheel of a selected fixture is slower than its FX. */
  slower?: boolean;
}

/** The word for each kind of thing that the operator can select and hold. */
export const WORD_OF = { Fixture: "fixture", Group: "group" } as const satisfies Partial<Record<Kind, string>>;
export type Holdable = keyof typeof WORD_OF;

/** A name without its number: "Mover" for "Mover 2". */
export const baseOf = (name: string) => name.replace(/ \d+$/, "");

/** Numbers in short form: "1 to 3", "5". */
export function runsOf(numbers: readonly number[]) {
  const runs: [first: number, last: number][] = [];
  for (const number of [...numbers].sort((one, other) => one - other)) {
    const run = runs.at(-1);
    if (run && run[1] === number - 1) run[1] = number;
    else runs.push([number, number]);
  }
  return runs.map(([first, last]) => (first === last ? `${first}` : `${first} to ${last}`));
}
/** "universe 1", "universes 1, 3 to 5". */
export const universesText = (universes: readonly number[]) => `universe${universes.length === 1 ? "" : "s"} ${runsOf(universes).join(", ")}`;
/** With more gaps than this, the numbers are too long to read. */
const RUNS = 3;

/** The names of several things in 1 short text: "Wash 1 to 4", "Bar, Spot", "20 fixtures". `many` is the word for them. */
export function namesOf(names: readonly string[], many = "fixtures") {
  const [first = ""] = names;
  if (names.length < 2) return first;
  const base = baseOf(first);
  const runs = names.every((name) => name !== base && baseOf(name) === base) ? runsOf(names.map((name) => Number(name.slice(base.length + 1)))) : undefined;
  if (runs && runs.length <= RUNS) return `${base} ${runs.join(", ")}`;
  return names.length < 4 ? names.join(", ") : `${names.length} ${many}`;
}

/** The first name for a new thing with a `word` that no thing of the list has. */
export function freeName(list: readonly { name: string }[], word: string) {
  let number = list.length + 1;
  while (list.some(({ name }) => name === `${word} ${number}`)) number++;
  return `${word} ${number}`;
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
  /** The id of a type that the operator made. */
  made?: number;
  kind: string;
  modes: readonly ModeSize[];
  mode: number;
}
/** The group that new fixtures go into: with "None" they are in no group, and with nothing the engine makes a group with the name of the fixtures. */
export type GroupOfNew = Ref<"Group"> | "None" | undefined;
/** Fixtures that are not in the show yet: how many, and a type with its mode, or a pixel panel. `channels` is the size of 1 of them. */
export interface NewFixtures {
  kind: "Fixture";
  name: string;
  of: (TypeName & { mode: string }) | { panel: Panel };
  channels: number;
  quantity: number;
  /** The name of the group that they go into. With none, several of them go into the group with their name. */
  group?: string | undefined;
  /** The names of more groups that they go into, as a table gives them. A group that is not there is a new one. */
  into: readonly string[];
  /** The number of the first one, and each other one has the next number. With none, they get the numbers after the highest one. */
  number?: number | undefined;
  /** What the engine does with `name`. A row of a table keeps its name, and with no name it gets that of the type with a number. None of them goes into a group by its name. */
  naming?: Naming;
}
/** What the operator can hold and put down: things of the show, a number of copies of them, or new ones. */
export type Items = { refs: readonly Ref<"Fixture">[] } | { copies: readonly Ref<"Fixture">[]; quantity: number } | { new: NewFixtures };
/** The things of the show that he holds or copies. */
export const refsOf = (items: Items) => ("refs" in items ? items.refs : "copies" in items ? items.copies : undefined);

/** A change of the show. */
export type Edit = { Put: { kind: "Group"; is: Pick<Things["Group"], "fixtures"> } } | { Set: { of: Ref<"Group">; to: { name: string } } } | { Remove: Ref } | { Do: Deed };
/** The settings of a pixel panel that get another value. */
export type PanelChange = Partial<Omit<Panel, "wiring">> & { wiring?: Partial<Wiring> };
/** What each deed says. */
export interface Deeds {
  Move: { fixtures: readonly Ref[]; at: ChannelNumbers; inLine?: boolean };
  Patch: { fixtures: NewFixtures; at: ChannelNumbers };
  Copy: { fixtures: readonly Ref[]; at: ChannelNumbers; quantity: number };
  Rename: { fixtures: readonly Ref[]; name: string };
  /** The numbers from `first` on, in the order of the addresses. */
  Number: { fixtures: readonly Ref[]; first: number };
  /** The fixtures go into the group, or out of it. The other ones in it stay. */
  Join: { fixtures: readonly Ref[]; group: Ref<"Group"> };
  Leave: { fixtures: readonly Ref[]; group: Ref<"Group"> };
  ChangeType: { fixtures: readonly Ref[]; type: TypeName; mode: string };
  ChangePanel: { fixtures: readonly Ref[]; to: PanelChange };
  MakeType: { name: string; channels: MadeChannel[] };
  /** Each fixture of the type follows. */
  EditType: { id: number; name?: string; channels?: MadeChannel[] };
  CloseGaps: { lines: readonly (readonly Ref[])[] };
}
/**
 * A change that only the engine can calculate, from what the hand did.
 * Move: the first fixture, by its address, goes to `at`, and the others keep their distance to it, or with `inLine` they follow with no gap. Patch: the first new fixture goes to `at`, and each other one to the next free place.
 * Copy: the copies have the type, the mode, the options, the groups and the light in the cues of their fixture, and the next free names. Rename: more than 1 fixture get the name with a number.
 * CloseGaps: the first fixture of each line stays, and the others follow it with no gap.
 */
export type Deed = { [K in keyof Deeds]: { [Name in K]: Deeds[K] } }[keyof Deeds];
/** `cues`: how many cues use the copies. `why`: the engine refused it, in words. `whys` has the words for each edit. `groupWhys`: the new fixtures of this edit are in the show, but the engine refused a group of them. `made`: the new things. */
export type Answer = { why?: string | undefined; whys?: readonly (string | undefined)[] | undefined; groupWhys?: readonly (string | undefined)[] | undefined; made?: readonly Ref[] | undefined; cues?: number };

/** What the operator does now. It is no change of the show, but for Undo and Redo. */
export type Act = "Blackout" | "Go" | "Grand Master" | "Redo" | "Release" | "Stop all" | "Tap" | "Undo";

/** What the desk does now. Each part is on its own: a widget that reads one draws only when this part changes. */
export interface Live {
  readonly blackout: boolean;
  /** The Grand Master in percent. */
  readonly master: number;
  /** The programmer holds a value. */
  readonly holds: boolean;
  /** The cue stack that Go works on. */
  readonly stack: number | undefined;
  /** Stop all has something to stop: a cue stack, a song or a test. */
  readonly runs: boolean;
  /** The tempo in beats per minute. */
  readonly tempo: number;
  /** The beat of the bar, from 0 to 3. */
  readonly beat: number;
  /** The input that gives the tempo: VirtualDJ or Audio. Undefined while Tap sets it. */
  readonly tempoFrom: string | undefined;
  /** The taps that count: with the 4th one in a regular tempo, Tap sets the tempo. */
  readonly taps: number;
  readonly noBeat: boolean;
  /** What the change did that Undo takes back, in words. Undefined when there is none. */
  readonly undo: string | undefined;
  /** Undo changes the light now. */
  readonly undoLive: boolean;
  /** What the change did that Redo does again. */
  readonly redo: string | undefined;
  /** How many universes the desk has. */
  readonly universes: number;
  /** Why an act does nothing now. */
  readonly off: (act: Act) => string | undefined;
}
