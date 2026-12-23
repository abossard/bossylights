import { createEffect, createMemo, createSignal, For, Index, Match, on, Show, Switch, type Accessor, type JSX } from "solid-js";
import { Channels, createChannelValues, Speeds } from "./Channels";
import type { Engine } from "./engine";
import type { ChannelNumbers, ChannelRule, Command, Cue, Grid, GridCell, Grouped, HeldLight, Member, Patched, PlayId, Position, Property, Reply, Rgb, SavedLook, Target, View } from "./engine-api";
import { cellsOf, channelsOf, createControls, goboWheelsOf, mixesColour, outputByte, percentIn, speedsOf, travelOf, zoomOf, type GoboWheel } from "./fixture-controls";
import type { FixtureLight } from "./output-light";
import { ATTRIBUTES, holdsValue, type Picture, type RecordOption } from "./picture";
import { pageNames } from "./mapping";
import { backToFull, commandError, inputTarget, runsNow, SecondPress, stopStack, Unread } from "./PlaybackControls";
import { applyTo, firstOf, fixtureOf, hasRing, offFor, oneTargetOf, paletteOff, pressPalette, selectionOff, sendFor, unselected, type Attribute, type PaletteOf, type ProgrammerState } from "./selection";
import { Button, Fader, Field, LivePicture, named, offWith, PaletteButton, Picker, Status, XY } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** The 16-bit word that `SetIntensity` and `SetColour` send for a fader at `percent`. */
const intensityOf = (percent: number): number => Math.round((percent * 65535) / 100);

/** Why the fields "Fade", "Fade in", "Hold", "Fade out" and "Default Fade out" refuse a text: each takes a time in seconds from 0 (A 39, A 40, A 41, A 49, A 64). */
export const secondsFault = (text: string) => (/^\d+(\.\d+)?$/.test(text.trim()) ? undefined : "Type a time in seconds, for example 1.5");

/** Why the fields "Fade in" and "Hold" of a cue stack with the Time unit Beats refuse a text: each takes a number of beats from 0 (CHASE-BEATS). */
export const beatsFault = (text: string) => (/^\d+(\.\d+)?$/.test(text.trim()) ? undefined : "Type a number of beats, for example 0.5");

/** Why a text is not a number of columns or rows: a whole number from 1. */
export const sizeFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) ? undefined : "Type a number from 1");

/** The percent of a 16-bit word. */
export const percentOf = (word: number): number => Math.round((word * 100) / 65535);

/** The 16-bit word that `SetProperty` sends for a fader at `degrees` on a travel of `of` degrees. */
export const wordOf = (degrees: number, of: number): number => Math.round((degrees * 65535) / of);

/** A colour of a palette as CSS. */
export const cssOf = ({ red, green, blue }: Rgb): string => `rgb(${[red, green, blue].map((word) => Math.round(word / 257)).join(" ")})`;

/** The degrees of a 16-bit word on a travel of `of` degrees. */
const degreesOf = (word: number, of: number): number => Math.round((word * of) / 65535);

/** What the Programmer says about an attribute that the first selected fixture does not have. */
const MISSING: Partial<Record<Attribute, string>> = { Colour: "This fixture has no red, green and blue", Position: "This fixture has no pan and tilt", Beam: "This fixture has no zoom, no strobe, no speed and no gobo", FX: "This fixture has no FX" };

/**
 * A Used by list (A 30, A 62): one line for each cue for which `refers` is true, with its cue stack and the cue, in the order of the cue stacks and of their cues.
 * The n-th row of a look is Cue n.
 */
export const usedBy = (looks: readonly SavedLook[], refers: (cue: Cue) => boolean): string[] =>
  looks.flatMap((look, at) => ("cue" in look && refers(look.cue) ? [`${look.name}, Cue ${at - looks.findIndex((each) => each.look === look.look) + 1}`] : []));

/** The cues that use the palette `number` of its kind, as Used by lists them. The palettes of each kind count apart (Q21). */
const paletteUses = (looks: readonly SavedLook[], kind: PaletteOf["kind"], number: number): string[] =>
  usedBy(looks, (cue) => [...cue.entries, ...(cue.groups ?? [])].some((entry) => entry.values[kind] === number));

/** The cues with a group entry for the group `name`. */
const groupUses = (looks: readonly SavedLook[], name: string): string[] => usedBy(looks, (cue) => (cue.groups ?? []).some((entry) => entry.group === name));

/** How many cues a Used by list has, as the first press on a Remove says it. */
export const usesText = (uses: string[]): string => (uses.length === 0 ? "No cue uses it" : uses.length === 1 ? "1 cue uses it" : `${uses.length} cues use it`);

/** The kind of a palette, as the commands for its name have it. */
const PALETTE_KINDS = { colour_palette: "Colour", position_palette: "Position" } as const;

/** Why a change of the show would give a cue more values than it holds. */
export const CUE_FULL = "A cue has too many different values for this change";

/** Why the desk did not remove a group or a palette. Each cue that uses it takes its values (GROUP-REMOVE). */
const removeError = (reply: Reply | undefined): string | undefined =>
  typeof reply === "object" && "Refused" in reply && typeof reply.Refused.reason === "object" && "TooManyEntries" in reply.Refused.reason ? CUE_FULL : commandError(reply);

/** The name of a store button (STORE-REPLACES): `label`, or, when `uses` has the cues of a name that is in use, what the button replaces and in how many cues. */
function storeName(label: string, name: string, uses: string[] | undefined): string {
  if (uses === undefined) return label;
  return `Replace ${name}, in ${uses.length === 0 ? "no cue" : uses.length === 1 ? "1 cue" : `${uses.length} cues`}`;
}

/** The new cue stack of Record (RECORD-RESULT): the play that Record started, until a picture has it and the programmer holds no value, and then its cue stack. */
type Recorded = { play: PlayId } | { look: number };

/** The cue stack of the play `play`, once the picture has it. */
const lookOfPlay = ({ slot, generation }: PlayId, picture: Picture | undefined): number | undefined =>
  picture?.state.plays.find(({ play }) => play.slot === slot && play.generation === generation)?.look;

