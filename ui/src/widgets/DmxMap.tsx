import { createEffect, createMemo, createSignal, For, Index, on, Show, type Accessor } from "solid-js";
import type { ChannelRun } from "../engine-api";
import { ADDRESS, lowest, startOf, typedMove } from "../fabric/address";
import { addressFault, channelOf, textOf, UNIVERSE, universeOf } from "../fabric/channels";
import type { Ghost } from "../fabric/hand";
import { isSame } from "../fabric/library";
import { numberFault, numbersFrom } from "../fabric/numbers";
import { useFabric, type Fabric } from "../fabric/store";
import { Table, type Column } from "../fabric/Table";
import { refsOf, type Edit, type Items, type Ref, type Things } from "../fabric/things";
import { createWaiting } from "../fabric/waiting";
import { View } from "../fabric/View";
import { Button, Field, HiddenSelected, InPlace, named, Picker } from "../kit/index";
import { counted } from "../counted.ts";

type Fixture = Things["Fixture"];

/** The channels in a line of the map, for each of its sizes. */
const SIZES = { S: 512, M: 64, L: 32 } as const;
type Size = keyof typeof SIZES;

/** A part of a fixture in 1 line of a universe. `first`: it has the first channel of the fixture. */
interface Piece {
  line: number;
  column: number;
  channels: number;
  first: boolean;
}

/** The parts of the channels `runs` in the lines of a universe. `by`: how far they are from their place. */
function piecesOf(runs: readonly ChannelRun[], universe: number, wide: number, by = 0): Piece[] {
  const from = (universe - 1) * UNIVERSE;
  return runs.flatMap(({ start, count }, run) => {
    const pieces: Piece[] = [];
    const end = Math.min(start + by + count, from + UNIVERSE);
    for (let at = Math.max(start + by, from); at < end; ) {
      const next = Math.min(end, at - (at % wide) + wide);
      pieces.push({ line: Math.floor((at - from) / wide), column: at % wide, channels: next - at, first: run === 0 && at === start + by });
      at = next;
    }
    return pieces;
  });
}

const placeIn = (wide: number) => ({ line, column, channels }: Piece) => ({
  left: `${(column / wide) * 100}%`,
  width: `${(channels / wide) * 100}%`,
  top: `${((line * wide) / UNIVERSE) * 100}%`,
  height: `${(wide / UNIVERSE) * 100}%`,
});

/** The channel at a place of the window. */
function channelAt(x: number, y: number, wide: number): number | undefined {
  const area = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-universe]");
  if (!area) return undefined;
  const { left, top, width, height } = area.getBoundingClientRect();
  const cell = (part: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor(part * count)));
  return (Number(area.dataset.universe) - 1) * UNIVERSE + cell((y - top) / height, UNIVERSE / wide) * wide + cell((x - left) / width, wide);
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
  return { outputs, names: outputs.map(({ name }) => name).join(", ") || "no output", state: outputs.length === 0 ? "none" : outputs.every(({ works }) => works) ? "works" : "fault" };
}
function Output(props: { universe: number }) {
  const { all } = useFabric();
  const output = createMemo(() => outputOf(props.universe, all));
  return (
    <span class="w-output" data-output={output().state} title={output().names}>
      <For each={output().outputs} fallback={output().names}>{({ parts: [to, address, port] }) => <><span>{to}</span><Show when={address}><span class="w-address">{address}<Show when={port}><wbr /><span>{port}</span></Show></span></Show></>}</For>
    </span>
  );
}

const VIEWS = ["Map", "List"] as const;

/** Whether the rig shows as the map or as the list. The switch over the rig and the action of the line change it. */
export function createRigView() {
  const [view, setView] = createSignal<(typeof VIEWS)[number]>("Map");
  return { view, setView };
}

/** The other view. The frame goes to the selected fixture, and in the list with none to the first one. */
export function turnRig({ part }: Fabric) {
  const { view, setView } = part(createRigView);
  setView(view() === "Map" ? "List" : "Map");
  queueMicrotask(() => { const rig = document.querySelector(".w-rig-view"); (rig?.querySelector<HTMLElement>('[aria-selected="true"]') ?? rig?.querySelector<HTMLElement>("tbody tr[tabindex]"))?.focus(); });
}

