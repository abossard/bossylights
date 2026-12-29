// The control for a channel with ranges: a wheel, a prism, a shutter, a program. He selects a range by its picture, its colour or its name, and 1 slider sets the amount of the range that has one.
import { createMemo, createSignal, For, Show } from "solid-js";
import { Fader } from "../../../ui/src/kit/index.ts";
import { choicesOf } from "./model.js";
import { goboSrc } from "./beam.js";
import { goboOf } from "./ranges.js";
import { controlOf, giveChoice, s, set } from "./store.js";
import { held, pickedOn } from "./values.jsx";

const AMOUNT = { turn: "Speed", rainbow: "Speed", strobe: "Speed", gobo: "Shake", angle: "Angle", sound: "Level" };
/** A long name with a number, in a small button: Sequence 3 for Automatic colour sequence 3. The title has the full name. */
const short = (name) => { const m = name.length > 14 && name.match(/(\S+ \d+)$/); return m ? m[1][0].toUpperCase() + m[1].slice(1) : name.replace(/ counter-clockwise$/, " ↺").replace(/ clockwise$/, " ↻"); };
/** The picture of a range, or nothing when only its name says what it is. */
function Look(p) {
  const r = p.of, src = (name) => (s.gobos ? goboSrc(name) : undefined), Img = (q) => <Show when={src(q.of)} fallback={<b />}><img src={src(q.of)} alt="" draggable={false} /></Show>;
  if (r.colours) return <i class="b-look" style={{ background: r.colours.length > 1 ? `linear-gradient(90deg, ${r.colours[0]} 50%, ${r.colours[1]} 50%)` : r.colours[0] }} />;
  if (r.half) return <i class="b-look b-half"><Img of={r.gobo} /><Img of={r.gobo2} /></i>;
  if (r.kind === "gobo") return <i class="b-look b-half"><Img of={goboOf(r)} /></i>;
  return p.round && r.kind === "open" ? <i class="b-look b-open" /> : null;
}
/** `of`: the key of the control. `large`: all choices with their names, for a view of 1 group. */
export function Choices(p) {
  const c = createMemo(() => controlOf(p.of)), [half, setHalf] = createSignal(false), all = createMemo(() => (c() ? choicesOf(c(), p.large && half()) : [])), now = createMemo(() => c() && pickedOn(c())), r = () => now()?.range, mine = (x) => !now().mixed && x === r();
  const seen = () => all().some((x) => x.kind === "gobo" || x.colours), blind = (x) => x.kind === "gobo" && !x.gobo && !x.half, halves = () => p.large && c()?.lists[0].some((x) => x.half), kind = () => (r()?.amount ? AMOUNT[r().kind] : null) ?? AMOUNT[all().find((x) => x.amount)?.kind] ?? "Level";
  return (<Show when={c()}><div class="b-pick" data-pick={p.of} data-large={p.large ? "" : undefined} data-last={s.last === p.of ? "" : undefined} data-slider={c().how === "both" ? "" : undefined} data-seen={seen() ? "" : undefined} data-few={all().length < 4 ? "" : undefined}>
    <header><button type="button" class="b-pick-name" title={p.large ? c().name : `Show all choices of ${c().name}`} onClick={() => { set("last", p.of); if (!p.large) p.onOpen(); }}>{c().name}</button><span data-held={held(p.of) ? "" : undefined}>{now().mixed ? "mixed" : r()?.name}</span>
      <Show when={halves()}><button type="button" class="b-small" aria-pressed={half()} onClick={() => setHalf(!half())}>Between 2 slots</button></Show><Show when={p.large && all().some(blind)}><small>No pictures in the fixture file: the ring has the number</small></Show></header>
    <div class="b-pick-list" role="group" aria-label={c().name}><For each={all()} fallback={<p class="b-none">These fixtures have no choice in common</p>}>{(x) => <button type="button" data-kind={x.kind} data-shake={x.shake ? "" : undefined} data-bare={x.kind === "gobo" || x.colours || x.half || (seen() && x.kind === "open") ? undefined : ""} aria-pressed={mine(x)} data-held={mine(x) && held(p.of) ? "" : undefined} title={blind(x) ? `${x.name}, no picture in the fixture file` : x.name} onClick={() => giveChoice(c(), x, mine(x) ? now().place : 0.5)}><Look of={x} round={seen()} /><span>{p.large ? x.name : short(x.name)}</span></button>}</For></div>
    <Show when={c().how === "both"}><div class="b-fader"><Fader label={kind()} most={100} value={r()?.amount && !now().mixed ? Math.round(now().place * 100) : 0} held={held(p.of) && !!r()?.amount} says={now().mixed ? "mixed" : r()?.amount ? undefined : "–"} {...(r()?.amount && !now().mixed ? {} : { off: "" })} onChange={(v) => giveChoice(c(), r(), v / 100)} /></div></Show></div></Show>);
}
