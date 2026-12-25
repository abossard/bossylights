import { createSignal, For, Index, Show } from "solid-js";
import { idOf } from "./enginePicture";
import { samePart, type Incident, type Part } from "./incidents";

/** The width of the names of the rows, the room at the right end and the height of a row, in px. `.engine-row` gets them from here. */
const NAMES = 118;
const END = 14;
const ROW = 21;

type Spot = { x: number; y: number; width: number };
const spotOf = ({ currentTarget, clientX, clientY }: PointerEvent & { currentTarget: HTMLElement }): Spot => {
  const { left, top, width } = currentTarget.getBoundingClientRect();
  return { x: clientX - left, y: clientY - top, width };
};

/**
 * The timeline of the view Engine: one row for each part with a finding, and a bar for each finding. A press or a drag on it holds the view at that time, and so do the arrow keys and Home.
 * A press on a name picks the part. End and Escape show the time of now again. While the pointer is over a row, a readout says what the part has at that time.
 */
export function EngineTimeline(props: {
  rows: Part[];
  /** The parts that have no row. */
  others: number;
  incidents: readonly Incident[];
  /** The time of the engine at the two ends, and the time that the view shows, in ms. */
  from: number;
  to: number;
  at: number;
  picked: Part | undefined;
  nameOf: (part: Part) => string;
  /** The time of the day, and the same with tenths of a second. */
  clock: (ms: number) => string;
  fine: (ms: number) => string;
  /** What a row says of its part at a time. */
  readoutOf: (part: Part, at: number) => { says: string; value: string };
  onPick: (part: Part) => void;
  /** Holds the view at the time `at`. A press on the row of a part names the part. */
  onHold: (at: number, part?: Part) => void;
  onLive: () => void;
}) {
  const share = (ms: number) => Math.min(1, Math.max(0, (ms - props.from) / (props.to - props.from)));
  const ticks = () => {
    const every = props.to - props.from > 60_000 ? 30_000 : 10_000;
    const first = Math.ceil(props.from / every) * every;
    const all = Array.from({ length: Math.max(0, Math.floor((props.to - first) / every) + 1) }, (_, n) => first + n * every);
    // A time at an end would not show in full.
    return all.filter((tick) => share(tick) > 0.05 && share(tick) < 0.95);
  };
  const barsOf = (part: Part) =>
    props.incidents.flatMap((incident) =>
      incident.findings
        .filter((finding) => samePart(finding.part, part) && finding.end >= props.from && finding.start <= props.to)
        .map(({ start, end }) => ({ start, end, level: incident.reaches, cause: incident.cause.some((cause) => samePart(cause, part)) })),
    );
  /** A line at the start of each incident, from the first row of its parts to the last one. */
  const joins = () =>
    props.incidents.flatMap(({ cause, findings, start, reaches }) => {
      const at = [...cause, ...findings.map(({ part }) => part)].map((part) => props.rows.findIndex((row) => samePart(row, part))).filter((row) => row >= 0);
      return start < props.from || start > props.to || at.length < 2 ? [] : [{ left: share(start), first: Math.min(...at), last: Math.max(...at), level: reaches }];
    });
  /** Where the pointer is, in px from the corner of the timeline. The time below it moves on while the timeline does. */
  const [over, setOver] = createSignal<Spot>();
  const timeAt = ({ x, width }: Spot) => props.from + ((x - NAMES) / (width - NAMES - END)) * (props.to - props.from);
  /** The part of the row at this place. The names of the times are above the first row. */
  const partAt = ({ y }: Spot) => props.rows[Math.floor(y / ROW) - 1];
  const readout = () => {
    const at = over();
    const part = at && at.x >= NAMES && at.x <= at.width - END ? partAt(at) : undefined;
    return at && part && { ...at, ...props.readoutOf(part, timeAt(at)), time: props.fine(timeAt(at)) };
  };
  const down = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    const spot = spotOf(event);
    const part = partAt(spot);
    if (spot.x < NAMES) {
      if (part) props.onPick(part);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    props.onHold(timeAt(spot), part);
  };
  const move = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    const spot = spotOf(event);
    setOver(spot);
    if (event.buttons && event.currentTarget.hasPointerCapture(event.pointerId)) props.onHold(timeAt(spot));
  };
  const key = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -100, ArrowRight: 100 }[event.key];
    if (step) props.onHold(props.at + step * (event.shiftKey ? 10 : 1));
    else if (event.key === "Home") props.onHold(props.from);
    else if (event.key === "End" || event.key === "Escape") props.onLive();
    else return;
    event.preventDefault();
  };
  return (
    <div class="engine-timebox" style={{ "--names": `${NAMES}px`, "--end": `${END}px`, "--row": `${ROW}px` }}>
      <div class="engine-time" role="slider" tabindex="0" aria-label="Time" aria-valuemin={props.from} aria-valuemax={props.to} aria-valuenow={props.at} aria-valuetext={props.clock(props.at)} onPointerDown={down} onPointerMove={move} onPointerLeave={() => setOver(undefined)} onKeyDown={key}>
        <div class="engine-row engine-axis">
          <span />
          <div class="engine-track">
            <For each={ticks()}>{(tick) => <span style={{ left: `${share(tick) * 100}%` }}>{props.clock(tick)}</span>}</For>
          </div>
        </div>
        <For each={props.rows.map(idOf)}>
          {(id) => {
            const part = () => props.rows.find((each) => idOf(each) === id);
            return (
              <Show when={part()}>
                {(shown) => (
                  <div class="engine-row" data-picked={props.picked && samePart(props.picked, shown()) ? "" : undefined}>
                    <span class="engine-row-name">{props.nameOf(shown())}</span>
                    <div class="engine-track">
                      <Index each={barsOf(shown())}>
                        {(bar) => <i data-reaches={bar().level} data-cause={bar().cause ? "" : undefined} style={{ left: `${share(bar().start) * 100}%`, width: `${(share(bar().end) - share(bar().start)) * 100}%` }} />}
                      </Index>
                    </div>
                  </div>
                )}
              </Show>
            );
          }}
        </For>
        <p class="engine-others">{props.rows.length > 0 ? `${props.others} other parts have no finding.` : "No part has a finding in this time."}</p>
        <Index each={joins()}>
          {(join) => <i class="engine-join" data-reaches={join().level} style={{ left: `calc(${NAMES}px + (100% - ${NAMES + END}px) * ${join().left})`, top: `${ROW * (join().first + 1.5)}px`, height: `${ROW * (join().last - join().first)}px` }} />}
        </Index>
        <i class="engine-cursor" style={{ left: `calc(${NAMES}px + (100% - ${NAMES + END}px) * ${share(props.at)})` }} />
      </div>
      <Show when={readout()}>
        {(each) => (
          <p class="engine-readout" role="tooltip" style={{ top: `${Math.max(2, each().y - 48)}px`, ...(each().x < each().width / 2 ? { left: `${each().x + 14}px` } : { right: `${each().width - each().x + 14}px` }) }}>
            {each().says}
            <small>{`${each().time}  ${each().value}`}</small>
          </p>
        )}
      </Show>
    </div>
  );
}
