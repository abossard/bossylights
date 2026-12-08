import { useMemo, useState } from "react";
import {
  buildContributionRows,
  findCurvePeak,
  getAfterMixModifiers,
  getMixContext,
  removeLookChannelTarget,
  replaceLookChannelValue,
} from "../engine/look-stack.js";
import "./look-stack.css";

export function LookStack({
  state,
  patch,
  selectedFixtureId,
  onSelectFixture,
  dispatch,
}) {
  const fixtures = patch?.fixtures ?? [];
  const fixture =
    fixtures.find((candidate) => candidate.id === selectedFixtureId) ??
    fixtures.find((candidate) => candidate.id === "strip1") ??
    fixtures[0] ??
    null;
  const [selectionByFixture, setSelectionByFixture] = useState({});
  const [expandedRow, setExpandedRow] = useState(null);
  const [targetOpen, setTargetOpen] = useState(false);
  const rules = useMemo(
    () => fixtureRules(patch, fixture),
    [fixture, patch],
  );
  const selectedRule = selectRule(
    rules,
    selectionByFixture[fixture?.id],
  );
  const selectedChannel = selectedRule?.channel;
  const context = selectedRule
    ? getMixContext(state, selectedChannel, patch)
    : null;
  const frame = state?.frame ?? {};
  const outputValue = Number.isFinite(frame.values?.[selectedChannel])
    ? frame.values[selectedChannel]
    : selectedRule?.rest ?? 0;
  const rows = selectedRule
    ? buildContributionRows(state, selectedChannel, patch)
    : [];
  const modifiers = selectedRule
    ? getAfterMixModifiers(state, selectedChannel, patch)
    : [];
  const preview = selectedRule
    ? previewFor(state, rules, selectedRule)
    : defaultPreview();
  const peakControl = selectedRule
    ? sequencePeakControl(state, context)
    : null;
  const activePeakInRows =
    peakControl &&
    rows.some((row) => row.lookId === peakControl.look.id);

  function remember(channel) {
    if (!fixture) return;
    setSelectionByFixture((current) => ({
      ...current,
      [fixture.id]: channel,
    }));
    setExpandedRow(null);
    setTargetOpen(false);
  }

  function changeFixture(fixtureId) {
    setExpandedRow(null);
    setTargetOpen(false);
    onSelectFixture?.(fixtureId);
  }

  return (
    <section
      aria-labelledby="look-stack-title"
      className="look-stack"
      data-testid="look-stack"
    >
      <header className="look-stack-heading">
        <div>
          <p className="look-stack-kicker">Live mix</p>
          <h2 id="look-stack-title">Look stack</h2>
        </div>
        <p>Manual &gt; show &gt; autopilot</p>
      </header>

      <div
        className="look-stack-output"
        style={{
          "--look-stack-level": `${(outputValue / 255) * 100}%`,
          "--look-stack-preview": preview,
        }}
      >
        <div aria-hidden="true" className="look-stack-swatch" />
        <div className="look-stack-output-value">
          <span>Final raw value</span>
          <output
            aria-label="Final raw value"
            data-testid="stack-output"
          >
            {Math.round(outputValue)}
          </output>
          <small>/ 255</small>
        </div>
        <div
          aria-label={`${attributeLabel(fixture, selectedRule)} level`}
          aria-valuemax="255"
          aria-valuemin="0"
          aria-valuenow={Math.round(outputValue)}
          className="look-stack-bar"
          role="meter"
        >
          <span />
        </div>
        <p className="look-stack-target">
          {fixture?.name ?? "No fixture"}
          <span aria-hidden="true"> / </span>
          {attributeLabel(fixture, selectedRule)}
          {context?.pair && <small> · paired word</small>}
        </p>
      </div>

      <div className="look-stack-pickers">
        <label>
          Fixture
          <select
            aria-label="Fixture"
            onChange={(event) => changeFixture(event.target.value)}
            value={fixture?.id ?? ""}
          >
            {fixtures.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </select>
        </label>
        {pixelNavigation(
          fixture,
          rules,
          selectedRule,
          remember,
        )}
        <label>
          Attribute
          <select
            aria-label="Attribute"
            onChange={(event) => remember(Number(event.target.value))}
            value={selectedRule?.channel ?? ""}
          >
            {attributesForRule(rules, selectedRule).map((rule) => (
              <option key={rule.channel} value={rule.channel}>
                {compactAttributeName(rule)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section
        aria-labelledby="look-stack-contributions"
        className="look-stack-contributions"
      >
        <div className="look-stack-section-title">
          <h3 id="look-stack-contributions">Contributions</h3>
          <span>{rows.length}</span>
        </div>
        <p className="look-stack-policy">
          Rank and the channel rule decide the mix, not row order.
        </p>
        <div className="look-stack-rows">
          {rows.map((row) => (
            <ContributionRow
              dispatch={dispatch}
              expanded={expandedRow === row.id}
              key={row.id}
              onExpand={() => {
                setTargetOpen(false);
                setExpandedRow((current) =>
                  current === row.id ? null : row.id,
                );
              }}
              peakControl={row.lookId === peakControl?.look.id
                ? peakControl
                : null}
              row={row}
              state={state}
              targetRule={selectedRule}
            />
          ))}
        </div>
      </section>

      {modifiers.length > 0 && (
        <section
          aria-labelledby="look-stack-after-mix"
          className="look-stack-modifiers"
        >
          <h3 id="look-stack-after-mix">After mix</h3>
          <ul>
            {modifiers.map((modifier) => (
              <li key={modifier.id}>
                <strong>{modifier.name}</strong>
                <span>{modifier.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {selectedRule && (
        <StepTargetEditor
          dispatch={dispatch}
          onToggle={() => {
            setExpandedRow(null);
            setTargetOpen((value) => !value);
          }}
          open={targetOpen}
          selectedRule={selectedRule}
          state={state}
        />
      )}
      {peakControl && !activePeakInRows && (
        <SequencePeakEditor
          control={peakControl}
          dispatch={dispatch}
        />
      )}
    </section>
  );
}

function ContributionRow({
  dispatch,
  expanded,
  onExpand,
  peakControl,
  row,
  state,
  targetRule,
}) {
  const look = authoredLook(state, row);
  const step = look?.plan.kind === "step";
  const editable = step || peakControl;
  const status = row.result;
  const controlId = `look-stack-editor-${safeId(row.id)}`;
  const targetChannel = targetRule.channel;

  return (
    <article
      className={`look-stack-row is-${status.toLowerCase()}`}
      data-look-id={row.lookId ?? ""}
      data-look-name={row.name}
      data-result={status.toLowerCase()}
      data-testid="look-stack-row"
    >
      <div className="look-stack-row-main">
        <div className="look-stack-source">
          <span className="look-stack-rank">
            {rankName(row.rank)}
          </span>
          {editable ? (
            <button
              aria-controls={controlId}
              aria-expanded={expanded}
              className="look-stack-title"
              data-testid="look-stack-edit-toggle"
              onClick={onExpand}
              type="button"
            >
              {row.name}
            </button>
          ) : (
            <strong className="look-stack-title">{row.name}</strong>
          )}
          <small>{row.kind}</small>
        </div>
        <div className="look-stack-offer">
          <span>Offered</span>
          <output
            aria-label={`${row.name} offered value`}
            data-offered-value={String(row.offeredValue ?? "")}
            data-testid="look-stack-offered-value"
            data-word-value={String(row.wordValue ?? "")}
          >
            {offeredLabel(row)}
          </output>
        </div>
        <output
          aria-label={`${row.name} result`}
          className="look-stack-result"
          data-testid="look-stack-row-result"
        >
          {status}
        </output>
      </div>
      <p className="look-stack-reason">{row.reason}</p>
      {expanded && step && (
        <div className="look-stack-editor" id={controlId}>
          <label>
            Look value
            <input
              aria-label="Look value"
              data-testid="look-stack-look-value"
              max="255"
              min="0"
              onChange={(event) =>
                dispatch({
                  type: "SetLookValues",
                  lookId: look.id,
                  values: replaceLookChannelValue(
                    look,
                    targetChannel,
                    event.target.value,
                  ),
                })
              }
              step="1"
              type="number"
              value={look.plan.values.find(
                (entry) => entry.channel === targetChannel,
              )?.value ?? row.offeredValue ?? 0}
            />
          </label>
          <div className="look-stack-target-actions">
            <span>
              {row.paired ? "Byte target · " : ""}
              {addressLabel(targetRule)}
            </span>
            <button
              aria-label={`Remove ${row.name} target`}
              className="look-stack-remove-target"
              data-testid="look-stack-remove-target"
              onClick={() =>
                dispatch({
                  type: "SetLookValues",
                  lookId: look.id,
                  values: removeLookChannelTarget(look, targetChannel),
                })
              }
              type="button"
            >
              Remove target
            </button>
          </div>
        </div>
      )}
      {expanded && peakControl && (
        <SequencePeakEditor
          control={peakControl}
          dispatch={dispatch}
          id={controlId}
        />
      )}
    </article>
  );
}

function StepTargetEditor({
  dispatch,
  onToggle,
  open,
  selectedRule,
  state,
}) {
  const looks = (state?.project?.looks ?? []).filter(
    (look) => look.plan.kind === "step",
  );
  const [lookId, setLookId] = useState(looks[0]?.id ?? "");
  if (!looks.length) return null;
  const look = looks.find((candidate) => candidate.id === lookId) ?? looks[0];
  const authored = look.plan.values.find(
    (entry) => entry.channel === selectedRule.channel,
  );

  return (
    <section className="look-stack-standalone-editor">
      <button
        aria-expanded={open}
        className="look-stack-editor-toggle"
        onClick={onToggle}
        type="button"
      >
        Target this attribute
      </button>
      {open && (
        <div className="look-stack-editor">
          <label>
            Step look
            <select
              aria-label="Step look"
              onChange={(event) => setLookId(event.target.value)}
              value={look.id}
            >
              {looks.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Look value
            <input
              aria-label="Look value"
              data-testid="look-stack-look-value"
              max="255"
              min="0"
              onChange={(event) =>
                dispatch({
                  type: "SetLookValues",
                  lookId: look.id,
                  values: replaceLookChannelValue(
                    look,
                    selectedRule.channel,
                    event.target.value,
                  ),
                })
              }
              placeholder={String(selectedRule.rest ?? 0)}
              type="number"
              value={authored?.value ?? ""}
            />
          </label>
        </div>
      )}
    </section>
  );
}

function SequencePeakEditor({ control, dispatch, id }) {
  const { look, curveIndex, knotIndex, knot } = control;
  return (
    <div className="look-stack-editor look-stack-peak-editor" id={id}>
      <label>
        Peak
        <input
          aria-label="Peak"
          data-testid="look-stack-peak"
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
          step="1"
          type="number"
          value={knot.value}
        />
      </label>
      <span>Mover Sweep · 16-bit Pan</span>
    </div>
  );
}

function sequencePeakControl(state, context) {
  const look = (state?.project?.looks ?? []).find(
    (candidate) =>
      candidate.name?.toLowerCase() === "mover sweep" &&
      candidate.plan?.kind === "sequence",
  );
  if (!look || !context?.pair?.name?.toLowerCase().includes("pan")) return null;
  const peak = findCurvePeak(look, context.targetChannels);
  return peak && peak.curve?.word
    ? { ...peak, look }
    : null;
}

function fixtureRules(patch, fixture) {
  if (!fixture) return [];
  return (patch?.channels ?? []).filter(
    (rule) =>
      rule.fixtureId === fixture.id ||
      rule.fixture === fixture.id ||
      rule.fixture === fixture.name,
  );
}

function selectRule(rules, remembered) {
  return (
    rules.find((rule) => rule.channel === remembered) ??
    rules.find((rule) => Number(rule.pixel) === 0 && rule.type === "red") ??
    rules.find((rule) => rule.type === "red") ??
    rules[0] ??
    null
  );
}

function pixelNavigation(fixture, rules, selectedRule, remember) {
  const pixels = [...new Set(rules.map((rule) => rule.pixel))]
    .filter(Number.isInteger)
    .sort((left, right) => left - right);
  if (!pixels.length || fixture?.kind !== "pixels") return null;
  const selected = pixels.includes(selectedRule?.pixel)
    ? selectedRule.pixel
    : pixels[0];
  const index = pixels.indexOf(selected);
  const move = (at) => {
    const candidates = rules.filter((rule) => rule.pixel === pixels[at]);
    const sameAttribute = candidates.find(
      (rule) => rule.type === selectedRule?.type,
    );
    remember((sameAttribute ?? candidates[0]).channel);
  };

  return (
    <div className="look-stack-pixel-nav">
      <button
        aria-label="Previous pixel"
        disabled={index === 0}
        onClick={() => move(index - 1)}
        type="button"
      >
        ‹
      </button>
      <label>
        Pixel
        <select
          aria-label="Pixel"
          onChange={(event) => move(pixels.indexOf(Number(event.target.value)))}
          value={selected}
        >
          {pixels.map((pixel) => (
            <option key={pixel} value={pixel}>
              {pixel + 1}
            </option>
          ))}
        </select>
      </label>
      <button
        aria-label="Next pixel"
        disabled={index === pixels.length - 1}
        onClick={() => move(index + 1)}
        type="button"
      >
        ›
      </button>
    </div>
  );
}

function attributesForRule(rules, selectedRule) {
  if (Number.isInteger(selectedRule?.pixel)) {
    return rules.filter((rule) => rule.pixel === selectedRule.pixel);
  }
  return rules;
}

function attributeLabel(fixture, rule) {
  if (!rule) return "Attribute";
  const attribute = compactAttributeName(rule);
  if (fixture && Number.isInteger(rule.pixel)) {
    return `Pixel ${rule.pixel + 1} · ${attribute}`;
  }
  return attribute;
}

function compactAttributeName(rule) {
  const name = String(rule?.name ?? rule?.type ?? "Attribute");
  return Number.isInteger(rule?.pixel)
    ? name.replace(/^Pixel\s+\d+\s+/i, "")
    : name;
}

function previewFor(state, rules, selectedRule) {
  if (!Number.isInteger(selectedRule.pixel)) {
    return colorForType(selectedRule.type, valueAt(state, selectedRule.channel));
  }
  const components = {};
  for (const rule of rules.filter(
    (candidate) => candidate.pixel === selectedRule.pixel,
  )) {
    components[rule.type] = valueAt(state, rule.channel);
  }
  const red = Math.min(
    1,
    0.035 + (components.red ?? 0) / 255 * 1.4 + (components.white ?? 0) / 255,
  );
  const green = Math.min(
    1,
    0.045 + (components.green ?? 0) / 255 * 1.4 + (components.white ?? 0) / 255,
  );
  const blue = Math.min(
    1,
    0.055 + (components.blue ?? 0) / 255 * 1.4 + (components.white ?? 0) / 255,
  );
  return `rgb(${Math.round(red * 255)} ${Math.round(green * 255)} ${Math.round(blue * 255)})`;
}

function colorForType(type, value) {
  const level = Math.round(Math.max(0, Math.min(255, value ?? 0)));
  if (type === "red") return `rgb(${level} 20 32)`;
  if (type === "green") return `rgb(22 ${level} 64)`;
  if (type === "blue") return `rgb(34 72 ${level})`;
  if (type === "white") return `rgb(${level} ${level} ${level})`;
  if (type === "haze") return `rgb(${Math.round(level * 0.72)} ${Math.round(level * 0.9)} ${level})`;
  if (type === "dimmer" || type?.endsWith("-dimmer")) {
    return `rgb(${level} ${Math.round(level * 0.88)} ${Math.round(level * 0.68)})`;
  }
  const channels = type?.includes("pan") ? [53, 230, 255] : [154, 124, 255];
  return `rgb(${Math.round(channels[0] * level / 255)} ${Math.round(channels[1] * level / 255)} ${Math.round(channels[2] * level / 255)})`;
}

function valueAt(state, channel) {
  return Number(state?.frame?.values?.[channel] ?? 0);
}

function defaultPreview() {
  return "rgb(53 230 255)";
}

function authoredLook(state, row) {
  return (state?.project?.looks ?? []).find(
    (candidate) => candidate.id === row.lookId,
  );
}

function offeredLabel(row) {
  if (row.status === "rest") return String(row.offeredValue);
  if (row.offeredValue === null || row.offeredValue === undefined) return "Gap";
  if (row.paired && Number.isFinite(row.wordValue) && !row.rawHold) {
    return `${row.wordValue} word / ${row.offeredValue} byte`;
  }
  return String(row.offeredValue);
}

function rankName(rank) {
  if (rank === "autopilot") return "Autopilot";
  if (rank === "show") return "Show";
  if (rank === "manual") return "Manual";
  return "Rest";
}

function safeId(value) {
  return String(value).replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function addressLabel(rule) {
  const channel = Number(rule?.channel);
  const universe = Number(rule?.universe) ||
    (Number.isInteger(channel) ? Math.floor(channel / 512) + 1 : 1);
  const address = Number(rule?.address) ||
    (Number.isInteger(channel) ? (channel % 512) + 1 : 1);
  return `U${universe}.${String(address).padStart(3, "0")}`;
}
