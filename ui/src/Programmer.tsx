import { createEffect, createMemo, createSignal, For, Index, Match, on, Show, Switch, type Accessor, type JSX } from "solid-js";
import { Channels, createChannelValues, Speeds } from "./Channels";
import type { Act, Engine } from "./engine";
import type { ChannelNumbers, Command, Cue, Grid, GridCell, Grouped, HeldLight, Patched, Position, Reply, Rgb, SavedCue, View } from "./engine-api";
import { cellsOf, channelsOf, createControls, createLiveReply, goboWheelsOf, outputByte, speedsOf, travelOf, type GoboWheel } from "./fixture-controls";
import type { FixtureLight } from "./lights";
import { holdsValue, type RecordOption } from "./picture";
import { pageNames } from "./mapping";
import { backToFull, inputTarget, stackLevel, stopStack } from "./PlaybackControls";
import { commandError } from "./refusals";
import { fixtureOf, hasRing, PALETTE_KINDS, paletteOff, pressPalette, program, shownOf, unselected, UNSELECTED, type Attribute, type PaletteOf, type ProgrammerState } from "./selection";
import { Button, Cell, Cells, Confirm as SecondPress, Fader, Field, List, ListRow, LivePicture, LivePictures, named, Note, offWith, PaletteButton, Picker, Row, Stack, View as Frame, XY } from "./kit/index";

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

/** Why Record, Update and Release are off. */
const HOLDS_NOTHING = "The programmer holds no value";

/** Why Store group is off, and why Move fixture is off, with a selected fixture. */
const UNNAMED_GROUP = "Type a group name";
const NOT_ONE = "Select one fixture of the group";
const NO_FREE_CELL = "Select a free cell";

/** Why a store of a palette is off, with a selected fixture. */
const UNNAMED_PALETTE = "Type a palette name";
const NO_COLOUR = "The programmer holds no colour";

/** A control of the programmer, from a line of the configuration of the engine (ALL-FADERS). */
type Shown = NonNullable<NonNullable<ReturnType<Engine["picture"]>>["programmer"]["controls"]>[number];

/** The number above the fader of a control: its value, "30 to 70" for different ones, "Off", and nothing for no number. */
const saysOf = ({ lowest, highest, off, step }: Shown): string => {
  if (lowest === null || highest === null) return off ? "Off" : "";
  const [low, high] = [lowest, highest].map((value) => Number((Math.round(value / step) * step).toFixed(3)));
  const range = low === high ? String(low) : `${low} to ${high}`;
  return off ? `Off, ${range}` : range;
};

/** "4 of 6 fixtures", while some selected fixtures do not have the control. */
const countOf = ({ fixtures, of }: Shown): string | undefined => (fixtures < of ? `${fixtures} of ${of} fixtures` : undefined);

/** The step of a control that all selected lights show. */
const chosenStep = (control: Shown): string | undefined => control.steps.find((each) => each.step === control.picked)?.name;

/** What the Programmer says about an attribute that no selected fixture has. */
const MISSING: Partial<Record<Attribute, string>> = { Intensity: "This fixture has no intensity", Colour: "This fixture has no red, green and blue", Position: "This fixture has no pan and tilt", Beam: "This fixture has no zoom, no strobe, no speed and no gobo", FX: "This fixture has no FX" };

/**
 * A Used by list (A 30, A 62): one line for each cue for which `refers` is true, with its cue stack and the cue, in the order of the cue stacks and of their cues.
 * The n-th row of a cue stack is Cue n.
 */
export const usedBy = (cues: readonly SavedCue[], refers: (cue: Cue) => boolean): string[] =>
  cues.flatMap((stack, at) => ("cue" in stack && refers(stack.cue) ? [`${stack.name}, Cue ${at - cues.findIndex((each) => each.stack === stack.stack) + 1}`] : []));

/** The cues that use the palette `number` of its kind, as Used by lists them. The palettes of each kind count apart (Q21). */
const paletteUses = (cues: readonly SavedCue[], kind: PaletteOf["kind"], number: number): string[] =>
  usedBy(cues, (cue) => [...cue.entries, ...(cue.groups ?? [])].some((entry) => entry.values[kind] === number));

/** The cues with a group entry for the group `name`. */
const groupUses = (cues: readonly SavedCue[], name: string): string[] => usedBy(cues, (cue) => [...(cue.groups ?? []), ...(cue.fx ?? [])].some((entry) => entry.group === name));

/** How many cues a Used by list has, as the first press on a Remove says it. */
export const usesText = (uses: string[]): string => (uses.length === 0 ? "No cue uses it" : uses.length === 1 ? "1 cue uses it" : `${uses.length} cues use it`);

