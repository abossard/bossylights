// The picture of a place in a song and its editor: a row of blocks, joined by cables, and the lit bars of 1 block. Each change goes to `onChange`.
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, Show } from "solid-js";
import { createDrag } from "../fabric/drag.ts";
import { Button, keyStep, named, offWith, Picker } from "../kit/index";
import { aPhase, LABELS, movingEnds, redrawn, type End, type Label, type Place } from "./place.ts";
import "./rules.css";

type Step = Place["path"][number];
/** The value of the list for any phase. */
const ANY = "any";

/** The lit part of a block as CSS. `n`: the bars of the block. */
const litStyle = (span: Place["span"], n: number) => (span ? { [span.edge === "Start" ? "left" : "right"]: "0", width: `${Math.min(1, span.bars / n) * 100}%` } : { left: "0", width: "100%" });

/** A place as a small row of blocks, for a list. */
export function RulePicture(props: { of: Place }) {
  return (
    <span class="r-picture" aria-hidden="true">
      <For each={props.of.path}>{(step, k) => (
        <i data-phase={step.is ?? ANY} data-lit={k() === props.of.at ? "" : undefined} data-not={step.not ? "" : undefined}>
          <Show when={k() === props.of.at}><em style={litStyle(props.of.span, 16)} /></Show><s /><b>{step.is ?? "Any"}</b>
        </i>
      )}</For>
    </span>
  );
}

/**
 * The row of a place. `bars(label)`: how long a phase with this label mostly is. `guess(by)`: the label for a block before (-1) or after (1) the row.
 * `live`: the result of `along` while a song plays, with `stop` from `whyNot`, or null. `head`: where the song is in the lit block, from 0 to 1, or null.
 * `of()`: what the row shows, as a text, so a drag ends when that goes or changes.
 */
