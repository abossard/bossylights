// The ways to start with a new show, as data. A new way is 1 entry, and a new step is 1 line. A step names a widget and its action, or a thing in a widget, so it also finds a control that the operator moved to another place.
import type { Fabric } from "../fabric/store";
import { createSongDesk } from "../fabric/song";
import { createPalettes } from "../fabric/today-cues";
import { createFx } from "../fabric/today-fx";
import { createShow } from "../fabric/today-show";
import { createStage } from "../fabric/today-stage";
import type { Place, Step, Way } from "../fabric/tour";
import type { PhaseRow } from "../fabric/today-song";

const open = (widget: string, say: string): Step => ({ say, at: [{ opens: widget }], done: ({ desk }) => desk.isOpen(widget) });
const stacksOf = (desk: Fabric) => desk.part(createShow).stacks();
const coloursOf = (desk: Fabric) => desk.part(createPalettes);
const colourNow = (desk: Fabric) => JSON.stringify(coloursOf(desk).colourNow());
const fxOf = (desk: Fabric) => desk.part(createFx);
const songOf = (desk: Fabric) => desk.part(createSongDesk);
const plays = (desk: Fabric) => stacksOf(desk).some(({ id }) => desk.part(createShow).runsOf(id) !== undefined);
/** He made 1 more of them in this step. */
const oneMore = (count: (desk: Fabric) => number): Pick<Step, "before" | "done" | "keep"> => ({ keep: true, before: count, done: ({ desk, before }) => count(desk) > (typeof before === "number" ? before : 0) });
const hasFixtures = (desk: Fabric) => desk.all("Fixture").length > 0;
/** Each fixture type. The pixel panel is the first row of the list, before the makers. */
const TYPE: Place = { widget: "library", role: "option", name: /^(?!Pixel panel)/ };
/** The first maker. The other buttons of the library are New type and the letters. */
const MAKER: Place = { widget: "library", role: "button", name: /^(?!New type$|.$)/ };
const BUTTON: Place = { widget: "page", role: "option", name: /^(?!Free cell)/ };
const controller = ({ io }: Fabric) => io.inputs().find(({ id }) => id === "controller");
const DROP: PhaseRow = "Drop";
const HEADS: Place = { widget: "library", role: "radio", name: "Moving head" };
/** Whether a moving head is in the patch, and with a place on the stage too. */
const hasHead = (desk: Fabric, isPlaced = false) => desk.part(createStage).room().places.some(({ sort, own }) => sort === "Head" && (own || !isPlaced));
const layersOf = (desk: Fabric) => fxOf(desk).fx().layers;
const LIBRARY_FX: Place = { widget: "things", role: "option", name: "Rainbow" };
const FLOOR: Place = { widget: "stage", role: "img", name: "3D", part: [0.6, 0.8, 0.06, 0.08] };

const SET_UP_COLOURS: Step = { say: "Set up your colours. Press Add 10 colours, or store a colour of your own.", at: [{ widget: "palettes", role: "button", name: "Add 10 colours" }], keep: true, done: ({ desk }) => coloursOf(desk).of("Colour").length > 0 };

const SET_INTENSITY: Step = { say: "Drag this fader up. The fixture lights up.", at: [{ widget: "channels", role: "slider", name: "Intensity" }, { widget: "channels", role: "slider" }], word: "Drag up", none: "Press the group All to select your fixture. Then drag its fader up.", before: ({ live }) => live().holds, done: ({ desk, before }) => (before ? desk.targets().some(desk.isHeld) : desk.live().holds) };
const PRESS_COLOUR: Step = { say: "Press a colour. The fixture shows it.", at: [{ widget: "palettes", role: "button", name: "Red" }, { widget: "palettes", role: "button", name: /^(?!All$|Colour$|Position$|Edit |Store |Add )/ }], none: "The show has no colour palette. You can skip this step.", before: colourNow, done: ({ desk, before }) => coloursOf(desk).off("Colour") !== undefined || colourNow(desk) !== before };

