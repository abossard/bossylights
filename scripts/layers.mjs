// The allowed edges between crates and between the layers of ui/.
// An edge that is not written here fails `npm test`. Add one on purpose, never to make a test pass.

/**
 * Every workspace crate, its kind and the dependencies it may have.
 *
 * | kind   | std | alloc | deps listed      |
 * |--------|-----|-------|------------------|
 * | core   | no  | no    | all              |
 * | calc   | no  | yes   | all              |
 * | tick   | yes | yes   | all              |
 * | action | yes | yes   | workspace crates |
 * | host   | yes | yes   | all              |
 *
 * core runs per tick. calc holds calculations that need the heap. tick is an action
 * whose code runs on the tick thread: an outside dependency there could lock, allocate
 * or log, so each is listed.
 * host runs a script that the operator loads, off the tick thread. Its clippy.toml bans
 * files, sockets, processes and clocks: equal inputs give an equal picture.
 */
export const CRATES = {
  "engine-core": { kind: "core", deps: ["measure", "serde", "ts-rs"] }, // ts-rs: optional, feature `ts`, only the generator test of wire turns it on
  "fixture-library": { kind: "calc", deps: ["roxmltree", "serde", "ts-rs"] }, // QLC+ fixture definitions in, a model out. Reads no files. ts-rs: optional, feature `ts`, as in engine-core
  show: { kind: "calc", deps: ["engine-core", "serde", "serde_json", "ts-rs"] }, // the records of the show, and the show after an edit or why not. No light, no plan, no channel. serde: a record has one form in the show, in the show file and in the API. serde_json: an edit has only the fields that it changes. ts-rs: optional, feature `ts`, as in engine-core
  rig: { kind: "calc", deps: ["engine-core", "fixture-library", "serde", "show", "ts-rs"] }, // a mode at an address becomes each light's fields and the field table the tick reads: only it knows an address belongs to a fixture. serde: the body and the light of a fixture have one form here and in the API
  "cue-stacks": { kind: "calc", deps: ["engine-core", "fx-move", "rig", "serde", "show", "ts-rs"] }, // saved cue stacks: checked against the patch, compiled into plans for the core. serde: a take has one form in the show file and in the API. ts-rs: optional, feature `ts`, as in engine-core
  "show-file": { kind: "calc", deps: ["engine-core", "fixture-library", "rig", "cue-stacks", "serde", "serde_json", "show"] }, // the patch as a show file's text and back, checked as the commands check. Reads no files
  wire: { kind: "calc", deps: ["engine-core", "fixture-library", "cue-stacks", "measure", "projection", "rig", "serde", "show", "ts-rs"] }, // the app's messages: Request, Reply, the health and library views, and the controls of a patched fixture from its lowered mode. The core knows only commands and channels (Q16). ts-rs: optional, feature `ts`, as in engine-core: only its own generator test turns it on
  "rt-thread": { kind: "tick", deps: ["engine-core", "libc"] }, // the only unsafe of a release build: asks for real-time priority
  outputs: { kind: "tick", deps: ["engine-core", "nix", "rtrb", "serialport"] }, // opens devices, takes frames: only it knows bytes
  "output-orders": { kind: "action", deps: ["engine-core"] }, // tests: every order of events from a press to the frame that a device takes
  "engine-slot": { kind: "action", deps: [] }, // tests: the machine's one engine slot, an OS file lock (#319)
  engine: { kind: "tick", deps: ["engine-core", "measure", "rt-thread", "outputs", "rig", "cue-stacks", "show", "fixture-library", "rtrb", "engine-slot"] }, // the front owns the patch: it checks a patch against the library and compiles the field table
  "engine-server": { kind: "action", deps: ["beat-input", "engine", "engine-core", "fixture-library", "fx-2d", "fx-script", "cue-stacks", "matrix-preview", "measure", "midi", "opentelemetry", "opentelemetry-proto", "opentelemetry_sdk", "outputs", "projection", "rig", "rt-thread", "show", "show-file", "song-data", "song-fingerprint", "wire"] }, // reads the fixture folder, loads the FX scripts of the script folders, answers the library and the controls of a patched fixture, opens and saves the show file, asks outputs for the adapters and DDP devices that output setup lists, reads a song file and gives its audio hash, gives the clock the beats of the sound that it hears, reads each connection on a thread with real-time priority so that Load counts a press from its arrival
  "song-data": { kind: "action", deps: ["serde", "serde_json"] }, // reads the analysis and the corrections of a song that another program made, and writes only the file of the corrections of Bossylights
  "beat-input": { kind: "action", deps: ["audio", "cpal", "engine-core", "measure", "os2l", "rtrb", "rubato"] }, // the samples of a sound, or of the input device that the operator chose, through the audio analysis, each kick event a beat of the source Audio for the clock; the OS2L bytes of VirtualDJ, beats of the source VirtualDJ, from a TCP port with a Bonjour announcement. In virtual time it reads no device and no socket, and its only clock times the decoder for its load
  midi: { kind: "action", deps: ["core-foundation", "coremidi", "engine-core", "measure", "serde", "serde_json"] }, // the MIDI controllers: a profile as data, the bytes of a port to presses, the states of the desk to LEDs. Opens a port of the system only with the flag of the engine
  shell: { kind: "action", deps: ["wire"] }, // knows the API version it speaks, nothing more
  "matrix-preview": { kind: "calc", deps: [] }, // the frame of a matrix and its PNG file: no std, alloc for the cells
  audio: { kind: "calc", deps: [] }, // the audio values of each block of sound, as the QLC+ fork gives them: no std, alloc
  "fx-script": { kind: "host", deps: ["audio", "matrix-preview", "rquickjs"] }, // runs one HUE Matrix script of the fork: text in, no file, no socket, no clock; not on the tick thread
  "fx-2d": { kind: "calc", deps: ["matrix-preview"] }, // the frame of a script on the cells of a group: turn, mirror, beat effect of the fork
  "fx-move": { kind: "core", deps: [] }, // the pan and tilt offset of each head of a movement FX: no heap, a fixed amount of work
  os2l: { kind: "core", deps: [] }, // VirtualDJ over OS2L: bytes of one connection in, beats and the tempo of the song out. No socket, no time
  projection: { kind: "calc", deps: ["engine-core", "measure", "serde", "ts-rs"] }, // the records of the engine, the rules and the graph of the show give the incidents of the view Engine. No clock, no thread, no file. ts-rs: optional, feature `ts`, as in engine-core
  measure: { kind: "calc", deps: ["serde", "ts-rs"] }, // the counts of times in log buckets and their summary: count, mean, median, p95, p99, worst. No heap, no clock, no thread. serde and ts-rs: optional, serde and feature `ts`, only a crate that sends a Summary turns them on
  "song-fingerprint": { kind: "core", deps: ["sha2"] }, // the audio hash: the bytes of an MP3 file in, the SHA-256 of its audio frames out. No file, no heap; not on the tick thread
};

