import { createMemo, createResource, createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Cell, ChannelNumbers, Command, Degrees, DimmerCurve, FixtureOptions, Limits, Match, Patched, Reply } from "./engine-api";
import { commandError } from "./PlaybackControls";
import { Button, Field, named, offWith, Picker } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";
import { Why } from "./Why";

/** Why a text is not a universe number. */
export const universeFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) ? undefined : "Type a universe number from 1");

/** Why a text is not the address of a fixture: a channel from 1 to 512. */
const addressFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) && Number(text) <= 512 ? undefined : "Type an address from 1 to 512");

/** Why a text is not a number of columns or rows: a whole number from 1. */
export const sizeFault = (text: string): string | undefined => (/^[1-9]\d*$/.test(text.trim()) ? undefined : "Type a number from 1");

/** The name of a pixel panel that the patch adds (A 14). */
const PIXEL_PANEL = "Pixel panel";

const typeName = (match: Match): string => `${match.maker} ${match.model}`;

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

/** The travel in degrees of a fixture with pan and tilt, from its Controls reply. A fixture type with no travel in degrees has none. */
export const travelOf = (reply: Reply | undefined): Degrees | undefined => {
  if (typeof reply !== "object" || !("Controls" in reply)) return;
  for (const control of reply.Controls.cells.flatMap((cell: Cell) => cell.controls)) if ("Position" in control && control.Position.degrees) return control.Position.degrees;
};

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

