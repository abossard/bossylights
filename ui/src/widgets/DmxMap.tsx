import { createEffect, createMemo, createSignal, For, Index, on, Show, type Accessor } from "solid-js";
import type { ChannelRun } from "../engine-api";
import { ADDRESS, addressFault, lowest, startOf, textOf, typedMove, UNIVERSE, universeOf } from "../fabric/address";
import type { Ghost } from "../fabric/hand";
import { useFabric, type Fabric } from "../fabric/store";
import { Table, type Column } from "../fabric/Table";
import type { Edit, Items, Ref, Things } from "../fabric/things";
import { View } from "../fabric/View";
import { Field, InPlace, named, Picker } from "../kit/index";

type Fixture = Things["Fixture"];

// A channel is a number over all universes, counted from 0.
const LINE = 64;
const LINES = UNIVERSE / LINE;

/** A part of a fixture in 1 line of a universe. `first`: it has the first channel of the fixture. */
interface Piece {
  line: number;
  column: number;
  channels: number;
  first: boolean;
}

/** The parts of the channels `runs` in the lines of a universe. `by`: how far they are from their place. */
function piecesOf(runs: readonly ChannelRun[], universe: number, by = 0): Piece[] {
  const from = (universe - 1) * UNIVERSE;
  return runs.flatMap(({ start, count }, run) => {
    const pieces: Piece[] = [];
    const end = Math.min(start + by + count, from + UNIVERSE);
    for (let at = Math.max(start + by, from); at < end; ) {
      const next = Math.min(end, at - (at % LINE) + LINE);
      pieces.push({ line: Math.floor((at - from) / LINE), column: at % LINE, channels: next - at, first: run === 0 && at === start + by });
      at = next;
    }
    return pieces;
  });
}

const placeOf = ({ line, column, channels }: Piece) => ({
  left: `${(column / LINE) * 100}%`,
  width: `${(channels / LINE) * 100}%`,
  top: `${(line / LINES) * 100}%`,
  height: `${100 / LINES}%`,
});

/** The channel at a place of the window. */
function channelAt(x: number, y: number): number | undefined {
  const area = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-universe]");
  if (!area) return undefined;
  const { left, top, width, height } = area.getBoundingClientRect();
  const cell = (part: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor(part * count)));
  return (Number(area.dataset.universe) - 1) * UNIVERSE + cell((y - top) / height, LINES) * LINE + cell((x - left) / width, LINE);
}

/** What a ghost has the form of: a fixture that he holds, or a new one, with its first channel. */
interface Shape {
  name: string;
  runs: readonly ChannelRun[];
  from: number;
}

/** The outputs of a universe: their names, and whether the engine sends to all of them now. */
function outputOf(universe: number, all: Fabric["all"]) {
  const outputs = all("Output").filter(({ universes }) => universes.includes(universe));
  return { names: outputs.map(({ name }) => name).join(", ") || "no output", state: outputs.length === 0 ? "none" : outputs.every(({ works }) => works) ? "works" : "fault" };
}
function Output(props: { universe: number }) {
  const { all } = useFabric();
  const output = createMemo(() => outputOf(props.universe, all));
  return <span class="w-output" data-output={output().state} title={output().names}>{output().names}</span>;
}

const VIEWS = ["Map", "List"] as const;

