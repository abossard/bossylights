import { createGuide } from "../round2/Guide.jsx";

// Round 3: what changed, the guided path and the elements that it rates.
// The tab Round 3 and the guide of the desk read this one list.

// What changed from round 2, and the comment of the owner that gave the change.
export const CHANGES = [
  ["You change a layout in the desk", "Press Arrange, then a view. Change its size, hide it, or put another view in its region. A layout is data: the grid, then one region for each view. The output does not stop.", "The goal of round 3"],
  ["The layout buttons have a name, and Undo is there", "The bar has the group Layouts. The lit button is the layout that shows. A pink dot says that the layout has a change that is not stored. Undo takes back each change of the layout.", "\"How can I select a layout? Or do undo?\""],
  ["Store layout as in MagicQ", "A press on a layout button shows the layout as the show file holds it. Store layout keeps the layout that shows. The same name stores it again. Remove layout takes it out.", "\"as in magicq\""],
  ["One fixed region for options", "The options of the layout, of a cue stack and of a page show in one region at the right edge, in each layout. Running is a view of its own.", "Options in a fixed region scored better than options at the control"],
  ["A page of Execute has its own grid", "Page options have Columns and Rows. Only a page of 8 by 8 mirrors the MIDI controller one to one.", "\"the grid should be a configuration option per page\""],
  ["A cue stack in a cue stack", "Go has 1 more row of Go and Back for each level. Cue 5 Rise of \"Sodium and steel\" refers to the cue stack \"Rise steps\" with 3 cues.", "\"can we have nested cue stacks? ... an additional control row for each level of nesting\""],
  ["The faders of the APC put values in", "Faders 1 to 8 set the linear values of the attribute that shows. In Colour, the pads are a field of colours. The eighth button at the right is Record.", "\"please leverage the faders to put values in\""],
  ["Channels: more than one at a time", "Select channels with a press or type a range. Type a value. All, None, Full, Zero and Release channels do the rest. A value goes to each selected fixture of the same type.", "\"multi selection, number or range entry\""],
  ["Groups, a search and a 2D preview in the Programmer", "The Fixture selection shows the groups, then the fixtures, and a search by name. The Programmer shows a small 2D picture of the rig with a mark on each selected fixture.", "\"it should also show fixture groups\", \"Possible to add a 2d preview?\""],
  ["The Visualizer shows the frames a second and the frame time", "Both numbers are in the head of the view. 2D or 3D is an option of the layout. The laser does nothing.", "\"Better show it in FPS and frame time\", \"make the laser not do anything\""],
  ["Why is a layout", "The sixth layout of the desk shows Why, the DMX monitor, Running and the Fixture selection. A press on a channel of the DMX monitor selects it.", "The brief of round 3"],
  ["Not in this round", "Pinning and a search across the show are the item LARGE-RIG after version 1. MIDI mapping with LED feedback for each control is the items APC-MINI and LAUNCHPAD.", "\"scale to larger rigs\", \"full APC and Launchpad support\""],
];

