import { useMemo, useState } from "react";
import { useSimulationStore } from "../state/store.js";

export function BuildPanel() {
  const state = useSimulationStore((store) => store.timeline.present);
  const dispatch = useSimulationStore((store) => store.dispatch);
  const [area, setArea] = useState("looks");
  const [lookId, setLookId] = useState(state.project.looks[0].id);
  const [matrixId, setMatrixId] = useState(state.project.matrices[0].id);
  const [scriptId, setScriptId] = useState(state.project.scripts[0].id);
  const look = state.project.looks.find((candidate) => candidate.id === lookId);
  const matrix = state.project.matrices.find(
    (candidate) => candidate.id === matrixId,
  );
  const script = state.project.scripts.find(
    (candidate) => candidate.id === scriptId,
  );

  return (
    <div className="build-layout">
      <section className="panel-section build-intro">
        <p className="eyebrow">off the tick</p>
        <h1>Build data. Compile plans.</h1>
        <p>
          Looks, sequences, effects and scripts stay readable. The tick sees
          only channel offers.
        </p>
        <div className="segment-control" role="tablist" aria-label="Builder">
          {["looks", "matrix", "scripts"].map((item) => (
            <button
              className={area === item ? "is-active" : ""}
              key={item}
              onClick={() => setArea(item)}
              role="tab"
              type="button"
            >
              {item}
            </button>
          ))}
        </div>
      </section>

      {area === "looks" && (
        <section className="build-grid">
          <article className="library-list">
            <div className="section-title compact">
              <h2>Looks</h2>
              <span>{state.project.looks.length} plans</span>
            </div>
            {state.project.looks.map((candidate) => (
              <button
                className={candidate.id === lookId ? "is-active" : ""}
                key={candidate.id}
                onClick={() => setLookId(candidate.id)}
                style={{ "--look": candidate.color }}
                type="button"
              >
                <i />
                <span>
                  <strong>{candidate.name}</strong>
                  <small>{candidate.kind}</small>
                </span>
                <b>{candidate.plan.values?.length ?? candidate.plan.curves?.length ?? "8x4"}</b>
              </button>
            ))}
          </article>
          <article className="look-editor">
            <div className="editor-heading">
              <div>
                <span className="section-number">01</span>
                <h2>{look.name}</h2>
              </div>
              <button
                className="accent-button"
                onClick={() =>
                  dispatch({
                    type: "StartLook",
                    lookId: look.id,
                    rank: "manual",
                  })
                }
                type="button"
              >
                Try look
              </button>
            </div>
            <div className="look-plan-meta">
              <span>{look.kind}</span>
              <span>{look.plan.kind}</span>
              <span>channel values</span>
            </div>
            {look.plan.kind === "step" && (
              <StepEditor dispatch={dispatch} look={look} state={state} />
            )}
            {look.plan.kind === "sequence" && (
              <SequenceEditor
                dispatch={dispatch}
                look={look}
                state={state}
              />
            )}
            {look.plan.kind === "matrix" && (
              <div className="notice-card">
                This look reads the live matrix plan. Open Matrix to change
                cells and its generated motion.
                <button onClick={() => setArea("matrix")} type="button">
                  Open matrix
                </button>
              </div>
            )}
          </article>
        </section>
      )}

      {area === "matrix" && (
        <MatrixEditor
          dispatch={dispatch}
          matrix={matrix}
          matrixes={state.project.matrices}
          onSelect={setMatrixId}
          state={state}
        />
      )}

      {area === "scripts" && (
        <ScriptEditor
          dispatch={dispatch}
          onSelect={setScriptId}
          script={script}
          scripts={state.project.scripts}
          state={state}
        />
      )}
    </div>
  );
}

function StepEditor({ dispatch, look, state }) {
  return (
    <div className="step-value-list">
      {look.plan.values.map((entry, index) => {
        const channel = state.project.channels.find(
          (candidate) => candidate.channel === entry.channel,
        );
        return (
          <article key={`${entry.channel}-${index}`}>
            <span>{entry.channel + 1}</span>
            <div>
              <strong>{channel?.name ?? `Channel ${entry.channel + 1}`}</strong>
              <small>{channel?.fixture ?? "raw channel"}</small>
            </div>
            <input
              aria-label={`${channel?.name ?? "Channel"} value`}
              max="255"
              min="0"
              onChange={(event) =>
                dispatch({
                  type: "SetLookValues",
                  lookId: look.id,
                  values: look.plan.values.map((value, at) =>
                    at === index
                      ? { ...value, value: Number(event.target.value) }
                      : value,
                  ),
                })
              }
              type="range"
              value={entry.value}
            />
            <b>{entry.value}</b>
          </article>
        );
      })}
    </div>
  );
}

