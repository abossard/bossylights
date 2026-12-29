// The axiomatic design behind the bench. First the 4 parts that each work with nothing else, then each need with its 1 part of the desk and the parts that it uses.
import { createSignal, For, Show } from "solid-js";
import { goTo, s } from "./store.js";
const STARTS = [
  ["Show", "Prepare a show", "You can build pages, cue stacks and cues, with names, values, times and an order. A group with no fixtures keeps its values, and the rig picture shows them.", "When you add a fixture to a group, the fixture uses the values of the group in each cue. The group All includes each fixture."],
  ["Programmer", "Set values", "You can set the intensity, colour, position, beam and FX of All and of your groups. Palettes, Record and Update work.", "When you add a fixture to a group, it uses only the values that it has channels for. A value for 1 fixture has priority over the value of its group."],
  ["Patch", "Plan a rig", "You can add fixtures, addresses, groups and pixel panels. While no output is in use, there are no warnings.", "Connect a universe to an output, here or in I/O. After that, each universe with no output shows a warning."],
  ["I/O", "Check the devices", "You can see each message of a controller, test the controller LEDs and set the function of each control. You can also test the channels of an output, 1 at a time.", "When the show has cue stacks, the pads play them. Create fixture adds a fixture with the channels that you tested."],
];
const ROWS = [
  ["lines", "Move each part and change its size", "Widgets on a grid, with Edit layout", [], "Patch", "Patch 1, Programmer 1"],
  ["fixed", "Know what an action changes", "Fixture details, and the actions of the widget that you used last", [], "Patch", "Patch 4, Output 6, 17"],
  ["selection", "Know what is selected", "1 selection for all layouts", [], "Programmer", "Patch 12, 20"],
  ["group", "Set values before the fixtures are patched", "Group: you can set its values with or without fixtures", ["selection"], "Programmer", "No fixed order"],
  ["library", "Find a fixture type", "Fixture library by maker and kind, always open", [], "Patch", "Patch 7, 9, 10, Programmer 26"],
  ["panel", "Set up an LED panel", "Pixel panel fields, with a picture of the wire", [], "Patch", "Patch 22, Programmer 5, 7, 11 to 13"],
  ["universes", "See and change the patch", "Universes as a map or a list", ["selection", "library", "panel"], "Patch", "Patch 16, Output 1, 2, Programmer 4"],
  ["held", "Move a fixture, a line or a button to a new position", "The item follows the pointer until you press the new position", ["selection", "universes"], "Patch", "Patch 14, 15, 21"],
  ["outputs", "Send universes to the devices", "Lines from universes to outputs", ["universes"], "I/O", "Output 9, 13, 25, Programmer 10, 14"],
  ["try", "Find out what each channel of a new fixture does", "Test of the channels of an output", [], "I/O", "No fixed order"],
  ["input", "See what a control sends, and set what it does", "Messages of the input, and 1 function for each control", [], "I/O", "Output 12, 19, 22, 23"],
  ["channels", "Control each channel", "All channels in groups, with a filter", ["selection", "group"], "Programmer", "Programmer 20, 21, 24, 29 to 32"],
  ["pixels", "Set values for single pixels of a panel", "Picture of the pixels, to select them", ["selection", "channels"], "Programmer", "Programmer 22, 25"],
  ["hand", "See which values are in the Programmer", "List Programmer values, with Release", ["channels"], "Programmer", "Programmer 2, 19"],
  ["palettes", "Use values again", "Palettes and FX in widgets of their own", ["selection", "group"], "Programmer", "Programmer 23"],
  ["page", "Build and play a show", "Page, and the cue table with New cue and Values", ["group", "palettes"], "Show", "Round 3, no fixed order"],
  ["record", "Play stored values with a button", "Record to a cell of the page", ["hand", "page"], "Programmer", "Round 3"],
  ["bar", "Go to a different layout", "Dock along the bottom", [], "Show", "Bottom bar 2, 4"],
  ["own", "Create your own layouts", "List of layouts, opened with +. A new layout is a copy or empty", ["lines", "bar"], "Show", "Bottom bar 5, 8"],
  ["tempo", "Follow the tempo of the music", "Tempo in the dock, from Tap or from an input", ["input"], "Show", "Output 12, 3 test operators"],
  ["fx", "Change values with the beat", "FX: a value that changes with the beat", ["channels", "tempo"], "Programmer", "3 test operators"],
  ["undo", "Take back each change", "Undo and Redo for the show, the Programmer and the cue stacks that run", [], "Programmer", "3 test operators"],
];
export function Design() {
  const [on, setOn] = createSignal(false), go = (layout) => { goTo(layout); setOn(false); };
  return (<div class="b-notes b-design"><button type="button" aria-expanded={on()} onClick={() => setOn(!on())}>Axiomatic design</button>
    <Show when={on()}><div class="b-over"><h3>Each of the 4 layouts works without the others</h3>
      <div class="b-starts"><For each={STARTS}>{([layout, need, alone, later]) => <button type="button" onClick={() => go(layout)}><b>{need}: {layout}</b><p>{alone}</p><p><small>Later: {later}</small></p></button>}</For></div>
      <h3>1 part of the desk for each need</h3><p>A white square shows the part that meets the need. A grey square shows a part that it uses. All grey squares are to the left of the white square, so a change to a part does not affect the parts before it. Press a row to open its layout.</p>
      <table class="b-matrix"><thead><tr><th>Need of the operator</th><th>Part of the desk</th><For each={ROWS}>{(_, i) => <th class="n">{i() + 1}</th>}</For><th>From comments</th></tr></thead><tbody><For each={ROWS}>{([key, need, part, uses, layout, from], r) => <tr data-here={s.layout === layout ? "" : undefined} onClick={() => go(layout)}><td>{need}</td><td>{r() + 1}. {part}</td><For each={ROWS}>{([other]) => <td class="n"><i data-x={other === key ? "own" : uses.includes(other) ? "uses" : undefined} /></td>}</For><td>{from}</td></tr>}</For></tbody></table></div></Show></div>);
}