/** `recorded` after `picture`: undefined once the programmer holds a value again or the show does not have the cue stack. The reply of Record can come before the picture that shows that it released the values. */
function recordedAfter(recorded: Recorded, picture: Picture | undefined): Recorded | undefined {
  if (picture === undefined) return recorded;
  if ("look" in recorded) return !holdsValue(picture) && picture.looks.some(({ look }) => look === recorded.look) ? recorded : undefined;
  const look = lookOfPlay(recorded.play, picture);
  return look === undefined || holdsValue(picture) ? recorded : { look };
}

/** A field for the name of a part of the show. `rename` gives the new name to the desk and says why the desk refuses it: then the field shows the old name again. */
function NameField(props: { engine: Engine; label: string; name: string; rename: (to: string) => Promise<string | undefined>; refused: (why: string) => void }) {
  /** The name that the operator typed, until the desk has it or refuses it. */
  const [typed, setTyped] = createSignal<string>();
  const name = createMemo(() => props.name);
  createEffect(on(name, () => setTyped(undefined), { defer: true }));
  const rename = async (text: string) => {
    const { refused } = props;
    setTyped(text.trim());
    const why = await props.rename(text.trim());
    if (why !== undefined) setTyped(undefined);
    refused(why ?? "");
  };
  return <Field kind="text" label={props.label} value={typed() ?? name()} saves="enter or leave" {...offWith(offFor(props.engine, undefined))} onText={(text) => void rename(text)} />;
}

/** The line of the new cue stack: its name in the field Name, its page and its place in Execute, and Stop (RECORD-RESULT). */
function NewStack(props: { engine: Engine; look: number; refused: (why: string) => void }) {
  const name = () => props.engine.picture()?.looks.find((each) => each.look === props.look)?.name ?? "";
  const place = () => {
    const button = props.engine.picture()?.buttons.find((each) => each.look === props.look);
    return button && `${pageNames(props.engine.picture()?.pages ?? [])[button.page - 1]}, ${cellName(button.cell).toLowerCase()}`;
  };
  const runs = () => (props.engine.picture()?.state.plays ?? []).some((play) => play.look === props.look && runsNow(play));
  return (
    <div class="programmer-size" role="group" aria-label="New cue stack">
      <NameField engine={props.engine} label="Name" name={name()} rename={async (to) => commandError(await props.engine.command({ SetName: { look: props.look, name: to } }))} refused={props.refused} />
      <span>{place()}</span>
      <Button label="Stop" {...offWith(offFor(props.engine, runs() ? undefined : "The cue stack is off"))} onPress={() => void stopStack(props.engine, props.look).then(props.refused)} />
    </div>
  );
}

/** The modes of the Record option, in their order (M7, A 126). Changed attributes is the mode of a new desk. */
const RECORD_OPTIONS: Record<RecordOption, string> = { ChangedAttributes: "Changed attributes", TouchedFixtures: "Touched fixtures", FullOutput: "Full output" };

/** The answer to Update: the values that the programmer holds, each with the cue that controls the channel below it, and the active cues (A 119, UPDATE-ADD). */
type Sources = Extract<Reply, { UpdateSources: unknown }>["UpdateSources"];
type Source = Sources["sources"][number];
type CueAt = Sources["active"][number];

/** What Confirm does with the held value of a palette line (A 122): the palette changes, so each cue that refers to it follows, or only the cue gets the value as its own. */
const CHOICES = ["Change the palette", "Only this cue"] as const;
type Choice = (typeof CHOICES)[number];

/** One line of the Update list (A 119, A 122): its text, the palette of the line when the cue gets the value from a palette, and the held values that it stores. */
interface UpdateLine {
  key: string;
  text: string;
  palette?: PaletteOf;
  /** The line of the values that no cue controls: the operator selects the cue that takes them (UPDATE-ADD). */
  loose?: boolean;
  sources: Source[];
}

/** The palette that a held value comes from, by the number that the cue refers to. The n-th palette of a kind has the number n (Q21). */
function paletteOfSource({ held, cue }: Source, palettes: readonly { name: string }[], positionPalettes: readonly { name: string }[]): PaletteOf | undefined {
  if (!("Light" in held) || cue === null || cue.palette === null) return undefined;
  const { property } = held.Light;
  if (property !== "Colour" && property !== "Position") return undefined;
  const kind = property === "Colour" ? "colour_palette" : "position_palette";
  const name = (kind === "colour_palette" ? palettes : positionPalettes)[cue.palette - 1]?.name;
  return name === undefined ? undefined : { kind, name };
}

/** The name of the fixture of a held value. */
const sourceFixture = ({ held }: Source, patch: readonly Patched[]): string | undefined =>
  fixtureOf("Light" in held ? { Light: { light: held.Light.light } } : { Fixture: { fixture: held.Channels.fixture } }, patch)?.name;

/**
 * The lines of the Update list: one for each palette that a cue gives to held values, with the palette, its cue stack and the cue (A 122),
 * and one for each cue that controls the other held values, with its cue stack and the cue (A 119). In the order of the cue stacks and of their cues.
 * The last line has the values that no cue controls, with their fixtures (UPDATE-ADD).
 */
export function updateLines(sources: readonly Source[], looks: readonly SavedLook[], palettes: readonly { name: string }[], positionPalettes: readonly { name: string }[], patch: readonly Patched[]): UpdateLine[] {
  const lines = new Map<string, UpdateLine>();
  for (const source of sources) {
    const { cue } = source;
    if (cue === null) continue;
    const name = looks.find((look) => look.look === cue.look)?.name;
    if (name === undefined) continue;
    const palette = paletteOfSource(source, palettes, positionPalettes);
    const key = JSON.stringify([cue.look, cue.cue, palette?.kind, palette?.name]);
    const where = `${name}, Cue ${cue.cue}`;
    const line = lines.get(key) ?? { key, text: palette === undefined ? where : `${palette.name}, ${where}`, palette, sources: [] };
    line.sources.push(source);
    lines.set(key, line);
  }
  const loose = sources.filter((source) => source.cue === null);
  const text = [...new Set(loose.map((source) => sourceFixture(source, patch)))].join(", ");
  return [...lines.values(), ...(loose.length > 0 ? [{ key: "loose", text, loose: true, sources: loose }] : [])];
}

