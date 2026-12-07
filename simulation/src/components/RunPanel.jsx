import { useRef, useState } from "react";
import { frameTimecode, msFromTimecode } from "../engine/clock.js";
import { useSimulationStore } from "../state/store.js";

export function RunPanel() {
  const state = useSimulationStore((store) => store.timeline.present);
  const dispatch = useSimulationStore((store) => store.dispatch);
  const autoDelayMs = useSimulationStore((store) => store.autoDelayMs);
  const setAutoDelay = useSimulationStore((store) => store.setAutoDelay);
  const [timecode, setTimecode] = useState("00:00:00:00");
  const [launch, setLaunch] = useState("now");
  const activeManual = new Set(
    state.performance.plays
      .filter((play) => play.rank === "manual")
      .map((play) => play.lookId),
  );
  const selectedFeed = state.performance.clockFeeds.find(
    (feed) => feed.id === state.performance.clockFeed,
  );

  return (
    <div className="run-layout">
      <section className="hero-card">
        <div>
          <p className="eyebrow">live theory / deterministic</p>
          <h1>Touch the idea.<br />Read every cause.</h1>
          <p>
            Each pad is a command. Every channel has one winner. Every output
            asks at its own rate.
          </p>
        </div>
        <div className="signal-orbit" aria-hidden="true">
          <span className="orbit orbit-one" />
          <span className="orbit orbit-two" />
          <span className="orbit-core">{state.performance.tick}</span>
        </div>
      </section>

      <section className="panel-section">
        <div className="section-title">
          <div>
            <span className="section-number">01</span>
            <h2>Pads</h2>
          </div>
          <span className="hint">press, hold, latch, release</span>
        </div>
        <div className="pad-grid">
          {state.project.pads.map((pad, index) => {
            const look = state.project.looks.find(
              (candidate) => candidate.id === pad.lookId,
            );
            return (
              <Pad
                active={activeManual.has(pad.lookId)}
                color={pad.color}
                dispatch={dispatch}
                key={pad.id}
                label={pad.label}
                look={look}
                launch={launch}
                number={index + 1}
              />
            );
          })}
        </div>
        <details className="pad-map">
          <summary>Change pad bindings</summary>
          <div>
            {state.project.pads.map((pad) => (
              <label key={pad.id}>
                {pad.label}
                <select
                  onChange={(event) =>
                    dispatch({
                      type: "SetPadLook",
                      padId: pad.id,
                      lookId: event.target.value,
                    })
                  }
                  value={pad.lookId}
                >
                  {state.project.looks.map((look) => (
                    <option key={look.id} value={look.id}>
                      {look.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
      </section>

      <section className="panel-section">
        <div className="section-title">
          <div>
            <span className="section-number">02</span>
            <h2>Running lanes</h2>
          </div>
          <button
            className="text-button"
            onClick={() => dispatch({ type: "Release" })}
            type="button"
          >
            Release Manual
          </button>
        </div>
        <div className="lane-list">
          {state.performance.plays.length === 0 && (
            <div className="empty-state">Nothing plays. Start a pad.</div>
          )}
          {state.performance.plays.map((play) => {
            const look = state.project.looks.find(
              (candidate) => candidate.id === play.lookId,
            );
            return (
              <article className={`lane-card rank-${play.rank}`} key={play.id}>
                <div
                  className="lane-color"
                  style={{ background: look?.color ?? "#fff" }}
                />
                <div>
                  <span>{play.rank}</span>
                  <strong>{look?.name ?? play.lookId}</strong>
                  <small>
                    {play.state ?? "playing"} / from beat{" "}
                    {(play.startedBeat ?? 0).toFixed(2)}
                  </small>
                </div>
                <button
                  aria-label={`Stop ${look?.name ?? play.lookId}`}
                  onClick={() =>
                    dispatch({ type: "StopLook", playId: play.id })
                  }
                  type="button"
                >
                  Stop
                </button>
                {play.rank !== "manual" && (
                  <button
                    aria-label={`Keep ${look?.name ?? play.lookId}`}
                    onClick={() =>
                      dispatch({
                        type: "StopLook",
                        playId: play.id,
                        stay: true,
                      })
                    }
                    type="button"
                  >
                    Stay
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className="control-deck">
        <article
          className={`control-card live-card ${state.performance.live ? "is-on" : ""}`}
        >
          <div className="card-title">
            <span>LIVE</span>
            <b>{state.performance.live ? "ON" : "OFF"}</b>
          </div>
          <button
            className={state.performance.live ? "is-on" : "accent-button"}
            onClick={() =>
              dispatch({
                type: "SetLive",
                on: !state.performance.live,
              })
            }
            type="button"
          >
            {state.performance.live ? "Stop LIVE" : "Start LIVE"}
          </button>
          <small>lights follow either way; this is performance state</small>
        </article>
        <article className="control-card master-card">
          <div className="card-title">
            <span>Master</span>
            <b>{state.performance.master}</b>
          </div>
          <input
            aria-label="Master level"
            max="255"
            min="0"
            onChange={(event) =>
              dispatch({
                type: "SetMaster",
                value: Number(event.target.value),
              })
            }
            type="range"
            value={state.performance.master}
          />
          <div className="range-ends"><span>dark</span><span>full</span></div>
        </article>

        <article
          className={`control-card blackout-card ${
            state.performance.blackout.latched ||
            state.performance.blackout.holders.length > 0
              ? "is-on"
              : ""
          }`}
        >
          <div className="card-title">
            <span>Blackout</span>
            <b>
              {state.performance.blackout.latched ||
              state.performance.blackout.holders.length > 0
                ? "DARK"
                : "UP"}
            </b>
          </div>
          <div className="blackout-holders">
            {["space", "controller"].map((holder) => {
              const active = state.performance.blackout.holders.includes(holder);
              return (
                <button
                  className={active ? "is-on" : ""}
                  key={holder}
                  onClick={() =>
                    dispatch({
                      type: "Blackout",
                      on: !active,
                      holder,
                    })
                  }
                  type="button"
                >
                  {holder} {active ? "hold" : "release"}
                </button>
              );
            })}
          </div>
          <button
            className={
              state.performance.blackout.latched ? "is-on" : "accent-button"
            }
            onClick={() =>
              dispatch({
                type: "SetBlackoutLatch",
                on: !state.performance.blackout.latched,
              })
            }
            type="button"
          >
            {state.performance.blackout.latched ? "Unlatch" : "Latch"}
          </button>
        </article>

        {state.performance.modifiers.map((modifier) => (
          <article className="control-card" key={modifier.id}>
            <div className="card-title">
              <span>{modifier.name}</span>
              <b>{modifier.level}</b>
            </div>
            <input
              aria-label={`${modifier.name} level`}
              max="255"
              min="0"
              onChange={(event) =>
                dispatch({
                  type: "SetModifier",
                  modifier: modifier.id,
                  value: Number(event.target.value),
                })
              }
              type="range"
              value={modifier.level}
            />
            <small>
              {state.project.channels.filter((channel) =>
                channel.follows.includes(modifier.id),
              ).length}{" "}
              linked channels
            </small>
          </article>
        ))}
      </section>

      <section className="panel-section">
        <div className="section-title">
          <div>
            <span className="section-number">03</span>
            <h2>One clock</h2>
          </div>
          <span className="hint">same beat, every source</span>
        </div>
        <div className="clock-grid">
          <label>
            Feed
            <select
              onChange={(event) =>
                dispatch({ type: "SetClockFeed", feed: event.target.value })
              }
              value={state.performance.clockFeed}
            >
              <option value="internal">Internal</option>
              <option value="tap">Tap</option>
              <option value="audio">Audio</option>
              <option value="midi">MIDI</option>
              <option value="dj">DJ software</option>
              <option value="timecode">Timecode</option>
            </select>
          </label>
          <label>
            BPM
            <input
              max="300"
              min="20"
              onChange={(event) =>
                dispatch({
                  type: "SetTempo",
                  bpm: Number(event.target.value),
                })
              }
              step="0.25"
              type="number"
              value={state.performance.bpm}
            />
          </label>
          <label>
            Auto delay
            <select
              onChange={(event) => setAutoDelay(Number(event.target.value))}
              value={autoDelayMs}
            >
              <option value="64">1/4 speed</option>
              <option value="32">1/2 speed</option>
              <option value="16">normal</option>
              <option value="8">2x</option>
              <option value="4">4x</option>
            </select>
          </label>
          <button
            className="accent-button"
            onClick={() =>
              dispatch({ type: "TapTempo", timeMs: window.performance.now() })
            }
            type="button"
          >
            Tap tempo
          </button>
        </div>
        <div className="launch-control">
          <span>Start pads</span>
          <div className="segment-control">
            {["now", "beat", "bar"].map((mode) => (
              <button
                className={launch === mode ? "is-active" : ""}
                key={mode}
                onClick={() => setLaunch(mode)}
                type="button"
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
        {selectedFeed && (
          <div className="feed-injector">
            <div>
              <span className={`feed-state feed-${selectedFeed.state}`}>
                {selectedFeed.state}
              </span>
              <strong>{selectedFeed.confidence}% confidence</strong>
              <small>
                {selectedFeed.bpm.toFixed(2)} BPM at beat{" "}
                {selectedFeed.beat.toFixed(3)}
              </small>
            </div>
            <button
              className="accent-button"
              onClick={() =>
                dispatch({
                  type: "SetFeedReading",
                  feed: selectedFeed.id,
                  state: "locked",
                  confidence: 100,
                  bpm: state.performance.bpm,
                  beat: state.performance.beat,
                })
              }
              type="button"
            >
              Inject locked
            </button>
            <button
              onClick={() =>
                dispatch({
                  type: "SetFeedReading",
                  feed: selectedFeed.id,
                  state: "slowing",
                  confidence: 35,
                  bpm: state.performance.bpm,
                  beat: state.performance.beat,
                })
              }
              type="button"
            >
              Lose signal
            </button>
            <button
              onClick={() =>
                dispatch({
                  type: "SetFeedReading",
                  feed: selectedFeed.id,
                  state: "stopped",
                  confidence: 0,
                  bpm: state.performance.bpm,
                  beat: state.performance.beat,
                })
              }
              type="button"
            >
              Stop feed
            </button>
          </div>
        )}
        <form
          className="timecode-form"
          onSubmit={(event) => {
            event.preventDefault();
            const milliseconds = msFromTimecode(
              timecode,
              state.performance.timecodeFps,
            );
            if (milliseconds !== null) {
              dispatch({ type: "SetTimecode", timeMs: milliseconds });
            }
          }}
        >
          <label>
            Timecode
            <input
              inputMode="numeric"
              onChange={(event) => setTimecode(event.target.value)}
              pattern="[0-9]{2}:[0-5][0-9]:[0-5][0-9]:[0-9]{2}"
              placeholder="HH:MM:SS:FF"
              value={timecode}
            />
          </label>
          <button type="submit">Jump</button>
          <span>
            {frameTimecode(
              state.performance.timeMs +
                (state.performance.timecodeOffsetMs ?? 0),
              state.performance.timecodeFps,
            )}
          </span>
        </form>
      </section>

      <section className="panel-section command-cards">
        <div className="record-card">
          <span className="eyebrow">command stream</span>
          <h2>
            {state.performance.recording.enabled
              ? "Recording"
              : `${state.performance.recording.commands.length} commands kept`}
          </h2>
          <div>
            <button
              className={
                state.performance.recording.enabled ? "danger-button" : ""
              }
              onClick={() =>
                dispatch({
                  type: state.performance.recording.enabled
                    ? "StopRecording"
                    : "StartRecording",
                })
              }
              type="button"
            >
              {state.performance.recording.enabled ? "Stop" : "Record"}
            </button>
            <button
              disabled={state.performance.recording.commands.length === 0}
              onClick={() => dispatch({ type: "ReplayRecording" })}
              type="button"
            >
              Replay
            </button>
          </div>
        </div>
        <div className="scripts-card">
          <span className="eyebrow">declarative scripts</span>
          <h2>{state.project.scripts.length} available</h2>
          {state.project.scripts.map((script) => {
            const active = state.performance.activeScripts.some(
              (candidate) => candidate.scriptId === script.id,
            );
            return (
              <button
                key={script.id}
                onClick={() =>
                  dispatch({
                    type: active ? "StopScript" : "StartScript",
                    scriptId: script.id,
                  })
                }
                type="button"
              >
                {active ? "Stop" : "Start"} {script.name}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Pad({ active, color, dispatch, label, launch, look, number }) {
  const started = useRef(null);
  const stopped = useRef(false);

  function down(event) {
    event.currentTarget.setPointerCapture(event.pointerId);
    started.current = window.performance.now();
    stopped.current = active;
    dispatch(
      active
        ? { type: "StopLook", lookId: look.id }
        : {
            type: "StartLook",
            lookId: look.id,
            rank: "manual",
            flash: true,
            launch,
          },
    );
  }

  function up() {
    if (stopped.current || started.current === null) return;
    const duration = window.performance.now() - started.current;
    dispatch(
      duration >= 350
        ? { type: "EndFlash", lookId: look.id }
        : { type: "KeepFlash", lookId: look.id },
    );
    started.current = null;
  }

  function cancel() {
    if (!stopped.current && started.current !== null) {
      dispatch({ type: "EndFlash", lookId: look.id });
    }
    started.current = null;
  }

  return (
    <button
      className={`pad-button ${active ? "is-active" : ""}`}
      data-testid={`pad-${number}`}
      onPointerCancel={cancel}
      onPointerDown={down}
      onPointerUp={up}
      style={{ "--pad-color": color }}
      type="button"
    >
      <span className="pad-number">{String(number).padStart(2, "0")}</span>
      <strong>{label}</strong>
      <small>{active ? "manual / on" : look?.kind}</small>
      <span className="pad-led" />
    </button>
  );
}
