// The ways to start with a new show, as data. A new way is 1 entry, and a new step is 1 line. A step names a widget and its action, or a thing in a widget, so it also finds a control that the operator moved to another place.
import { createMemo } from "solid-js";
import type { Engine } from "../engine";
import type { MappingAction } from "../engine-api";
import type { Fabric } from "../fabric/store";
import { createSongDesk } from "../fabric/song";
import { createAutoDj } from "../fabric/today-auto-dj";
import { createCues, createPalettes, createProgrammerRows } from "../fabric/today-cues";
import { fileOf, isShapeLayer, type Layer } from "../fabric/fx";
import { isHead, isSame, missingToAim, PANEL } from "../fabric/library";
import { createFx, NO_SEARCH } from "../fabric/today-fx";
import { createShow, type Cell } from "../fabric/today-show";
import { createStage } from "../fabric/today-stage";
import { createHeld } from "../fabric/today-values";
import type { Missing, Place, Step, Way } from "../fabric/guide";
import { createEngineDesk } from "../fabric/engine";
import { universesText, type TypeName } from "../fabric/things";
import { WHOLE, type PhaseRow } from "../fabric/today-song";

const open = (widget: string, say: string): Step => ({ say, at: [{ opens: widget }], done: ({ desk }) => desk.isOpen(widget) });
const stacksOf = (desk: Fabric) => desk.part(createShow).stacks();
const coloursOf = (desk: Fabric) => desk.part(createPalettes);
const dimmedOf = (engine: Engine) => createHeld(engine, ({ intensity }) => intensity !== null);
const colourNow = (desk: Fabric) => JSON.stringify(coloursOf(desk).colourNow());
const fxOf = (desk: Fabric) => desk.part(createFx);
const songOf = (desk: Fabric) => desk.part(createSongDesk);
const autoOf = (desk: Fabric) => desk.part(createAutoDj);
const running = (desk: Fabric) => stacksOf(desk).filter(({ id }) => desk.part(createShow).runsOf(id) !== undefined).length;
/** The cue stacks that control something. A click on a free cell without Record makes an empty one. */
const filled = (desk: Fabric) => stacksOf(desk).filter(({ id }) => desk.part(createShow).controlledBy(id, 1).names !== "").length;
/** He made 1 more of them in this step. */
const oneMore = (count: (desk: Fabric) => number): Pick<Step, "before" | "done" | "keep"> => ({ keep: true, before: count, done: ({ desk, before }) => count(desk) > (typeof before === "number" ? before : 0) });
const hasFixtures = (desk: Fabric) => desk.all("Fixture").length > 0;
/** Each fixture type. The pixel panel is the first row of the list, before the makers. */
const TYPE: Place = { widget: "library", role: "option", name: /^(?!Pixel panel)/ };
/** The first maker. The other buttons of the library are New type and the letters. */
const MAKER: Place = { widget: "library", role: "button", name: /^(?!New type$|.$)/ };
const BUTTON: Place = { widget: "page", role: "option", name: /^(?!Free cell)/ };
const controller = ({ io }: Fabric) => io.inputs().find(({ id }) => id === "controller");
/** Which Add he clicks, because Connections has Add buttons too. When 2 lines of Found can be his controller, a press on a pad shows which one it is. */
const addNow = ({ io }: Fabric): { say: string; at: readonly Place[] } => {
  const found = io.foundControllers();
  const add = (name: string | RegExp): readonly Place[] => [{ widget: "inputs", role: "button", name }];
  if (!found.some(({ alike }) => alike)) return { say: found.length === 0 ? "Connect a MIDI controller, for example an APC mini mk2." : "Click Add next to your MIDI controller, in Inputs.", at: add(/^Add /) };
  const pressed = found.find((each) => each.pressed);
  return pressed ? { say: "In Inputs, click Add on the line that shows Pressed last.", at: add(`Add ${pressed.name}`) } : { say: "Press a pad on your MIDI controller. Its line in Inputs then shows Pressed last.", at: [] };
};
const ADD_CONTROLLER: Step = { say: (desk) => addNow(desk).say, at: (desk) => addNow(desk).at, none: (desk) => addNow(desk).say, keep: true, done: ({ desk }) => controller(desk) !== undefined };
const MAP_CONTROLS: Step = { say: "Click Map controls.", at: [{ widget: "inputs", action: "Map controls" }], done: ({ desk }) => desk.isOpen("controller") && desk.isOpen("things") };
/** The rows of Phases that the open song has. */
const rowsOf = (desk: Fabric): PhaseRow[] => [...songOf(desk).phases().map(({ label }) => label), WHOLE];
/** The row of Phases for the FX: Drop, else the first phase that the open song has, else Full song. */
const rowOf = (desk: Fabric) => { const [first = WHOLE, ...more] = rowsOf(desk); return more.includes("Drop") ? "Drop" : first; };
/** What he can do with the open song, and why the FX does not go to a Drop phase. */
const sayRow = (desk: Fabric) => {
  const [song, row] = [songOf(desk), rowOf(desk)];
  if (!song.open()) return "Open a song first, or skip this step.";
  if (song.reads()) return "Wait until the Timeline shows the song.";
  if (row === "Drop") return "Drag an FX from the Library onto the Drop phase.";
  if (row !== WHOLE) return `Drag an FX from the Library onto the ${row} phase.`;
  return `Drag an FX from the Library onto ${WHOLE}.`;
};
const CLAY_PAKY: Place = { widget: "library", role: "button", name: /^Clay Paky/ };
const HEADS: Place = { widget: "library", role: "radio", name: "Moving head" };
/** In a small window the kinds are in a list. Its name ends with the selected kind. */
const KIND: Place = { widget: "library", role: "combobox", name: /^Kind/ };
const nameOfType = ({ maker, model }: TypeName) => `${maker} ${model}`;
const headTypes = (_: Engine, desk: Fabric) => createMemo<ReadonlySet<string>>(() => new Set(desk.types().filter(isHead).map(nameOfType)));
/** Whether a moving head that he can aim is in the patch, and with a place on the stage too. */
const hasHead = (desk: Fabric, isPlaced = false) => desk.part(createStage).room().places.some(({ fixture, sort, own }) => {
  const type = sort === "Head" && (own || !isPlaced) ? desk.get({ kind: "Fixture", id: fixture })?.type : undefined;
  return type !== undefined && desk.part(headTypes)().has(nameOfType(type));
});
/** The moving head that he selected in the library, and why he cannot aim it. The mode says it, or the engine after Add. */
const pickedHead = (desk: Fabric) => {
  const now = desk.picked();
  if (now === undefined || now === "panel" || !isHead(now.type)) return undefined;
  const mode = desk.modes(now.type)?.find(({ name }) => name === now.type.modes[now.mode]?.name);
  if (mode === undefined) return undefined;
  const { model } = now.type;
  const missing = missingToAim(mode);
  if (missing) return { why: `${model} has no ${missing} in this mode, so you cannot aim it on the Stage screen.` };
  const isNoHead = desk.all("Fixture").some(({ id, type }) => isSame(type, now.type) && desk.part(createStage).room().places.some(({ fixture, sort }) => fixture === id && sort !== "Head"));
  return { why: isNoHead ? `You cannot aim ${model} on the Stage screen.` : undefined };
};
/** The step ends with a moving head that he can aim, and not with the type of the guide before. */
const SELECT_HEAD: Step = {
  say: (desk) => { const why = pickedHead(desk)?.why; return why ? `${why} Select another moving head, for example Clay Paky Sharpy.` : "Select the fixture type of your moving head."; },
  at: (desk) => (pickedHead(desk)?.why ? [{ widget: "library", role: "option", name: "Clay Paky Sharpy" }, CLAY_PAKY, MAKER] : [TYPE]),
  none: "Select the manufacturer of your moving head.",
  done: ({ desk }) => { const head = pickedHead(desk); return hasHead(desk) || (head !== undefined && head.why === undefined); },
};
const layersOf = (desk: Fabric) => fxOf(desk).fx().layers;
const joinsOf = (desk: Fabric) => new Map(layersOf(desk).map(({ key, join }) => [key, join]));
/** Whether the desk searched the network in this window. */
const searched = ({ picture }: Engine) => createMemo<boolean>((was) => was || picture()?.searching === true, false);
/** What he does now to get an output: what it says, and its control. */
const deviceNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  const { io } = desk;
  const hasSearched = desk.part(searched)();
  if (io.chosen().is === "new") return { say: "Type the IP address of your LED controller, and press Enter.", at: [{ widget: "ioDetails", role: "textbox", name: "IP address" }] };
  if (io.isSearching()) return { say: "The desk searches the network for devices.", at: [] };
  if (io.found().length > 0) return { say: "Click Add next to your LED controller, in Connections.", at: [{ widget: "connections", role: "button", name: /^Add \d/ }] };
  if (!hasSearched) return { say: "Connect an LED controller, and then click Search again.", at: [{ widget: "connections", role: "button", name: "Search again" }] };
  return { say: "The search found no devices. Click Add network output, to type the IP address of your LED controller.", at: [{ widget: "connections", action: "Add network output" }] };
};
/** The universe that he connects: one with LED pixel fixtures only for an LED controller, else universe 1. */
const universeToSend = (desk: Fabric) => (desk.io.outputs().at(-1)?.network?.type === "DDP" ? desk.io.ledUniverse() : 1);
const connectorOf = (desk: Fabric): readonly Place[] => {
  const universe = universeToSend(desk);
  return universe === undefined ? [] : [{ widget: "connections", role: "button", name: `Connect universe ${universe}` }];
};
const sayConnect = (desk: Fabric) => {
  if (desk.io.outputs().length === 0) return "There is no output yet. Add a device first, or skip this step.";
  const universe = universeToSend(desk);
  return universe === undefined ? "Patch an LED pixel fixture first, for example Generic RGB, or select a DMX node." : `Drag from the connector of universe ${universe} to the output.`;
};
const isReleased = (desk: Fabric) => desk.part(createProgrammerRows).rows().length === 0;
/** The values of the Programmer override each cue stack, so he releases them before he plays one. */
const RELEASE_NOW = { say: "Click Release at the bottom, because the values of the Programmer override the cue stacks.", at: [{ dock: "release" }] } as const;
const RELEASE: Step = { ...RELEASE_NOW, done: ({ desk }) => isReleased(desk) };
/** What he does now so that a rule selects the cue stack: what it says, and its control. */
const ruleNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  const [auto, song] = [autoOf(desk), songOf(desk)];
  const [byHand] = desk.part(createShow).running();
  if (byHand) return { say: `Click Stop ${desk.part(createShow).stackOf(byHand.id)?.name}, because a cue stack that you started overrides the rules.`, at: [{ widget: "autoSong", role: "button", name: /^Stop / }] };
  const plan = auto.shown();
  if (!plan || plan.pieces.length === 0) return { say: "Wait until the desk shows the phases of the song.", at: [] };
  const comes = plan.pieces.some(({ rule, end_bar }) => rule !== null && end_bar > auto.bar());
  if (comes && plan.note !== "OwnShow") {
    if (!auto.playing() || song.other()) return { say: "Click Play.", at: [{ widget: "autoSong", role: "button", name: "Play this song" }, { widget: "autoSong", role: "button", name: /Play$/ }] };
    const soon = auto.rules().map(auto.stateOf).find(({ is }) => is === "soon");
    return { say: soon ? `The song plays. ${soon.text}, the desk plays the cue stack of your rule.` : "The song plays. Wait for the phase of your rule.", at: [] };
  }
  const fits = [...auto.plans().values()].some(({ note, pieces }) => note !== "OwnShow" && pieces.some(({ rule }) => rule !== null));
  const why = plan.note === "OwnShow" ? "This song has its own cues, so the rules do not play in it." : "No rule plays in this song from here.";
  return fits ? { say: `Click Next song. ${why}`, at: [{ widget: "autoSong", action: "Next song" }] } : { say: `${why} Add another song on the Song screen, or skip this step.`, at: [] };
};
/** The cue stacks that a control of the controller starts. */
const padStacks = (desk: Fabric) => desk.io.mappings().flatMap(({ action }) => (typeof action === "object" && "Stack" in action ? [action.Stack.stack] : []));
/** The controls that start a cue stack, each with its cue stack. */
const padMaps = (desk: Fabric) => JSON.stringify(desk.io.mappings().flatMap(({ control, shift, action }) => (typeof action === "object" && "Stack" in action ? [[control, shift, action.Stack.stack]] : [])));
/** A pad with no mapping, else the first control. */
const freePad = (desk: Fabric): readonly Place[] => {
  const free = desk.io.controls().find(({ kind, name }) => kind === "Pad" && !desk.io.mappings().some(({ control }) => control === name));
  return [...(free ? [{ widget: "controller", role: "option" as const, name: free.name }] : []), { widget: "controller", role: "option" }];
};
/** The buttons of cue stacks on the page that shows. The pads of a controller play them. */
const buttonsHere = (desk: Fabric) => desk.part(createShow).here().filter((cell): cell is Cell & { stack: number } => cell.stack !== undefined && cell.playback === "Button");
const isPlaying = (desk: Fabric, { stack }: { stack: number }) => desk.part(createShow).runsOf(stack) !== undefined;
/** The pad that plays this cue stack now. The engine says it, so the mapping of a pad counts. */
const padOf = (desk: Fabric, stack: number) => desk.io.controls().find((control) => control.kind === "Pad" && desk.io.stackOf(control, false) === stack);
/** The buttons of the page that a pad plays. */
const onPads = (desk: Fabric) => buttonsHere(desk).filter(({ stack }) => padOf(desk, stack));
const sayPad = (desk: Fabric, { stack }: { stack: number }) => { const place = padOf(desk, stack)?.place; return `the pad of ${desk.part(createShow).stackOf(stack)?.name}${place ? ` (row ${place[1]}, pad ${place[0]})` : ""}`; };
const noPad = (desk: Fabric) => (controller(desk) ? "No pad plays a button of this page. Skip this step." : NO_CONTROLLER);
const heard = (desk: Fabric) => desk.io.lastHeard();
const heardControl = (desk: Fabric) => desk.io.controls().find(({ name }) => name === heard(desk)?.control);
/** He pressed a pad of his controller in this step, and one of these buttons plays. */
const padPlays = (desk: Fabric, before: unknown, buttons: readonly { stack: number }[]) => heard(desk) !== before && heardControl(desk)?.kind === "Pad" && buttons.some((button) => isPlaying(desk, button));
/** He pressed a control that has one of these cue stacks in this step. The press can start it or stop it. */
const pressedOne = (desk: Fabric, before: unknown, stacks: readonly number[]) => { const control = heardControl(desk); const stack = control && desk.io.stackOf(control, false); return heard(desk) !== before && stack !== undefined && stacks.includes(stack); };
/** A thing that starts and then ends in this step. `starts`: how it has to start, after the message of the controller at the start of the step. */
const onAndOff = (isOn: (desk: Fabric) => boolean, starts: (desk: Fabric, before: unknown) => boolean = () => true): Pick<Step, "before" | "done"> => ({
  before: (desk) => ({ heard: heard(desk), was: new Set<true>() }),
  done: ({ desk, before }) => { const at = before as { heard: unknown; was: Set<true> } | undefined; if (!at) return false; if (isOn(desk) && starts(desk, at.heard)) at.was.add(true); return at.was.has(true) && !isOn(desk); },
});
const padNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  if (buttonsHere(desk).length === 0) return { say: "Click Fill the page.", at: [{ widget: "page", role: "button", name: "Fill the page" }, { widget: "page", action: "Fill the page" }] };
  if (!isReleased(desk)) return RELEASE_NOW;
  const [button] = onPads(desk);
  return { say: button ? `The pads play the buttons at the same positions on the page. Press ${sayPad(desk, button)}.` : noPad(desk), at: [] };
};
/** He is on the Show screen. The button that plays can have the name of a palette, so the words say that it is on the page. */
const stopNow = (desk: Fabric) => { const button = buttonsHere(desk).filter((each) => isPlaying(desk, each)).at(-1); return button ? `On the page, click the button ${desk.part(createShow).stackOf(button.stack)?.name} to stop it.` : NO_BUTTON_PLAYS; };
const flashes = (desk: Fabric) => onPads(desk).filter(({ press }) => press === "Flash");
const flashNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  const [[button], [other]] = [flashes(desk), onPads(desk)];
  if (button) return { say: `Hold ${sayPad(desk, button)}, and then release it. It plays only while you hold it.`, at: [] };
  return other
    ? { say: `Right-click a button that a pad plays, for example ${desk.part(createShow).stackOf(other.stack)?.name}. Then set Press to Flash in Button settings.`, at: [{ widget: "button", role: "combobox", name: /^Press/ }] }
    : { say: noPad(desk), at: [] };
};
const groupWith = (desk: Fabric) => desk.all("Group").find(({ id }) => desk.fixturesOf(id).length > 0);
const hasGroup = (desk: Fabric) => groupWith(desk) !== undefined;
/** The name that a guide proposes for a new group: no group has it. */
const freeName = (desk: Fabric, name = "Movers", at = 1): string => { const next = at === 1 ? name : `${name} ${at}`; return desk.all("Group").some((group) => group.name.toLowerCase() === next.toLowerCase()) ? freeName(desk, name, at + 1) : next; };
const sayName = (desk: Fabric) => `Type a name, for example ${freeName(desk)}, and press Enter.`;
/** What he does now to have a group with a fixture. */
const groupNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  if (!desk.isOpen("selection")) return { say: "A group master needs a group. Open the Programmer screen.", at: [{ opens: "selection" }] };
  if (desk.naming()?.kind === "Group") return { say: sayName(desk), at: [{ widget: "selection", role: "textbox", name: "Name of the group" }] };
  if (desk.groups.storing()) return { say: "Click New group.", at: [{ widget: "selection", role: "button", name: "New group" }] };
  if (desk.selected("Fixture").length > 0) return { say: "Click Store group.", at: [{ widget: "selection", action: "Store group" }] };
  return { say: "Click a fixture to select it, for example your moving head.", at: [{ widget: "selection", within: "Fixtures", role: "option", name: "Mover" }, { widget: "selection", within: "Fixtures", role: "option" }] };
};
const mapped = (desk: Fabric, is: (action: MappingAction) => boolean) => desk.io.mappings().find(({ action }) => action !== undefined && is(action));
/** A group master on a control, of a group with fixtures. */
const masterOn = (desk: Fabric) => mapped(desk, (action) => typeof action === "object" && "Level" in action && typeof action.Level === "object" && "GroupMaster" in action.Level && desk.all("Group").some(({ id, name }) => typeof action.Level === "object" && "GroupMaster" in action.Level && name === action.Level.GroupMaster.group && desk.fixturesOf(id).length > 0));
const isGo = (action: MappingAction) => typeof action === "object" && "Do" in action && action.Do === "Go";
const goOn = (desk: Fabric) => mapped(desk, isGo);
/** The level of the group master that is on a fader, in percent. */
const masterLevelOf = (desk: Fabric) => { const action = masterOn(desk)?.action; return typeof action === "object" && "Level" in action && typeof action.Level === "object" && "GroupMaster" in action.Level ? desk.part(createShow).masterOf(action.Level.GroupMaster.group) : undefined; };
const sayFader = (desk: Fabric) => { const fader = masterOn(desk)?.control; return fader ? `Move ${fader} of your controller up to the top, and then down. The group master follows it.` : "Put a group master on a fader first, or skip this step."; };
const chasesHere = (desk: Fabric) => onPads(desk).filter(({ stack }) => (desk.part(createShow).stackOf(stack)?.cues ?? 0) > 1);
const sayGo = (desk: Fabric) => {
  const [go, chases] = [goOn(desk), chasesHere(desk)];
  const [chase] = chases;
  if (!go) return "Put Go on a button of your controller first, or skip this step.";
  if (!chase) return "No pad plays a cue stack with 2 cues. Skip this step.";
  return chases.some((each) => isPlaying(desk, each)) ? `Press ${go.control}, the button with Go. The next cue starts.` : `Press ${sayPad(desk, chase)}. It has more than 1 cue.`;
};
const onSecondPage = (desk: Fabric) => desk.part(createShow).cells().some(({ page, stack }) => page > 1 && stack !== undefined);
/** The page that shows has a button, and no pad plays one. */
const hasNoPad = (desk: Fabric) => controller(desk) !== undefined && buttonsHere(desk).length > 0 && onPads(desk).length === 0;
/** The free cell of the page at the place of a pad that has no mapping, so this pad plays the button there. */
const freeCell = (desk: Fabric): readonly Place[] => {
  const pad = desk.io.controls().find(({ kind, name, place }) => kind === "Pad" && place && !desk.io.mappings().some(({ control, shift }) => control === name && !shift) && !desk.part(createShow).here().some(({ cell }) => cell[0] === place[0] && cell[1] === place[1]));
  return pad?.place ? [{ widget: "page", role: "option", name: `Free cell, column ${pad.place[0]}, row ${pad.place[1]}` }] : [];
};
const sayDrag = (desk: Fabric) => {
  if (desk.part(createShow).number() === 1) return "Click the tab of page 2.";
  return hasNoPad(desk) ? "The pad at the place of your button has its own mapping. Drag a cue stack onto the marked cell." : "Drag a cue stack from the Library onto a free cell of this page.";
};
const sayPage2 = (desk: Fabric) => {
  if (desk.part(createShow).number() !== 2) return "Press the second button at the right of the pads. It shows page 2.";
  const [button] = onPads(desk);
  return button ? `Press ${sayPad(desk, button)}.` : noPad(desk);
};
const ADD_SONGS: Step = { say: "Click Add songs.", at: [{ widget: "songs", role: "button", name: "Add songs" }], done: ({ desk, shows }) => shows({ widget: "songs", role: "button", name: "Select files…" }) || songOf(desk).list().length > 0 };
const SELECT_SONGS: Step = { say: "Select your song files.", at: [{ widget: "songs", role: "button", name: "Select files…" }, { widget: "songs", role: "button", name: "Add songs" }], keep: true, done: ({ desk }) => songOf(desk).list().length > 0 };
const SONG_ROW: Place = { widget: "songs", within: "Songs", role: "button" };
const OPEN_SONG: Step = { say: "Click a song to open it.", at: [SONG_ROW], none: "Add songs first, or skip this step.", done: ({ desk }) => songOf(desk).open() !== undefined };
const GARAGE: Step = { say: "Click File at the top, then Open the Garage example, and give its file a name.", at: [{ file: "Open the Garage example…" }, { file: "File" }], leaves: true, done: ({ desk }) => hasFixtures(desk) };
const playingNow = (desk: Fabric) => JSON.stringify(desk.part(createShow).running().map(({ id }) => id));
/** Record live stored a press in this step: he started or stopped a cue stack. Auto-DJ changes none of the cue stacks that he started. */
const RECORDED: Pick<Step, "before" | "done"> = { before: playingNow, done: ({ desk, before }) => songOf(desk).isRecording() && songOf(desk).notStored() === undefined && playingNow(desk) !== before };
/** VirtualDJ is connected, and the player of the desk plays: a press goes into the song of this player. */
const playerHasSong = (desk: Fabric) => songOf(desk).hasDecks() && songOf(desk).runs() && !songOf(desk).deckLeads();
const PAUSE = { say: "Click Pause, to stop the player of the desk. Then the desk records into the songs of VirtualDJ.", at: [{ widget: "timeline", role: "button", name: /Pause$/ }] } as const;
const STOP_PLAYER: Step = { ...PAUSE, done: ({ desk }) => !playerHasSong(desk) };
const FILL_THE_PAGE: Step = { say: "Click Fill the page.", at: [{ widget: "page", role: "button", name: "Fill the page" }, { widget: "page", action: "Fill the page" }], done: ({ desk }) => buttonsHere(desk).length > 0 };
/** What the desk recorded in the open song. */
const recordedIn = (desk: Fabric) => songOf(desk).pieces().filter(({ cue }) => cue === undefined);
const placesOfRecorded = (desk: Fabric) => JSON.stringify(recordedIn(desk).map(({ start }) => start));
const onTimeline = (desk: Fabric): readonly Place[] => {
  const [first] = recordedIn(desk);
  return first ? [{ widget: "timeline", role: "button", name: new RegExp(`^${first.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, `) }] : [];
};
const NO_RECORDING = "The open song has no recording. Skip this step.";
const firstDeckNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  if (!songOf(desk).hasDecks()) return { say: "Click Play.", at: [{ widget: "timeline", role: "button", name: "Play" }] };
  if (playerHasSong(desk)) return PAUSE;
  if (!songOf(desk).perform()) return { say: "Click PERFORM. Then the desk records into the songs of VirtualDJ.", at: [{ widget: "timeline", role: "button", name: "PERFORM" }] };
  return { say: "Play your first song in VirtualDJ. The desk records into the song of the master deck.", at: [] };
};
/** While PERFORM follows the decks, he cannot edit the song of a deck. */
const editNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  if (!songOf(desk).deckLeads()) return { say: "Click a song that has a recording.", at: [SONG_ROW] };
  return songOf(desk).perform()
    ? { say: "Click PERFORM to turn it off. Then you can edit the recording.", at: [{ widget: "timeline", role: "button", name: "PERFORM" }] }
    : { say: "Stop the decks in VirtualDJ, to edit the recording.", at: [] };
};
/** The mark on the way to store fixtures in a group that has none. */
const toStore = (desk: Fabric, group: string): readonly Place[] => {
  if (!desk.isOpen("selection")) return [{ opens: "selection" }];
  if (desk.groups.storing()) return [{ widget: "selection", within: "Groups", role: "option", name: group }];
  return desk.selected("Fixture").length > 0 ? [{ widget: "selection", action: "Store group" }] : [FIXTURES];
};
/**
 * The rule of each guide that says at its end that a lamp or a matrix shows something: what it plays has fixtures, and each universe of these fixtures has an output.
 * `stacks`: the cue stacks that it plays. `fixtures`: the fixtures that it names itself.
 */
