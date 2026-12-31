// The widgets of Auto-DJ: the song that runs, the selected rule, the list of rules, and all songs of the set.
import { createEffect, createMemo, createSignal, For, Index, on, onCleanup, onMount, Show, untrack } from "solid-js";
import "./autodj.css";
import { css, stripes } from "../model.js";
import { bring, First, item, paint, View } from "../parts.jsx";
import { Picture } from "../Picture.jsx";
import { follow } from "../rules/drag.js";
import { along, drawn, inPart, sameWhere, say } from "../rules/rules.js";
import { RuleChain, RuleChoices, RulePicture } from "../rules/Rule.jsx";
import { openSong, p, pause, setP, song, songs } from "../song-store.js";
import { timeAt } from "./plan.js";
import { clockOf, placeOf } from "../songs.js";
import { dragThing, heldOver, target, unlit, useTarget } from "../things.js";
import { plays, running, set, show, stackOf, stop, thing } from "../store.js";
import { addFunction, addReady, addStack, barNow, barsOfLabel, copyRule, dj, djGo, djPlay, dropStack, FUNCTIONS, functions, guess, hazing, holes, isDraft, keepOld, mostOfLabel, moveRule, newRule, numberOf, pickPlace, planOf, removeRule, reshape, rulesText, rules, ruleById, segAt, select, selRule, setDj, setThen, showFreeSong, songBeside, stacksOf, stateOf, toggleRule, wantsFree } from "./store.js";

const percent = (bar, of) => `${(bar / of) * 100}%`;
const place = (from, to, of) => ({ left: percent(from, of), width: percent(to - from, of) });
const count = (n) => `${n} ${n === 1 ? "bar" : "bars"}`;
/** The colours of the light of each cue stack. */
const inks = () => new Map(show.stacks.map((x) => {
  const colours = [...new Map(x.cues.flatMap((c) => stripes(c.values, thing)).map((c) => [css(c), c])).values()].slice(0, 6);
  // A chase or a wave of the intensity alone has no colour of its own: its light is white.
  return [x.id, colours.length || unlit(x.cues[0]?.values ?? {}) ? paint(colours) : "#f4efe6"];
}));
const name = (id) => stackOf(id)?.name ?? "";
/** The song that shows, its plan, and the bar where its playhead is. */
const shown = () => planOf(p.open);
const bar = () => (shown() ? barNow(shown(), p.t) : 0);
/** Is the light of the desk that of the song that shows? */
const lights = () => p.run?.song === p.open;
/** The place of the phase `i` as a whole, for a press on it. */
const wholeOf = (parts, i) => drawn(parts, i, parts[i].from, i, parts[i].to);

// ---- a cue stack comes onto a rule: by a drag, by hold and place, or by a press while the rule is selected
const TAKES = ["stack", "palette", "gobo", "fx", "group"];
const thingOf = (id) => ({ kind: "stack", id, name: name(id) });
/** What a thing does at a spot: { id } of a rule, or { where } of a phase. */
function planAt(x, spot) {
  const r = spot && (spot.where ? rules().find((y) => sameWhere(y.where, spot.where)) : ruleById(spot.id));
  if (!r) return spot?.where ? { says: say(spot.where) } : { why: "Select a rule first" };
  if (r.then.fn) return { why: `${FUNCTIONS[r.then.fn]} is a function. It takes no cue stack` };
  if (x.kind === "stack" && r.then.stacks.includes(x.id)) return { why: `Rule ${numberOf(r.id)} already has ${x.name}` };
  return { says: say(r.where) };
}
const putAt = (x, spot) => select(addStack(spot.where ? pickPlace(spot.where) : spot.id, x));
const selectedSpot = () => (dj.sel ? { id: dj.sel } : null);
const PRESS = {
  head: () => { const r = selRule(); return !r ? "Click a phase of the song first" : r.then.fn ? "The function takes no cue stack" : `Click a cue stack to add it to rule ${numberOf(r.id)}`; },
  mark: (x) => { const r = selRule(); return !r || r.then.fn || !TAKES.includes(x.kind) ? "" : x.kind === "stack" && r.then.stacks.includes(x.id) ? "✓" : "+"; },
};
const takes = (where, spotAt) => onMount(() => onCleanup(target(where, { takes: TAKES, hint: "Drag it to a rule or to a phase", spotAt, plan: planAt, put: putAt, selected: selectedSpot, next: selectedSpot, press: PRESS })));
const under = (x, y, attribute) => document.elementsFromPoint(x, y).map((e) => e.closest?.(`[${attribute}]`)).find(Boolean)?.getAttribute(attribute) ?? null;

