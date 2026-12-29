import { createMemo, createSignal, For, Show, type Accessor, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { Cell, ChannelNumbers, Color, Command, Degrees, DimmerCurve, Limits, Match, ModeChannels, Patched, Reply, Wiring } from "./engine-api";
import { CHANNELS, fixtureAt, flat, isUnsent, sentChannels, type Picture } from "./picture";
import { commandError } from "./refusals";
import { createControls, createReply, travelOf } from "./fixture-controls";
import { valueFault } from "./Channels";
import { LibraryFaults } from "./LibraryFaults";
import { sizeFault, usedBy, usesText } from "./Programmer";
import { fixturesOf } from "./selection";
import { Button, Confirm, Field, Found, List, ListRow, named, offWith, Picker, Row, Stack, View } from "./kit/index";

/** Why a text is not a universe number. */
export const universeFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) ? undefined : "Type a universe number from 1");

/** Why a text is not the address of a fixture: a channel from 1 to 512. */
const addressFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) && Number(text) <= 512 ? undefined : "Type an address from 1 to 512");

/** What the list Fixtures says under a fixture that stays dark because of its channels. */
const UNSENT = "It has channels that no output sends";

/** The name of a pixel panel that the patch adds when the field Name is empty (A 14). */
const PIXEL_PANEL = "Pixel panel";

/** The name and the number of channels of each kind of pixel. */
/** The wiring of a new pixel panel: row by row from the top left. */
const WIRING: Wiring = { corner: "TopLeft", wire: "Zigzag", along: "Rows", split: "Fill" };
const PIXEL: Record<Color, { name: string; channels: number }> = { Rgb: { name: "RGB", channels: 3 }, Rgbw: { name: "RGBW", channels: 4 } };

/** The choice Pixels: the kinds in the order of `order`. */
export function Pixels(props: { order: readonly Color[]; colour: Color; onPick: (colour: Color) => void }) {
  const pick = (name: string) => props.order.filter((each) => PIXEL[each].name === name).forEach(props.onPick);
  return <Picker kind="segments" label="Pixels" options={named(props.order.map((each) => PIXEL[each].name))} picked={PIXEL[props.colour].name} onPick={pick} />;
}

/** A fixture type of the library. */
type FixtureType = Pick<Match, "maker" | "model">;

const typeName = (match: FixtureType): string => `${match.maker} ${match.model}`;

const channelCount = (channels: number): string => (channels === 1 ? "1 channel" : `${channels} channels`);

/** The universe grid has 512 channels in 16 rows of 32, as the frame view. */
const COLUMNS = 32;
const ROWS = Array.from({ length: CHANNELS / COLUMNS }, (_, row) => row);
const IN_ROW = Array.from({ length: COLUMNS }, (_, column) => column);

/** A channel of a fixture: its name, its number in the mode from 1, and its value at rest. */
type Rest = { name: string; channel: number; rest: number };

/** Each channel of a fixture, in mode order, from the cells of its Controls reply. A run of cells repeats its channels each stride. The channels are in the order of their addresses. */
const restsOf = (reply: Reply | undefined): Rest[] => {
  if (typeof reply !== "object" || !("Controls" in reply)) return [];
  const all = reply.Controls.cells.flatMap((cell: Cell) => Array.from({ length: cell.count }, (_, at) => cell.channels.map((rule) => ({ name: rule.name, at: flat(rule.channel) + at * cell.stride, rest: rule.rest }))).flat());
  return all.sort((a, b) => a.at - b.at).map(({ name, rest }, at) => ({ name, channel: at + 1, rest }));
};

/** The value at rest of `channel`: its home value, else the value at rest of the fixture type. */
const homeOf = (fixture: Patched, { channel, rest }: Rest): number => fixture.options.home.find((home) => home.channel === channel)?.value ?? rest;

/** The limits of `axis`: its option, else the full travel of the fixture type. */
const limitsOf = (fixture: Patched, axis: "pan" | "tilt", travel: Degrees): Limits => fixture.options[axis] ?? { min: 0, max: travel[axis] };

/** The name of each dimmer curve in the options of a fixture. */
const CURVES: Record<DimmerCurve, string> = { Linear: "Linear", SquareLaw: "Square law" };