const dark = ({ stacks = () => [], fixtures = () => [] }: { stacks?: (desk: Fabric) => readonly number[]; fixtures?: (desk: Fabric) => readonly number[] }) => (desk: Fabric): Missing | undefined => {
  const { controlledBy, cues, stackOf } = desk.part(createShow);
  const played = stacks(desk);
  const litBy = (id: number) => cues(id).flatMap((_, at) => controlledBy(id, at + 1).fixtures);
  const empty = played.find((id) => controlledBy(id, 1).noFixtures);
  if (empty !== undefined) {
    const { names } = controlledBy(empty, 1);
    return { say: `The cue stack ${stackOf(empty)?.name} lights no fixture, because there are no fixtures in ${names}: on the Programmer screen, select fixtures, click Store group, and then click the group.`, at: toStore(desk, names) };
  }
  const lit = played.map(litBy);
  // The picture does not name the fixtures of a cue that has only an FX: then each patched fixture counts.
  const unsent = desk.part(createEngineDesk).unsentOf(lit.some((each) => each.length === 0) ? undefined : new Set([...fixtures(desk), ...lit.flat()]));
  if (!unsent) return undefined;
  const { universes, noDmx } = unsent;
  const [words, first, isOne] = [universesText(universes), universes[0]!, universes.length === 1];
  const isNew = desk.io.outputs().length === 0;
  return {
    say: `${words.replace(/^u/, "U")} ${isOne ? "has" : "have"} no output, so ${noDmx}: ${isNew ? "add an output" : `connect ${isOne ? "it" : "them"} to an output`} on the I/O screen.`,
    // The marks of a drag need both ends on the screen.
    ...(!desk.isOpen("connections") ? { at: [{ opens: "connections" }] } : isNew ? { at: deviceNow(desk).at } : { at: [{ widget: "connections", role: "button", name: `Connect universe ${first}` }], to: [{ widget: "connections", role: "option", name: /^(?!Universe )/, last: true }] }),
  };
};
const onPage = (desk: Fabric) => buttonsHere(desk).map(({ stack }) => stack);
const NO_FIXTURE = "Patch a fixture first, or skip this step.";
const NO_CONTROLLER = "Add a MIDI controller first, or skip this step.";
const NO_HEAD = "Patch a moving head and add it to the stage first, or skip this step.";
const NO_BUTTON_PLAYS = "Click a button to play it, or skip this step.";
const LIBRARY_FX: Place = { widget: "things", role: "option", name: "Rainbow" };
const FLOOR: Place = { widget: "stage", role: "img", name: "3D", part: [0.6, 0.8, 0.06, 0.08] };