export const ELEMENTS = {
  "r3-select": ["Select a layout", "The group Layouts in the bar. The lit button is the layout that shows. A pink dot shows a change that is not stored. A layout that you stored has a dashed edge."],
  "r3-arrange": ["Arrange", "Press Arrange, then a view. A cover on each view takes the press, so a press does not start a cue stack. Each view stays live and the output continues."],
  "r3-size": ["Change the size of a region", "Columns and Rows, 1 cell for each press. A view grows to the right or down, and at the edge of the desk to the left or up. The view at that side gives its cells."],
  "r3-place": ["Show, hide and place a view", "Hide view makes free cells. A press on a free cell lists the views that do not show. The list \"View in this region\" puts another view there. Two views that show change places."],
  "r3-undo": ["Undo", "Undo takes back the last change of the layout. It also gives back a change that a press on a layout button removed."],
  "r3-store": ["Store layout, store again, Remove layout", "Store layout keeps the layout that shows under the name in the field. The name of a stored layout stores it again. The layouts of the desk do not change. The browser keeps each stored layout, as the stand-in for the show file."],
  "r3-options": ["One fixed region for options", "Layout options, Cue stack options and Page options show at the right edge, in each layout. The grid gets narrower while a tool is on. No view is covered."],
  "r3-data": ["The layout as data", "Show the view \"Layout as data\" with Arrange. It is the text that the show file keeps. Change a number, then press \"Use this layout\"."],
  "r3-lang-tokens": ["The tokens", "The colours with one job each, the 2 fonts and the sizes. They are in the tab Round 3."],
  "r3-lang-components": ["The components", "The controls of the kit and the parts of the desk: view head, layout button, selection button, cover."],
  "r3-lang-grammar": ["The layout grammar", "Grid, region, view, the pinned bar, the region for options and the tool line. The 8 rules are in the tab Round 3."],
  "r3-show": ["The layout Show", "Execute at the left with buttons, faders, Go, Tap tempo, an XY pad and colour palettes. The Visualizer in 2D and Running at the right."],
  "r3-programmer": ["The layout Programmer", "The Programmer with one attribute and the 2D preview, the attribute rail at the right, the Fixture selection with groups and search at the bottom."],
  "r3-patch": ["The layout Patch", "The universe grid and the fixture list at the left. Why and the DMX monitor at the right."],
  "r3-outputs": ["The layout Outputs", "The outputs with Debug mode and the show file at the left. The DMX monitor at the right."],
  "r3-stage": ["The layout Stage", "The Visualizer in 3D above a small Execute. Running at the right."],
  "r3-why": ["The layout Why", "Why at the left, the DMX monitor and Running at the right, the Fixture selection at the bottom. A press on a fixture or on a channel asks Why."],
  "r3-nested": ["A cue stack in a cue stack", "Go has 1 more row of Go and Back for each level. The row shows while its cue is active."],
  "r3-page": ["The grid of a page", "Page options in Execute: Columns and Rows of the page that shows, from 4 to 12."],
  "r3-apc": ["The APC overlay with faders for values", "Faders 1 to 8 set the linear values of the attribute that shows. In Colour, the pads are a field of hue and saturation. The eighth button at the right is Record."],
  "r3-channels": ["Channels with more than one channel", "A press on the number selects a channel. The field Channels takes a range. The field Value takes a number. A selected fader moves each selected channel."],
  "r3-vis": ["The numbers of the Visualizer", "The head shows the frames a second and the time of one frame, in 2D and in 3D."],
  "r3-word-arrange": ["New word: Arrange", "The tool that changes the layout that shows. The glossary says: \"Execute: pages of buttons and faders that you arrange\"."],
  "r3-word-undo": ["New word: Undo", "Take back the last change of the layout. The item UNDO after version 1 can give the same word to the show."],
  "r3-word-region": ["New word: Region", "A place on the grid of a layout that holds one view: column, row, columns, rows. The Layout options say \"View in this region\" and \"the free region\"."],
  "r3-word-hide": ["New word: Hide view", "Take a view out of the layout that shows. The view and its state stay in the desk."],
  "r3-word-remove": ["New word: Remove layout", "Take a stored layout out of the show file. Today the glossary has Remove for a cue stack only."],
  "r3-desk": ["The Round 3 desk as a whole", "Is this the layout to build on the real desk?"],
  "r3-q-lost": ["A change that is not stored", "A press on a layout button shows the stored layout, so the change goes. Undo gives it back. Recommendation: keep this. It is the MagicQ model, and the pink dot warns you."],
  "r3-q-desk": ["Can you change the 6 layouts of the desk?", "Now you cannot: you store a change under a new name. Recommendation: keep this. The button Show always gives a desk that works."],
  "r3-q-why": ["Why as a layout of its own", "It is 1 more layout button. Recommendation: keep it, and keep Why in the layout Patch also."],
  "r3-q-grid": ["Which grid did you mean?", "I gave each page of Execute its Columns and Rows, and each layout its own grid in the Layout options. Recommendation: keep both. Tell me if you meant only one."],
  "r3-q-below": ["The 8 buttons below the pads of the APC", "The plan says: they select a row of the panel, and Shift selects the next 8 fixtures. The Lab keeps the fixtures on them. Recommendation: fixtures on the buttons below, because a selection is the most frequent press."],
  "r3-q-midi": ["Layout buttons on the MIDI controller", "Recommendation: Learn can map each layout button, with LED feedback, as each other control. No fixed place on the APC."],
};

