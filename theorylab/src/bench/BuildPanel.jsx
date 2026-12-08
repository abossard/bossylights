import { createSignal, For, Index, Match, Show, Switch } from "solid-js";
import {
  Button,
  Fader,
  Field,
  Item,
  named,
  Picker,
  Status,
} from "../../../ui/src/kit/index.ts";
import { useLab } from "../state/solid.js";
import { labStore } from "../state/store.js";

const AREAS = [
  ["Looks", "looks"],
  ["Matrix", "matrix"],
  ["Scripts", "scripts"],
];

const CURVES = [
  ["Hold", "hold"],
  ["Linear", "linear"],
  ["Gap", "gap"],
];

const dispatch = (command) => labStore.getState().dispatch(command);

export function BuildPanel() {
  const state = useLab(labStore, (s) => s.timeline.present);
  const [area, setArea] = createSignal("looks");
  const [lookId, setLookId] = createSignal(state().project.looks[0].id);
  const [matrixId, setMatrixId] = createSignal(state().project.matrices[0].id);
  const [scriptId, setScriptId] = createSignal(state().project.scripts[0].id);
  const look = () =>
    state().project.looks.find((candidate) => candidate.id === lookId());
  const matrix = () =>
    state().project.matrices.find((candidate) => candidate.id === matrixId());
  const script = () =>
    state().project.scripts.find((candidate) => candidate.id === scriptId());

  return (
    <div class="build-layout">
      <section class="bench-hero">
        <h1>Build data. Compile plans.</h1>
        <p>
          Looks, sequences, effects and scripts stay easy to read. The tick
          sees only channel offers.
        </p>
        <Picker
          kind="tabs"
          label="Builder"
          options={named(AREAS.map(([name]) => name))}
          picked={AREAS.find(([, id]) => id === area())[0]}
          onPick={(name) => setArea(AREAS.find(([label]) => label === name)[1])}
        />
      </section>

      <Switch>
        <Match when={area() === "looks"}>
          <section class="build-grid">
            <article class="library-list">
              <header class="section-title">
                <h2>Looks</h2>
                <span>{state().project.looks.length} plans</span>
              </header>
              <For each={state().project.looks}>
                {(candidate) => (
                  <Item
                    kind="row"
                    title={candidate.name}
                    sub={candidate.kind}
                    swatch={candidate.color}
                    marks={[
                      {
                        kind: "value",
                        label: String(
                          candidate.plan.values?.length ??
                            candidate.plan.curves?.length ??
                            "8x4",
                        ),
                      },
                    ]}
                    standing={candidate.id === lookId() ? "picked" : "plain"}
                    onPress={() => setLookId(candidate.id)}
                  />
                )}
              </For>
            </article>
            <article class="bench-section">
              <header class="section-title">
                <h2>{look().name}</h2>
                <Button
                  label="Try look"
                  filled
                  onPress={() =>
                    dispatch({
                      type: "StartLook",
                      lookId: look().id,
                      rank: "manual",
                    })
                  }
                />
              </header>
              <div class="button-row">
                <Status kind="pill" label={look().kind} />
                <Status kind="pill" label={look().plan.kind} />
                <Status kind="pill" label="channel values" />
              </div>
              <Switch>
                <Match when={look().plan.kind === "step"}>
                  <StepEditor look={look()} state={state()} />
                </Match>
                <Match when={look().plan.kind === "sequence"}>
                  <SequenceEditor look={look()} state={state()} />
                </Match>
                <Match when={look().plan.kind === "matrix"}>
                  <div class="notice-card">
                    <p>
                      This look reads the live matrix plan. Open the matrix to
                      change cells and motion.
                    </p>
                    <Button label="Open matrix" onPress={() => setArea("matrix")} />
                  </div>
                </Match>
              </Switch>
            </article>
          </section>
        </Match>
        <Match when={area() === "matrix"}>
          <MatrixEditor
            matrix={matrix()}
            matrixes={state().project.matrices}
            onSelect={setMatrixId}
            state={state()}
          />
        </Match>
        <Match when={area() === "scripts"}>
          <ScriptEditor
            onSelect={setScriptId}
            script={script()}
            scripts={state().project.scripts}
            state={state()}
          />
        </Match>
      </Switch>
    </div>
  );
}

function StepEditor(props) {
  return (
    <div class="fader-row">
      <Index each={props.look.plan.values}>
        {(entry, index) => {
          const channel = () =>
            props.state.project.channels.find(
              (candidate) => candidate.channel === entry().channel,
            );
          return (
            <Fader
              label={`${channel()?.name ?? `Channel ${entry().channel + 1}`} value`}
              most={255}
              value={entry().value}
              onChange={(value) =>
                dispatch({
                  type: "SetLookValues",
                  lookId: props.look.id,
                  values: props.look.plan.values.map((current, at) =>
                    at === index ? { ...current, value } : current,
                  ),
                })
              }
            />
          );
        }}
      </Index>
    </div>
  );
}

