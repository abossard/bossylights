// The axiomatic design behind the bench: each need has 1 part of the desk, and the marks say which other parts it depends on.
import { createSignal, For, Show } from "solid-js";
import { s, set } from "./store.js";
const ROWS = [
  ["Give each part the room that it needs", "Lines between the parts that move", [], "Patch", "Patch 1, Programmer 1"],
  ["A press works on what he pressed", "Details and actions with a fixed place", [], "Patch", "Patch 4, Output 6, 17"],
  ["Know what he works on", "1 selection for the full desk", [], "Programmer", "Patch 12, 20"],
  ["Find a fixture type", "Library of makers and kinds, always open", [], "Patch", "Patch 7, 9, 10, Programmer 26"],
  ["Describe an LED panel", "Panel fields with the picture of the wire", [], "Patch", "Patch 22, Programmer 5, 7, 11 to 13"],
  ["See and change the rig", "Universes as a map or a list", [2, 3, 4], "Patch", "Patch 16, Output 1, 2, Programmer 4"],
  ["Put a fixture where he wants", "A held thing on the mouse: a fixture, a line or a button", [2, 5], "Patch", "Patch 14, 15, 21"],
  ["Send light to the devices", "Lines from universes to outputs", [5], "I/O", "Output 9, 13, 25, Programmer 10, 14"],
  ["Set up an input", "Details of the input", [2], "I/O", "Output 12, 23"],
  ["Control each channel", "All channels in groups, with a filter", [2], "Programmer", "Programmer 20, 21, 24, 29 to 32"],
  ["Work on the pixels of a panel", "Board of pixels", [2, 9], "Programmer", "Programmer 22, 25"],
  ["Know what his hand holds", "List In the hand, with Release", [9], "Programmer", "Programmer 2, 19"],
  ["Use values again", "Palettes with their own place", [2, 9], "Programmer", "Programmer 23"],
  ["Keep light on a button", "Record to a cell of the page", [11], "Programmer", "Round 3"],
  ["Play and change a show", "Page, cue table, Running", [13], "Show", "Round 3"],
  ["Go to a different layout", "Bar with the full bottom", [], "Show", "Bottombar 2, 4"],
  ["Make his own layouts", "Overlay at +", [0, 15], "Show", "Bottombar 5, 8"],
  ["Follow the music", "Tempo in the bar, by Tap or from an input", [8], "Show", "Output 12, 3 operators"],
  ["Make the light move", "FX: a value of the hand that moves with the beat", [2, 9, 17], "Programmer", "3 operators"],
  ["Take back each step", "Undo and Redo for the show, the hand and what plays", [], "Programmer", "3 operators"],
];
export function Design() {
  const [on, setOn] = createSignal(false);
  return (<div class="b-notes b-design"><button type="button" aria-expanded={on()} onClick={() => setOn(!on())}>Axiomatic design</button>
    <Show when={on()}><div class="b-over"><h3>1 part for each need</h3><p>A light square is the part that answers the need. A grey square is a part that it uses. All grey squares are left of the light one, so each part can change with no harm to a part before it. A press on a row opens its layout.</p>
      <table class="b-matrix"><thead><tr><th>Need of the operator</th><th>Part of the desk</th><For each={ROWS}>{(_, i) => <th class="n">{i() + 1}</th>}</For><th>Your remarks</th></tr></thead><tbody><For each={ROWS}>{([need, part, uses, layout, from], r) => <tr data-here={s.layout === layout ? "" : undefined} onClick={() => { set("layout", layout); setOn(false); }}><td>{need}</td><td>{r() + 1}. {part}</td><For each={ROWS}>{(_, c) => <td class="n"><i data-x={c() === r() ? "own" : uses.includes(c()) ? "uses" : undefined} /></td>}</For><td>{from}</td></tr>}</For></tbody></table></div></Show></div>);
}