/** Every source file in ui/src and its layer. A new file is added here. A name that ends in "/" is a folder: all of it. */
export const UI_FILES = {
  "engine-api.ts": "data", // generated from crates/wire
  "connection.ts": "calc",
  "picture.ts": "calc",
  "layouts.ts": "calc", // the layouts of the desk and the views that each one shows
  "take.ts": "calc", // what the operator did in a song, as the rows and the list of the Timeline show it (RECORD-LIVE)
  "song-cues.ts": "calc", // the places of the cues of a song on the Timeline, and where the hand puts one (SONG-CUES)
  "time-scale.ts": "calc", // the time scale of the Timeline: ms to px and back
  "song-time.ts": "calc", // the rules of the time of a song: its beat grid, and how the desk writes a time
  "press-time.ts": "engine", // the time of the press that a command comes from
  "engine.ts": "engine", // the only module that talks to the engine
  "port.ts": "data", // the engine port: wire requests in, wire replies out
  "socket-port.ts": "engine", // the Rust engine behind the port: its WebSocket
  "main.tsx": "view",
  "ShowFileControls.tsx": "view",
  "SongList.tsx": "view",
  "Timeline.tsx": "view", // the open song on one time scale (TIMELINE-VIEW)
  "TimelineRow.tsx": "view", // one row of the Timeline: its name and its place on the time scale
  "AllGrids.tsx": "view", // the row All grids of the Timeline
  "PhaseDetail.tsx": "view", // the rows of the Timeline with what each source says about the song (PHASE-EDIT)
  "PhaseEdit.tsx": "view", // the borders of the phases and their buttons in the tool line of the Timeline: they correct the phases (PHASE-EDIT)
  "SongCues.tsx": "view", // the cues of a song on the Timeline by hand: the drag, and the buttons of the tool line (SONG-CUES)
  "TakeEdit.tsx": "view", // the selected actions of a take on the Timeline, and the edits of them (RECORD-LIVE)
  "TakeLanes.tsx": "view", // the rows of the Timeline with what the operator did (RECORD-LIVE)
  "TakeList.tsx": "view", // the list Actions of the Timeline (RECORD-LIVE)
  "Waveform.tsx": "view", // the waveform of the open song on the Timeline, in the colours of its stems
  "Decks.tsx": "view", // the decks of VirtualDJ in the Song list (VDJ-DECKS)
  "SearchAll.tsx": "view", // the search box over the screen, in each view (SEARCH-ALL)
  "OpenSong.tsx": "view",
  "Phases.tsx": "view",
  "Sound.tsx": "view",
  "refusals.ts": "engine", // the words for each refusal of the engine
  "transport.ts": "view", // Play and Pause of this page, and whether it has the sound
  "PlaybackControls.tsx": "view", // the live controls use the gestures of the kit
  "Patch.tsx": "view",
  "Programmer.tsx": "view",
  "Channels.tsx": "view", // the values that the operator gives to channels by hand
  "Attribute.tsx": "view",
  "FixtureSelection.tsx": "view",
  "selection.ts": "view", // the selection of the programmer, and what its three views share
  "fixture-controls.ts": "view", // the questions about a fixture type, and what the Controls reply says
  "lights.ts": "engine", // the light of each fixture, as the engine decodes it from the output
  "stage-rows.ts": "calc", // the estimates and the frame rate of the Visualizer
  "stage-scene.ts": "calc", // what stands in the 3D picture, its beams, and where each fixture is
  "stage-strips.ts": "calc", // the lit side of a strip or a panel in the 3D picture, from its form
  "stage-camera.ts": "calc", // from where the operator looks into the 3D picture
  "stage-text.ts": "calc", // the lengths and the angles of the room as the operator types them, what the hand asks for, and its preview
  "stage-3d.ts": "view", // draws the scene with three.js. Only Visualizer3D.tsx loads it, with import()
  "Visualizer.tsx": "view", // the rig live, in rows by group (VISUALIZER-LIVE)
  "visualizer-window.ts": "view", // the Visualizer in its own window: which window draws, and full screen (STRIPS)
  "Visualizer3D.tsx": "view", // the rig in 3D: when it draws, and the press, the drag and the wheel
  "LibraryFaults.tsx": "view", // the fixture files and modes that the desk cannot read, with the words for each reason
  "Execute.tsx": "view",
  "Running.tsx": "view",
  "Bar.tsx": "view",
  "Arrange.tsx": "view",
  "Doctor.tsx": "view", // Doctor in the region at the right edge, and what its button says (DOCTOR)
  "Learn.tsx": "view",
  "mapping.ts": "calc", // the names of the mappings of the MIDI controller
  "FrameView.tsx": "view", // the frame bytes of the last picture. They are the value on each light (#634)
  "Why.tsx": "view",
  "incidents.ts": "calc", // the words of the view Engine: what an incident is, and what came from it
  "enginePicture.ts": "calc", // where each part of the picture of the view Engine stands, and what a fault marks
  "EngineView.tsx": "view",
  "EngineTimeline.tsx": "view",
  "stay.ts": "engine", // what the desk keeps in the window for its next load after a fault
  "kit/": "kit", // the pure components the controls are drawn with, and their state machines: props in, a gesture out (#102)
  "desk.tsx": "table", // the page of the new window: it gives the 3 tables to the fabric
  "fabric/": "fabric", // the grid, the store, the selection, the held thing, the keys and the line of actions
  "fabric/things.ts": "data", // the things of the show, the edits and the answers
  "fabric/grid.ts": "calc", // where each widget of a layout is
  "fabric/drawn.ts": "patch calc", // where each fixture stands in the picture of the rig, and its light
  "fabric/grouped.ts": "patch calc", // the items of a list by a key
  "fabric/channels.ts": "patch calc", // the address of a channel, and the gaps between fixtures
  "fabric/library.ts": "patch calc", // the kinds of the fixture library, and its search
  "fabric/panel.ts": "patch calc", // a pixel panel and the way of its wire
  "fabric/sheet.ts": "patch calc", // a patch from the text of a table
  "widgets/": "widget", // 1 file for each widget. It does not know another widget
  "widgets/index.ts": "table",
  "widgets/actions.ts": "table",
  "widgets/programmer-actions.ts": "table",
  "widgets/layouts.ts": "table",
  "connection.test.mjs": "test",
  "kit.test.mjs": "test",
  "picture.test.mjs": "test",
};