function SequenceEditor(props) {
  return (
    <div class="sequence-editor">
      <Index each={props.look.plan.curves}>
        {(curve, curveIndex) => {
          const first = () => curve().channels?.[0] ?? curve().channel;
          return (
            <article class="bench-card">
              <header class="section-title">
                <h3>
                  {props.state.project.channels.find(
                    (channel) => channel.channel === first(),
                  )?.name ?? "Channel"}
                </h3>
                <span>
                  Ch {first() + 1}
                  {curve().word ? ` + ${(curve().channels?.[1] ?? 0) + 1}` : ""},{" "}
                  {curve().durationBeats} beats
                </span>
              </header>
              <Index each={curve().knots}>
                {(knot, knotIndex) => {
                  const setKnot = (changes) =>
                    dispatch({
                      type: "SetCurveKnot",
                      lookId: props.look.id,
                      curveIndex,
                      knotIndex,
                      knot: changes,
                    });
                  return (
                    <div class="field-grid">
                      <Field
                        kind="text"
                        label="Beat"
                        value={String(knot().atBeat)}
                        saves="enter or leave"
                        onText={(text) => setKnot({ atBeat: Number(text) })}
                      />
                      <Field
                        kind="text"
                        label="Value"
                        value={String(knot().value)}
                        saves="enter or leave"
                        onText={(text) => setKnot({ value: Number(text) })}
                      />
                      <div class="k-field">
                        <span class="k-field-label" aria-hidden="true">
                          Knot curve
                        </span>
                        <Picker
                          kind="segments"
                          label="Knot curve"
                          options={named(CURVES.map(([name]) => name))}
                          picked={
                            CURVES.find(([, id]) => id === knot().curve)?.[0] ?? ""
                          }
                          onPick={(name) =>
                            setKnot({
                              curve: CURVES.find(([label]) => label === name)[1],
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                }}
              </Index>
            </article>
          );
        }}
      </Index>
    </div>
  );
}

function MatrixEditor(props) {
  const colours = () =>
    Array.from(
      { length: props.matrix.width * props.matrix.height },
      (_, pixel) => {
        const channel = props.matrix.startChannel + pixel * 3;
        const values = props.state.frame?.values;
        return `rgb(${values?.[channel] ?? 0} ${values?.[channel + 1] ?? 0} ${values?.[channel + 2] ?? 0})`;
      },
    );

  function setMatrix(changes) {
    dispatch({ type: "SetMatrix", matrixId: props.matrix.id, matrix: changes });
  }

  function fromHex(text) {
    const hex = text.slice(1);
    return [
      Number.parseInt(hex.slice(0, 2), 16),
      Number.parseInt(hex.slice(2, 4), 16),
      Number.parseInt(hex.slice(4, 6), 16),
    ];
  }

  const number = (label, key, fallback) => (
    <Field
      kind="text"
      label={label}
      value={String(props.matrix[key] ?? fallback)}
      saves="enter or leave"
      onText={(text) => setMatrix({ [key]: Number(text) })}
    />
  );

  const choice = (label, key, options, fallback) => (
    <div class="k-field">
      <span class="k-field-label" aria-hidden="true">
        {label}
      </span>
      <Picker
        kind="segments"
        label={label}
        options={named(options)}
        picked={props.matrix[key] ?? fallback}
        onPick={(name) => setMatrix({ [key]: name })}
      />
    </div>
  );

  return (
    <section class="matrix-layout">
      <article class="bench-section">
        <header class="section-title">
          <h2>Matrix</h2>
          <Picker
            kind="list"
            label="Matrix"
            options={named(props.matrixes.map((candidate) => candidate.name))}
            picked={props.matrix.name}
            onPick={(name) =>
              props.onSelect(
                props.matrixes.find((candidate) => candidate.name === name).id,
              )
            }
          />
        </header>
        <div
          class="pixel-stage"
          style={{
            "grid-template-columns": `repeat(${props.matrix.width}, minmax(18px, 1fr))`,
          }}
        >
          <Index each={colours()}>
            {(colour, index) => (
              <span
                style={{ background: colour() }}
                title={`Pixel ${index + 1}: ${colour()}`}
              />
            )}
          </Index>
        </div>
        <Button
          label="Play matrix"
          filled
          onPress={() =>
            dispatch({
              type: "StartLook",
              lookId: props.matrix.lookId,
              rank: "autopilot",
            })
          }
        />
      </article>
      <article class="bench-section">
        <div class="field-grid">
          {number("Width", "width")}
          {number("Height", "height")}
          {number("Start channel", "startChannel")}
          <label class="k-field">
            <span class="k-field-label">Pattern</span>
            <select
              class="k-input"
              value={props.matrix.pattern}
              onChange={(event) => setMatrix({ pattern: event.target.value })}
            >
              <option value="chase">Chase</option>
              <option value="wave">Wave</option>
              <option value="stripes">Stripes</option>
              <option value="plasma">Plasma</option>
              <option value="sparkle">Sparkle</option>
            </select>
          </label>
          {number("Speed", "speed")}
          <label class="k-field">
            <span class="k-field-label">Colour</span>
            <input
              class="k-input colour-input"
              type="color"
              value={toHex(props.matrix.color)}
              onChange={(event) => {
                const color = fromHex(event.target.value);
                setMatrix({
                  color,
                  colours: [color, props.matrix.colours?.[1] ?? [53, 230, 255]],
                });
              }}
            />
          </label>
          <label class="k-field">
            <span class="k-field-label">Second colour</span>
            <input
              class="k-input colour-input"
              type="color"
              value={toHex(props.matrix.colours?.[1] ?? props.matrix.color)}
              onChange={(event) =>
                setMatrix({
                  colours: [
                    props.matrix.colours?.[0] ?? props.matrix.color,
                    fromHex(event.target.value),
                  ],
                })
              }
            />
          </label>
          {number("Measure", "measure", 4)}
          <Show
            when={
              props.matrix.pattern === "wave" ||
              props.matrix.pattern === "stripes"
            }
          >
            {choice("Direction", "direction", ["Right", "Left", "Down", "Up"], "Right")}
          </Show>
          <Show when={props.matrix.pattern === "wave"}>
            {number("Spread", "spread", 100)}
          </Show>
          <Show when={props.matrix.pattern === "stripes"}>
            {number("Stripe size", "size", 4)}
          </Show>
          <Show when={props.matrix.pattern === "plasma"}>
            {number("Plasma scale", "scale", 1)}
          </Show>
          <Show when={props.matrix.pattern === "sparkle"}>
            {number("Density", "density", 10)}
            {number("Rate", "rate", 4)}
            {choice("Fade", "fade", ["On", "Off"], "On")}
            {number("Seed", "seed", 7)}
            {choice("Background", "background", ["Black", "Through"], "Black")}
          </Show>
        </div>
        <details class="bench-details">
          <summary>All matrix and effect parameters</summary>
          <textarea
            class="code-text"
            aria-label="Matrix parameters as JSON"
            rows="14"
            value={JSON.stringify(props.matrix, null, 2)}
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
          />
        </details>
      </article>
    </section>
  );
}

function ScriptEditor(props) {
  const [drafts, setDrafts] = createSignal({});
  const active = () =>
    props.state.performance.activeScripts.some(
      (candidate) => candidate.scriptId === props.script.id,
    );
  return (
    <section class="script-layout">
      <article class="library-list">
        <header class="section-title">
          <h2>Scripts</h2>
          <span>Ordinary commands only</span>
        </header>
        <For each={props.scripts}>
          {(candidate) => (
            <Item
              kind="row"
              title={candidate.name}
              sub={`${candidate.events.length} events, ${candidate.lengthBeats} beats`}
              standing={candidate.id === props.script.id ? "picked" : "plain"}
              onPress={() => props.onSelect(candidate.id)}
            />
          )}
        </For>
        <Button
          kind="toggle"
          label={`Run ${props.script.name}`}
          state={active() ? "on" : "off"}
          onPress={() =>
            dispatch({
              type: active() ? "StopScript" : "StartScript",
              scriptId: props.script.id,
            })
          }
        />
      </article>
      <article class="bench-section">
        <header class="section-title">
          <h2>{props.script.name}</h2>
          <span>{props.script.loop ? "Loop" : "Once"}</span>
        </header>
        <Index each={props.script.events}>
          {(event, index) => {
            const key = () => `${props.script.id}-${index}`;
            const text = () =>
              drafts()[key()] ?? JSON.stringify(event().command);
            return (
              <div class="script-event">
                <Field
                  kind="text"
                  label="Beat"
                  value={String(event().atBeat)}
                  saves="enter or leave"
                  onText={(beat) =>
                    dispatch({
                      type: "SetScriptEvent",
                      scriptId: props.script.id,
                      eventIndex: index,
                      event: { atBeat: Number(beat) },
                    })
                  }
                />
                <textarea
                  class="code-text"
                  aria-label={`Script event ${index + 1} command`}
                  rows="3"
                  value={text()}
                  onInput={(input) =>
                    setDrafts((current) => ({
                      ...current,
                      [key()]: input.target.value,
                    }))
                  }
                />
                <Button
                  label="Apply"
                  onPress={() => {
                    try {
                      const command = JSON.parse(text());
                      dispatch({
                        type: "SetScriptEvent",
                        scriptId: props.script.id,
                        eventIndex: index,
                        event: { command },
                      });
                      setDrafts((current) => {
                        const next = { ...current };
                        delete next[key()];
                        return next;
                      });
                    } catch {
                      dispatch({
                        type: "RefuseCommand",
                        reason: "Script command must be valid JSON.",
                      });
                    }
                  }}
                />
              </div>
            );
          }}
        </Index>
      </article>
    </section>
  );
}

function toHex(color) {
  return `#${color
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
}