/** The rig: each universe with its fixtures at their channels, or a list of the fixtures. The filter finds a part of a number, a name, a type, a group or an address, and "new" finds the fixtures that need new settings. */
export function DmxMap() {
  const { all, get, part, selected, target } = useFabric();
  const { of: waiting } = part(createWaiting);
  /** The word of the filter for the fixtures that need new settings on the rig. */
  const NEW = "new";
  const waitingCount = createMemo(() => all("Fixture").filter(({ id }) => waiting(id)).length);
  let body: HTMLDivElement | undefined;
  const { view, setView } = part(createRigView);
  const [size, setSize] = createSignal<Size>("M");
  const [text, setText] = createSignal("");
  /** The channel under the mouse. */
  const [hovered, setHovered] = createSignal<number>();
  const groupsOf = (id: number) => all("Group").filter(({ fixtures }) => fixtures.includes(id)).map(({ name }) => name).join(", ");
  const found = createMemo(() => {
    const part = text().trim().toLowerCase();
    return part === "" ? all("Fixture") : all("Fixture").filter((fixture) => [String(fixture.number), fixture.name, fixture.type.model, groupsOf(fixture.id), textOf(startOf(fixture)), waiting(fixture.id) ? NEW : ""].some((word) => word.toLowerCase().includes(part)));
  });
  const isFound = createMemo(() => new Set(found().map(({ id }) => id)));
  const ghost = target<number>({
    place: ADDRESS,
    element: () => body,
    spotAt: (x, y, { items, grabbed }) => {
      const channel = channelAt(x, y, SIZES[size()]);
      if (channel === undefined || grabbed === undefined || !("refs" in items)) return channel;
      return Math.max(0, channel - grabbed + lowest(items.refs, get));
    },
  });
  const reading = () => {
    const at = ghost()?.at ?? hovered();
    const count = all("Fixture").length;
    return at !== undefined ? textOf(at) : `${text().trim() === "" ? "" : `${found().length} of `}${counted(count, "fixture")}`;
  };

  // After Add, Move and a new view the selected fixtures can be out of view.
  createEffect(on(() => `${view()} ${size()} ${selected("Fixture").map((ref) => { const fixture = get(ref); return fixture && `${ref.id} ${startOf(fixture)}`; }).join()}`, () => {
    const place = body!.parentElement!.getBoundingClientRect();
    const things = [...body!.querySelectorAll('[aria-selected="true"]')];
    if (!things.some((thing) => { const { top, bottom } = thing.getBoundingClientRect(); return bottom > place.top && top < place.bottom; })) things[0]?.scrollIntoView({ block: "nearest" });
  }));

  return (
    <View name="DMX map" reading={reading()} tools={
      <>
        <Show when={waitingCount() > 0}><Button kind="toggle" label={`${waitingCount()} ${waitingCount() === 1 ? "needs" : "need"} new settings`} state={text() === NEW ? "on" : "off"} onPress={() => setText(text() === NEW ? "" : NEW)} /></Show>
        <Field kind="search" label="Filter the rig" placeholder="Filter" value={text()} onText={setText} />
        <Show when={view() === "Map"}><Picker kind="segments" label="Size" options={named(Object.keys(SIZES))} picked={size()} onPick={(name) => setSize(name as Size)} /></Show>
        <Picker kind="segments" label="View" options={named(VIEWS)} picked={view()} onPick={(name) => { setHovered(undefined); setView(name as (typeof VIEWS)[number]); }} />
      </>
    }>
      <div class="w-rig-view" ref={(element) => { body = element; }}>
        <Show when={view() === "List"}><HiddenSelected search={text()} selected={selected("Fixture").map(({ id }) => id)} shows={(id) => isFound().has(id)} onClear={() => setText("")} /></Show>
        <Show when={view() === "Map"} fallback={<FixtureList found={found()} groupsOf={groupsOf} />}>
          <Universes ghost={ghost} found={found()} size={size()} onHover={setHovered} />
        </Show>
      </div>
    </View>
  );
}