/** The refusal of a fixture on a channel that another fixture uses: it names that fixture. */
const overlap = (reply: Awaited<ReturnType<Engine["command"]>>, patch: Patched[]): string | undefined => {
  if (typeof reply !== "object" || !("Refused" in reply)) return;
  const reason = reply.Refused.reason;
  if (typeof reason !== "object" || !("Overlaps" in reason)) return;
  const used = patch.find(({ fixture }) => fixture === reason.Overlaps.fixture);
  return used && `${used.name} uses these channels`;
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

/**
 * The patch: find a fixture type in the library, select its mode, type its universe and address, and add the fixture.
 * The universe grid (Q10) shows the universe in the Universe field, or universe 1 when the field is empty.
 * A press on a cell of the grid selects its channel, and sets the Universe and Address fields to it. The grid and the Why view show the selected channel.
 * The Universe and Address fields only hold the target of "Add fixture", "Move fixture" and "Add pixel panel". Typing in them does not select a channel.
 * A press on a cell of a fixture also selects that fixture. "Move fixture" moves it to the universe and address of the fields. "Remove fixture" removes it.
 * "Why" opens the Why view of the selected channel (A 28).
 * "Fixture options" opens the options of the selected fixture. There the operator sets the home value of each channel: its value at rest. The operator selects its dimmer curve and types its maximum intensity in percent. For a fixture with pan and tilt, the operator also sets their limits in degrees.
 * A fixture gets the model of its fixture type as its name (A 3). The list shows each patched fixture.
 * "Add pixel panel" adds a pixel panel of RGB pixels at the Universe and Address fields. "Columns" and "Rows" set its size (A 14).
 */
export function Patch(props: { engine: Engine }) {
  const [text, setText] = createSignal("");
  const [found, setFound] = createSignal<Match[]>([]);
  const [type, setType] = createSignal<Match>();
  const [mode, setMode] = createSignal("");
  const [universe, setUniverse] = createSignal("");
  const [address, setAddress] = createSignal("");
  const [columns, setColumns] = createSignal("");
  const [rows, setRows] = createSignal("");
  const [reason, setReason] = createSignal("");
  const [channel, setChannel] = createSignal<ChannelNumbers>();
  const [chosen, setChosen] = createSignal<number>();
  const [opened, setOpened] = createSignal<number>();
  const [why, setWhy] = createSignal(false);
  const options = () => props.engine.picture()?.patch.find(({ fixture }) => fixture === opened());
  const [controls] = createResource(opened, (fixture) => props.engine.controls(fixture));
  const shown = () => Number(universe() || "1");
  /** The address of the selected channel when it is in the universe that the grid shows. */
  const selectedHere = () => (channel()?.universe === shown() ? channel()?.address : undefined);
  const select = (at: ChannelNumbers) => {
    setChannel(at);
    setUniverse(String(at.universe));
    setAddress(String(at.address));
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
  const pick = (match: Match) => {
    setType(match);
    setMode(match.modes[0]?.name ?? "");
  };
  /** Sends the command that `patching` makes for the channel of the Universe and Address fields. */
  const patchAt = async (patching: (at: ChannelNumbers) => Command) => {
    if (!universe()) return setReason("Type the universe");
    if (!address()) return setReason("Type the address");
    setReason("");
    const reply = await props.engine.command(patching({ universe: Number(universe()), address: Number(address()) }));
    setReason(typeof reply === "object" && "Patched" in reply ? "" : (overlap(reply, props.engine.picture()?.patch ?? []) ?? commandError(reply) ?? ""));
  };
  const add = async () => {
    const match = type();
    if (!match) return setReason("Select a fixture type");
    await patchAt((at) => ({ Patch: { name: match.model, maker: match.maker, model: match.model, mode: mode(), at } }));
  };
  const addPanel = async () => {
    if (!columns() || !rows()) return setReason("Type the columns and the rows");
    await patchAt((at) => ({ PatchPanel: { name: PIXEL_PANEL, columns: Number(columns()), rows: Number(rows()), at } }));
  };
  const move = async () => {
    const fixture = chosen();
    if (fixture === undefined) return setReason("Select a fixture on the universe grid");
    if (!universe()) return setReason("Type the universe");
    if (!address()) return setReason("Type the address");
    setReason("");
    const reply = await props.engine.command({ Move: { fixture, at: { universe: Number(universe()), address: Number(address()) } } });
    setReason(overlap(reply, props.engine.picture()?.patch ?? []) ?? commandError(reply) ?? "");
  };
  const remove = async () => {
    const fixture = chosen();
    if (fixture === undefined) return setReason("Select a fixture on the universe grid");
    setReason("");
    const reply = await props.engine.command({ Unpatch: { fixture } });
    setReason(commandError(reply) ?? "");
    setChosen(undefined);
  };
  const open = () => {
    const fixture = chosen();
    if (fixture === undefined) return setReason("Select a fixture on the universe grid");
    setReason("");
    setOpened(fixture);
  };
  const toggleExclusion = async (fixture: Patched, option: "exclude_grand_master" | "exclude_blackout") => {
    setReason("");
    const reply = await props.engine.command({
      SetOptions: { fixture: fixture.fixture, options: { ...fixture.options, [option]: !fixture.options[option] } },
    });
    setReason(commandError(reply) ?? "");
  };
  const setHome = async (fixture: Patched, channel: number, value: number) => {
    setReason("");
    const home = [...fixture.options.home.filter((each) => each.channel !== channel), { channel, value }];
    const reply = await props.engine.command({ SetOptions: { fixture: fixture.fixture, options: { ...fixture.options, home } } });
    setReason(commandError(reply) ?? "");
  };
  const setOptions = async (fixture: Patched, change: Partial<FixtureOptions>) => {
    setReason("");
    const reply = await props.engine.command({ SetOptions: { fixture: fixture.fixture, options: { ...fixture.options, ...change } } });
    setReason(commandError(reply) ?? "");
  };
  return (
    <section aria-label="Patch" class="patch">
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
        <Button label="Add fixture" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void add()} />
        <Button label="Move fixture" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void move()} />
        <Button label="Remove fixture" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void remove()} />
        <Button label="Fixture options" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={open} />
        <Button kind="toggle" label="Why" state={why() ? "on" : "off"} {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => setWhy(!why())} />
      </div>
      <div class="patch-at">
        <Field kind="text" label="Columns" value={columns()} placeholder="1" saves="enter or leave" refuse={sizeFault} onText={(typed) => setColumns(typed.trim())} />
        <Field kind="text" label="Rows" value={rows()} placeholder="1" saves="enter or leave" refuse={sizeFault} onText={(typed) => setRows(typed.trim())} />
        <Button label="Add pixel panel" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={() => void addPanel()} />
      </div>
      <Show when={reason()}>{(refusal) => <p class="refusal" role="alert">{refusal()}</p>}</Show>
      <Show when={why()}>
        <Why engine={props.engine} channel={channel()} />
      </Show>
      <Show when={options()}>
        {(fixture) => (
          <section aria-label={`Options of ${fixture().name}`}>
            <Button kind="toggle" label="Exclude from Grand Master" state={fixture().options.exclude_grand_master ? "on" : "off"} onPress={() => void toggleExclusion(fixture(), "exclude_grand_master")} />
            <Button kind="toggle" label="Exclude from Blackout" state={fixture().options.exclude_blackout ? "on" : "off"} onPress={() => void toggleExclusion(fixture(), "exclude_blackout")} />
            <For each={restsOf(controls())}>
              {(rest) => (
                <Field kind="text" label={`Home value of ${rest.name}`} value={String(homeOf(fixture(), rest))} saves="enter or leave" refuse={valueFault} onText={(typed) => void setHome(fixture(), rest.channel, Number(typed))} />
              )}
            </For>
            <Picker kind="segments" label="Dimmer curve" options={named(Object.values(CURVES))} picked={CURVES[fixture().options.dimmer_curve]} onPick={(name) => void setOptions(fixture(), { dimmer_curve: name === CURVES.SquareLaw ? "SquareLaw" : "Linear" })} />
            <Field kind="text" label="Maximum intensity" value={String(fixture().options.maximum_intensity)} saves="enter or leave" refuse={(typed) => rangeFault(typed, 0, 100)} onText={(typed) => void setOptions(fixture(), { maximum_intensity: Number(typed) })} />
            <Show when={travelOf(controls())}>
              {(travel) => (
                <For each={["pan", "tilt"] as const}>
                  {(axis) => (
                    <>
                      <Field kind="text" label={`Minimum ${axis}`} value={String(limitsOf(fixture(), axis, travel()).min)} saves="enter or leave" refuse={(typed) => rangeFault(typed, 0, limitsOf(fixture(), axis, travel()).max)} onText={(typed) => void setOptions(fixture(), { [axis]: { ...limitsOf(fixture(), axis, travel()), min: Number(typed) } })} />
                      <Field kind="text" label={`Maximum ${axis}`} value={String(limitsOf(fixture(), axis, travel()).max)} saves="enter or leave" refuse={(typed) => rangeFault(typed, limitsOf(fixture(), axis, travel()).min, travel()[axis])} onText={(typed) => void setOptions(fixture(), { [axis]: { ...limitsOf(fixture(), axis, travel()), max: Number(typed) } })} />
                    </>
                  )}
                </For>
              )}
            </Show>
          </section>
        )}
      </Show>
      <UniverseGrid universe={shown()} patch={props.engine.picture()?.patch ?? []} selected={selectedHere()} chosen={chosen()} onSelect={select} onChoose={setChosen} />
      <ul class="patch-list">
        <For each={props.engine.picture()?.patch ?? []}>
          {(fixture) => (
            <li class="label">
              {`${fixture.fixture}: ${fixture.maker} ${fixture.model}, ${fixture.mode}, ${fixture.universe}/${fixture.address}`}
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