/** Why a text is not a whole number from `least` to `most`. */
const rangeFault = (text: string, least: number, most: number): string | undefined => (/^\d+$/.test(text.trim()) && Number(text) >= least && Number(text) <= most ? undefined : `Type a value from ${least} to ${most}`);

/** The fixture on each channel of `universe`, from channel 1 to 512. A free channel has none. */
const fixturesOn = (patch: Patched[], universe: number): Array<Patched | undefined> => Array.from({ length: CHANNELS }, (_, at) => fixtureAt(patch, flat({ universe, address: at + 1 })));

/** On the first cell of a fixture in a row: how many cells of that row the fixture takes from there. 0 on each other cell. */
const nameRun = (on: Array<Patched | undefined>, at: number): number => {
  const fixture = on[at];
  if (fixture === undefined || (at % COLUMNS > 0 && on[at - 1] === fixture)) return 0;
  let end = at + 1;
  while (end % COLUMNS > 0 && on[end] === fixture) end++;
  return end - at;
};

/** How many cues use a fixture: a cue has values for one of its heads or its channels, or for a group with the fixture. */
const cuesWith = ({ first, lights, fixture }: Patched, { groups, patch, cues }: Picture): string => {
  const its = new Set(groups.filter((group) => fixturesOf(group, patch).includes(fixture)).map(({ name }) => name));
  const uses = usedBy(cues, (cue) => cue.entries.some(({ light, count }) => light < first + lights && first < light + count) || [...(cue.groups ?? []), ...(cue.fx ?? [])].some(({ group }) => its.has(group)) || (cue.channels ?? []).some((held) => held.fixture === fixture));
  return usesText(uses);
};

/**
 * The universe grid: each channel of one universe is a cell. Each fixture is a block on its channels, with its name on its first cell in each row.
 * A press on a cell selects its channel. A press on a cell of a fixture also selects that fixture (A 28).
 * The cell of the selected channel and the cells of the selected fixture are selected cells.
 * `selected` is the address of the selected channel when it is in this universe.
 */