/** The name of a store button (STORE-REPLACES): `label`, or, when `uses` has the cues of a name that is in use, what the button replaces and in how many cues. */
function storeName(label: string, name: string, uses: string[] | undefined): string {
  if (uses === undefined) return label;
  return `Replace ${name}, in ${uses.length === 0 ? "no cue" : uses.length === 1 ? "1 cue" : `${uses.length} cues`}`;
}

/** A field for the name of a part of the show. `rename` gives the new name to the desk and says why the desk refuses it: then the field shows the old name again. */
function NameField(props: { label: string; name: string; rename: (to: string) => Promise<string | undefined>; refused: (why: string) => void }) {
  /** The name that the operator typed, until the desk has it or refuses it. */
  const [typed, setTyped] = createSignal<string>();
  const name = createMemo(() => props.name);
  createEffect(on(name, () => setTyped(undefined), { defer: true }));
  const rename = async (text: string) => {
    const { refused } = props;
    setTyped(text);
    const why = await props.rename(text);
    if (why !== undefined) setTyped(undefined);
    refused(why ?? "");
  };
  return <Field kind="text" label={props.label} value={typed() ?? name()} saves="enter or leave" onText={(text) => void rename(text)} />;
}

/** The line of the new cue stack: its name in the field Name, its page and its place in Execute, and Stop (RECORD-RESULT). */
function NewStack(props: { engine: Engine; stack: number; refused: (why: string) => void }) {
  const name = () => props.engine.picture()?.cues.find((each) => each.stack === props.stack)?.name ?? "";
  const place = () => {
    const button = props.engine.picture()?.buttons.find((each) => each.stack === props.stack);
    return button && `${pageNames(props.engine.picture()?.pages ?? [])[button.page - 1]}, ${cellName(button.cell).toLowerCase()}`;
  };
  /** Why Stop is off. The hand can take a cue stack from the take of the open song, but not from a phase, a cue or another deck. */
  const why = () => {
    if (stackLevel(props.engine, props.stack) !== undefined) return undefined;
    const plays = props.engine.picture()?.song_stacks?.some((each) => each.stack === props.stack);
    return plays ? "The song plays the cue stack" : "The cue stack is off";
  };
  return (
    <Stack group label="New cue stack">
      <span>{place()}</span>
      <Row>
        <NameField label="Name" name={name()} rename={async (to) => commandError(await props.engine.command({ SetName: { stack: props.stack, name: to } }))} refused={props.refused} />
        <Button label="Stop" {...offWith(why())} onPress={() => void stopStack(props.engine, props.stack).then(props.refused)} />
      </Row>
    </Stack>
  );
}

/** The modes of the Record option, in their order (M7, A 126). Changed attributes is the mode of a new desk. */
const RECORD_OPTIONS: Record<RecordOption, string> = { ChangedAttributes: "Changed attributes", TouchedFixtures: "Touched fixtures", FullOutput: "Full output" };

/** The answer to Update: the values that the programmer holds, each with the cue that controls the channel below it, and the active cues (A 119, UPDATE-ADD). */
type Sources = Extract<Reply, { UpdateSources: unknown }>["UpdateSources"];
type Source = Sources["sources"][number];

/** What Confirm does with the held value of a palette line (A 122): the palette changes, so each cue that refers to it follows, or only the cue gets the value as its own. */
const CHOICES = ["Change the palette", "Only this cue"] as const;
type Choice = (typeof CHOICES)[number];

/** One line of the Update list (A 119, A 122): its text, the palette of the line when the cue gets the value from a palette, and the held values that it stores. */
interface UpdateLine {
  key: string;
  text: string;
  palette?: string;
  /** The line of the values that no cue controls: the operator selects the cue that takes them (UPDATE-ADD). */
  loose?: boolean;
  sources: Source[];
}

/** The name of the fixture of a held value. */
const sourceFixture = ({ held }: Source, patch: readonly Patched[]): string | undefined =>
  fixtureOf("Light" in held ? { Light: { light: held.Light.light } } : { Fixture: { fixture: held.Channels.fixture } }, patch)?.name;

/**
 * The lines of the Update list: one for each palette that a cue gives to held values, with the palette, its cue stack and the cue (A 122),
 * and one for each cue that controls the other held values, with its cue stack and the cue (A 119). In the order of the cue stacks and of their cues.
 * The last line has the values that no cue controls, with their fixtures (UPDATE-ADD).
 */
