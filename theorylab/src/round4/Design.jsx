// The axiomatic design behind the bench. First the layouts that each work with nothing else, then each need with its 1 part of the desk and the parts that it uses.
import { For } from "solid-js";
import { goTo, s, set } from "./store.js";
const STARTS = [
  ["Show", "Prepare a show", "You can build pages, cue stacks and cues, with names, values, times and an order. A group with no fixtures keeps its values, and the pictures show them.", "When you add a fixture to a group, the fixture uses the values of the group in each cue. The group All includes each fixture."],
  ["Programmer", "Set values", "You can set the intensity, colour, position, beam and FX of All and of your groups. Palettes, Record and Update work.", "When you add a fixture to a group, it uses only the values that it has channels for. A value for 1 fixture has priority over the value of its group."],
  ["Patch", "Plan a rig", "You can add fixtures, addresses, groups and pixel panels. While no output is in use, there are no warnings.", "Connect a universe to an output in I/O. After that, each universe with no output shows a warning."],
  ["I/O", "Check the devices", "You can see each message of a controller, test the controller LEDs and drag a function or a screen to a control.", "When the show has cue stacks, you can drag them to the controller too."],
  ["Stage", "Plan the stage", "You can set the size of the room and its trusses, and aim All at a point. No fixture is necessary.", "Place each new fixture on a truss, a wall or the floor. A position palette then works for it."],
  ["Song", "Prepare the songs", "You can open a song, change its phases and play it on a simulated clock. 1 press gives each phase its cue stacks.", "When you change a cue stack, each song that uses it plays the new values."],
  ["FX", "Build an FX", "You can select a script or a shape, add layers, change all settings and store the FX. With no fixtures, the preview shows an example.", "When you patch fixtures or make a group, the same FX runs on them. In Drives you select which of their channels it moves."],
];
const ROWS = [
  ["lines", "Move each part and change its size", "Widgets on a grid, with Edit screen", [], "Patch", "Do not hard-code any pixel width. Like iPhone widgets"],
  ["fixed", "Know what an action changes", "Fixture details, and the actions of the widget that you used last", [], "Patch", "Patch 4, Output 6, 17"],
  ["selection", "Know what is selected", "1 selection for all screens", [], "Programmer", "Patch 12, 20"],
  ["group", "Set values before the fixtures are patched", "Group: you can set its values with or without fixtures", ["selection"], "Programmer", "There is no fixed order"],
  ["library", "Find a fixture type", "Fixture library by maker and kind, at the left", [], "Patch", "Fixture library left and collapsable"],
  ["panel", "Set up an LED panel", "Pixel panel fields, with a picture of the wire", [], "Patch", "Patch 22, Programmer 5, 7, 11 to 13"],
  ["universes", "See and change the patch", "Universes as a map or a list", ["selection", "library", "panel"], "Patch", "The DMX map is in the middle"],
  ["held", "Move or place something", "1 thing follows the pointer, and each target says what a drop does or why it refuses", ["selection"], "Patch", "Patch 14, 15, 21"],
  ["outputs", "Send universes to the devices", "Lines from universes to outputs", ["universes"], "I/O", "Set the output in I/O and not in Patch"],
  ["found", "Add the devices on the network", "Found on the network: only the devices that no output uses", ["outputs"], "I/O", "Show only the ones that are not in use yet"],
  ["changes", "Take back a change that breaks something", "Changes, with Accept and Reject", ["universes", "outputs"], "Patch", "Only for breaking and severe things"],
  ["doctor", "Know what is wrong with the rig", "Doctor: the fault, the reason and a button to the place. It opens from the state of the rig", ["universes", "outputs"], "I/O", "The overhaul"],
  ["technician", "Check the computer and the outputs", "Load, Output rates, Messages and Session log, with no screen of their own", ["outputs"], "I/O", "The overhaul"],
  ["channels", "Control each channel", "All channels in groups, with a filter", ["selection", "group"], "Programmer", "Programmer 20, 21, 24, 29 to 32"],
  ["choices", "Choose a gobo, a colour or a program", "Buttons with a picture or a name. A slider is only for an amount", ["channels"], "Programmer", "Replace the slider to select the category"],
  ["pixels", "Set values for single pixels of a panel", "Picture of the pixels, to select them", ["selection", "channels"], "Programmer", "Programmer 22, 25"],
  ["picture", "See the light as it is on the stage", "Rig, with gobo, prism, focus, zoom, iris and frost", ["group"], "Programmer", "Prism, focus and gobo should show in the preview"],
  ["hand", "See which values are in the Programmer", "List Programmer values, with Release", ["channels"], "Programmer", "Programmer 2, 19"],
  ["palettes", "Use values again", "Palettes and FX in widgets of their own", ["selection", "group"], "Programmer", "Programmer 23"],
  ["things", "Find what to put somewhere", "1 Library for the page, the songs and the controller, with a picture of each thing", ["group", "held", "palettes"], "Show", "The overhaul"],
  ["page", "Build and play a show", "Page of buttons, each with a picture of its cue stack, and the cue table", ["group", "held", "things"], "Show", "Round 3, no fixed order"],
  ["look", "See a cue before you play it", "Preview, after a right press", ["picture", "things", "page"], "Show", "The overhaul"],
  ["record", "Play stored values with a button", "Record to a cell of the page", ["hand", "page"], "Programmer", "Group fixtures, configure them into cues, build up cue stacks"],
  ["input", "See what a control sends, and set what it does", "Drawing of the controller, beside the Library", ["held", "things"], "I/O", "Output 12, 19, 22, 23"],
  ["room", "Place the fixtures and aim the heads", "Stage: a room with trusses, walls and the floor", ["selection", "held", "picture"], "Stage", "The overhaul"],
  ["bar", "Go to a different screen", "Dock along the bottom", [], "Show", "Bottom bar 2, 4"],
  ["own", "Create your own screens", "List of screens, opened with +. A new screen is a copy or empty", ["lines", "bar"], "Show", "Bottom bar 5, 8"],
  ["tempo", "Follow the tempo of the music", "1 clock in beats: from Tap, from an input or from the song", ["input"], "Show", "Output 12, 3 test operators"],
  ["fx", "Change values with the beat", "FX: a value that changes with the beat", ["channels", "tempo"], "Programmer", "3 test operators"],
  ["fxLibrary", "Find an FX", "FX library: 70 scripts and 11 shapes as moving pictures, and the stored FX", ["fx"], "FX", "I'm missing the HUE Scripts"],
  ["drives", "Select the channels that an FX moves", "Drives: 1 or more channels of the selection", ["selection", "channels", "fx"], "FX", "Any colour channel combination"],
  ["fxPreview", "See an FX before it is on the stage", "FX preview, on the rows and columns of the selected fixtures", ["selection", "group", "fxLibrary", "drives"], "FX", "The preview as in QLC+"],
  ["fxLayers", "Use several FX as 1", "Layers, each with a mix, a level and On", ["held", "fxLibrary"], "FX", "Blend with the layers below"],
  ["fxSettings", "Change how an FX looks and moves", "FX settings of the selected layer: colours, script, speed, place and beat", ["fxLayers"], "FX", "All the cool modification parameters"],
  ["timeline", "Play a song with its show", "Timeline over the full width, and the song list at the left", ["tempo"], "Song", "The timeline benefits from full width, maybe 20 to 25 %"],
  ["phases", "Choose what plays in each part of a song", "Phases and Cues of the song", ["held", "things", "timeline"], "Song", "The overhaul"],
  ["live", "Record what you press while the song plays", "Record live", ["page", "timeline", "phases"], "Song", "The overhaul"],
  ["undo", "Take back each change", "Undo: 1 step has the show, what plays, the levels, the selection and the screen", [], "Programmer", "It should be available for all changes"],
  ["keys", "Work with no mouse", "The frame: Tab goes to the next widget, the arrows go through its things, Enter presses the thing", ["lines", "selection"], "Programmer", "4 test operators"],
  ["tours", "Start from an empty show", "7 guides that mark the next control on the desk", ["universes", "outputs", "record", "input", "room", "timeline", "fxLayers"], "Show", "Tour me through the different options"],
];
export function Design() {
  const go = goTo;
  return (<div class="b-notes b-design"><div class="b-over"><header><button type="button" class="b-small" onClick={() => set("menu", null)}>Close</button></header><h3>Each of the {STARTS.length} screens works without the others</h3>
      <div class="b-starts"><For each={STARTS}>{([layout, need, alone, later]) => <button type="button" onClick={() => go(layout)}><b>{need}: {layout}</b><p>{alone}</p><p><small>Later: {later}</small></p></button>}</For></div>
      <h3>1 part of the desk for each need</h3><p>A white square shows the part that meets the need. A grey square shows a part that it uses. All grey squares are to the left of the white square, so a change to a part does not affect the parts before it. Press a row to open its screen.</p>
      <table class="b-matrix"><thead><tr><th>Need of the operator</th><th>Part of the desk</th><For each={ROWS}>{(_, i) => <th class="n">{i() + 1}</th>}</For><th>From comments</th></tr></thead><tbody><For each={ROWS}>{([key, need, part, uses, layout, from], r) => <tr data-here={s.layout === layout ? "" : undefined} onClick={() => go(layout)}><td>{need}</td><td>{r() + 1}. {part}</td><For each={ROWS}>{([other]) => <td class="n"><i data-x={other === key ? "own" : uses.includes(other) ? "uses" : undefined} /></td>}</For><td>{from}</td></tr>}</For></tbody></table></div></div>);
}
