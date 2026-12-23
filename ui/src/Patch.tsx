import { createMemo, createSignal, For, onCleanup, Show, type Accessor, type Signal } from "solid-js";
import type { Engine } from "./engine";
import type { Cell, ChannelFunction, ChannelNumbers, Color, Command, Degrees, DimmerCurve, FixtureOptions, Limits, Match, ModeChannels, Patched, ProjectOutput, Reply } from "./engine-api";
import { sentChannels, type Picture } from "./picture";
import { commandError, Unread } from "./PlaybackControls";
import { createControls, createReply, fixturesOf, sizeFault, travelOf, usedBy } from "./Programmer";
import { Button, Field, named, offWith, Picker } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";

/** Why a text is not a universe number. */
export const universeFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) ? undefined : "Type a universe number from 1");

/** Why a text is not the address of a fixture: a channel from 1 to 512. */
const addressFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) && Number(text) <= 512 ? undefined : "Type an address from 1 to 512");

/** Why a text is not the name of a fixture: the engine takes a name of 128 bytes, and it adds a number to it. */
const nameFault = (text: string): string | undefined => (new TextEncoder().encode(text).length <= 100 ? undefined : "Type a shorter name");

/** The name of a pixel panel that the patch adds when the field Name is empty (A 14). */
const PIXEL_PANEL = "Pixel panel";

/** The name and the number of channels of each kind of pixel. */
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
const CHANNELS = 512;
const COLUMNS = 32;
const ROWS = Array.from({ length: CHANNELS / COLUMNS }, (_, row) => row);
const IN_ROW = Array.from({ length: COLUMNS }, (_, column) => column);

/** Why a text is not a DMX value from 0 to 255. */
const valueFault = (text: string): string | undefined => (/^\d+$/.test(text.trim()) && Number(text) <= 255 ? undefined : "Type a value from 0 to 255");

/** A channel counted from 0 over all universes. */
const flat = (at: ChannelNumbers): number => (at.universe - 1) * CHANNELS + at.address - 1;

/** A channel of a fixture: its name, its number in the mode from 1, and its value at rest. */
type Rest = { name: string; channel: number; rest: number };

