// The selection of the programmer, and what its three views share: the Programmer, Attribute and the Fixture selection (PROGRAMMER-LAYOUT).
import { createSignal, type Signal } from "solid-js";
import type { Picks } from "./Channels";
import type { Engine } from "./engine";
import type { Command, Grouped, Member, Patched, Target } from "./engine-api";
import { commandError } from "./PlaybackControls";
import type { Off } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** The attributes, in the order of the view Attribute. The Programmer shows the one that is selected. */
export const ATTRIBUTES = ["Intensity", "Colour", "Position", "Beam", "FX", "Channels", "Palettes"] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

/**
 * The fixtures that the values of the programmer go to, in the order of selection. `group` names the group when its button selected them.
 * `applied` is true after a value is set: then the next press on a fixture starts a new selection, as in MagicQ.
 */
export interface Selection {
  fixtures: number[];
  group?: string;
  applied: boolean;
}

export const NONE: Selection = { fixtures: [], applied: false };

/** A press on a fixture: it adds the fixture to the selection, and a second press removes it. After a value is set, it starts a new selection. */
export function pressFixture(selection: Selection, fixture: number): Selection {
  if (selection.applied) return { fixtures: [fixture], applied: false };
  const fixtures = selection.fixtures.includes(fixture) ? selection.fixtures.filter((each) => each !== fixture) : [...selection.fixtures, fixture];
  return { fixtures, applied: false };
}

/** The patched fixture of a member of a group: a light member gives the fixture that has the light. */
export const fixtureOf = (member: Member, patch: readonly Patched[]): Patched | undefined =>
  patch.find((each) => ("Fixture" in member ? each.fixture === member.Fixture.fixture : member.Light.light >= each.first && member.Light.light < each.first + each.lights));

/** The patched fixtures of a group, in its order: a light member gives the fixture that has the light. */
export function fixturesOf(group: Grouped, patch: readonly Patched[]): number[] {
  const fixtures = group.members.flatMap((member) => fixtureOf(member, patch)?.fixture ?? []);
  return [...new Set(fixtures)];
}

/** A press on a group button selects the fixtures of the group. A second press clears the selection. */
export function pressGroup(selection: Selection, group: Grouped, patch: readonly Patched[]): Selection {
  return selection.group === group.name ? NONE : { fixtures: fixturesOf(group, patch), group: group.name, applied: false };
}

/** What a value of the programmer goes to: the group when a group button made the selection, else each selected fixture. */
const targetsOf = (selection: Selection): Target[] =>
  selection.group !== undefined ? [{ Group: { group: selection.group } }] : selection.fixtures.map((fixture) => ({ Fixture: { fixture } }));

/** The full selection as one target: the group when a group button made the selection, else the list of the selected fixtures. */
export const oneTargetOf = (selection: Selection): Target =>
  selection.group !== undefined ? { Group: { group: selection.group } } : { Members: { members: selection.fixtures.map((fixture) => ({ Fixture: { fixture } })) } };

/** The first selected fixture, when the patch has it. */
export const firstOf = (engine: Engine, selection: Selection): Patched | undefined => engine.picture()?.patch.find((each) => each.fixture === selection.fixtures[0]);

/** Why a control is off: its own reason, else the engine that is gone. The own reason stays under the control when the engine goes, so the control keeps its size. */
export const offFor = (engine: Engine, own: string | undefined): Off | undefined => own ?? (engine.ready() ? undefined : ENGINE_GONE);
export const unselected = (engine: Engine, selection: Selection) => (firstOf(engine, selection) === undefined ? "Select a fixture" : undefined);
/** Why a value of the programmer is off: no fixture is selected, or the engine is gone. */
export const selectionOff = (engine: Engine, selection: Selection) => offFor(engine, unselected(engine, selection));

/**
 * Sends the commands that `commands` makes from the selection. The next press on a fixture then starts a new selection.
 * It gives the reason of the first refusal, or an empty text.
 */
export async function sendFor(engine: Engine, [selection, setSelection]: Signal<Selection>, commands: (selection: Selection) => Command[]): Promise<string> {
  const sent = commands(selection());
  setSelection({ ...selection(), applied: true });
  const replies = await Promise.all(sent.map((each) => engine.command(each)));
  return replies.map(commandError).find((why) => why !== undefined) ?? "";
}

/** Sends the commands of `command` for each target of the selection, as `sendFor` does. */
export const applyTo = (engine: Engine, selection: Signal<Selection>, command: (target: Target) => Command | Command[]): Promise<string> =>
  sendFor(engine, selection, (selected) => targetsOf(selected).flatMap(command));

/** A palette by its kind and name. Its number is its place in the palettes of its kind, from 1 (Q21). */
export interface PaletteOf {
  kind: "colour_palette" | "position_palette";
  name: string;
}

/** What the three views of the programmer share. It stays while the desk shows another layout. */
export interface ProgrammerState {
  selection: Signal<Selection>;
  /** The Fade of the programmer in seconds: the time of each palette that the operator applies (M22, A 64) and of Release (A 65). A fader move goes to the output at once. */
  fade: Signal<number>;
  attribute: Signal<Attribute>;
  /** The name of the group whose grid the Programmer shows: the group that the operator pressed last. */
  grid: Signal<string | undefined>;
  /** "Used by": off, on with no palette, or on with the palette whose list shows. */
  using: Signal<"off" | "on" | PaletteOf>;
  picks: Signal<Picks>;
}

export function createProgrammer(): ProgrammerState {
  const attribute = createSignal<Attribute>("Intensity");
  const using: ProgrammerState["using"] = createSignal<"off" | "on" | PaletteOf>("off");
  return { selection: createSignal(NONE), fade: createSignal(0), attribute, grid: createSignal<string>(), using, picks: createSignal<Picks>({ of: "", channels: [], page: 0 }) };
}

/** "Used by" works while the Programmer shows the palettes, because its list shows there. */
const usingPalettes = ({ attribute, using }: ProgrammerState): boolean => attribute[0]() === "Palettes" && using[0]() !== "off";

/** Why a palette button is off. While "Used by" is pressed, it needs no selection. */
export const paletteOff = (engine: Engine, programmer: ProgrammerState): Off | undefined =>
  usingPalettes(programmer) ? (engine.ready() ? undefined : ENGINE_GONE) : selectionOff(engine, programmer.selection[0]());

/**
 * A press on a palette button: while "Used by" is pressed it shows the list of the palette, else each selected fixture gets the palette with the Fade.
 * It gives the reason of a refusal, or an empty text.
 */
export async function pressPalette(engine: Engine, programmer: ProgrammerState, { kind, name }: PaletteOf): Promise<string> {
  if (usingPalettes(programmer)) {
    programmer.using[1]({ kind, name });
    return "";
  }
  return applyTo(engine, programmer.selection, (target) => {
    const palette = { target, palette: name, fade: programmer.fade[0]() };
    return kind === "colour_palette" ? { ApplyPalette: palette } : { ApplyPositionPalette: palette };
  });
}
