import { createEffect, createMemo, For, Index, on, Show } from "solid-js";
import type { ChannelRun } from "../engine-api";
import { ADDRESS, lowest, startOf, textOf, UNIVERSE, universeOf } from "../fabric/address";
import { useFabric } from "../fabric/store";
import type { Items, Things } from "../fabric/things";
import { View } from "../fabric/View";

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

/** Each universe with its fixtures at their channels. A drag moves the selected fixtures. A press beside each one selects nothing, and new fixtures go to this channel. */
export function DmxMap() {
  const { all, choose, chosen: chosenSpot, get, hold, live, planned, reach, selected, target } = useFabric();
  let list: HTMLDivElement | undefined;
  const ghost = target<number>({
    place: ADDRESS,
    element: () => list,
    spotAt: (x, y, { items, grabbed }) => {
      const channel = channelAt(x, y);
      if (channel === undefined || grabbed === undefined || "new" in items) return channel;
      return Math.max(0, channel - grabbed + lowest(items.refs, get));
    },
  });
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
  const reading = () => {
    const now = ghost();
    const count = all("Fixture").length;
    return now ? textOf(now.at) : `${count} ${count === 1 ? "fixture" : "fixtures"}`;
  };

  // After Add and Move the fixtures can be out of view.
  createEffect(on(() => selected("Fixture").map(({ id }) => { const fixture = get({ kind: "Fixture", id }); return fixture && `${id} ${startOf(fixture)}`; }).join(), () => {
    const view = list!.parentElement!.getBoundingClientRect();
    const blocks = [...list!.querySelectorAll('[aria-selected="true"]')];
    if (!blocks.some((block) => { const { top, bottom } = block.getBoundingClientRect(); return bottom > view.top && top < view.bottom; })) blocks[0]?.scrollIntoView({ block: "nearest" });
  }));

  const down = (event: PointerEvent) => {
    const id = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]")?.dataset.fixture;
    const grabbed = channelAt(event.clientX, event.clientY);
    if (id && grabbed !== undefined) {
      const row = [...all("Fixture")].sort((a, b) => startOf(a) - startOf(b)).map((fixture) => ({ kind: "Fixture" as const, id: fixture.id }));
      hold({ kind: "Fixture", id: Number(id) }, event, { row, grabbed });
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
    const outputs = () => all("Output").filter(({ universes }) => universes.includes(number));
    /** The channel that he pressed, while no ghost shows where a new fixture goes. */
    const mark = createMemo(() => { const channel = chosenSpot(ADDRESS); return channel === undefined || shown() ? [] : piecesOf([{ start: channel, count: 1 }], number); });
    return (
      <div class="w-universe">
        <header>
          <b>{number}</b>
          <span>{used() === 0 ? "free" : `${used()} of ${UNIVERSE}`}</span>
          <span data-output={outputs().length === 0 ? "none" : outputs().every(({ works }) => works) ? "works" : "fault"}>{outputs().map(({ name }) => name).join(", ") || "no output"}</span>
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
    <View name="DMX map" reading={reading()}>
      <div class="w-map" role="listbox" aria-label="Fixtures" aria-multiselectable="true" ref={(element) => { list = element; }} onPointerDown={down}>
        <Index each={Array.from({ length: live().universes })}>{(_, at) => <Universe number={at + 1} />}</Index>
      </div>
    </View>
  );
}
