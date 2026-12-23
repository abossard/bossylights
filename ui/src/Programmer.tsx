import { createEffect, createMemo, createSignal, For, Index, Match, on, Show, Switch, type Accessor, type JSX } from "solid-js";
import { Channels, createChannelValues, Speeds } from "./Channels";
import type { Engine } from "./engine";
import type { ChannelNumbers, ChannelRule, Command, Cue, Grid, GridCell, Grouped, HeldLight, Member, Patched, Position, Property, Reply, Rgb, SavedLook, Target, View } from "./engine-api";
import { cellsOf, channelsOf, createControls, goboWheelsOf, mixesColour, outputByte, percentIn, speedsOf, travelOf, zoomOf, type GoboWheel } from "./fixture-controls";
import type { FixtureLight } from "./output-light";
import { ATTRIBUTES, type RecordOption } from "./picture";
import { commandError, inputTarget, Unread } from "./PlaybackControls";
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

/** The modes of the Record option, in their order (M7, A 126). Changed attributes is the mode of a new desk. */
const RECORD_OPTIONS: Record<RecordOption, string> = { ChangedAttributes: "Changed attributes", TouchedFixtures: "Touched fixtures", FullOutput: "Full output" };

/** One value that the programmer holds, and the cue that controls the channel below it, as the engine lists it for Update (A 119). */
type Source = Extract<Reply, { UpdateSources: unknown }>["UpdateSources"]["sources"][number];

/** What Confirm does with the held value of a palette line (A 122): the palette changes, so each cue that refers to it follows, or only the cue gets the value as its own. */
const CHOICES = ["Change the palette", "Only this cue"] as const;
type Choice = (typeof CHOICES)[number];

/** One line of the Update list (A 119, A 122): its text, the palette of the line when the cue gets the value from a palette, and the held values that it stores. */
interface UpdateLine {
  key: string;
  text: string;
  palette?: PaletteOf;
  sources: Source[];
}

/** The palette that a held value comes from, by the number that the cue refers to. The n-th palette of a kind has the number n (Q21). */
function paletteOfSource({ property, palette }: Source, palettes: readonly { name: string }[], positionPalettes: readonly { name: string }[]): PaletteOf | undefined {
  if (palette === null || (property !== "Colour" && property !== "Position")) return undefined;
  const kind = property === "Colour" ? "colour_palette" : "position_palette";
  const name = (kind === "colour_palette" ? palettes : positionPalettes)[palette - 1]?.name;
  return name === undefined ? undefined : { kind, name };
}

/**
 * The lines of the Update list: one for each palette that a cue gives to held values, with the palette, its cue stack and the cue (A 122),
 * and one for each cue that controls the other held values, with its cue stack and the cue (A 119). In the order of the cue stacks and of their cues.
 */
export function updateLines(sources: readonly Source[], looks: readonly SavedLook[], palettes: readonly { name: string }[], positionPalettes: readonly { name: string }[]): UpdateLine[] {
  const lines = new Map<string, UpdateLine>();
  for (const source of sources) {
    const name = looks.find((look) => look.look === source.look)?.name;
    if (name === undefined) continue;
    const palette = paletteOfSource(source, palettes, positionPalettes);
    const key = JSON.stringify([source.look, source.cue, palette?.kind, palette?.name]);
    const where = `${name}, Cue ${source.cue}`;
    const line = lines.get(key) ?? { key, text: palette === undefined ? where : `${palette.name}, ${where}`, palette, sources: [] };
    line.sources.push(source);
    lines.set(key, line);
  }
  return [...lines.values()];
}

/** The member of a source: its light. */
const lightOf = ({ light }: Source): Member => ({ Light: { light } });

/**
 * The command that stores the held value of a palette line into its palette, as the Store button of the palette does:
 * the colour of the first light of the line that holds one, or the position of each light of the line.
 * A colour that the programmer let go since the list showed has nothing to store.
 */
function storeInPalette(palette: PaletteOf, sources: readonly Source[], colourOf: (light: number) => Rgb | null | undefined): Command[] {
  if (palette.kind === "position_palette") return [{ SetPositionPalette: { name: palette.name, members: sources.map(lightOf) } }];
  const colour = sources.map((source) => colourOf(source.light)).find((each) => each);
  return colour ? [{ SetColourPalette: { name: palette.name, ...colour } }] : [];
}

/**
 * The commands of Confirm (A 119, A 122). A palette line with "Change the palette" stores the held value into its palette.
 * Each other line stores its held values into its cue: for each cue and property, one command for the lights that the cue controls.
 */