/** The rig: each universe with its fixtures at their channels, or a list of the fixtures. The filter finds a part of a name, a type, a group or an address. */
export function DmxMap() {
  const { all, get, selected, target } = useFabric();
  let body: HTMLDivElement | undefined;
  const [view, setView] = createSignal<(typeof VIEWS)[number]>("Map");
  const [text, setText] = createSignal("");
  const groupsOf = (id: number) => all("Group").filter(({ fixtures }) => fixtures.includes(id)).map(({ name }) => name).join(", ");
  const found = createMemo(() => {
    const part = text().trim().toLowerCase();
    return part === "" ? all("Fixture") : all("Fixture").filter((fixture) => [fixture.name, fixture.type.model, groupsOf(fixture.id), textOf(startOf(fixture))].some((word) => word.toLowerCase().includes(part)));
  });
  const ghost = target<number>({
    place: ADDRESS,
    element: () => body,
    spotAt: (x, y, { items, grabbed }) => {
      const channel = channelAt(x, y);
      if (channel === undefined || grabbed === undefined || "new" in items) return channel;
      return Math.max(0, channel - grabbed + lowest(items.refs, get));
    },
  });
  const reading = () => {
    const now = ghost();
    const count = all("Fixture").length;
    return now ? textOf(now.at) : `${text().trim() === "" ? "" : `${found().length} of `}${count} ${count === 1 ? "fixture" : "fixtures"}`;
  };

  // After Add, Move and a new view the selected fixtures can be out of view.
  createEffect(on(() => `${view()} ${selected("Fixture").map((ref) => { const fixture = get(ref); return fixture && `${ref.id} ${startOf(fixture)}`; }).join()}`, () => {
    const place = body!.parentElement!.getBoundingClientRect();
    const things = [...body!.querySelectorAll('[aria-selected="true"]')];
    if (!things.some((thing) => { const { top, bottom } = thing.getBoundingClientRect(); return bottom > place.top && top < place.bottom; })) things[0]?.scrollIntoView({ block: "nearest" });
  }));

  return (
    <View name="DMX map" reading={reading()} tools={
      <>
        <Field kind="search" label="Filter the rig" placeholder="Filter" value={text()} onText={setText} />
        <Picker kind="segments" label="View" options={named(VIEWS)} picked={view()} onPick={(name) => setView(name as (typeof VIEWS)[number])} />
      </>
    }>
      <div class="w-rig-view" ref={(element) => { body = element; }}>
        <Show when={view() === "Map"} fallback={<FixtureList found={found()} groupsOf={groupsOf} />}>
          <Universes ghost={ghost} found={found()} />
        </Show>
      </div>
    </View>
  );
}

/** The fixtures as rows. A double press opens a name or an address. */
function FixtureList(props: { found: readonly Fixture[]; groupsOf: (id: number) => string }) {
  const { all, change, choose, modes, say } = useFabric();
  const refOf = ({ id }: Fixture): Ref<"Fixture"> => ({ kind: "Fixture", id });
  const Text = (props: { label: string; value: string; refuse?: (text: string) => string | undefined; edits: (text: string) => Edit[] }) =>
    <InPlace label={props.label} value={props.value} refuse={props.refuse} onText={async (typed) => (await change(props.edits(typed))).why} onRefused={say} />;
  const Mode = (props: { of: Fixture }) => {
    const { of } = props;
    const names = createMemo(() => (modes(of.type) ?? []).map(({ name }) => name));
    const pick = (mode: string) => void change([{ Do: { ChangeType: { fixtures: [refOf(of)], type: of.type, mode } } }]);
    return <Show when={names().length > 1} fallback={of.mode}><Picker kind="list" label={`Mode of ${of.name}`} options={named(names())} picked={of.mode} onPick={pick} /></Show>;
  };
  const outputs = (fixture: Fixture) => outputOf(universeOf(startOf(fixture)), all).names;
  const COLUMNS: readonly Column<Fixture>[] = [
    { name: "No.", wide: "3rem", by: ({ id }) => id, cell: ({ id }) => id },
    { name: "Name", wide: "22%", by: ({ name }) => name, cell: (of) => <span class="w-name" data-form={of.form}><i /><Text label="Name" value={of.name} edits={(name) => [{ Do: { Rename: { fixtures: [refOf(of)], name } } }]} /></span> },
    { name: "Address", wide: "5.25rem", by: startOf, cell: (of) => <Text label="Address" value={textOf(startOf(of))} refuse={addressFault} edits={(typed) => typedMove([refOf(of)], typed)} /> },
    { name: "Type", by: ({ type }) => type.model, cell: ({ type }) => <span title={type.model}>{type.model}</span> },
    { name: "Mode", wide: "17%", by: ({ mode }) => mode, cell: (of) => <Mode of={of} /> },
    { name: "Ch", wide: "3rem", by: ({ channels }) => channels, hides: 2, cell: ({ channels }) => channels },
    { name: "Groups", wide: "14%", by: ({ id }) => props.groupsOf(id), cell: ({ id }) => <span title={props.groupsOf(id)}>{props.groupsOf(id)}</span> },
    { name: "Output", wide: "8rem", by: outputs, hides: 1, cell: (of) => <Output universe={universeOf(startOf(of))} /> },
  ];
  return (
    <div class="w-list" onPointerDown={({ target }) => { if (!target.closest("tr")) choose(ADDRESS, undefined); }}>
      <Table label="Fixtures" selects="Fixture" columns={COLUMNS} rows={props.found} sorted="Address" none="No fixture" />
    </div>
  );
}

