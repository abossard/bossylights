// What the owner thinks of a layout. It is a part of the mockup page and not of the desk.
import { createSignal, For, onMount, Show } from "solid-js";
import { s } from "./store.js";
const KEY = "bossylights-round-4-notes";
export function Notes() {
  const [on, setOn] = createSignal(false), [list, setList] = createSignal([]), [db, setDb] = createSignal(null); let box;
  onMount(async () => { try { setList(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { /* a page with no storage */ } try { const d = window.claude && (await window.claude.use("db")); if (d) { setDb(d); d.collection("notes").onSnapshot((snap) => setList(snap.docs.map((x) => x.data()).sort((a, b) => a.at - b.at))); } } catch { /* it stays in this browser */ } });
  const save = async () => { const text = box.value.trim(); if (!text) return; const n = { at: Date.now(), layout: s.layout, text }; setList((l) => [...l, n]); box.value = ""; try { localStorage.setItem(KEY, JSON.stringify(list())); } catch { /* no storage */ } try { await db()?.doc(`notes/n${n.at}`).set(n); } catch { /* it stays in this browser */ } };
  return (<div class="b-notes"><button type="button" aria-expanded={on()} onClick={() => setOn(!on())}>Comment on this mockup{list().length ? ` (${list().length})` : ""}</button>
    <Show when={on()}><div class="b-over"><h3>{s.layout}</h3><textarea ref={(el) => { box = el; queueMicrotask(() => el.focus()); }} aria-label="Your comment" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") setOn(false); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); }} /><button type="button" onClick={save}>Save comment ⌘Enter</button><For each={[...list()].reverse()}>{(n) => <p><b>{n.layout}</b> {n.text}</p>}</For><p class="b-source">The fixture files and the gobo pictures are from QLC+, Apache License 2.0.</p></div></Show></div>);
}