export const TOURS: readonly Way[] = [
  {
    id: "fixtures", name: "I have fixtures", text: "Patch a fixture from the library and turn it on.", gives: "A fixture that is on",
    steps: [
      open("library", "Open the layout with the fixture library."),
      { say: "Press the maker of your fixture, or type a name in the search above the list.", at: [{ widget: "library", role: "button", name: /^Generic/ }, MAKER], done: ({ shows }) => shows(TYPE) },
      { say: "Press the type of your fixture.", at: [{ widget: "library", role: "option", name: /\b(RGB|RGBW|PAR|Wash|Spot|Dimmer)\b/i }, TYPE], done: ({ desk }) => desk.picked() !== undefined },
      { say: "Press Add. The fixture gets the next free address.", at: [{ widget: "library", action: "Add" }], ...oneMore(({ all }) => all("Fixture").length) },
      open("selection", "Open the layout Programmer. Here you set the values of fixtures."),
      SET_INTENSITY,
      SET_UP_COLOURS,
      PRESS_COLOUR,
    ],
    end: "You patched a fixture, and you set its intensity and colour in the Programmer. There you can also record these values as a cue, or release them. To control the real fixture, connect its universe to an output.", next: ["devices", "idea", "room"],
  },
  {
    id: "idea", name: "I have an idea", text: "Make a group and an FX before you have the fixtures.", gives: "A button that plays",
    steps: [
      open("selection", "Open the layout Programmer."),
      { say: "Press New group. The fixtures can come into the group later.", at: [{ widget: "selection", role: "button", name: "New group" }], keep: true, before: () => "start", done: ({ desk, before }) => (before === undefined ? desk.all("Group").length > 0 : desk.naming()?.kind === "Group") },
      { say: "Type a name, for example Movers, and press Enter.", at: [{ widget: "selection", role: "textbox", name: "Name of the group" }], word: "Type", done: ({ desk }) => desk.naming() === undefined },
      SET_UP_COLOURS,
      open("fxLibrary", "Open the layout FX."),
      { say: "Press an FX. It shows in the preview.", at: [{ widget: "fxLibrary", role: "button", name: "Circle" }, { widget: "fxLibrary", role: "button" }], before: (desk) => fxOf(desk).fx(), done: ({ desk, before }) => fxOf(desk).fx() !== before },
      { say: "Press On stage. Your group plays the FX.", at: [{ widget: "fxLibrary", action: "On stage" }], done: ({ desk }) => fxOf(desk).isLive() },
      { say: "Press Record. The page opens and waits for a cell.", at: [{ widget: "fxLibrary", action: "Record" }], done: ({ desk }) => desk.recording() !== undefined },
      { say: "Press a free cell. The FX becomes a cue stack there, and it plays.", at: [{ widget: "page", role: "option", name: /^Free cell/ }], ...oneMore((desk) => stacksOf(desk).length) },
      open("page", "Open the layout with the page. Press the button there to stop the cue stack and to play it again."),
    ],
    end: "You have a group and a button that plays an FX for it. Fixtures that you add to the group later get this FX.", next: ["fixtures", "songs", "fx"],
  },
  {
    id: "devices", name: "I have new devices", text: "Connect an LED controller, and give a function to a pad of a MIDI controller.", gives: "A pad that works",
    steps: [
      open("connections", "Open the layout for inputs and outputs."),
      { say: "The desk found this device on the network. Press Add.", at: [{ widget: "connections", role: "button", name: /^Add \d/ }], none: "No device answers on the network. Connect an LED controller, and the desk shows it here.", keep: true, done: ({ desk }) => desk.io.outputs().length > 0 },
      { say: "Drag from the point of universe 1 to the output.", at: [{ widget: "connections", role: "button", name: "Connect universe 1" }], to: [{ widget: "connections", role: "option", name: /^(?!Universe )/, last: true }], keep: true, done: ({ desk }) => desk.io.outputs().some(({ universes }) => universes.length > 0) },
      { say: "The desk found your MIDI controller. Press Add.", at: [{ widget: "inputs", role: "button", name: /^Add / }], none: "Connect a MIDI controller, for example an APC mini mk2. The desk shows it in Inputs.", keep: true, done: ({ desk }) => controller(desk) !== undefined },
      { say: "Press Map controls. It shows the controller and the Library beside each other.", at: [{ widget: "inputs", action: "Map controls" }], done: ({ desk }) => desk.isOpen("controller") && desk.isOpen("things") },
      { say: "Drag an FX from the Library to a pad.", at: [LIBRARY_FX], to: [{ widget: "controller", role: "option" }], ...oneMore(({ io }) => io.mappings().length) },
      { say: "Press this pad on the controller itself. The FX plays.", at: [], before: ({ io }) => io.heard.rows()[0], done: ({ desk, before }) => desk.io.heard.rows()[0] !== before },
    ],
    end: "You have an output with a universe, and a pad that plays an FX.", next: ["fixtures", "idea", "songs"],
  },
  {
    id: "songs", name: "I have songs", text: "Add your songs, and give an FX to a phase.", gives: "A phase with an FX",
    steps: [
      open("timeline", "Open the layout Song."),
      { say: "Press Add songs.", at: [{ widget: "songs", role: "button", name: "Add songs" }], done: ({ desk, shows }) => shows({ widget: "songs", role: "button", name: "Select files…" }) || songOf(desk).list().length > 0 },
      { say: "Select your song files.", at: [{ widget: "songs", role: "button", name: "Select files…" }, { widget: "songs", role: "button", name: "Add songs" }], keep: true, done: ({ desk }) => songOf(desk).list().length > 0 },
      { say: "Press a song to open it.", at: [{ widget: "songs", role: "button", name: /^(?!Add songs|Select )/ }], done: ({ desk }) => songOf(desk).open() !== undefined },
      { say: "Open the Library at the left side.", at: [{ strip: "things" }], done: ({ desk }) => desk.isOpen("things") },
      { say: "Drag an FX from the Library to the phase Drop. It plays in each drop of the song.", at: [LIBRARY_FX], to: [{ widget: "phases", role: "option", name: DROP }], keep: true, done: ({ desk }) => [true, false].some((all) => songOf(desk).stacksOf(DROP, all).length > 0) },
    ],
    end: "You have a song, and an FX that plays in its drops. Fixtures that you patch later get this FX.", next: ["fixtures", "fx", "devices"],
  },
  {
    id: "room", name: "I have a room", text: "Put a moving head on the stage and point it at a place.", gives: "A beam that points at a place",
    steps: [
      { ...open("library", "Open the layout with the fixture library, to patch a moving head."), done: ({ desk }) => hasHead(desk) || desk.isOpen("library") },
      { say: "Press Moving head. The list then shows only moving heads.", at: [HEADS], done: ({ desk, shows }) => hasHead(desk) || shows({ ...HEADS, on: true }) },
      { say: "Press the maker of your moving head.", at: [{ widget: "library", role: "button", name: /^Clay Paky/ }, MAKER], done: ({ desk, shows }) => hasHead(desk) || shows(TYPE) },
      { say: "Press the type of your moving head.", at: [TYPE], done: ({ desk }) => hasHead(desk) || desk.picked() !== undefined },
      { say: "Press Add. The moving head gets the next free address.", at: [{ widget: "library", action: "Add" }], keep: true, done: ({ desk }) => hasHead(desk) },
      open("selection", "Open the layout Programmer, to turn on the moving head."),
      SET_INTENSITY,
      SET_UP_COLOURS,
      PRESS_COLOUR,
      open("stage", "Open the layout Stage."),
      { say: "Press Place. The desk puts the moving head on the truss.", at: [{ widget: "stageDetails", role: "button", name: "Place" }, { widget: "stageFixtures", role: "button", name: "Place all" }], keep: true, done: ({ desk }) => hasHead(desk, true) },
      { say: "Press the floor of the stage. The beam points there.", at: [FLOOR], before: (desk) => desk.part(createStage).aimed(), done: ({ desk, before }) => { const now = desk.part(createStage).aimed(); return now !== undefined && now !== before; } },
      { say: "Press Store beside Position. The desk keeps this position as a palette.", at: [{ widget: "palettes", role: "button", name: "Store Position" }], ...oneMore((desk) => coloursOf(desk).of("Position").length) },
    ],
    end: "You have a moving head on the stage, and a position palette that you can use in each cue.", next: ["fixtures", "idea", "songs"],
  },
  {
    id: "fx", name: "I want to try FX", text: "See the scripts and shapes move, change them, and store your own FX.", gives: "An FX of your own",
    steps: [
      open("fxLibrary", "Open the layout FX."),
      { say: "Press a script. It becomes the first layer of your FX.", at: [{ widget: "fxLibrary", role: "button", name: /^Digital rain/i }, { widget: "fxLibrary", role: "button" }], before: (desk) => fxOf(desk).fx(), done: ({ desk, before }) => fxOf(desk).fx() !== before },
      { say: "Press the + of a shape. It becomes a second layer on top.", at: [{ widget: "fxLibrary", role: "button", name: "Add Rainbow as a layer" }, { widget: "fxLibrary", role: "button", name: /^Add .* as a layer$/ }], done: ({ desk }) => layersOf(desk).length > 1 },
      { say: "Select how this layer mixes with the one below it, for example Mask.", at: [{ widget: "fxLayers", role: "combobox", name: /^Mix/ }], word: "Select", before: (desk) => layersOf(desk).map(({ join }) => join).join(), done: ({ desk, before }) => layersOf(desk).map(({ join }) => join).join() !== before },
      { say: "Press Store. Then you can type a name.", at: [{ widget: "fxLibrary", action: "Store" }], ...oneMore((desk) => fxOf(desk).stored().length) },
    ],
    end: "You have an FX of your own in the FX library. Press On stage and then Record to get a button that plays it.", next: ["idea", "songs", "fixtures"],
  },
  {
    id: "file", name: "I have a file", text: "Open a show, or import a patch from a CSV file.", gives: "A page with buttons",
    steps: [
      { say: "Press File at the top.", at: [{ file: "File" }], done: ({ desk, shows }) => shows({ file: "Import a patch from a CSV file…" }) || hasFixtures(desk) },
      { say: "Open a show file. You can also import a patch from a CSV file.", at: [{ file: "Open…" }, { file: "Import a patch from a CSV file…" }, { file: "File" }], leaves: true, done: ({ desk }) => hasFixtures(desk) || stacksOf(desk).length > 0 },
      open("page", "Open the layout with the page."),
      { say: "Press Fill the page. It makes buttons for your fixtures.", at: [{ widget: "page", role: "button", name: "Fill the page" }, { widget: "page", action: "Fill the page" }], keep: true, done: ({ desk }) => stacksOf(desk).length > 0 },
      { say: "Press a button. It plays until you press it again.", at: [BUTTON], done: ({ desk }) => plays(desk) },
    ],
    end: "You have your fixtures and a page with buttons.", next: ["songs", "devices", "fx"],
  },
];