export function updateCommands(lines: readonly UpdateLine[], choiceOf: (line: UpdateLine) => Choice, colourOf: (light: number) => Rgb | null | undefined): Command[] {
  const commands: Command[] = [];
  const groups = new Map<string, { look: number; cue: number; property: Property; members: Member[] }>();
  for (const line of lines) {
    if (line.palette !== undefined && choiceOf(line) === "Change the palette") {
      commands.push(...storeInPalette(line.palette, line.sources, colourOf));
      continue;
    }
    for (const source of line.sources) {
      const key = JSON.stringify([source.look, source.cue, source.property]);
      const group = groups.get(key) ?? { look: source.look, cue: source.cue, property: source.property, members: [] };
      group.members.push(lightOf(source));
      groups.set(key, group);
    }
  }
  return [...commands, ...[...groups.values()].map(({ look, cue, property, members }): Command => ({ UpdateCue: { look, cue, property, target: { Members: { members } } } }))];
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
 * With each attribute the view shows the groups, Record, Update and Release with the 2D preview beside them, Fade and the Record option. "Store group" keeps the selection as a group with the name in "Group name".
 * The grid of the group that the operator pressed last shows. A press on a cell of a fixture selects the fixture as its button does. A press on a free cell selects the cell, and "Move fixture" moves the one selected fixture there.
 * Fade is a time in seconds: each fade channel of a palette goes from the output to the palette in that time, and wheels, shutter and macro channels jump. "Release", which is also in the bar, lets go in the same time.
 * `absent` is each view of the programmer that the layout does not show: the view names them, because the operator needs them to select a fixture and an attribute.
 * Record stores the values of the programmer as a cue in a new cue stack, starts it, releases the programmer and clears the selection. The Record option sets which values it stores (A 126).
 */
export function Programmer(props: { engine: Engine; programmer: ProgrammerState; lights: Accessor<ReadonlyMap<number, FixtureLight>>; absent: View[]; updated: () => void }) {
  const [selection, select] = props.programmer.selection;
  const [fade, setFade] = props.programmer.fade;
  const [using, setUsing] = props.programmer.using;
  const attribute = () => props.programmer.attribute[0]();
  const gridName = () => props.programmer.grid();
  const [name, setName] = createSignal("");
  const [paletteName, setPaletteName] = createSignal("");
  const [reason, setReason] = createSignal("");
  const [cell, setCell] = createSignal<GridCell>();
  createEffect(on(gridName, () => setCell(undefined), { defer: true }));
  /** The values of the Update list while it shows (A 119). Undefined while it is closed. */
  const [updating, setUpdating] = createSignal<Source[]>();
  /** The choice of each palette line of the Update list, by its key. A line with no choice has the first one (A 122). */
  const [choices, setChoices] = createSignal<Record<string, Choice>>({});
  const patch = () => props.engine.picture()?.patch ?? [];
  const groups = () => props.engine.picture()?.groups ?? [];
  const palettes = () => props.engine.picture()?.palettes ?? [];
  const positionPalettes = () => props.engine.picture()?.position_palettes ?? [];
  const fixture = () => firstOf(props.engine, selection());
  const off = () => selectionOff(props.engine, selection());
  const storeOff = () => offFor(props.engine, unselected(props.engine, selection()) ?? (name().trim() === "" ? "Type a group name" : undefined));
  const storePaletteOff = () => offFor(props.engine, unselected(props.engine, selection()) ?? (paletteName().trim() === "" ? "Type a palette name" : undefined));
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
  const store = async () => {
    const reply = await props.engine.command({ SetGroup: { name: name().trim(), members: selection().fixtures.map((each) => ({ Fixture: { fixture: each } })) } });
    setReason(commandError(reply) ?? "");
  };
  const storePalette = async () => {
    const reply = await props.engine.command({ SetColourPalette: { name: paletteName().trim(), ...heldColour() } });
    setReason(commandError(reply) ?? "");
  };
  const storePositions = async () => {
    const reply = await props.engine.command({ SetPositionPalette: { name: paletteName().trim(), members: selection().fixtures.map((each) => ({ Fixture: { fixture: each } })) } });
    setReason(commandError(reply) ?? "");
  };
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
    const refers = (cue: Cue) => [...cue.entries, ...(cue.groups ?? [])].some((entry) => entry.values[open.kind] === at + 1);
    return at < 0 ? undefined : { name: open.name, lines: usedBy(props.engine.picture()?.looks ?? [], refers) };
  };
  const press = async (palette: PaletteOf) => setReason(await pressPalette(props.engine, props.programmer, palette));
  const record = async () => setReason(commandError(await props.engine.command("Record")) ?? "");
  /** Sets the Record option of the programmer to the mode with the name `name` (A 126). */
  const setRecordOption = async (name: string) => {
    const option = (Object.keys(RECORD_OPTIONS) as RecordOption[]).find((each) => RECORD_OPTIONS[each] === name);
    if (option === undefined) return;
    setReason(commandError(await props.engine.command({ SetRecordOption: { option } })) ?? "");
  };
  const updateLinesNow = () => updateLines(updating() ?? [], props.engine.picture()?.looks ?? [], palettes(), positionPalettes());
  const choiceOf = (line: { key: string }): Choice => choices()[line.key] ?? CHOICES[0];
  /** A press on Update: the list of the palettes and the cues that control the held values shows. It stores nothing (A 119, A 122). */
  const update = async () => {
    const reply = await props.engine.updateSources();
    const shown = typeof reply === "object" && "UpdateSources" in reply ? reply.UpdateSources.sources : undefined;
    setReason(shown === undefined ? commandError(reply) ?? "" : "");
    setChoices({});
    setUpdating(shown);
  };
  /**
   * A press on Confirm: each held value goes into its palette or its cue as its choice says, and the list closes. The programmer keeps its values (A 119, A 122).
   * The stores are one change that Undo takes back (A 124): the engine keeps it when the stores changed a cue or a palette.
   */
  const confirm = async () => {
    const colourOf = (light: number) => props.engine.picture()?.lights.find((each) => each.light === light)?.colour;
    await props.engine.command("BeginUpdate");
    const replies = await Promise.all(updateCommands(updateLinesNow(), choiceOf, colourOf).map((command) => props.engine.command(command)));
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
                <Button label="Store colour palette" {...offWith(storePaletteOff())} onPress={() => void storePalette()} />
                <Button label="Store position palette" {...offWith(storePaletteOff())} onPress={() => void storePositions()} />
                <Button kind="toggle" label="Used by" state={using() === "off" ? "off" : "on"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => setUsing(using() === "off" ? "on" : "off")} />
              </div>
              <Show when={shownUse()}>
                {(use) => (
                  <section aria-label={`Used by ${use().name}`}>
                    <ul>
                      <For each={use().lines}>{(line) => <li>{line}</li>}</For>
                    </ul>
                  </section>
                )}
              </Show>
            </Match>
          </Switch>
        </div>
        <div class="programmer-size">
          <Field kind="text" label="Group name" value={name()} saves="each letter" onText={setName} />
          <Button label="Store group" {...offWith(storeOff())} onPress={() => void store()} />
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
              </div>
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
        <Field kind="text" label="Fade" value={String(fade())} saves="enter or leave" refuse={secondsFault} onText={(text) => setFade(Number(text))} />
        <Picker kind="segments" label="Record option" options={named(Object.values(RECORD_OPTIONS))} picked={RECORD_OPTIONS[props.engine.picture()?.record_option ?? "ChangedAttributes"]} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPick={(name) => void setRecordOption(name)} />
        <Show when={updating()}>
          {(sources) => (
            <section aria-label="Update">
              <ul>
                <Index each={updateLinesNow()}>
                  {(line) => (
                    <li>
                      {line().text}
                      <Show when={line().palette}>
                        {(palette) => <Picker kind="segments" label={palette().name} options={named(CHOICES)} picked={choiceOf(line())} onPick={(name) => setChoices({ ...choices(), [line().key]: name as Choice })} />}
                      </Show>
                    </li>
                  )}
                </Index>
              </ul>
              <Button label="Confirm" {...offWith(offFor(props.engine, sources().length === 0 ? "No cue controls a held value" : undefined))} onPress={() => void confirm()} />
            </section>
          )}
        </Show>
        <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
        <Unread engine={props.engine} place="Programmer" />
      </div>
    </section>
  );
}

/** Release (A 68): it removes each value of the selection from the programmer in one step, with the Fade of the programmer. The bar has it in each layout, and the Programmer beside Record. */
export function ReleaseButton(props: { engine: Engine; programmer: ProgrammerState; refused: (why: string) => void }) {
  const release = async () => props.refused(await sendFor(props.engine, props.programmer.selection, (selected) => [{ Release: { target: oneTargetOf(selected), fade: props.programmer.fade[0]() } }]));
  return <Button colour="manual" label="Release" {...offWith(selectionOff(props.engine, props.programmer.selection[0]()))} onPress={() => void release()} />;
}
