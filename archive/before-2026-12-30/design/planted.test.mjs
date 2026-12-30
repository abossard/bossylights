// Faults as a builder in a hurry writes them. The gate must find each one and name its owner. `none` has code that is right.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import settings from "./catalog.mjs";
import { messageOf, misses } from "./check.mjs";

const PLANTED = [
  ["shows-attribute", "ui/src/Turns.tsx", `const turns = () => firstOf(props.engine, selection())?.channels;`],
  ["shows-attribute", "crates/engine-server/src/turns.rs", `fn turns(selection: &Selection) -> Option<u16> { selection.fixtures.first().copied() }`],
  ["play-state", "crates/engine-server/src/strip.rs", `struct Strip { look: u16, paused: bool }`],
  ["play-state", "crates/engine-server/src/strips.rs", `struct Strips { is_fading: [bool; 8] }`],
  ["play-state", "crates/engine-server/src/stops.rs", `struct Stops { stopping: std::collections::HashSet<u16> }`],
  ["play-state", "crates/engine-server/src/shown.rs", `fn on(play: &Play) -> bool { play.state.fade().is_none() }`],
  ["play-state", "crates/engine-server/src/shown.rs", `fn off(play: &Play) -> bool { play.state.fade().is_some() }`],
  ["play-state", "crates/engine-core/src/playback.rs", `impl PlayState { fn sounds(self) -> bool { matches!(self.0, Stage::Playing | Stage::Kept) } }`],
  ["play-state", "crates/engine-core/src/playback.rs", `impl PlayState { fn plays(self) -> bool { if let Stage::Playing = self.0 { true } else { false } } }`],
  ["chosen-command", "ui/src/Pause.tsx", `const press = () => send(runs() ? { StopPlay: { play } } : { StartStack: { look } });`],
  ["chosen-command", "ui/src/PauseIf.tsx", `const press = () => { if (runs()) send({ StopPlay: { play } }); else send({ StartStack: { look } }); };`],
  ["chosen-command", "ui/src/PauseReturn.tsx", `const press = () => { if (play()?.waits) return void send({ StopPlay: { play } }); void send({ StartStack: { look } }); };`],
  ["chosen-command", "ui/src/PauseLet.tsx", `const press = () => { let command: Command = { StartStack: { look } }; if (play()) command = { StopPlay: { play } }; void send(command); };`],
  ["chosen-command", "ui/src/Song.tsx", `const press = () => void engine.request(plays() ? "PauseSong" : { OpenSong: { song } });`],
  ["chosen-command", "ui/src/SongObjects.tsx", `const press = () => void engine.request(again() ? { PlayAgain: {} } : { OpenSong: { song } });`],
  ["command-for-each", "ui/src/StopAll.tsx", `const stopAll = () => plays().map((play) => engine.command({ StopPlay: { play: play.play } }));`],
  ["old-object", "ui/src/Size.tsx", `const width = (width: number) => send({ SetFx: { look, cue, at, change: { Move: { ...move(), width } } } });`],
  ["old-object", "ui/src/SizeFirst.tsx", `const curve = (dimmer_curve: string) => { const next = { ...options(), dimmer_curve }; send({ SetOption: { fixture, option: next } }); };`],
  ["old-object", "ui/src/SizeAssign.tsx", `const colour = (colour: Rgb) => send({ SetMapping: { profile, control, shift, change: Object.assign({}, mapping(), { colour }) } });`],
  ["name", "ui/src/Taken.tsx", `const taken = looks().some((each) => each.look !== look && each.name.trim().toLowerCase() === typed.trim().toLowerCase());`],
  ["name", "ui/src/Long.tsx", `const long = (text: string) => text.trim().length > 64;`],
  ["name", "ui/src/Input.tsx", `const field = <input maxlength={64} />;`],
  ["limit", "ui/src/Layer.tsx", `const MOST_LAYERS = 4;`],
  ["limit", "ui/src/Swing.tsx", `const field = <Field kind="number" label="Swing" least={-50} most={50} />;`],
  ["blackout", "crates/engine-server/src/pedal.rs", `fn tap(held: Duration) -> bool { held < LONG_PRESS }`],
  ["blackout", "ui/src/Dark.tsx", `const press = () => void send({ Blackout: { on: !picture().state.blackout_hold.latched, press: "Toggle" } });`],
  ["lock", "ui/src/Move.tsx", `const move = () => { if (locked()) return setReason("Lock is on."); send({ MoveButton: { look, page, cell } }); };`],
  ["song-grid", "crates/engine-server/src/bars.rs", `fn grid(song: &Song) -> Option<BeatGrid> { song.grids.analysis.or(song.grids.tag) }`],
  ["song-grid", "crates/engine-server/src/bars.rs", `fn grid(song: &Song) -> Option<BeatGrid> { song.grids.virtualdj.or_else(|| song.grids.tag) }`],
  ["lost-at-quit", "ui/src/QuitLoss.tsx", `const loses = (live: RecordLive) => live.on && live.tail.length > 0;`],
  ["lost-at-quit", "shell/src/quit.rs", `fn loses(picture: &Value) -> bool { picture["show"] != "Kept" }`],
  ["cue-place", "ui/src/CueCopy.tsx", `const copyAt = (cue: Cue, next: Phase) => next.start + cue.phase.offset;`],
  // The name of an allowed place is the full name, and an owner is the named item and not its file.
  ["limit", "ui/src/stay.ts", `const MOST_FAILURES_OF_FX = 4;`],
  ["refusal-words", "ui/src/PlaybackControls.tsx", `function wordsOf(reason: Refusal) { if (reason === "TooManyLayers") return "Too many FX."; }`],
  ["engine-gone", "ui/src/Gone.tsx", `const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);`],
  ["engine-gone", "ui/src/GoneWith.tsx", `const button = <Button label="Add" {...offWith(props.engine.ready() ? undefined : ENGINE_GONE)} onPress={add} />;`],
  ["head-light", "ui/src/Beams.tsx", `const ADDS: Readonly<Record<string, Mix>> = { Red: [1, 0, 0], Green: [0, 1, 0], Blue: [0, 0, 1], White: [1, 1, 1], Amber: [1, 0.75, 0] };`],
  ["head-light", "ui/src/beams.ts", `const TAKES = { Cyan: [1, 0, 0], Magenta: [0, 1, 0], Yellow: [0, 0, 1] };`],
  ["refusal-words", "ui/src/Words.tsx", `const words = (reason: Refusal) => { if (reason === "TooManyLayers") return "Too many FX."; };`],
  ["layer-join", "crates/engine-server/src/joined.rs", `fn joined(script: &FxScript, below: u32, value: u32) -> u32 { match script.join { FxJoin::Mask => below * value / 65535, _ => value } }`],
  ["layer-join", "ui/src/Joined.tsx", `const joined = (below: number, value: number) => (props.held.join === "Mask" ? (below * value) / 255 : value);`],
  ["doctor-result", "ui/src/Verdict.tsx", `const wrong = (fact: DoctorFact, limit: DoctorLimit) => fact.value > limit.value;`],
  ["doctor-permission", "ui/src/StartCheck.tsx", `const asks = (check: DoctorCheck) => check.takes.length > 0;`],
  ["doctor-light", "ui/src/DoctorLight.tsx", `const off = () => (engine.picture()?.state.plays.length ? "A cue stack plays." : undefined);`],
  ["doctor-permission", "ui/src/MayStart.tsx", `const start = () => (doctor().rehearsal ? send({ Doctor: { Start: { check } } }) : ask());`],
  ["enum-values", "ui/src/picture.ts", `const isPress = (press: unknown): press is Press => press === "Hybrid" || press === "Toggle" || press === "Flash";`],
  ["enum-values", "ui/src/picture.ts", `const isUnits = (units: unknown) => Array.isArray(units) && units.every((each) => isObject(each) && (each.unit === "Seconds" || each.unit === "Beats"));`],
  ["enum-values", "ui/src/Execute.tsx", `const SPEEDS: Speed[] = ["Half", "Normal", "Double"];`],
  ["test-hooks", "shell/src/page.rs", `#[cfg(all(debug_assertions, target_os = "macos"))]\nfn page() {}`],
  ["test-hooks", "shell/src/start.rs", `fn hidden() -> bool { cfg!(debug_assertions) }`],
];
const RIGHT = [
  ["ui/src/picture.ts", `const isPress = (press: unknown): press is Press => VALUES.Press.some((each) => each === press);\nconst isOff = (input: InputView) => input.state === "Off" || input.level === 0;`],
  ["ui/src/Execute.tsx", `const SPEEDS = VALUES.Speed;\nconst SHOWN = ["Next", "Selected"];`],
  // Why a control is off while no fixture is selected: it takes no attribute from the first one.
  ["ui/src/selection.ts", `export const unselected = (engine: Engine, selection: Selection) => (firstOf(engine, selection) === undefined ? UNSELECTED : undefined);`],
  ["ui/src/Shown.tsx", `const shown = () => shownOf(props.engine, selection());`],
  ["crates/engine-server/src/alike.rs", `fn step(selection: &Selection) -> Option<u16> { selection.alike.first().copied() }`],
  ["ui/src/stay.ts", `const MOST_FAILURES = 4;`],
  ["ui/src/Switch.tsx", `const lock = () => void engine.command({ LockExecute: { on: !locked() } });`],
  ["ui/src/Good.tsx", `const press = () => void send([{ PressButton: { look } }]);\nconst shown = (play: Play) => (play.waits ? "Waits" : "");\nconst size = (size: number) => send({ SetFxSize: { look, cue, at, size } });\nconst texts = { ...typed() };\nconst rename = (name: string) => { if (name === shown()) return; send({ SetName: { look, name } }); };`],
  ["ui/src/GoodLayer.tsx", `const layer = <Choice label="Layer" of={LAYERS} now={props.held.join} onPick={(join) => props.change({ Join: join })} />;`],
  ["crates/engine-server/src/good.rs", `fn lit(play: &Play) -> bool { play.runs() && !matches!(press, Press::Flash) }`],
];