function SequenceEditor({ dispatch, look, state }) {
  return (
    <div className="sequence-editor">
      {look.plan.curves.map((curve, curveIndex) => (
        <article key={curve.channels?.join("-") ?? curve.channel}>
          <header>
            <span>
              ch{" "}
              {(curve.channels?.[0] ?? curve.channel) + 1}
              {curve.word ? ` + ${(curve.channels?.[1] ?? 0) + 1}` : ""}
            </span>
            <strong>
              {state.project.channels.find(
                (channel) =>
                  channel.channel === (curve.channels?.[0] ?? curve.channel),
              )?.name ?? "Channel"}
            </strong>
            <small>{curve.durationBeats} beats</small>
          </header>
          <div className="knot-list">
            {curve.knots.map((knot, knotIndex) => (
              <div key={`${knot.atBeat}-${knotIndex}`}>
                <label>
                  Beat
                  <input
                    min="0"
                    onChange={(event) =>
                      dispatch({
                        type: "SetCurveKnot",
                        lookId: look.id,
                        curveIndex,
                        knotIndex,
                        knot: { atBeat: Number(event.target.value) },
                      })
                    }
                    step="0.25"
                    type="number"
                    value={knot.atBeat}
                  />
                </label>
                <label>
                  Value
                  <input
                    max="65535"
                    min="0"
                    onChange={(event) =>
                      dispatch({
                        type: "SetCurveKnot",
                        lookId: look.id,
                        curveIndex,
                        knotIndex,
                        knot: { value: Number(event.target.value) },
                      })
                    }
                    type="number"
                    value={knot.value}
                  />
                </label>
                <select
                  aria-label="Knot curve"
                  onChange={(event) =>
                    dispatch({
                      type: "SetCurveKnot",
                      lookId: look.id,
                      curveIndex,
                      knotIndex,
                      knot: { curve: event.target.value },
                    })
                  }
                  value={knot.curve}
                >
                  <option value="hold">Hold</option>
                  <option value="linear">Linear</option>
                  <option value="gap">Gap</option>
                </select>
              </div>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}

function MatrixEditor({ dispatch, matrix, matrixes, onSelect, state }) {
  const pixels = matrix.width * matrix.height;
  const colors = useMemo(
    () =>
      Array.from({ length: pixels }, (_, pixel) => {
        const channel = matrix.startChannel + pixel * 3;
        return `rgb(${state.frame?.values?.[channel] ?? 0} ${state.frame?.values?.[channel + 1] ?? 0} ${state.frame?.values?.[channel + 2] ?? 0})`;
      }),
    [matrix.startChannel, pixels, state.frame?.values],
  );

  function setMatrix(changes) {
    dispatch({
      type: "SetMatrix",
      matrixId: matrix.id,
      matrix: changes,
    });
  }

  return (
    <section className="matrix-layout">
      <article className="matrix-stage">
        <div className="section-title">
          <div>
            <span className="section-number">02</span>
            <h2>Matrix</h2>
          </div>
          <select
            aria-label="Matrix"
            onChange={(event) => onSelect(event.target.value)}
            value={matrix.id}
          >
            {matrixes.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </select>
        </div>
        <div
          className="pixel-stage"
          style={{
            gridTemplateColumns: `repeat(${matrix.width}, minmax(18px, 1fr))`,
          }}
        >
          {colors.map((color, index) => (
            <span
              key={index}
              style={{ "--pixel": color }}
              title={`Pixel ${index + 1}: ${color}`}
            />
          ))}
        </div>
        <button
          className="accent-button matrix-play"
          onClick={() =>
            dispatch({
              type: "StartLook",
              lookId: matrix.lookId,
              rank: "autopilot",
            })
          }
          type="button"
        >
          Play matrix
        </button>
      </article>
      <article className="matrix-controls">
        <div className="parameter-grid">
          <label>
            Width
            <input
              max="256"
              min="1"
              onChange={(event) =>
                setMatrix({ width: Number(event.target.value) })
              }
              type="number"
              value={matrix.width}
            />
          </label>
          <label>
            Height
            <input
              max="256"
              min="1"
              onChange={(event) =>
                setMatrix({ height: Number(event.target.value) })
              }
              type="number"
              value={matrix.height}
            />
          </label>
          <label>
            Start channel
            <input
              min="0"
              onChange={(event) =>
                setMatrix({ startChannel: Number(event.target.value) })
              }
              type="number"
              value={matrix.startChannel}
            />
          </label>
          <label>
            Pattern
            <select
              onChange={(event) => setMatrix({ pattern: event.target.value })}
              value={matrix.pattern}
            >
              <option value="chase">Chase</option>
              <option value="wave">Wave</option>
              <option value="stripes">Stripes</option>
              <option value="plasma">Plasma</option>
              <option value="sparkle">Sparkle</option>
            </select>
          </label>
          <label>
            Speed
            <input
              max="8"
              min="0.25"
              onChange={(event) =>
                setMatrix({ speed: Number(event.target.value) })
              }
              step="0.25"
              type="number"
              value={matrix.speed}
            />
          </label>
          <label>
            Colour
            <input
              onChange={(event) => {
                const hex = event.target.value.slice(1);
                const color = [
                  Number.parseInt(hex.slice(0, 2), 16),
                  Number.parseInt(hex.slice(2, 4), 16),
                  Number.parseInt(hex.slice(4, 6), 16),
                ];
                setMatrix({
                  color,
                  colours: [color, matrix.colours?.[1] ?? [53, 230, 255]],
                });
              }}
              type="color"
              value={toHex(matrix.color)}
            />
          </label>
          <label>
            Second colour
            <input
              onChange={(event) => {
                const hex = event.target.value.slice(1);
                const color = [
                  Number.parseInt(hex.slice(0, 2), 16),
                  Number.parseInt(hex.slice(2, 4), 16),
                  Number.parseInt(hex.slice(4, 6), 16),
                ];
                setMatrix({
                  colours: [matrix.colours?.[0] ?? matrix.color, color],
                });
              }}
              type="color"
              value={toHex(matrix.colours?.[1] ?? matrix.color)}
            />
          </label>
          <label>
            Measure
            <input
              max="32"
              min="1"
              onChange={(event) =>
                setMatrix({ measure: Number(event.target.value) })
              }
              type="number"
              value={matrix.measure ?? 4}
            />
          </label>
          {(matrix.pattern === "wave" || matrix.pattern === "stripes") && (
            <label>
              Direction
              <select
                onChange={(event) => setMatrix({ direction: event.target.value })}
                value={matrix.direction ?? "Right"}
              >
                <option>Right</option>
                <option>Left</option>
                <option>Down</option>
                <option>Up</option>
              </select>
            </label>
          )}
          {matrix.pattern === "wave" && (
            <label>
              Spread
              <input
                max="100"
                min="0"
                onChange={(event) =>
                  setMatrix({ spread: Number(event.target.value) })
                }
                type="number"
                value={matrix.spread ?? 100}
              />
            </label>
          )}
          {matrix.pattern === "stripes" && (
            <label>
              Stripe size
              <input
                max="64"
                min="1"
                onChange={(event) =>
                  setMatrix({ size: Number(event.target.value) })
                }
                type="number"
                value={matrix.size ?? 4}
              />
            </label>
          )}
          {matrix.pattern === "plasma" && (
            <label>
              Plasma scale
              <input
                max="8"
                min="1"
                onChange={(event) =>
                  setMatrix({ scale: Number(event.target.value) })
                }
                type="number"
                value={matrix.scale ?? 1}
              />
            </label>
          )}
          {matrix.pattern === "sparkle" && (
            <>
              <label>
                Density
                <input
                  max="100"
                  min="1"
                  onChange={(event) =>
                    setMatrix({ density: Number(event.target.value) })
                  }
                  type="number"
                  value={matrix.density ?? 10}
                />
              </label>
              <label>
                Rate
                <input
                  max="8"
                  min="1"
                  onChange={(event) =>
                    setMatrix({ rate: Number(event.target.value) })
                  }
                  type="number"
                  value={matrix.rate ?? 4}
                />
              </label>
              <label>
                Fade
                <select
                  onChange={(event) => setMatrix({ fade: event.target.value })}
                  value={matrix.fade ?? "On"}
                >
                  <option>On</option>
                  <option>Off</option>
                </select>
              </label>
              <label>
                Seed
                <input
                  max="65535"
                  min="0"
                  onChange={(event) =>
                    setMatrix({ seed: Number(event.target.value) })
                  }
                  type="number"
                  value={matrix.seed ?? 7}
                />
              </label>
              <label>
                Background
                <select
                  onChange={(event) =>
                    setMatrix({ background: event.target.value })
                  }
                  value={matrix.background ?? "Black"}
                >
                  <option>Black</option>
                  <option>Through</option>
                </select>
              </label>
            </>
          )}
        </div>
        <details className="advanced-json">
          <summary>All matrix and effect parameters</summary>
          <textarea
            defaultValue={JSON.stringify(matrix, null, 2)}
            key={`${matrix.id}-${JSON.stringify(matrix)}`}
            onBlur={(event) => {
              try {
                setMatrix(JSON.parse(event.target.value));
              } catch {
                dispatch({
                  type: "RefuseCommand",
                  reason: "Matrix parameters must be valid JSON.",
                });
              }
            }}
            rows="14"
          />
        </details>
      </article>
    </section>
  );
}

function ScriptEditor({ dispatch, onSelect, script, scripts, state }) {
  const [drafts, setDrafts] = useState({});
  const active = state.performance.activeScripts.some(
    (candidate) => candidate.scriptId === script.id,
  );
  return (
    <section className="script-layout">
      <article className="script-list">
        <div className="section-title compact">
          <h2>Scripts</h2>
          <span>ordinary commands only</span>
        </div>
        {scripts.map((candidate) => (
          <button
            className={candidate.id === script.id ? "is-active" : ""}
            key={candidate.id}
            onClick={() => onSelect(candidate.id)}
            type="button"
          >
            <strong>{candidate.name}</strong>
            <small>
              {candidate.events.length} events / {candidate.lengthBeats} beats
            </small>
          </button>
        ))}
        <button
          className="accent-button"
          onClick={() =>
            dispatch({
              type: active ? "StopScript" : "StartScript",
              scriptId: script.id,
            })
          }
          type="button"
        >
          {active ? "Stop" : "Run"} {script.name}
        </button>
      </article>
      <article className="script-events">
        <div className="section-title">
          <div>
            <span className="section-number">03</span>
            <h2>{script.name}</h2>
          </div>
          <span className="hint">{script.loop ? "loop" : "once"}</span>
        </div>
        {script.events.map((event, index) => {
          const text = drafts[`${script.id}-${index}`] ?? JSON.stringify(event.command);
          return (
            <div className="script-event" key={`${event.atBeat}-${index}`}>
              <label>
                Beat
                <input
                  min="0"
                  onChange={(eventInput) =>
                    dispatch({
                      type: "SetScriptEvent",
                      scriptId: script.id,
                      eventIndex: index,
                      event: { atBeat: Number(eventInput.target.value) },
                    })
                  }
                  step="0.25"
                  type="number"
                  value={event.atBeat}
                />
              </label>
              <textarea
                aria-label={`Script event ${index + 1} command`}
                onChange={(eventInput) =>
                  setDrafts((current) => ({
                    ...current,
                    [`${script.id}-${index}`]: eventInput.target.value,
                  }))
                }
                rows="3"
                value={text}
              />
              <button
                onClick={() => {
                  try {
                    const command = JSON.parse(text);
                    dispatch({
                      type: "SetScriptEvent",
                      scriptId: script.id,
                      eventIndex: index,
                      event: { command },
                    });
                    setDrafts((current) => {
                      const next = { ...current };
                      delete next[`${script.id}-${index}`];
                      return next;
                    });
                  } catch {
                    dispatch({
                      type: "RefuseCommand",
                      reason: "Script command must be valid JSON.",
                    });
                  }
                }}
                type="button"
              >
                Apply
              </button>
            </div>
          );
        })}
      </article>
    </section>
  );
}

function toHex(color) {
  return `#${color
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
}