export function updateLines(sources: readonly Source[], cues: readonly SavedCue[], patch: readonly Patched[]): UpdateLine[] {
  const lines = new Map<string, UpdateLine>();
  for (const source of sources) {
    const { cue, held } = source;
    if (cue === null) continue;
    const name = cues.find((stack) => stack.stack === cue.stack)?.name;
    if (name === undefined) continue;
    const palette = cue.palette ?? undefined;
    // a colour palette and a position palette can have the same name
    const key = JSON.stringify([cue.stack, cue.cue, palette && "Light" in held && held.Light.property, palette]);
    const where = `${name}, Cue ${cue.cue}`;
    const line = lines.get(key) ?? { key, text: palette === undefined ? where : `${palette}, ${where}`, palette, sources: [] };
    line.sources.push(source);
    lines.set(key, line);
  }
  const loose = sources.filter((source) => source.cue === null);
  const text = [...new Set(loose.map((source) => sourceFixture(source, patch)))].join(", ");
  return [...lines.values(), ...(loose.length > 0 ? [{ key: "loose", text, loose: true, sources: loose }] : [])];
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

/**
 * The view Programmer: the values of the attribute that the view Attribute selects, for the fixtures that the Fixture selection selects.
 *
 * | Attribute | shows                                                                                                                    |
 * |-----------|--------------------------------------------------------------------------------------------------------------------------|
 * | Intensity | the controls of the engine                                                                                               |
 * | Colour    | the controls of the engine, and the colour palettes with the number of fixtures that take them                           |
 * | Position  | the controls of the engine, the XY pad when the fixture has both pan and tilt, and the position palettes                 |
 * | Beam      | the faders of the engine, the strobes, the buttons of the engine, the other speeds and the gobos of each gobo wheel      |
 * | FX        | the effect channels with their DMX values                                                                                |
 * | Channels  | a fader for each channel with its DMX value, and the tools for the selected channels                                     |
 * | Palettes  | the palettes of both kinds, and "Store". While "Used by" is pressed, a press on a palette shows its list and does not apply it |
 *
 * A control of the engine is data: its name, kind, range and values (ALL-FADERS). A fader starts at what the fixtures show, and Red, Green and Blue at what the programmer holds. Its thumb is pink while the programmer holds that value, also at 0, and then a press on its number releases it.
 * The strobes, the speeds, the XY pad and the gobos follow the first selected fixture that has the attribute, as the engine says.
 * With each attribute the view shows the groups, Record, Update and Release with the 2D preview beside them, Fade and the Record option. "Store group" keeps the selection as a group with the name in "Group name". A store that works clears the name, and on a name in use the store button says what it replaces (STORE-REPLACES).
 * The grid of the group that the operator pressed last shows. A press on a cell of a fixture selects the fixture as its button does. A press on a free cell selects the cell, and "Move fixture" moves the one selected fixture there. "Rename group" and "Remove group" are at the grid, and "Rename palette" and "Remove palette" are in the Used by list. Each cue that uses a removed group or palette keeps its values (GROUP-REMOVE, PALETTE-REMOVE).
 * Fade is a time in seconds: each fade channel of a palette goes from the output to the palette in that time, and wheels, shutter and macro channels jump. "Release", which is also in the bar, lets go in the same time.
 * `absent` is each view of the programmer that the layout does not show: the view names them, because the operator needs them to select a fixture and an attribute.
 * Record stores the values of the programmer as a cue in a new cue stack, starts it, releases the programmer and clears the selection. The Record option sets which values it stores (A 126). A line then shows the new cue stack until the programmer holds a value again (RECORD-RESULT).
 */
export function Programmer(props: { engine: Engine; programmer: ProgrammerState; lights: Accessor<ReadonlyMap<number, FixtureLight>>; absent: View[] }) {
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
  /** The press on Update that opened the list (A 119). Undefined while the list is closed. */
  const [opening, setOpening] = createSignal<object>();
  const answer = createLiveReply(props.engine, opening, async (press) => ({ press, reply: await props.engine.updateSources() }));
  /** What the engine says about this opening: an answer for an opening from before does not count. */
  const said = () => (answer()?.press === opening() ? answer() : undefined);
  /** The values of the open list. Undefined while it is closed, and before its first answer. */
  const updating = createMemo((): Sources | undefined => {
    const reply = said()?.reply;
    return typeof reply === "object" && "UpdateSources" in reply ? reply.UpdateSources : undefined;
  }, undefined, { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  createEffect(() => {
    const now = said();
    if (now === undefined || updating() !== undefined) return;
    setReason(commandError(now.reply) ?? "");
    setOpening(undefined);
  });
  createEffect(() => !props.engine.ready() && setOpening(undefined));
  /** The name of the active cue that the operator selected in "Add to cue", for the values that no cue controls (UPDATE-ADD). */
  const [addName, setAddName] = createSignal("");
  /** The choice of each palette line of the Update list, by its key. A line with no choice has the first one (A 122). */
  const [choices, setChoices] = createSignal<Record<string, Choice>>({});
  const patch = () => props.engine.picture()?.patch ?? [];
  const groups = () => props.engine.picture()?.groups ?? [];
  const palettes = createMemo(() => props.engine.picture()?.palettes ?? []);
  const positionPalettes = createMemo(() => props.engine.picture()?.position_palettes ?? []);
  const fixture = () => shownOf(props.engine, selection());
  const off = () => unselected(props.engine, selection());
  const storeOff = () => off() ?? (name() === "" ? UNNAMED_GROUP : undefined);
  const unnamed = () => (paletteName() === "" ? UNNAMED_PALETTE : undefined);
  /** With no held colour a store would store black (STORE-REPLACES). */
  const storeColourOff = () => off() ?? (holds("colour") ? undefined : NO_COLOUR) ?? unnamed();
  const storePositionOff = () => off() ?? unnamed();
  const cues = createMemo(() => props.engine.picture()?.cues ?? []);
  const storeGroupName = () => {
    const typed = name();
    return storeName("Store group", typed, groups().some((group) => group.name === typed) ? groupUses(cues(), typed) : undefined);
  };
  const storePaletteName = (label: string, kind: PaletteOf["kind"]) => {
    const typed = paletteName();
    const at = (kind === "colour_palette" ? palettes() : positionPalettes()).findIndex((each) => each.name === typed);
    return storeName(label, typed, at < 0 ? undefined : paletteUses(cues(), kind, at + 1));
  };
  /** What the first press on Remove group says: the cues that use the group, and its group master, which goes with it. */
  const goesWithGroup = (group: string) => [usesText(groupUses(cues(), group)), backToFull(group, props.engine.picture()) ?? []].flat().join(". ");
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
  const moveOff = () => (moving() === undefined ? NOT_ONE : freeCell() === undefined ? NO_FREE_CELL : undefined);
  /** What the programmer holds for the light that the faders show. A value that it does not hold is null. */
  const heldLight = (): HeldLight | undefined => heldLights().find(({ light }) => light === (selection().light ?? 0));
  const first = createMemo(() => fixture()?.fixture);
  /** The faders forget the value that they sent when the engine goes, and when another fixture shows. */
  const session = createMemo(() => {
    first();
    return props.engine.ready() ? Symbol() : undefined;
  });
  /** Tells the engine what the hand did with a fader. `input` shows its value `next` until the first picture after the reply. */
  const move = <T,>(input: { expect: (value: T) => (accepted: boolean) => void }, next: T, act: Act) => {
    const settle = input.expect(next);
    void program(props.engine, act).then((why) => {
      settle(why === "");
      setReason(why);
    });
  };
  const controls = createControls(props.engine, fixture);
  /** After a move, the XY pad shows the position that it sent until the first picture after the reply, so a fast next move starts from it. */
  const position = inputTarget<Position>({ engine: props.engine, session });
  const shownPosition = () => position.read(heldLight()?.position ?? { pan: 0, tilt: 0 });
  const setPosition = (next: Position) => move(position, next, { Set: { Position: next } });
  /** What the programmer holds for the lights of the fixture that shows, or for a selected group with no fixture: the engine gives that as light 0. */
  const heldLights = (): HeldLight[] => {
    const { fixtures, group, groups } = selection();
    if (fixtures.length === 0) return groups.flatMap((of) => (of.group === group ? [of.held] : []));
    const shown = fixture();
    return shown === undefined ? [] : (props.engine.picture()?.lights ?? []).filter(({ light }) => light >= shown.first && light < shown.first + shown.lights);
  };
  const setGobo = (wheel: GoboWheel, name: string) => {
    const gobo = wheel.gobos.find((each) => each.name === name)?.gobo;
    if (gobo) void program(props.engine, { Set: { Gobo: gobo } }).then(setReason);
  };
  /** The byte that the outputs send for a channel of the Controls reply. */
  const byteOf = (channel: ChannelNumbers): number => {
    const shown = fixture();
    return shown === undefined ? 0 : outputByte(props.engine.picture()?.frame ?? [], shown, cellsOf(controls()), channel);
  };
  /** The controls that the engine gives for the attribute (ALL-FADERS). The window draws each one by its kind and knows no name. */
  const shownControls = createMemo(() => selection().controls ?? [], undefined, { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
  const releaseControl = async (control: Shown) => setReason(await program(props.engine, { ReleaseControl: { control: control.number, fade: fade() } }));
  /** The steps of a control show a press at once, with its mark, until the first picture after the reply. */
  const stepsOf = (number: number) => {
    const target = inputTarget<{ step: string; held: boolean } | undefined>({ engine: props.engine, session });
    const [sends, sent] = createSignal(undefined, { equals: false });
    const last = () => (sends(), target.read(undefined));
    const control = () => shownControls().find((each) => each.number === number);
    const chosen = () => last()?.step ?? (control() && chosenStep(control()!));
    const held = () => last()?.held ?? control()?.held === true;
    /** Tells the engine which step the hand pressed, the first one is Off. The engine sets it, or lets it go at a second press: the mark shows the same at once. */
    const press = (name: string) => {
      const step = control()?.steps.find((each) => each.name === name)?.step;
      if (step === undefined) return;
      const settle = target.expect({ step: name, held: !(held() && chosen() === name) });
      sent(undefined);
      void program(props.engine, { Press: { control: number, step, fade: fade() } }).then((why) => {
        settle(why === "");
        sent(undefined);
        setReason(why);
      });
    };
    return { chosen, held, press };
  };
  /** The fader of a control, with a button below it for each of its steps. */
  const ControlFader = (own: { control: Shown; sent: number | undefined; steps: string[]; picks: ReturnType<typeof stepsOf>; holds: readonly string[] | undefined; onChange: (to: number) => void }) => (
    <Stack>
      <Fader
        label={own.control.name}
        ring={hasRing(props.programmer, { control: own.control.number })}
        most={own.control.most}
        by={own.control.step}
        held={own.control.held}
        value={own.sent ?? own.control.start}
        says={own.sent === undefined ? saysOf(own.control) : undefined}
        {...(countOf(own.control) === undefined ? {} : { sub: countOf(own.control) })}
        {...(own.holds === undefined ? {} : { holds: own.holds })}
        onRelease={() => void releaseControl(own.control)}
        onChange={own.onChange}
      />
      <For each={own.steps}>
        {(step) => <Button kind="toggle" label={step} says={`${own.control.name} ${step}`} programmed={own.picks.held() && own.picks.chosen() === step} state={own.picks.chosen() === step ? "on" : "off"} onPress={() => own.picks.press(step)} />}
      </For>
    </Stack>
  );
  /** The controls of the attribute, or those of 1 kind. A fader keeps the room of the lines in `holds` under its name, and shows the value that it sent until the first picture after the reply. */
  const Controls = (own: { kind?: Shown["kind"]; holds?: readonly string[] }) => (
    <For each={shownControls().filter((control) => own.kind === undefined || control.kind === own.kind).map((control) => control.number)}>
      {(number) => {
        const target = inputTarget<number | undefined>({ engine: props.engine, session });
        const sent = () => target.read(undefined);
        /** They change only with their names, so a press keeps its button and the focus on it. */
        const steps = createMemo(() => shownControls().find((control) => control.number === number)?.steps.map((each) => each.name) ?? [], [], { equals: (was, now) => was.join("\n") === now.join("\n") });
        const options = createMemo(() => named(steps()));
        const picks = stepsOf(number);
        return (
          <Show when={shownControls().find((control) => control.number === number)}>
            {(control) => (
              <Switch>
                <Match when={control().kind === "Fader"}>
                  <ControlFader control={control()} sent={sent()} steps={steps()} picks={picks} holds={own.holds} onChange={(to) => move(target, to, { Move: { fader: { Control: number }, to: wordOf(to, control().most) } })} />
                </Match>
                <Match when={control().kind === "Buttons"}>
                  <Picker kind="cards" label={control().name} sub={countOf(control())} options={options()} picked={picks.chosen() ?? ""} held={picks.held()} onPick={picks.press} />
                </Match>
              </Switch>
            )}
          </Show>
        );
      }}
    </For>
  );
  /** The thumb is pink while the programmer holds the value, also at 0. The picture holds the colour as one value and the position as one value (A 11, A 15). */
  const holds = (value: "colour" | "position"): boolean => heldLights().some((light) => light[value] !== null);
  /** Sends a store. A store that works clears the name in `named` (STORE-REPLACES). */
  const stored = async (act: Act, named: (name: string) => void) => {
    const why = await program(props.engine, act);
    setReason(why);
    if (why === "") named("");
  };
  const store = () => stored({ StoreGroup: { name: name() } }, setName);
  const storePalette = () => stored({ StoreColour: { name: paletteName() } }, setPaletteName);
  const storePositions = () => stored({ StorePositions: { name: paletteName() } }, setPaletteName);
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
    return at < 0 ? undefined : { ...open, lines: paletteUses(cues(), open.kind, at + 1) };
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
  const removeGroup = async (group: string) => setReason(commandError(await props.engine.command({ RemoveGroup: { name: group } }), "cues") ?? "");
  const renamePalette = ({ kind, name }: PaletteOf, to: string) =>
    rename({ RenamePalette: { kind: PALETTE_KINDS[kind], from: name, to } }, {
      of: kind === "colour_palette" ? palettes : positionPalettes,
      from: name,
      to,
      follow: () => setUsing((now) => (typeof now === "object" && now.kind === kind && now.name === name ? { kind, name: to } : now)),
    });
  const removePalette = async ({ kind, name }: PaletteOf) => {
    const why = commandError(await props.engine.command({ RemovePalette: { kind: PALETTE_KINDS[kind], name } }), "cues");
    setReason(why ?? "");
    if (why === undefined) setUsing("on");
  };
  const press = async (palette: PaletteOf) => setReason(await pressPalette(props.engine, props.programmer, palette));
  const record = async () => {
    setReason(commandError(await props.engine.command("Record")) ?? "");
  };
  /** Sets the Record option of the programmer to the mode with the name `name` (A 126). */
  const setRecordOption = async (name: string) => {
    const option = (Object.keys(RECORD_OPTIONS) as RecordOption[]).find((each) => RECORD_OPTIONS[each] === name);
    if (option === undefined) return;
    setReason(commandError(await props.engine.command({ SetRecordOption: { option } })) ?? "");
  };
  const updateLinesNow = () => updateLines(updating()?.sources ?? [], cues(), patch());
  /** The active cues of the Update list, each with its name. */
  const activeCues = () =>
    (updating()?.active ?? []).flatMap((at) => {
      const name = cues().find((stack) => stack.stack === at.stack)?.name;
      return name === undefined ? [] : [{ name: `${name}, Cue ${at.cue}`, at }];
    });
  const addTo = () => activeCues().find((each) => each.name === addName())?.at;
  /** Why Confirm is off: no value shows, or only values that no cue controls and no cue for them. */
  const confirmWaits = (): string | undefined => {
    const lines = updateLinesNow();
    if (lines.length === 0) return HOLDS_NOTHING;
    if (lines.some((line) => !line.loose) || addTo() !== undefined) return undefined;
    return activeCues().length === 0 ? "No cue is active" : "Select a cue";
  };
  const choiceOf = (line: { key: string }): Choice => choices()[line.key] ?? CHOICES[0];
  /** A press on Update: the list of the palettes and the cues that control the held values shows, and it follows the engine while it is open. It stores nothing (A 119, A 122). */
  const update = () => {
    setReason("");
    setChoices({});
    setAddName("");
    setOpening((open) => open ?? {});
  };
  /**
   * A press on Confirm: each held value goes into its palette or its cue as its choice says, and the list closes. The programmer keeps its values (A 119, A 122).
   * The stores are one change that Undo takes back (UNDO).
   */
  const confirm = async () => {
    const lines = updateLinesNow().map((line) => ({ sources: line.sources, palette: choiceOf(line) === "Change the palette" }));
    const why = await program(props.engine, { Confirm: { lines, cue: addTo() ?? null } });
    setReason(why);
    if (why === "") setOpening(undefined);
  };
  const ColourPalettes = () => (
    <Row label="Colour palettes">
      <For each={palettes()}>
        {(palette) => <PaletteButton name={palette.name} colour={cssOf(palette.light ?? palette.colour)} off={paletteOff(props.engine, props.programmer)} onPress={() => void press({ kind: "colour_palette", name: palette.name })} />}
      </For>
    </Row>
  );
  const PositionPalettes = () => (
    <Row label="Position palettes">
      <For each={positionPalettes()}>
        {(palette) => <PaletteButton name={palette.name} off={paletteOff(props.engine, props.programmer)} onPress={() => void press({ kind: "position_palette", name: palette.name })} />}
      </For>
    </Row>
  );
  /** The controls of an attribute when a selected fixture has it, else the text that says that none has it. */
  const Has = (own: { when: boolean; children: JSX.Element }) => (
    <Show when={own.when} fallback={<Note>{off() ?? (controls.loading ? "" : MISSING[attribute()])}</Note>}>
      {own.children}
    </Show>
  );
  const rules = createMemo(() => channelsOf(controls()));
  const effects = () => rules().filter((rule) => rule.function === "Effect");
  const wheels = createMemo(() => goboWheelsOf(controls()));
  const speeds = createMemo(() => speedsOf(controls()));
  const channelValues = createChannelValues({ engine: props.engine, session, programmer: props.programmer, fixture, refused: setReason });
  const chosen = () => fixture() !== undefined;
  /** The side of the view: what stores or releases the values that the programmer holds. What comes after a press is at its end. */
  const Storing = () => (
    <>
      <Row>
        <Stack>
          <Button filled colour="manual" label="Record" onPress={() => void record()} />
          <Button label="Update" onPress={update} />
        </Stack>
        <LivePictures label="2D preview">
          <For each={patch()}>
            {(each) => <Show when={props.lights().get(each.fixture)}>{(light) => <LivePicture pixels={light().pixels} columns={light().columns} fixture={each.name} selected={selection().fixtures.includes(each.fixture)} />}</Show>}
          </For>
        </LivePictures>
      </Row>
      <Row>
        <ReleaseButton engine={props.engine} programmer={props.programmer} refused={setReason} />
        <Field kind="text" label="Fade" value={String(fade())} saves="enter or leave" refuse={secondsFault} onText={(text) => setFade(Number(text))} />
      </Row>
      <Picker kind="segments" label="Record option" options={named(Object.values(RECORD_OPTIONS))} picked={RECORD_OPTIONS[props.engine.picture()?.record_option ?? "ChangedAttributes"]} onPick={(name) => void setRecordOption(name)} />
      <Show when={props.engine.picture()?.recorded} keyed>
        {(stack) => <NewStack engine={props.engine} stack={stack} refused={setReason} />}
      </Show>
      <Show when={updating()}>
        <Stack label="Update">
          <List label="Values">
            <Index each={updateLinesNow()}>
              {(line) => (
                <ListRow
                  name={line().text}
                  more={
                    <>
                      <Show when={line().palette}>
                        {(palette) => <Picker kind="segments" label={palette()} options={named(CHOICES)} picked={choiceOf(line())} onPick={(name) => setChoices({ ...choices(), [line().key]: name as Choice })} />}
                      </Show>
                      <Show when={line().loose}>
                        <Picker kind="list" label="Add to cue" options={named(activeCues().map((each) => each.name))} picked={addName()} onPick={setAddName} />
                      </Show>
                    </>
                  }
                />
              )}
            </Index>
          </List>
          <Button label="Confirm" {...offWith(confirmWaits())} onPress={() => void confirm()} />
        </Stack>
      </Show>
    </>
  );
  return (
    <Frame name="Programmer" refused={reason()} side={<Storing />}>
      <Show when={props.absent.length > 0}>
        <Note>{`This layout does not show ${props.absent.map((view) => `the view ${view}`).join(" and ")}. Press Arrange to show each view that you need.`}</Note>
      </Show>
      <Switch>
        <Match when={attribute() === "Intensity"}>
          <Row>
            {/* with nothing selected the view keeps the place of its fader, and says why it is off. The fader of a selection keeps the room of that line, so a press on a fixture moves nothing */}
            <Show when={off() === undefined} fallback={<Fader label="Intensity" most={100} value={0} {...offWith(off())} holds={[UNSELECTED]} onRelease={() => undefined} onChange={() => undefined} />}>
              <Has when={shownControls().length > 0}>
                <Controls holds={[UNSELECTED]} />
              </Has>
            </Show>
          </Row>
        </Match>
        <Match when={attribute() === "Colour"}>
          <Row faders={shownControls().length}>
            <Has when={chosen() || shownControls().length > 0}>
              <Controls />
            </Has>
            <Stack>
              <ColourPalettes />
              <Show when={selection().coloured > 0 && selection().coloured < selection().fixtures.length}>
                <Note>{`The palettes go to ${selection().coloured} of ${selection().fixtures.length} fixtures`}</Note>
              </Show>
            </Stack>
          </Row>
        </Match>
        <Match when={attribute() === "Position"}>
          <Row>
            <Has when={shownControls().length > 0}>
              <Controls />
              {/* A fixture type with no travel in degrees has only the pad. */}
              <Show when={(travelOf(controls()).pan > 0) === (travelOf(controls()).tilt > 0)}>
                <XY label="XY pad" across={percentOf(shownPosition().pan)} up={percentOf(shownPosition().tilt)} held={holds("position")} onChange={(across, up) => setPosition({ pan: wordOf(across, 100), tilt: wordOf(up, 100) })} />
              </Show>
            </Has>
            <Stack>
              <PositionPalettes />
            </Stack>
          </Row>
        </Match>
        <Match when={attribute() === "Beam"}>
          <Row faders={shownControls().filter((control) => control.kind === "Fader").length + speeds().reduce((all, speed) => all + speed.faders.length, 0)}>
            <Has when={chosen() || shownControls().length > 0}>
              <Controls kind="Fader" />
              <Speeds speeds={speeds().filter((speed) => speed.strobe)} values={channelValues} />
              <Show when={shownControls().some((control) => control.kind === "Buttons")}>
                <Stack>
                  <Controls kind="Buttons" />
                </Stack>
              </Show>
              <Speeds speeds={speeds().filter((speed) => !speed.strobe)} values={channelValues} />
              <For each={wheels()}>
                {(wheel) => (
                  <Picker
                    kind="cards"
                    label={wheel.label}
                    options={named(wheel.gobos.map((gobo) => gobo.name))}
                    picked={wheel.gobos.find(({ low, high }) => byteOf(wheel.channel) >= low && byteOf(wheel.channel) <= high)?.name ?? ""}
                    onPick={(name) => setGobo(wheel, name)}
                  />
                )}
              </For>
            </Has>
          </Row>
        </Match>
        <Match when={attribute() === "FX"}>
          <Has when={chosen()}>
            {/* The effect channels of the fixture that shows, each with the DMX value at the output. */}
            <List label="FX">
              <For each={effects()}>{(rule) => <ListRow name={rule.name} readings={[String(byteOf(rule.channel))]} />}</For>
            </List>
          </Has>
        </Match>
        <Match when={attribute() === "Channels"}>
          <Has when={chosen()}>
            <Channels engine={props.engine} programmer={props.programmer} fixture={fixture()} rules={rules()} values={channelValues} />
          </Has>
        </Match>
        <Match when={attribute() === "Palettes"}>
          <Stack>
            <ColourPalettes />
            <PositionPalettes />
            <Row>
              <Field kind="text" label="Palette name" value={paletteName()} saves="each letter" onText={setPaletteName} />
              <Button label={storePaletteName("Store colour palette", "colour_palette")} reasons={[UNSELECTED, NO_COLOUR, UNNAMED_PALETTE]} {...offWith(storeColourOff())} onPress={() => void storePalette()} />
              <Button label={storePaletteName("Store position palette", "position_palette")} reasons={[UNSELECTED, UNNAMED_PALETTE]} {...offWith(storePositionOff())} onPress={() => void storePositions()} />
              <Button kind="toggle" label="Used by" state={using() === "off" ? "off" : "on"} onPress={() => setUsing(using() === "off" ? "on" : "off")} />
            </Row>
            <Show when={shownUse()}>
              {(use) => (
                <Stack title={`Used by ${use().name}`}>
                  <List label="Cues" empty="No cue uses it.">
                    <For each={use().lines}>{(line) => <ListRow name={line} />}</For>
                  </List>
                  <Row>
                    <NameField label="Rename palette" name={use().name} rename={(to) => renamePalette(use(), to)} refused={setReason} />
                    <SecondPress colour="danger" label="Remove palette" again={`Press again to remove ${use().name}`} says={usesText(use().lines)} onAsk={() => setReason("")} onPress={() => void removePalette(use())} />
                  </Row>
                </Stack>
              )}
            </Show>
          </Stack>
        </Match>
      </Switch>
      <Row>
        <Field kind="text" label="Group name" value={name()} saves="each letter" onText={setName} />
        <Button label={storeGroupName()} reasons={[UNSELECTED, UNNAMED_GROUP]} {...offWith(storeOff())} onPress={() => void store()} />
      </Row>
      <Show when={gridGroup()}>
        {(group) => (
          <>
            <Cells label={group().name} rows={placesOf(group(), patch())}>
              {(place) => <Cell name={cellName(place().cell)} text={place().fixture?.name} picked={placeSelected(place())} onPress={() => pressPlace(place())} />}
            </Cells>
            <Row>
              <Field kind="text" label="Columns" value={String(group().grid.columns)} saves="enter or leave" refuse={sizeFault} onText={(typed) => void resize(group().name, Number(typed), null)} />
              <Field kind="text" label="Rows" value={String(group().grid.rows)} saves="enter or leave" refuse={sizeFault} onText={(typed) => void resize(group().name, null, Number(typed))} />
              <Button label="Move fixture" reasons={[NOT_ONE, NO_FREE_CELL]} {...offWith(moveOff())} onPress={() => void moveFixture()} />
              <NameField label="Rename group" name={group().name} rename={(to) => renameGroup(group().name, to)} refused={setReason} />
              <SecondPress colour="danger" label="Remove group" again={`Press again to remove ${group().name}`} says={goesWithGroup(group().name)} onAsk={() => setReason("")} onPress={() => void removeGroup(group().name)} />
            </Row>
          </>
        )}
      </Show>
    </Frame>
  );
}

/** Why Release has nothing to take: no fixture is selected, and the programmer holds no value. */
export const releaseOff = (engine: Engine, programmer: ProgrammerState) => (unselected(engine, programmer.selection[0]()) !== undefined && !holdsValue(engine.picture()) ? HOLDS_NOTHING : undefined);

/**
 * Release: it removes each value of the selection from the programmer in one step, with the Fade of the programmer. With no fixture selected it removes each value of the programmer (RELEASE-NOTHING).
 * It is filled while the programmer holds a value. The bar has it in each layout, and the Programmer beside Record.
 */
export function ReleaseButton(props: { engine: Engine; programmer: ProgrammerState; refused: (why: string) => void }) {
  const release = async () => props.refused(await program(props.engine, { Release: { fade: props.programmer.fade[0]() } }));
  return <Button colour="manual" filled={holdsValue(props.engine.picture())} label="Release" reasons={[HOLDS_NOTHING]} {...offWith(releaseOff(props.engine, props.programmer))} onPress={() => void release()} />;
}
