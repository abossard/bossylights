import { createSignal, For, Index, Show } from "solid-js";
import {
  Button,
  Fader,
  Field,
  named,
  offWith,
  Picker,
  Status,
} from "../../../ui/src/kit/index.ts";
import { Pad } from "../kit/Pad.tsx";
import { frameTimecode, msFromTimecode } from "../engine/clock.js";
import { useLab } from "../state/solid.js";
import { labStore } from "../state/store.js";

const SPEEDS = [
  ["1/4 speed", 64],
  ["1/2 speed", 32],
  ["Normal", 16],
  ["2x", 8],
  ["4x", 4],
];

const LAUNCHES = [
  ["Now", "now"],
  ["Beat", "beat"],
  ["Bar", "bar"],
];

const FEED_LAMP = { locked: "ok", slowing: "warn", stopped: "mute" };

export function RunPanel() {
  const state = useLab(labStore, (s) => s.timeline.present);
  const autoDelayMs = useLab(labStore, (s) => s.autoDelayMs);
  const dispatch = (command) => labStore.getState().dispatch(command);
  const [timecode, setTimecode] = createSignal("00:00:00:00");
  const [launch, setLaunch] = createSignal("now");
  const performance = () => state().performance;
  const lookOf = (lookId) =>
    state().project.looks.find((candidate) => candidate.id === lookId);
  const rankOf = (lookId) => {
    const plays = performance().plays.filter((play) => play.lookId === lookId);
    return plays.some((play) => play.rank === "manual")
      ? "manual"
      : plays[0]?.rank;
  };
  const selectedFeed = () =>
    performance().clockFeeds.find(
      (feed) => feed.id === performance().clockFeed,
    );
  const dark = () =>
    performance().blackout.latched ||
    performance().blackout.holders.length > 0;
  const recording = () => performance().recording.enabled;

  function feedReading(feed, reading, confidence) {
    dispatch({
      type: "SetFeedReading",
      feed,
      state: reading,
      confidence,
      bpm: performance().bpm,
      beat: performance().beat,
    });
  }

  return (
    <div class="run-layout">
      <section class="bench-hero">
        <h1>
          Touch the idea.
          <br />
          Read every cause.
        </h1>
        <p>
          Each pad is a command. Each channel has one winner. Each output reads
          at its own rate.
        </p>
      </section>

      <section class="bench-section">
        <header class="section-title">
          <h2>Pads</h2>
          <span>Press, hold, latch, release</span>
        </header>
        <div class="pad-grid">
          <Index each={state().project.pads}>
            {(pad, index) => (
              <RunPad
                label={pad().label}
                colour={pad().color}
                look={lookOf(pad().lookId)}
                rank={rankOf(pad().lookId)}
                launch={launch()}
                number={index + 1}
              />
            )}
          </Index>
        </div>
        <details class="bench-details">
          <summary>Change pad bindings</summary>
          <div class="field-grid">
            <Index each={state().project.pads}>
              {(pad) => (
                <Picker
                  kind="list"
                  label={pad().label}
                  options={named(state().project.looks.map((look) => look.name))}
                  picked={lookOf(pad().lookId)?.name ?? ""}
                  onPick={(name) =>
                    dispatch({
                      type: "SetPadLook",
                      padId: pad().id,
                      lookId: state().project.looks.find(
                        (look) => look.name === name,
                      ).id,
                    })
                  }
                />
              )}
            </Index>
          </div>
        </details>
      </section>

      <section class="bench-section">
        <header class="section-title">
          <h2>Running lanes</h2>
          <Button
            label="Release manual"
            onPress={() => dispatch({ type: "Release" })}
          />
        </header>
        <div class="lane-list">
          <Show when={performance().plays.length === 0}>
            <p class="empty-state">Nothing plays. Start a pad.</p>
          </Show>
          <For each={performance().plays}>
            {(play) => {
              const name = () => lookOf(play.lookId)?.name ?? play.lookId;
              return (
                <article class="lane">
                  <i
                    class="lane-swatch"
                    style={{ background: lookOf(play.lookId)?.color ?? "#fff" }}
                  />
                  <Status kind="pill" label={play.rank} colour={play.rank} />
                  <span class="lane-text">
                    <strong>{name()}</strong>
                    <small>
                      {play.state ?? "playing"}, from beat{" "}
                      {(play.startedBeat ?? 0).toFixed(2)}
                    </small>
                  </span>
                  <Button
                    label="Stop"
                    says={`Stop ${name()}`}
                    onPress={() =>
                      dispatch({ type: "StopLook", playId: play.id })
                    }
                  />
                  <Show when={play.rank !== "manual"}>
                    <Button
                      label="Stay"
                      says={`Keep ${name()}`}
                      onPress={() =>
                        dispatch({
                          type: "StopLook",
                          playId: play.id,
                          stay: true,
                        })
                      }
                    />
                  </Show>
                </article>
              );
            }}
          </For>
        </div>
      </section>

      <section class="control-deck">
        <article class="control-card">
          <Button
            kind="toggle"
            mark="knob"
            size="large"
            label="LIVE"
            state={performance().live ? "on" : "off"}
            onPress={() =>
              dispatch({ type: "SetLive", on: !performance().live })
            }
          />
          <small>The lights follow either way. This is performance state.</small>
        </article>
        <article class="control-card">
          <Fader
            label="Master level"
            most={255}
            value={performance().master}
            onChange={(value) => dispatch({ type: "SetMaster", value })}
          />
        </article>
        <article class="control-card">
          <Status
            kind="lamp"
            name="Blackout"
            label={dark() ? "Dark" : "Up"}
            colour={dark() ? "danger" : "mute"}
            fill={dark() ? "solid" : "dashed"}
          />
          <For each={["space", "controller"]}>
            {(holder) => {
              const holds = () =>
                performance().blackout.holders.includes(holder);
              return (
                <Button
                  kind="toggle"
                  label={`Hold ${holder}`}
                  colour="danger"
                  state={holds() ? "on" : "off"}
                  onPress={() =>
                    dispatch({ type: "Blackout", on: !holds(), holder })
                  }
                />
              );
            }}
          </For>
          <Button
            kind="toggle"
            label="Latch"
            colour="danger"
            state={performance().blackout.latched ? "on" : "off"}
            onPress={() =>
              dispatch({
                type: "SetBlackoutLatch",
                on: !performance().blackout.latched,
              })
            }
          />
        </article>
        <Index each={performance().modifiers}>
          {(modifier) => (
            <article class="control-card">
              <Fader
                label={`${modifier().name} level`}
                most={255}
                value={modifier().level}
                onChange={(value) =>
                  dispatch({
                    type: "SetModifier",
                    modifier: modifier().id,
                    value,
                  })
                }
              />
              <small>
                {
                  state().project.channels.filter((channel) =>
                    channel.follows.includes(modifier().id),
                  ).length
                }{" "}
                linked channels
              </small>
            </article>
          )}
        </Index>
      </section>

      <section class="bench-section">
        <header class="section-title">
          <h2>One clock</h2>
          <span>Same beat from each source</span>
        </header>
        <div class="field-grid">
          <label class="k-field">
            <span class="k-field-label">Feed</span>
            <select
              class="k-input"
              value={performance().clockFeed}
              onChange={(event) =>
                dispatch({ type: "SetClockFeed", feed: event.target.value })
              }
            >
              <option value="internal">Internal</option>
              <option value="tap">Tap</option>
              <option value="audio">Audio</option>
              <option value="midi">MIDI</option>
              <option value="dj">DJ software</option>
              <option value="timecode">Timecode</option>
            </select>
          </label>
          <Field
            kind="text"
            label="BPM"
            value={String(performance().bpm)}
            saves="enter or leave"
            onText={(text) => dispatch({ type: "SetTempo", bpm: Number(text) })}
          />
          <Button
            label="Tap tempo"
            onPress={() =>
              dispatch({ type: "TapTempo", timeMs: window.performance.now() })
            }
          />
        </div>
        <div class="field-grid">
          <div class="k-field">
            <span class="k-field-label" aria-hidden="true">
              Auto speed
            </span>
            <Picker
              kind="segments"
              label="Auto speed"
              options={named(SPEEDS.map(([name]) => name))}
              picked={SPEEDS.find(([, delay]) => delay === autoDelayMs())?.[0] ?? ""}
              onPick={(name) =>
                labStore
                  .getState()
                  .setAutoDelay(SPEEDS.find(([label]) => label === name)[1])
              }
            />
          </div>
          <div class="k-field">
            <span class="k-field-label" aria-hidden="true">
              Start pads
            </span>
            <Picker
              kind="segments"
              label="Start pads"
              options={named(LAUNCHES.map(([name]) => name))}
              picked={LAUNCHES.find(([, mode]) => mode === launch())[0]}
              onPick={(name) =>
                setLaunch(LAUNCHES.find(([label]) => label === name)[1])
              }
            />
          </div>
        </div>
        <Show when={selectedFeed()}>
          {(feed) => (
            <div class="feed-injector">
              <span class="feed-state">
                <Status
                  kind="lamp"
                  label={feed().state}
                  colour={FEED_LAMP[feed().state] ?? "mute"}
                />
              </span>
              <span class="lane-text">
                <strong>{feed().confidence}% confidence</strong>
                <small>
                  {feed().bpm.toFixed(2)} BPM at beat {feed().beat.toFixed(3)}
                </small>
              </span>
              <Button
                label="Inject locked"
                onPress={() => feedReading(feed().id, "locked", 100)}
              />
              <Button
                label="Lose signal"
                onPress={() => feedReading(feed().id, "slowing", 35)}
              />
              <Button
                label="Stop feed"
                onPress={() => feedReading(feed().id, "stopped", 0)}
              />
            </div>
          )}
        </Show>
        <div class="field-grid">
          <Field
            kind="text"
            label="Timecode"
            value={timecode()}
            placeholder="HH:MM:SS:FF"
            saves="enter or leave"
            refuse={(text) =>
              msFromTimecode(text, performance().timecodeFps) === null
                ? "Use HH:MM:SS:FF"
                : undefined
            }
            onText={setTimecode}
          />
          <Button
            label="Jump"
            onPress={() =>
              dispatch({
                type: "SetTimecode",
                timeMs: msFromTimecode(timecode(), performance().timecodeFps),
              })
            }
          />
          <Status
            kind="value"
            name="Now"
            label={frameTimecode(
              performance().timeMs + (performance().timecodeOffsetMs ?? 0),
              performance().timecodeFps,
            )}
          />
        </div>
      </section>

      <section class="bench-section command-cards">
        <div class="record-card">
          <h2>
            {recording()
              ? "Recording"
              : `${performance().recording.commands.length} commands kept`}
          </h2>
          <div class="button-row">
            <Button
              label={recording() ? "Stop" : "Record"}
              colour="danger"
              filled={recording()}
              holds={["Record", "Stop"]}
              onPress={() =>
                dispatch({
                  type: recording() ? "StopRecording" : "StartRecording",
                })
              }
            />
            <Button
              label="Replay"
              {...offWith(
                performance().recording.commands.length === 0
                  ? "Nothing recorded"
                  : undefined,
              )}
              onPress={() => dispatch({ type: "ReplayRecording" })}
            />
          </div>
        </div>
        <div class="scripts-card">
          <h2>{state().project.scripts.length} scripts</h2>
          <For each={state().project.scripts}>
            {(script) => {
              const active = () =>
                performance().activeScripts.some(
                  (candidate) => candidate.scriptId === script.id,
                );
              return (
                <Button
                  kind="toggle"
                  label={script.name}
                  state={active() ? "on" : "off"}
                  onPress={() =>
                    dispatch({
                      type: active() ? "StopScript" : "StartScript",
                      scriptId: script.id,
                    })
                  }
                />
              );
            }}
          </For>
        </div>
      </section>
    </div>
  );
}

function RunPad(props) {
  let started = null;
  let stopped = false;
  const lookId = () => props.look.id;

  function down() {
    started = window.performance.now();
    stopped = props.rank === "manual";
    labStore.getState().dispatch(
      stopped
        ? { type: "StopLook", lookId: lookId() }
        : {
            type: "StartLook",
            lookId: lookId(),
            rank: "manual",
            flash: true,
            launch: props.launch,
          },
    );
  }

  function up(heldMs) {
    if (stopped || started === null) return;
    labStore.getState().dispatch({
      type: heldMs >= 350 ? "EndFlash" : "KeepFlash",
      lookId: lookId(),
    });
    started = null;
  }

  function lost() {
    if (!stopped && started !== null) {
      labStore.getState().dispatch({ type: "EndFlash", lookId: lookId() });
    }
    started = null;
  }

  return (
    <span
      class="pad-slot"
      classList={{ "is-active": props.rank === "manual" }}
      data-testid={`pad-${props.number}`}
    >
      <Pad
        label={props.label}
        colours={[props.colour]}
        state={props.rank ?? "idle"}
        onDown={down}
        onUp={up}
        onLost={lost}
      />
    </span>
  );
}
