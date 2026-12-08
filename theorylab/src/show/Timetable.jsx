import { For } from "solid-js";
import { BEATS_PER_BAR, DEMO_BPM, DEMO_DURATION_MS, demoPosition } from "../engine/demo-show.js";
import { barText, formatElapsed } from "./time.js";

const beatMs = 60_000 / DEMO_BPM;
const ruler = Array.from({ length: 11 }, (_, i) => i * (DEMO_DURATION_MS / 10));
const percent = (timeMs) => `${(100 * timeMs) / DEMO_DURATION_MS}%`;
const STEPS = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -BEATS_PER_BAR, PageUp: BEATS_PER_BAR };

// The Show row of the running order: one block per cue, the NOW line, and a scrubber over the row.
export function Timetable(props) {
  const timeMs = () => props.show.state().performance.timeMs;
  const cues = () => props.show.state().project.cues;
  const endOf = (index) => cues()[index + 1]?.atMs ?? DEMO_DURATION_MS;

  function scrubKey(event) {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const current = timeMs() / beatMs;
    const edge = step < 0 ? Math.ceil(current) : Math.floor(current);
    props.show.seek(Math.max(0, Math.min(DEMO_DURATION_MS, (edge + step) * beatMs)));
  }

  return (
    <section class="timetable" aria-label="Show timeline">
      <div class="timetable-lane">
        <span class="timetable-name">Show</span>
        <div class="timetable-track">
          <div class="timetable-blocks" role="group" aria-label="Jump to cue">
            <For each={cues()}>
              {(cue, index) => (
                <button
                  type="button"
                  class="timetable-block"
                  data-when={endOf(index()) <= timeMs() ? "past" : cue.atMs <= timeMs() ? "now" : "later"}
                  aria-current={cue.atMs <= timeMs() && timeMs() < endOf(index()) ? "step" : undefined}
                  style={{ left: percent(cue.atMs), width: percent(endOf(index()) - cue.atMs) }}
                  onClick={() => props.show.seek(cue.atMs)}
                >
                  {cue.name}
                </button>
              )}
            </For>
          </div>
          <div class="timetable-now" style={{ left: percent(timeMs()) }} aria-hidden="true">
            <span>NOW {formatElapsed(timeMs())}</span>
          </div>
          <input
            class="timetable-scrub"
            type="range"
            aria-label="Show position"
            aria-valuetext={`${formatElapsed(timeMs())}, ${barText(timeMs())}`}
            min="0"
            max={DEMO_DURATION_MS}
            step="1"
            value={timeMs()}
            onInput={(event) => props.show.seek(Number(event.currentTarget.value))}
            onKeyDown={scrubKey}
          />
        </div>
      </div>
      <div class="timetable-ruler" aria-hidden="true">
        <For each={ruler}>
          {(at) => (
            <span style={{ left: percent(at) }}>
              {at === DEMO_DURATION_MS ? "End" : `${formatElapsed(at)} · Bar ${demoPosition(at).bar}`}
            </span>
          )}
        </For>
      </div>
    </section>
  );
}