const isMusicLayer = (desk: Fabric, layer: Layer) => fxOf(desk).scripts().some(({ file, music }) => music && file === fileOf(layer));
const ONE_LAYER: Step = { say: "Click New, to start a new FX.", at: [{ widget: "fxLibrary", action: "New" }], done: ({ desk }) => layersOf(desk).length === 1 };
const addShape = (shape: string, layers: number, say: string): Step => ({ say, at: [{ widget: "fxLibrary", role: "button", name: `Add ${shape} as a layer` }], start: (desk) => fxOf(desk).setSearch(NO_SEARCH), keep: true, done: ({ desk }) => layersOf(desk).length >= layers });
/** The fixtures that make an LED matrix: the pixel panels, else 2 or more pixel strips. `least`: how many of them he selects for the FX. */
const matrixOf = (desk: Fabric) => {
  const { places } = desk.part(createStage).room();
  const of = (kind: "Panel" | "Strip") => places.filter(({ sort }) => sort === kind).map(({ fixture }) => fixture);
  const [panels, strips] = [of("Panel"), of("Strip")];
  return panels.length > 0 ? { fixtures: panels, least: 1 } : { fixtures: strips.length > 1 ? strips : [], least: 2 };
};
const hasMatrix = (desk: Fabric) => matrixOf(desk).fixtures.length > 0;
/** The selected fixtures, when each of them is a part of the matrix. Else none. */
const selectedOfMatrix = (desk: Fabric) => { const [{ fixtures }, selected] = [matrixOf(desk), desk.selected("Fixture")]; return selected.every(({ id }) => fixtures.includes(id)) ? selected.length : 0; };
const NO_MATRIX = "Patch a pixel panel first, or skip this step.";
const matrixNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  const { fixtures, least } = matrixOf(desk);
  const names = fixtures.map((id) => desk.get({ kind: "Fixture", id })?.name ?? "");
  const [first, last] = [names[0], names.at(-1)];
  if (first === undefined || last === undefined) return { say: NO_MATRIX, at: [] };
  const row = (name: string): readonly Place[] => [{ widget: "selection", within: "Fixtures", role: "option", name }];
  if (least === 1) return { say: `Click your pixel panel, ${first}.`, at: row(first) };
  return selectedOfMatrix(desk) === 0
    ? { say: `Click the first line of your LED matrix, ${first}.`, at: row(first) }
    : { say: `Hold Shift, and click the last line of your LED matrix, ${last}.`, at: row(last) };
};
const PICK_PANEL: Step = { say: "Select Pixel panel, the first row of the library.", at: [{ widget: "library", role: "option", name: PANEL }], none: "Set Kind to All, to see Pixel panel.", done: ({ desk }) => hasMatrix(desk) || desk.picked() === "panel" };
/** What he does now so that the desk hears the music. */
const soundNow = (desk: Fabric): { say: string; at: readonly Place[] } => {
  if (!desk.io.audio()?.chosen) return { say: "Under Audio input, select the device that receives the music, for example your microphone.", at: [{ widget: "fxSettings", role: "combobox", name: /^Device/ }] };
  const { help, says } = desk.io.sound();
  return { say: help ?? `${says}.`, at: [] };
};

