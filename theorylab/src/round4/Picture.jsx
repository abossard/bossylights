// The small pictures of cues and FX. A picture that stands still is drawn 1 time, and again only when its values, the rig or its size change. Only a picture that plays, or that is under the mouse, moves.
import { createEffect, createMemo, createRoot, createSignal, on, onCleanup, onMount } from "solid-js";
import { goboSrc, ready } from "./beam.js";
import { drawLight } from "./drawLight.js";
import { spend } from "./load.js";
import { lightFor } from "./parts.jsx";
import { clock, s, show } from "./store.js";
import { shownCue } from "./cue-contents/edits.js";

/** What the pictures need of the rig, as 1 text: they change only when it changes. */
const rig = createRoot(() => createMemo(() => JSON.stringify([show.fixtures.map((f) => [f.id, f.type, f.mode, f.panel]), show.groups, show.types, s.gobos, s.scripts])));
// 1 loop for all pictures: those that move at each second frame, and then those that wait to be drawn 1 time: 1 or more in each frame, and no more than 4 ms.
const live = new Set(), once = new Set(), near = new Set(); let raf = 0, count = 0;
const loop = (now) => { raf = 0; count++; if (count % 2 || once.size) spend("Pictures on buttons", () => { if (count % 2) for (const draw of live) draw(now); const from = performance.now(); for (const draw of once) { once.delete(draw); draw(now); if (performance.now() - from > 4) break; } }); if (live.size || once.size) raf = requestAnimationFrame(loop); };
/** How many of them are in view, and how many of these move. */
export const pictures = () => [near.size, live.size];
const wake = () => { raf ||= requestAnimationFrame(loop); };
/** A canvas that draws itself: `draw(context, width, height, moves, scale)`, again when `key()` changes, and all the time while `moves()`. */
export function Canvas(p) {
  let box; const [size, setSize] = createSignal(""), [inView, setInView] = createSignal(false);
  const draw = () => { const w = box.clientWidth, h = box.clientHeight, scale = Math.min(2, devicePixelRatio); if (!w || !h) return; if (box.width !== Math.round(w * scale) || box.height !== Math.round(h * scale)) { box.width = Math.round(w * scale); box.height = Math.round(h * scale); } const c = box.getContext("2d"); c.setTransform(scale, 0, 0, scale, 0, 0); p.draw(c, w, h, !!p.moves?.(), scale); };
  onMount(() => { const seen = new ResizeObserver(() => setSize(`${box.clientWidth} ${box.clientHeight}`)), view = new IntersectionObserver(([x]) => setInView(x.isIntersecting)); seen.observe(box); view.observe(box); onCleanup(() => { seen.disconnect(); view.disconnect(); }); });
  createEffect(() => { const moves = inView() && p.moves?.(); if (moves) { live.add(draw); wake(); } else live.delete(draw); if (!inView()) return near.delete(draw); near.add(draw); p.key?.(); size(); once.add(draw); wake(); });
  onCleanup(() => { live.delete(draw); once.delete(draw); near.delete(draw); });
  return <canvas ref={box} class={`b-picture ${p.class ?? ""}`} aria-hidden="true" onPointerDown={(e) => p.onDown?.(e)} />;
}
/** Where an FX stands in a still picture, in beats: here a Chase has its light near the middle, and a Strobe is on. */
const STILL = 2;
/** The light of a cue stack or of 1 cue. `cues()`: the cues, `cue()`: the one that plays, else none, `moves()`, `speed()`. With several cues, a still picture shows up to 4 of them side by side, and under the mouse they come one after the other. `low`: the part at the bottom that the name covers, less on a high picture. `level()`: the level of the cue stack, so a low one has a dark picture. */
export function Picture(p) {
  const [late, setLate] = createSignal(0), seen = () => p.cues().map(shownCue), text = createMemo(() => JSON.stringify([seen().map((c) => c.values), p.cue?.(), p.speed?.(), p.level?.()]));
  // A gobo is a picture that loads. When it is here, the still picture is drawn again.
  createEffect(on([text, () => s.gobos], () => { const names = [...new Set(text().match(/"is":"[^"|]+/g) ?? [])].map((x) => x.slice(6)).filter(goboSrc); if (names.length) ready(names).then(() => setLate((n) => n + 1)); }));
  const draw = (c, w, h, moves, scale) => {
    const cues = seen(), beats = moves ? clock.beats : STILL, time = moves ? performance.now() / 1000 : 0, o = { beats: beats * (p.speed?.() ?? 1), time, scale, still: !moves, zero: p.level?.() === 0, low: p.low ? Math.min(p.low * 1.3, (p.low * 100) / h) : 0 }; if (!cues.length) return c.clearRect(0, 0, w, h);
    const now = p.cue?.() ?? (moves && cues.length > 1 ? Math.floor(beats / 2) % cues.length : undefined), list = now !== undefined ? [cues[now] ?? cues[0]] : cues.slice(0, 4), wide = w / list.length;
    list.forEach((q, i) => { drawLight(c, [i * wide, 0, wide, h], lightFor(q.values, o.beats, !moves, p.level?.()), o); if (i) { c.fillStyle = "#1a1714"; c.fillRect(i * wide - 1, 0, 2, h); } });
  };
  return <Canvas class={p.class} moves={p.moves} key={() => [text(), rig(), late(), p.low]} draw={draw} />;
}
/** The signs of the controls, as lines in a box of 24 x 24. */
const SIGNS = { Automatic: "M12 4a8 8 0 1 0 .01 0M12 8v4l3 3", Once: "M3 12h12M11 7l5 5-5 5M20 5v14", "Ping-pong": "M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4", Random: "M3 7h4l10 10h4M3 17h4l10-10h4M18 4l3 3-3 3M18 14l3 3-3 3", layout: "M3 4h18v16H3zM9 4v16M9 12h12", fixture: "M8 3h8v4H8zM9 9h6l2 8H7zM12 20v2M7 20l-1 2M17 20l1 2", Blackout: "M12 4a8 8 0 1 0 .01 0M6.5 6.5l11 11", "Stop all": "M6 6h12v12H6z", Go: "M7 5l11 7-11 7z", Tap: "M8 3h8l3 18H5zM12 16l5-9", "Next page": "M5 12h13M13 6l6 6-6 6", "Previous page": "M19 12H6M11 6l-6 6 6 6", "Grand Master": "M12 3v18M7 9h10v4H7z", fader: "M12 3v18M7 9h10v4H7z", master: "M6 3v18M12 3v18M18 3v18M3 14h6M9 7h6M15 11h6", position: "M4 4h16v16H4zM12 4v16M4 12h16", tempo: "M8 3h8l3 18H5zM12 16l5-9", go: "M10 5l9 7-9 7zM4 5v14", speed: "M4 6l7 6-7 6zM12 6l7 6-7 6z" };
export const Sign = (p) => <svg class="b-sign" viewBox="0 0 24 24" aria-hidden={p.title ? undefined : "true"} aria-label={p.title} role={p.title ? "img" : undefined}>{p.title && <title>{p.title}</title>}<path d={SIGNS[p.of]} /></svg>;
