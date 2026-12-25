import { createMemo, For, Index, type Resource, Show } from "solid-js";
import type { SongDetail, Waveform as Wave } from "./engine-api";
import type { Phase } from "./Phases";
import { type Bars, boxOf, type Scale } from "./time-scale";
import { place, TimelineRow } from "./TimelineRow";
import { colourOf, Drawing, type Sheet, STEMS } from "./Waveform";

type Strip = SongDetail["strips"][number];
type Event = SongDetail["events"][number];

/** The sources that have a strip, each in a row with its name. */
const SOURCES: Strip["from"][] = ["Analysis", "Musicky"];
const EVENT_WORDS: Record<Event["kind"], string> = { Entry: "Entry", Lift: "Lift", VocalIn: "Vocal in", VocalOut: "Vocal out" };

/** The fact Energy of a phase: the mean of its bars, in percent. None while the desk has no energy of its bars. */
export function energyFacts(detail: SongDetail | undefined, phase: Phase | undefined): [string, string][] {
  const bars = phase && detail?.energy.slice(phase.start_bar, phase.end_bar);
  return bars?.length ? [["Energy", `${Math.round(bars.reduce((all, each) => all + each, 0) / bars.length)} %`]] : [];
}

/** The words of the events, together for those at one time, in the order of the song. */
function wordsByStart(events: Event[]): { start: number; words: string[] }[] {
  const starts = [...new Set(events.map((event) => event.start))].sort((a, b) => a - b);
  return starts.map((start) => ({ start, words: events.filter((event) => event.start === start).map((event) => EVENT_WORDS[event.kind]) }));
}

/** The energy of each bar as a column from the foot of the row. */
const energyDrawing = (energy: number[], bars: Bars) => ({ context, height, x, paint }: Sheet) => {
  paint("--mute");
  energy.forEach((percent, bar) => {
    const [from, to] = [x(bars.first + bar * bars.every), x(bars.first + (bar + 1) * bars.every)];
    const high = Math.round((percent / 100) * height);
    context.fillRect(from, height - high, Math.max(1, to - from - 1), high);
  });
};

/** One lane for each stem, the first at the top. In each bar, a stem goes up from the foot of its lane by its level. The last bar ends with the song. */
const stemDrawing = (bars: Wave["bars"], length: number) => ({ context, height, x, paint }: Sheet) => {
  const lane = height / STEMS.length;
  STEMS.forEach((stem, at) => {
    paint(colourOf(stem));
    // 1 px between 2 lanes.
    const foot = Math.round((at + 1) * lane) - 1;
    const room = foot - Math.round(at * lane);
    bars.forEach((bar, place) => {
      const [from, to] = [x(bar.start), x(bars[place + 1]?.start ?? length)];
      const high = Math.round((bar.levels[at] / 255) * room);
      context.fillRect(from, foot - high, Math.max(1, to - from - 1), high);
    });
  });
};

/** The phases that one source says, on the time scale. */
function SourceStrip(props: { name: string; phases: Strip["phases"]; scale: Scale }) {
  return (
    <div role="img" class="timeline-source" aria-label={`${props.name}: ${props.phases.map((phase) => phase.label).join(", ") || "No phases"}`}>
      <Index each={props.phases}>
        {(phase) => <Show when={boxOf(props.scale, phase().start, phase().end)}>{(box) => <span class="timeline-part" data-word={phase().label} style={place(box())} />}</Show>}
      </Index>
    </div>
  );
}

/** The words of the events, each at its time. A word ends where the next one starts. */
function Events(props: { events: Event[]; scale: Scale }) {
  const groups = createMemo(() => wordsByStart(props.events));
  return (
    <Index each={groups()}>
      {(group, at) => (
        <Show when={group().start >= props.scale.from && boxOf(props.scale, group().start, groups()[at + 1]?.start ?? props.scale.to)}>
          {(box) => (
            <span class="timeline-event" style={place(box())}>
              <For each={group().words}>{(word) => <span>{word}</span>}</For>
            </span>
          )}
        </Show>
      )}
    </Index>
  );
}

interface Props {
  detail: Resource<SongDetail | undefined>;
  wave: Resource<Wave | undefined>;
  scale: Scale;
  /** The bars of the beat grid. `undefined` while the song has none. */
  bars: Bars | undefined;
  length: number;
  onPress: (x: number) => void;
  /** Gets the time in ms of each draw. */
  onDrawn: (ms: number) => void;
}

/** The rows of the Timeline with what each source says about the open song (PHASE-EDIT): the phases of the analysis and of Musicky, the events, the energy and the stems of each bar. */
export function DetailRows(props: Props) {
  return (
    <>
      <For each={SOURCES}>
        {(from) => (
          <TimelineRow tall name={from} onPress={props.onPress}>
            <SourceStrip name={from} phases={props.detail.latest?.strips.find((strip) => strip.from === from)?.phases ?? []} scale={props.scale} />
          </TimelineRow>
        )}
      </For>
      <TimelineRow tall name="Events" onPress={props.onPress}>
        <Events events={props.detail.latest?.events ?? []} scale={props.scale} />
      </TimelineRow>
      <TimelineRow tall name="Energy" onPress={props.onPress}>
        <Show when={props.bars}>
          {(bars) => (
            <Show when={props.detail.latest}>{(detail) => <Drawing name="Energy" scale={props.scale} draw={energyDrawing(detail().energy, bars())} onDrawn={props.onDrawn} />}</Show>
          )}
        </Show>
      </TimelineRow>
      <TimelineRow tall name="Stems" onPress={props.onPress}>
        <Show when={props.wave.latest}>{(wave) => <Drawing name="Stems" scale={props.scale} draw={stemDrawing(wave().bars, props.length)} onDrawn={props.onDrawn} />}</Show>
      </TimelineRow>
    </>
  );
}
