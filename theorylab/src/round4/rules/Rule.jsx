// The picture of a rule and its editor: a row of blocks, joined by cables, and the lit bars of 1 block.
// It reads a `where` of rules.js and gives a new one to `onChange`. It knows nothing of what the rule does.
import { createSignal, For, Index, Show } from "solid-js";
import "./rules.css";
import { follow } from "./drag.js";
import { a, LABELS, ordinal, spanOf } from "./rules.js";

/** The lit part of a block as CSS. `n`: the bars of the block. */
const litStyle = (span, n) => (span ? { [span.edge === "start" ? "left" : "right"]: "0", width: `${Math.min(1, span.bars / n) * 100}%` } : { left: "0", width: "100%" });

/** A rule as a small row of blocks, for a list. */
export const RulePicture = (p) => (
  <span class="r-picture" aria-hidden="true">
    <For each={p.of.path}>{(step, k) => <i data-phase={step.is} data-lit={k() === p.of.at ? "" : undefined} data-not={step.not ? "" : undefined}>
      <Show when={k() === p.of.at}><em style={litStyle(p.of.span, 16)} /></Show><s /><b>{step.is === "any" ? "Any" : step.is}</b></i>}</For>
  </span>
);

/** The row of a rule. `bars(label)`: how long a phase with this label mostly is. `guess(by)`: the label for a block before (-1) or after (1) the row.
 * `live`: the result of `along` while a song plays, or null. `head`: where the song is in the lit block, from 0 to 1, or null.
 * `of()`: the rule that the chain shows, as a text, so a drag ends when that rule goes or changes. */
export function RuleChain(p) {
  const [drawing, setDrawing] = createSignal(null);
  const w = () => drawing() ?? p.where;
  const lit = () => w().path[w().at];
  const n = () => Math.max(p.bars(lit().is), w().span?.bars ?? 0);
  // "Not any phase" can never play, so a block of any phase has no Not.
  const step = (k, patch) => p.onChange({ ...w(), path: w().path.map((s, j) => (j !== k ? s : patch.is === "any" ? { is: "any" } : { ...s, ...patch })), ...(k === w().at && patch.is ? { nth: null } : {}) });
  const cut = (k) => p.onChange({ ...w(), path: w().path.filter((_, j) => j !== k), at: k < w().at ? w().at - 1 : w().at });
  const add = (by) => p.onChange(by < 0 ? { ...w(), path: [{ is: p.guess(-1) }, ...w().path], at: w().at + 1 } : { ...w(), path: [...w().path, { is: p.guess(1) }] });
  const range = () => (!w().span ? [0, n()] : w().span.edge === "start" ? [0, w().span.bars] : [n() - w().span.bars, n()]);
  let cells;
  /** A drag over the bars, or of 1 edge. The new place shows while he drags, and it counts when he lets go. */
  const pull = (e, edge) => {
    if (e.button) return; e.preventDefault(); e.stopPropagation();
    const box = cells.getBoundingClientRect(), count = n(), [from, to] = range(), where = p.where, at = (m) => Math.max(0, Math.min(count, ((m.clientX - box.left) / box.width) * count)), start = Math.min(count - 1, Math.floor(at(e)));
    const move = (m) => {
      const x = Math.round(at(m)), here = Math.min(count - 1, Math.floor(at(m)));
      if (!edge && here === start && !drawing()) return;
      const [lo, hi] = edge === "start" ? [Math.min(x, to - 1), to] : edge === "end" ? [from, Math.max(x, from + 1)] : [Math.min(start, here), Math.max(start, here) + 1];
      setDrawing({ ...where, span: spanOf(lo, hi, count) });
    };
    follow(e, move, (moved) => { const got = drawing(); setDrawing(null); if (moved && got) p.onChange(got); }, p.of);
  };
  const words = () => { const s = w().span; return s ? `The ${s.edge === "start" ? "first" : "last"} ${s.bars === 1 ? "bar" : `${s.bars} bars`}` : "All bars"; };
  const stop = (k) => (p.live?.stop?.k === k ? p.live.stop.text : "");
  const Kind = (q) => <select aria-label={`Phase of block ${q.k + 1}`} value={w().path[q.k]?.is} onChange={(e) => step(q.k, { is: e.currentTarget.value })}><For each={[...LABELS, "any"]}>{(label) => <option value={label} selected={w().path[q.k]?.is === label}>{label === "any" ? "Any phase" : label}</option>}</For></select>;
  const Not = (q) => <button type="button" class="r-not" aria-pressed={!!w().path[q.k]?.not} disabled={w().path[q.k]?.is === "any"} title={w().path[q.k]?.is === "any" ? "Select a phase to say: not this phase" : "Not this phase"} onClick={() => step(q.k, { not: !w().path[q.k].not })}>Not</button>;
  const Ghost = (q) => { const word = () => `+ only ${q.by < 0 ? "after" : "before"}`; return <button type="button" class="r-ghost" aria-label={`${word()} ${a(p.guess(q.by))}`} title={`${word()} ${a(p.guess(q.by))}`} onClick={() => add(q.by)}><small>{word()}</small><b>{a(p.guess(q.by))}</b><i>+</i></button>; };
  const Cable = (q) => <i class="r-cable" data-lit={!q.ghost && p.live?.on[q.k] && p.live.on[q.k + 1] ? "" : undefined} data-ghost={q.ghost ? "" : undefined} />;
  return (
    <div class="r-row" data-long={w().path.length > 2 ? "" : undefined}>
      <Ghost by={-1} /><Cable ghost k={-1} />
      <Index each={w().path}>{(s, k) => (<>
        <div class="r-block" data-lit={k === w().at ? "" : undefined} data-not={s().not ? "" : undefined} data-on={p.live?.on[k] ? "" : undefined} data-stop={stop(k) && !p.live.stop.good ? "" : undefined}>
          <header data-phase={s().is}><Kind k={k} /><Show when={k === w().at}><Not k={k} /></Show></header>
          <Show when={k === w().at} fallback={<div class="r-side"><Not k={k} /><button type="button" class="r-x" aria-label={`Remove block ${k + 1}`} title="Remove this block" onClick={() => cut(k)}>×</button></div>}>
            <div class="r-cells" ref={cells} style={{ "--n": n() }} onPointerDown={(e) => pull(e)} title="Drag over the bars, or drag an edge">
              <i class="r-fill" style={litStyle(w().span, n())} />
              <Show when={p.head != null}><i class="r-head" style={{ left: `${p.head * 100}%` }} /></Show>
              <i class="r-edge" data-edge="start" role="slider" aria-label="First lit bar" aria-valuenow={range()[0] + 1} style={{ left: `${(range()[0] / n()) * 100}%` }} onPointerDown={(e) => pull(e, "start")} />
              <i class="r-edge" data-edge="end" role="slider" aria-label="Last lit bar" aria-valuenow={range()[1]} style={{ left: `${(range()[1] / n()) * 100}%` }} onPointerDown={(e) => pull(e, "end")} />
            </div>
          </Show>
          <footer><Show when={k === w().at}><span>{words()}</span></Show><em data-good={p.live?.stop?.good ? "" : undefined}>{stop(k)}</em></footer>
        </div>
        <Show when={k + 1 < w().path.length}><Cable k={k} /></Show>
      </>)}</Index>
      <Cable ghost k={w().path.length} /><Ghost by={1} />
    </div>
  );
}