/** The width of an element, so a text shows only where all of it has room. */
function useWidth() {
  const [width, setWidth] = createSignal(0);
  return [width, (el) => { const seen = new ResizeObserver(() => setWidth(el.clientWidth)); onMount(() => seen.observe(el)); onCleanup(() => seen.disconnect()); }];
}

// ---- the song that runs
export function AutoSong() {
  const [width, measure] = useWidth(), [stroke, setStroke] = createSignal(null);
  let lane;
  const got = shown, total = () => got()?.bars ?? 1;
  const barAt = (m) => { const box = lane.getBoundingClientRect(); return Math.max(0, Math.min(total() - 0.01, ((m.clientX - box.left) / box.width) * total())); };
  const partAt = (b) => got().parts.findIndex((q) => b >= q.from && b < q.to);
  const ink = createMemo(inks);
  const seek = (e) => { if (e.button) return; e.preventDefault(); const go = (m) => djGo(p.open, barAt(m)); go(e); follow(e, go, () => {}, () => p.open); };
  /** A press on a phase or on a piece selects its rule. A drag over bars draws the place of a rule. */
  const draw = (e) => {
    if (e.button || !got()) return; e.preventDefault(); useTarget("autosong");
    const b0 = barAt(e), i0 = partAt(b0), piece = e.target.closest("[data-rule]")?.dataset.rule;
    // A hand that goes to the end of a phase often goes a little over it. That is not the next phase yet.
    const of = (m) => {
      let b1 = barAt(m), i1 = partAt(b1); const parts = got().parts, border = i1 > i0 ? parts[i0].to : parts[i0].from;
      if (i1 !== i0 && Math.abs(b1 - border) < Math.max(1.2, (10 / width()) * total())) { b1 = i1 > i0 ? border - 0.01 : border; i1 = i0; }
      const where = drawn(parts, i0, b0, i1, b1), x = inPart(where, got(), i1);
      return { where, from: x.from ?? parts[i1].from, to: x.to ?? parts[i1].to };
    };
    follow(e, (m) => setStroke(of(m)), (moved, u) => {
      const last = stroke(); setStroke(null);
      if (!u) return;
      if (!moved && piece) return select(Number(piece));
      const where = moved && last ? last.where : wholeOf(got().parts, i0), from = moved && last ? last.from : got().parts[i0].from;
      pickPlace(where);
      // While the song stands, it goes to the place, so he sees its light.
      if (!p.playing && !moved) djGo(p.open, from);
    // The drawn bars belong to this song and to these rules.
    }, () => `${p.open} ${rulesText()}`);
  };
  // A number at the right end shows only when all of it has room.
  const ticks = createMemo(() => { const step = [8, 16, 32, 64].find((n) => (n / total()) * width() > 44) ?? 128; return Array.from({ length: Math.ceil(total() / step) }, (_, i) => i * step).filter((n) => (1 - n / total()) * width() > 30); });
  takes("autosong", (el, x, y) => { const id = under(x, y, "data-rule"), part = under(x, y, "data-part"); return id ? { id: Number(id) } : part !== null ? { where: wholeOf(got().parts, Number(part)), part: Number(part) } : null; });
  createEffect(() => { if (wantsFree() && got()) untrack(showFreeSong); });
  const seg = createMemo(() => segAt(got(), bar()));
  /** What comes next: { in: bars, stack, rule, song }. */
  const next = createMemo(() => {
    const g = got(), now = seg(); if (!g || !now || !dj.on) return null;
    const to = !g.recorded && g.segs.find((x) => x.from >= now.to && (x.rule !== now.rule || x.stack !== now.stack));
    return to ? { in: Math.ceil(to.from - Math.floor(bar())), stack: to.stack, rule: to.rule } : { in: Math.ceil(g.bars - Math.floor(bar())), song: songBeside(p.open, 1).title };
  });
  /** The cue stacks that he started by hand, the top one first. */
  const byHand = createMemo(() => running().filter((r) => !r.song));
  const title = (id) => songs().find((x) => x.id === id)?.title;
  /** The song that plays while he looks at another one, or null. */
  const other = () => (p.run && !lights() ? title(p.run.song) : null);
  /** What Auto-DJ, or the song, gives at the playhead. */
  const auto = createMemo(() => {
    const g = seg(), cue = got()?.cues.find((c) => c.at <= p.t + 0.005 && p.t < c.to - 0.005);
    const kept = got()?.recorded && "You recorded this song. The desk plays your recording and not the rules.";
    if (cue) return { big: name(cue.stack), stack: cue.stack, small: kept || "A cue of this song" };
    if (kept) return { big: "Recording", small: kept };
    if (!dj.on) return { big: "Auto-DJ is off", small: "The desk plays the cue stacks of the layout Song" };
    const away = other();
    if (!g?.stack) return { big: "No rule here", small: away ? `Click this phase to make a rule. The rig shows ${away}` : "No cue stack plays. Click this phase to make a rule", hole: true };
    return { big: name(g.stack), stack: g.stack, small: `Rule ${numberOf(g.rule)}: ${say(ruleById(g.rule).where)}` };
  });
  const playing = () => p.playing && lights();
  const now = () => {
    const [top, ...more] = byHand(), x = auto(); if (!top) return x;
    const choice = got()?.recorded ? "nothing, the desk plays the recording of this song" : !dj.on ? "off" : x.stack ? `${x.big}${seg()?.rule ? `, rule ${numberOf(seg().rule)}` : ""}` : "no rule here, so no cue stack plays";
    return { big: `By hand: ${top.x.name}${more.length ? ` and ${more.length} more` : ""}`, stack: top.x.id, small: `Auto-DJ: ${choice}`, hand: top };
  };
  return (
    <View name="Auto-DJ" flush class="dj-view-song" tools={<div class="b-transport dj-transport">
      <OffOn of="Auto-DJ" on={dj.on} off="Off: the rules change nothing (A)" title="On: the rules select the cue stacks (A)" onPick={(on) => setDj("on", on)} />
      <button type="button" class="b-play" aria-pressed={p.playing} title="Space" onClick={djPlay}>{!p.playing ? "▶ Play" : other() ? `❚❚ Pause ${other()}` : "❚❚ Pause"}</button>
      <select class="dj-pick" aria-label="Song" onChange={(e) => djGo(e.currentTarget.value, 0)}><For each={songs()}>{(x) => <option value={x.id} selected={p.open === x.id}>{x.title}, {x.artist}</option>}</For></select>
      <b class="b-time b-bar" title="Bar and beat"><small>Bar</small>{placeOf(song(), Math.max(song().first, p.t))}</b>
      <b class="b-time dj-bpm" title={clockOf(p.t, true)}><small>BPM</small>{Math.round(song().bpm)}</b>
      <button type="button" class="dj-fast" aria-pressed={p.fast > 1} title="8 times as fast, to test the rules" onClick={() => setP("fast", p.fast > 1 ? 1 : 8)}>8× speed</button>
    </div>}>
      <Show when={got()} fallback={<p class="b-none b-inset">No song yet. Add songs in Song.</p>}>
        <div class="dj-song" data-take="autosong" {...item(true)} onPointerDown={() => useTarget("autosong")}>
          <div class="dj-ruler" ref={(el) => { lane = el; measure(el); }} onPointerDown={seek} title="Click to jump"><For each={ticks()}>{(n) => <span style={{ left: percent(n, total()) }}>{n + 1}</span>}</For></div>
          <div class="dj-lanes" onPointerDown={draw}>
            <div class="dj-phases"><Index each={got().parts}>{(q, i) => <div class="dj-phase" data-phase={q().is} data-part={i} data-on={seg()?.part === i ? "" : undefined} data-over={heldOver("autosong")?.spot?.part === i ? (heldOver("autosong").plan.why ? "bad" : "") : undefined} style={place(q().from, q().to, total())} title={`${q().is}, ${count(q().to - q().from)}. Click for its rule, or drag over bars`}><s /><b>{q().is}</b></div>}</Index></div>
            <div class="dj-pieces">
              <Show when={!got().recorded} fallback={<div class="dj-piece" data-own="" style={place(0, total(), total())} title="You recorded this song. The desk plays your recording and not the rules"><s /><span>Recorded</span></div>}>
                <Index each={got().segs}>{(g) => <Show when={g().rule} fallback={<div class="dj-piece" data-hole="" data-part={g().part} style={place(g().from, g().to, total())} title="No rule, so no cue stack plays here. Click to make a rule"><s /><span>Light off</span><span>no rule</span></div>}>
                  <div class="dj-piece" data-rule={g().rule} data-part={g().part} data-sel={g().rule === dj.sel ? "" : undefined} data-off={dj.on ? undefined : ""} style={{ ...place(g().from, g().to, total()), "--ink": ink().get(g().stack) }} title={`Rule ${numberOf(g().rule)}: ${name(g().stack)}, ${count(g().to - g().from)}`}><s /><em>{numberOf(g().rule)}</em><span>{name(g().stack)}</span></div>
                </Show>}</Index>
              </Show>
            </div>
            <Show when={stroke()}>{(x) => <><i class="dj-drawn" style={place(x().from, x().to, total())} /><em class="dj-tip" style={{ left: `${Math.min((x().from / total()) * 100, 55)}%` }}>{say(x().where)}</em></>}</Show>
          <i class="dj-head" style={{ left: percent(Math.min(total(), bar()), total()) }} />
          </div>
          <div class="dj-extra" title="Functions, and the recording of this song">
            <For each={got().fns}>{(f) => <i class="dj-fn-bar" data-sel={f.rule === dj.sel ? "" : undefined} data-end={f.to / total() > 0.92 ? "" : undefined} style={place(f.from, f.to, total())} onClick={() => select(f.rule)} title={`${FUNCTIONS[ruleById(f.rule)?.then.fn]}, ${count(f.to - f.from)}`}><b>Haze</b></i>}</For>
            <For each={got().cues}>{(c) => { const from = () => (c.at - got().song.first) / (got().song.period * 4), to = () => (c.to - got().song.first) / (got().song.period * 4); return <i class="dj-cue-bar" style={place(from(), to(), total())} title={`Recording of this song: ${name(c.stack)}`} />; }}</For>
          </div>
          <div class="dj-now">
            <div class="dj-what" data-hole={now().hole ? "" : undefined} data-hand={now().hand ? "" : undefined}>
              <span class="dj-lamp" style={{ "--ink": now().stack ? ink().get(now().stack) : "transparent" }} />
              <span><b><small>{playing() ? "Now" : "Here"}</small>{now().big}</b><i>{now().small}</i></span>
              <Show when={now().hand}><button type="button" class="dj-stop" title="Then Auto-DJ selects the cue stacks again" onClick={() => stop(now().hand.key ?? now().hand.x.id)}>Stop {now().hand.x.name}</button></Show>
            </div>
            <div class="dj-notes">
              <Show when={!now().hand}><span>Drag over the bars to make a rule</span></Show>
              <Show when={hazing()}><span data-fn>Haze is on</span></Show>
              <Show when={other()}><button type="button" class="b-small" title="Show the song that plays" onClick={() => openSong(p.run.song)}>Playing: {other()}</button></Show>
              <Show when={other() && p.playing}><button type="button" class="b-small" title="This song plays now, from the bar that shows" onClick={() => { pause(); djGo(p.open, barNow(got(), p.t) - 0.01, true); }}>Play this song</button></Show>
            </div>
            <Show when={next()}>{(x) => <div class="dj-next"><small>{x().in === 1 ? "In 1 bar:" : `In ${x().in} bars:`}</small><b><Show when={!x().song} fallback={x().song}><span class="dj-lamp" style={{ "--ink": x().stack ? ink().get(x().stack) : "transparent" }} />{x().stack ? `${name(x().stack)}, rule ${numberOf(x().rule)}` : "Light off"}</Show></b></div>}</Show>
          </div>
        </div>
      </Show>
    </View>
  );
}