/** Which layer may import which. Views never import engine internals past engine.ts. */
export const UI_LAYERS = {
  data: ["data"], // port.ts names the wire types of engine-api.ts
  calc: ["data"],
  engine: ["engine", "calc", "data"], // engine.ts opens the port of socket-port.ts
  view: ["engine", "calc", "data", "view", "kit"],
  "patch calc": ["data", "patch calc"], // the calculations of the patch, which a widget can use too
  fabric: ["data", "calc", "patch calc", "engine", "kit", "fabric"],
  widget: ["fabric", "patch calc", "kit", "data"],
  table: ["data", "calc", "patch calc", "engine", "kit", "fabric", "widget", "table"],
  kit: ["kit"], // views with no engine: the only thing they know of a control is its machine
  test: ["data", "calc", "kit"], // node tests of calculations. No engine, no view
};

const NO_STD = /^#!\[(?:no_std|cfg_attr\(not\((?:test|any\(test,\s*feature\s*=\s*"ts"\))\),\s*no_std\))\]/m;
const ALLOC = /\bextern\s+crate\s+alloc\b/;

/** What is wrong with a crate's dependencies. `deps`: [{ name, workspace }]. */
export function crateViolations(name, deps, crates) {
  const rule = crates[name];
  if (!rule) return [`crate ${name} is not on the list`];
  const checked = rule.kind === "action" ? deps.filter((d) => d.workspace) : deps;
  return checked
    .filter((d) => !rule.deps.includes(d.name))
    .map((d) => `${name} -> ${d.name} is not an allowed edge`);
}