/** Any tempo, or a number of BPM with "or more" or "or less". - and + change the number by 1. `bpm`: the number that it starts with. */
function Tempo(p) {
  const value = () => p.value?.[0] ?? p.value?.[1], side = () => (!p.value ? "" : p.value[0] ? "least" : "most");
  const set = (kind, n) => p.onChange(!kind ? null : kind === "least" ? [n, null] : [null, n]);
  return (
    <div class="r-tempo" role="group" aria-label="Tempo">
      <Show when={p.value}><button type="button" aria-label="1 BPM less" onClick={() => set(side(), value() - 1)}>−</button><b>{value()}</b><button type="button" aria-label="1 BPM more" onClick={() => set(side(), value() + 1)}>+</button></Show>
      <select aria-label="Tempo of the song" data-set={p.value ? "" : undefined} onChange={(e) => set(e.currentTarget.value, value() ?? Math.round(p.bpm))}>
        <For each={[["", "Any tempo"], ["least", "BPM or more"], ["most", "BPM or less"]]}>{([kind, words]) => <option value={kind} selected={side() === kind}>{words}</option>}</For>
      </select>
    </div>
  );
}
/** The small choices of a rule: its bars, which phase of its kind, and the tempo. `most`: the most phases of this kind in 1 song. `bpm`: the tempo of the song that shows. */
export function RuleChoices(p) {
  const w = () => p.where;
  const bars = () => {
    const own = w().span, list = [[null, "All"], ["start 2", "First 2"], ["start 4", "First 4"], ["end 4", "Last 4"], ["end 2", "Last 2"]];
    if (own && !list.some(([v]) => v === `${own.edge} ${own.bars}`)) list.push([`${own.edge} ${own.bars}`, `${own.edge === "start" ? "First" : "Last"} ${own.bars}`]);
    return list;
  };
  const times = () => [[null, "Each"], ...Array.from({ length: Math.max(2, Math.min(3, p.most), w().nth ?? 0) }, (_, i) => [i + 1, ["1st", "2nd", "3rd"][i] ?? `${i + 1}th`]), [-1, "Last"]];
  const set = (patch) => p.onChange({ ...w(), ...patch });
  const Chips = (q) => <div class="b-choice r-chips" role="group" aria-label={q.name ?? q.label}><span>{q.label}</span><div><For each={q.options}>{([value, words]) => <button type="button" aria-pressed={q.picked === value} title={q.says?.(value)} onClick={() => q.onPick(value)}>{words}</button>}</For></div></div>;
  const kind = () => w().path[w().at].is;
  return (
    <div class="r-choices">
      <Chips label="Bars" options={bars()} picked={w().span ? `${w().span.edge} ${w().span.bars}` : null} onPick={(v) => { const [edge, count] = v?.split(" ") ?? []; set({ span: v ? { edge, bars: Number(count) } : null }); }} />
      <Chips label={kind() === "any" ? "Phase" : kind()} name={`Which ${kind() === "any" ? "phase" : kind()}`} options={times()} picked={w().nth} says={(v) => (v ? `Only the ${ordinal(v)} ${kind() === "any" ? "phase of its kind" : kind()} of a song` : undefined)} onPick={(nth) => set({ nth })} />
      <Tempo value={w().bpm} bpm={p.bpm} onChange={(bpm) => set({ bpm })} />
    </div>
  );
}
