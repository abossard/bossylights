import { useSimulationStore } from "../state/store.js";

const RATE_OPTIONS = {
  "usb-dmx": [10, 20, 24, 30, 40, 44],
  sacn: [20, 24, 30, 40, 44],
  artnet: [20, 24, 30, 40, 44],
  ddp: [30, 44, 60],
};

export function WirePanel() {
  const state = useSimulationStore((store) => store.timeline.present);
  const dispatch = useSimulationStore((store) => store.dispatch);
  const selected = useSimulationStore((store) => store.selectedOutput);
  const selectOutput = useSimulationStore((store) => store.selectOutput);
  const output = state.project.outputs.find(
    (candidate) => candidate.id === selected,
  );
  const firstRoute = Array.isArray(output.route) ? output.route[0] : output.route;
  const runtime = state.performance.outputStates.find(
    (candidate) => candidate.id === selected,
  );
  const trace = state.trace.sentOutputs.find(
    (candidate) => candidate.id === selected,
  );
  const packet = runtime?.lastPacket ?? trace?.values?.slice(0, 64) ?? [];

  function change(config) {
    dispatch({
      type: "SetOutputConfig",
      outputId: selected,
      config,
    });
  }

  return (
    <div className="wire-layout">
      <section className="wire-summary">
        <div>
          <p className="eyebrow">adapters only know bytes</p>
          <h1>One frame.<br />Four wire shapes.</h1>
          <p>
            This page packetises data. It opens no USB, UDP or network socket.
          </p>
        </div>
        <div className="wire-stat-grid">
          <article><span>due ticks</span><b>{state.trace.tick}</b></article>
          <article><span>active outputs</span><b>{state.project.outputs.filter((item) => item.enabled).length}</b></article>
          <article><span>frames sent</span><b>{state.performance.outputStates.reduce((sum, item) => sum + item.sent, 0)}</b></article>
          <article><span>route bytes</span><b>{trace?.values?.length ?? 0}</b></article>
        </div>
      </section>

      <section className="output-selector">
        {state.project.outputs.map((candidate) => {
          const health = state.performance.outputStates.find(
            (item) => item.id === candidate.id,
          );
          return (
            <button
              className={candidate.id === selected ? "is-active" : ""}
              key={candidate.id}
              onClick={() => selectOutput(candidate.id)}
              type="button"
            >
              <i className={`status-dot status-${health?.status}`} />
              <span>
                <small>{candidate.kind}</small>
                <strong>{candidate.name}</strong>
              </span>
              <b>{candidate.rate}/s</b>
            </button>
          );
        })}
        <button
          disabled={state.project.outputs.length >= state.project.maxOutputs}
          onClick={() =>
            dispatch({
              type: "AddOutput",
              kind: "sacn",
            })
          }
          type="button"
        >
          <i className="status-dot status-connecting" />
          <span>
            <small>slot</small>
            <strong>Add output</strong>
          </span>
          <b>+</b>
        </button>
      </section>

      <section className="output-workbench">
        <article className="output-editor">
          <div className="section-title">
            <div>
              <span className="section-number">
                {output.kind === "usb-dmx" ? "USB" : output.kind.toUpperCase()}
              </span>
              <h2>{output.name}</h2>
            </div>
            <label className="toggle-row">
              <input
                checked={output.enabled}
                onChange={(event) => change({ enabled: event.target.checked })}
                type="checkbox"
              />
              <span>{output.enabled ? "enabled" : "off"}</span>
            </label>
          </div>

          <div className="parameter-grid">
            <label>
              Rate
              <select
                onChange={(event) => change({ rate: Number(event.target.value) })}
                value={output.rate}
              >
                {RATE_OPTIONS[output.kind].map((rate) => (
                  <option key={rate} value={rate}>{rate} / second</option>
                ))}
              </select>
            </label>
            <label>
              Route start
              <input
                min="0"
                onChange={(event) =>
                  change({ route: { start: Number(event.target.value) } })
                }
                type="number"
                value={firstRoute.start}
              />
            </label>
            <label>
              Route length
              <input
                min="1"
                onChange={(event) =>
                  change({ route: { length: Number(event.target.value) } })
                }
                type="number"
                value={firstRoute.length}
              />
            </label>
            <label>
              Destination
              <input
                onChange={(event) => change({ destination: event.target.value })}
                value={output.destination}
              />
            </label>
            {output.kind === "sacn" && (
              <label>
                Priority
                <input
                  max="200"
                  min="0"
                  onChange={(event) =>
                    change({ priority: Number(event.target.value) })
                  }
                  type="number"
                  value={output.priority}
                />
              </label>
            )}
            {output.kind === "ddp" && (
              <label>
                Pixel
                <select
                  onChange={(event) => change({ color: event.target.value })}
                  value={output.color ?? "RGB"}
                >
                  <option>RGB</option>
                  <option>RGBW</option>
                </select>
              </label>
            )}
            <label>
              First universe
              <input
                max="63999"
                min="1"
                onChange={(event) =>
                  change({ universe: Number(event.target.value) })
                }
                type="number"
                value={output.universe ?? 1}
              />
            </label>
          </div>

          <label className="route-json">
            Route spans as JSON
            <textarea
              key={`${output.id}-${JSON.stringify(output.route)}`}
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
              defaultValue={JSON.stringify(output.route, null, 2)}
              rows="5"
            />
          </label>

          <div className="cutover-model">
            {["Serving", "Preparing", "Published", "Switched", "Returned"].map(
              (phase, index) => (
                <span
                  className={
                    runtime?.cutover?.phase === phase ? "is-active" : ""
                  }
                  key={phase}
                >
                  {phase}
                  {index < 4 && <i />}
                </span>
              ),
            )}
          </div>
          <div className="cutover-events">
            <span>
              Visible {runtime?.cutover?.visibleGeneration ?? 1} /{" "}
              {runtime?.cutover?.phase ?? "Serving"}
            </span>
            {[
              ["Begin", "BEGIN"],
              ["Open failed", "OPEN_FAILED"],
              ["Publish", "PUBLISH"],
              ["Cutoff", "CUTOFF"],
              ["Old returned", "OLD_RETURNED"],
              ["Tick", "TICK"],
              ["Stop", "STOP"],
            ].map(([label, type]) => (
              <button
                key={type}
                onClick={() =>
                  dispatch({
                    type: "SetOutputCutover",
                    outputId: selected,
                    event: {
                      type,
                      generation:
                        (runtime?.cutover?.visibleGeneration ?? 1) + 1,
                      pendingRun: `${selected}-next`,
                    },
                  })
                }
                type="button"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="fault-controls">
            <span>Inject a deterministic output fault</span>
            {["not-found", "connecting", "running", "reconnecting"].map(
              (status) => (
                <button
                  className={runtime?.status === status ? "is-active" : ""}
                  key={status}
                  onClick={() =>
                    dispatch({
                      type: "SetOutputStatus",
                      outputId: selected,
                      status,
                    })
                  }
                  type="button"
                >
                  {status}
                </button>
              ),
            )}
          </div>
        </article>

        <article className="packet-inspector">
          <div className="section-title compact">
            <h2>Packet bytes</h2>
            <span>{runtime?.status}</span>
          </div>
          <div className="packet-metrics">
            <span><small>sequence</small><b>{runtime?.sequence ?? 0}</b></span>
            <span><small>accepted</small><b>{runtime?.sent ?? 0}</b></span>
            <span><small>dropped</small><b>{runtime?.dropped ?? 0}</b></span>
            <span><small>bytes</small><b>{packet.length}</b></span>
          </div>
          <div className="hex-grid">
            {packet.slice(0, 256).map((byte, index) => (
              <span key={`${index}-${byte}`}>
                <small>{index.toString(16).padStart(3, "0")}</small>
                <b>{Number(byte).toString(16).padStart(2, "0").toUpperCase()}</b>
              </span>
            ))}
            {packet.length === 0 && (
              <p>Step one tick to create this packet.</p>
            )}
          </div>
          <div className="packet-note">
            <strong>Last route values</strong>
            <code>{(trace?.values ?? []).slice(0, 32).join(" ") || "No due frame"}</code>
          </div>
        </article>
      </section>
    </div>
  );
}