export const GROUPS = [
  ["The layout and its edit", ["r3-select", "r3-arrange", "r3-size", "r3-place", "r3-undo", "r3-store", "r3-options", "r3-data"]],
  ["The design language", ["r3-lang-tokens", "r3-lang-components", "r3-lang-grammar"]],
  ["The screens", ["r3-show", "r3-programmer", "r3-patch", "r3-outputs", "r3-stage", "r3-why"]],
  ["The repairs of round 2", ["r3-nested", "r3-page", "r3-apc", "r3-channels", "r3-vis"]],
  ["The new words", ["r3-word-arrange", "r3-word-region", "r3-word-undo", "r3-word-hide", "r3-word-remove"]],
  ["The desk", ["r3-desk"]],
];
export const QUESTIONS = ["r3-q-lost", "r3-q-desk", "r3-q-why", "r3-q-grid", "r3-q-below", "r3-q-midi"];
export const RATED = GROUPS.flatMap(([, ids]) => ids);

// Each step: its name, what to do, and the elements to rate when you did it.
export const PATH = [
  ["Select a layout", "In the layout Show, start Ember. Press each button of the group Layouts in the bar: Programmer, Patch, Outputs, Stage, Why. Then press Show. The light does not stop.", ["r3-select"]],
  ["Busk with Go", "Push the fader Sparkle up. Press Go 5 times, to Cue 5 Rise. A second row shows: Rise steps. Press Go in that row.", ["r3-show", "r3-nested"]],
  ["Change a size", "Press Arrange in the line under the bar. Press the view Visualizer. At the right, press + of Rows 2 times. Running gives its rows.", ["r3-arrange", "r3-size", "r3-options"]],
  ["Hide and show a view", "Press the view Running. Press Hide view. Press a free cell. Press Masters in the list at the right.", ["r3-place"]],
  ["Undo and store", "Press Undo 2 times: Running is back. Type My show in Layout name. Press Store layout. Press Arrange to end it. Press Patch, then My show. Reload the page: My show is there.", ["r3-undo", "r3-store"]],
  ["Change a page", "In the layout Show, press Page options. Press + of Columns. Press Page options again to end it.", ["r3-page"]],
  ["Program", "Press the layout Programmer. Press the group LED Matrix. Press Channels at the right. Type 1 to 4 in Channels and 200 in Value. Then press MIDI controller, press Colour, and press a pad. Move fader 1 of the APC.", ["r3-programmer", "r3-channels", "r3-apc"]],
  ["Ask Why", "Press the layout Why. Press Mover in the Fixture selection. Then press a channel in the DMX monitor.", ["r3-why"]],
  ["Patch, Outputs, Stage", "Look at the layouts Patch, Outputs and Stage. In Stage, read the head of the Visualizer: the frames a second and the time of one frame.", ["r3-patch", "r3-outputs", "r3-stage", "r3-vis"]],
  ["The language and the words", "With Arrange, show the view \"Layout as data\". Then go to the tab Round 3: read the design language, rate each new word, and rate the desk.", ["r3-data", "r3-lang-tokens", "r3-lang-components", "r3-lang-grammar", "r3-word-arrange", "r3-word-region", "r3-word-undo", "r3-word-hide", "r3-word-remove", "r3-desk"]],
];

export const guide3 = createGuide(PATH, ELEMENTS, "bossylights-round3-step");
