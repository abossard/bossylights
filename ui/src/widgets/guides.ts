// The ways to start with a new show, as data. A new way is 1 entry, and a new step is 1 line. A step names a widget and its action, or a thing in a widget, so it also finds a control that the operator moved to another place.
import type { Engine } from "../engine";
import type { Fabric } from "../fabric/store";
import { createSongDesk } from "../fabric/song";
import { createPalettes } from "../fabric/today-cues";
import { isShapeLayer } from "../fabric/fx";
import { createFx, NO_SEARCH } from "../fabric/today-fx";
import { createShow } from "../fabric/today-show";
import { createStage } from "../fabric/today-stage";
import { createHeld } from "../fabric/today-values";
import type { Place, Step, Way } from "../fabric/guide";
import { WHOLE, type PhaseRow } from "../fabric/today-song";

const open = (widget: string, say: string): Step => ({ say, at: [{ opens: widget }], done: ({ desk }) => desk.isOpen(widget) });
const stacksOf = (desk: Fabric) => desk.part(createShow).stacks();
const coloursOf = (desk: Fabric) => desk.part(createPalettes);
const dimmedOf = (engine: Engine) => createHeld(engine, ({ intensity }) => intensity !== null);
const colourNow = (desk: Fabric) => JSON.stringify(coloursOf(desk).colourNow());
const fxOf = (desk: Fabric) => desk.part(createFx);
const songOf = (desk: Fabric) => desk.part(createSongDesk);
const running = (desk: Fabric) => stacksOf(desk).filter(({ id }) => desk.part(createShow).runsOf(id) !== undefined).length;
/** The cue stacks that control something. A click on a free cell without Record makes an empty one. */
const filled = (desk: Fabric) => stacksOf(desk).filter(({ id }) => desk.part(createShow).cues(id).some(({ entries, groups = [], channels = [] }) => entries.length + groups.length + channels.length > 0)).length;
/** He made 1 more of them in this step. */
const oneMore = (count: (desk: Fabric) => number): Pick<Step, "before" | "done" | "keep"> => ({ keep: true, before: count, done: ({ desk, before }) => count(desk) > (typeof before === "number" ? before : 0) });
const hasFixtures = (desk: Fabric) => desk.all("Fixture").length > 0;
/** Each fixture type. The pixel panel is the first row of the list, before the makers. */
const TYPE: Place = { widget: "library", role: "option", name: /^(?!Pixel panel)/ };
/** The first maker. The other buttons of the library are New type and the letters. */
const MAKER: Place = { widget: "library", role: "button", name: /^(?!New type$|.$)/ };
const BUTTON: Place = { widget: "page", role: "option", name: /^(?!Free cell)/ };
const controller = ({ io }: Fabric) => io.inputs().find(({ id }) => id === "controller");
/** The rows of Phases that the open song has. */
const rowsOf = (desk: Fabric): PhaseRow[] => [...songOf(desk).phases().map(({ label }) => label), WHOLE];
/** The row of Phases for the FX: Drop, else the first phase that the open song has, else the whole song. */
const rowOf = (desk: Fabric) => { const [first = WHOLE, ...more] = rowsOf(desk); return more.includes("Drop") ? "Drop" : first; };
/** What he can do with the open song, and why the FX does not go to a Drop phase. */
const sayRow = (desk: Fabric) => {
  const [song, row] = [songOf(desk), rowOf(desk)];
  if (!song.open()) return "No song is open. Open a song first, or skip this step.";
  if (song.reads()) return "The desk reads the data of the song. Wait until the Timeline shows it.";
  if (row === "Drop") return "Drag an FX from the Library onto the Drop phase. The FX runs in every drop of the song.";
  if (row !== WHOLE) return `This song has no Drop phase. Drag an FX from the Library onto the ${row} phase.`;
  return `This song has no ${song.hasNoAnalysis() ? "analysis, so it has no phases" : "phases"}. Drag an FX from the Library onto ${WHOLE}. The FX runs from the start to the end of the song.`;
};
const HEADS: Place = { widget: "library", role: "radio", name: "Moving head" };
/** In a small window the kinds are in a list. Its name ends with the selected kind. */
const KIND: Place = { widget: "library", role: "combobox", name: /^Kind/ };
/** Whether a moving head is in the patch, and with a place on the stage too. */
const hasHead = (desk: Fabric, isPlaced = false) => desk.part(createStage).room().places.some(({ sort, own }) => sort === "Head" && (own || !isPlaced));
const layersOf = (desk: Fabric) => fxOf(desk).fx().layers;
const joinsOf = (desk: Fabric) => new Map(layersOf(desk).map(({ key, join }) => [key, join]));
/** What the desk knows now about the devices on the network. */
const sayDevice = ({ io }: Fabric) => {
  if (io.isSearching()) return "The desk searches the network for devices.";
  return io.found().length > 0 ? "The desk found this device on the network. Click Add." : "No devices found on the network. Connect an LED controller, and then click Search again.";
};
const NO_FIXTURE = "The show has no fixture yet. Patch a fixture first, or skip this step.";
const NO_HEAD = "The stage has no moving head yet. Patch a moving head and add it to the stage first, or skip this step.";
const NO_BUTTON_PLAYS = "No button of the page plays now. Click a button to play it, or skip this step.";
const LIBRARY_FX: Place = { widget: "things", role: "option", name: "Rainbow" };
const FLOOR: Place = { widget: "stage", role: "img", name: "3D", part: [0.6, 0.8, 0.06, 0.08] };