const SET_UP_COLOURS: Step = { say: "Click Add 10 colours, or store your own colour.", at: [{ widget: "palettes", role: "button", name: "Add 10 colours" }], keep: true, done: ({ desk }) => coloursOf(desk).of("Colour").length > 0 };

const SET_INTENSITY: Step = { say: "Drag this fader up.", at: [{ widget: "channels", role: "slider", name: "Intensity" }, { widget: "channels", role: "slider" }], word: "Drag up", none: (desk) => (hasFixtures(desk) ? "Click the group All to select your fixture. Then drag its fader up." : NO_FIXTURE), done: ({ desk }) => { const dimmed = desk.part(dimmedOf)(); return desk.targets().some(({ kind, id }) => (kind === "Fixture" ? dimmed.fixtures.has(id) : dimmed.groups.has(desk.named([{ kind, id }])))); } };
/** The fixtures of the selection. A group of a guide before can be selected and have none. */
const selectedFixtures = (desk: Fabric) => desk.targets().flatMap(({ kind, id }) => (kind === "Fixture" ? [id] : desk.fixturesOf(id)));
const FIXTURES: Place = { widget: "selection", within: "Fixtures", role: "option" };
const SELECT_FIXTURE: Step = { say: "Click a fixture to select it.", at: [FIXTURES], none: NO_FIXTURE, done: ({ desk }) => selectedFixtures(desk).length > 0 };
const headsOf = (desk: Fabric) => desk.part(createStage).room().places.filter(({ sort }) => sort === "Head").map(({ fixture }) => fixture);
const SELECT_ITS_HEAD: Step = {
  say: "Click your moving head to select it.",
  at: (desk) => { const [head] = headsOf(desk); const name = head === undefined ? undefined : desk.get({ kind: "Fixture", id: head })?.name; return name === undefined ? [] : [{ ...FIXTURES, name }]; },
  none: "Patch a moving head first, or skip this step.", done: ({ desk }) => selectedFixtures(desk).some((id) => headsOf(desk).includes(id)),
};
/** The intensity of the fixtures that this step selects first. */
const intensityOf = (select: Step): Step => ({ ...SET_INTENSITY, first: select, done: (asks) => select.done(asks) && SET_INTENSITY.done(asks) });
/** Record stores all values of the Programmer, so values of a guide before go first. */
const CLEAR: Step = { say: "Click Release at the bottom, so that Record stores only your new values.", at: [{ dock: "release" }], done: ({ desk }) => isReleased(desk) };
const RECORD: Step = { say: "Click Record.", at: [{ widget: "selection", action: "Record" }], done: ({ desk }) => desk.recording() !== undefined };
const RECORD_FX: Step = { say: "Click Record.", at: [{ widget: "fxLibrary", action: "Record" }], done: ({ desk }) => desk.recording() !== undefined };
const PRESS_COLOUR: Step = { say: "Click a colour.", at: [{ widget: "palettes", role: "button", name: "Red" }, { widget: "palettes", role: "button", name: /^(?!All$|Colour$|Position$|Edit |Store |Add )/ }], none: "There is no colour to click. Skip this step.", before: colourNow, done: ({ desk, before }) => coloursOf(desk).off("Colour") !== undefined || colourNow(desk) !== before };

