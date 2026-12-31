// The ways to start from an empty show. Only data and questions to the store: Tour.jsx shows them. A new way is 1 entry in WAYS, and a new step is 1 line.
// A step is { say: 1 sentence, at: 1 place, or 2 for a drag, mark: the word at each place, part: the part of the place, from 0 to 1, done: () => he did it, widget: where it is, keep: when this is undone, the tour goes back to it }.
// A place is a widget and a thing in it, so a step also finds its control after he moved the widget.
import { p } from "./song-store.js";
import { holding, onScreen, running, s, show, whom } from "./store.js";

const all = (sel, text) => [...document.querySelectorAll(sel)].filter((e) => !text || (typeof text === "string" ? e.textContent.trim().startsWith(text) : text.test(e.textContent)));
/** A thing in a widget: the first element with this selector, and with this text. */
const inside = (widget, sel, text) => () => all(`[data-widget="${widget}"] ${sel}`, text)[0];
const action = (name) => () => all(".b-act button", name)[0];
/** The button of the dock that opens the first layout with this widget. */
const layoutWith = (widget) => () => { const name = s.layouts.find((l) => l.widgets.some((x) => x.widget === widget))?.name; return all(".b-layouts button").find((b) => b.querySelector("b")?.textContent === name); };
const open = (widget, say) => ({ say, at: [layoutWith(widget)], mark: ["Press"], done: () => onScreen(widget) });
/** A palette with this name, in Palettes. */
const palette = (name) => inside("palettes", ".b-pal", name), count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const has = { fixtures: () => show.fixtures.length > 0, group: () => show.groups.length > 0, button: () => Object.values(show.pages[s.page].cells).some((c) => c.stack), values: () => holding().length > 0, selected: () => whom().length > 0 };