const SET_UP_COLOURS: Step = { say: "Set up your colours. Click Add 10 colours, or store your own colour.", at: [{ widget: "palettes", role: "button", name: "Add 10 colours" }], keep: true, done: ({ desk }) => coloursOf(desk).of("Colour").length > 0 };

const SET_INTENSITY: Step = { say: "Drag this fader up. The fixture lights up.", at: [{ widget: "channels", role: "slider", name: "Intensity" }, { widget: "channels", role: "slider" }], word: "Drag up", none: (desk) => (hasFixtures(desk) ? "Click the group All to select your fixture. Then drag its fader up." : NO_FIXTURE), done: ({ desk }) => { const dimmed = desk.part(dimmedOf)(); return desk.targets().some(({ kind, id }) => (kind === "Fixture" ? dimmed.fixtures.has(id) : dimmed.groups.has(desk.named([{ kind, id }])))); } };
const RECORD: Step = { say: "Click Record. It stores the values in a cue.", at: [{ widget: "selection", action: "Record" }], done: ({ desk }) => desk.recording() !== undefined };
const PRESS_COLOUR: Step = { say: "Click a colour. The fixture changes to this colour.", at: [{ widget: "palettes", role: "button", name: "Red" }, { widget: "palettes", role: "button", name: /^(?!All$|Colour$|Position$|Edit |Store |Add )/ }], none: "The show has no colour palette. You can skip this step.", before: colourNow, done: ({ desk, before }) => coloursOf(desk).off("Colour") !== undefined || colourNow(desk) !== before };

