import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { addressFault, lowest, textOf, typedMove, universeOf } from "../fabric/address";
import { useFabric } from "../fabric/store";
import { Table, type Column } from "../fabric/Table";
import type { Mode, Things, TypeName } from "../fabric/things";
import { View } from "../fabric/View";
import { Button, Field, InPlace, Picker } from "../kit/index";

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
/** A name without its number: "Mover" for "Mover 2". */
const baseOf = (name: string) => name.replace(/ \d+$/, "");
/** The first name for a new group that no group has. */
function freeName(groups: readonly Group[]) {
  let number = groups.length + 1;
  while (groups.some(({ name }) => name === `Group ${number}`)) number++;
  return `Group ${number}`;
}

/** The modes of a type and `children` under them, then the channels of the mode that is picked. */
function Modes(props: { type: TypeName; picked: string | undefined; onPick: (mode: string) => void; children?: JSX.Element }) {
  const { modes } = useFabric();
  const list = createMemo(() => modes(props.type) ?? []);
  const nameOf = ({ name, channels }: Mode) => `${name} (${channels.length})`;
  const picked = () => list().find(({ name }) => name === props.picked);
  return (
    <>
      <Show when={list().length > 1}>
        <Picker kind="cards" label="Mode" options={list().map((mode) => ({ name: nameOf(mode) }))} picked={picked() ? nameOf(picked()!) : ""} onPick={(name) => { const mode = list().find((each) => nameOf(each) === name); if (mode && mode !== picked()) props.onPick(mode.name); }} />
      </Show>
      {props.children}
      <Show when={picked()}>
        {(mode) => <dl class="w-does"><For each={channelsOf(mode())}>{({ kind, names }) => <div><dt>{kind}</dt><dd>{names}</dd></div>}</For></dl>}
      </Show>
    </>
  );
}

/** The selected type of the library: where Add puts it, and its modes. */
function OfType() {
  const { pick, picked, planned } = useFabric();
  return (
    <Show when={picked()}>
      {(now) => (
        <>
          <h3>{now().type.model}</h3>
          <p>{now().type.maker} · {now().type.kind}</p>
          <Show when={planned()}>{(ghost) => <p>Press Add to patch at {textOf(ghost().at)}</p>}</Show>
          <Modes type={now().type} picked={now().type.modes[now().mode]?.name} onPick={(mode) => pick(now().type, now().type.modes.findIndex(({ name }) => name === mode))} />
        </>
      )}
    </Show>
  );
}

/** The fixture details: the selected type of the library or the selected fixtures, and with nothing selected what the rig has and its groups. */
export function FixtureDetails() {
  const { all, change, get, say, select, selected, subject } = useFabric();
  /** The new group, while he types its name. */
  const [naming, setNaming] = createSignal<number>();
  const GroupName = (props: { of: Group; press?: boolean }) => (
    <InPlace label="Name of the group" value={props.of.name} press={props.press} open={naming() === props.of.id} onRefused={say} onDone={() => setNaming(undefined)}
      onText={async (name) => (await change([{ Set: { of: { kind: "Group", id: props.of.id }, to: { name } } }])).why} />
  );
  const NewGroup = () => {
    const make = async () => {
      const { made: [group] = [] } = await change([{ Put: { kind: "Group", is: { name: freeName(all("Group")), fixtures: selected("Fixture").map(({ id }) => id) } } }]);
      setNaming(group?.id);
    };
    return <Button label="+ New group" onPress={() => void make()} />;
  };

  const Rig = () => {
    const universes = () => new Set(all("Fixture").flatMap(({ runs }) => runs.flatMap(({ start, count }) => { const [first, last] = [universeOf(start), universeOf(start + count - 1)]; return Array.from({ length: last - first + 1 }, (_, at) => first + at); }))).size;
    const count = () => all("Fixture").length;
    const COLUMNS: readonly Column<Group>[] = [
      { name: "Group", cell: (of) => <GroupName of={of} press /> },
      { name: "Fixtures", wide: "6.25rem", cell: (of) => <Button label={of.fixtures.length > 0 ? `Select ${of.fixtures.length}` : "no fixtures"} off={of.fixtures.length > 0 ? undefined : { by: "" }} onPress={() => select("Fixture", of.fixtures)} /> },
      { name: "", wide: "2rem", cell: (of) => <Button label={`Remove ${of.name}`} glyph="×" onPress={() => void change([{ Remove: { kind: "Group", id: of.id } }])} /> },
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
    return (
      <>
        <h3>{list().map(({ name }) => name).join(", ")}</h3>
        <div class="w-fields">
          <div data-goal="name"><Field kind="text" saves="enter or leave" label={isOne ? "Name" : "Names"} placeholder="PAR 1" value={(isOne ? list()[0]?.name : same(list().map(({ name }) => baseOf(name)))) ?? ""} onText={(name) => edit([{ Do: { Rename: { fixtures: refs, name } } }])} onRefused={say} /></div>
          <div data-goal="address"><Field kind="text" saves="enter or leave" label={isOne ? "Address" : "First address"} value={textOf(lowest(refs, get))} refuse={addressFault} onText={(text) => edit(typedMove(refs, text))} onRefused={say} /></div>
        </div>
        <p>{(type() ? [`${type()!.maker} ${type()!.model}`] : [...new Set(list().map((fixture) => fixture.type.model))]).join(", ")}</p>
        <Show when={type()} fallback={<Groups />}>{(now) => <Modes type={now()} picked={same(list().map(({ mode }) => mode))} onPick={(mode) => void change([{ Do: { ChangeType: { fixtures: refs, type: now(), mode } } }])}><Groups /></Modes>}</Show>
      </>
    );
  };

  const count = () => selected("Fixture").length;
  return (
    <View name="Fixture details" reading={subject() === "Type" ? "Library" : count() > 0 ? `${count()} selected` : ""}>
      <div class="w-details">
        <Show when={subject() === "Fixture"} fallback={<OfType />}>
          {/* Other fixtures get new fields, so no text goes to a fixture that he did not type it for. */}
          <Show when={selected("Fixture").map(({ id }) => id).join()} keyed fallback={<Rig />}>{(_ids) => <Fixtures />}</Show>
        </Show>
      </div>
    </View>
  );
}