const shownStack = (desk: Fabric) => desk.part(createCues).stack();
/** Each cue stack that a cue contains, with the cue stack of that cue. */
const insides = (desk: Fabric) => desk.part(createCues).contained().flatMap(({ stack, inner }) => {
  const { stackOf } = desk.part(createShow);
  const [of, inside] = [stackOf(stack), stackOf(inner)];
  return of && inside ? [{ id: stack, name: of.name, inner: inside.name }] : [];
});
/** The cue stack that he drags onto the cue: Circle, because it only moves the heads, so it shows together with a colour. Never the one of the cue. */
const toPut = (desk: Fabric) => {
  const others = stacksOf(desk).filter(({ id }) => id !== shownStack(desk)?.id);
  return (others.find(({ name }) => name === "Circle") ?? others[0])?.name;
};
const NO_SECOND_STACK = "Click Fill the page first, or skip this step.";
const sayPut = (desk: Fabric) => { const name = toPut(desk); return name ? `Drag the cue stack ${name} from the Library onto cue 1.` : NO_SECOND_STACK; };
const SHOW_CUE: Step = {
  say: (desk) => (buttonsHere(desk).some(({ stack }) => desk.part(createShow).stackOf(stack)?.name === "Red") ? "Right-click the button Red. The widget Cue stack shows its cue, and the button does not play." : "Right-click a button of the page. The widget Cue stack shows its cues, and the button does not play."),
  at: [{ widget: "page", role: "option", name: "Red" }, BUTTON], word: "Right-click", none: NO_SECOND_STACK, done: ({ desk }) => shownStack(desk) !== undefined,
};
const playInside = (desk: Fabric) => { const [found] = insides(desk); return found ? `Click the button ${found.name} to play it. ${found.inner} plays with it.` : "Put a cue stack into a cue first, or skip this step."; };

