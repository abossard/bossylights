import { createMemo, createSignal, For, Index, Show, type JSX } from "solid-js";
import type { MadeChannel, MadeType, Panel } from "../engine-api";
import { ADDRESS, closeGaps, lowest, startOf, typedMove } from "../fabric/address";
import { holdLetters } from "../fabric/ahead";
import { nameOfPicked } from "../fabric/adding";
import { addressFault, textOf, universeOf } from "../fabric/channels";
import { isSame, kindOf as libraryKindOf, lessIn } from "../fabric/library";
import { channelOf, FUNCTIONS, MADE_HERE, typeText, wordOf } from "../fabric/made";
import { numberFault, numberInName, numbersFrom } from "../fabric/numbers";
import { changeTo, pictureOf, sizeFault, WAYS, wayOf, wordsOf, type Way } from "../fabric/panel";
import { FIELDS } from "../fabric/sheet";
import { useFabric } from "../fabric/store";
import { Table, type Column } from "../fabric/Table";
import { baseOf, namesOf, type Mode, type PanelChange, type Things, type TypeName } from "../fabric/things";
import { createUses } from "../fabric/used";
import { View } from "../fabric/View";
import { createWaiting, entriesOf } from "../fabric/waiting";
import { Button, Field, InPlace, named, Picker, readNumber } from "../kit/index";
import { nameFault } from "../refusals";
import { Decide } from "./Decide";
import { WasNow } from "./WasNow";

type Group = Things["Group"];
type Does = Mode["channels"][number]["does"];

/** The channels of a mode stand together by what they do. */
const KINDS = { Intensity: ["Dimmer", "Strobe", "Shutter"], Position: ["Pan", "Tilt"], Colour: ["Red", "Green", "Blue", "White", "Amber", "Uv", "Indigo", "Lime", "Cyan", "Magenta", "Yellow", "Hue", "Saturation", "Lightness", "Value", "ColorTemperature", "ColorWheel"], Beam: ["Zoom", "Focus", "Iris", "Frost", "Gobo", "Prism"] } satisfies Record<string, Does[]>;
const kindOf = (does: Does) => Object.entries(KINDS).find(([, all]) => (all as Does[]).includes(does))?.[0] ?? "Other";
const channelsOf = ({ channels }: Mode) =>
  [...Object.keys(KINDS), "Other"].flatMap((kind) => {
    const names = channels.flatMap(({ name, does }, at) => (kindOf(does) === kind ? [`${at + 1} ${name}`] : []));
    return names.length > 0 ? [{ kind, names: names.join(" · ") }] : [];
  });

/** The value that all of them have, or nothing. */
const same = <T,>(values: readonly T[]) => (values.every((value) => value === values[0]) ? values[0] : undefined);

/** The name and the channels of a type that he made. Each fixture of the type follows. */
function Made(props: { of: MadeType }) {
  const { change, say } = useFabric();
  const edit = async (to: { name?: string; channels?: MadeChannel[] }) => (await change([{ Do: { EditType: { id: props.of.id, ...to } } }])).why;
  const put = async (channels: MadeChannel[]) => { const why = await edit({ channels }); if (why) say(why); };
  return (
    <>
      <div data-goal="name"><Field kind="text" saves="enter or leave" label="Name of the type" value={props.of.name} refuse={nameFault} onText={(name) => edit({ name })} onRefused={say} /></div>
      <div class="w-made" role="group" aria-label="Channels of the type">
        <Index each={props.of.channels}>
          {(channel, at) => <div><b aria-hidden="true">{at + 1}</b><Picker kind="list" label={`Function of channel ${at + 1}`} options={named(FUNCTIONS)} picked={wordOf(channel())} onPick={(word) => void put(props.of.channels.map((each, index) => (index === at ? channelOf(word) : each)))} /></div>}
        </Index>
      </div>
      <div class="w-pair">
        <Button label="+ Channel" onPress={() => void put([...props.of.channels, { does: "NotUsed" }])} />
        <Button label="Remove the last channel" off={props.of.channels.length > 1 ? undefined : { by: "" }} onPress={() => void put(props.of.channels.slice(0, -1))} />
      </div>
    </>
  );
}