// ---- the selected rule
const PICKS = [["chance", "Random"], ["order", "In order"], ["fresh", "Random, no repeat"]];
const EVERY = [[0, "Once per phase"], [8, "Every 8 bars"], [16, "Every 16 bars"]];
/** Off and On beside each other: the filled word is the state now, and a press on a word sets it. */
const OffOn = (q) => <span class="dj-switch" role="group" aria-label={q.of}><button type="button" aria-pressed={!q.on} title={q.off} onClick={() => q.onPick(false)}>Off</button><button type="button" aria-pressed={q.on} title={q.title} onClick={() => q.onPick(true)}>On</button></span>;
const Chips = (q) => <div class="b-choice r-chips" role="group" aria-label={q.label}><span>{q.label}</span><div><For each={q.options}>{([value, words]) => <button type="button" aria-pressed={q.picked === value} disabled={q.off} onClick={() => q.onPick(value)}>{words}</button>}</For></div></div>;
/** 1 cue stack of a rule. It moves while it plays. A drag takes it to another rule. */
function Tile(q) {
  const x = () => stackOf(q.id), now = createMemo(() => q.now);
  return (
    <span class="dj-tile" data-now={now() ? "" : undefined} title={`${x()?.name}: drag it to another rule or to a phase`} onPointerDown={(e) => !e.button && e.target.tagName !== "BUTTON" && dragThing(e, () => thingOf(q.id))}>
      <Picture cues={() => x()?.cues ?? []} cue={() => (now() ? plays(q.id)?.cue : undefined)} moves={() => now() && p.playing} level={() => x()?.level} low={0.3} />
      <b>{x()?.name}</b>
      <button type="button" aria-label={`Remove ${x()?.name} from the rule`} onClick={() => dropStack(q.rule, q.id)}>×</button>
    </span>
  );
}
export function AutoRule() {
  const r = selRule, got = shown, whole = createMemo(() => Math.floor(bar()) + 0.01);
  takes("autorule", () => selectedSpot());
  const state = createMemo(() => r() && stateOf(r(), got(), whole()));
  /** The blocks while the song plays. The lit block says what the rule does now, each other block why it stops the rule. */
  const live = createMemo(() => {
    if (!r() || !got()) return null;
    const { is, text, k } = state();
    return { ...along(r().where, got(), whole(), is === "soon"), stop: { k, text, good: is === "plays" || is === "here" } };
  });
  /** Where the song is in the lit block, from 0 to 1, or null. */
  const head = createMemo(() => {
    const x = live(), part = x && got().parts[x.part]; if (!part || !x.on[r().where.at] || bar() < part.from || bar() >= part.to) return null;
    const { path, at, span } = r().where, n = Math.max(barsOfLabel(path[at].is), span?.bars ?? 0);
    const at1 = !span ? (bar() - part.from) / (part.to - part.from) : span.edge === "start" ? (bar() - part.from) / n : 1 - (part.to - bar()) / n;
    return at1 >= 0 && at1 <= 1 ? at1 : null;
  });
  const lit = () => r().where.path[r().where.at].is;
  const current = () => (dj.on && lights() && p.playing ? segAt(got(), bar()) : null);
  const chain = () => `${dj.sel} ${rulesText()}`;
  return (
    <View name={r() ? say(r().where) : "Rule"} flush class={r() && say(r().where).length > 60 ? "dj-view-rule dj-long" : "dj-view-rule"} reading={r() ? <><Show when={!r().then.fn} fallback="Function">Rule {numberOf(r().id)}</Show> · <em data-state={state().is}>{state().text}</em></> : ""}
      tools={<Show when={dj.keep}><button type="button" class="b-small dj-keep" title={`Keep also: ${say(dj.keep.where)}`} onClick={keepOld}>Also keep the old rule</button></Show>}>
      <div class="dj-editor" data-take="autorule" data-over={heldOver("autorule") ? (heldOver("autorule").plan?.why ? "bad" : "") : undefined} onPointerDown={() => useTarget("autorule")}>
        <Show when={r()} fallback={<First name="Add a rule" text="Click a phase of the song above, or drag over its bars" run={() => got() && pickPlace(wholeOf(got().parts, Math.max(0, segAt(got(), bar())?.part ?? 0)))} />}>
          <RuleChain of={chain} where={r().where} bars={barsOfLabel} guess={(by) => guess(r().where.path.at(by < 0 ? 0 : -1).is, by)} live={live()} head={head()} onChange={(where) => reshape(r().id, where)} />
          <RuleChoices where={r().where} most={mostOfLabel(lit())} bpm={got()?.bpm ?? 125} onChange={(where) => reshape(r().id, where)} />
          <Show when={!r().then.fn} fallback={<div class="dj-then"><span class="dj-label">Function</span><div class="dj-stacks"><span class="dj-function" data-now={hazing() ? "" : undefined}>{FUNCTIONS[r().then.fn]}</span></div></div>}>
            <div class="dj-then">
              <span class="dj-label">Cue stacks</span>
              <div class="dj-stacks">
                <For each={stacksOf(r())}>{(id) => <Tile id={id} rule={r().id} now={current()?.rule === r().id && current()?.stack === id} />}</For>
                <button type="button" class="dj-slot" data-need={stacksOf(r()).length ? undefined : ""} onClick={() => set("say", "Click a cue stack in the Library, or drag one here")}>{stacksOf(r()).length ? "+" : "Click cue stacks in the Library, at the left"}</button>
              </div>
            </div>
            <div class="dj-how">
              <Chips label="Which one" options={PICKS} picked={r().then.pick} off={stacksOf(r()).length < 2} onPick={(pick) => setThen(r().id, { pick })} />
              <Chips label="When" options={EVERY} picked={r().then.every} off={stacksOf(r()).length < 2} onPick={(every) => setThen(r().id, { every })} />
            </div>
          </Show>
        </Show>
      </div>
    </View>
  );
}

