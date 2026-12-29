// Show: the page on the left, the rig and the cues of the selected stack on the right.
import { For, Show } from "solid-js";
import { Actions, Entry, Panes, Rig, View } from "./parts.jsx";
import { css } from "./model.js";
import { Page, setLevel } from "./page.jsx";
import { change, clearCell, dropCues, editCues, go, moveCue, pageFromRig, s, set, show, stackOf, stop, stopAll } from "./store.js";

function Cues() {
  const x = () => stackOf(s.stack), on = () => s.play[s.stack]?.cue;
  const pick = (i, e) => set("cueSel", e.shiftKey && s.cueSel.length ? Array.from({ length: Math.abs(i - s.cueSel[0]) + 1 }, (_, n) => Math.min(i, s.cueSel[0]) + n) : e.metaKey || e.ctrlKey ? (s.cueSel.includes(i) ? s.cueSel.filter((n) => n !== i) : [...s.cueSel, i]) : [i]);
  const now = () => s.cueSel[0] ?? on() ?? 0;
  const number = (t) => (/^\d+(\.\d+)?$/.test(t) ? "" : "A number in seconds");
  return (
    <View name="Cue stack" reading={x()?.name}>
      <Show when={x()} keyed fallback={<Show when={s.focus === "cell" && s.cell !== null} fallback={<p class="b-none">Press a cell. Its cues show here.</p>}><p class="b-none">This cell is empty. Record in the Programmer puts a cue stack here.</p></Show>}>{(k) => <div class="b-stack">
        <div class="b-pair"><Entry wide label="Name" value={k.name} refuse={(t) => (t.trim() ? "" : "Type a name")} onText={(t) => change("Rename", (d) => { d.stacks.find((y) => y.id === k.id).name = t.trim(); })} /><label class="b-level"><span>Level</span><input type="range" min="0" max="100" value={k.level} onInput={(e) => setLevel(k.id, Number(e.currentTarget.value))} /><b>{k.level}</b></label></div>
        <div class="b-pair"><Entry label={s.cueSel.length > 1 ? `Name of ${s.cueSel.length} cues` : `Name of cue ${now() + 1}`} value={k.cues[now()]?.name ?? ""} refuse={(t) => (t.trim() ? "" : "Type a name")} onText={(t) => editCues({ name: t.trim() })} /><Entry label="Fade in s" value={k.cues[now()]?.fade ?? 0} refuse={number} onText={(t) => editCues({ fade: Number(t) })} /><Entry label="Next after s (0: Go)" value={k.cues[now()]?.time ?? 0} refuse={number} onText={(t) => editCues({ time: Number(t) })} /></div>
        <table class="b-table b-cues"><thead><tr><th>Cue</th><th>Name</th><th>Fade</th><th>Next</th></tr></thead><tbody><For each={k.cues}>{(c, i) => <tr data-sel={s.cueSel.includes(i()) ? "" : undefined} data-on={on() === i() ? "" : undefined} onPointerDown={(e) => pick(i(), e)} onDblClick={() => go(k.id, i())}><td>{i() + 1}</td><td>{c.name}</td><td class="n">{c.fade} s</td><td>{c.time ? `after ${c.time} s` : "Go"}</td></tr>}</For></tbody></table>
      </div>}</Show>
    </View>
  );
}
function Running() {
  const list = () => Object.entries(s.play).filter(([, p]) => p).sort((a, b) => b[1].at - a[1].at).map(([id, p]) => [stackOf(Number(id)), p]).filter(([x]) => x);
  return (<View name="Running" reading={list().length ? `${list().length}` : ""}><Show when={list().length} fallback={<p class="b-none">Nothing plays.</p>}><ul class="b-held"><For each={list()}>{([x, p]) => <li><button type="button" class="b-held-name" onClick={() => set({ stack: x.id, focus: "cell", cueSel: [] })}><i style={{ background: css(x.colour) }} /><b>{x.name}</b><small>{x.cues.length > 1 ? `Cue ${p.cue + 1} of ${x.cues.length}` : ""}</small></button><button type="button" class="b-x" onClick={() => stop(x.id)}>Stop</button></li>}</For></ul></Show></View>);
}
export function ShowPage() {
  const x = () => stackOf(s.stack), face = () => show.pages[s.page].cells[s.cell]?.face, some = () => Object.values(s.play).some(Boolean), empty = () => !Object.keys(show.pages[s.page]?.cells ?? {}).length;
  return (<>
    <Panes name="show" items={[{ id: "page", least: 480, view: () => <View name="Page"><Page /></View> },
      { id: "side", size: 620, least: 320, view: () => <Panes name="show-side" dir="rows" items={[{ id: "rig", size: 360, low: 200, least: 140, view: () => <View name="Rig" flush><Rig /></View> }, { id: "cues", least: 160, view: () => <Cues /> }, { id: "run", size: 160, low: 110, least: 80, view: () => <Running /> }]} /> }]} />
    <Actions what={() => x()?.name ?? "Show"} list={() => [
      x() && { name: "Go", key: " ", keyName: "Space", main: true, run: () => go(s.stack, s.play[s.stack] ? s.play[s.stack].cue + 1 : 0) },
      x()?.cues.length > 1 && { name: "Back", key: "Z", run: () => go(s.stack, (s.play[s.stack]?.cue ?? 1) - 1) },
      x() && { name: "Stop", key: "X", off: s.play[s.stack] ? undefined : "It does not play", run: () => stop(s.stack) },
      { name: "Stop all", key: "S", off: some() ? undefined : "Nothing plays", run: stopAll },
      s.cueSel.length === 1 && x()?.cues.length > 1 && { name: "Cue up", key: "ArrowUp", keyName: "↑", run: () => moveCue(-1) }, s.cueSel.length === 1 && x()?.cues.length > 1 && { name: "Cue down", key: "ArrowDown", keyName: "↓", run: () => moveCue(1) },
      s.cueSel.length > 0 && s.cueSel.length < (x()?.cues.length ?? 0) && { name: "Remove cues", key: "Delete", colour: "danger", run: dropCues },
      x() && face() && { name: face() === "fader" ? "As a button" : "As a fader", key: "F", run: () => change("Change the cell", (d) => { d.pages[s.page].cells[s.cell].face = face() === "fader" ? "button" : "fader"; }) },
      x() && s.cell !== null && { name: "Remove from the page", key: "Backspace", keyName: "⌫", colour: "danger", run: clearCell },
      empty() && { name: "Page from the rig", key: "P", main: show.fixtures.length > 0, off: show.fixtures.length ? undefined : "No fixture yet", run: pageFromRig }]} />
  </>);
}
