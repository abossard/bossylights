import { createMemo, createSignal, For, Show } from "solid-js";
import { Button, Fader, Item, Picker, Status } from "../../../ui/src/kit/index.ts";
import {
  buildContributionRows,
  findCurvePeak,
  getAfterMixModifiers,
  getMixContext,
  removeLookChannelTarget,
  replaceLookChannelValue,
} from "../engine/look-stack.js";
import "./look-stack.css";

export function LookStack(props) {
  const fixtures = () => props.patch?.fixtures ?? [];
  const fixture = createMemo(
    () =>
      fixtures().find((candidate) => candidate.id === props.selectedFixtureId) ??
      fixtures().find((candidate) => candidate.id === "strip1") ??
      fixtures()[0] ??
      null,
  );
  const [selectionByFixture, setSelectionByFixture] = createSignal({});
  const [expandedRow, setExpandedRow] = createSignal(null);
  const [targetOpen, setTargetOpen] = createSignal(false);
  const rules = createMemo(() => fixtureRules(props.patch, fixture()));
  const selectedRule = createMemo(() =>
    selectRule(rules(), selectionByFixture()[fixture()?.id]),
  );
  const context = () =>
    selectedRule()
      ? getMixContext(props.state, selectedRule().channel, props.patch)
      : null;
  const outputValue = () => {
    const values = props.state?.frame?.values;
    const channel = selectedRule()?.channel;
    return Number.isFinite(values?.[channel])
      ? values[channel]
      : selectedRule()?.rest ?? 0;
  };
  const rows = createMemo(() =>
    selectedRule()
      ? buildContributionRows(props.state, selectedRule().channel, props.patch)
      : [],
  );
  const rowIds = () => rows().map((row) => row.id);
  const modifiers = () =>
    selectedRule()
      ? getAfterMixModifiers(props.state, selectedRule().channel, props.patch)
      : [];
  const preview = () =>
    selectedRule()
      ? previewFor(props.state, rules(), selectedRule())
      : defaultPreview();
  const peakControl = () =>
    selectedRule() ? sequencePeakControl(props.state, context()) : null;
  const activePeakInRows = () =>
    peakControl() &&
    rows().some((row) => row.lookId === peakControl().look.id);
  const attributes = () => attributesForRule(rules(), selectedRule());

  function remember(channel) {
    if (!fixture()) return;
    setSelectionByFixture((current) => ({
      ...current,
      [fixture().id]: channel,
    }));
    setExpandedRow(null);
    setTargetOpen(false);
  }

  function changeFixture(name) {
    setExpandedRow(null);
    setTargetOpen(false);
    props.onSelectFixture?.(
      fixtures().find((candidate) => candidate.name === name)?.id,
    );
  }

  return (
    <section
      aria-labelledby="look-stack-title"
      class="look-stack"
      data-testid="look-stack"
    >
      <header class="look-stack-heading">
        <h2 id="look-stack-title">Look stack</h2>
        <p>Manual &gt; show &gt; autopilot</p>
      </header>

      <div
        class="look-stack-output"
        style={{
          "--look-stack-level": `${(outputValue() / 255) * 100}%`,
          "--look-stack-preview": preview(),
        }}
      >
        <div aria-hidden="true" class="look-stack-swatch" />
        <div class="look-stack-output-value">
          <span>Final raw value</span>
          <output aria-label="Final raw value" data-testid="stack-output">
            <Status kind="value" label={String(Math.round(outputValue()))} />
          </output>
          <span>/ 255</span>
        </div>
        <div
          aria-label={`${attributeLabel(fixture(), selectedRule())} level`}
          aria-valuemax="255"
          aria-valuemin="0"
          aria-valuenow={Math.round(outputValue())}
          class="look-stack-bar"
          role="meter"
        >
          <span />
        </div>
        <p class="look-stack-target">
          {fixture()?.name ?? "No fixture"}
          <span aria-hidden="true"> / </span>
          {attributeLabel(fixture(), selectedRule())}
          <Show when={context()?.pair}>
            <span> · paired word</span>
          </Show>
        </p>
      </div>

      <div class="look-stack-pickers">
        <Picker
          kind="list"
          label="Fixture"
          onPick={changeFixture}
          options={fixtures().map((candidate) => ({ name: candidate.name }))}
          picked={fixture()?.name ?? ""}
        />
        <PixelNavigation
          fixture={fixture()}
          onRemember={remember}
          rules={rules()}
          selectedRule={selectedRule()}
        />
        <Picker
          kind={attributes().length <= 5 ? "segments" : "list"}
          label="Attribute"
          onPick={(name) =>
            remember(
              attributes().find((rule) => compactAttributeName(rule) === name)
                .channel,
            )
          }
          options={attributes().map((rule) => ({
            name: compactAttributeName(rule),
          }))}
          picked={selectedRule() ? compactAttributeName(selectedRule()) : ""}
        />
      </div>

      <section
        aria-labelledby="look-stack-contributions"
        class="look-stack-contributions"
      >
        <div class="look-stack-section-title">
          <h3 id="look-stack-contributions">Contributions</h3>
          <span>{rows().length}</span>
        </div>
        <p class="look-stack-policy">
          Rank and the channel rule decide the mix, not row order.
        </p>
        <div class="look-stack-rows">
          <For each={rowIds()}>
            {(id) => (
              <Show when={rows().find((row) => row.id === id)}>
                {(row) => (
                  <ContributionRow
                    dispatch={props.dispatch}
                    expanded={expandedRow() === id}
                    onExpand={() => {
                      setTargetOpen(false);
                      setExpandedRow((current) => (current === id ? null : id));
                    }}
                    peakControl={
                      row().lookId === peakControl()?.look.id
                        ? peakControl()
                        : null
                    }
                    row={row()}
                    state={props.state}
                    targetRule={selectedRule()}
                  />
                )}
              </Show>
            )}
          </For>
        </div>
      </section>

      <Show when={modifiers().length > 0}>
        <section
          aria-labelledby="look-stack-after-mix"
          class="look-stack-modifiers"
        >
          <h3 id="look-stack-after-mix">After mix</h3>
          <ul>
            <For each={modifiers()}>
              {(modifier) => (
                <li>
                  <strong>{modifier.name}</strong>
                  <span>{modifier.detail}</span>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>

      <Show when={selectedRule()}>
        <StepTargetEditor
          dispatch={props.dispatch}
          onToggle={() => {
            setExpandedRow(null);
            setTargetOpen((value) => !value);
          }}
          open={targetOpen()}
          selectedRule={selectedRule()}
          state={props.state}
        />
      </Show>
      <Show when={peakControl() && !activePeakInRows()}>
        <SequencePeakEditor control={peakControl()} dispatch={props.dispatch} />
      </Show>
    </section>
  );
}

function ContributionRow(props) {
  const look = () => authoredLook(props.state, props.row);
  const step = () => look()?.plan.kind === "step";
  const editable = () => step() || props.peakControl;
  const status = () => props.row.result;
  const targetChannel = () => props.targetRule.channel;
  const source = () => `${rankName(props.row.rank)} · ${props.row.kind}`;
  const lookValue = () =>
    look().plan.values.find((entry) => entry.channel === targetChannel())
      ?.value ?? props.row.offeredValue ?? 0;
  const setLookValue = (value) =>
    props.dispatch({
      type: "SetLookValues",
      lookId: look().id,
      values: replaceLookChannelValue(look(), targetChannel(), value),
    });

  return (
    <article
      class="look-stack-row"
      data-look-id={props.row.lookId ?? ""}
      data-look-name={props.row.name}
      data-result={status().toLowerCase()}
      data-testid="look-stack-row"
    >
      <Show
        when={editable()}
        fallback={
          <Item
            kind="row"
            off={`${source()}: no value to change here`}
            title={props.row.name}
          />
        }
      >
        <div class="look-stack-source" data-testid="look-stack-edit-toggle">
          <Item
            kind="row"
            onPress={props.onExpand}
            standing={props.expanded ? "picked" : "plain"}
            sub={source()}
            title={props.row.name}
          />
        </div>
      </Show>
      <div class="look-stack-offer">
        <span>Offered</span>
        <output
          aria-label={`${props.row.name} offered value`}
          data-offered-value={String(props.row.offeredValue ?? "")}
          data-testid="look-stack-offered-value"
          data-word-value={String(props.row.wordValue ?? "")}
        >
          <Status kind="value" label={offeredLabel(props.row)} />
        </output>
      </div>
      <output
        aria-label={`${props.row.name} result`}
        class="look-stack-result"
        data-testid="look-stack-row-result"
      >
        <Status
          colour={props.row.rank === "rest" ? "plain" : props.row.rank}
          fill={status() === "Winning" ? "solid" : "outline"}
          kind="pill"
          label={status()}
        />
      </output>
      <p class="look-stack-reason">{props.row.reason}</p>
      <Show when={props.expanded && step()}>
        <div class="look-stack-editor">
          <Fader
            label="Look level"
            most={255}
            onChange={setLookValue}
            value={lookValue()}
          />
          <label class="look-stack-field">
            <span>Look value</span>
            <input
              aria-label="Look value"
              data-testid="look-stack-look-value"
              max="255"
              min="0"
              onInput={(event) => setLookValue(event.currentTarget.value)}
              step="1"
              type="number"
              value={lookValue()}
            />
          </label>
          <div class="look-stack-target-actions">
            <span>
              {props.row.paired ? "Byte target · " : ""}
              {addressLabel(props.targetRule)}
            </span>
            <span data-testid="look-stack-remove-target">
              <Button
                label="Remove target"
                onPress={() =>
                  props.dispatch({
                    type: "SetLookValues",
                    lookId: look().id,
                    values: removeLookChannelTarget(look(), targetChannel()),
                  })
                }
                says={`Remove ${props.row.name} target`}
              />
            </span>
          </div>
        </div>
      </Show>
      <Show when={props.expanded && props.peakControl}>
        <SequencePeakEditor
          control={props.peakControl}
          dispatch={props.dispatch}
        />
      </Show>
    </article>
  );
}

function StepTargetEditor(props) {
  const looks = () =>
    (props.state?.project?.looks ?? []).filter(
      (look) => look.plan.kind === "step",
    );
  const [lookId, setLookId] = createSignal(looks()[0]?.id ?? "");
  const look = () =>
    looks().find((candidate) => candidate.id === lookId()) ?? looks()[0];
  const authored = () =>
    look().plan.values.find(
      (entry) => entry.channel === props.selectedRule.channel,
    );
  const setLookValue = (value) =>
    props.dispatch({
      type: "SetLookValues",
      lookId: look().id,
      values: replaceLookChannelValue(look(), props.selectedRule.channel, value),
    });

  return (
    <Show when={looks().length}>
      <section class="look-stack-standalone-editor">
        <Button
          kind="toggle"
          label="Target this attribute"
          mark="chevron"
          onPress={props.onToggle}
          quiet
          state={props.open ? "on" : "off"}
        />
        <Show when={props.open}>
          <div class="look-stack-editor">
            <Picker
              kind="list"
              label="Step look"
              onPick={(name) =>
                setLookId(looks().find((candidate) => candidate.name === name).id)
              }
              options={looks().map((candidate) => ({ name: candidate.name }))}
              picked={look().name}
            />
            <Fader
              label="Look level"
              most={255}
              onChange={setLookValue}
              value={authored()?.value ?? props.selectedRule.rest ?? 0}
            />
            <label class="look-stack-field">
              <span>Look value</span>
              <input
                aria-label="Look value"
                data-testid="look-stack-look-value"
                max="255"
                min="0"
                onInput={(event) => setLookValue(event.currentTarget.value)}
                placeholder={String(props.selectedRule.rest ?? 0)}
                type="number"
                value={authored()?.value ?? ""}
              />
            </label>
          </div>
        </Show>
      </section>
    </Show>
  );
}

function SequencePeakEditor(props) {
  const setPeak = (value) =>
    props.dispatch({
      type: "SetCurveKnot",
      lookId: props.control.look.id,
      curveIndex: props.control.curveIndex,
      knotIndex: props.control.knotIndex,
      knot: { value: Number(value) },
    });

  return (
    <div class="look-stack-editor look-stack-peak-editor">
      <Fader
        label="Peak level"
        most={65535}
        onChange={setPeak}
        value={props.control.knot.value}
      />
      <label class="look-stack-field">
        <span>Peak</span>
        <input
          aria-label="Peak"
          data-testid="look-stack-peak"
          max="65535"
          min="0"
          onInput={(event) => setPeak(event.currentTarget.value)}
          step="1"
          type="number"
          value={props.control.knot.value}
        />
      </label>
      <span>Mover Sweep · 16-bit Pan</span>
    </div>
  );
}

function PixelNavigation(props) {
  const pixels = () =>
    [...new Set(props.rules.map((rule) => rule.pixel))]
      .filter(Number.isInteger)
      .sort((left, right) => left - right);
  const selected = () =>
    pixels().includes(props.selectedRule?.pixel)
      ? props.selectedRule.pixel
      : pixels()[0];
  const index = () => pixels().indexOf(selected());
  const move = (at) => {
    const candidates = props.rules.filter((rule) => rule.pixel === pixels()[at]);
    const sameAttribute = candidates.find(
      (rule) => rule.type === props.selectedRule?.type,
    );
    props.onRemember((sameAttribute ?? candidates[0]).channel);
  };

  return (
    <Show when={pixels().length && props.fixture?.kind === "pixels"}>
      <div class="look-stack-pixel-nav">
        <Button
          glyph="‹"
          label="Previous pixel"
          off={index() === 0 ? "First pixel" : undefined}
          onPress={() => move(index() - 1)}
        />
        <label class="look-stack-field">
          <span>Pixel</span>
          <select
            aria-label="Pixel"
            onChange={(event) =>
              move(pixels().indexOf(Number(event.currentTarget.value)))
            }
          >
            <For each={pixels()}>
              {(pixel) => (
                <option selected={pixel === selected()} value={pixel}>
                  {pixel + 1}
                </option>
              )}
            </For>
          </select>
        </label>
        <Button
          glyph="›"
          label="Next pixel"
          off={index() === pixels().length - 1 ? "Last pixel" : undefined}
          onPress={() => move(index() + 1)}
        />
      </div>
    </Show>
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

function addressLabel(rule) {
  const channel = Number(rule?.channel);
  const universe = Number(rule?.universe) ||
    (Number.isInteger(channel) ? Math.floor(channel / 512) + 1 : 1);
  const address = Number(rule?.address) ||
    (Number.isInteger(channel) ? (channel % 512) + 1 : 1);
  return `U${universe}.${String(address).padStart(3, "0")}`;
}