/** The fixtures as rows. A double press opens a name or an address. */
function FixtureList(props: { found: readonly Fixture[]; groupsOf: (id: number) => string }) {
  const { all, change, choose, modes, part, say, selected, setMode } = useFabric();
  const { of: waiting, wasAt } = part(createWaiting);
  const refOf = ({ id }: Fixture): Ref<"Fixture"> => ({ kind: "Fixture", id });
  /** A change in the row of a selected fixture is for all selected fixtures. */
  const withRow = (of: Fixture) => { const refs = selected("Fixture"); return refs.some(({ id }) => id === of.id) ? refs : [refOf(of)]; };
  const Text = (props: { label: string; value: string; refuse?: (text: string) => string | undefined; edits: (text: string) => Edit[] }) =>
    <InPlace label={props.label} value={props.value} refuse={props.refuse} onText={async (typed) => (await change(props.edits(typed))).why} onRefused={say} />;
  const Mode = (props: { of: Fixture }) => {
    const { of } = props;
    const names = createMemo(() => (modes(of.type) ?? []).map(({ name }) => name));
    /** Those of its type that do not have the mode. */
    const pick = (mode: string) => {
      const refs = all("Fixture").filter((each) => isSame(each.type, of.type) && each.mode !== mode && withRow(of).some(({ id }) => id === each.id)).map(refOf);
      if (refs.length > 0) void setMode(refs, of.type, mode);
    };
    return <Show when={names().length > 1} fallback={of.mode}><Picker kind="list" label={`Mode of ${of.name}`} options={named(names())} picked={of.mode} onPick={pick} /></Show>;
  };
  const outputs = (fixture: Fixture) => outputOf(universeOf(startOf(fixture)), all).names;
  const COLUMNS: readonly Column<Fixture>[] = [
    { name: "No.", wide: "3rem", by: ({ number }) => number, cell: (of) => <Text label="Number" value={String(of.number)} refuse={(typed) => numberFault(typed, all("Fixture"), 1, [of.id])} edits={(typed) => numbersFrom([refOf(of)], typed)} /> },
    { name: "Name", wide: "22%", by: ({ name }) => name, cell: (of) => <span class="w-name" data-names data-form={of.form}><i /><Text label="Name" value={of.name} edits={(name) => [{ Do: { Rename: { fixtures: withRow(of), name } } }]} /></span> },
    { name: "Address", wide: "5.25rem", by: startOf, cell: (of) => <><span data-waits={waiting(of.id) ? "" : undefined}><Text label="Address" value={textOf(startOf(of))} refuse={(typed) => addressFault(typed, universeOf(startOf(of)))} edits={(typed) => typedMove([refOf(of)], typed, universeOf(startOf(of)))} /></span><Show when={wasAt(of.id)}>{(was) => <small class="w-was">was {was()}</small>}</Show></> },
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
function Universes(props: { ghost: Accessor<Ghost<number> | undefined>; found: readonly Fixture[]; size: Size; onHover: (channel: number | undefined) => void }) {
  const { all, choose, chosen: chosenSpot, get, hold, live, offer, part, planned, reach, select, selected, subject } = useFabric();
  const { of: waiting, wasAt } = part(createWaiting);
  const waits = (fixture: number) => waiting(fixture) !== undefined;
  const { ghost } = props;
  const wide = () => SIZES[props.size];
  const placeOf = (piece: Piece) => placeIn(wide())(piece);
  let list: HTMLDivElement | undefined;
  /** What he holds, else where Add would put the selected type. */
  const shown = createMemo(() => ghost() ?? planned());
  const items = createMemo(() => shown()?.items);
  const shapesOf = (of: Items): Shape[] => {
    if ("new" in of) return [{ name: of.new.name, runs: [{ start: 0, count: of.new.channels }], from: 0 }];
    const fixtures = refsOf(of)!.flatMap((ref) => get(ref) ?? []);
    if ("copies" in of) return fixtures.sort((a, b) => startOf(a) - startOf(b)).map((fixture) => ({ name: fixture.name, runs: fixture.runs, from: startOf(fixture) }));
    const from = lowest(of.refs, get);
    return fixtures.map(({ name, runs }) => ({ name, runs, from }));
  };
  // A move of the mouse changes only the place of each ghost.
  const shapes = createMemo(() => {
    const now = shown();
    const each = items() ? shapesOf(items()!) : [];
    // Each new fixture has its own place, one round of copies after the other.
    return now?.more ? [now.at, ...now.more].map((at, nth): Shape => { const shape = each[nth % each.length]!; return { ...shape, from: shape.from + now.at - at }; }) : each;
  }, [], { equals: (was, now) => JSON.stringify(was) === JSON.stringify(now) });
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
  const isFound = createMemo(() => new Set(props.found.map(({ id }) => id)));
  offer({ kind: "Fixture", element: () => list, row: () => row().filter(({ id }) => isFound().has(id)) });

  const down = (event: PointerEvent) => {
    const id = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]")?.dataset.fixture;
    const grabbed = channelAt(event.clientX, event.clientY, wide());
    if (id && grabbed !== undefined) {
      hold({ kind: "Fixture", id: Number(id) }, event, { row: row(), grabbed });
    } else if (event.button === 0) choose(ADDRESS, grabbed);
  };

  const Block = (props: { fixture: Fixture; universe: number }) => {
    const { fixture, universe } = props;
    const pieces = createMemo(() => piecesOf(fixture.runs, universe, wide()));
    /** The name is in the longest part. */
    const named = createMemo(() => pieces().reduce((best, piece, at, { [best]: before }) => (piece.channels > (before?.channels ?? 0) ? at : best), 0));
    const label = () => `${fixture.name}, ${textOf(startOf(fixture))}, ${counted(fixture.channels, "channel")}`;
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
            title={wasAt(fixture.id) === undefined ? label() : `${label()}, was ${wasAt(fixture.id)}`}
            data-fixture={fixture.id}
            data-form={fixture.form}
            data-selected={chosen().has(fixture.id) ? "" : undefined}
            data-waits={waits(fixture.id) ? "" : undefined}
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
    const pieces = createMemo(() => { const now = shown(); return now ? piecesOf(shape.runs, universe, wide(), now.at - shape.from) : []; });
    const isHeld = (piece: Piece) => piece.first && ghost() !== undefined;
    return (
      <Index each={pieces()}>
        {(piece) => (
          <div class="w-ghost" role={isHeld(piece()) ? "note" : "presentation"} aria-label={isHeld(piece()) ? shape.name : undefined} data-planned={ghost() ? undefined : ""} data-refused={ghost()?.why === undefined ? undefined : ""} data-end={piece().column > wide() / 2 ? "" : undefined} style={placeOf(piece())}>
            <Show when={piece().first && ghost()?.why}>{(why) => <b>{why()}</b>}</Show>
          </div>
        )}
      </Index>
    );
  };

  const Universe = (props: { number: number }) => {
    const { number } = props;
    const fixtures = createMemo(() => [...(places().get(number) ?? [])], [], { equals: (was, now) => was.length === now.length && was.every((fixture, at) => fixture === now[at]) });
    const used = createMemo(() => fixtures().flatMap(({ runs }) => piecesOf(runs, number, wide())).reduce((sum, { channels }) => sum + channels, 0));
    /** The channel that he pressed, while no ghost shows where a new fixture goes. */
    const mark = createMemo(() => { const channel = chosenSpot(ADDRESS); return channel === undefined || shown() ? [] : piecesOf([{ start: channel, count: 1 }], number, wide()); });
    /** With a type of the library, new fixtures go to its first free channel. Else its fixtures are selected. */
    const press = () => {
      if (subject() === "Type") choose(ADDRESS, channelOf({ universe: number, address: 1 }));
      else select("Fixture", fixtures().map(({ id }) => id));
    };
    return (
      <div class="w-universe">
        <header>
          <b data-mouse=""><Button label={String(number)} says={`Universe ${number}`} onPress={press} /></b>
          <span>{used() === 0 ? "free" : `${used()} of ${UNIVERSE}`}</span>
          <Output universe={number} />
        </header>
        <div class="w-lines" aria-hidden="true">
          <For each={Array.from({ length: UNIVERSE / wide() }, (_, line) => line * wide() + 1)}>{(address) => <span>{address}</span>}</For>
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
    <div class="w-map" role="listbox" aria-label="Fixtures" aria-multiselectable="true" data-size={props.size} ref={(element) => { list = element; }} onPointerDown={down} onPointerMove={({ clientX, clientY }) => props.onHover(channelAt(clientX, clientY, wide()))} onPointerLeave={() => props.onHover(undefined)}>
      <Index each={Array.from({ length: live().universes })}>{(_, at) => <Universe number={at + 1} />}</Index>
    </div>
  );
}