/** Each channel of a fixture, in mode order, from the cells of its Controls reply. A run of cells repeats its channels each stride. The lowest channel is the first of the mode. */
const restsOf = (reply: Reply | undefined): Rest[] => {
  if (typeof reply !== "object" || !("Controls" in reply)) return [];
  const all = reply.Controls.cells.flatMap((cell: Cell) => Array.from({ length: cell.count }, (_, at) => cell.channels.map((rule) => ({ name: rule.name, at: flat(rule.channel) + at * cell.stride, rest: rule.rest }))).flat());
  const first = Math.min(...all.map(({ at }) => at));
  return all.map(({ name, at, rest }) => ({ name, channel: at - first + 1, rest })).sort((a, b) => a.channel - b.channel);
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
const fixturesOn = (patch: Patched[], universe: number): Array<Patched | undefined> => {
  const on = Array<Patched | undefined>(CHANNELS).fill(undefined);
  for (const fixture of patch) if (fixture.universe === universe) on.fill(fixture, fixture.address - 1, fixture.address - 1 + fixture.channels);
  return on;
};

/** On the first cell of a fixture in a row: how many cells of that row the fixture takes from there. 0 on each other cell. */
const nameRun = (on: Array<Patched | undefined>, at: number): number => {
  const fixture = on[at];
  if (fixture === undefined || (at % COLUMNS > 0 && on[at - 1] === fixture)) return 0;
  let end = at + 1;
  while (end % COLUMNS > 0 && on[end] === fixture) end++;
  return end - at;
};

/** The first channel of a fixture of `channels` channels at `from` or after it, counted from 0 over all universes: address 1 of the next universe when the rest of this one does not hold it and a whole universe does. The engine has the same rule for a quantity of fixtures. */
const placeFrom = (from: number, channels: number): number => {
  const rest = CHANNELS - (from % CHANNELS);
  return channels <= rest || channels > CHANNELS ? from : from + rest;
};

/** The next free place for a fixture of `channels` channels after `quantity` of them from `at` on. The universes of the desk can have none. */
const nextPlace = (picture: Picture, at: ChannelNumbers, channels: number, quantity: number): ChannelNumbers | undefined => {
  let from = flat(at);
  for (let added = 0; added < quantity; added++) from = placeFrom(from + channels, channels);
  while (from + channels <= picture.universes.length * CHANNELS) {
    const end = from + channels;
    const used = picture.patch.find((fixture) => flat(fixture) < end && from < flat(fixture) + fixture.channels);
    if (!used) return { universe: Math.floor(from / CHANNELS) + 1, address: (from % CHANNELS) + 1 };
    from = placeFrom(flat(used) + used.channels, channels);
  }
};

/** How many cues use a fixture: a cue has values for one of its heads, or for a group with the fixture. */
const cuesWith = ({ first, lights, fixture }: Patched, { groups, patch, looks }: Picture): string => {
  const its = new Set(groups.filter((group) => fixturesOf(group, patch).includes(fixture)).map(({ name }) => name));
  const cues = usedBy(looks, (cue) => cue.entries.some(({ light, count }) => light < first + lights && first < light + count) || (cue.groups ?? []).some(({ group }) => its.has(group))).length;
  return cues === 0 ? "No cue uses it" : cues === 1 ? "1 cue uses it" : `${cues} cues use it`;
};

/** The refusal of a reply, when it is one. */
const refusalOf = (reply: Reply | undefined) => (typeof reply === "object" && "Refused" in reply ? reply.Refused.reason : undefined);

/** The channels of its last universe that `output` does not send, because they make no whole pixel. RGBW sends each channel. */
const unsent = (output: ProjectOutput): ChannelNumbers[] => {
  const { first, count } = "Kind" in output ? output.Kind.universes : output.Attached.universes;
  const universe = first + count - 1;
  const sent = sentChannels([output], universe)[universe - 1] ?? CHANNELS;
  return Array.from({ length: CHANNELS - sent }, (_, at) => ({ universe, address: sent + at + 1 }));
};

/** The names of channels, for example "6/511 and 6/512". */
const channelNames = (channels: ChannelNumbers[]): string => channels.map(({ universe, address }) => `${universe}/${address}`).join(" and ");

/** Why the desk did not add `output`. When it does not send a channel of a fixture, the reason gives the channels and the fixture. */
export const outputError = (reply: Reply | undefined, output: ProjectOutput, patch: Patched[]): string | undefined => {
  const reason = refusalOf(reply);
  const fixture = typeof reason === "object" && "StreamsFixture" in reason ? patch.find((each) => each.fixture === reason.StreamsFixture.fixture) : undefined;
  const lost = fixture ? unsent(output) : [];
  if (!fixture || !lost.some((at) => flat(fixture) <= flat(at) && flat(at) < flat(fixture) + fixture.channels)) return commandError(reply);
  return `RGB does not send ${channelNames(lost)}. ${fixture.name} uses a channel there. Select RGBW, or move ${fixture.name}.`;
};

/** Why the desk did not remove an output, and what helps. */
export const removeOutputError = (reply: Reply | undefined, patch: Patched[]): string | undefined => {
  const reason = refusalOf(reply);
  if (reason === "Opening") return "The desk still opens this output. Try again.";
  const fixture = typeof reason === "object" && "StreamsFixture" in reason ? patch.find((each) => each.fixture === reason.StreamsFixture.fixture) : undefined;
  return fixture ? `${fixture.name} needs this output. Add an output for its universes, or remove the fixture.` : commandError(reply);
};

/** Why the desk did not add, move, change or remove a fixture of `channels` channels, and what helps. A fixture on a channel that another fixture uses gives the name of that fixture. */
const patchError = (reply: Reply | undefined, picture: Picture | undefined, channels = 0): string | undefined => {
  const reason = refusalOf(reply);
  if (reason === "NoLightsLeft") return "The desk has too few free heads. Use a mode with fewer heads, or fewer fixtures.";
  if (typeof reason === "object") {
    if ("PastTheEnd" in reason || "NoSuchUniverse" in reason) return `The desk has ${picture?.universes.length ?? 0} universes. Select another address.`;
    if ("NotStreamed" in reason) {
      const { first, last } = reason.NotStreamed;
      return channels > CHANNELS ? `One output must send universes ${first} to ${last} for this fixture` : `The fixture does not fit in the rest of universe ${first}. Select another address.`;
    }
    if ("Unsupported" in reason) return "The desk cannot set the colour of this mode. Select another mode.";
    if ("TooManyEntries" in reason) return "A cue has too many different values for this change";
    const output = "NotSent" in reason ? picture?.project.outputs[reason.NotSent.output - 1] : undefined;
    if (output) return `The RGB output does not send ${channelNames(unsent(output))}. Select another address.`;
    const used = "Overlaps" in reason ? picture?.patch.find(({ fixture }) => fixture === reason.Overlaps.fixture) : undefined;
    if (used) return `${used.name} uses these channels`;
  }
  return commandError(reply);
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
    <div class="patch-grid" role="grid" aria-label={`Universe ${props.universe}`} aria-multiselectable="true">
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

/** The channel functions that take a value of each attribute, in the order of the glossary. A cue has no value for the other functions, for example amber, hue or focus. A fixture that mixes a colour has intensity also with no dimmer. */
const ATTRIBUTES: Record<string, readonly ChannelFunction[]> = {
  intensity: ["Dimmer", "Red", "Green", "Blue", "White", "Cyan", "Magenta", "Yellow"],
  colour: ["Red", "Green", "Blue", "White", "Cyan", "Magenta", "Yellow", "ColorWheel"],
  position: ["Pan", "Tilt"],
  beam: ["Zoom"],
  gobo: ["Gobo"],
};

/** The attributes that `channels` take a value of. */
const attributesOf = (channels: readonly { function: ChannelFunction }[]): string[] =>
  Object.entries(ATTRIBUTES)
    .filter(([, functions]) => channels.some((channel) => functions.includes(channel.function)))
    .map(([attribute]) => attribute);

/** The modes of a fixture type in the library: none when the library does not have it, and undefined while no reply came. */
function createModes(engine: Engine, type: Accessor<FixtureType | undefined>): Accessor<ModeChannels[] | undefined> {
  // A library that the engine still reads does not have the type yet.
  const typed = () => (engine.picture()?.library === "Reading" ? undefined : type());
  const reply = createReply(engine, typed, ["maker", "model"], ({ maker, model }) => engine.fixtureType(maker, model));
  return () => {
    const answer = reply.loading ? undefined : reply();
    if (typeof answer === "object") return "Fixture" in answer ? answer.Fixture.modes : [];
  };
}

/**
 * The options of one fixture, with its name and its address as the title. A change goes to the engine at once. `refused` gets the reason when the engine refuses it, else an empty text, and `refusal` is that reason.
 * A press on a mode of its fixture type changes its mode (A 227). The first press on "Change fixture type" shows `type`, the type and the mode that are selected in the library, and the attributes that it takes no value of. The second press changes the fixture to it (A 228).
 * The first press moves no control, so the second press at the same place lands on the same button: the button has its own line, and a refusal from before stays until the second press.
 * The home value of each channel is its value at rest. A fixture with pan and tilt also has their limits in degrees.
 */
function Options(props: { engine: Engine; fixture: Patched; type: (FixtureType & { mode: string }) | undefined; armed: boolean; arm: (on: boolean) => void; refusal: string; refused: (reason: string) => void }) {
  const controls = createControls(props.engine, () => props.fixture);
  /** No reply from before: a home value goes to a channel by its number, and another mode can have another channel there. */
  const reply = () => (controls.loading ? undefined : controls());
  const send = async (command: Command, channels?: number) => {
    props.refused("");
    const reply = await props.engine.command(command);
    props.refused(patchError(reply, props.engine.picture(), channels) ?? "");
  };
  const modes = createModes(props.engine, () => props.fixture);
  /** The modes of the fixture type, or only the mode in use while they are not known. */
  const choices = createMemo(() => {
    const all = modes() ?? [];
    return all.length > 0 ? all.map(({ name, channels }) => ({ name, sub: channelCount(channels.length) })) : [{ name: props.fixture.mode, sub: channelCount(props.fixture.channels) }];
  });
  /** Changes the fixture to the mode `mode` of a type with the modes `of`. */
  const change = ({ maker, model, mode }: FixtureType & { mode: string }, of: ModeChannels[] | undefined) =>
    void send({ ChangeType: { fixture: props.fixture.fixture, maker, model, mode } }, of?.find(({ name }) => name === mode)?.channels.length);
  const setMode = (mode: string) => {
    const { maker, model } = props.fixture;
    if (mode !== props.fixture.mode) change({ maker, model, mode }, modes());
  };
  const newModes = createModes(props.engine, () => props.type);
  /** The attributes that the fixture takes a value of and the selected type does not. */
  const lost = () => {
    const now = reply();
    const next = newModes()?.find(({ name }) => name === props.type?.mode);
    if (typeof now !== "object" || !("Controls" in now) || !next) return [];
    const kept = attributesOf(next.channels);
    return attributesOf(now.Controls.cells.flatMap((cell) => cell.channels)).filter((attribute) => !kept.includes(attribute));
  };
  const typeText = () => {
    if (!props.armed || !props.type) return { label: "Change fixture type" };
    const label = `Press again to change ${props.fixture.name} to ${typeName(props.type)}`;
    return lost().length > 0 ? { label, sub: `It has no ${lost().join(", ")}` } : { label };
  };
  const changeType = () => {
    if (!props.type) return;
    if (!props.armed) return props.arm(true);
    props.arm(false);
    change(props.type, newModes());
  };
  const set = (change: Partial<FixtureOptions>) => void send({ SetOptions: { fixture: props.fixture.fixture, options: { ...props.fixture.options, ...change } } });
  const setHome = (channel: number, value: number) => set({ home: [...props.fixture.options.home.filter((each) => each.channel !== channel), { channel, value }] });
  return (
    <section class="patch-options" aria-label={`Options of ${props.fixture.name}`}>
      <p class="patch-title">{`${props.fixture.name}, ${props.fixture.universe}/${props.fixture.address}`}</p>
      <div class="patch-at">
        <Field kind="text" label="Name" value={props.fixture.name} saves="enter or leave" refuse={nameFault} onText={(name) => void send({ Rename: { fixture: props.fixture.fixture, name } })} />
        <Picker kind="cards" label="Mode" options={choices()} picked={props.fixture.mode} {...offWith(modes()?.length === 0 ? "This fixture type is not in the library" : undefined)} onPick={setMode} />
      </div>
      <div data-asks="type">
        <Button {...typeText()} {...offWith(props.type ? undefined : "Select a fixture type")} onPress={changeType} />
      </div>
      <Show when={props.refusal}>{(refusal) => <p class="refusal" role="alert">{refusal()}</p>}</Show>
      <div class="patch-at">
        <Button kind="toggle" label="Exclude from Grand Master" state={props.fixture.options.exclude_grand_master ? "on" : "off"} onPress={() => set({ exclude_grand_master: !props.fixture.options.exclude_grand_master })} />
        <Button kind="toggle" label="Exclude from Blackout" state={props.fixture.options.exclude_blackout ? "on" : "off"} onPress={() => set({ exclude_blackout: !props.fixture.options.exclude_blackout })} />
        <For each={restsOf(reply())}>
          {(rest) => (
            <Field kind="text" label={`Home value of ${rest.name}`} value={String(homeOf(props.fixture, rest))} saves="enter or leave" refuse={valueFault} onText={(typed) => setHome(rest.channel, Number(typed))} />
          )}
        </For>
        <Picker kind="segments" label="Dimmer curve" options={named(Object.values(CURVES))} picked={CURVES[props.fixture.options.dimmer_curve]} onPick={(name) => set({ dimmer_curve: name === CURVES.SquareLaw ? "SquareLaw" : "Linear" })} />
        <Field kind="text" label="Maximum intensity" value={String(props.fixture.options.maximum_intensity)} saves="enter or leave" refuse={(typed) => rangeFault(typed, 0, 100)} onText={(typed) => set({ maximum_intensity: Number(typed) })} />
        <Show when={travelOf(reply())}>
          {(travel) => (
            <For each={["pan", "tilt"] as const}>
              {(axis) => {
                const limits = () => limitsOf(props.fixture, axis, travel());
                return (
                  <>
                    <Field kind="text" label={`Minimum ${axis}`} value={String(limits().min)} saves="enter or leave" refuse={(typed) => rangeFault(typed, 0, limits().max)} onText={(typed) => set({ [axis]: { ...limits(), min: Number(typed) } })} />
                    <Field kind="text" label={`Maximum ${axis}`} value={String(limits().max)} saves="enter or leave" refuse={(typed) => rangeFault(typed, limits().min, travel()[axis])} onText={(typed) => set({ [axis]: { ...limits(), max: Number(typed) } })} />
                  </>
                );
              }}
            </For>
          )}
        </Show>
      </div>
    </section>
  );
}

/**
 * The patch: find a fixture type in the library, select its mode, type its universe and address, and add the fixture.
 * The universe grid (Q10) shows the universe in the Universe field, or universe 1 when the field is empty.
 * A press on a cell of the grid selects its channel, and sets the Universe and Address fields to it. The grid and the Why view show the selected channel. The desk holds the selected channel, so the Why view has it in each layout that shows it (A 105).
 * The Universe and Address fields only hold the target of "Add fixture", "Move fixture" and "Add pixel panel". Typing in them does not select a channel. After a press that adds fixtures they hold the next free place.
 * A press on a cell of a fixture also selects that fixture. "Move fixture" moves it to the universe and address of the fields. The first press on "Remove fixture" shows the name of the fixture and the number of its cues on the button, and the second press removes it. A press on another place cancels it.
 * "Remove fixture" has its own line, so its longer text moves no control and the second press at the same place lands on it.
 * "Fixture options" opens the options of the selected fixture, and a second press closes them. While they are open, they follow the selection. They are below the universe grid, so the grid stays at its place when the options of another fixture show. They take the type and the mode that are selected in the library for "Change fixture type".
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
  /** Why the desk refused the last press, beside the controls of that press: `fixture` is the fixture when the press was in its options. */
  const [refusal, setRefusal] = createSignal<{ text: string; fixture: number | undefined }>({ text: "", fixture: undefined });
  const setReason = (why: string) => setRefusal({ text: why, fixture: undefined });
  const reasonOf = (fixture?: number) => (refusal().fixture === fixture ? refusal().text : "");
  const [channel, setChannel] = props.channel;
  const patch = () => props.engine.picture()?.patch ?? [];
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
    const picture = props.engine.picture();
    if (typeof reply !== "object" || !("Patched" in reply)) return setReason(patchError(reply, picture, channels) ?? "");
    const next = picture && nextPlace(picture, at, channels, many);
    if (next) aim(next);
  };
  const add = async () => {
    const match = type();
    if (!match) return setReason("Select a fixture type");
    const channels = match.modes.find((each) => each.name === mode())?.channels ?? 0;
    await patchAt(channels, (at, many) => ({ PatchMany: { name: name() || match.model, maker: match.maker, model: match.model, mode: mode(), at, quantity: many } }));
  };
  const addPanel = async () => {
    if (!columns() || !rows()) return setReason("Type the columns and the rows");
    await patchAt(Number(columns()) * Number(rows()) * PIXEL[colour()].channels, (at, many) => ({ PatchPanel: { name: name() || PIXEL_PANEL, columns: Number(columns()), rows: Number(rows()), color: colour(), at, quantity: many } }));
  };
  const move = async () => {
    const fixture = selected();
    if (!fixture) return setReason("Select a fixture on the universe grid");
    if (!universe()) return setReason("Type the universe");
    if (!address()) return setReason("Type the address");
    setReason("");
    const reply = await props.engine.command({ Move: { fixture: fixture.fixture, at: { universe: Number(universe()), address: Number(address()) } } });
    setReason(patchError(reply, props.engine.picture(), fixture.channels) ?? "");
  };
  /** The first press came on "Remove fixture" or on "Change fixture type": the next press on that button does it. */
  const [armed, setArmed] = createSignal<"remove" | "type">();
  const removeText = () => {
    const picture = props.engine.picture();
    const fixture = armed() === "remove" ? selected() : undefined;
    return picture && fixture ? { label: `Press again to remove ${fixture.name}`, sub: cuesWith(fixture, picture) } : { label: "Remove fixture" };
  };
  const remove = async () => {
    const fixture = selected();
    if (!fixture) return setReason("Select a fixture on the universe grid");
    setReason("");
    if (armed() !== "remove") return setArmed("remove");
    setArmed(undefined);
    const why = patchError(await props.engine.command({ Unpatch: { fixture: fixture.fixture } }), props.engine.picture());
    if (why) return setReason(why);
    setChosen(undefined);
    setOpened(false);
  };
  // A click, not a pointer down: the button gets smaller, and a button beside it must not move away before the pointer comes up.
  const cancel = ({ target }: MouseEvent) => {
    if (!(target instanceof Element && target.closest(`[data-asks="${armed()}"]`))) setArmed(undefined);
  };
  document.addEventListener("click", cancel, true);
  onCleanup(() => document.removeEventListener("click", cancel, true));
  let view: HTMLElement | undefined;
  const open = () => {
    if (options()) return setOpened(false);
    if (!selected()) return setReason("Select a fixture on the universe grid");
    setReason("");
    setOpened(true);
    // The options are below the grid, often out of the view: the press shows their name, mode and type.
    view?.querySelector(".patch-options [data-asks]")?.scrollIntoView({ block: "nearest" });
  };
  return (
    <section ref={(section) => (view = section)} aria-label="Patch" class="patch">
      <Field kind="search" label="Fixture type" value={text()} onText={find} />
      <Show when={found().length > 0}>
        <div class="patch-types" role="listbox" aria-label="Fixture types">
          <For each={found()}>
            {(match) => (
              <button type="button" class="k-list-opt" role="option" aria-selected={typeName(match) === picked()} onClick={() => pick(match)}>
                <span class="k-label">{typeName(match)}</span>
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={type()}>
        {(match) => <Picker kind="cards" label="Mode" options={match().modes.map((m) => ({ name: m.name, sub: channelCount(m.channels) }))} picked={mode()} onPick={setMode} />}
      </Show>
      <div class="patch-at">
        <Field kind="text" label="Universe" value={universe()} placeholder="1" saves="each letter" refuse={universeFault} onText={(typed) => setUniverse(typed.trim())} />
        <Field kind="text" label="Address" value={address()} placeholder="1" saves="enter or leave" refuse={addressFault} onText={(typed) => setAddress(typed.trim())} />
        <Field kind="text" label="Name" value={name()} placeholder={type()?.model} saves="enter or leave" clears refuse={nameFault} onText={setName} />
        <Field kind="text" label="Quantity" value={quantity()} saves="enter or leave" refuse={sizeFault} onText={setQuantity} />
        <Button label="Add fixture" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void add()} />
        <Button label="Move fixture" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void move()} />
        <Button kind="toggle" label="Fixture options" state={options() ? "on" : "off"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={open} />
      </div>
      <div data-asks="remove">
        <Button colour="danger" {...removeText()} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void remove()} />
      </div>
      <div class="patch-at">
        <Field kind="text" label="Columns" value={columns()} placeholder="1" saves="enter or leave" refuse={sizeFault} onText={(typed) => setColumns(typed.trim())} />
        <Field kind="text" label="Rows" value={rows()} placeholder="1" saves="enter or leave" refuse={sizeFault} onText={(typed) => setRows(typed.trim())} />
        <Pixels order={["Rgb", "Rgbw"]} colour={colour()} onPick={setColour} />
        <Button label="Add pixel panel" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void addPanel()} />
      </div>
      <Show when={reasonOf()}>{(refusal) => <p class="refusal" role="alert">{refusal()}</p>}</Show>
      <UniverseGrid universe={shown()} patch={patch()} selected={selectedHere()} chosen={chosen()} onSelect={select} onChoose={setChosen} />
      <For each={options() ? [chosen()] : []}>
        {(its) => (
          <Show when={options()}>
            {(fixture) => <Options engine={props.engine} fixture={fixture()} type={pickedType()} armed={armed() === "type"} arm={(on) => setArmed(on ? "type" : undefined)} refusal={reasonOf(its)} refused={(why) => setRefusal({ text: why, fixture: its })} />}
          </Show>
        )}
      </For>
      <ul class="patch-list">
        <For each={patch()}>
          {(fixture) => (
            <li class="label">
              {`${fixture.fixture}: ${fixture.name}, ${fixture.maker} ${fixture.model}, ${fixture.mode}, ${fixture.universe}/${fixture.address}`}
            </li>
          )}
        </For>
      </ul>
      <Unread engine={props.engine} place="Patch" />
    </section>
  );
}