export function RuleChain(props: {
  of: () => string;
  where: Place;
  bars: (label: Label | null) => number;
  guess: (by: -1 | 1) => Label;
  live: { on: boolean[]; stop?: { k: number; text: string; good?: boolean } | null } | null;
  head: number | null;
  onChange: (place: Place) => void;
}) {
  const [drawing, setDrawing] = createSignal<Place>();
  const w = () => drawing() ?? props.where;
  const n = () => Math.max(1, props.bars(w().path[w().at]!.is), w().span?.bars ?? 0);
  // "Not any phase" can never play, so a block of any phase has no Not.
  const change = (k: number, patch: Partial<Step>) => {
    const path = w().path.map((step, j) => {
      if (j !== k) return step;
      const next = { ...step, ...patch };
      return next.is === null ? { is: null, not: false } : next;
    });
    props.onChange({ ...w(), path, ...(k === w().at && ("is" in patch || patch.not) ? { nth: null } : {}) });
  };
  const cut = (k: number) => props.onChange({ ...w(), path: w().path.filter((_, j) => j !== k), at: k < w().at ? w().at - 1 : w().at });
  const add = (by: -1 | 1) => {
    const step = { is: props.guess(by), not: false };
    props.onChange(by < 0 ? { ...w(), path: [step, ...w().path], at: w().at + 1 } : { ...w(), path: [...w().path, step] });
  };
  const range = (): [number, number] => {
    const { span } = w();
    if (!span) return [0, n()];
    return span.edge === "Start" ? [0, span.bars] : [n() - span.bars, n()];
  };

  /** The bars after `end` moves to the line `x` between 2 bars, from 0. 1 bar stays. */
  const moved = (end: End, x: number, count: number): [number, number] => (end === "start" ? [Math.max(0, Math.min(x, count - 1)), count] : [0, Math.min(count, Math.max(x, 1))]);
  /** Moves `end` with the keys or with a typed number. */
  const moveTo = (end: End, x: number) => props.onChange({ ...w(), span: redrawn(w().span, ...moved(end, x, n()), n()) });
  const key = (event: KeyboardEvent, end: End) => {
    const by = keyStep(event.key, event.shiftKey);
    if (by === undefined || drawing()) return;
    event.preventDefault();
    if (by === "start") moveTo(end, 0);
    else if (by === "end") moveTo(end, n());
    else moveTo(end, range()[end === "start" ? 0 : 1] + by);
  };

  let cells: HTMLDivElement | undefined;
  const drag = createDrag((handle) => handle);
  onCleanup(drag.cancel);
  createEffect(on(createMemo(() => props.of()), () => drag.cancel(), { defer: true }));
  /** A drag over the bars, or of 1 end. The new span shows during the drag, and it counts at the release. */
  const pull = (event: PointerEvent, edge?: End) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const box = cells!.getBoundingClientRect();
    const count = n();
    const before = props.where;
    const place = (now: PointerEvent) => Math.max(0, Math.min(count, ((now.clientX - box.left) / box.width) * count));
    const bar = (now: PointerEvent) => Math.min(count - 1, Math.floor(place(now)));
    const start = bar(event);
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      drag.cancel();
    };
    const end = () => {
      window.removeEventListener("keydown", escape, true);
      setDrawing(undefined);
    };
    window.addEventListener("keydown", escape, true);
    drag.start(event, {
      onMove: (now) => {
        const x = Math.round(place(now));
        const here = bar(now);
        if (!edge && here === start && !drawing()) return;
        const lit: [number, number] = edge ? moved(edge, x, count) : [Math.min(start, here), Math.max(start, here) + 1];
        setDrawing({ ...before, span: redrawn(before.span, ...lit, count) });
      },
      onDrop: () => {
        const got = drawing();
        end();
        if (got) props.onChange(got);
      },
      onPress: end,
      onCancel: end,
    });
  };

  const words = () => {
    const { span } = w();
    return span ? `The ${span.edge === "Start" ? "first" : "last"} ${span.bars === 1 ? "bar" : `${span.bars} bars`}` : "All bars";
  };
  const stop = (k: number) => (props.live?.stop?.k === k ? props.live.stop.text : "");
  const Kind = (q: { k: number }) => {
    const value = () => w().path[q.k]?.is ?? ANY;
    return (
      <select aria-label={`Phase of block ${q.k + 1}`} value={value()} onChange={(event) => { const picked = event.currentTarget.value; event.currentTarget.blur(); change(q.k, { is: picked === ANY ? null : (picked as Label) }); }}>
        <For each={[...LABELS, ANY]}>{(label) => <option value={label} selected={value() === label}>{label === ANY ? "Any phase" : label}</option>}</For>
      </select>
    );
  };
  const Not = (q: { k: number }) => {
    const none = () => (w().path[q.k]?.is === null ? "Select a phase" : undefined);
    return <Button kind="toggle" colour="danger" label="Not" state={w().path[q.k]?.not ? "on" : "off"} off={none()} title={none() ?? "Not this phase"} onPress={() => change(q.k, { not: !w().path[q.k]!.not })} />;
  };
  /** The handle of an end. Only an end that moves has one. */
  const Handle = (q: { end: End }) => {
    const line = () => range()[q.end === "start" ? 0 : 1];
    /** The bar at this end, from 1. */
    const first = q.end === "start" ? 1 : 0;
    return (
      <Show when={movingEnds(w().span).includes(q.end)}>
        <i class="r-edge" role="slider" tabindex={0} aria-orientation="horizontal" aria-label={q.end === "start" ? "First bar" : "Last bar"} aria-valuemin={1} aria-valuemax={n()} aria-valuenow={line() + first} style={{ left: `${(line() / n()) * 100}%` }}
          onPointerDown={(event) => pull(event, q.end)} onKeyDown={(event) => key(event, q.end)} on:number={(event) => moveTo(q.end, event.detail - first)} />
      </Show>
    );
  };
  const isLong = () => w().path.length > 2;
  const Ghost = (q: { by: -1 | 1 }) => {
    const word = () => `+ only ${q.by < 0 ? "after" : "before"}`;
    const all = () => `${word()} ${aPhase(props.guess(q.by))}`;
    return <Button label={word()} sub={isLong() ? undefined : aPhase(props.guess(q.by))} glyph={isLong() ? "+" : undefined} says={all()} title={all()} onPress={() => add(q.by)} />;
  };
  const Cable = (q: { k: number; ghost?: boolean }) => <i class="r-cable" data-lit={!q.ghost && props.live?.on[q.k] && props.live.on[q.k + 1] ? "" : undefined} data-ghost={q.ghost ? "" : undefined} />;

  return (
    <div class="r-row" data-long={isLong() ? "" : undefined} data-compact="">
      <Ghost by={-1} /><Cable ghost k={-1} />
      <Index each={w().path}>{(step, k) => (
        <>
          <div class="r-block" data-lit={k === w().at ? "" : undefined} data-not={step().not ? "" : undefined} data-on={props.live?.on[k] ? "" : undefined} data-stop={stop(k) && !props.live?.stop?.good ? "" : undefined}>
            <header data-phase={step().is ?? ANY}><Kind k={k} /><Show when={k === w().at}><Not k={k} /></Show></header>
            <Show when={k === w().at} fallback={<div class="r-side"><Not k={k} /><Button glyph="×" label={`Remove block ${k + 1}`} title="Remove this block" onPress={() => cut(k)} /></div>}>
              <div class="r-cells" ref={(element) => { cells = element; }} style={{ "--n": n() }} onPointerDown={(event) => pull(event)} title="Drag bars or an edge">
                <i class="r-fill" style={litStyle(w().span, n())} />
                <Show when={props.head !== null}><i class="r-head" style={{ left: `${(props.head ?? 0) * 100}%` }} /></Show>
                <Handle end="start" /><Handle end="end" />
              </div>
            </Show>
            <footer><Show when={k === w().at}><span>{words()}</span></Show><em data-good={props.live?.stop?.good ? "" : undefined}>{stop(k)}</em></footer>
          </div>
          <Show when={k + 1 < w().path.length}><Cable k={k} /></Show>
        </>
      )}</Index>
      <Cable ghost k={w().path.length} /><Ghost by={1} />
    </div>
  );
}