/** The modes of a type and `children` under them, then the channels of the mode that is picked. */
function Modes(props: { type: TypeName; picked: string | undefined; onPick: (mode: string) => void; children?: JSX.Element }) {
  const { made, modes, types } = useFabric();
  const own = () => (props.type.maker === MADE_HERE ? made().find(({ name }) => name === props.type.model) : undefined);
  const list = createMemo(() => (own() ? [] : modes(props.type) ?? []));
  const nameOf = ({ name, channels }: Mode) => `${name} (${channels.length})`;
  const picked = () => list().find(({ name }) => name === props.picked);
  const usual = () => { const type = types()?.find((each) => isSame(each, props.type)); return type?.modes[type.mode]?.name; };
  return (
    <>
      <Show when={list().length > 1}>
        <Picker kind="cards" label="Mode" options={list().map((mode) => ({ name: nameOf(mode) }))} picked={picked() ? nameOf(picked()!) : ""} onPick={(name) => { const mode = list().find((each) => nameOf(each) === name); if (mode && mode !== picked()) props.onPick(mode.name); }} />
      </Show>
      <Show when={lessIn(list(), props.picked, usual())}>{(less) => <p class="w-why">{less()}</p>}</Show>
      {props.children}
      <Show when={own()}>{(of) => <Made of={of()} />}</Show>
      <Show when={picked()}>
        {(mode) => <dl class="w-does"><For each={channelsOf(mode())}>{({ kind, names }) => <div><dt>{kind}</dt><dd>{names}</dd></div>}</For></dl>}
      </Show>
    </>
  );
}

const SIDES = { columns: "Columns", rows: "Rows" } as const;
type Side = keyof typeof SIDES;
/** The size of a pixel panel, its choices, and the picture of its wire with the channels of each universe. `at` is its first channel. */
function PanelFields(props: { panel: Panel; at: number; side: (side: Side) => JSX.Element; onChange: (to: PanelChange) => void }) {
  const picture = createMemo(() => pictureOf(props.panel, props.at));
  const Choice = (choice: { way: Way }) => <Picker kind="cards" label={WAYS[choice.way].name} options={named(wordsOf(choice.way))} picked={wayOf(props.panel, choice.way)} onPick={(word) => { if (word !== wayOf(props.panel, choice.way)) props.onChange(changeTo(choice.way, word)); }} />;
  return (
    <>
      <div class="w-fields">{props.side("columns")}{props.side("rows")}</div>
      <Choice way="color" />
      <div class="w-wire">
        <Show when={props.panel.rows <= 16}><div aria-hidden="true"><For each={Array.from({ length: props.panel.rows })}>{(_, row) => <span>{row() + 1}</span>}</For></div></Show>
        <svg role="img" aria-label="The path of the wire, with 1 colour for each universe" viewBox={`0 0 ${props.panel.columns} ${props.panel.rows}`} preserveAspectRatio="none">
          <For each={picture().parts}>{({ path }, at) => <path d={path} data-part={at() % 8} />}</For>
          <path class="w-line" d={picture().wire} />
          <path class="w-from" d={picture().from} />
        </svg>
      </div>
      <ul class="w-parts">
        <For each={picture().parts}>
          {({ universe, pixels, first, last, cut }, at) => <li><i data-part={at() % 8} /><b>Universe {universe}</b> {pixels} {pixels === 1 ? "pixel" : "pixels"}, {first} to {last}{cut ? ". The last pixel continues in the next universe" : ""}</li>}
        </For>
      </ul>
      <Choice way="split" />
      <Choice way="corner" />
      <Choice way="wire" />
      <Choice way="along" />
    </>
  );
}

