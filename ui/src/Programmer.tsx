import { createResource, createSignal, For, Index, Show, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { Cell, Command, Cue, Grid, GridCell, Grouped, HeldLight, Member, Patched, Position, Property, Reply, Rgb, SavedLook, Target } from "./engine-api";
import { sizeFault, travelOf } from "./Patch";
import { commandError, Unread } from "./PlaybackControls";
import { Button, Fader, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** The 16-bit word that `SetIntensity` and `SetColour` send for a fader at `percent`. */
const intensityOf = (percent: number): number => Math.round((percent * 65535) / 100);

/** Why the fields "Fade", "Fade in", "Hold", "Fade out" and "Default Fade out" refuse a text: each takes a time in seconds from 0 (A 39, A 40, A 41, A 49, A 64). */
export const secondsFault = (text: string) => (/^\d+(\.\d+)?$/.test(text.trim()) ? undefined : "Type a time in seconds, for example 1.5");

/** The percent of a 16-bit word. */
const percentOf = (word: number): number => Math.round((word * 100) / 65535);

/** True when a fixture has colour mixing, from its Controls reply. */
const mixesColour = (reply: Reply | undefined): boolean =>
  typeof reply === "object" && "Controls" in reply && reply.Controls.cells.some((cell: Cell) => cell.controls.some((control) => "Colour" in control));

/** The 16-bit word that `SetProperty` sends for a fader at `degrees` on a travel of `of` degrees. */
const wordOf = (degrees: number, of: number): number => Math.round((degrees * 65535) / of);

/** The degrees of a 16-bit word on a travel of `of` degrees. */
const degreesOf = (word: number, of: number): number => Math.round((word * of) / 65535);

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
function pressFixture(selection: Selection, fixture: number): Selection {
  if (selection.applied) return { fixtures: [fixture], applied: false };
  const fixtures = selection.fixtures.includes(fixture) ? selection.fixtures.filter((each) => each !== fixture) : [...selection.fixtures, fixture];
  return { fixtures, applied: false };
}

/** The patched fixture of a member of a group: a light member gives the fixture that has the light. */
const fixtureOf = (member: Member, patch: readonly Patched[]): Patched | undefined =>
  patch.find((each) => ("Fixture" in member ? each.fixture === member.Fixture.fixture : member.Light.light >= each.first && member.Light.light < each.first + each.lights));

/** The patched fixtures of a group, in its order: a light member gives the fixture that has the light. */
function fixturesOf(group: Grouped, patch: readonly Patched[]): number[] {
  const fixtures = group.members.flatMap((member) => fixtureOf(member, patch)?.fixture ?? []);
  return [...new Set(fixtures)];
}

/** A press on a group button selects the fixtures of the group. A second press clears the selection. */
function pressGroup(selection: Selection, group: Grouped, patch: readonly Patched[]): Selection {
  return selection.group === group.name ? NONE : { fixtures: fixturesOf(group, patch), group: group.name, applied: false };
}

/** What a value of the programmer goes to: the group when a group button made the selection, else each selected fixture. */
const targetsOf = (selection: Selection): Target[] =>
  selection.group !== undefined ? [{ Group: { group: selection.group } }] : selection.fixtures.map((fixture) => ({ Fixture: { fixture } }));

/** The full selection as one target: the group when a group button made the selection, else the list of the selected fixtures. */
const oneTargetOf = (selection: Selection): Target =>
  selection.group !== undefined ? { Group: { group: selection.group } } : { Members: { members: selection.fixtures.map((fixture) => ({ Fixture: { fixture } })) } };

/** The first selected fixture, when the patch has it. */
const firstOf = (engine: Engine, selection: Selection): Patched | undefined => engine.picture()?.patch.find((each) => each.fixture === selection.fixtures[0]);

/** Why a value of the programmer is off: the engine is gone, or no fixture is selected. */
const selectionOff = (engine: Engine, selection: Selection): string | undefined => (!engine.ready() ? ENGINE_GONE : firstOf(engine, selection) === undefined ? "Select a fixture" : undefined);

/**
 * Sends the commands that `commands` makes from the selection. The next press on a fixture then starts a new selection.
 * It gives the reason of the first refusal, or an empty text.
 */
async function sendFor(engine: Engine, [selection, setSelection]: Signal<Selection>, commands: (selection: Selection) => Command[]): Promise<string> {
  const sent = commands(selection());
  setSelection({ ...selection(), applied: true });
  const replies = await Promise.all(sent.map((each) => engine.command(each)));
  return replies.map(commandError).find((why) => why !== undefined) ?? "";
}

/** Sends the commands of `command` for each target of the selection, as `sendFor` does. */
const applyTo = (engine: Engine, selection: Signal<Selection>, command: (target: Target) => Command | Command[]): Promise<string> =>
  sendFor(engine, selection, (selected) => targetsOf(selected).flatMap(command));

/** A palette by its kind and name. Its number is its place in the palettes of its kind, from 1 (Q21). */
interface PaletteOf {
  kind: "colour_palette" | "position_palette";
  name: string;
}

/**
 * A Used by list (A 30, A 62): one line for each cue for which `refers` is true, with its cue stack and the cue, in the order of the cue stacks and of their cues.
 * The n-th row of a look is Cue n.
 */
export const usedBy = (looks: readonly SavedLook[], refers: (cue: Cue) => boolean): string[] =>
  looks.flatMap((look, at) => ("cue" in look && refers(look.cue) ? [`${look.name}, Cue ${at - looks.findIndex((each) => each.look === look.look) + 1}`] : []));

/** One value that the programmer holds, and the cue that controls the channel below it, as the engine lists it for Update (A 119). */
type Source = Extract<Reply, { UpdateSources: unknown }>["UpdateSources"]["sources"][number];

/** The lines of the Update list (A 119): one for each cue that controls a held value, with its cue stack and the cue, in the order of the cue stacks and of their cues. */
export const updateLines = (sources: readonly Source[], looks: readonly SavedLook[]): string[] => [
  ...new Set(
    sources.flatMap((source) => {
      const name = looks.find((look) => look.look === source.look)?.name;
      return name === undefined ? [] : [`${name}, Cue ${source.cue}`];
    }),
  ),
];

/** The commands of Confirm (A 119): for each cue and property, one command that stores the held values of the lights that the cue controls. */
export function updateCommands(sources: readonly Source[]): Command[] {
  const groups = new Map<string, { look: number; cue: number; property: Property; members: Member[] }>();
  for (const { look, cue, property, light } of sources) {
    const key = JSON.stringify([look, cue, property]);
    const group = groups.get(key) ?? { look, cue, property, members: [] };
    group.members.push({ Light: { light } });
    groups.set(key, group);
  }
  return [...groups.values()].map(({ look, cue, property, members }) => ({ UpdateCue: { look, cue, property, target: { Members: { members } } } }));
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

/** The programmer: select fixtures or a group, then set their intensity by hand. A press on a fixture adds it to the selection; "Store group" keeps the selection as a group with the name in "Group name". A press on a group button shows the grid of the group until a press on another group button. A press on a cell of a fixture selects the fixture as its button does. A press on a free cell selects the cell, and "Move fixture" moves the one selected fixture there. "Columns" and "Rows" set the size of the grid. "Store colour palette" stores the colour of the first selected fixture as a colour palette with the name in "Palette name". A press on a colour palette button gives the selection the colour of the palette. "Store position palette" stores the pan and tilt of each selected fixture as a position palette with the name in "Palette name". A press on a position palette button gives each selected fixture that is in the palette its own position. "Fade" holds a time in seconds. Its first value is 0 s. Each fade channel of a palette goes from the output to the palette in that time, and wheels, shutter and macro channels jump. "Release" in the bar lets go in the same time: each fade channel goes from the output to the value below. When the first selected fixture has pan and tilt, a Pan and a Tilt fader in degrees show. When it has colour mixing, a Red, a Green and a Blue fader in percent show. Each fader shows the value that the engine holds for the first selected fixture, and its thumb is pink while the programmer holds that value, also at 0. Record stores the values of the programmer as a cue in a new cue stack, starts it, releases the programmer and clears the selection. While "Used by" is pressed, a press on a palette button shows the Used by list of the palette and does not apply it. */
export function Programmer(props: { engine: Engine; selection: Signal<Selection>; fade: Signal<number> }) {
  const [selection, setSelection] = props.selection;
  const [name, setName] = createSignal("");
  const [paletteName, setPaletteName] = createSignal("");
  /** The Fade of the programmer in seconds: the time of each palette that the operator applies (M22, A 64) and of Release (A 65). A fader move goes to the output at once. */
  const [fade, setFade] = props.fade;
  const [reason, setReason] = createSignal("");
  const [gridName, setGridName] = createSignal<string>();
  const [cell, setCell] = createSignal<GridCell>();
  /** "Used by": off, on with no palette, or on with the palette whose list shows. */
  const [using, setUsing] = createSignal<"off" | "on" | PaletteOf>("off");
  /** The values of the Update list while it shows (A 119). Undefined while it is closed. */
  const [updating, setUpdating] = createSignal<Source[]>();
  const patch = () => props.engine.picture()?.patch ?? [];
  const groups = () => props.engine.picture()?.groups ?? [];
  const palettes = () => props.engine.picture()?.palettes ?? [];
  const positionPalettes = () => props.engine.picture()?.position_palettes ?? [];
  const fixture = () => firstOf(props.engine, selection());
  const off = () => selectionOff(props.engine, selection());
  const storeOff = () => off() ?? (name().trim() === "" ? "Type a group name" : undefined);
  const storePaletteOff = () => off() ?? (paletteName().trim() === "" ? "Type a palette name" : undefined);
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
  const moveOff = () => (!props.engine.ready() ? ENGINE_GONE : moving() === undefined ? "Select one fixture of the group" : freeCell() === undefined ? "Select a free cell" : undefined);
  /** What the programmer holds for the first light of the first selected fixture: the light that the faders show. A value that it does not hold is null. */
  const heldLight = (): HeldLight | undefined => props.engine.picture()?.lights.find((light) => light.light === fixture()?.first);
  const shown = () => percentOf(heldLight()?.intensity ?? 0);
  const [controls] = createResource(() => fixture()?.fixture, (each) => props.engine.controls(each));
  const held = (): Position => heldLight()?.position ?? { pan: 0, tilt: 0 };
  const heldColour = (): Rgb => heldLight()?.colour ?? { red: 0, green: 0, blue: 0 };
  /** The thumb is pink while the programmer holds the value, also at 0. The picture holds the colour as one value and the position as one value (A 11, A 15). */
  const holds = (value: "intensity" | "colour" | "position"): boolean => (heldLight()?.[value] ?? null) !== null;
  const apply = async (command: (target: Target) => Command | Command[]) => setReason(await applyTo(props.engine, props.selection, command));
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
  /** Shows the grid of the group `group`. Another group clears the selected cell. */
  const showGrid = (group: string) => {
    if (group !== gridName()) setCell(undefined);
    setGridName(group);
  };
  /** A press on a cell of a fixture does what its fixture button does. A press on a free cell selects the cell. */
  const pressPlace = (place: Place) => {
    if (place.fixture) setSelection(pressFixture(selection(), place.fixture.fixture));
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
  const move = async () => {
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
    return at < 0 ? undefined : { name: open.name, lines: usedBy(props.engine.picture()?.looks ?? [], (cue) => cue.entries.some((entry) => entry.values[open.kind] === at + 1)) };
  };
  /** A press on a palette button: while "Used by" is pressed, it shows the list of the palette, else it applies the palette. */
  const pressPalette = (palette: PaletteOf, command: (target: Target) => Command) => {
    if (using() !== "off") setUsing(palette);
    else void apply(command);
  };
  const paletteOff = () => (using() === "off" ? off() : props.engine.ready() ? undefined : ENGINE_GONE);
  const record = async () => {
    const why = commandError(await props.engine.command("Record"));
    setReason(why ?? "");
    if (why === undefined) setSelection(NONE);
  };
  /** A press on Update: the list of the cues that control the held values shows. It stores nothing (A 119). */
  const update = async () => {
    const reply = await props.engine.updateSources();
    const shown = typeof reply === "object" && "UpdateSources" in reply ? reply.UpdateSources.sources : undefined;
    setReason(shown === undefined ? commandError(reply) ?? "" : "");
    setUpdating(shown);
  };
  /** A press on Confirm: each held value goes into its cue, and the list closes. The programmer keeps its values (A 119). */
  const confirm = async () => {
    const replies = await Promise.all(updateCommands(updating() ?? []).map((command) => props.engine.command(command)));
    const why = replies.map(commandError).find((each) => each !== undefined);
    setReason(why ?? "");
    if (why === undefined) setUpdating(undefined);
  };
  return (
    <section aria-label="Programmer" class="programmer">
      <div class="programmer-fixtures" role="group" aria-label="Fixtures">
        <For each={patch()}>
          {(each) => (
            <Button kind="toggle" size="small" label={each.name} state={selection().fixtures.includes(each.fixture) ? "on" : "off"} onPress={() => setSelection(pressFixture(selection(), each.fixture))} />
          )}
        </For>
      </div>
      <div class="programmer-groups" role="group" aria-label="Groups">
        <For each={groups()}>
          {(group) => (
            <Button kind="toggle" size="small" label={group.name} state={selection().group === group.name ? "on" : "off"} onPress={() => {
              setSelection(pressGroup(selection(), group, patch()));
              showGrid(group.name);
            }} />
          )}
        </For>
        <Field kind="text" label="Group name" value={name()} saves="each letter" onText={setName} />
        <Button label="Store group" {...offWith(storeOff())} onPress={() => void store()} />
      </div>
      <div class="programmer-palettes">
        <div class="programmer-palette-buttons" role="group" aria-label="Colour palettes">
          <For each={palettes()}>
            {(palette) => <Button size="small" label={palette.name} {...offWith(paletteOff())} onPress={() => pressPalette({ kind: "colour_palette", name: palette.name }, (target) => ({ ApplyPalette: { target, palette: palette.name, fade: fade() } }))} />}
          </For>
        </div>
        <div class="programmer-palette-buttons" role="group" aria-label="Position palettes">
          <For each={positionPalettes()}>
            {(palette) => <Button size="small" label={palette.name} {...offWith(paletteOff())} onPress={() => pressPalette({ kind: "position_palette", name: palette.name }, (target) => ({ ApplyPositionPalette: { target, palette: palette.name, fade: fade() } }))} />}
          </For>
        </div>
        <Field kind="text" label="Fade" value={String(fade())} saves="enter or leave" refuse={secondsFault} onText={(text) => setFade(Number(text))} />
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
              <Button label="Move fixture" {...offWith(moveOff())} onPress={() => void move()} />
            </div>
          </>
        )}
      </Show>
      <Fader label="Intensity" most={100} value={shown()} held={holds("intensity")} off={off()} onChange={(percent) => void apply((target) => ({ SetIntensity: { target, intensity: intensityOf(percent) } }))} />
      <Show when={fixture() && travelOf(controls())}>
        {(travel) => (
          <>
            <Fader label="Pan" most={travel().pan} held={holds("position")} value={degreesOf(held().pan, travel().pan)} off={off()} onChange={(degrees) => void apply((target) => ({ SetProperty: { target, value: { Position: { ...held(), pan: wordOf(degrees, travel().pan) } } } }))} />
            <Fader label="Tilt" most={travel().tilt} held={holds("position")} value={degreesOf(held().tilt, travel().tilt)} off={off()} onChange={(degrees) => void apply((target) => ({ SetProperty: { target, value: { Position: { ...held(), tilt: wordOf(degrees, travel().tilt) } } } }))} />
          </>
        )}
      </Show>
      <Show when={fixture() && mixesColour(controls())}>
        <Fader label="Red" most={100} held={holds("colour")} value={percentOf(heldColour().red)} off={off()} onChange={(percent) => void apply((target) => ({ SetColour: { target, ...heldColour(), red: intensityOf(percent) } }))} />
        <Fader label="Green" most={100} held={holds("colour")} value={percentOf(heldColour().green)} off={off()} onChange={(percent) => void apply((target) => ({ SetColour: { target, ...heldColour(), green: intensityOf(percent) } }))} />
        <Fader label="Blue" most={100} held={holds("colour")} value={percentOf(heldColour().blue)} off={off()} onChange={(percent) => void apply((target) => ({ SetColour: { target, ...heldColour(), blue: intensityOf(percent) } }))} />
      </Show>
      <Button filled colour="manual" label="Record" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void record()} />
      <Button label="Update" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void update()} />
      <Show when={updating()}>
        {(sources) => (
          <section aria-label="Update">
            <ul>
              <For each={updateLines(sources(), props.engine.picture()?.looks ?? [])}>{(line) => <li>{line}</li>}</For>
            </ul>
            <Button label="Confirm" {...offWith(!props.engine.ready() ? ENGINE_GONE : sources().length === 0 ? "No cue controls a held value" : undefined)} onPress={() => void confirm()} />
          </section>
        )}
      </Show>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Unread engine={props.engine} place="Programmer" />
    </section>
  );
}

/** Release (A 68): it removes each value of the selection from the programmer in one step, with the Fade of the programmer. The bar has it in each layout. */
export function ReleaseButton(props: { engine: Engine; selection: Signal<Selection>; fade: number }) {
  const [reason, setReason] = createSignal("");
  const release = async () => setReason(await sendFor(props.engine, props.selection, (selected) => [{ Release: { target: oneTargetOf(selected), fade: props.fade } }]));
  return (
    <div>
      <Button colour="manual" label="Release" {...offWith(selectionOff(props.engine, props.selection[0]()))} onPress={() => void release()} />
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
    </div>
  );
}