/** Each universe with its fixtures at their channels. A drag moves the selected fixtures. A press beside each one selects nothing, and new fixtures go to this channel. */
function Universes(props: { ghost: Accessor<Ghost<number> | undefined>; found: readonly Fixture[] }) {
  const { all, choose, chosen: chosenSpot, get, hold, live, offer, planned, reach, selected } = useFabric();
  const { ghost } = props;
  let list: HTMLDivElement | undefined;
  /** What he holds, else where Add would put the selected type. */
  const shown = createMemo(() => ghost() ?? planned());
  const items = createMemo(() => shown()?.items);
  const shapesOf = (of: Items): Shape[] => {
    if ("new" in of) return [{ name: of.new.model, runs: [{ start: 0, count: of.new.channels }], from: 0 }];
    const from = lowest(of.refs, get);
    return of.refs.flatMap((ref) => { const fixture = get(ref); return fixture ? [{ name: fixture.name, runs: fixture.runs, from }] : []; });
  };
  // A move of the mouse changes only the place of each ghost.
  const shapes = createMemo(() => { const of = items(); return of ? shapesOf(of) : []; });
  /** The fixtures that he moves now. */
  const moved = createMemo(() => { const now = ghost(); return now && now.why === undefined && "refs" in now.items ? now.items : undefined; });
  const chosen = createMemo(() => new Set(selected("Fixture").map(({ id }) => id)));
  /** The fixtures of each universe. */
  const places = createMemo(() => {
    const found = new Map<number, Set<Fixture>>();
    for (const fixture of all("Fixture")) {
      for (const { start, count } of fixture.runs) {
        for (let universe = universeOf(start); (universe - 1) * UNIVERSE < start + count; universe++) found.set(universe, (found.get(universe) ?? new Set()).add(fixture));
      }
    }
    return found;
  });
  /** By their addresses. */
  const row = () => [...all("Fixture")].sort((a, b) => startOf(a) - startOf(b)).map(({ id }) => ({ kind: "Fixture" as const, id }));
  offer({ kind: "Fixture", element: () => list, row });
  const isFound = createMemo(() => new Set(props.found.map(({ id }) => id)));

  const down = (event: PointerEvent) => {
    const id = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]")?.dataset.fixture;
    const grabbed = channelAt(event.clientX, event.clientY);
    if (id && grabbed !== undefined) {
      hold({ kind: "Fixture", id: Number(id) }, event, { row: row(), grabbed });
    } else if (event.button === 0) choose(ADDRESS, grabbed);
  };

  const Block = (props: { fixture: Fixture; universe: number }) => {
    const { fixture, universe } = props;
    const pieces = createMemo(() => piecesOf(fixture.runs, universe));
    /** The name is in the longest part. */
    const named = createMemo(() => pieces().reduce((best, piece, at, { [best]: before }) => (piece.channels > (before?.channels ?? 0) ? at : best), 0));
    const label = () => `${fixture.name}, ${textOf(startOf(fixture))}, ${fixture.channels} ${fixture.channels === 1 ? "channel" : "channels"}`;
    return (
      <Index each={pieces()}>
        {(piece, at) => (
          <div
            class="w-block"
            role={piece().first ? "option" : "presentation"}
            aria-label={piece().first ? label() : undefined}
            aria-selected={piece().first ? chosen().has(fixture.id) : undefined}
            tabindex={piece().first ? -1 : undefined}
            onFocus={() => reach({ kind: "Fixture", id: fixture.id })}
            title={label()}
            data-fixture={fixture.id}
            data-form={fixture.form}
            data-selected={chosen().has(fixture.id) ? "" : undefined}
            data-apart={isFound().has(fixture.id) ? undefined : ""}
            data-held={moved()?.refs.some(({ id }) => id === fixture.id) ? "" : undefined}
            style={placeOf(piece())}
          >
            <Show when={at === named()}><span>{fixture.name}</span></Show>
          </div>
        )}
      </Index>
    );
  };

  const Ghost = (props: { shape: Shape; universe: number }) => {
    const { shape, universe } = props;
    const pieces = createMemo(() => { const now = shown(); return now ? piecesOf(shape.runs, universe, now.at - shape.from) : []; });
    const isHeld = (piece: Piece) => piece.first && ghost() !== undefined;
    return (
      <Index each={pieces()}>
        {(piece) => (
          <div class="w-ghost" role={isHeld(piece()) ? "note" : "presentation"} aria-label={isHeld(piece()) ? shape.name : undefined} data-planned={ghost() ? undefined : ""} data-refused={ghost()?.why === undefined ? undefined : ""} data-end={piece().column > LINE / 2 ? "" : undefined} style={placeOf(piece())}>
            <Show when={piece().first && ghost()?.why}>{(why) => <b>{why()}</b>}</Show>
          </div>
        )}
      </Index>
    );
  };

  const Universe = (props: { number: number }) => {
    const { number } = props;
    const fixtures = createMemo(() => [...(places().get(number) ?? [])], [], { equals: (was, now) => was.length === now.length && was.every((fixture, at) => fixture === now[at]) });
    const used = createMemo(() => fixtures().flatMap(({ runs }) => piecesOf(runs, number)).reduce((sum, { channels }) => sum + channels, 0));
    /** The channel that he pressed, while no ghost shows where a new fixture goes. */
    const mark = createMemo(() => { const channel = chosenSpot(ADDRESS); return channel === undefined || shown() ? [] : piecesOf([{ start: channel, count: 1 }], number); });
    return (
      <div class="w-universe">
        <header>
          <b>{number}</b>
          <span>{used() === 0 ? "free" : `${used()} of ${UNIVERSE}`}</span>
          <Output universe={number} />
        </header>
        <div class="w-lines" aria-hidden="true">
          <For each={Array.from({ length: LINES }, (_, line) => line * LINE + 1)}>{(address) => <span>{address}</span>}</For>
        </div>
        <div class="w-channels" role="group" aria-label={`Universe ${number}`} data-universe={number}>
          <For each={fixtures()}>{(fixture) => <Block fixture={fixture} universe={number} />}</For>
          <For each={mark()}>{(piece) => <i class="w-mark" style={placeOf(piece)} />}</For>
          <For each={shapes()}>{(shape) => <Ghost shape={shape} universe={number} />}</For>
        </div>
      </div>
    );
  };

  return (
    <div class="w-map" role="listbox" aria-label="Fixtures" aria-multiselectable="true" ref={(element) => { list = element; }} onPointerDown={down}>
      <Index each={Array.from({ length: live().universes })}>{(_, at) => <Universe number={at + 1} />}</Index>
    </div>
  );
}