/** 1 choice of a few, each with its value. */
function Chips<T>(props: { label: string; options: [name: string, value: T][]; picked: string; onPick: (value: T) => void; off?: string | undefined }) {
  // The same names keep the same buttons, so the keyboard stays on the picked one.
  const names = createMemo(() => props.options.map(([name]) => name).join("\n"));
  const options = createMemo(() => named(names().split("\n")));
  return (
    <div class="r-chips">
      <Picker kind="segments" label={props.label} {...offWith(props.off)} options={options()} picked={props.picked} onPick={(name) => { const found = props.options.find(([each]) => each === name); if (found) props.onPick(found[1]); }} />
    </div>
  );
}

/** Any tempo, or a number of BPM with "or more" or "or less". - and + change the number by 1. `bpm`: the number that it starts with. */
function Tempo(props: { value: Place["bpm"]; bpm: number; onChange: (value: Place["bpm"]) => void }) {
  const value = () => props.value?.least ?? props.value?.most ?? null;
  const side = () => {
    if (value() === null) return "";
    return props.value?.least === null ? "most" : "least";
  };
  const set = (kind: string, number: number) => {
    if (!kind) return props.onChange(null);
    props.onChange(kind === "least" ? { least: number, most: null } : { least: null, most: number });
  };
  return (
    <div class="r-tempo" role="group" aria-label="Tempo" data-compact="">
      <Show when={value() !== null}>
        <Button glyph="−" label="1 BPM less" onPress={() => set(side(), Math.max(1, value()! - 1))} />
        <b>{value()}</b>
        <Button glyph="+" label="1 BPM more" onPress={() => set(side(), value()! + 1)} />
      </Show>
      <select aria-label="Tempo of the song" data-set={value() === null ? undefined : ""} onChange={(event) => { const kind = event.currentTarget.value; event.currentTarget.blur(); set(kind, value() ?? Math.round(props.bpm)); }}>
        <For each={[["", "Any tempo"], ["least", "BPM or more"], ["most", "BPM or less"]] as const}>{([kind, words]) => <option value={kind} selected={side() === kind}>{words}</option>}</For>
      </select>
    </div>
  );
}

const nthName = (nth: Place["nth"]) => {
  if (nth === null) return "Each";
  if (nth === "Last") return "Last";
  return ["1st", "2nd", "3rd"][nth.Number - 1] ?? `${nth.Number}th`;
};
const spanName = (span: Place["span"]) => (span ? `${span.edge === "Start" ? "First" : "Last"} ${span.bars}` : "All");

/** The small choices of a place: its bars, which phase of its kind, and the tempo. `most`: the most phases of this kind in 1 song. `bpm`: the tempo of the song that shows. */
export function RuleChoices(props: { where: Place; most: number; bpm: number; onChange: (place: Place) => void }) {
  const set = (patch: Partial<Place>) => props.onChange({ ...props.where, ...patch });
  const bars = () => {
    const own = props.where.span;
    const spans: Place["span"][] = [null, { edge: "Start", bars: 2 }, { edge: "Start", bars: 4 }, { edge: "End", bars: 4 }, { edge: "End", bars: 2 }];
    if (own && !spans.some((span) => spanName(span) === spanName(own))) spans.push(own);
    return spans.map((span): [string, Place["span"]] => [spanName(span), span]);
  };
  const times = () => {
    const { nth } = props.where;
    const count = Math.max(2, Math.min(3, props.most), typeof nth === "object" ? (nth?.Number ?? 0) : 0);
    const each: Place["nth"][] = [null, ...Array.from({ length: count }, (_, i) => ({ Number: i + 1 })), "Last"];
    return each.map((value): [string, Place["nth"]] => [nthName(value), value]);
  };
  // With Not, a number would count the phases of the other kinds. A rule that has one from before can still go back to Each.
  const noTimes = () => {
    const { is, not } = props.where.path[props.where.at]!;
    return not && props.where.nth === null ? `Not: each phase but ${is} · 1 ${is}: turn Not off` : undefined;
  };
  return (
    <div class="r-choices">
      <Chips label="Bars" options={bars()} picked={spanName(props.where.span)} onPick={(span) => set({ span })} />
      <Chips label={props.where.path[props.where.at]!.is ?? "Phase"} options={times()} off={noTimes()} picked={nthName(props.where.nth)} onPick={(nth) => set({ nth })} />
      <Tempo value={props.where.bpm} bpm={props.bpm} onChange={(bpm) => set({ bpm })} />
    </div>
  );
}
