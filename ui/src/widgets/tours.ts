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

const SET_UP_COLOURS: Step = { say: "Set up your colours. Click Add 10 colours, or store your own colour.", at: [{ widget: "palettes", role: "button", name: "Add 10 colours" }], keep: true, done: ({ desk }) => coloursOf(desk).of("Colour").length > 0 };

const SET_INTENSITY: Step = { say: "Drag this fader up. The fixture lights up.", at: [{ widget: "channels", role: "slider", name: "Intensity" }, { widget: "channels", role: "slider" }], word: "Drag up", none: "Click the group All to select your fixture. Then drag its fader up.", before: ({ live }) => live().holds, done: ({ desk, before }) => (before ? desk.targets().some(desk.isHeld) : desk.live().holds) };
const PRESS_COLOUR: Step = { say: "Click a colour. The fixture changes to this colour.", at: [{ widget: "palettes", role: "button", name: "Red" }, { widget: "palettes", role: "button", name: /^(?!All$|Colour$|Position$|Edit |Store |Add )/ }], none: "The show has no colour palette. You can skip this step.", before: colourNow, done: ({ desk, before }) => coloursOf(desk).off("Colour") !== undefined || colourNow(desk) !== before };

export const TOURS: readonly Way[] = [
  {
    id: "fixtures", name: "Patch your first fixture", text: "Your first light, in the intensity and colour that you set.", gives: "A lit fixture",
    steps: [
      open("library", "Open the layout with the fixture library."),
      { say: "Select the manufacturer of your fixture, or type a name in the search box above the list.", at: [{ widget: "library", role: "button", name: /^Generic/ }, MAKER], done: ({ shows }) => shows(TYPE) },
      { say: "Select your fixture type.", at: [{ widget: "library", role: "option", name: /\b(RGB|RGBW|PAR|Wash|Spot|Dimmer)\b/i }, TYPE], done: ({ desk }) => desk.picked() !== undefined },
      { say: "Click Add. The desk patches the fixture at the next free address.", at: [{ widget: "library", action: "Add" }], ...oneMore(({ all }) => all("Fixture").length) },
      open("selection", "Open the Programmer layout. Here you set intensity, colour and position."),
      SET_INTENSITY,
      SET_UP_COLOURS,
      PRESS_COLOUR,
    ],
    end: "You patched a fixture, and you set its intensity and colour in the Programmer. In the Programmer you can also record these values as a cue, or release them. To control the real fixture, connect its universe to an output.", next: ["devices", "idea", "room"],
  },
  {
    id: "idea", name: "Program without fixtures", text: "Your group and FX are ready before the rig arrives.", gives: "A button that plays your FX",
    steps: [
      open("selection", "Open the Programmer layout."),
      { say: "Click New group. You can add fixtures to the group later.", at: [{ widget: "selection", role: "button", name: "New group" }], keep: true, before: () => "start", done: ({ desk, before }) => (before === undefined ? desk.all("Group").length > 0 : desk.naming()?.kind === "Group") },
      { say: "Type a name, for example Movers, and press Enter.", at: [{ widget: "selection", role: "textbox", name: "Name of the group" }], word: "Type", done: ({ desk }) => desk.naming() === undefined },
      SET_UP_COLOURS,
      open("fxLibrary", "Open the FX layout."),
      { say: "Select an FX. You see it in the preview.", at: [{ widget: "fxLibrary", role: "button", name: "Circle" }, { widget: "fxLibrary", role: "button" }], before: (desk) => fxOf(desk).fx(), done: ({ desk, before }) => fxOf(desk).fx() !== before },
      { say: "Click Play live. The FX runs on your group.", at: [{ widget: "fxLibrary", action: "Play live" }], done: ({ desk }) => fxOf(desk).isLive() },
      { say: "Click Record. The page opens, and you can select a cell.", at: [{ widget: "fxLibrary", action: "Record" }], done: ({ desk }) => desk.recording() !== undefined },
      { say: "Click a free cell. The desk records the FX there as a new cue stack and plays it.", at: [{ widget: "page", role: "option", name: /^Free cell/ }], ...oneMore((desk) => stacksOf(desk).length) },
      open("page", "Open the layout with the page. Click the new button to stop the cue stack. Click it again to play it."),
    ],
    end: "You have a group, and a button that runs an FX on it. Fixtures that you add to the group later also run this FX.", next: ["fixtures", "songs", "fx"],
  },
  {
    id: "devices", name: "Connect outputs and controllers", text: "Send DMX to your LED controller, and start an FX with a MIDI pad.", gives: "A pad that starts an FX",
    steps: [
      open("connections", "Open the layout for inputs and outputs."),
      { say: "The desk found this device on the network. Click Add.", at: [{ widget: "connections", role: "button", name: /^Add \d/ }], none: "No devices found on the network. Connect an LED controller, and it appears here.", keep: true, done: ({ desk }) => desk.io.outputs().length > 0 },
      { say: "Drag from the connector of universe 1 to the output.", at: [{ widget: "connections", role: "button", name: "Connect universe 1" }], to: [{ widget: "connections", role: "option", name: /^(?!Universe )/, last: true }], keep: true, done: ({ desk }) => desk.io.outputs().some(({ universes }) => universes.length > 0) },
      { say: "The desk found your MIDI controller. Click Add.", at: [{ widget: "inputs", role: "button", name: /^Add / }], none: "Connect a MIDI controller, for example an APC mini mk2. It appears in Inputs.", keep: true, done: ({ desk }) => controller(desk) !== undefined },
      { say: "Click Map controls. You see the MIDI controller and the Library side by side.", at: [{ widget: "inputs", action: "Map controls" }], done: ({ desk }) => desk.isOpen("controller") && desk.isOpen("things") },
      { say: "Drag an FX from the Library onto a pad.", at: [LIBRARY_FX], to: [{ widget: "controller", role: "option" }], ...oneMore(({ io }) => io.mappings().length) },
      { say: "Press this pad on your MIDI controller. The FX runs.", at: [], before: ({ io }) => io.heard.rows()[0], done: ({ desk, before }) => desk.io.heard.rows()[0] !== before },
    ],
    end: "You have an output that sends a universe, and a pad that runs an FX.", next: ["fixtures", "idea", "songs"],
  },
  {
    id: "songs", name: "Program a song", text: "FX that follow the phases of your song.", gives: "An FX on your drops",
    steps: [
      open("timeline", "Open the Song layout."),
      { say: "Click Add songs.", at: [{ widget: "songs", role: "button", name: "Add songs" }], done: ({ desk, shows }) => shows({ widget: "songs", role: "button", name: "Select files…" }) || songOf(desk).list().length > 0 },
      { say: "Select your song files.", at: [{ widget: "songs", role: "button", name: "Select files…" }, { widget: "songs", role: "button", name: "Add songs" }], keep: true, done: ({ desk }) => songOf(desk).list().length > 0 },
      { say: "Click a song to open it.", at: [{ widget: "songs", role: "button", name: /^(?!Add songs|Select )/ }], done: ({ desk }) => songOf(desk).open() !== undefined },
      { say: "Open the Library on the left.", at: [{ strip: "things" }], done: ({ desk }) => desk.isOpen("things") },
      { say: "Drag an FX from the Library onto the Drop phase. The FX runs in every drop of the song.", at: [LIBRARY_FX], to: [{ widget: "phases", role: "option", name: DROP }], keep: true, done: ({ desk }) => [true, false].some((all) => songOf(desk).stacksOf(DROP, all).length > 0) },
    ],
    end: "You have a song with an FX on its drops. Fixtures that you patch later also run this FX.", next: ["fixtures", "fx", "devices"],
  },
  {
    id: "room", name: "Aim a moving head", text: "Your beam on the point that you click, ready to use in cues.", gives: "A position palette",
    steps: [
      { ...open("library", "Open the layout with the fixture library, to patch a moving head."), done: ({ desk }) => hasHead(desk) || desk.isOpen("library") },
      { say: "Click Moving head to show only moving heads.", at: [HEADS], done: ({ desk, shows }) => hasHead(desk) || shows({ ...HEADS, on: true }) },
      { say: "Select the manufacturer of your moving head.", at: [{ widget: "library", role: "button", name: /^Clay Paky/ }, MAKER], done: ({ desk, shows }) => hasHead(desk) || shows(TYPE) },
      { say: "Select the fixture type of your moving head.", at: [TYPE], done: ({ desk }) => hasHead(desk) || desk.picked() !== undefined },
      { say: "Click Add. The desk patches the moving head at the next free address.", at: [{ widget: "library", action: "Add" }], keep: true, done: ({ desk }) => hasHead(desk) },
      open("selection", "Open the Programmer layout to turn on the moving head."),
      SET_INTENSITY,
      SET_UP_COLOURS,
      PRESS_COLOUR,
      open("stage", "Open the Stage layout."),
      { say: "Click Add to the stage. The desk hangs the moving head on the truss.", at: [{ widget: "stageDetails", role: "button", name: "Add to the stage" }, { widget: "stageFixtures", role: "button", name: "Add all to the stage" }], keep: true, done: ({ desk }) => hasHead(desk, true) },
      { say: "Click the stage floor. The moving head aims at that point.", at: [FLOOR], before: (desk) => desk.part(createStage).aimed(), done: ({ desk, before }) => { const now = desk.part(createStage).aimed(); return now !== undefined && now !== before; } },
      { say: "Click Store next to Position. The desk stores a position palette.", at: [{ widget: "palettes", role: "button", name: "Store Position" }], ...oneMore((desk) => coloursOf(desk).of("Position").length) },
    ],
    end: "Your moving head is on the stage, and you can use its position in any cue.", next: ["fixtures", "idea", "songs"],
  },
  {
    id: "fx", name: "Build your own FX", text: "Combine scripts and shapes in layers.", gives: "A stored FX",
    steps: [
      open("fxLibrary", "Open the FX layout."),
      { say: "Select a script. It becomes the first layer of your FX.", at: [{ widget: "fxLibrary", role: "button", name: /^Digital rain/i }, { widget: "fxLibrary", role: "button" }], before: (desk) => fxOf(desk).fx(), done: ({ desk, before }) => fxOf(desk).fx() !== before },
      { say: "Click the + on a shape to add it as a second layer on top.", at: [{ widget: "fxLibrary", role: "button", name: "Add Rainbow as a layer" }, { widget: "fxLibrary", role: "button", name: /^Add .* as a layer$/ }], done: ({ desk }) => layersOf(desk).length > 1 },
      { say: "Select how this layer mixes with the layer below it, for example Mask.", at: [{ widget: "fxLayers", role: "combobox", name: /^Mix/ }], word: "Select", before: (desk) => layersOf(desk).map(({ join }) => join).join(), done: ({ desk, before }) => layersOf(desk).map(({ join }) => join).join() !== before },
      { say: "Click Store. Then type a name for your FX.", at: [{ widget: "fxLibrary", action: "Store" }], ...oneMore((desk) => fxOf(desk).stored().length) },
    ],
    end: "Your own FX is in the FX library. To get a button that plays it, click Play live and then Record.", next: ["idea", "songs", "fixtures"],
  },
  {
    id: "file", name: "Open a show or import a patch", text: "Get your patch into the desk, and add buttons for your fixtures.", gives: "A page of buttons",
    steps: [
      { say: "Click File at the top.", at: [{ file: "File" }], done: ({ desk, shows }) => shows({ file: "Import a patch from a CSV file…" }) || hasFixtures(desk) },
      { say: "Open a show file. You can also import a patch from a CSV file.", at: [{ file: "Open…" }, { file: "Import a patch from a CSV file…" }, { file: "File" }], leaves: true, done: ({ desk }) => hasFixtures(desk) || stacksOf(desk).length > 0 },
      open("page", "Open the layout with the page."),
      { say: "Click Fill the page. The desk creates buttons for your fixtures.", at: [{ widget: "page", role: "button", name: "Fill the page" }, { widget: "page", action: "Fill the page" }], keep: true, done: ({ desk }) => stacksOf(desk).length > 0 },
      { say: "Click a button to play it. Click it again to stop it.", at: [BUTTON], done: ({ desk }) => plays(desk) },
    ],
    end: "Your fixtures are patched, and they are ready to play.", next: ["songs", "devices", "fx"],
  },
];