// ---- all rules
export function AutoRules() {
  const [drag, setDrag] = createSignal(null);
  const got = shown, whole = createMemo(() => Math.floor(bar()) + 0.01), ink = createMemo(inks);
  let box, list;
  takes("autorules", (el, x, y) => { const id = under(x, y, "data-rule-row"); return id ? { id: Number(id) } : null; });
  const show1 = (id) => queueMicrotask(() => { const row = box?.querySelector(`[data-rule-row="${id}"]`); bring(row?.closest(".b-scroll"), row); });
  // The rule that he selects comes into view, and the rule that plays, but not while his mouse or his keys are in the list.
  createEffect(on(() => dj.sel, show1));
  const playingRule = createMemo(() => (dj.on ? segAt(got(), bar())?.rule : null));
  createEffect(() => { const id = playingRule(); if (id && !drag() && !box?.matches(":hover") && !box?.contains(document.activeElement)) show1(id); });
  /** A press selects the rule. A drag moves it: the line shows its new place. */
  const down = (e, r) => {
    if (e.button || e.target.closest("button")) return; e.preventDefault(); select(r.id);
    if (r.then.fn || isDraft(r.id)) return;
    const to = (m) => { const room = list.getBoundingClientRect(); if (m.clientX < room.left || m.clientX > room.right || m.clientY < room.top || m.clientY > room.bottom) return null; const rows = [...list.querySelectorAll("[data-order]")], i = rows.findIndex((el) => { const b = el.getBoundingClientRect(); return m.clientY < b.top + b.height / 2; }); return i < 0 ? rows.length : i; };
    follow(e, (m) => setDrag({ id: r.id, to: to(m) }), (moved) => { const x = drag(); setDrag(null); if (!moved || x?.to == null) return; const from = rules().findIndex((y) => y.id === x.id), at = x.to > from ? x.to - 1 : x.to; if (at !== from) moveRule(x.id, at); }, rulesText);
  };
  const Row = (q) => {
    const r = () => q.rule, state = createMemo(() => stateOf(r(), got(), whole())), words = () => say(r().where);
    const now = () => (state().is === "plays" && !r().then.fn ? segAt(got(), bar())?.stack : null);
    // The list says only what plays, what comes, and what never does. The editor has the full reason.
    const says = () => { const { is, text } = state(); return is === "empty" ? "Never plays: no cue stack yet" : ["plays", "soon", "never"].includes(is) ? text : ""; };
    return (
      <div class="dj-rule" {...item(dj.sel === r().id, () => select(r().id))} data-draft={isDraft(r().id) ? "" : undefined} data-rule-row={r().id} data-order={r().then.fn ? undefined : ""} data-sel={dj.sel === r().id ? "" : undefined} data-state={state().is} data-off={r().off ? "" : undefined}
        data-drop={!r().then.fn && drag()?.to === numberOf(r().id) - 1 ? "above" : !r().then.fn && drag()?.to === rules().length && numberOf(r().id) === rules().length ? "below" : undefined}
        data-over={heldOver("autorules")?.spot?.id === r().id ? (heldOver("autorules").plan.why ? "bad" : "") : undefined}
        aria-label={words()} onPointerDown={(e) => down(e, r())}>
        <b class="dj-number">{r().then.fn ? "" : numberOf(r().id)}</b>
        <RulePicture of={r().where} />
        <span class="dj-tools">
          <OffOn of="This rule" on={!r().off} off="Off: this rule changes nothing" title="On: this rule plays when it fits" onPick={(on) => on === !!r().off && toggleRule(r().id)} />
          <button type="button" aria-label={`Remove rule ${words()}`} title="Remove" onClick={() => removeRule(r().id)}>×</button>
        </span>
        <p>{words()}</p>
        <span class="dj-uses">
          <Show when={!r().then.fn} fallback={<span data-now={state().is === "plays" ? "" : undefined}>{FUNCTIONS[r().then.fn]}</span>}>
            <For each={stacksOf(r())}>{(id) => <span data-now={now() === id ? "" : undefined}><i style={{ background: ink().get(id) }} />{name(id)}</span>}</For>
          </Show>
        </span>
        <div class="dj-status"><small title={says()}>{says()}</small>
        <Show when={state().by}><button type="button" class="dj-up" title={`Move this rule above rule ${numberOf(state().by)}`} onClick={() => moveRule(r().id, numberOf(state().by) - 1)}>Move up</button></Show></div>
      </div>
    );
  };
  return (
    <View name="Rules" flush class="dj-view-rules" reading="The top rule wins" tools={<button type="button" class="b-small" title="A new rule for the phase at the playhead" disabled={!got()} onClick={() => newRule(wholeOf(got().parts, segAt(got(), bar())?.part ?? 0))}>+ Rule</button>}>
      <div class="dj-rules" ref={box} data-take="autorules" onPointerDown={() => useTarget("autorules")}>
        <div class="b-scroll dj-list" ref={list}><For each={rules()} fallback={<div class="dj-empty"><First name="Add ready rules" text="For the phases of each song, with the cue stacks of the page" run={addReady} /><p class="b-none">Or click a phase of the song to make 1 rule.</p></div>}>{(r) => <Row rule={r} />}</For></div>
        <header class="dj-head-of"><h3>Functions</h3><button type="button" class="b-small" onClick={addFunction}>+ Haze</button></header>
        <div class="b-scroll dj-fns"><For each={functions()} fallback={<p class="b-none b-inset">A function runs at the place of its rule, for example haze at each Drop.</p>}>{(r) => <Row rule={r} />}</For></div>
      </div>
    </View>
  );
}

