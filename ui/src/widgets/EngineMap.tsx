import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { createEngineDesk } from "../fabric/engine";
import { ABOUT, drawnWay, isFlat, MAP_PARTS, nextPart, PLACES, WAY_LIST, WAYS, waysOfPress, ZONES, type MapPart, type Place, type WayId } from "../fabric/engine-map";
import { useFabric } from "../fabric/store";
import { View } from "../fabric/View";
import { PartDetails, PressWay } from "./EngineDetails";

const boxOf = ([left, top, width, height]: Place) => ({ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` });
/** The ways where the light goes out. */
const LIVE: ReadonlySet<WayId> = new Set(["output>devices", "stage"]);
const BEAMS = ["M22 44 4 262H58z", "M60 44 30 262H90z", "M98 44 62 262H116z"];
const LAMPS = [22, 60, 98];
/** The time that a press needs to run through the picture. */
const RUN_MS = 1500;
/** Where the picture has room for the names of so many outputs. */
const MOST_OUTPUTS = 4;

/** The light of each third of the fixtures, as it goes to the stage. */
function createBeams() {
  const { bodies, lights } = useFabric().light();
  return createMemo(() => {
    const all = bodies().flatMap(({ fixture }) => { const now = lights().get(fixture); return now ? [now] : []; });
    const third = Math.ceil(all.length / BEAMS.length);
    return BEAMS.map((_, at) => {
      const mine = all.slice(at * third, (at + 1) * third);
      const sum = [0, 0, 0];
      for (const { pixels } of mine) for (let pixel = 0; pixel < pixels.length; pixel += 4) for (let colour = 0; colour < 3; colour++) sum[colour]! += pixels[pixel + colour]!;
      const top = Math.max(...sum);
      const power = Math.max(0, ...mine.map(({ percent }) => (percent ?? 0) / 100));
      return top === 0 ? "transparent" : `rgb(${sum.map((each) => Math.round((each / top) * 255)).join(" ")} / ${power})`;
    });
  }, [], { equals: (was, now) => was.join() === now.join() });
}

/** Each part of the desk with what it does now, and the ways between them. A press on a part shows its numbers in Engine details. A press of the operator runs through the picture to the light. */
export function EngineMap() {
  const { io, isOpen, part } = useFabric();
  const engine = part(createEngineDesk);
  engine.look();
  const beams = createBeams();
  const [size, setSize] = createSignal<readonly [width: number, height: number]>([0, 0]);
  const [runs, setRuns] = createSignal<readonly { id: number; ways: WayId[] }[]>([]);
  let picture: HTMLDivElement | undefined;
  onMount(() => {
    const watch = new ResizeObserver(() => setSize([picture!.clientWidth, picture!.clientHeight]));
    watch.observe(picture!);
    onCleanup(() => watch.disconnect());
  });
  const timers = new Set<ReturnType<typeof setTimeout>>();
  onCleanup(() => timers.forEach(clearTimeout));
  createEffect(on(() => engine.last()?.press.at, (id, before) => {
    if (id === undefined || before === undefined || id === before) return;
    const run = { id, ways: waysOfPress(engine.last()!.press.from) };
    setRuns((list) => [...list.slice(-2), run]);
    const timer = setTimeout(() => { timers.delete(timer); setRuns((list) => list.filter((each) => each !== run)); }, RUN_MS);
    timers.add(timer);
  }));
  const outputs = createMemo(() => io.outputs().filter(({ universes }) => universes.length > 0));
  const isLive = () => engine.ready() && outputs().some(({ lamp }) => lamp === "ok");
  const flowOf = (way: WayId) => (LIVE.has(way) ? (engine.stateOf("devices").lamp === "danger" ? "fault" : isLive() ? "live" : "off") : undefined);
  const drawn = (way: WayId) => drawnWay(WAYS[way], ...size());
  const press = (at: MapPart) => (engine.selected() === at ? engine.leave() : engine.show(at));
  const key = (at: MapPart, event: KeyboardEvent) => {
    const next = nextPart(at, event.key);
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    picture!.querySelector<HTMLButtonElement>(`[data-part="${next}"]`)?.focus();
  };
  const reading = () => { const { length } = engine.faults(); return length === 0 ? "" : `${length} ${length === 1 ? "fault" : "faults"}`; };
  const lost = () => engine.answer()?.lost ?? 0;
  return (
    <View name="Engine map" reading={reading()} tools={<small class="e-note">{!engine.ready() ? "The engine is not connected. These are the last numbers" : lost() > 0 ? `Log entries lost: ${lost()}` : ""}</small>}>
      <div class="e-map" data-old={engine.ready() ? undefined : ""}>
        <div class="e-picture" ref={(element) => { picture = element; }}>
          <For each={ZONES}>{([name, place]) => <div class="e-zone" style={boxOf(place)}><span>{name}</span></div>}</For>
          <svg class="e-ways" viewBox={`0 0 ${size()[0] || 1} ${size()[1] || 1}`} aria-hidden="true">
            <For each={WAY_LIST}>{([way]) => <g data-flow={flowOf(way)}><path d={drawn(way).line} /><path class="e-arrow" d={drawn(way).head} /></g>}</For>
            <For each={runs()}>{({ ways }) => <For each={ways}>{(way, at) => <path class="e-run" pathLength="1" style={{ "--at": at() }} d={drawn(way).line} />}</For>}</For>
          </svg>
          <div class="e-light" style={boxOf(PLACES.stage)}>
            <svg viewBox="0 0 120 266" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
              <For each={BEAMS}>{(beam, at) => <path d={beam} fill={beams()[at()]} />}</For>
              <path class="e-truss" d="M4 12H116M4 26H116M4 12 18 26 32 12 46 26 60 12 74 26 88 12 102 26 116 12M2 262H118" />
              <For each={LAMPS}>{(x) => <path class="e-lamp" d={`M${x - 6} 26h12v8l3 12h-18l3-12z`} />}</For>
            </svg>
            <b>DMX output</b>
          </div>
          <For each={MAP_PARTS}>
            {(at) => {
              const says = createMemo(() => engine.says(at));
              const state = createMemo(() => engine.stateOf(at));
              const isWrong = () => state().lamp === "danger" || state().lamp === "warn";
              return (
                <button type="button" class="e-part" data-choice data-part={at} data-lamp={state().lamp} aria-pressed={engine.part() === at} aria-label={`${ABOUT[at].name}: ${state().words}`} style={boxOf(PLACES[at])} onClick={() => press(at)} onKeyDown={(event) => key(at, event)}>
                  <b>{ABOUT[at].name}</b>
                  <Show when={at === "devices" && outputs().length > 0} fallback={<strong>{says().main}<small>{says().unit}</small></strong>}>
                    <span class="e-outputs">
                      <For each={outputs().slice(0, MOST_OUTPUTS)}>{(output) => <i data-lamp={output.lamp}><span>{output.name}</span><strong>{engine.framesOf(output.number) ?? "–"}</strong></i>}</For>
                      <small>{outputs().length > MOST_OUTPUTS ? `${outputs().length - MOST_OUTPUTS} more` : "frames in the last second"}</small>
                    </span>
                  </Show>
                  <span class="e-more">{isWrong() ? state().words : says().more}</span>
                </button>
              );
            }}
          </For>
          <For each={WAY_LIST}>{([, way]) => <Show when={way.at}>{(at) => <span class="e-word" data-flat={isFlat(way) ? "" : undefined} style={{ left: `${at()[0]}%`, top: `${at()[1]}%` }}>{way.word}</span>}</Show>}</For>
        </div>
        <PressWay />
        <Show when={!isOpen("engineDetails") && engine.selected() !== undefined}>
          <div class="e-beside"><button type="button" onClick={engine.leave}>Close</button><PartDetails /></div>
        </Show>
      </div>
    </View>
  );
}
