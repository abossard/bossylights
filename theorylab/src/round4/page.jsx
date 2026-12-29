// The page of cue stacks: large in Show, small in the Programmer, so Record has its goal in view.
import { createSignal, For, Show } from "solid-js";
import { css } from "./model.js";
import { change, go, moveCell, press, s, set, show, stackOf, stop } from "./store.js";
export const CELLS = 48;
export function Page(p) {
  const [from, setFrom] = createSignal(null), [to, setTo] = createSignal(null);
  const cells = () => show.pages[s.page]?.cells ?? {};
  const down = (n) => (e) => {
    if (e.button) return; const c = cells()[n]; if (s.record || !c) return press(n);
    const at = [e.clientX, e.clientY]; let moved = false;
    const find = (m) => { const x = document.elementsFromPoint(m.clientX, m.clientY).map((y) => y.closest?.("[data-cell]")).find(Boolean); return x ? Number(x.dataset.cell) : null; };
    const move = (m) => { if (!moved && Math.hypot(m.clientX - at[0], m.clientY - at[1]) > 8) { moved = true; setFrom(n); } if (moved) setTo(find(m)); };
    const up = (m) => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); if (moved) { const t = find(m); if (t !== null) moveCell(n, t); setFrom(null); setTo(null); } else press(n); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  };
  return (<div class="b-page-wrap">
    <div class="b-pages"><For each={show.pages}>{(x, i) => <button type="button" aria-pressed={s.page === i()} onClick={() => set({ page: i(), cell: null })}>{x.name}</button>}</For><button type="button" onClick={() => { change("Add page", (d) => { d.pages.push({ name: `Page ${d.pages.length + 1}`, cells: {} }); }); set("page", show.pages.length - 1); }}>+</button></div>
    <div class="b-page" data-small={p.small ? "" : undefined}><For each={Array.from({ length: CELLS }, (_, i) => i)}>{(n) => { const c = () => cells()[n], x = () => c() && stackOf(c().stack), on = () => x() && s.play[x().id]; return (
      <div role="button" tabindex="0" class="b-cell" data-cell={n} data-set={x() ? "" : undefined} data-on={on() ? "" : undefined} data-picked={s.focus === "cell" && s.cell === n ? "" : undefined} data-to={to() === n && from() !== n ? "" : undefined} data-from={from() === n ? "" : undefined} style={{ "--own": x() ? css(x().colour) : undefined }} onPointerDown={down(n)} onKeyDown={(e) => { if (e.key === " ") { e.preventDefault(); press(n); } }}>
        <Show when={x()}><b>{x().name}</b><Show when={!p.small || x().cues.length > 1}><small>{x().cues.length > 1 ? `${on() ? on().cue + 1 : "–"} of ${x().cues.length}` : ""}</small></Show>
          <Show when={c().face === "fader"}><input type="range" min="0" max="100" value={x().level} aria-label={`Level of ${x().name}`} onPointerDown={(e) => e.stopPropagation()} onInput={(e) => { const v = Number(e.currentTarget.value); setLevel(x().id, v); if (v && !s.play[x().id]) go(x().id, 0); if (!v) stop(x().id); }} /></Show></Show>
        <Show when={!x() && s.record}><em>Record here</em></Show>
      </div>); }}</For></div></div>);
}
import { setShow } from "./store.js";
export const setLevel = (id, v) => setShow("stacks", (x) => x.id === id, "level", v);
