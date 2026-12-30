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
const FREE: Place = { widget: "page", role: "option", name: /^Free cell/ };
const NAME: Place = { widget: "page", role: "textbox", name: "Name of a new cue stack" };
const BUTTON: Place = { widget: "page", role: "option", name: /^(?!Free cell)/ };
const controller = ({ io }: Fabric) => io.inputs().find(({ id }) => id === "controller");
const DROP: PhaseRow = "Drop";

const SET_UP_COLOURS: Step = { say: "Set up your colours. Press Add 10 colours, or store a colour of your own.", at: [{ widget: "palettes", role: "button", name: "Add 10 colours" }], keep: true, done: ({ desk }) => coloursOf(desk).of("Colour").length > 0 };

export const TOURS: readonly Way[] = [
  {
    id: "fixtures", name: "I have fixtures", text: "Patch a fixture from the library and give it light.", gives: "A fixture with light",
    steps: [
      open("library", "Open the layout with the fixture library."),
      { say: "Press the maker of your fixture, or type a name in the search above the list.", at: [{ widget: "library", role: "button", name: /^Generic/ }, { widget: "library", role: "button" }], done: ({ shows }) => shows(TYPE) },
      { say: "Press the type of your fixture.", at: [{ widget: "library", role: "option", name: /\b(RGB|RGBW|PAR|Wash|Spot|Dimmer)\b/i }, TYPE], done: ({ desk }) => desk.picked() !== undefined },
      { say: "Press Add. The fixture gets the next free address.", at: [{ widget: "library", action: "Add" }], ...oneMore(({ all }) => all("Fixture").length) },
      open("selection", "Open the layout Programmer. Here you set the values of fixtures."),
      { say: "Drag this fader up. The fixture gives light.", at: [{ widget: "channels", role: "slider", name: "Intensity" }, { widget: "channels", role: "slider" }], word: "Drag up", none: "Press the group All to select your fixture. Then drag its fader up.", before: ({ live }) => live().holds, done: ({ desk, before }) => (before ? desk.targets().some(desk.isHeld) : desk.live().holds) },
      SET_UP_COLOURS,
      { say: "Press a colour. The fixture shows it.", at: [{ widget: "palettes", role: "button", name: "Red" }, { widget: "palettes", role: "button", name: /^(?!All$|Colour$|Position$|Edit |Store |Add )/ }], none: "The show has no colour palette. You can skip this step.", before: colourNow, done: ({ desk, before }) => coloursOf(desk).off("Colour") !== undefined || colourNow(desk) !== before },
    ],
    end: "Your fixture is in the patch, and the Programmer holds its light. To send it to the fixture, connect its universe to an output.", next: ["devices", "idea"],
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
      { say: "Press Record. The desk makes a cue stack with the FX.", at: [{ widget: "fxLibrary", action: "Record" }], ...oneMore((desk) => stacksOf(desk).length) },
      open("page", "Open the layout with the page. The cue stack has a button there."),
      { say: "Press the button. It plays until you press it again.", at: [BUTTON], done: ({ desk }) => plays(desk) },
    ],
    end: "You have a group and a button that plays an FX for it. Fixtures that you add to the group later get this FX.", next: ["fixtures", "songs"],
  },
  {
    id: "devices", name: "I have new devices", text: "Connect an LED controller, and give a function to a pad of a MIDI controller.", gives: "A pad that works",
    steps: [
      open("connections", "Open the layout for inputs and outputs."),
      { say: "The desk found this device on the network. Press Add.", at: [{ widget: "connections", role: "button", name: /^Add \d/ }], none: "No device answers on the network. Connect an LED controller, and the desk shows it here.", keep: true, done: ({ desk }) => desk.io.outputs().length > 0 },
      { say: "Drag from the point of universe 1 to the output.", at: [{ widget: "connections", role: "button", name: "Connect universe 1" }], to: [{ widget: "connections", role: "option", name: /^(?!Universe )/, last: true }], keep: true, done: ({ desk }) => desk.io.outputs().some(({ universes }) => universes.length > 0) },
      { say: "The desk found your MIDI controller. Press Add.", at: [{ widget: "inputs", role: "button", name: /^Add / }], none: "Connect a MIDI controller, for example an APC mini mk2. The desk shows it in Inputs.", keep: true, done: ({ desk }) => controller(desk) !== undefined },
      { say: "Press your MIDI controller in Inputs.", at: [{ widget: "inputs", role: "option", name: /^(?!VirtualDJ|Audio input)/ }], done: ({ desk }) => desk.io.input()?.id === "controller" },
      { say: "Press a pad on the controller itself. The desk selects this pad.", at: [], done: ({ desk }) => desk.io.control() !== undefined },
      { say: "Select a function for this pad, for example Blackout.", at: [{ widget: "ioDetails", role: "combobox", name: /^Function/ }], word: "Select", ...oneMore(({ io }) => io.mappings().length) },
      { say: "Press the pad on the controller again. It does its function.", at: [], before: ({ io }) => io.heard.rows()[0], done: ({ desk, before }) => desk.io.heard.rows()[0] !== before },
    ],
    end: "You have an output with a universe, and a pad with a function.", next: ["fixtures", "idea"],
  },
  {
    id: "songs", name: "I have songs", text: "Add your songs, and give a cue stack to a phase.", gives: "A phase with a cue stack",
    steps: [
      open("timeline", "Open the layout Song."),
      { say: "Press Add songs.", at: [{ widget: "songs", role: "button", name: "Add songs" }], done: ({ desk, shows }) => shows({ widget: "songs", role: "button", name: "Select files…" }) || songOf(desk).list().length > 0 },
      { say: "Select your song files.", at: [{ widget: "songs", role: "button", name: "Select files…" }, { widget: "songs", role: "button", name: "Add songs" }], keep: true, done: ({ desk }) => songOf(desk).list().length > 0 },
      { say: "Press a song to open it.", at: [{ widget: "songs", role: "button", name: /^(?!Add songs|Select )/ }], done: ({ desk }) => songOf(desk).open() !== undefined },
      { say: "Press a free cell of the page, type a name and press Enter. This makes a cue stack.", at: [NAME, FREE], ...oneMore((desk) => stacksOf(desk).length) },
      { say: "Press the phase Drop.", at: [{ widget: "phases", role: "option", name: DROP }], done: ({ desk }) => songOf(desk).pickedRow() === DROP },
      { say: "Press Add to Drop. The cue stack plays in each drop of the song.", at: [{ widget: "phases", action: "Add as cue" }], keep: true, done: ({ desk }) => [true, false].some((all) => songOf(desk).stacksOf(DROP, all).length > 0) },
    ],
    end: "You have a song, and a cue stack that plays in its drops. You can record cues in this cue stack later.", next: ["fixtures", "idea"],
  },
  {
    id: "room", name: "I have a room", text: "Give the room its size and put a booth in it.", gives: "Your room on the stage",
    steps: [
      open("stage", "Open the layout Stage."),
      ...([["Width", ([left, right]) => right - left], ["Depth", ([, , back, front]) => front - back]] as [string, (sides: readonly [number, number, number, number]) => number][]).map(([name, read]): Step => ({
        say: `Type the ${name.toLowerCase()} of your room and press Enter.`, at: [{ widget: "stageDetails", role: "textbox", name }], word: "Type",
        before: ({ part }) => read(part(createStage).size().sides), done: ({ desk, before }) => read(desk.part(createStage).size().sides) !== before,
      })),
      { say: "Press Add booth. It stands in the room, and you can change its size and its place.", at: [{ widget: "stageDetails", role: "button", name: "Add booth" }], ...oneMore((desk) => desk.part(createStage).room().things.length) },
    ],
    end: "You have a room with its size and a booth. Fixtures that you patch can get their places here.", next: ["fixtures", "songs"],
  },
  {
    id: "file", name: "I have a file", text: "Open a show, or import a patch from a CSV file.", gives: "Your show, with a button that plays",
    steps: [
      { say: "Press File at the top.", at: [{ file: "File" }], done: ({ desk, shows }) => shows({ file: "Import a patch from a CSV file…" }) || hasFixtures(desk) },
      { say: "Open a show file. You can also import a patch from a CSV file.", at: [{ file: "Open…" }, { file: "Import a patch from a CSV file…" }, { file: "File" }], leaves: true, done: ({ desk }) => hasFixtures(desk) || stacksOf(desk).length > 0 },
      open("page", "Open the layout with the page."),
      { say: "Press a free cell of the page, type a name and press Enter. This makes a button with a cue stack.", at: [NAME, FREE], keep: true, done: ({ desk }) => stacksOf(desk).length > 0 },
      { say: "Press a button. It plays until you press it again.", at: [BUTTON], done: ({ desk }) => plays(desk) },
    ],
    end: "You have your fixtures and a page with buttons.", next: ["songs", "devices"],
  },
];