/** The lights of the held values of `sources`, as members. */
const lightsOf = (sources: readonly Source[]): Member[] => sources.flatMap(({ held }) => ("Light" in held ? [{ Light: { light: held.Light.light } }] : []));

/**
 * The command that stores the held value of a palette line into its palette, as the Store button of the palette does:
 * the colour of the first light of the line that holds one, or the position of each light of the line.
 * A colour that the programmer let go since the list showed has nothing to store.
 */
function storeInPalette(palette: PaletteOf, sources: readonly Source[], colourOf: (light: number) => Rgb | null | undefined): Command[] {
  if (palette.kind === "position_palette") return [{ SetPositionPalette: { name: palette.name, members: lightsOf(sources) } }];
  const colour = sources.map(({ held }) => ("Light" in held ? colourOf(held.Light.light) : undefined)).find((each) => each);
  return colour ? [{ SetColourPalette: { name: palette.name, ...colour } }] : [];
}

/**
 * The commands of Confirm (A 119, A 122). A palette line with "Change the palette" stores the held value into its palette.
 * Each other line stores its held values into their cue, and a value that no cue controls into the cue `addTo`, if the operator selected one:
 * for each cue and property, one command for the lights, and for each cue and fixture, one command for its channels.
 */
export function updateCommands(lines: readonly UpdateLine[], choiceOf: (line: UpdateLine) => Choice, colourOf: (light: number) => Rgb | null | undefined, addTo: CueAt | undefined): Command[] {
  const commands: Command[] = [];
  const lights = new Map<string, { look: number; cue: number; property: Property; members: Member[] }>();
  const fixtures = new Map<string, { look: number; cue: number; fixture: number; channels: [number, number][] }>();
  for (const line of lines) {
    if (line.palette !== undefined && choiceOf(line) === "Change the palette") {
      commands.push(...storeInPalette(line.palette, line.sources, colourOf));
      continue;
    }
    for (const { held, cue: controls } of line.sources) {
      const at = controls ?? addTo;
      if (at === undefined) continue;
      const { look, cue } = at;
      if ("Light" in held) {
        const { light, property } = held.Light;
        const key = JSON.stringify([look, cue, property]);
        const group = lights.get(key) ?? { look, cue, property, members: [] };
        group.members.push({ Light: { light } });
        lights.set(key, group);
      } else {
        const { fixture, first, last } = held.Channels;
        const key = JSON.stringify([look, cue, fixture]);
        const group = fixtures.get(key) ?? { look, cue, fixture, channels: [] };
        group.channels.push([first, last]);
        fixtures.set(key, group);
      }
    }
  }
  return [
    ...commands,
    ...[...lights.values()].map(({ look, cue, property, members }): Command => ({ UpdateCue: { look, cue, property, target: { Members: { members } } } })),
    ...[...fixtures.values()].map((held): Command => ({ UpdateCueChannels: held })),
  ];
}

export const sameCell = ([column, row]: GridCell, [otherColumn, otherRow]: GridCell): boolean => column === otherColumn && row === otherRow;

/** The name of a cell, for example "Column 2, row 1". */
export const cellName = ([column, row]: GridCell): string => `Column ${column}, row ${row}`;

/** A cell of the grid of a group and the fixture on it. A free cell has none. */
interface Place {
  cell: GridCell;
  fixture?: Patched;
}

/** The cells of the grid of a group, row by row, each with the fixture of its member. */
const placesOf = (group: Grouped, patch: readonly Patched[]): Place[][] =>
  Array.from({ length: group.grid.rows }, (_, row) =>
    Array.from({ length: group.grid.columns }, (_, column) => {
      const cell: GridCell = [column + 1, row + 1];
      const at = group.grid.cells.findIndex((each) => sameCell(each, cell));
      return { cell, fixture: at < 0 ? undefined : fixtureOf(group.members[at], patch) };
    }),
  );

/** True when the cell is on the grid and no member is on it. */
const isFree = (grid: Grid, cell: GridCell): boolean => {
  const [column, row] = cell;
  return column <= grid.columns && row <= grid.rows && !grid.cells.some((each) => sameCell(each, cell));
};

/** The one selected fixture when it is a fixture member of the group, else none. */
function fixtureToMove(group: Grouped, fixtures: readonly number[]): number | undefined {
  const [one] = fixtures;
  return fixtures.length === 1 && group.members.some((member) => "Fixture" in member && member.Fixture.fixture === one) ? one : undefined;
}

/** The view Attribute: the attributes of the programmer. The Programmer shows the one that is selected. */
export function AttributeView(props: { engine: Engine; attribute: ProgrammerState["attribute"] }) {
  const pick = (name: string) => ATTRIBUTES.filter((each) => each === name).forEach(props.attribute[1]);
  return (
    <section aria-label="Attribute" class="attribute">
      <Picker kind="tabs" label="Attribute" options={named(ATTRIBUTES)} picked={props.attribute[0]()} {...offWith(offFor(props.engine))} onPick={pick} />
      <Unread engine={props.engine} place="Attribute" />
    </section>
  );
}

