// The axiomatic design behind the bench. First the 4 parts that each work with nothing else, then each need with its 1 part of the desk and the parts that it uses.
import { createSignal, For, Show } from "solid-js";
import { s, set } from "./store.js";
const STARTS = [
  ["Show", "Prepare a show", "Pages, cue stacks, cues with names, light, times and an order. Groups with no fixture keep their values, and the picture shows them.", "Fixtures come: each one that he puts in a group uses the values of the group in each cue. All takes each fixture."],
  ["Programmer", "Set values", "All and his own groups take intensity, colour, position, beam and FX. Palettes, Record and Update work.", "Fixtures come: each one takes only what it can do. A value for 1 fixture is an exception in its group."],
  ["Patch", "Plan a rig", "Fixtures, addresses, groups, panels, the list. With no output in use, nothing is wrong and nothing warns.", "An output comes: he picks it at the universe, here or in I/O. From then on, a universe with no output warns."],
  ["I/O", "Check the devices", "Each message of a controller and what it does. Lights of the controller. A job for each control. A test of the channels of an output, 1 after the other.", "A show comes: the pads play the page. The channels that he found are a fixture with 1 press."],
];
const ROWS = [
  ["lines", "Give each part the room that it needs", "Lines between the parts that move", [], "Patch", "Patch 1, Programmer 1"],
  ["fixed", "A press works on what he pressed", "Details and actions with a fixed place", [], "Patch", "Patch 4, Output 6, 17"],
  ["selection", "Know what he works on", "1 selection for the full desk", [], "Programmer", "Patch 12, 20"],
  ["group", "Prepare light for fixtures that are not there yet", "Group: you can set its values with or with no fixture", ["selection"], "Programmer", "No fixed order"],
  ["library", "Find a fixture type", "Library of makers and kinds, always open", [], "Patch", "Patch 7, 9, 10, Programmer 26"],
  ["panel", "Describe an LED panel", "Panel fields with the picture of the wire", [], "Patch", "Patch 22, Programmer 5, 7, 11 to 13"],
  ["universes", "See and change the rig", "Universes as a map or a list", ["selection", "library", "panel"], "Patch", "Patch 16, Output 1, 2, Programmer 4"],
  ["held", "Put a fixture where he wants", "A held thing on the mouse: a fixture, a line or a button", ["selection", "universes"], "Patch", "Patch 14, 15, 21"],
  ["outputs", "Send light to the devices", "Lines from universes to outputs", ["universes"], "I/O", "Output 9, 13, 25, Programmer 10, 14"],
  ["try", "Know what a new fixture does at its address", "Test of the channels of an output", [], "I/O", "No fixed order"],
  ["input", "Know what a control sends, and set what it does", "Messages of the input, and 1 job for each control", [], "I/O", "Output 12, 19, 22, 23"],
  ["channels", "Control each channel", "All channels in groups, with a filter", ["selection", "group"], "Programmer", "Programmer 20, 21, 24, 29 to 32"],
  ["pixels", "Work on the pixels of a panel", "Board of pixels", ["selection", "channels"], "Programmer", "Programmer 22, 25"],
  ["hand", "Know what his hand holds", "List In the hand, with Release", ["channels"], "Programmer", "Programmer 2, 19"],
  ["palettes", "Use values again", "Palettes with their own place", ["selection", "group"], "Programmer", "Programmer 23"],
  ["page", "Build and play a show", "Page, and the cue table with New cue and Light", ["group", "palettes"], "Show", "Round 3, no fixed order"],
  ["record", "Keep light on a button", "Record to a place of the page", ["hand", "page"], "Programmer", "Round 3"],
  ["bar", "Go to a different layout", "Bar with the full bottom", [], "Show", "Bottombar 2, 4"],
  ["own", "Make his own layouts", "Overlay at +", ["lines", "bar"], "Show", "Bottombar 5, 8"],
  ["tempo", "Follow the music", "Tempo in the bar, by Tap or from an input", ["input"], "Show", "Output 12, 3 operators"],
  ["fx", "Move the values with the beat", "FX: a value of the hand that moves with the beat", ["channels", "tempo"], "Programmer", "3 operators"],
  ["undo", "Take back each step", "Undo and Redo for the show, the hand and what plays", [], "Programmer", "3 operators"],
];
export function Design() {
  const [on, setOn] = createSignal(false), go = (layout) => { set("layout", layout); setOn(false); };
  return (<div class="b-notes b-design"><button type="button" aria-expanded={on()} onClick={() => setOn(!on())}>Axiomatic design</button>
    <Show when={on()}><div class="b-over"><h3>4 parts, and each one works with nothing else in the show</h3>
      <div class="b-starts"><For each={STARTS}>{([layout, need, alone, later]) => <button type="button" onClick={() => go(layout)}><b>{need}: {layout}</b><p>{alone}</p><p><small>Later: {later}</small></p></button>}</For></div>
      <h3>1 part of the desk for each need</h3><p>A light square is the part that answers the need. A grey square is a part that it uses. All grey squares are left of the light one, so each part can change with no harm to a part before it. A press on a row opens its layout.</p>
      <table class="b-matrix"><thead><tr><th>Need of the operator</th><th>Part of the desk</th><For each={ROWS}>{(_, i) => <th class="n">{i() + 1}</th>}</For><th>From</th></tr></thead><tbody><For each={ROWS}>{([key, need, part, uses, layout, from], r) => <tr data-here={s.layout === layout ? "" : undefined} onClick={() => go(layout)}><td>{need}</td><td>{r() + 1}. {part}</td><For each={ROWS}>{([other]) => <td class="n"><i data-x={other === key ? "own" : uses.includes(other) ? "uses" : undefined} /></td>}</For><td>{from}</td></tr>}</For></tbody></table></div></Show></div>);
}