export const WAYS = [
  { id: "fixtures", name: "I have fixtures", text: "Patch a fixture from the library, and set its intensity and colour.", gives: "A lamp lights up", steps: [
    open("library", "Open the screen with the fixture library."),
    { say: "Press the type of your fixture in the list. The search above it finds each type.", widget: "library", at: [() => inside("library", ".b-type", /\b(par|wash|spot)\b/i)() ?? inside("library", ".b-type")()], mark: ["Press"], done: () => !!s.type || has.fixtures() },
    { say: "Press Add. The fixture gets the next free address.", widget: "map", at: [action("Add")], mark: ["Press"], keep: true, done: has.fixtures },
    open("palettes", "Open the Programmer. Here you set the values of fixtures."),
    { say: "Press the card of the group All to select your fixtures.", widget: "selection", at: [inside("selection", ".b-card", "All")], mark: ["Press"], done: has.selected },
    { say: "Press a colour. The light of the fixture comes on.", widget: "palettes", at: [palette("Cyan")], mark: ["Press"], done: has.values }],
    end: () => `You have ${count(show.fixtures.length, "fixture")} in the patch, with an intensity and a colour. No output sends DMX yet.`, next: ["devices", "idea", "room"] },
  { id: "idea", name: "I have an idea", text: "Program a look for lamps that you do not have yet.", gives: "A button that plays", steps: [
    open("selection", "Open the Programmer."),
    { say: "Press New group. A group without fixtures keeps values for the fixtures that come later.", widget: "selection", at: [inside("selection", ".b-more")], mark: ["Press"], keep: true, done: has.group },
    { say: "Type a name, for example Movers, and press Enter.", widget: "selection", at: [() => inside("selection", ".b-card input")() ?? inside("selection", ".b-card[aria-pressed='true']")()], mark: ["Type"], done: () => !inside("selection", ".b-card input")() },
    { say: "Press a colour for the group.", widget: "palettes", at: [palette("Violet")], mark: ["Press"], done: () => has.values() || has.button() },
    { say: "Press Record. It stores the values in a cue.", widget: "selection", at: [action("Record")], mark: ["Press"], done: () => !!s.record || has.button() },
    { say: "Press a free cell of the page. The new button plays at once.", widget: "selection", at: [() => (s.record ? document.querySelector("[data-cell]") : action("Record")())], mark: ["Press"], keep: true, done: has.button },
    open("running", "Open the screen with the page, to play your buttons.")],
    end: () => `You have ${count(show.groups.length, "group")}, 1 cue stack and a button that plays it. The fixtures can come later.`, next: ["fixtures", "songs", "fx"] },
  { id: "devices", name: "I have new devices", text: "Add a MIDI controller, give a function to a pad, and connect an LED controller.", gives: "A pad that works", steps: [
    open("inputs", "Open the screen for inputs and outputs."),
    { say: "The desk found this controller. Press Add.", widget: "inputs", at: [inside("inputs", ".b-net-row > button")], mark: ["Press"], keep: true, done: () => show.inputs.length > 0 },
    { say: "The desk took the profile that fits. Press it to see the others.", widget: "device", at: [inside("device", ".b-profile button")], mark: ["Press"], done: () => !!inside("device", ".b-profile [aria-expanded='true']")() || onScreen("controller") },
    { say: "Press Map controls. It shows the controller and the Library.", widget: "inputs", at: [action("Map controls")], mark: ["Press"], done: () => (onScreen("controller") && onScreen("things")) || Object.keys(show.learn).length > 0 },
    { say: "Drag a colour from the Library to a pad.", widget: "controller", at: [inside("things", '[data-thing^="palette"]'), () => inside("controller", '[data-control="pad 27"]')() ?? inside("controller", "[data-control]")()], mark: ["Drag this", "to here"], keep: true, done: () => Object.keys(show.learn).length > 0 },
    { say: "Press this pad, here or on the real controller.", widget: "controller", at: [inside("controller", "[data-job]")], mark: ["Press"], done: () => running().length > 0 },
    { say: "The desk found this device on the network. Press Add.", widget: "connections", at: [inside("connections", ".b-net-row > button")], mark: ["Press"], keep: true, done: () => show.outputs.length > 1 },
    { say: "Drag from the point of universe 1 to the new output.", widget: "connections", at: [inside("connections", '[data-port="1"]'), () => all('[data-widget="connections"] [data-out]').at(-1)], mark: ["Drag this", "to here"], keep: true, done: () => show.outputs.some((o) => o.unis.length) }],
    end: () => `You have ${count(show.outputs.filter((o) => o.unis.length).length, "output")} with a universe, and a pad that starts a cue stack.`, next: ["fixtures", "idea", "songs"] },
  { id: "songs", name: "I have songs", text: "Assign cue stacks to the parts of a song.", gives: "A phase with a cue stack", steps: [
    open("timeline", "Open the screen for songs."),
    { say: "Press Add songs for your own files, or use 3 example songs.", widget: "songs", at: [() => inside("songs", "[data-examples]")() ?? inside("songs", ".b-head-tools button")()], mark: ["Press"], done: () => p.open !== "none" },
    { say: "Open the Library at the left side.", widget: "phases", at: [() => all(".b-strip button", /Library$/)[0]], mark: ["Press"], done: () => onScreen("things") },
    { say: "Drag a colour from the Library to the phase Drop. It plays in each drop.", widget: "phases", at: [inside("things", '[data-thing^="palette"]'), inside("phases", '[data-row-label="Drop"]')], mark: ["Drag this", "to here"], keep: true, done: () => Object.values(show.songs.all).some((l) => l.length) || Object.values(show.songs.by).some((x) => x.of || x.cues?.length) },
    { say: "Press on the waveform below a drop. The playhead goes there.", widget: "timeline", at: [() => all('[data-widget="timeline"] [data-phase="Drop"]')[0]?.closest(".b-tl-area")?.querySelector("canvas")], part: () => dropPart(), mark: ["Press"], done: () => inDrop() },
    { say: "Press Play. The mockup plays no sound, but the cue stacks follow the song.", widget: "timeline", at: [() => all('[data-widget="timeline"] button', /Play/)[0]], mark: ["Press"], done: () => p.playing }],
    end: () => "You have a song with a cue stack in its drops. The fixtures can come later: now the group All stands for them.", next: ["fixtures", "fx", "devices"] },
  { id: "room", name: "I have a room", text: "Point the heads at a place on the stage, also with no fixtures yet.", gives: "A beam that points at a place", steps: [
    open("stage", "Open the screen with the stage."),
    { say: "In Palettes, press Colour and then a colour, so that you see the beams.", widget: "palettes", at: [() => (whom().length ? palette("Cyan")() ?? inside("palettes", ".b-choice button", "Colour")() : inside("palettes", ".b-small", "Select All")())], mark: ["Press"], done: () => has.values() },
    { say: "Press on the floor of the stage. All heads point there.", widget: "stage", at: [inside("stage", ".b-room canvas")], part: () => [0.62, 0.8, 0.02, 0.03], mark: ["Press"], keep: true, done: () => Object.values(s.hand).some((v) => v.P !== undefined) },
    { say: "Press Fan, to give each head a place of its own.", widget: "stage", at: [action("Fan")], mark: ["Press"], done: () => all('.b-act button[aria-pressed="true"], .b-act [data-state="on"]', "Fan").length > 0 },
    { say: "Drag a line on the floor. The heads look along it.", widget: "stage", at: [inside("stage", ".b-room canvas"), inside("stage", ".b-room canvas")], part: (i) => [i ? 0.7 : 0.3, 0.8, 0.02, 0.03], mark: ["Drag from here", "to here"], done: (from) => JSON.stringify(s.hand) !== from.hand },
    { say: "Press Store, to keep this position as a palette.", widget: "stageDetails", at: [() => all('[data-widget="stageDetails"] .b-marks .b-small', "Store")[0] ?? action("Record")()], mark: ["Press"], done: () => show.palettes.some((x) => x.kind === "Position") }],
    end: () => "You have a position that keeps its place in the room. Each cue and each button can use it.", next: ["fixtures", "idea", "songs"] },
  { id: "fx", name: "I want to try FX", text: "See the scripts and shapes move, change them, and store your own FX.", gives: "An FX of your own", steps: [
    open("fxLibrary", "Open the screen for FX."),
    { say: "Press a script. The preview shows it on your lights, or on an example.", widget: "fxLibrary", at: [inside("fxLibrary", '[data-pattern="audiodigitalrain"]')], mark: ["Press"], done: (from) => s.fx.layers.some((x) => x.script !== from.script) },
    { say: "Press the + of a shape. It becomes a second layer on top.", widget: "fxLibrary", at: [inside("fxLibrary", '[data-pattern="Colour/Rainbow"] .f-plus')], mark: ["Press"], done: () => s.fx.layers.length > 1 },
    { say: "Set how this layer mixes with the one below it, for example Mask.", widget: "fxLayers", at: [inside("fxLayers", "[data-layer] select")], mark: ["Select"], done: () => s.fx.layers.slice(1).some((x) => x.layer !== "Add") },
    { say: "Press Store, and type a name.", widget: "fxPreview", at: [action("Store")], mark: ["Press"], keep: true, done: () => show.fx.length > 0 }],
    end: () => `You have ${count(show.fx.length, "FX")} of your own. It is in the Library, for a button, a cue, a phase of a song or a pad.`, next: ["idea", "songs", "fixtures"] },
  { id: "file", name: "I have a file", text: "Open a show, or import a patch from a CSV file.", gives: "A page full of buttons", steps: [
    { say: "Press File at the top.", at: [() => all(".b-menu-file > button", "File")[0]], mark: ["Press"], done: () => s.menu === "file" || has.fixtures() },
    { say: "Press Open the Garage example. A CSV file with your own patch also works.", at: [() => all(".b-menu-file .b-over button", "Open the Garage")[0] ?? all(".b-menu-file > button", "File")[0]], mark: ["Press"], keep: true, done: has.fixtures },
    open("page", "Open the screen with the page."),
    { say: "Press Fill the page. It makes buttons for your fixtures.", widget: "page", at: [() => all('[data-widget="page"] .b-first')[0] ?? action("Fill the page")()], mark: ["Press"], keep: true, done: has.button },
    { say: "Press a button. It plays until you press it again.", widget: "page", at: [() => all('[data-widget="page"] .b-cell', "Rainbow")[0] ?? all('[data-widget="page"] .b-cell').find((c) => c.textContent.trim())], mark: ["Press"], done: () => running().length > 0 }],
    end: () => `You have ${count(show.fixtures.length, "fixture")} and a page of ${Object.keys(show.pages[s.page].cells).length} buttons.`, next: ["songs", "devices", "fx"] },
];
export const wayOf = (id) => WAYS.find((w) => w.id === id);
/** The part of the waveform with the first drop: [x, y, width, height] from 0 to 1. */
function dropPart() { const box = all('[data-widget="timeline"] [data-phase="Drop"]')[0], area = box?.closest(".b-tl-area"); if (!area) return null; const a = area.getBoundingClientRect(), b = box.getBoundingClientRect(); return [(b.left - a.left + b.width * 0.35) / a.width, 0.45, Math.min(0.06, (b.width * 0.3) / a.width), 0.18]; }
function inDrop() { const now = document.querySelector(".b-phase-now b")?.textContent ?? ""; return now.startsWith("Drop"); }