/**
 * The view Programmer: the values of the attribute that the view Attribute selects, for the fixtures that the Fixture selection selects.
 *
 * | Attribute | shows                                                                                                                    |
 * |-----------|--------------------------------------------------------------------------------------------------------------------------|
 * | Intensity | its fader in percent                                                                                                     |
 * | Colour    | Red, Green and Blue in percent, and the colour palettes                                                                  |
 * | Position  | Pan and Tilt in degrees, the XY pad, and the position palettes                                                           |
 * | Beam      | Zoom, each strobe and each speed in percent, and the gobos of each gobo wheel                                            |
 * | FX        | the effect channels with their DMX values                                                                                |
 * | Channels  | a fader for each channel with its DMX value, and the tools for the selected channels                                     |
 * | Palettes  | the palettes of both kinds, and "Store". While "Used by" is pressed, a press on a palette shows its list and does not apply it |
 *
 * The controls follow the first selected fixture. Each fader shows the value that the engine holds for it, and its thumb is pink while the programmer holds that value, also at 0.
 * With each attribute the view shows the groups, Record, Update and Release with the 2D preview beside them, Fade and the Record option. "Store group" keeps the selection as a group with the name in "Group name". A store that works clears the name, and on a name in use the store button says what it replaces (STORE-REPLACES).
 * The grid of the group that the operator pressed last shows. A press on a cell of a fixture selects the fixture as its button does. A press on a free cell selects the cell, and "Move fixture" moves the one selected fixture there. "Rename group" and "Remove group" are at the grid, and "Rename palette" and "Remove palette" are in the Used by list. Each cue that uses a removed group or palette keeps its values (GROUP-REMOVE, PALETTE-REMOVE).
 * Fade is a time in seconds: each fade channel of a palette goes from the output to the palette in that time, and wheels, shutter and macro channels jump. "Release", which is also in the bar, lets go in the same time.
 * `absent` is each view of the programmer that the layout does not show: the view names them, because the operator needs them to select a fixture and an attribute.
 * Record stores the values of the programmer as a cue in a new cue stack, starts it, releases the programmer and clears the selection. The Record option sets which values it stores (A 126). A line then shows the new cue stack until the programmer holds a value again (RECORD-RESULT).
 */
