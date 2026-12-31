// The FX as moving pictures, with the selected heads on them. A press puts one on the selection, and a second press stops it, also when a button gives it. No FX is a value too: a cue with it stops the FX below.
import { createSignal, For, Show } from "solid-js";
import { light, Choice, Slide } from "./parts.jsx";
import { Canvas } from "./Picture.jsx";
import { curve } from "./drawLight.js";
import { canFx, css, FX, fxNow, fxOn, fxStart, headsOf, nameOf, NO_FX } from "./model.js";
import { clock, fxOf, giveFx, giveScript, look, newGesture, s, set, show, targets, thing, whom } from "./store.js";
import { FxPicture } from "./Fx.jsx";
import { newFx } from "./fxrun.js";
import { SAMPLE } from "./scripts.js";

/** The heads of the selection in a picture, at most 16: [the FX place, the FX count, the colour of its light now or null]. With no selection it shows 4 heads. */
function heads() {
  const all = targets().flatMap(([f, h]) => (f.group && f.ids.length ? f.ids.map((id) => [thing(id), null]) : [[f, h]])).filter(([f]) => f), each = all.flatMap(([f, h]) => { const n = h === null ? headsOf(f) : 1, of = light.get(f.id)?.rgb; return Array.from({ length: Math.min(n, 16) }, (_, i) => { const k = h ?? Math.floor(((i + 0.5) * n) / Math.min(n, 16)), rgb = of && [of[k * 3], of[k * 3 + 1], of[k * 3 + 2]], top = rgb ? Math.max(...rgb) : 0; return top > 0.05 ? rgb.map((v) => v / top) : null; }); });
  const list = each.length ? each : [null, null, null, null]; return list.length <= 16 ? list : Array.from({ length: 16 }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / 16)]);
}
const PAPER = [0.96, 0.94, 0.9];
/** Draws 1 FX: a movement as its path, an intensity FX as the level of each head, and a colour FX as the colours over the heads. */
export function draw(c, w, h, attribute, fx, beats, large, given) {
  // 1 fixture has its own place in the FX of its group, so it stands there.
  const list = given ?? heads(), n = list.length, [only, more] = given ? [] : targets(), alone = only && !more && !only[0].group && fx.of > 1, place = (i) => (alone ? (fx.i + (i + 0.5) / n) / fx.of : (i + 0.5) / n), x = (i) => w * 0.07 + place(i) * w * 0.86, at = (i, t = beats) => fxNow({ ...fx, i: 0, of: 1, one: false }, t, [place(i), 0.5], i * 31, i, n);
  c.fillStyle = "#0d0b0a"; c.fillRect(0, 0, w, h);
  if (attribute === "Position") {
    const far = Math.min(h * 0.42, w * 0.2), way = (i, t) => { const [a, b] = at(i, t); return [w / 2 + (a / 25) * far * (fx.shape === "Line" ? w / h * 0.6 : 1), h / 2 - (b / 25) * far]; };
    c.strokeStyle = "rgb(244 239 230 / 0.35)"; c.lineWidth = large ? 2 : 1.5; c.beginPath(); for (let k = 0; k <= 48; k++) { const p = way(0, (k / 48) * fx.beats); if (k) c.lineTo(...p); else c.moveTo(...p); } c.stroke();
    list.forEach((rgb, i) => { c.fillStyle = css(rgb ?? PAPER); c.globalAlpha = i ? 0.8 : 1; c.beginPath(); c.arc(...way(i, beats), Math.max(2, h * (large ? 0.045 : 0.075)), 0, 7); c.fill(); }); c.globalAlpha = 1; return;
  }
  const wide = Math.min(((w * 0.86) / n / (alone ? fx.of : 1)) * 0.72, h * 0.3), high = h * (large ? 0.62 : 0.72), low = h * 0.88;
  list.forEach((rgb, i) => { const v = at(i), colour = attribute === "Colour" ? v : rgb ?? PAPER; c.fillStyle = "#1c1916"; c.fillRect(x(i) - wide / 2, low - high, wide, high); const tall = attribute === "Colour" ? high : Math.max(0.03, v) * high; c.globalAlpha = attribute === "Colour" ? 1 : 0.35 + 0.65 * v; c.fillStyle = css(colour); c.fillRect(x(i) - wide / 2, low - tall, wide, tall); c.globalAlpha = 1; });
  if (attribute === "Intensity" && !["Sparkle"].includes(fx.shape)) { c.strokeStyle = "rgb(244 239 230 / 0.55)"; c.lineWidth = large ? 2 : 1.5; curve(c, [w * 0.07, low - high, w * 0.86, high], fx, beats); }
}
/** The large picture of the FX that runs. A drag up or down sets its size, and to the left or the right its spread. */
function Large(p) {
  const [drag, setDrag] = createSignal(false);
  const down = (e) => { if (e.button) return; const box = e.currentTarget, from = [e.clientX, e.clientY], { size, spread } = p.fx(), fit = (v) => Math.round(Math.max(0, Math.min(100, v))); newGesture(); setDrag(true); box.setPointerCapture(e.pointerId);
    const move = (m) => giveFx(p.of, { size: fit(size - ((m.clientY - from[1]) / box.clientHeight) * 100), spread: fit(spread + ((m.clientX - from[0]) / box.clientWidth) * 100) }), up = () => { setDrag(false); box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", up); }; box.addEventListener("pointermove", move); box.addEventListener("pointerup", up); };
  return <div class="b-fx-large" data-drag={drag() ? "" : undefined} title="Drag up or down for the size, to the left or the right for the spread"><Canvas moves={() => true} onDown={down} draw={(c, w, h) => draw(c, w, h, p.of, p.fx(), clock.beats, true)} /><span>Drag: ↕ size {Math.round(p.fx().size)}, ↔ spread {Math.round(p.fx().spread)}</span></div>;
}
/** The FX with layers: those that he stored, and his favourite scripts. All others are in the layout with the FX library. */
function Scripts() {
  const list = () => [...show.fx.map((x) => x.id), ...s.favourites.filter((x) => !x.includes("/"))], of = (id) => show.fx.find((x) => x.id === id)?.def ?? Object.assign(newFx(id), {}), made = new Map(), def = (id) => (show.fx.some((x) => x.id === id) ? of(id) : made.get(id) ?? made.set(id, ((fx) => (Object.assign(fx.layers[0].settings, SAMPLE[id]), fx))(of(id))).get(id)), runs = () => fxOf("Script")[0], on = (id) => runs() && (show.fx.some((x) => x.id === id) ? runs().of === id : !runs().of && runs().layers?.[0]?.script === id && fxOn(runs())), can = () => whom().some((f) => canFx(f, "Script"));
  return <section data-scripts><header><h4>Scripts</h4><button type="button" class="b-small" title="All scripts and shapes, with a large preview, layers and settings" onClick={() => look("fxLibrary")}>All FX…</button></header>
    <div><For each={list()}>{(id) => <button type="button" class="b-shape" data-item="" aria-pressed={!!on(id)} aria-disabled={!can()} onClick={() => { if (!can()) return; newGesture(); giveScript(on(id) ? null : def(id)); }}><FxPicture of={() => def(id)} moves={() => true} /><b>{def(id).shape}</b></button>}</For></div></section>;
}
/** `only`: 1 attribute, or "All". */
const LACKS = { Position: "pan and tilt", Colour: "colour", Intensity: "dimmer", Script: "channel for an FX" };
export function Shapes(p) {
  const can = (g) => whom().some((f) => canFx(f, g)), why = (g) => (can(g) ? undefined : whom().length ? `${nameOf(whom())} has no ${LACKS[g]}` : "Select a group or a fixture first");
  return (<div class="b-pals b-shapes"><Show when={(p.only ?? "All") === "All"}><Scripts /></Show><For each={Object.keys(FX).filter((g) => (p.only ?? "All") === "All" || g === p.only)}>{(g) => { const fx = () => fxOf(g)[0], runs = () => (fxOn(fx()) ? fx() : null); return <section><header><h4>{g}</h4></header>
    <div><For each={[...FX[g], NO_FX]}>{(shape) => <button type="button" class="b-shape" data-item="" aria-pressed={fx()?.shape === shape} data-below={fxOf(g)[1] ? "" : undefined} aria-disabled={!can(g)} title={why(g)} onClick={() => { if (!can(g)) return set("say", why(g)); giveFx(g, fx()?.shape === shape ? null : { shape }); set("reveal", [`[data-fx="${g}"]`]); }}><Show when={shape !== NO_FX} fallback={<i class="b-picture b-no-fx" />}><Canvas moves={() => true} draw={(c, w, h) => draw(c, w, h, g, runs()?.shape === shape ? runs() : fxStart(g, shape), clock.beats)} /></Show><b>{shape}</b></button>}</For></div>
    <Show when={runs()}><div class="b-fx-set" data-fx={g}><Large of={g} fx={runs} /><div><Show when={runs().shape === "Strobe"} fallback={<Choice label="Beats for 1 cycle" options={[1, 2, 4, 8, 16]} picked={runs().beats} onPick={(beats) => giveFx(g, { beats })} />}><Choice label="Flashes in 1 beat" options={[1, 2, 4, 8]} picked={1 / runs().beats} onPick={(n) => giveFx(g, { beats: 1 / n })} /></Show><Slide label="Size" value={Math.round(runs().size)} onChange={(size) => giveFx(g, { size })} /><Slide label="Spread" value={Math.round(runs().spread)} onChange={(spread) => giveFx(g, { spread })} /></div></div></Show></section>; }}</For></div>);
}
