import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { garagePatch } from "../data/garage.js";
import {
  createDemoState,
  DEMO_DURATION_MS,
  dispatchDemo,
  seekDemo,
} from "../engine/demo-show.js";
import { DemoPads } from "./DemoPads.jsx";
import { DemoTimeline } from "./DemoTimeline.jsx";
import { LookStack } from "./LookStack.jsx";
import "./demo-lab.css";

const GaragePreview = lazy(() =>
  import("./GaragePreview.jsx").then(({ GaragePreview }) => ({
    default: GaragePreview,
  })),
);

export function DemoLab({ active }) {
  const [state, setState] = useState(() => createDemoState(garagePatch));
  const liveState = useRef(state);
  const clock = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [selectedFixtureId, selectFixture] = useState("strip1");
  const [refusal, setRefusal] = useState(null);

  const update = useCallback((next) => {
    liveState.current = next;
    setState(next);
  }, []);

  const dispatch = useCallback((command) => {
    const result = dispatchDemo(liveState.current, command);
    if (!result.refused) update(result.state);
    setRefusal(result.refused);
    return result;
  }, [update]);

  const pausePlayback = useCallback(() => {
    window.clearInterval(clock.current);
    clock.current = null;
    setPlaying(false);
  }, []);

  function seek(timeMs) {
    pausePlayback();
    update(seekDemo(liveState.current, timeMs));
  }

  function togglePlayback() {
    if (playing) {
      pausePlayback();
      return;
    }
    if (liveState.current.performance.timeMs === DEMO_DURATION_MS) {
      update(seekDemo(liveState.current, 0));
    }
    setPlaying(true);
  }

  useEffect(() => {
    if (!active) pausePlayback();
    if (!active || !playing) return undefined;
    const position = liveState.current.performance.timeMs;
    const startedAt = window.performance.now();
    const timer = window.setInterval(() => {
      const timeMs = Math.min(
        DEMO_DURATION_MS,
        position + Math.floor(window.performance.now() - startedAt),
      );
      update(seekDemo(liveState.current, timeMs));
      if (timeMs === DEMO_DURATION_MS) pausePlayback();
    }, 1000 / 30);
    clock.current = timer;
    return () => {
      window.clearInterval(timer);
      if (clock.current === timer) clock.current = null;
    };
  }, [active, pausePlayback, playing, update]);

  if (!active) return null;

  return (
    <main aria-labelledby="garage-title" className="garage-lab">
      <header className="garage-lab-title">
        <h1 id="garage-title">Garage show</h1>
        <span className="garage-sim-label">Offline simulation</span>
      </header>
      <DemoTimeline
        cues={state.project.cues}
        onSeek={seek}
        onTogglePlayback={togglePlayback}
        playing={playing}
        timeMs={state.performance.timeMs}
      />
      <div className="garage-lab-pads">
        <DemoPads dispatch={dispatch} state={state} />
      </div>
      <aside aria-label="Garage output" className="garage-lab-preview">
        <Suspense
          fallback={<p className="garage-preview-loading" role="status">Loading preview</p>}
        >
          <GaragePreview
            frame={state.frame}
            onSelectFixture={selectFixture}
            patch={garagePatch}
            selectedFixtureId={selectedFixtureId}
          />
        </Suspense>
        <div className="garage-output-controls">
          <label>
            Master
            <input
              aria-label="Garage master"
              max="255"
              min="0"
              onChange={(event) =>
                dispatch({ type: "SetMaster", value: Number(event.target.value) })
              }
              type="range"
              value={state.performance.master}
            />
          </label>
          <button
            aria-pressed={state.frame.blackout}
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
        </div>
      </aside>
      <div className="garage-lab-stack">
        <LookStack
          dispatch={dispatch}
          onSelectFixture={selectFixture}
          patch={garagePatch}
          selectedFixtureId={selectedFixtureId}
          state={state}
        />
      </div>
      {refusal && <p className="garage-refusal" role="alert">{refusal}</p>}
    </main>
  );
}