export const GUIDES: readonly Way[] = [
  {
    id: "fixtures", name: "Patch your first fixture", text: "Patch a fixture from the library, and set its intensity and colour.", gives: "A lit fixture",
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
    id: "idea", name: "Program without fixtures", text: "Program a look for lamps that you do not have yet.", gives: "A button that plays",
    steps: [
      open("selection", "Open the Programmer layout."),
      { say: "Click New group. You can add fixtures to the group later.", at: [{ widget: "selection", role: "button", name: "New group" }], keep: true, before: () => "start", done: ({ desk, before }) => (before === undefined ? desk.all("Group").length > 0 : desk.naming()?.kind === "Group") },
      { say: "Type a name, for example Movers, and press Enter.", at: [{ widget: "selection", role: "textbox", name: "Name of the group" }], word: "Type", done: ({ desk }) => desk.naming() === undefined },
      SET_UP_COLOURS,
      { say: "Click a colour for the group.", at: [{ widget: "palettes", role: "button", name: "Violet" }, { widget: "palettes", role: "button", name: /^(?!All$|Colour$|Position$|Edit |Store |Add )/ }], before: colourNow, done: ({ desk, before }) => colourNow(desk) !== before },
      { ...SET_INTENSITY, say: "Drag the Intensity fader up. Without an intensity, the fixtures stay dark when the button plays.", none: "Click your group to select it. Then drag its Intensity fader up." },
      RECORD,
      { say: "Click a free cell of the page. The new button plays at once.", at: [{ widget: "page", role: "option", name: /^Free cell/ }], first: RECORD, keep: true, before: filled, done: ({ desk, before }) => (typeof before === "number" ? filled(desk) > before && running(desk) > 0 : filled(desk) > 0) },
      { say: (desk) => (running(desk) > 0 ? "On the page, click the new button to stop it. A second click plays it again." : NO_BUTTON_PLAYS), at: [{ widget: "page", role: "option", on: true, last: true }, { opens: "page" }], none: NO_BUTTON_PLAYS, before: running, done: ({ desk, before }) => typeof before === "number" && running(desk) < before },
    ],
    end: "You have a group, 1 cue stack and a button that plays it. The fixtures can come later.", next: ["fixtures", "songs", "fx"],
  },
  {
    id: "devices", name: "Connect outputs and controllers", text: "Send DMX to your LED controller, and start an FX with a MIDI pad.", gives: "A pad that starts an FX",
    steps: [
      open("connections", "Open the layout for inputs and outputs."),
      { say: sayDevice, at: [{ widget: "connections", role: "button", name: /^Add \d/ }, { widget: "connections", role: "button", name: "Search again" }], none: sayDevice, keep: true, done: ({ desk }) => desk.io.outputs().length > 0 },
      { say: "Drag from the connector of universe 1 to the output.", at: [{ widget: "connections", role: "button", name: "Connect universe 1" }], to: [{ widget: "connections", role: "option", name: /^(?!Universe )/, last: true }], none: "There is no output yet. Add a device first, or skip this step.", keep: true, done: ({ desk }) => desk.io.outputs().some(({ universes }) => universes.length > 0) },
      { say: "The desk found your MIDI controller. Click Add.", at: [{ widget: "inputs", role: "button", name: /^Add / }], none: "Connect a MIDI controller, for example an APC mini mk2. It appears in Inputs.", keep: true, done: ({ desk }) => controller(desk) !== undefined },
      { say: "Click Map controls. You see the MIDI controller and the Library side by side.", at: [{ widget: "inputs", action: "Map controls" }], done: ({ desk }) => desk.isOpen("controller") && desk.isOpen("things") },
      { say: "Drag an FX from the Library onto a pad.", at: [LIBRARY_FX], to: [{ widget: "controller", role: "option" }], none: "The show has no MIDI controller yet. Add one first, or skip this step.", ...oneMore(({ io }) => io.mappings().length) },
      { say: "Press the pad with the FX on your MIDI controller. If the Programmer has values, release them first, because they have priority over the FX.", none: ({ io }) => (io.mappings().length > 0 ? "Press the pad with the FX on your MIDI controller. If the Programmer has values, release them first, because they have priority over the FX." : "No pad has an FX yet. Drag an FX onto a pad first, or skip this step."), at: [], before: running, done: ({ desk, before }) => typeof before === "number" && running(desk) > before },
    ],
    end: "You have an output that sends a universe, and a pad that runs an FX.", next: ["fixtures", "idea", "songs"],
  },
  {
    id: "songs", name: "Program a song", text: "FX that follow the phases of your song.", gives: "An FX in your song",
    steps: [
      open("timeline", "Open the Song layout."),
      { say: "Click Add songs.", at: [{ widget: "songs", role: "button", name: "Add songs" }], done: ({ desk, shows }) => shows({ widget: "songs", role: "button", name: "Select files…" }) || songOf(desk).list().length > 0 },
      { say: "Select your song files.", at: [{ widget: "songs", role: "button", name: "Select files…" }, { widget: "songs", role: "button", name: "Add songs" }], keep: true, done: ({ desk }) => songOf(desk).list().length > 0 },
      { say: "Click a song to open it.", at: [{ widget: "songs", role: "button", name: /^(?!Add songs|Select |Collapse )/ }], none: "The show has no song yet. Add songs first, or skip this step.", done: ({ desk }) => songOf(desk).open() !== undefined },
      { say: "Open the Library on the left.", at: [{ strip: "things" }], done: ({ desk }) => desk.isOpen("things") },
      { say: sayRow, none: sayRow, at: [LIBRARY_FX], to: (desk) => (songOf(desk).open() && !songOf(desk).reads() ? [{ widget: "phases", role: "option", name: rowOf(desk) }] : []), keep: true, done: ({ desk }) => songOf(desk).open() !== undefined && rowsOf(desk).some((row) => songOf(desk).stacksOf(row, false).length > 0) },
    ],
    end: "When you play the song, the FX runs in the part where you put it. Fixtures that you patch later also run this FX.", next: ["fixtures", "fx", "devices"],
  },
  {
    id: "room", name: "Aim a moving head", text: "Point the beam at a place that you click, and use that position in your cues.", gives: "A position palette",
    steps: [
      { ...open("library", "Open the layout with the fixture library, to patch a moving head."), done: ({ desk }) => hasHead(desk) || desk.isOpen("library") },
      { say: "Select Moving head to show only moving heads.", at: [HEADS, KIND], done: ({ desk, shows }) => hasHead(desk) || shows({ ...HEADS, on: true }) || shows({ ...KIND, name: /Moving head$/ }) },
      { say: "Select the manufacturer of your moving head.", at: [{ widget: "library", role: "button", name: /^Clay Paky/ }, MAKER], done: ({ desk, shows }) => hasHead(desk) || shows(TYPE) },
      { say: "Select the fixture type of your moving head.", at: [TYPE], done: ({ desk }) => hasHead(desk) || desk.picked() !== undefined },
      { say: "Click Add. The desk patches the moving head at the next free address.", at: [{ widget: "library", action: "Add" }], keep: true, done: ({ desk }) => hasHead(desk) },
      open("selection", "Open the Programmer layout to turn on the moving head."),
      SET_INTENSITY,
      SET_UP_COLOURS,
      PRESS_COLOUR,
      open("stage", "Open the Stage layout."),
      { say: "Click Add to the stage. The desk hangs the moving head on the truss.", at: [{ widget: "stageDetails", role: "button", name: "Add to the stage" }, { widget: "stageFixtures", role: "button", name: "Add all to the stage" }], none: NO_HEAD, keep: true, done: ({ desk }) => hasHead(desk, true) },
      { say: (desk) => (hasHead(desk, true) ? "Select your moving head. Then click the stage floor, and the moving head aims at that point." : NO_HEAD), at: [FLOOR], before: (desk) => desk.part(createStage).aimed(), done: ({ desk, before }) => { const now = desk.part(createStage).aimed(); return now !== undefined && now !== before; } },
      { say: "Click Store next to Position. The desk stores a position palette.", at: [{ widget: "palettes", role: "button", name: "Store Position" }], ...oneMore((desk) => coloursOf(desk).of("Position").length) },
    ],
    end: "Your moving head is on the stage, and you can use its position in any cue.", next: ["fixtures", "idea", "songs"],
  },
  {
    id: "fx", name: "Build your own FX", text: "Combine scripts and shapes in layers.", gives: "A stored FX",
    steps: [
      open("fxLibrary", "Open the FX layout."),
      { say: "Select a script. It becomes the first layer of your FX.", at: [{ widget: "fxLibrary", role: "button", name: /^Digital rain/i }, { widget: "fxLibrary", role: "button" }], before: (desk) => fxOf(desk).fx(), done: ({ desk, before }) => fxOf(desk).fx() !== before },
      { say: "Point at a shape, and click its + to add it as a second layer on top.", at: [{ widget: "fxLibrary", role: "button", name: "Add Rainbow as a layer" }, { widget: "fxLibrary", within: "Shapes", role: "button", name: /^Add .* as a layer$/ }], none: "The FX library shows no shapes. Delete the text in its search, and select All.", start: (desk) => fxOf(desk).setSearch(NO_SEARCH), keep: true, done: ({ desk }) => layersOf(desk).slice(1).some(isShapeLayer) },
      { say: "Select how this layer mixes with the layer below it, for example Mask.", at: [{ widget: "fxLayers", role: "combobox", name: /^Mix/ }], word: "Select", none: (desk) => (layersOf(desk).length > 1 ? "A movement has no mix. You can skip this step." : "Your FX has only 1 layer. Add a second layer first, or skip this step."), before: joinsOf, done: ({ desk, before }) => before instanceof Map && layersOf(desk).some(({ key, join }) => before.has(key) && before.get(key) !== join) },
      { say: "Click Store. Then type a name for your FX.", at: [{ widget: "fxLibrary", action: "Store" }], ...oneMore((desk) => fxOf(desk).stored().length) },
    ],
    end: "Your own FX is in the FX library. To get a button that plays it, click Play live and then Record.", next: ["idea", "songs", "fixtures"],
  },
  {
    id: "file", name: "Open a show or import a patch", text: "Get your patch into the desk, and add buttons for your fixtures.", gives: "A page of buttons",
    steps: [
      { say: "Click File at the top.", at: [{ file: "File" }], done: ({ desk, shows }) => shows({ file: "Import a patch from a CSV file…" }) || hasFixtures(desk) },
      { say: "Click Open the Garage example, and give its file a name. You can also import a patch from a CSV file.", at: [{ file: "Open the Garage example…" }, { file: "Import a patch from a CSV file…" }, { file: "File" }], leaves: true, done: ({ desk }) => hasFixtures(desk) || stacksOf(desk).length > 0 },
      open("page", "Open the layout with the page."),
      { say: (desk) => (hasFixtures(desk) ? "Click Fill the page. The desk creates buttons for your fixtures." : NO_FIXTURE), at: [{ widget: "page", role: "button", name: "Fill the page" }, { widget: "page", action: "Fill the page" }], none: NO_FIXTURE, keep: true, done: ({ desk }) => stacksOf(desk).length > 0 },
      { say: "Click a button to play it. Click it again to stop it.", at: [BUTTON], none: "The page has no buttons yet. Click Fill the page first, or skip this step.", done: ({ desk }) => running(desk) > 0 },
    ],
    end: "Your fixtures are patched, and they are ready to play.", next: ["songs", "devices", "fx"],
  },
];