test("the gate finds each planted fault, names its owner, and says nothing about code that is right", () => {
  assert.deepEqual(misses(settings, PLANTED, RIGHT), []);
  for (const { id, owner } of settings.decisions.filter(({ id }) => PLANTED.some(([planted]) => planted === id))) {
    for (const each of typeof owner === "string" ? [owner] : Object.values(owner)) assert.ok(messageOf(settings, id).includes(each.replace("#", ", ")), `the message of ${id} names ${each}`);
  }
});

test("the message of play-state names only questions that the play answers today", () => {
  const { owner, instead } = settings.decisions.find(({ id }) => id === "play-state");
  const answers = readFileSync(owner.split("#")[0], "utf8");
  const [, questions] = /^Ask the play: ([\w, ]+)\./.exec(instead);
  assert.deepEqual(questions.split(", ").filter((name) => !answers.includes(`fn ${name}(`)), []);
});

test("the numbers of a merge count no crate that has only tests", () => {
  const product = execFileSync("git", ["ls-files", "--", ...settings.product], { encoding: "utf8" }).split("\n");
  assert.deepEqual(product.filter((file) => settings.facts.onlyTests.test(file)), []);
});

// The tool serves other projects: only these files know this one.
const OF_THE_PROJECT = ["catalog.mjs", "baseline.json", "RULES.md", "planted.test.mjs"];

test("no other file of the folder has a word, a path or a crate name of this project", () => {
  const crates = readdirSync("crates", { withFileTypes: true }).filter((each) => each.isDirectory()).map(({ name }) => name);
  const types = [...readFileSync("ui/src/engine-api.ts", "utf8").matchAll(/^export type ([A-Z][a-z]+[A-Z]\w*)/gm)].map(([, name]) => name);
  assert.ok(crates.includes("engine-core") && types.includes("PlayId"), "the words come from the code");
  const words = ["bossylights", "ui/src", "harness", "shell/", "play", "plays", "cue", "cues", "fixture", "fixtures", "dmx", "blackout", "song", "songs", ...types, ...crates.flatMap((name) => [name, name.replaceAll("-", "_")])];
  const known = new RegExp(`(?<![\\w-])(${words.join("|")})(?![\\w-])`, "i");
  const found = readdirSync("design").filter((file) => /\.\w+$/.test(file) && !OF_THE_PROJECT.includes(file))
    .flatMap((file) => readFileSync(join("design", file), "utf8").split("\n").flatMap((line, at) => known.exec(line)?.slice(1).map((word) => `design/${file}:${at + 1}: ${word}`) ?? []));
  assert.deepEqual(found, []);
});
