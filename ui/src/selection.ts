// The selection of the programmer, and what its three views share: the Programmer, Attribute and the Fixture selection (PROGRAMMER-LAYOUT).
import { createEffect, createMemo, createSignal, type Accessor, type Signal } from "solid-js";
import type { Act, Engine, SelectPress } from "./engine";
import type { Band, Grouped, Member, Patched } from "./engine-api";
import { NOTHING_SELECTED, type Programmed } from "./picture";
import { commandError } from "./refusals";
import type { Off } from "./kit/index";

/** The attribute that the Programmer shows. */
export type Attribute = Programmed["attribute"];

/**
 * The fixtures that the values of the programmer go to, in the order of selection. `group` names the group when its button selected them.
 * `shows` is the first one that has the attribute, and `alike` has the fixtures with its type and its mode: the value of a channel goes to them.
 */
export type Selection = Omit<Programmed, "attribute">;

/** The patched fixture of a member of a group: a light member gives the fixture that has the light. */
export const fixtureOf = (member: Member, patch: readonly Patched[]): Patched | undefined =>
  patch.find((each) => ("Fixture" in member ? each.fixture === member.Fixture.fixture : member.Light.light >= each.first && member.Light.light < each.first + each.lights));

/** The patched fixtures of a group, in its order: a light member gives the fixture that has the light. */
export function fixturesOf(group: Grouped, patch: readonly Patched[]): number[] {
  const fixtures = group.members.flatMap((member) => fixtureOf(member, patch)?.fixture ?? []);
  return [...new Set(fixtures)];
}

/** The selected fixture whose controls the Programmer shows: the first one that has the attribute. */
export const shownOf = (engine: Engine, selection: Selection): Patched | undefined => engine.picture()?.patch.find((each) => each.fixture === selection.shows);

/** The first selected fixture, when the patch has it. */
export const firstOf = (engine: Engine, selection: Selection): Patched | undefined => engine.picture()?.patch.find((each) => each.fixture === selection.fixtures[0]);

/** Why a control is off while no fixture and no group is selected. A group takes light before it has a fixture. */
export const UNSELECTED = "Select a fixture or a group";
export const unselected = (engine: Engine, selection: Selection) => (firstOf(engine, selection) === undefined && selection.group === null ? UNSELECTED : undefined);
/** The fixture whose channels the view Channels shows: the first one, because a channel number means another channel in another mode (decisions/layout.md). */
const ofChannels = (engine: Engine, selection: Selection) => firstOf(engine, selection);
/** Tells the engine what the hand did. It gives the reason of a refusal, or an empty text. */
export const program = async (engine: Engine, act: Act): Promise<string> => commandError(await engine.program(act)) ?? "";

/** A palette by its kind and name. Its number is its place in the palettes of its kind, from 1 (Q21). */
export interface PaletteOf {
  kind: "colour_palette" | "position_palette";
  name: string;
}

/** The kind of a palette as the engine names it. */
export const PALETTE_KINDS = { colour_palette: "Colour", position_palette: "Position" } as const;

/** Whether the last change on the MIDI controller set this value: its fader has the ring (APC-PROGRAMMER). A channel can have more than one fader, each with its own values. */
export const hasRing = ({ selection }: ProgrammerState, value: Exclude<Programmed["ring"][number], object> | { control: number } | { channel: number; band?: Band }): boolean =>
  selection[0]().ring.some((each) => (typeof each === "string" || typeof value === "string" ? each === value : "control" in value ? "Control" in each && each.Control === value.control : "Channel" in each && each.Channel.channel === value.channel && (value.band === undefined || each.Channel.band.low === value.band.low)));

/** What the three views of the programmer share. It stays while the desk shows another layout. The engine holds the selection, the attribute and the page of Channels, and this window holds the rest. */
export interface ProgrammerState {
  selection: [selected: Accessor<Selection>, press: (press: SelectPress) => void];
  /** The Fade of the programmer in seconds: the time of each palette that the operator applies (M22, A 64) and of Release (A 65). A fader move goes to the output at once. */
  fade: Signal<number>;
  attribute: [shown: Accessor<Attribute>, show: (attribute: Attribute) => void];
  /** The name of the group whose grid the Programmer shows: the group that the operator selected last. */
  grid: Signal<string | undefined>;
  /** "Used by": off, on with no palette, or on with the palette whose list shows. */
  using: Signal<"off" | "on" | PaletteOf>;
  /** The selected channels of the attribute Channels. */
  picks: [picked: Accessor<number[]>, pick: (channels: number[]) => void];
}

export function createProgrammer(engine: Engine): ProgrammerState {
  const programmed = createMemo(() => engine.picture()?.programmer ?? NOTHING_SELECTED);
  const press = (press: SelectPress) => void engine.select(press);
  const attribute = createMemo(() => programmed().attribute);
  const grid = createSignal<string>();
  const group = createMemo(() => programmed().group);
  createEffect(() => {
    const selected = group();
    if (selected !== null) grid[1](selected);
  });
  const using: ProgrammerState["using"] = createSignal<"off" | "on" | PaletteOf>("off");
  /** The picks are for one selection, and for the type and the mode of its first fixture. After a change of these, no channel is selected. */
  const of = createMemo(() => {
    const first = ofChannels(engine, programmed());
    return JSON.stringify([programmed().fixtures, first?.maker, first?.model, first?.mode]);
  });
  const [stored, store] = createSignal<{ of?: string; channels: number[] }>({ channels: [] });
  const picks = createMemo(() => (stored().of === of() ? stored().channels : []));
  return { selection: [programmed, press], fade: createSignal(0), attribute: [attribute, (attribute) => press({ Attribute: { attribute } })], grid, using, picks: [picks, (channels) => store({ of: of(), channels })] };
}

/** "Used by" works while the Programmer shows the palettes, because its list shows there. */
const usingPalettes = ({ attribute, using }: ProgrammerState): boolean => attribute[0]() === "Palettes" && using[0]() !== "off";

/** Why a palette button is off. While "Used by" is pressed, it needs no selection. */
export const paletteOff = (engine: Engine, programmer: ProgrammerState): Off | undefined =>
  usingPalettes(programmer) ? undefined : unselected(engine, programmer.selection[0]());

/**
 * A press on a palette button: while "Used by" is pressed it shows the list of the palette, else each selected fixture gets the palette with the Fade.
 * It gives the reason of a refusal, or an empty text.
 */
export async function pressPalette(engine: Engine, programmer: ProgrammerState, { kind, name }: PaletteOf): Promise<string> {
  if (usingPalettes(programmer)) {
    programmer.using[1]({ kind, name });
    return "";
  }
  return program(engine, { Apply: { kind: PALETTE_KINDS[kind], name, fade: programmer.fade[0]() } });
}