// ---- all songs of the set
export function AutoSongs() {
  const ink = createMemo(inks), share = createMemo(() => Math.round(holes() * 100));
  /** Shows a song at a bar, and does not change what plays: Play on it makes it the song that plays. */
  const look = (x, at) => { openSong(x.id); if (p.run?.song !== x.id) setP("t", timeAt(x, at)); };
  const press = (e, x) => { const strip = e.currentTarget.querySelector(".dj-strip").getBoundingClientRect(); look(x, e.clientY >= strip.top - 2 ? Math.max(0, Math.min(0.999, (e.clientX - strip.left) / strip.width)) * planOf(x.id).bars : 0); };
  const toHole = () => {
    for (const x of songs()) { const got = planOf(x.id), hole = !got.recorded && got.segs.find((g) => !g.rule); if (hole) { look(x, hole.from); return pickPlace(wholeOf(got.parts, hole.part)); } }
  };
  return (
    <View name="All songs" flush class="dj-view-songs" reading={share() ? <button type="button" class="dj-hole" title="Go to the first part with no rule" onClick={toHole}>No rule in {share()} % of the bars</button> : rules().length ? "A rule plays in each bar" : "No rules"}>
      <div class="b-scroll dj-set">
        <For each={songs()}>{(x) => { const got = () => planOf(x.id); return (
          <button type="button" class="dj-track" aria-pressed={p.open === x.id} data-run={p.run?.song === x.id ? "" : undefined} title={`${x.title}, ${x.artist}: click to see it on the timeline`} onClick={(e) => press(e, x)}>
            <span class="dj-title"><b>{x.title}</b><small>{got()?.recorded ? "your recording" : Math.round(x.bpm)}</small></span>
            <Show when={got()}>{(g) => <span class="dj-strip">
              <For each={g().parts}>{(q) => <i class="dj-bit" data-phase={q.is} style={place(q.from, q.to, g().bars)} />}</For>
              <For each={g().segs}>{(y) => <i class="dj-run" data-hole={y.rule || g().recorded ? undefined : ""} data-own={g().recorded ? "" : undefined} data-sel={y.rule && y.rule === dj.sel ? "" : undefined} style={{ ...place(y.from, y.to, g().bars), "--ink": y.stack ? ink().get(y.stack) : "" }} />}</For>
              <For each={g().fns.filter((f) => f.rule === dj.sel)}>{(f) => <i class="dj-run" data-sel="" data-fn="" style={place(f.from, f.to, g().bars)} />}</For>
              <Show when={p.open === x.id}><i class="dj-head" style={{ left: percent(Math.min(g().bars, bar()), g().bars) }} /></Show>
            </span>}</Show>
          </button>); }}</For>
      </div>
    </View>
  );
}

