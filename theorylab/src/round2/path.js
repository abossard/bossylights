// The guided path of round 2 and the elements that it rates. The tab Round 2 and the guide of the desk read this one list.

export const ELEMENTS = {
  "r2-desk": ["The Round 2 desk as a whole", "Is this a desk that you can run a show with? Compare it with concept B."],
  "r2-frame": ["The frame and the fixed region for options", "The grid of 12 by 8 cells, the bar, the status line. Running and the Cue stack options are always at the right edge."],
  "r2-execute": ["Execute with faders and Go", "Four faders of cue stacks, a group master, Go and Back for \"Sodium and steel\" with its 8 cues, Tap tempo, an XY pad and colour palettes on one page."],
  "r2-centre": ["The centre of the Programmer", "One attribute at a time, with real units: percent, degrees, the names of the wheels."],
  "r2-selection": ["The fixture selection at the bottom and the attribute rail", "Each selection button shows the live colour and intensity. A pink corner shows a programmer value."],
  "r2-apc": ["The APC overlay", "The 8 buttons below select the fixture. The 8 buttons at the right select the attribute. The pads set values. The ring teaches the surface."],
  "r2-channels": ["The attribute Channels", "One fader for each channel, with the DMX value and the QXF name at that value. This is the test of each function of a fixture."],
  "r2-why": ["Why", "Each source with the reason, how long it is on and how it started. The masters with the value before and after. The graph of 60 s."],
  "r2-vis-2d": ["The Visualizer in 2D", "The rig from the top: the colour and the intensity of each fixture and each pixel."],
  "r2-vis-3d": ["The speed of the Visualizer in 3D", "Pixel ratio 1, no shadows, no people, 30 frames a second at most. Is it smooth enough now?"],
  "r2-names": ["Names of cue stacks", "The Cue stack options have a field Name. Record still gives \"Cue stack\" and a number."],
  "r2-store": ["Store layout", "Type a name and press Store layout. The new layout button stays after a reload, as a layout in the show file."],
  "r2-q-bank": ["The APC has 8 buttons below, the screen has 10 selections", "Line 3 and Line 4 are on the screen only. Recommendation: Shift and a button below gives a second bank of 8."],
  "r2-q-last": ["What does Go do at the last cue?", "Now the desk refuses and says so. Recommendation: keep this, and add a setting Loop to the Cue stack options."],
  "r2-q-palette": ["Colour palettes and the XY pad in Execute set programmer values", "They show pink and Release removes them. Recommendation: keep this. A palette that must stay is a cue stack."],
  "r2-q-blackout": ["Channel values and Blackout", "A channel value by hand comes last, but Blackout still takes the intensity channels. Recommendation: keep this for safety."],
  "r2-q-eighth": ["The eighth button at the right of the APC", "It has no job now. Recommendation: Record, with a hold of 1 s so that a slip does not record."],
};

export const RATED = ["r2-desk", "r2-frame", "r2-execute", "r2-centre", "r2-selection", "r2-apc", "r2-channels", "r2-why", "r2-vis-2d", "r2-vis-3d", "r2-names", "r2-store"];
export const QUESTIONS = ["r2-q-bank", "r2-q-last", "r2-q-palette", "r2-q-blackout", "r2-q-eighth"];

// Each step: its name, what to do, and the elements to rate when you did it.
export const PATH = [
  ["Busk a show", "In the layout Show, start Ember. Push the fader Sparkle up. Press Go 3 times. Look at Running at the right.", ["r2-execute", "r2-frame"]],
  ["Name a cue stack", "Press Cue stack options, then the button Steel. Change the name. Press Enter.", ["r2-names"]],
  ["Program a fixture", "Press the layout Programmer. Press LED Matrix at the bottom. Set the intensity to 100%. Press FX at the right and select run. Press Record.", ["r2-centre", "r2-selection", "r2-channels"]],
  ["Use the APC mini mk2", "Press MIDI controller in the status line. Press the pads and the buttons of the APC. Change a colour on the screen and find the ring.", ["r2-apc"]],
  ["Ask Why", "In the layout Show, start Ember and Sodium tide. In the Programmer, press Line 1 and a colour palette. Press the layout Patch. Read Why.", ["r2-why"]],
  ["See the cost", "In the layout Stage, compare 2D and 3D. Read the time of one frame in the head of the Visualizer. Then store a layout and reload the page.", ["r2-vis-2d", "r2-vis-3d", "r2-store"]],
  ["Rate the desk", "Rate the desk as a whole. Then answer the open questions in the tab Round 2.", ["r2-desk"]],
];
