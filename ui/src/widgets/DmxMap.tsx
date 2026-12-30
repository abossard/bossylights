import { createMemo, For, Index, Show } from "solid-js";
import type { ChannelRun } from "../engine-api";
import { useFabric } from "../fabric/store";
import type { Ref, Things } from "../fabric/things";
import { View } from "../fabric/View";

type Fixture = Things["Fixture"];

// A channel is a number over all universes, counted from 0.
const UNIVERSE = 512;
const LINE = 64;
const LINES = UNIVERSE / LINE;

const addressOf = (channel: number) => ({ universe: Math.floor(channel / UNIVERSE) + 1, address: (channel % UNIVERSE) + 1 });
const textOf = (channel: number) => Object.values(addressOf(channel)).join("/");
/** The first channel of a fixture. */
const startOf = ({ runs }: Fixture) => runs[0]?.start ?? 0;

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

/** Each universe with its fixtures at their channels. A drag moves the selected fixtures, and a press beside each one selects nothing. */
export function DmxMap() {
  const { all, get, hold, live, select, selected, target } = useFabric();
  let list: HTMLDivElement | undefined;
  /** The lowest channel of the held fixtures. */
  const lowest = (things: readonly Ref[]) => Math.min(...things.map(({ id }) => startOf(get({ kind: "Fixture", id })!)));
  const ghost = target<number>({
    name: "DMX map",
    takes: "Fixture",
    element: () => list,
    spotAt: (x, y, { things, grabbed }) => {
      const channel = channelAt(x, y);
      if (channel === undefined || grabbed === undefined) return channel;
      return Math.max(0, channel - grabbed + lowest(things));
    },
    edits: (fixtures, spot) => (spot === lowest(fixtures) ? [] : [{ Do: { Move: { fixtures, at: addressOf(spot) } } }]),
  });
  const chosen = createMemo(() => new Set(selected("Fixture").map(({ id }) => id)));
  /** The fixtures of each universe. */
  const places = createMemo(() => {
    const found = new Map<number, Set<Fixture>>();
    for (const fixture of all("Fixture")) {
      for (const { start, count } of fixture.runs) {
        for (let { universe } = addressOf(start); (universe - 1) * UNIVERSE < start + count; universe++) found.set(universe, (found.get(universe) ?? new Set()).add(fixture));
      }
    }
    return found;
  });
  const reading = () => {
    const now = ghost();
    const count = all("Fixture").length;
    return now ? textOf(now.spot) : `${count} ${count === 1 ? "fixture" : "fixtures"}`;
  };

  const down = (event: PointerEvent) => {
    const id = event.target instanceof Element && event.target.closest<HTMLElement>("[data-fixture]")?.dataset.fixture;
    const grabbed = channelAt(event.clientX, event.clientY);
    if (id && grabbed !== undefined) {
      const row = [...all("Fixture")].sort((a, b) => startOf(a) - startOf(b)).map((fixture) => ({ kind: "Fixture" as const, id: fixture.id }));
      hold({ kind: "Fixture", id: Number(id) }, event, { row, grabbed });
    } else if (event.button === 0) select("Fixture", []);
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
            title={label()}
            data-fixture={fixture.id}
            data-form={fixture.form}
            data-selected={chosen().has(fixture.id) ? "" : undefined}
            data-held={chosen().has(fixture.id) && ghost() && ghost()?.why === undefined ? "" : undefined}
            style={placeOf(piece())}
          >
            <Show when={at === named()}><span>{fixture.name}</span></Show>
          </div>
        )}
      </Index>
    );
  };

  const Ghost = (props: { fixture: Fixture; universe: number }) => {
    const pieces = createMemo(() => {
      const now = ghost();
      return now ? piecesOf(props.fixture.runs, props.universe, now.spot - lowest(now.things)) : [];
    });
    return (
      <Index each={pieces()}>
        {(piece) => (
          <div class="w-ghost" role={piece().first ? "note" : "presentation"} aria-label={piece().first ? props.fixture.name : undefined} data-refused={ghost()?.why === undefined ? undefined : ""} data-end={piece().column > LINE / 2 ? "" : undefined} style={placeOf(piece())}>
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
    const held = createMemo(() => ghost()?.things.map(({ id }) => get({ kind: "Fixture", id })).filter((fixture) => fixture !== undefined));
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
          <For each={held()}>{(fixture) => <Ghost fixture={fixture} universe={number} />}</For>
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