const NO_GROUP = "No group";
/** What he selected in the library: where Add puts it, its group, and its modes or the fields of the panel. */
function OfPicked() {
  const { all, choose, chosen, get, group, newAddress, newPanel, number, pick, picked, planned, quantity, setGroup, setNumber } = useFabric();
  const at = () => planned()?.at ?? chosen(ADDRESS);
  const address = () => { const now = at(); return now === undefined ? "" : textOf(now); };
  /** The first choices, before the groups of the show. */
  const GROUPS = [{ name: "New group by name", is: undefined }, { name: NO_GROUP, is: "None" }] as const;
  const groupName = () => { const now = group(); return (typeof now === "object" ? get(now)?.name : undefined) ?? GROUPS.find(({ is }) => is === now)?.name ?? GROUPS[0].name; };
  const toGroup = (name: string) => { const found = all("Group").find((each) => each.name === name); setGroup(found ? { kind: "Group", id: found.id } : GROUPS.find((each) => each.name === name)?.is); };
  const typeOf = () => { const now = picked(); return now === "panel" ? undefined : now; };
  const side = (side: Side) => <div data-adds=""><Field kind="text" saves="each letter" clears label={SIDES[side]} value={newPanel.size()[side]} fault={newPanel.fault()[side]} onText={(text) => newPanel.setSize({ [side]: text })} /></div>;
  return (
    <Show when={picked()}>
      {(now) => (
        <>
          <h3>{nameOfPicked(now())}</h3>
          {/* The line keeps its place, so the field below it does not move while he types. */}
          <Show when={newAddress.refused()} fallback={<Show when={planned()}>{(now) => <p>Click Add to patch at {textOf(now().at)}{now().more?.length ? ` to ${textOf(now().more!.at(-1)!)}` : ""}</p>}</Show>}><p>Add is off</p></Show>
          <div class="w-fields">
            <Field kind="text" saves="each letter" clears label={Number(quantity()) > 1 ? "First address" : "Address"} value={newAddress.typed() ?? address()} fault={newAddress.refused()?.why} onText={newAddress.type} />
            <Show when={newAddress.refused()?.next !== undefined}><div class="w-whole"><Button label={`Next free address: ${textOf(newAddress.refused()!.next!)}`} onPress={() => choose(ADDRESS, newAddress.refused()!.next)} /></div></Show>
            <Field kind="text" saves="enter or leave" label={Number(quantity()) > 1 ? "First number" : "Number"} value={String(number())} refuse={(text) => numberFault(text, all("Fixture"), Number(quantity()) || 1)} onText={(text) => setNumber(readNumber(text)!)} />
            <div class="w-whole"><Picker kind="list" label="Group for the new fixtures" options={named([...GROUPS, ...all("Group")].map(({ name }) => name))} picked={groupName()} onPick={toGroup} /></div>
          </div>
          <Show when={typeOf() && group() === undefined && Number(quantity()) === 1}><p>The desk makes this group when the show has 2 or more of these fixtures.</p></Show>
          <Show when={typeOf()} fallback={<PanelFields panel={newPanel.panel()} at={at() ?? 0} side={side} onChange={newPanel.change} />}>
            {(now) => (
              <>
                <p>{now().type.maker} · {libraryKindOf(now().type.kind)}</p>
                <Modes type={now().type} picked={now().type.modes[now().mode]?.name} onPick={(mode) => pick(now().type, now().type.modes.findIndex(({ name }) => name === mode))} />
              </>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}

/** The table that comes in: which column is what, and each row that is not in the show, with the reason. */
function Import() {
  const { importing: { again, close, off, setColumn, sheet, use }, picked } = useFabric();
  const NONE = "No column";
  const rows = () => (sheet()?.rows ?? []).map((row) => ({ ...row, id: row.line }));
  const cellOf = (row: ReturnType<typeof rows>[number], field: (typeof FIELDS)[number]) => { const at = sheet()?.columns[field]; return at === undefined ? "" : (row.cells[at] ?? ""); };
  /** The title of a column with its first cell. The number keeps 2 equal titles apart. */
  const titles = () => (sheet()?.titles ?? []).map((title, at) => { const cell = sheet()?.rows[0]?.cells[at]; return `${title || `Column ${at + 1}`}${cell ? `: ${cell}` : ""}`; });
  const type = () => { const now = picked(); return now === "panel" ? undefined : now?.type; };
  const offUse = () => (type() ? undefined : { by: "" });
  const pickedFor = (field: (typeof FIELDS)[number]) => { const at = sheet()?.columns[field]; return (at === undefined ? undefined : titles()[at]) ?? NONE; };
  const COLUMNS: readonly Column<ReturnType<typeof rows>[number]>[] = [
    { name: "Row", wide: "2.5rem", cell: ({ line }) => line },
    { name: "Fixture", cell: (row) => (
      <>
        <b>{cellOf(row, "Name") || `${cellOf(row, "Manufacturer")} ${cellOf(row, "Type")}`}</b>
        <Show when={row.why}><p class="w-why">Not imported. {row.why}</p></Show>
        <Show when={row.type}>{(name) => <Button label={type() ? `Use ${type()!.model}` : "Select a type in the library to use it"} off={offUse()} onPress={() => use(name(), type()!)} />}</Show>
      </>
    ) },
  ];
  const notes = () => (sheet()?.notes ?? []).map((note) => ({ ...note, id: note.line }));
  const NOTES: readonly Column<ReturnType<typeof notes>[number]>[] = [
    { name: "Row", wide: "2.5rem", cell: ({ line }) => line },
    { name: "Imported", cell: ({ name, why }) => <><b>{name}</b><p class="w-why">{why}</p></> },
  ];
  return (
    <div class="w-import">
      <header><h3>Import a patch</h3><Button label="Close" onPress={close} /></header>
      <Show when={rows().length > 0}><Table label="Rows that are not imported" columns={COLUMNS} rows={rows()} none="" /></Show>
      <Show when={notes().length > 0}><Table label="Imported with another number" columns={NOTES} rows={notes()} none="" /></Show>
      <Show when={rows().length > 0}><div class="w-fields">
        <For each={FIELDS}>
          {(field) => <Picker kind="list" label={`Column for ${field}`} options={named([NONE, ...titles()])} picked={pickedFor(field)} onPick={(title) => { const found = titles().indexOf(title); setColumn(field, found < 0 ? undefined : found); }} />}
        </For>
      </div>
      <Button label={rows().length === 1 ? "Import 1 row" : `Import ${rows().length} rows`} off={off()} onPress={again} /></Show>
    </div>
  );
}

/** What the real lamps of these fixtures must have now, as it was and as it is, with Accept and Reject. */
function Waits(props: { fixtures: readonly number[] }) {
  const { part } = useFabric();
  const { of } = part(createWaiting);
  const all = createMemo(() => props.fixtures.flatMap((id) => of(id) ?? []));
  return (
    <Show when={all().length > 0}>
      <section class="w-waits" aria-label="Changes to review">
        <Decide of={all()} name={namesOf(all().map(({ name }) => name))} />
        <For each={entriesOf(all())}>{(entry) => <><Show when={all().length > 1}><b>{entry.name}</b></Show><WasNow rows={entry.rows} /><Show when={entry.lost !== ""}><p>{entry.lost}. The fixture has no channel for this now.</p></Show></>}</For>
        <p>Set the new settings on the real {all().length === 1 ? "fixture" : "fixtures"}. Then click Accept.</p>
      </section>
    </Show>
  );
}

/** The fixture details: the selected type of the library or the selected fixtures, and with nothing selected what the rig has and its groups. */
export function FixtureDetails() {
  const { all, apply, change, get, importing, part, say, select, selected, setMode, subject } = useFabric();
  const uses = part(createUses);
  const overUniverses = closeGaps(true);
  /** The new group, while he types its name. */
  const [naming, setNaming] = createSignal<number>();
  const GroupName = (props: { of: Group; press?: boolean }) => (
    <InPlace label="Name of the group" value={props.of.name} refuse={nameFault} press={props.press} open={naming() === props.of.id} onRefused={say} onDone={() => setNaming(undefined)}
      onText={async (name) => (await change([{ Set: { of: { kind: "Group", id: props.of.id }, to: { name } } }])).why} />
  );
  const NewGroup = () => {
    const make = async () => {
      const drop = holdLetters();
      const { made: [group] = [] } = await change([{ Put: { kind: "Group", is: { fixtures: selected("Fixture").map(({ id }) => id) } } }]);
      setNaming(group?.id);
      if (!group) drop();
    };
    return <Button label="+ New group" onPress={() => void make()} />;
  };

  const Rig = () => {
    const universes = () => new Set(all("Fixture").flatMap(({ runs }) => runs.flatMap(({ start, count }) => { const [first, last] = [universeOf(start), universeOf(start + count - 1)]; return Array.from({ length: last - first + 1 }, (_, at) => first + at); }))).size;
    const count = () => all("Fixture").length;
    const COLUMNS: readonly Column<Group>[] = [
      { name: "Group", cell: (of) => <GroupName of={of} press /> },
      { name: "Fixtures", wide: "5.25rem", cell: (of) => <Button label={of.fixtures.length > 0 ? `Select ${of.fixtures.length}` : "no fixtures"} off={of.fixtures.length > 0 ? undefined : { by: "" }} onPress={() => select("Fixture", of.fixtures)} /> },
      { name: "", wide: "1.5rem", cell: (of) => <Button label={`Remove ${of.name}`} glyph="×" title={["Remove", uses.group(of.id)].filter(Boolean).join(", ")} onPress={() => void change([{ Remove: { kind: "Group", id: of.id } }])} /> },
    ];
    return (
      <>
        <ul class="w-counts">
          <li><b>{count()}</b> {count() === 1 ? "fixture" : "fixtures"}</li>
          <li><b>{all("Fixture").reduce((sum, { channels }) => sum + channels, 0)}</b> channels</li>
          <li><b>{universes()}</b> {universes() === 1 ? "universe" : "universes"} in use</li>
        </ul>
        <Table label="Groups" columns={COLUMNS} rows={all("Group")} none="No groups yet" />
        <NewGroup />
      </>
    );
  };

  const Fixtures = () => {
    const refs = selected("Fixture");
    const list = createMemo(() => refs.flatMap((ref) => get(ref) ?? []));
    const isOne = refs.length === 1;
    const type = createMemo(() => { const types = list().map((fixture) => fixture.type); return same(types.map(({ maker, model }) => JSON.stringify([maker, model]))) === undefined ? undefined : types[0]; });
    const edit = (edits: Parameters<typeof change>[0]) => change(edits).then(({ why }) => why);
    const inside = (group: Group) => refs.filter(({ id }) => group.fixtures.includes(id)).length;
    /** A press puts all in, or takes all out when all are in. */
    const toggle = (group: Group) => {
      const deed = { fixtures: refs, group: { kind: "Group", id: group.id } as const };
      void change([{ Do: inside(group) === refs.length ? { Leave: deed } : { Join: deed } }]);
    };
    const Groups = () => (
      <div class="w-groups" role="group" aria-label="Groups">
        <span class="k-field-label" aria-hidden="true">Groups</span>
        <For each={all("Group")}>
          {(group) => (
            <Show when={naming() === group.id} fallback={
              <Button kind="toggle" ellipsis label={inside(group) > 0 && inside(group) < refs.length ? `${group.name} ${inside(group)} of ${refs.length}` : group.name} state={inside(group) === refs.length ? "on" : "off"} some={inside(group) > 0} onPress={() => toggle(group)} />
            }>
              <GroupName of={group} />
            </Show>
          )}
        </For>
        <NewGroup />
      </div>
    );
    const Below = () => <><Waits fixtures={refs.map(({ id }) => id)} /><Groups /></>;
    /** The panels, when he selected only panels. */
    const panels = createMemo(() => { const found = list().flatMap((of) => (of.panel ? [{ of, panel: of.panel }] : [])); return found.length === list().length ? found : []; });
    const changePanels = (to: PanelChange) => edit([{ Do: { ChangePanel: { fixtures: refs, to } } }]);
    const side = (side: Side) => {
      const fault = (text: string) => panels().flatMap(({ panel }) => { const size = { columns: String(panel.columns), rows: String(panel.rows), [side]: text }; const { columns, rows } = sizeFault(size.columns, size.rows); return columns ?? rows ?? []; })[0];
      return <Field kind="text" saves="enter or leave" label={SIDES[side]} value={String(same(panels().map(({ panel }) => panel[side])) ?? "")} refuse={fault} onText={(text) => changePanels({ [side]: Number(text) })} onRefused={say} />;
    };
    return (
      <>
        <h3>{namesOf(list().map(({ name }) => name))}</h3>
        <div class="w-fields">
          <div data-goal="name"><Field kind="text" saves="enter or leave" label={isOne ? "Name" : "Names"} placeholder="PAR 1" value={(isOne ? list()[0]?.name : same(list().map(({ name }) => baseOf(name)))) ?? ""} refuse={nameFault} onText={(name) => edit([{ Do: { Rename: { fixtures: refs, name } } }])} onRefused={say} /></div>
          <div data-goal="address"><Field kind="text" saves="enter or leave" label={isOne ? "Address" : "First address"} value={textOf(lowest(refs, get))} refuse={(text) => addressFault(text, universeOf(lowest(refs, get)))} onText={(text) => edit(typedMove(refs, text, universeOf(lowest(refs, get))))} onRefused={say} /></div>
          <Field kind="text" saves="enter or leave" label={isOne ? "Number" : "First number"} value={String(Math.min(...list().map(({ number }) => number)))} refuse={(text) => numberFault(text, all("Fixture"), refs.length, refs.map(({ id }) => id))} onText={(text) => edit(numbersFrom(refs, text))} onRefused={say} />
        </div>
        <Show when={numberInName(list(), all("Fixture"))}>{(first) => <Button label={isOne ? `Use ${first()} as the fixture number` : `Use ${first()} to ${first() + refs.length - 1} as the fixture numbers`} onPress={() => void edit(numbersFrom(refs, String(first())))} />}</Show>
        <p>{(type() ? [typeText(type()!.maker, type()!.model)] : [...new Set(list().map((fixture) => fixture.type.model))]).join(", ")}</p>
        {/* The mode is above the changes to review, so its buttons stay in their place. */}
        <Show when={type()} fallback={<Below />}>{(now) => <Modes type={now()} picked={same(list().map(({ mode }) => mode))} onPick={(mode) => void setMode(refs, now(), mode)}><Below /></Modes>}</Show>
        <Show when={overUniverses.edits(refs, { all, get }).length > 0}><Button label="Also close the gaps between universes" onPress={() => apply(overUniverses)} /></Show>
        <Show when={panels()[0]}>{(first) => <PanelFields panel={first().panel} at={startOf(first().of)} side={side} onChange={(to) => void changePanels(to)} />}</Show>
      </>
    );
  };

  const count = () => selected("Fixture").length;
  return (
    <View name="Fixture details" reading={subject() === "Type" ? "Library" : count() > 1 ? `${count()} selected` : ""}>
      <div class="w-details">
        <Show when={!importing.sheet()} fallback={<Import />}>
          <Show when={subject() === "Fixture"} fallback={<OfPicked />}>
            {/* Other fixtures get new fields, so no text goes to a fixture that he did not type it for. */}
            <Show when={selected("Fixture").map(({ id }) => id).join()} keyed fallback={<Rig />}>{(_ids) => <Fixtures />}</Show>
          </Show>
        </Show>
      </div>
    </View>
  );
}