// ---- the line of actions
const none = "Select a rule";
export const autoActions = {
  what: () => { const r = selRule(); return r ? (r.then.fn ? FUNCTIONS[r.then.fn] : `Rule ${numberOf(r.id)}`) : "Auto-DJ"; },
  list: () => {
    const r = selRule(), draft = r && isDraft(r.id), i = r && !r.then.fn && !draft ? numberOf(r.id) - 1 : -1, not = !r ? none : draft ? "Add a cue stack first" : undefined;
    return [
      { name: p.playing ? "Pause" : "Play", key: " ", keyName: "Space", main: true, run: djPlay },
      { name: dj.on ? "Turn Auto-DJ off" : "Turn Auto-DJ on", key: "A", wide: 1.2, run: () => setDj("on", !dj.on) },
      { name: "Next song", key: "N", sub: songBeside(p.open, 1)?.title, wide: 1.3, off: songs().length ? undefined : "No song yet", run: () => djGo(songBeside(p.open, 1).id, 0) },
      { name: "Move up", key: "⌥ArrowUp", keyName: "⌥↑", off: i > 0 ? undefined : i === 0 ? "It is the first rule" : not ?? none, run: () => moveRule(r.id, i - 1) },
      { name: "Move down", key: "⌥ArrowDown", keyName: "⌥↓", off: i < 0 ? not ?? none : i < rules().length - 1 ? undefined : "It is the last rule", run: () => moveRule(r.id, i + 1) },
      { name: r?.off ? "Turn rule on" : "Turn rule off", key: "O", wide: 1.2, off: not, run: () => toggleRule(r.id) },
      { name: "Copy rule", key: "D", off: not, run: () => copyRule(r.id) },
      { name: "Remove", sub: "rule", key: "Backspace", keyName: "⌫", last: true, colour: "danger", off: r ? undefined : none, run: () => removeRule(r.id) },
    ];
  },
};