export const GUIDES: readonly Way[] = [
  {
    id: "fixtures", name: "Patch your first fixture", text: "Patch a fixture from the library, and set its intensity and colour.", gives: "A lit fixture",
    steps: [
      open("library", "Open the screen with the fixture library."),
      { say: "Select the manufacturer of your fixture, or type a name in the search box above the list.", at: [{ widget: "library", role: "button", name: /^Generic/ }, MAKER], done: ({ shows }) => shows(TYPE) },
      { say: "Select your fixture type.", at: [{ widget: "library", role: "option", name: /\b(RGB|RGBW|PAR|Wash|Spot|Dimmer)\b/i }, TYPE], before: (desk) => desk.picked(), done: ({ desk, before }) => { const now = desk.picked(); return now !== undefined && now !== "panel" && now !== before; } },
      { say: "Click Add.", at: [{ widget: "library", action: "Add" }], ...oneMore(({ all }) => all("Fixture").length) },
      open("selection", "Open the Programmer screen."),
      intensityOf(SELECT_FIXTURE),
      SET_UP_COLOURS,
      PRESS_COLOUR,
    ],
    end: "Your fixture is patched, and it gets DMX.", missing: dark({ fixtures: (desk) => desk.all("Fixture").map(({ id }) => id) }), next: ["devices", "idea", "room"],
  },
  {
    id: "idea", name: "Program without fixtures", text: "Program a look for fixtures that you do not have yet.", gives: "A button that plays",
    steps: [
      open("selection", "Open the Programmer screen."),
      { say: "Click New group.", at: [{ widget: "selection", role: "button", name: "New group" }], first: CLEAR, keep: true, before: () => "start", done: ({ desk, before }) => (before === undefined ? desk.all("Group").length > 0 : desk.naming()?.kind === "Group") },
      { say: sayName, at: [{ widget: "selection", role: "textbox", name: "Name of the group" }], done: ({ desk }) => desk.naming() === undefined },
      SET_UP_COLOURS,
      { say: "Click a colour for the group.", at: [{ widget: "palettes", role: "button", name: "Violet" }, { widget: "palettes", role: "button", name: /^(?!All$|Colour$|Position$|Edit |Store |Add )/ }], before: colourNow, done: ({ desk, before }) => colourNow(desk) !== before },
      { ...SET_INTENSITY, say: "Drag the Intensity fader up.", none: "Click your group to select it. Then drag its Intensity fader up." },
      RECORD,
      { say: "Click a free cell of the page.", at: [{ widget: "page", role: "option", name: /^Free cell/ }], first: RECORD, keep: true, before: filled, done: ({ desk, before }) => (typeof before === "number" ? filled(desk) > before && running(desk) > 0 : filled(desk) > 0) },
      { say: stopNow, at: [{ widget: "page", role: "option", on: true, last: true }], none: NO_BUTTON_PLAYS, first: open("page", "Open the Show screen. Your new button is on its page."), before: running, done: ({ desk, before }) => typeof before === "number" && running(desk) < before },
    ],
    end: "You have a group, 1 cue stack and a button that plays it.", next: ["fixtures", "songs", "fx"],
  },
  {
    id: "devices", name: "Connect outputs and controllers", text: "Send DMX to your LED controller, and start an FX with a MIDI pad.", gives: "A pad that starts an FX",
    steps: [
      open("connections", "Open the screen for inputs and outputs."),
      { say: (desk) => deviceNow(desk).say, at: (desk) => deviceNow(desk).at, none: (desk) => deviceNow(desk).say, keep: true, done: ({ desk }) => desk.io.outputs().length > 0 },
      { say: sayConnect, at: connectorOf, to: [{ widget: "connections", role: "option", name: /^(?!Universe )/, last: true }], none: sayConnect, keep: true, done: ({ desk }) => desk.io.outputs().some(({ universes }) => universes.length > 0) },
      ADD_CONTROLLER,
      MAP_CONTROLS,
      { say: "Drag an FX from the Library onto a pad.", at: [LIBRARY_FX], to: freePad, none: (desk) => (controller(desk) ? "This controller has no pad. Skip this step." : NO_CONTROLLER), keep: true, before: padMaps, done: ({ desk, before }) => padStacks(desk).length > 0 && (before === undefined || padMaps(desk) !== before) },
      { say: "Press the pad with the FX on your MIDI controller.", none: (desk) => (padStacks(desk).length > 0 ? "Press the pad with the FX on your MIDI controller." : "Drag an FX onto a pad first, or skip this step."), at: [], first: RELEASE, before: heard, done: ({ desk, before }) => pressedOne(desk, before, padStacks(desk)) },
    ],
    end: "You have an output that sends a universe, and a pad that runs an FX.", missing: dark({ stacks: padStacks }), next: ["fixtures", "idea", "songs"],
  },
  {
    id: "songs", name: "Program a song", text: "FX that follow the phases of your song.", gives: "An FX in your song",
    steps: [
      open("timeline", "Open the Song screen."),
      ADD_SONGS,
      SELECT_SONGS,
      OPEN_SONG,
      { say: "Open the Library on the left.", at: [{ strip: "things" }], done: ({ desk }) => desk.isOpen("things") },
      { say: sayRow, none: sayRow, at: [LIBRARY_FX], to: (desk) => (songOf(desk).open() && !songOf(desk).reads() ? [{ widget: "phases", role: "option", name: rowOf(desk) }] : []), keep: true, done: ({ desk }) => songOf(desk).open() !== undefined && !songOf(desk).reads() && songOf(desk).stacksOf(rowOf(desk), false).length > 0 },
    ],
    end: "Play the song to see the FX.", missing: dark({ stacks: (desk) => rowsOf(desk).flatMap((row) => songOf(desk).stacksOf(row, false)).map(({ stack }) => stack) }), next: ["fixtures", "fx", "devices"],
  },
  {
    id: "autodj", name: "Let the desk play a set", text: "Make rules, and the desk selects the cue stacks in each song.", gives: "A set that plays",
    steps: [
      open("autoSong", "Open the Auto-DJ screen."),
      { say: "Click Add songs, and select your song files.", at: [{ widget: "autoSong", role: "button", name: /^Add songs/ }], keep: true, done: ({ desk }) => songOf(desk).list().length > 0 },
      { say: "Click + Rule.", at: [{ widget: "autoRules", role: "button", name: "+ Rule" }], keep: true, done: ({ desk }) => autoOf(desk).rules().length > 0 },
      { say: "Click a cue stack in the Library.", at: [{ widget: "things", role: "option" }], none: "Make a cue stack on the Programmer screen first, or skip this step.", keep: true, done: ({ desk }) => autoOf(desk).rules().some(({ stacks }) => stacks.length > 0) },
      { say: "Turn Auto-DJ on.", at: [{ widget: "autoSong", role: "radio", name: "On" }], keep: true, done: ({ desk }) => autoOf(desk).on() },
      { say: (desk) => ruleNow(desk).say, at: (desk) => ruleNow(desk).at, none: (desk) => ruleNow(desk).say, first: RELEASE, done: ({ desk }) => isReleased(desk) && running(desk) === 0 && autoOf(desk).rules().some((rule) => autoOf(desk).stateOf(rule).is === "plays") },
    ],
    end: "The desk plays the cue stacks of your rules in each song that has no cues.", missing: dark({ stacks: (desk) => autoOf(desk).rules().flatMap(({ stacks }) => stacks) }), next: ["songs", "idea", "devices"],
  },
  {
    id: "room", name: "Aim a moving head", text: "Point the beam at a place that you click, and use that position in your cues.", gives: "A position palette",
    steps: [
      { ...open("library", "Open the screen with the fixture library, to patch a moving head."), done: ({ desk }) => hasHead(desk) || desk.isOpen("library") },
      { say: "Select Moving head to show only moving heads.", at: [HEADS, KIND], done: ({ desk, shows }) => hasHead(desk) || shows({ ...HEADS, on: true }) || shows({ ...KIND, name: /Moving head$/ }) },
      { say: "Select the manufacturer of your moving head.", at: [CLAY_PAKY, MAKER], done: ({ desk, shows }) => hasHead(desk) || shows(TYPE) },
      SELECT_HEAD,
      { say: "Click Add.", at: [{ widget: "library", action: "Add" }], first: SELECT_HEAD, keep: true, done: ({ desk }) => hasHead(desk) },
      open("selection", "Open the Programmer screen to turn on the moving head."),
      intensityOf(SELECT_ITS_HEAD),
      SET_UP_COLOURS,
      PRESS_COLOUR,
      open("stage", "Open the Stage screen."),
      { say: "Click Add to the stage.", at: [{ widget: "stageDetails", role: "button", name: "Add to the stage" }, { widget: "stageFixtures", role: "button", name: "Add all to the stage" }], none: NO_HEAD, keep: true, done: ({ desk }) => hasHead(desk, true) },
      { say: (desk) => (hasHead(desk, true) ? "Select your moving head. Then click the stage floor." : NO_HEAD), at: [FLOOR], before: (desk) => desk.part(createStage).aimed(), done: ({ desk, before }) => { const now = desk.part(createStage).aimed(); return now !== undefined && now !== before; } },
      { say: "Click Store next to Position.", at: [{ widget: "palettes", role: "button", name: "Store Position" }], ...oneMore((desk) => coloursOf(desk).of("Position").length) },
    ],
    end: "Your moving head is on the stage, and you can use its position in any cue.", next: ["fixtures", "idea", "songs"],
  },
  {
    id: "fx", name: "Build your own FX", text: "Combine scripts and shapes in layers.", gives: "A stored FX",
    steps: [
      open("fxLibrary", "Open the FX screen."),
      { say: "Select a script.", at: [{ widget: "fxLibrary", role: "button", name: /^Digital rain/i }, { widget: "fxLibrary", role: "button" }], before: (desk) => fxOf(desk).fx(), done: ({ desk, before }) => fxOf(desk).fx() !== before },
      { say: "Point at a shape, and click its + to add it as a second layer on top.", at: [{ widget: "fxLibrary", role: "button", name: "Add Rainbow as a layer" }, { widget: "fxLibrary", within: "Shapes", role: "button", name: /^Add .* as a layer$/ }], start: (desk) => fxOf(desk).setSearch(NO_SEARCH), keep: true, done: ({ desk }) => layersOf(desk).slice(1).some(isShapeLayer) },
      { say: "Select how this layer mixes with the layer below it, for example Mask.", at: [{ widget: "fxLayers", role: "combobox", name: /^Mix/ }], word: "Select", none: (desk) => (layersOf(desk).length > 1 ? "A movement has no mix. You can skip this step." : "Add a second layer first, or skip this step."), before: joinsOf, done: ({ desk, before }) => before instanceof Map && layersOf(desk).some(({ key, join }) => before.has(key) && before.get(key) !== join) },
      { say: "Click Store.", at: [{ widget: "fxLibrary", action: "Store" }], keep: true, before: (desk) => fxOf(desk).stored().length, done: ({ desk, before }) => (typeof before === "number" ? fxOf(desk).stored().length > before && fxOf(desk).isNaming() : fxOf(desk).stored().length > 0) },
      { say: "Type a name for your FX, and press Enter.", at: [{ widget: "fxPreview", role: "textbox", name: "Name" }], done: ({ desk }) => !fxOf(desk).isNaming() },
    ],
    end: "To get a button that plays your FX, click Play live and then Record.", next: ["idea", "songs", "fixtures"],
  },
  {
    id: "controller", name: "Play a show with a MIDI controller", text: "Pads for your buttons, faders for group masters, Flash, Go, pages and Blackout.", gives: "A controller that plays your show", advanced: true,
    steps: [
      GARAGE,
      open("connections", "Open the screen for inputs and outputs."),
      ADD_CONTROLLER,
      open("page", "Open the Show screen."),
      { say: (desk) => padNow(desk).say, at: (desk) => padNow(desk).at, none: (desk) => padNow(desk).say, before: heard, done: ({ desk, before }) => padPlays(desk, before, buttonsHere(desk)) },
      { say: (desk) => flashNow(desk).say, at: (desk) => flashNow(desk).at, none: (desk) => flashNow(desk).say, ...onAndOff((desk) => flashes(desk).some((button) => isPlaying(desk, button)), (desk, before) => heard(desk)?.value !== "0" && pressedOne(desk, before, flashes(desk).map(({ stack }) => stack))) },
      { say: (desk) => groupNow(desk).say, at: (desk) => groupNow(desk).at, none: (desk) => groupNow(desk).say, keep: true, done: ({ desk }) => hasGroup(desk) && desk.naming()?.kind !== "Group" },
      open("connections", "Open the screen for inputs and outputs."),
      MAP_CONTROLS,
      { say: "Drag a group master from the Library onto fader 1.", at: (desk) => { const group = groupWith(desk); return group ? [{ widget: "things", role: "option", name: `Master of ${group.name}` }] : []; }, to: [{ widget: "controller", role: "option", name: "Fader 1" }, { widget: "controller", role: "option", name: /Fader/ }], none: (desk) => { if (!controller(desk)) return NO_CONTROLLER; return hasGroup(desk) ? "This controller has no fader. Skip this step." : "Make a group with a fixture first, or skip this step."; }, keep: true, done: ({ desk }) => masterOn(desk) !== undefined },
      { say: "Drag Go from the Library onto the first button below the pads.", at: [{ widget: "things", role: "option", name: "Go" }], to: [{ widget: "controller", role: "option", name: "Below 1" }, { widget: "controller", role: "option", name: /^(Top|Right|Button) / }], none: (desk) => (controller(desk) ? "This controller has no button below the pads. Skip this step." : NO_CONTROLLER), keep: true, done: ({ desk }) => goOn(desk) !== undefined },
      { say: sayFader, none: sayFader, at: [], before: masterLevelOf, done: ({ desk, before }) => masterLevelOf(desk) !== before },
      open("page", "Open the Show screen, to see the rig."),
      { say: sayGo, none: sayGo, at: [], before: heard, done: ({ desk, before }) => heard(desk) !== before && desk.io.mappings().some(({ control, action }) => control === heard(desk)?.control && action !== undefined && isGo(action)) && chasesHere(desk).some((each) => isPlaying(desk, each)) },
      { say: "Click + next to the page tabs to add a second page, and press Enter.", at: [{ widget: "page", role: "textbox", name: "Name of the page" }, { widget: "page", role: "button", name: "Add page" }], keep: true, done: ({ desk }) => desk.part(createShow).pages().length > 1 && desk.part(createShow).namingPage() === undefined },
      { say: sayDrag, at: (desk) => (desk.part(createShow).number() > 1 ? [{ widget: "things", role: "option" }] : []), to: (desk) => (desk.part(createShow).number() > 1 ? [...freeCell(desk), { widget: "page", role: "option", name: /^Free cell/ }] : []), none: sayDrag, keep: true, before: () => "start", done: ({ desk, before }) => (before === undefined ? onSecondPage(desk) : desk.part(createShow).number() > 1 && buttonsHere(desk).length > 0 && !hasNoPad(desk)) },
      { say: "Press the first button at the right of the pads. The controller then shows page 1.", at: [], done: ({ desk }) => desk.part(createShow).number() === 1 },
      { say: sayPage2, none: sayPage2, at: [], before: heard, done: ({ desk, before }) => desk.part(createShow).number() === 2 && padPlays(desk, before, buttonsHere(desk)) },
      { say: (desk) => (desk.live().blackout ? "Press Blackout again. The fixtures come back." : "Press Blackout, the last button below the pads. All fixtures go dark."), at: [], ...onAndOff((desk) => desk.live().blackout) },
    ],
    end: "Your controller plays the buttons of each page, and it has a group master, Go and Blackout.", missing: dark({ stacks: onPage }), next: ["songs", "fx", "autodj"],
  },
  {
    id: "set", name: "Record a DJ set and correct it", text: "Record the buttons that you click while songs play, and correct them on the Timeline.", gives: "Songs that play your recording", advanced: true,
    steps: [
      GARAGE,
      open("timeline", "Open the Song screen."),
      ADD_SONGS,
      SELECT_SONGS,
      { ...OPEN_SONG, done: ({ desk }) => songOf(desk).open() !== undefined || songOf(desk).hasDecks() },
      { say: "Click Record live.", at: [{ widget: "timeline", role: "button", name: "Record live" }], first: STOP_PLAYER, done: ({ desk }) => songOf(desk).isRecording() },
      { say: (desk) => firstDeckNow(desk).say, at: (desk) => firstDeckNow(desk).at, none: (desk) => firstDeckNow(desk).say, done: ({ desk }) => (songOf(desk).hasDecks() ? !playerHasSong(desk) && songOf(desk).perform() && songOf(desk).notStored() === undefined : songOf(desk).runs()) },
      { say: "While the song plays, click a button of the page. The desk records it.", at: [{ widget: "page", role: "option", name: "Red" }, BUTTON], first: FILL_THE_PAGE, ...RECORDED },
      { say: "After some bars, click a second button.", at: [{ widget: "page", role: "option", name: "Rainbow" }, BUTTON], first: FILL_THE_PAGE, ...RECORDED },
      { say: "Mix in your next song in VirtualDJ. Your buttons stay on, and the desk records into that song.", at: [], none: "Mix in your next song in VirtualDJ. Your buttons stay on, and the desk records into that song.", before: (desk) => songOf(desk).plays()?.song.hash, done: ({ desk, before }) => !songOf(desk).hasDecks() || songOf(desk).plays()?.song.hash !== before },
      { say: "Click Record live again. Then each song has its recording.", at: [{ widget: "timeline", role: "button", name: "Record live" }], done: ({ desk }) => !songOf(desk).isRecording() },
      { say: "Click Stop all, so that only your recording plays.", at: [{ dock: "stop" }], done: ({ desk }) => desk.part(createShow).running().length === 0 },
      { say: (desk) => editNow(desk).say, none: (desk) => editNow(desk).say, at: (desk) => editNow(desk).at, done: ({ desk }) => !songOf(desk).deckLeads() && songOf(desk).open()?.take !== undefined },
      { say: "On the Timeline, drag your first recorded button to a later bar.", at: onTimeline, word: "Drag", none: NO_RECORDING, before: placesOfRecorded, done: ({ desk, before }) => placesOfRecorded(desk) !== before },
      { say: "Click To the start.", at: [{ widget: "timeline", action: "To the start" }], done: ({ desk }) => songOf(desk).playhead() < 100 },
      { say: "Click Play, and look at the rig. Each button comes back at its bar.", at: [{ widget: "timeline", role: "button", name: "Play" }], done: ({ desk }) => songOf(desk).runs() && recordedIn(desk).some(({ start, end }) => start <= songOf(desk).playhead() && songOf(desk).playhead() < end) },
    ],
    end: "The song plays your recording in each set, and you can correct it on the Timeline.", missing: dark({ stacks: onPage }), next: ["controller", "songs", "autodj"],
  },
  {
    id: "inside", name: "Put a cue stack into a cue", text: "Add the movement of a cue stack to a cue with a colour.", gives: "A button that plays 2 cue stacks", advanced: true,
    steps: [
      GARAGE,
      open("page", "Open the Show screen."),
      { ...FILL_THE_PAGE, done: ({ desk }) => stacksOf(desk).length > 1 },
      SHOW_CUE,
      { say: sayPut, none: sayPut, at: (desk) => { const name = toPut(desk); return name ? [{ widget: "things", role: "option", name }] : []; }, to: [{ widget: "cues", role: "option" }], first: SHOW_CUE, keep: true, done: ({ desk }) => insides(desk).length > 0 },
      { say: playInside, none: playInside, at: (desk) => { const [found] = insides(desk); return found ? [{ widget: "page", role: "option", name: found.name }] : []; }, first: RELEASE, done: ({ desk }) => insides(desk).some(({ id }) => desk.part(createShow).runsOf(id) !== undefined) },
    ],
    end: (desk) => { const [found] = insides(desk); return found ? `The button ${found.name} now plays ${found.inner} too, and the values of the cue win. When you change ${found.inner}, it changes in each cue that contains it.` : "No cue contains a cue stack yet."; }, missing: dark({ stacks: (desk) => insides(desk).map(({ id }) => id) }), next: ["songs", "controller", "set"],
  },
  {
    id: "matrix", name: "Build an FX with several layers", text: "An FX for your LED matrix: a script that follows the music, with 2 shapes on top.", gives: "A matrix that follows the music", advanced: true,
    steps: [
      GARAGE,
      { ...open("library", "Your show has no LED matrix. Open the screen with the fixture library, to patch one."), done: ({ desk }) => hasMatrix(desk) || desk.isOpen("library") },
      PICK_PANEL,
      { say: "Click Add, to patch the pixel panel.", at: [{ widget: "library", action: "Add" }], first: PICK_PANEL, keep: true, done: ({ desk }) => hasMatrix(desk) },
      open("selection", "Open the Programmer screen."),
      { say: (desk) => matrixNow(desk).say, at: (desk) => matrixNow(desk).at, none: (desk) => matrixNow(desk).say, done: ({ desk }) => hasMatrix(desk) && selectedOfMatrix(desk) >= matrixOf(desk).least },
      open("fxLibrary", "Open the FX screen."),
      { say: "Click Equalizer 2D. It is a script with music, so it follows the sound.", at: [{ widget: "fxLibrary", role: "button", name: /^Equalizer 2D/ }], start: (desk) => fxOf(desk).setSearch(NO_SEARCH), first: ONE_LAYER, before: (desk) => fxOf(desk).fx(), done: ({ desk, before }) => { const [lowest] = layersOf(desk); return fxOf(desk).fx() !== before && lowest !== undefined && isMusicLayer(desk, lowest); } },
      { say: (desk) => soundNow(desk).say, at: (desk) => soundNow(desk).at, none: (desk) => soundNow(desk).say, done: ({ desk }) => desk.io.sound().lamp === "ok" },
      addShape("Rainbow", 2, "Point at the shape Rainbow, and click its + to add it as a second layer."),
      { say: "Set Mix of the Rainbow layer to Mask. Then its colours show only where the equalizer is on.", at: [{ widget: "fxLayers", role: "combobox", name: /^Mix/ }], word: "Select", none: "Add the Rainbow layer first, or skip this step.", done: ({ desk }) => layersOf(desk)[1]?.join === "Mask" },
      addShape("Sparkle", 3, "Point at the shape Sparkle, and click its + to add a third layer."),
      { say: "Click Play live, to play your 3 layers.", at: [{ widget: "fxLibrary", action: "Play live" }], done: ({ desk }) => fxOf(desk).isLive() },
      RECORD_FX,
      { say: "Click a free cell. Its button plays your FX.", at: [{ widget: "page", role: "option", name: /^Free cell/ }], first: RECORD_FX, ...oneMore((desk) => stacksOf(desk).length) },
    ],
    end: "Your button plays 3 layers on the LED matrix, and the lowest layer follows the music.", missing: dark({ fixtures: (desk) => matrixOf(desk).fixtures }), next: ["songs", "controller", "autodj"],
  },
  {
    id: "file", name: "Open a show or import a patch", text: "Get your patch into the desk, and add buttons for your fixtures.", gives: "A page of buttons",
    steps: [
      { say: "Click File at the top.", at: [{ file: "File" }], done: ({ desk, shows }) => shows({ file: "Import a patch from a CSV file…" }) || hasFixtures(desk) },
      { say: "Click Open the Garage example, and give its file a name.", at: [{ file: "Open the Garage example…" }, { file: "Import a patch from a CSV file…" }, { file: "File" }], leaves: true, done: ({ desk }) => hasFixtures(desk) || stacksOf(desk).length > 0 },
      open("page", "Open the screen with the page."),
      { say: (desk) => (hasFixtures(desk) ? "Click Fill the page." : NO_FIXTURE), at: [{ widget: "page", role: "button", name: "Fill the page" }, { widget: "page", action: "Fill the page" }], none: NO_FIXTURE, keep: true, done: ({ desk }) => stacksOf(desk).length > 0 },
      // A button of a cue stack with no fixtures lights nothing, so the mark is on another one.
      { say: "Click a button to play it.", at: (desk) => { const lit = buttonsHere(desk).find(({ stack }) => !desk.part(createShow).controlledBy(stack, 1).noFixtures); const name = lit && desk.part(createShow).stackOf(lit.stack)?.name; return name ? [{ widget: "page", role: "option", name }, BUTTON] : [BUTTON]; }, none: "Click Fill the page first, or skip this step.", done: ({ desk }) => running(desk) > 0 },
    ],
    end: "Your fixtures are patched, and they are ready to play.", missing: dark({ stacks: onPage }), next: ["songs", "devices", "fx"],
  },
];