/** The workspace crates whose items a source gives a second path with `pub use`. `pub(crate) use` stays inside. */
function reexportsOf(source, crates) {
  // when the source has a module with the name of a crate, only `::name` is the crate
  const isModule = (name) => new RegExp(`^\\s*(?:pub(?:\\(\\w+\\))?\\s+)?mod\\s+${name}\\b`, "m").test(source);
  const found = [...source.matchAll(/^\s*pub\s+use\s+(::)?([a-z][a-z0-9_]*)::/gm)].filter(([, root, name]) => root || !isModule(name));
  return [...new Set(found.map(([, , name]) => name.replaceAll("_", "-")))].filter((crate) => crates.includes(crate));
}

/**
 * What is wrong with a crate's source for its kind: core and calc have no std, core no alloc.
 * No crate re-exports an item of another workspace crate (`crates`: their names): one path for each item.
 */
export function sourceViolations(name, kind, source, crates = []) {
  const violations = [];
  for (const other of reexportsOf(source, crates)) {
    if (other !== name) violations.push(`${name} re-exports ${other}: name an item at the crate that defines it`);
  }
  if ((kind === "core" || kind === "calc") && !NO_STD.test(source)) violations.push(`${name} has std: it needs #![no_std]`);
  if ((kind === "core" || kind === "calc") && externStd(source)) {
    violations.push(`${name} has std: no \`extern crate std\` outside a test`);
  }
  if (kind === "core" && ALLOC.test(source)) {
    violations.push(`${name} has alloc: no \`extern crate alloc\` in a core crate`);
  }
  return violations;
}

/** The files of the engine whose code runs on the output thread: it gets plans, and never the show or an edit. */
export const OUTPUT_THREAD = ["tick.rs", "lane.rs", "cutover.rs"];

/** What is wrong with a file of the output thread: it does not name the crate `show`. */
export function outputThreadViolations(file, source) {
  return /\bshow\s*::|::\s*show\b/.test(source.replace(/\/\/.*$/gm, "")) ? [`${file} runs on the output thread: it does not name the crate show`] : [];
}

/** True when a line says `extern crate std` and the line before it is not `#[cfg(test)]`, also inside a test module. */
function externStd(source) {
  const lines = source.split("\n");
  const code = (line) => line.replace(/\/\/.*$/, ""); // a comment may name it
  return lines.some((line, at) => /\bextern\s+crate\s+std\b/.test(code(line)) && !/^\s*#\[cfg\(test\)\]\s*$/.test(lines[at - 1] ?? ""));
}

/** The relative module specifiers a TypeScript source imports. */
export function importsOf(source) {
  const found = source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g);
  return [...found].map((m) => m[1]);
}

/** The layer of a ui file: its own entry, or the entry of the nearest folder around it. */
export function layerOf(file, files) {
  if (file in files) return files[file];
  const folder = Object.keys(files)
    .filter((name) => name.endsWith("/") && file.startsWith(name))
    .sort((a, b) => b.length - a.length)[0];
  return folder && files[folder];
}

/** What is wrong with the imports between ui files. `sources`: { file: text }, paths relative to ui/src. */
export function uiViolations(sources, files, layers) {
  const known = (path) => path in files || (path in sources && layerOf(path, files) !== undefined);
  return Object.entries(sources).flatMap(([file, source]) => {
    const layer = layerOf(file, files);
    if (!layer) return [`ui file ${file} is not on the list`];
    return importsOf(source)
      .filter((spec) => !/\.(css|svg|png|json)$/.test(spec))
      .flatMap((spec) => {
        const target = resolve(file, spec, known);
        if (!target) return [`${file} imports ${spec}, which is not on the list`];
        const to = layerOf(target, files);
        return layers[layer].includes(to) ? [] : [`${file} (${layer}) -> ${target} (${to}) is not an allowed edge`];
      });
  });
}

/** "./engine" from "main.tsx" is "engine.ts" or "engine.tsx", whichever is known. */
function resolve(from, spec, known) {
  const base = [...from.split("/").slice(0, -1), ...spec.split("/")].reduce((parts, part) => {
    if (part === "..") return parts.slice(0, -1);
    if (part === ".") return parts;
    return [...parts, part];
  }, []).join("/");
  return [base, `${base}.ts`, `${base}.tsx`].find(known);
}
