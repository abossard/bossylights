import { frameTimecode } from "../engine/clock.js";
import { useSimulationStore } from "../state/store.js";

export function TransportDock() {
  const timeline = useSimulationStore((store) => store.timeline);
  const running = useSimulationStore((store) => store.running);
  const toggleRunning = useSimulationStore((store) => store.toggleRunning);
  const stepBack = useSimulationStore((store) => store.stepBack);
  const stepForward = useSimulationStore((store) => store.stepForward);
  const travel = useSimulationStore((store) => store.travel);
  const dispatch = useSimulationStore((store) => store.dispatch);
  const state = timeline.present;
  const timecode = frameTimecode(
    state.performance.timeMs + (state.performance.timecodeOffsetMs ?? 0),
    state.performance.timecodeFps,
  );
  const atTail = timeline.cursor === timeline.snapshots.length - 1;

  return (
    <aside className="transport-dock" aria-label="Time travel controls">
      <div className="transport-meta">
        <span>
          <small>timecode</small>
          <strong>{timecode}</strong>
        </span>
        <span>
          <small>beat</small>
          <strong>{state.performance.beat.toFixed(3)}</strong>
        </span>
        <span className="transport-count">
          <small>snapshot</small>
          <strong>
            {timeline.cursor + 1}/{timeline.snapshots.length}
          </strong>
        </span>
      </div>

      <input
        aria-label="Time travel snapshot"
        className="timeline-scrubber"
        data-testid="timeline-scrubber"
        max={Math.max(0, timeline.snapshots.length - 1)}
        min="0"
        onChange={(event) => travel(Number(event.target.value))}
        step="1"
        type="range"
        value={timeline.cursor}
      />

      <div className="transport-actions">
        <button
          aria-label="First snapshot"
          data-testid="first-tick"
          disabled={timeline.cursor === 0}
          onClick={() => travel(0)}
          type="button"
        >
          |&lt;
        </button>
        <button
          aria-label="Step backward"
          data-testid="step-back"
          disabled={timeline.cursor === 0}
          onClick={stepBack}
          type="button"
        >
          -1
        </button>
        <button
          aria-label={running ? "Pause ticks" : "Play ticks"}
          className="transport-play"
          data-running={running}
          data-testid="play-pause"
          onClick={toggleRunning}
          type="button"
        >
          {running ? "Pause" : "Play"}
        </button>
        <button
          aria-label="Step forward"
          data-testid="step-forward"
          onClick={stepForward}
          type="button"
        >
          +1
        </button>
        <button
          aria-label="Latest snapshot"
          data-testid="last-tick"
          disabled={atTail}
          onClick={() => travel(timeline.snapshots.length - 1)}
          type="button"
        >
          &gt;|
        </button>
      </div>

      <div className="transport-emergency">
        <button
          className={state.performance.blackout.latched ? "is-on" : ""}
          onClick={() =>
            dispatch({
              type: "SetBlackoutLatch",
              on: !state.performance.blackout.latched,
            })
          }
          type="button"
        >
          Blackout
        </button>
        <button onClick={() => dispatch({ type: "Release" })} type="button">
          Release Manual
        </button>
      </div>
    </aside>
  );
}
