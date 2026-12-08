import { For, Index, Show } from "solid-js";
import {
  Button,
  Field,
  Item,
  named,
  offWith,
  Picker,
  Status,
} from "../../../ui/src/kit/index.ts";
import { useLab } from "../state/solid.js";
import { labStore } from "../state/store.js";

const RATE_OPTIONS = {
  "usb-dmx": [10, 20, 24, 30, 40, 44],
  sacn: [20, 24, 30, 40, 44],
  artnet: [20, 24, 30, 40, 44],
  ddp: [30, 44, 60],
};

const PHASES = ["Serving", "Preparing", "Published", "Switched", "Returned"];

const CUTOVER_EVENTS = [
  ["Begin", "BEGIN"],
  ["Open failed", "OPEN_FAILED"],
  ["Publish", "PUBLISH"],
  ["Cutoff", "CUTOFF"],
  ["Old returned", "OLD_RETURNED"],
  ["Tick", "TICK"],
  ["Stop", "STOP"],
];

const FAULTS = ["not-found", "connecting", "running", "reconnecting"];

const HEALTH_LAMP = {
  running: "ok",
  connecting: "warn",
  reconnecting: "warn",
  "not-found": "danger",
};

export function WirePanel() {
  const state = useLab(labStore, (s) => s.timeline.present);
  const selected = useLab(labStore, (s) => s.selectedOutput);
  const dispatch = (command) => labStore.getState().dispatch(command);
  const output = () =>
    state().project.outputs.find((candidate) => candidate.id === selected());
  const firstRoute = () =>
    Array.isArray(output().route) ? output().route[0] : output().route;
  const runtime = () =>
    state().performance.outputStates.find(
      (candidate) => candidate.id === selected(),
    );
  const trace = () =>
    state().trace.sentOutputs.find((candidate) => candidate.id === selected());
  const packet = () =>
    runtime()?.lastPacket ?? trace()?.values?.slice(0, 64) ?? [];
  const rateName = (rate) => `${rate} / second`;

  function change(config) {
    dispatch({ type: "SetOutputConfig", outputId: selected(), config });
  }

  return (
    <div class="wire-layout">
      <section class="bench-hero">
        <h1>
          One frame.
          <br />
          Four wire shapes.
        </h1>
        <p>This page makes packets. It opens no USB, UDP or network socket.</p>
        <div class="stat-row">
          <Status kind="value" name="Due ticks" label={String(state().trace.tick)} />
          <Status
            kind="value"
            name="Active outputs"
            label={String(
              state().project.outputs.filter((item) => item.enabled).length,
            )}
          />
          <Status
            kind="value"
            name="Frames sent"
            label={String(
              state().performance.outputStates.reduce(
                (sum, item) => sum + item.sent,
                0,
              ),
            )}
          />
          <Status
            kind="value"
            name="Route bytes"
            label={String(trace()?.values?.length ?? 0)}
          />
        </div>
      </section>

      <section class="output-selector">
        <For each={state().project.outputs}>
          {(candidate) => {
            const health = () =>
              state().performance.outputStates.find(
                (item) => item.id === candidate.id,
              )?.status;
            return (
              <Item
                kind="row"
                title={candidate.name}
                sub={candidate.kind}
                lead={{
                  kind: "lamp",
                  label: health() ?? "off",
                  colour: HEALTH_LAMP[health()] ?? "mute",
                }}
                marks={[{ kind: "value", label: `${candidate.rate}/s` }]}
                standing={candidate.id === selected() ? "picked" : "plain"}
                onPress={() => labStore.getState().selectOutput(candidate.id)}
              />
            );
          }}
        </For>
        <Button
          label="Add output"
          {...offWith(
            state().project.outputs.length >= state().project.maxOutputs
              ? "All slots are full"
              : undefined,
          )}
          onPress={() => dispatch({ type: "AddOutput", kind: "sacn" })}
        />
      </section>

      <section class="output-workbench">
        <article class="bench-section">
          <header class="section-title">
            <h2>{output().name}</h2>
            <Button
              kind="toggle"
              label="Enabled"
              state={output().enabled ? "on" : "off"}
              onPress={() => change({ enabled: !output().enabled })}
            />
          </header>

          <div class="field-grid">
            <Picker
              kind="list"
              label="Rate"
              options={named(RATE_OPTIONS[output().kind].map(rateName))}
              picked={rateName(output().rate)}
              onPick={(name) =>
                change({
                  rate: RATE_OPTIONS[output().kind].find(
                    (rate) => rateName(rate) === name,
                  ),
                })
              }
            />
            <Field
              kind="text"
              label="Route start"
              value={String(firstRoute().start)}
              saves="enter or leave"
              onText={(text) => change({ route: { start: Number(text) } })}
            />
            <Field
              kind="text"
              label="Route length"
              value={String(firstRoute().length)}
              saves="enter or leave"
              onText={(text) => change({ route: { length: Number(text) } })}
            />
            <Field
              kind="text"
              label="Destination"
              value={output().destination}
              saves="enter or leave"
              onText={(text) => change({ destination: text })}
            />
            <Show when={output().kind === "sacn"}>
              <Field
                kind="text"
                label="Priority"
                value={String(output().priority)}
                saves="enter or leave"
                onText={(text) => change({ priority: Number(text) })}
              />
            </Show>
            <Show when={output().kind === "ddp"}>
              <div class="k-field">
                <span class="k-field-label" aria-hidden="true">
                  Pixel
                </span>
                <Picker
                  kind="segments"
                  label="Pixel"
                  options={named(["RGB", "RGBW"])}
                  picked={output().color ?? "RGB"}
                  onPick={(color) => change({ color })}
                />
              </div>
            </Show>
            <Field
              kind="text"
              label="First universe"
              value={String(output().universe ?? 1)}
              saves="enter or leave"
              onText={(text) => change({ universe: Number(text) })}
            />
          </div>

          <label class="k-field">
            <span class="k-field-label">Route spans as JSON</span>
            <textarea
              class="code-text"
              rows="5"
              value={JSON.stringify(output().route, null, 2)}
              onBlur={(event) => {
                try {
                  change({ route: JSON.parse(event.target.value) });
                } catch {
                  dispatch({
                    type: "RefuseCommand",
                    reason: "Output route must be valid JSON.",
                  });
                }
              }}
            />
          </label>

          <ol class="cutover-model">
            <For each={PHASES}>
              {(phase) => (
                <li
                  classList={{
                    "is-active": runtime()?.cutover?.phase === phase,
                  }}
                >
                  {phase}
                </li>
              )}
            </For>
          </ol>
          <div class="cutover-events">
            <span>
              Visible {runtime()?.cutover?.visibleGeneration ?? 1},{" "}
              {runtime()?.cutover?.phase ?? "Serving"}
            </span>
            <For each={CUTOVER_EVENTS}>
              {([label, type]) => (
                <Button
                  label={label}
                  onPress={() =>
                    dispatch({
                      type: "SetOutputCutover",
                      outputId: selected(),
                      event: {
                        type,
                        generation:
                          (runtime()?.cutover?.visibleGeneration ?? 1) + 1,
                        pendingRun: `${selected()}-next`,
                      },
                    })
                  }
                />
              )}
            </For>
          </div>

          <div class="k-field">
            <span class="k-field-label" aria-hidden="true">
              Inject an output fault
            </span>
            <Picker
              kind="segments"
              label="Inject an output fault"
              options={named(FAULTS)}
              picked={runtime()?.status ?? ""}
              onPick={(status) =>
                dispatch({
                  type: "SetOutputStatus",
                  outputId: selected(),
                  status,
                })
              }
            />
          </div>
        </article>

        <article class="bench-section">
          <header class="section-title">
            <h2>Packet bytes</h2>
            <Status
              kind="lamp"
              label={runtime()?.status ?? "off"}
              colour={HEALTH_LAMP[runtime()?.status] ?? "mute"}
            />
          </header>
          <div class="packet-metrics">
            <span>
              <small>Sequence</small>
              <b>{runtime()?.sequence ?? 0}</b>
            </span>
            <span>
              <small>Accepted</small>
              <b>{runtime()?.sent ?? 0}</b>
            </span>
            <span>
              <small>Dropped</small>
              <b>{runtime()?.dropped ?? 0}</b>
            </span>
            <span>
              <small>Bytes</small>
              <b>{packet().length}</b>
            </span>
          </div>
          <div class="hex-grid">
            <Index each={packet().slice(0, 256)}>
              {(byte, index) => (
                <span>
                  <small>{index.toString(16).padStart(3, "0")}</small>
                  <b>{Number(byte()).toString(16).padStart(2, "0").toUpperCase()}</b>
                </span>
              )}
            </Index>
            <Show when={packet().length === 0}>
              <p class="empty-state">Step one tick to make this packet.</p>
            </Show>
          </div>
          <div class="packet-note">
            <strong>Last route values</strong>
            <code>
              {(trace()?.values ?? []).slice(0, 32).join(" ") || "No due frame"}
            </code>
          </div>
        </article>
      </section>
    </div>
  );
}