function UniverseGrid(props: { universe: number; patch: Patched[]; selected?: number; chosen?: number; onSelect: (at: ChannelNumbers) => void; onChoose: (fixture: number) => void }) {
  const on = createMemo(() => fixturesOn(props.patch, props.universe));
  return (
    <div class="patch-grid" role="grid" data-compact aria-label={`Universe ${props.universe}`} aria-multiselectable="true">
      <For each={ROWS}>
        {(row) => (
          <div class="patch-row" role="row">
            <For each={IN_ROW}>
              {(column) => {
                const at = row * COLUMNS + column;
                const run = () => nameRun(on(), at);
                const channel = () => `${props.universe}/${at + 1}`;
                const target = () => at + 1 === props.selected;
                const chosen = () => on()[at] !== undefined && on()[at]?.fixture === props.chosen;
                return (
                  <div
                    class="patch-cell"
                    role="gridcell"
                    aria-label={channel()}
                    classList={{ "patch-target": target(), "patch-chosen": chosen() }}
                    aria-selected={target() || chosen()}
                    data-channel={channel()}
                    data-fixture={on()[at]?.name}
                    onClick={() => {
                      const fixture = on()[at];
                      if (fixture) props.onChoose(fixture.fixture);
                      props.onSelect({ universe: props.universe, address: at + 1 });
                    }}
                  >
                    <Show when={run() > 0}>
                      <span class="patch-name" style={{ "--run": run() }}>
                        {on()[at]?.name}
                      </span>
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
        )}
      </For>
    </div>
  );
}

/** A property that a value can set on a fixture. */
type Taken = Extract<Reply, { Controls: unknown }>["Controls"]["takes"][number];

/** The attribute of a property that a value can set, in the words of the glossary. */
const attributeOf = ({ property, attribute }: Taken): string => (typeof property === "object" && "Gobo" in property ? "gobo" : attribute.toLowerCase());
/** What a new type must have to keep the value of a property: the same control, else the attribute. */
const keyOf = (taken: Taken): string => (typeof taken.property === "object" && "Control" in taken.property ? JSON.stringify(taken.property) : attributeOf(taken));

/** A mode of a fixture type in the library, with the properties that a value can set on the fixture. */
type LibraryMode = ModeChannels & { takes: Taken[] };

/** The modes of a fixture type in the library: none when the library does not have it, and undefined while no reply came. */
function createModes(engine: Engine, type: Accessor<FixtureType | undefined>): Accessor<LibraryMode[] | undefined> {
  // A library that the engine still reads does not have the type yet.
  const typed = () => (engine.picture()?.library === "Reading" ? undefined : type());
  const reply = createReply(engine, typed, ["maker", "model"], ({ maker, model }) => engine.fixtureType(maker, model));
  return () => {
    const answer = reply.loading ? undefined : reply();
    if (typeof answer === "object") return "Fixture" in answer ? answer.Fixture.modes.map((mode, at) => ({ ...mode, takes: answer.Fixture.takes[at] ?? [] })) : [];
  };
}

/**
 * The options of one fixture, with its name and its address as the title. A change goes to the engine at once. `refused` gets the reason when the engine refuses it, else an empty text.
 * A press on a mode of its fixture type changes its mode (A 227). The first press on "Change fixture type" shows `type`, the type and the mode that are selected in the library, and the attributes that it takes no value of. The second press changes the fixture to it (A 228).
 * The home value of each channel is its value at rest. Pan and tilt also have their limits in degrees, on a fixture that has them.
 */
function Options(props: { engine: Engine; fixture: Patched; type: (FixtureType & { mode: string }) | undefined; refused: (reason: string) => void }) {
  const controls = createControls(props.engine, () => props.fixture);
  /** No reply from before: a home value goes to a channel by its number, and another mode can have another channel there. */
  const reply = () => (controls.loading ? undefined : controls());
  const send = async (command: Command) => {
    props.refused("");
    const reply = await props.engine.command(command);
    props.refused(commandError(reply, "patch", { picture: props.engine.picture() }) ?? "");
  };
  const modes = createModes(props.engine, () => props.fixture);
  /** The modes of the fixture type, or only the mode in use while they are not known. */
  const choices = createMemo(() => {
    const all = modes() ?? [];
    return all.length > 0 ? all.map(({ name, channels }) => ({ name, sub: channelCount(channels.length) })) : [{ name: props.fixture.mode, sub: channelCount(props.fixture.channels) }];
  });
  /** Changes the fixture to the mode `mode`. */
  const change = ({ maker, model, mode }: FixtureType & { mode: string }) =>
    void send({ ChangeType: { fixtures: [props.fixture.fixture], maker, model, mode } });
  const setMode = (mode: string) => {
    const { maker, model } = props.fixture;
    if (mode !== props.fixture.mode) change({ maker, model, mode });
  };
  const newModes = createModes(props.engine, () => props.type);
  /** The attributes that the fixture takes a value of and the selected type does not. */
  const lost = () => {
    const now = reply();
    const next = newModes()?.find(({ name }) => name === props.type?.mode);
    if (typeof now !== "object" || !("Controls" in now) || !next) return [];
    const kept = new Set(next.takes.map(keyOf));
    return [...new Set(now.Controls.takes.filter((taken) => !kept.has(keyOf(taken))).map(attributeOf))];
  };
  const travel = () => travelOf(reply());
  const set = (option: Extract<Command, { SetOption: unknown }>["SetOption"]["option"]) => void send({ SetOption: { fixtures: [props.fixture.fixture], option } });
  return (
    <Stack label={`Options of ${props.fixture.name}`} title={`${props.fixture.name}, ${props.fixture.universe}/${props.fixture.address}`} opens>
      <Row>
        <Field kind="text" label="Name" value={props.fixture.name} saves="enter or leave" onText={(name) => void send({ Rename: { fixtures: [props.fixture.fixture], name } })} />
        <Picker kind="cards" label="Mode" options={choices()} picked={props.fixture.mode} {...offWith(modes()?.length === 0 ? "This fixture type is not in the library" : undefined)} onPick={setMode} />
      </Row>
      <Confirm label="Change fixture type" again={props.type ? `Press again to change ${props.fixture.name} to ${typeName(props.type)}` : undefined} says={lost().length > 0 ? `It has no ${lost().join(", ")}` : undefined} off={props.type ? undefined : "Select a fixture type"} onPress={() => props.type && change(props.type)} />
      <Row>
        <Button kind="toggle" label="Exclude from Grand Master" state={props.fixture.options.exclude_grand_master ? "on" : "off"} onPress={() => set({ ExcludeGrandMaster: !props.fixture.options.exclude_grand_master })} />
        <Button kind="toggle" label="Exclude from Blackout" state={props.fixture.options.exclude_blackout ? "on" : "off"} onPress={() => set({ ExcludeBlackout: !props.fixture.options.exclude_blackout })} />
      </Row>
      <Row>
        <Picker kind="segments" label="Dimmer curve" options={named(Object.values(CURVES))} picked={CURVES[props.fixture.options.dimmer_curve]} onPick={(name) => set({ DimmerCurve: name === CURVES.SquareLaw ? "SquareLaw" : "Linear" })} />
        <Field kind="text" label="Maximum intensity" value={String(props.fixture.options.maximum_intensity)} saves="enter or leave" refuse={(typed) => rangeFault(typed, 0, 100)} onText={(typed) => set({ MaximumIntensity: Number(typed) })} />
      </Row>
      <For each={(["pan", "tilt"] as const).filter((axis) => travel()[axis] > 0)}>
        {(axis) => {
          const limits = () => limitsOf(props.fixture, axis, travel());
          return (
            <Row>
              <Field kind="text" label={`Minimum ${axis}`} value={String(limits().min)} saves="enter or leave" refuse={(typed) => rangeFault(typed, 0, limits().max)} onText={(typed) => set(axis === "pan" ? { MinimumPan: Number(typed) } : { MinimumTilt: Number(typed) })} />
              <Field kind="text" label={`Maximum ${axis}`} value={String(limits().max)} saves="enter or leave" refuse={(typed) => rangeFault(typed, limits().min, travel()[axis])} onText={(typed) => set(axis === "pan" ? { MaximumPan: Number(typed) } : { MaximumTilt: Number(typed) })} />
            </Row>
          );
        }}
      </For>
      <Row>
        <For each={restsOf(reply())}>
          {(rest) => (
            <Field kind="text" label={`Home value of ${rest.name}`} value={String(homeOf(props.fixture, rest))} saves="enter or leave" refuse={valueFault} onText={(typed) => set({ Home: { channel: rest.channel, value: Number(typed) } })} />
          )}
        </For>
      </Row>
    </Stack>
  );
}

/**
 * The patch: find a fixture type in the library, select its mode, type its universe and address, and add the fixture.
 * The universe grid (Q10) shows the universe in the Universe field, or universe 1 when the field is empty.
 * A press on a cell of the grid selects its channel, and sets the Universe and Address fields to it. The grid and the Why view show the selected channel. The desk holds the selected channel, so the Why view has it in each layout that shows it (A 105).
 * The Universe and Address fields only hold the target of "Add fixture", "Move fixture" and "Add pixel panel". Typing in them does not select a channel. After a press that adds fixtures they hold the next free place.
 * A press on a cell of a fixture also selects that fixture. "Move fixture" moves it to the universe and address of the fields. The first press on "Remove fixture" shows the name of the fixture and the number of its cues on the button, and the second press removes it. A press on another place cancels it.
 * "Remove fixture" is the last button of its line, so its longer text moves no control and the second press at the same place lands on it.
 * The side of the view has what the operator picks from: the fixture types that the search finds, the modes of the selected type, and the options of a fixture. So a search, a pick and an option move no control of the patch.
 * "Fixture options" opens the options of the selected fixture, and a second press closes them. While they are open, they follow the selection. They take the type and the mode that are selected in the library for "Change fixture type".
 * "Name" and "Quantity" are for "Add fixture" and "Add pixel panel": one press adds that number of fixtures one after the other, with a number after the name when it is more than one. With no name, a fixture gets the model of its fixture type as its name (A 3). The options of a fixture change its name. The list shows each patched fixture.
 * "Add pixel panel" adds a pixel panel at the Universe and Address fields. "Columns" and "Rows" set its size (A 14), and "Pixels" sets RGB or RGBW.
 */
export function Patch(props: { engine: Engine; channel: Signal<ChannelNumbers | undefined> }) {
  const [text, setText] = createSignal("");
  const [found, setFound] = createSignal<Match[]>([]);
  const [type, setType] = createSignal<Match>();
  const [mode, setMode] = createSignal("");
  const [universe, setUniverse] = createSignal("");
  const [address, setAddress] = createSignal("");
  const [name, setName] = createSignal("");
  const [quantity, setQuantity] = createSignal("1");
  const [columns, setColumns] = createSignal("");
  const [rows, setRows] = createSignal("");
  const [colour, setColour] = createSignal<Color>("Rgb");
  /** Why the desk refused the last press. */
  const [reason, setReason] = createSignal("");
  const [channel, setChannel] = props.channel;
  const patch = () => props.engine.picture()?.patch ?? [];
  const sent = createMemo(() => sentChannels(props.engine.picture()?.project.outputs ?? [], props.engine.picture()?.frame.length ?? 0), [], { equals: (was, now) => was.join() === now.join() });
  const [chosen, setChosen] = createSignal<number>();
  const selected = () => patch().find(({ fixture }) => fixture === chosen());
  /** "Fixture options" is on: the options follow the selected fixture. */
  const [opened, setOpened] = createSignal(false);
  const options = () => (opened() ? selected() : undefined);
  const shown = () => Number(universe() || "1");
  /** The address of the selected channel when it is in the universe that the grid shows. */
  const selectedHere = () => (channel()?.universe === shown() ? channel()?.address : undefined);
  /** The Universe and Address fields hold the channel `at`. */
  const aim = (at: ChannelNumbers) => {
    setUniverse(String(at.universe));
    setAddress(String(at.address));
  };
  const select = (at: ChannelNumbers) => {
    setReason("");
    setChannel(at);
    aim(at);
  };
  // Only the answer to the last text counts: an older one can come after it.
  let asked = 0;
  const find = (typed: string) => {
    setText(typed);
    const ask = ++asked;
    void props.engine.search(typed).then((reply) => {
      if (ask === asked && typeof reply === "object" && "Found" in reply) setFound(reply.Found.fixtures);
    });
  };
  const picked = () => {
    const match = type();
    return match && typeName(match);
  };
  /** The fixture type and the mode that are selected in the library. */
  const pickedType = () => {
    const match = type();
    return match && { maker: match.maker, model: match.model, mode: mode() };
  };
  const pick = (match: Match) => {
    setType(match);
    setMode(match.modes[0]?.name ?? "");
  };
  /** Sends the command that `patching` makes for the channel of the Universe and Address fields and the Quantity. Each fixture has `channels` channels. Then the fields hold the next free place, when there is one. */
  const patchAt = async (channels: number, patching: (at: ChannelNumbers, quantity: number) => Command) => {
    if (!universe()) return setReason("Type the universe");
    if (!address()) return setReason("Type the address");
    setReason("");
    const at = { universe: Number(universe()), address: Number(address()) };
    const many = Number(quantity());
    const reply = await props.engine.command(patching(at, many));
    if (typeof reply !== "object" || !("Patched" in reply)) return setReason(commandError(reply, "patch", { picture: props.engine.picture() }) ?? "");
    const next = await props.engine.nextPlace(at, channels, many);
    if (typeof next === "object" && "NextPlace" in next && next.NextPlace.at) aim(next.NextPlace.at);
  };
  const add = async () => {
    const match = type();
    if (!match) return setReason("Select a fixture type");
    const channels = match.modes.find((each) => each.name === mode())?.channels ?? 0;
    await patchAt(channels, (at, many) => ({ PatchMany: { name: name() || match.model, maker: match.maker, model: match.model, mode: mode(), at, quantity: many } }));
  };
  const addPanel = async () => {
    if (!columns() || !rows()) return setReason("Type the columns and the rows");
    await patchAt(Number(columns()) * Number(rows()) * PIXEL[colour()].channels, (at, many) => ({ PatchPanel: { name: name() || PIXEL_PANEL, panel: { columns: Number(columns()), rows: Number(rows()), color: colour(), wiring: WIRING }, at, quantity: many } }));
  };
  const move = async () => {
    const fixture = selected();
    if (!fixture) return setReason("Select a fixture on the universe grid");
    if (!universe()) return setReason("Type the universe");
    if (!address()) return setReason("Type the address");
    setReason("");
    const reply = await props.engine.command({ Move: { fixtures: [fixture.fixture], at: { universe: Number(universe()), address: Number(address()) } } });
    setReason(commandError(reply, "patch", { picture: props.engine.picture() }) ?? "");
  };
  const usesOfSelected = () => {
    const picture = props.engine.picture();
    const fixture = selected();
    return picture && fixture ? cuesWith(fixture, picture) : undefined;
  };
  const remove = async () => {
    const fixture = selected();
    if (!fixture) return setReason("Select a fixture on the universe grid");
    const why = commandError(await props.engine.command({ Unpatch: { fixtures: [fixture.fixture] } }), "patch", { picture: props.engine.picture() });
    setReason(why ?? "");
    if (why) return;
    setChosen(undefined);
    setOpened(false);
  };
  const open = () => {
    if (options()) return setOpened(false);
    if (!selected()) return setReason("Select a fixture on the universe grid");
    setReason("");
    setOpened(true);
  };
  const Choosers = () => (
    <>
      <Row>
        <Field kind="search" label="Fixture type" value={text()} onText={find} />
        <Found label="Fixture types" names={found().map(typeName)} picked={picked()} onPick={(at) => pick(found()[at])} />
        {/* The modes have their place also with no type, so the first pick moves nothing. */}
        <Stack>
          <Show when={type()}>
            {(match) => <Picker kind="cards" label="Mode" options={match().modes.map((m) => ({ name: m.name, sub: channelCount(m.channels) }))} picked={mode()} onPick={setMode} />}
          </Show>
        </Stack>
        <Button label="Add fixture" onPress={() => void add()} />
      </Row>
      <For each={options() ? [chosen()] : []}>
        {() => <Show when={options()}>{(fixture) => <Options engine={props.engine} fixture={fixture()} type={pickedType()} refused={setReason} />}</Show>}
      </For>
      {/* The types that the search found take its place, so they show with no scroll. With no type found, it says why a file is not there. */}
      <LibraryFaults engine={props.engine} shows={found().length === 0} />
    </>
  );
  return (
    <View name="Patch" wide refused={reason()} side={<Choosers />}>
      <Row>
        <Field kind="text" label="Universe" value={universe()} placeholder="1" saves="each letter" refuse={universeFault} onText={(typed) => setUniverse(typed.trim())} />
        <Field kind="text" label="Address" value={address()} placeholder="1" saves="enter or leave" refuse={addressFault} onText={(typed) => setAddress(typed.trim())} />
        <Field kind="text" label="Name" value={name()} placeholder={type()?.model} saves="enter or leave" clears onText={setName} />
        <Field kind="text" label="Quantity" value={quantity()} saves="enter or leave" refuse={sizeFault} onText={setQuantity} />
      </Row>
      <Row>
        <Button label="Move fixture" onPress={() => void move()} />
        <Button kind="toggle" label="Fixture options" state={options() ? "on" : "off"} onPress={open} />
        <Confirm colour="danger" label="Remove fixture" again={selected() ? `Press again to remove ${selected()?.name}` : undefined} says={usesOfSelected()} onAsk={() => setReason("")} onPress={() => void remove()} />
      </Row>
      <Row>
        <Field kind="text" label="Columns" value={columns()} placeholder="1" saves="enter or leave" refuse={sizeFault} onText={(typed) => setColumns(typed.trim())} />
        <Field kind="text" label="Rows" value={rows()} placeholder="1" saves="enter or leave" refuse={sizeFault} onText={(typed) => setRows(typed.trim())} />
        <Pixels order={["Rgb", "Rgbw"]} colour={colour()} onPick={setColour} />
        <Button label="Add pixel panel" onPress={() => void addPanel()} />
      </Row>
      <Stack tall>
        <UniverseGrid universe={shown()} patch={patch()} selected={selectedHere()} chosen={chosen()} onSelect={select} onChoose={setChosen} />
      </Stack>
      <List label="Fixtures" empty="The show has no fixture.">
        <For each={patch()}>
          {(fixture) => <ListRow name={`${fixture.fixture}: ${fixture.name}, ${fixture.maker} ${fixture.model}, ${fixture.mode}, ${fixture.universe}/${fixture.address}`} readings={isUnsent(fixture, sent()) ? [UNSENT] : []} />}
        </For>
      </List>
    </View>
  );
}