export function Programmer(props: { engine: Engine; programmer: ProgrammerState; lights: Accessor<ReadonlyMap<number, FixtureLight>>; absent: View[]; updated: () => void }) {
  const [selection, select] = props.programmer.selection;
  const [fade, setFade] = props.programmer.fade;
  const [using, setUsing] = props.programmer.using;
  const attribute = () => props.programmer.attribute[0]();
  const gridName = () => props.programmer.grid[0]();
  const [name, setName] = createSignal("");
  const [paletteName, setPaletteName] = createSignal("");
  const [reason, setReason] = createSignal("");
  const [cell, setCell] = createSignal<GridCell>();
  createEffect(on(gridName, () => setCell(undefined), { defer: true }));
  /** The values of the Update list while it shows (A 119). Undefined while it is closed. */
  const [updating, setUpdating] = createSignal<Sources>();
  /** The name of the active cue that the operator selected in "Add to cue", for the values that no cue controls (UPDATE-ADD). */
  const [addName, setAddName] = createSignal("");
  /** The choice of each palette line of the Update list, by its key. A line with no choice has the first one (A 122). */
  const [choices, setChoices] = createSignal<Record<string, Choice>>({});
  const patch = () => props.engine.picture()?.patch ?? [];
  const groups = () => props.engine.picture()?.groups ?? [];
  const palettes = createMemo(() => props.engine.picture()?.palettes ?? []);
  const positionPalettes = createMemo(() => props.engine.picture()?.position_palettes ?? []);
  const fixture = () => firstOf(props.engine, selection());
  const off = () => selectionOff(props.engine, selection());
  const storeOff = () => offFor(props.engine, unselected(props.engine, selection()) ?? (name().trim() === "" ? "Type a group name" : undefined));
  const unnamed = () => (paletteName().trim() === "" ? "Type a palette name" : undefined);
  /** With no held colour a store would store black (STORE-REPLACES). */
  const storeColourOff = () => offFor(props.engine, unselected(props.engine, selection()) ?? (holds("colour") ? undefined : "The programmer holds no colour") ?? unnamed());
  const storePositionOff = () => offFor(props.engine, unselected(props.engine, selection()) ?? unnamed());
  const looks = createMemo(() => props.engine.picture()?.looks ?? []);
  const storeGroupName = () => {
    const typed = name().trim();
    return storeName("Store group", typed, groups().some((group) => group.name === typed) ? groupUses(looks(), typed) : undefined);
  };
  const storePaletteName = (label: string, kind: PaletteOf["kind"]) => {
    const typed = paletteName().trim();
    const at = (kind === "colour_palette" ? palettes() : positionPalettes()).findIndex((each) => each.name === typed);
    return storeName(label, typed, at < 0 ? undefined : paletteUses(looks(), kind, at + 1));
  };
  /** What the first press on Remove group says: the cues that use the group, and its group master, which goes with it. */
  const goesWithGroup = (group: string) => [usesText(groupUses(looks(), group)), backToFull(group, props.engine.picture()) ?? []].flat().join(". ");
  const gridGroup = () => groups().find((group) => group.name === gridName());
  /** The selected cell while it is free on the grid of the shown group. */
  const freeCell = () => {
    const group = gridGroup();
    const at = cell();
    return group && at && isFree(group.grid, at) ? at : undefined;
  };
  const moving = () => {
    const group = gridGroup();
    return group && fixtureToMove(group, selection().fixtures);
  };
  const moveOff = () => offFor(props.engine, moving() === undefined ? "Select one fixture of the group" : freeCell() === undefined ? "Select a free cell" : undefined);
  /** What the programmer holds for the first light of the first selected fixture: the light that the faders show. A value that it does not hold is null. */
  const heldLight = (): HeldLight | undefined => props.engine.picture()?.lights.find((light) => light.light === fixture()?.first);
  const first = createMemo(() => fixture()?.fixture);
  /** The faders forget the value that they sent when the engine goes, and when another fixture is the first selected one. */
  const session = createMemo(() => {
    first();
    return props.engine.ready() ? Symbol() : undefined;
  });
  /** Gives the selected fixtures the value `next` of a fader, which `input` shows until the first picture after the reply. */
  const move = <T,>(input: { expect: (value: T) => (accepted: boolean) => void }, next: T, command: (target: Target) => Command) => {
    const settle = input.expect(next);
    void applyTo(props.engine, props.programmer.selection, command).then((why) => {
      settle(why === "");
      setReason(why);
    });
  };
  /** After a move, the Intensity fader shows the intensity that it sent until the first picture after the reply, so a fast next move starts from it. */
  const intensity = inputTarget<number>({ engine: props.engine, session });
  const shown = () => intensity.read(percentOf(heldLight()?.intensity ?? 0));
  const setIntensity = (percent: number) => move(intensity, percent, (target) => ({ SetIntensity: { target, intensity: intensityOf(percent) } }));
  const controls = createControls(props.engine, fixture);
  /** After a move, Pan, Tilt and the XY pad show the position that they sent until the first picture after the reply, so a fast next move starts from it. */
  const position = inputTarget<Position>({ engine: props.engine, session });
  const shownPosition = () => position.read(heldLight()?.position ?? { pan: 0, tilt: 0 });
  const setPosition = (next: Position) => move(position, next, (target) => ({ SetProperty: { target, value: { Position: next } } }));
  /** The zoom has no value in the picture of the engine: the fader reads it at the output. */
  const zoom = inputTarget<number>({ engine: props.engine, session });
  const setZoom = (percent: number) => move(zoom, percent, (target) => ({ SetProperty: { target, value: { Zoom: intensityOf(percent) } } }));
  /** What the programmer holds for the lights of the first selected fixture. */
  const heldLights = (): HeldLight[] => {
    const shown = fixture();
    return shown === undefined ? [] : (props.engine.picture()?.lights ?? []).filter(({ light }) => light >= shown.first && light < shown.first + shown.lights);
  };
  const setGobo = (wheel: GoboWheel, name: string) => {
    const gobo = wheel.gobos.find((each) => each.name === name)?.gobo;
    if (gobo) void apply((target) => ({ SetProperty: { target, value: { Gobo: gobo } } }));
  };
  /** The byte that the outputs send for a channel of the Controls reply. */
  const byteOf = (channel: ChannelNumbers): number => {
    const shown = fixture();
    return shown === undefined ? 0 : outputByte(props.engine.picture()?.frame ?? [], shown, cellsOf(controls()), channel);
  };
  const heldColour = (): Rgb => heldLight()?.colour ?? { red: 0, green: 0, blue: 0 };
  /** After a move, the Red, Green and Blue faders show the colour that they sent until the first picture after the reply, so a fast next move starts from it. */
  const colour = inputTarget<Rgb>({ engine: props.engine, session });
  const shownColour = () => colour.read(heldColour());
  const setColour = (next: Rgb) => move(colour, next, (target) => ({ SetColour: { target, ...next } }));
  /** The thumb is pink while the programmer holds the value, also at 0. The picture holds the colour as one value and the position as one value (A 11, A 15). */
  const holds = (value: "intensity" | "colour" | "position"): boolean => (heldLight()?.[value] ?? null) !== null;
  const apply = async (command: (target: Target) => Command | Command[]) => setReason(await applyTo(props.engine, props.programmer.selection, command));
  /** Sends a store. A store that works clears the name in `named` (STORE-REPLACES). */
  const stored = async (command: Command, named: (name: string) => void) => {
    const why = commandError(await props.engine.command(command));
    setReason(why ?? "");
    if (why === undefined) named("");
  };
  const members = (): Member[] => selection().fixtures.map((each) => ({ Fixture: { fixture: each } }));
  const store = () => stored({ SetGroup: { name: name().trim(), members: members() } }, setName);
  const storePalette = () => stored({ SetColourPalette: { name: paletteName().trim(), ...heldColour() } }, setPaletteName);
  const storePositions = () => stored({ SetPositionPalette: { name: paletteName().trim(), members: members() } }, setPaletteName);
  /** A press on a cell of a fixture does what its fixture button does. A press on a free cell selects the cell. */
  const pressPlace = (place: Place) => {
    if (place.fixture) select({ Fixture: { fixture: place.fixture.fixture } });
    else setCell(place.cell);
  };
  const placeSelected = (place: Place): boolean => {
    const at = freeCell();
    return place.fixture ? selection().fixtures.includes(place.fixture.fixture) : at !== undefined && sameCell(place.cell, at);
  };
  /** Sets the number of columns or rows of the grid of `group`. The other number stays. */
  const resize = async (group: string, columns: number | null, rows: number | null) => {
    const reply = await props.engine.command({ SetGroupGrid: { name: group, columns, rows } });
    setReason(commandError(reply) ?? "");
  };
  const moveFixture = async () => {
    const group = gridName();
    const fixture = moving();
    const at = freeCell();
    if (group === undefined || fixture === undefined || at === undefined) return;
    const reply = await props.engine.command({ MoveInGroup: { name: group, member: { Fixture: { fixture } }, cell: at } });
    const why = commandError(reply);
    setReason(why ?? "");
    if (why === undefined) setCell(undefined);
  };
  /** The palette whose Used by list shows, with the list. */
  const shownUse = () => {
    const open = using();
    if (typeof open !== "object") return undefined;
    const kinds = open.kind === "colour_palette" ? palettes() : positionPalettes();
    const at = kinds.findIndex((each) => each.name === open.name);
    return at < 0 ? undefined : { ...open, lines: paletteUses(looks(), open.kind, at + 1) };
  };
  /** The new name that the operator gave a group or a palette, until the picture has it. Then `follow` puts it in the place of this window that still keeps the old name, so that the grid and the list stay. The engine does this for the selection. */
  const [renamed, setRenamed] = createSignal<{ of: () => readonly { name: string }[]; from: string; to: string; follow: () => void }>();
  createEffect(() => {
    const now = renamed();
    const has = (name: string) => now?.of().some((each) => each.name === name);
    if (!now || !has(now.to) || has(now.from)) return;
    setRenamed(undefined);
    now.follow();
  });
  const rename = async (command: Command, change: NonNullable<ReturnType<typeof renamed>>) => {
    setRenamed(change);
    const why = commandError(await props.engine.command(command));
    if (why !== undefined) setRenamed(undefined);
    return why;
  };
  const renameGroup = (from: string, to: string) =>
    rename({ RenameGroup: { from, to } }, {
      of: groups,
      from,
      to,
      follow: () => props.programmer.grid[1]((now) => (now === from ? to : now)),
    });
  const removeGroup = async (group: string) => setReason(removeError(await props.engine.command({ RemoveGroup: { name: group } })) ?? "");
  const renamePalette = ({ kind, name }: PaletteOf, to: string) =>
    rename({ RenamePalette: { kind: PALETTE_KINDS[kind], from: name, to } }, {
      of: kind === "colour_palette" ? palettes : positionPalettes,
      from: name,
      to,
      follow: () => setUsing((now) => (typeof now === "object" && now.kind === kind && now.name === name ? { kind, name: to } : now)),
    });
  const removePalette = async ({ kind, name }: PaletteOf) => {
    const why = removeError(await props.engine.command({ RemovePalette: { kind: PALETTE_KINDS[kind], name } }));
    setReason(why ?? "");
    if (why === undefined) setUsing("on");
  };
  const press = async (palette: PaletteOf) => setReason(await pressPalette(props.engine, props.programmer, palette));
  const [recorded, setRecorded] = createSignal<Recorded>();
  createEffect(() => {
    const now = recorded();
    if (now) setRecorded(recordedAfter(now, props.engine.picture()));
  });
  /** The cue stack of the line of the new cue stack, while the line shows. */
  const newStacks = (): number[] => {
    const now = recorded();
    const look = now && ("look" in now ? now.look : lookOfPlay(now.play, props.engine.picture()));
    return look === undefined ? [] : [look];
  };
  const record = async () => {
    const reply = await props.engine.command("Record");
    const why = commandError(reply);
    setReason(why ?? "");
    if (why !== undefined) return;
    if (typeof reply === "object" && "Started" in reply) setRecorded({ play: reply.Started.play });
  };
  /** Sets the Record option of the programmer to the mode with the name `name` (A 126). */
  const setRecordOption = async (name: string) => {
    const option = (Object.keys(RECORD_OPTIONS) as RecordOption[]).find((each) => RECORD_OPTIONS[each] === name);
    if (option === undefined) return;
    setReason(commandError(await props.engine.command({ SetRecordOption: { option } })) ?? "");
  };
  const updateLinesNow = () => updateLines(updating()?.sources ?? [], looks(), palettes(), positionPalettes(), patch());
  /** The active cues of the Update list, each with its name. */
  const activeCues = () =>
    (updating()?.active ?? []).flatMap((at) => {
      const name = looks().find((look) => look.look === at.look)?.name;
      return name === undefined ? [] : [{ name: `${name}, Cue ${at.cue}`, at }];
    });
  const addTo = () => activeCues().find((each) => each.name === addName())?.at;
  /** Why Confirm is off: no value shows, or only values that no cue controls and no cue for them. */
  const confirmWaits = (): string | undefined => {
    const lines = updateLinesNow();
    if (lines.length === 0) return "The programmer holds no value";
    if (lines.some((line) => !line.loose) || addTo() !== undefined) return undefined;
    return activeCues().length === 0 ? "No cue is active" : "Select a cue";
  };
  const choiceOf = (line: { key: string }): Choice => choices()[line.key] ?? CHOICES[0];
  const sourcesOf = (reply: Reply | undefined): Sources | undefined => (typeof reply === "object" && "UpdateSources" in reply ? reply.UpdateSources : undefined);
  /** The open list follows the show: its values name cues and palettes by number, and a removed one changes the numbers of the others (PALETTE-REMOVE). The choices of the operator stay. */
  createEffect(on([looks, palettes, positionPalettes], () => {
    if (updating() !== undefined) void props.engine.updateSources().then((reply) => setUpdating((open) => open && sourcesOf(reply)));
  }, { defer: true }));
  /** A press on Update: the list of the palettes and the cues that control the held values shows. It stores nothing (A 119, A 122). */
  const update = async () => {
    const reply = await props.engine.updateSources();
    const shown = sourcesOf(reply);
    setReason(shown === undefined ? commandError(reply) ?? "" : "");
    setChoices({});
    setAddName("");
    setUpdating(shown);
  };
  /**
   * A press on Confirm: each held value goes into its palette or its cue as its choice says, and the list closes. The programmer keeps its values (A 119, A 122).
   * The stores are one change that Undo takes back (A 124): the engine keeps it when the stores changed a cue or a palette.
   */
  const confirm = async () => {
    const colourOf = (light: number) => props.engine.picture()?.lights.find((each) => each.light === light)?.colour;
    await props.engine.command("BeginUpdate");
    const replies = await Promise.all(updateCommands(updateLinesNow(), choiceOf, colourOf, addTo()).map((command) => props.engine.command(command)));
    if (commandError(await props.engine.command("KeepUpdate")) === undefined) props.updated();
    const why = replies.map(commandError).find((each) => each !== undefined);
    setReason(why ?? "");
    if (why === undefined) setUpdating(undefined);
  };
  const ColourPalettes = () => (
    <div class="programmer-palette-buttons" role="group" aria-label="Colour palettes">
      <For each={palettes()}>
        {(palette) => <PaletteButton name={palette.name} colour={cssOf(palette.colour)} off={paletteOff(props.engine, props.programmer)} onPress={() => void press({ kind: "colour_palette", name: palette.name })} />}
      </For>
    </div>
  );
  const PositionPalettes = () => (
    <div class="programmer-palette-buttons" role="group" aria-label="Position palettes">
      <For each={positionPalettes()}>
        {(palette) => <PaletteButton name={palette.name} off={paletteOff(props.engine, props.programmer)} onPress={() => void press({ kind: "position_palette", name: palette.name })} />}
      </For>
    </div>
  );
  /** The controls of an attribute when the first selected fixture has it, else the text that says that it does not. */
  const Has = (own: { when: boolean; children: JSX.Element }) => (
    <Show when={own.when} fallback={<p class="label">{unselected(props.engine, selection()) ?? (controls.loading ? "" : MISSING[attribute()])}</p>}>
      {own.children}
    </Show>
  );
  /** The channels `rules` of the first selected fixture, each with the DMX value at the output. */
  const Values = (own: { rules: ChannelRule[] }) => (
    <ul class="programmer-values">
      <For each={own.rules}>
        {(rule) => (
          <li>
            <Status kind="value" name={rule.name} label={String(byteOf(rule.channel))} />
          </li>
        )}
      </For>
    </ul>
  );
  const rules = createMemo(() => channelsOf(controls()));
  const effects = () => rules().filter((rule) => rule.function === "Effect");
  const wheels = createMemo(() => goboWheelsOf(controls()));
  const zoomRule = createMemo(() => zoomOf(controls()));
  const speeds = createMemo(() => speedsOf(controls()));
  const channelValues = createChannelValues({ engine: props.engine, session, programmer: props.programmer, fixture, refused: setReason });
  const chosen = () => fixture() !== undefined;
  return (
    <section aria-label="Programmer" class="programmer">
      <div class="programmer-main">
        <Show when={props.absent.length > 0}>
          <p class="label">{`This layout does not show ${props.absent.map((view) => `the view ${view}`).join(" and ")}. Press Arrange to show each view that you need.`}</p>
        </Show>
        <div class="programmer-attribute">
          <Switch>
            <Match when={attribute() === "Intensity"}>
              <Fader label="Intensity" ring={hasRing(props.programmer, "Intensity")} most={100} value={shown()} held={holds("intensity")} off={off()} onChange={setIntensity} />
            </Match>
            <Match when={attribute() === "Colour"}>
              <Has when={chosen() && mixesColour(controls())}>
                <Fader label="Red" ring={hasRing(props.programmer, "Red")} most={100} held={holds("colour")} value={percentOf(shownColour().red)} off={off()} onChange={(percent) => setColour({ ...shownColour(), red: intensityOf(percent) })} />
                <Fader label="Green" ring={hasRing(props.programmer, "Green")} most={100} held={holds("colour")} value={percentOf(shownColour().green)} off={off()} onChange={(percent) => setColour({ ...shownColour(), green: intensityOf(percent) })} />
                <Fader label="Blue" ring={hasRing(props.programmer, "Blue")} most={100} held={holds("colour")} value={percentOf(shownColour().blue)} off={off()} onChange={(percent) => setColour({ ...shownColour(), blue: intensityOf(percent) })} />
              </Has>
              <ColourPalettes />
            </Match>
            <Match when={attribute() === "Position"}>
              <Has when={chosen() && travelOf(controls()) !== undefined}>
                <Show when={travelOf(controls())}>
                  {(travel) => (
                    <>
                      <Fader label="Pan" ring={hasRing(props.programmer, "Pan")} most={travel().pan} held={holds("position")} value={degreesOf(shownPosition().pan, travel().pan)} off={off()} onChange={(degrees) => setPosition({ ...shownPosition(), pan: wordOf(degrees, travel().pan) })} />
                      <Fader label="Tilt" ring={hasRing(props.programmer, "Tilt")} most={travel().tilt} held={holds("position")} value={degreesOf(shownPosition().tilt, travel().tilt)} off={off()} onChange={(degrees) => setPosition({ ...shownPosition(), tilt: wordOf(degrees, travel().tilt) })} />
                    </>
                  )}
                </Show>
                <XY label="XY pad" across={percentOf(shownPosition().pan)} up={percentOf(shownPosition().tilt)} held={holds("position")} {...offWith(off())} onChange={(across, up) => setPosition({ pan: wordOf(across, 100), tilt: wordOf(up, 100) })} />
              </Has>
              <PositionPalettes />
            </Match>
            <Match when={attribute() === "Beam"}>
              <Has when={chosen() && (zoomRule() !== undefined || speeds().length > 0 || wheels().length > 0)}>
                <Show when={zoomRule()}>
                  {(rule) => <Fader label="Zoom" ring={hasRing(props.programmer, "Zoom")} most={100} held={heldLights().some((light) => light.zoom)} value={zoom.read(percentIn(byteOf(rule().channel), rule().travel))} off={off()} onChange={setZoom} />}
                </Show>
                <Speeds speeds={speeds()} values={channelValues} off={off()} />
                <For each={wheels()}>
                  {(wheel) => (
                    <div class="programmer-gobos">
                      <span class="k-field-label">{wheel.label}</span>
                      <Picker
                        kind="cards"
                        label={wheel.label}
                        options={named(wheel.gobos.map((gobo) => gobo.name))}
                        picked={wheel.gobos.find(({ low, high }) => byteOf(wheel.channel) >= low && byteOf(wheel.channel) <= high)?.name ?? ""}
                        {...offWith(off())}
                        onPick={(name) => setGobo(wheel, name)}
                      />
                    </div>
                  )}
                </For>
              </Has>
            </Match>
            <Match when={attribute() === "FX"}>
              <Has when={chosen() && effects().length > 0}>
                <Values rules={effects()} />
              </Has>
            </Match>
            <Match when={attribute() === "Channels"}>
              <Has when={chosen()}>
                <Channels engine={props.engine} programmer={props.programmer} fixture={fixture()} rules={rules()} values={channelValues} />
              </Has>
            </Match>
            <Match when={attribute() === "Palettes"}>
              <ColourPalettes />
              <PositionPalettes />
              <div class="programmer-size">
                <Field kind="text" label="Palette name" value={paletteName()} saves="each letter" onText={setPaletteName} />
                <Button label={storePaletteName("Store colour palette", "colour_palette")} {...offWith(storeColourOff())} onPress={() => void storePalette()} />
                <Button label={storePaletteName("Store position palette", "position_palette")} {...offWith(storePositionOff())} onPress={() => void storePositions()} />
                <Button kind="toggle" label="Used by" state={using() === "off" ? "off" : "on"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => setUsing(using() === "off" ? "on" : "off")} />
              </div>
              <Show when={shownUse()}>
                {(use) => (
                  <section aria-label={`Used by ${use().name}`}>
                    <ul>
                      <For each={use().lines}>{(line) => <li>{line}</li>}</For>
                    </ul>
                    <NameField engine={props.engine} label="Rename palette" name={use().name} rename={(to) => renamePalette(use(), to)} refused={setReason} />
                    <SecondPress colour="danger" label="Remove palette" again={`Press again to remove ${use().name}`} says={usesText(use().lines)} off={offFor(props.engine, undefined)} onAsk={() => setReason("")} onPress={() => void removePalette(use())} />
                  </section>
                )}
              </Show>
            </Match>
          </Switch>
        </div>
        <div class="programmer-size">
          <Field kind="text" label="Group name" value={name()} saves="each letter" onText={setName} />
          <Button label={storeGroupName()} {...offWith(storeOff())} onPress={() => void store()} />
        </div>
        <Show when={gridGroup()}>
          {(group) => (
            <>
              <div class="programmer-grid" role="grid" aria-label={group().name} style={{ "--columns": group().grid.columns }}>
                <Index each={placesOf(group(), patch())}>
                  {(row) => (
                    <div class="programmer-row" role="row">
                      <Index each={row()}>
                        {(place) => (
                          <div
                            class="programmer-cell"
                            role="gridcell"
                            aria-label={cellName(place().cell)}
                            aria-selected={placeSelected(place())}
                            data-fixture={place().fixture?.name}
                            onClick={() => pressPlace(place())}
                          >
                            {place().fixture?.name}
                          </div>
                        )}
                      </Index>
                    </div>
                  )}
                </Index>
              </div>
              <div class="programmer-size">
                <Field kind="text" label="Columns" value={String(group().grid.columns)} saves="enter or leave" refuse={sizeFault} onText={(typed) => void resize(group().name, Number(typed), null)} />
                <Field kind="text" label="Rows" value={String(group().grid.rows)} saves="enter or leave" refuse={sizeFault} onText={(typed) => void resize(group().name, null, Number(typed))} />
                <Button label="Move fixture" {...offWith(moveOff())} onPress={() => void moveFixture()} />
                <NameField engine={props.engine} label="Rename group" name={group().name} rename={(to) => renameGroup(group().name, to)} refused={setReason} />
              </div>
              <SecondPress colour="danger" label="Remove group" again={`Press again to remove ${group().name}`} says={goesWithGroup(group().name)} off={offFor(props.engine, undefined)} onAsk={() => setReason("")} onPress={() => void removeGroup(group().name)} />
            </>
          )}
        </Show>
      </div>
      <div class="programmer-side">
        <div class="programmer-record">
          <div class="programmer-size">
            <Button filled colour="manual" label="Record" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void record()} />
            <Button label="Update" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void update()} />
            <ReleaseButton engine={props.engine} programmer={props.programmer} refused={setReason} />
          </div>
          <div class="programmer-preview" role="group" aria-label="2D preview">
            <For each={patch()}>
              {(each) => <Show when={props.lights().get(each.fixture)}>{(light) => <LivePicture pixels={light().pixels} columns={light().columns} fixture={each.name} selected={selection().fixtures.includes(each.fixture)} />}</Show>}
            </For>
          </div>
        </div>
        <For each={newStacks()}>{(look) => <NewStack engine={props.engine} look={look} refused={setReason} />}</For>
        <Field kind="text" label="Fade" value={String(fade())} saves="enter or leave" refuse={secondsFault} onText={(text) => setFade(Number(text))} />
        <Picker kind="segments" label="Record option" options={named(Object.values(RECORD_OPTIONS))} picked={RECORD_OPTIONS[props.engine.picture()?.record_option ?? "ChangedAttributes"]} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPick={(name) => void setRecordOption(name)} />
        <Show when={updating()}>
          <section aria-label="Update">
            <ul>
              <Index each={updateLinesNow()}>
                {(line) => (
                  <li>
                    {line().text}
                    <Show when={line().palette}>
                      {(palette) => <Picker kind="segments" label={palette().name} options={named(CHOICES)} picked={choiceOf(line())} onPick={(name) => setChoices({ ...choices(), [line().key]: name as Choice })} />}
                    </Show>
                    <Show when={line().loose}>
                      <Picker kind="list" label="Add to cue" options={named(activeCues().map((each) => each.name))} picked={addName()} {...offWith(offFor(props.engine, undefined))} onPick={setAddName} />
                    </Show>
                  </li>
                )}
              </Index>
            </ul>
            <Button label="Confirm" {...offWith(offFor(props.engine, confirmWaits()))} onPress={() => void confirm()} />
          </section>
        </Show>
        <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
        <Unread engine={props.engine} place="Programmer" />
      </div>
    </section>
  );
}

/**
 * Release: it removes each value of the selection from the programmer in one step, with the Fade of the programmer. With no fixture selected it removes each value of the programmer (RELEASE-NOTHING).
 * It is filled while the programmer holds a value. The bar has it in each layout, and the Programmer beside Record.
 */
export function ReleaseButton(props: { engine: Engine; programmer: ProgrammerState; refused: (why: string) => void }) {
  const held = () => holdsValue(props.engine.picture());
  const nothing = () => unselected(props.engine, props.programmer.selection[0]()) !== undefined;
  const release = async () => {
    const fade = props.programmer.fade[0]();
    props.refused(
      nothing()
        ? commandError(await props.engine.command({ Release: { target: null, fade } })) ?? ""
        : await sendFor(props.engine, props.programmer.selection, (selected) => [{ Release: { target: oneTargetOf(selected), fade } }]),
    );
  };
  return <Button colour="manual" filled={held()} label="Release" {...offWith(offFor(props.engine, nothing() && !held() ? "The programmer holds no value" : undefined))} onPress={() => void release()} />;
}
