// Faults as a builder in a hurry writes them. The gate must find each one and name its owner. `none` has code that is right.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import settings from "./catalog.mjs";
import { messageOf, placesIn } from "./check.mjs";

const TOOL = resolve("node_modules/.bin/ast-grep");

const PLANTED = [
  ["play-state", "ui/src/Layers.tsx", `const on = (play: Play) => !(typeof play.state === "object" && "FadingOut" in play.state);`],
  ["play-state", "ui/src/Paused.tsx", `const paused = (play: Play) => play.state === "Paused";`],
  ["play-state", "crates/engine-server/src/pads.rs", `fn lit(play: &Play) -> bool {\n    matches!(play.state, PlayState::Playing | PlayState::Kept)\n}`],
  ["play-state", "crates/engine-server/src/pads.rs", `fn held(plays: &Plays, look: u16) -> bool {\n    matches!(\n        plays.of(look).state,\n        PlayState::Playing | PlayState::Kept | PlayState::FadingOut { .. }\n    )\n}`],
  ["play-state", "crates/engine-server/src/record_live.rs", `fn runs(play: &Play) -> bool { !play.song && play.state == PlayState::Playing }`],
  ["play-state", "crates/engine/src/layers.rs", `fn ends(play: &Play) -> bool { if let PlayState::FadingOut { .. } = play.state { true } else { false } }`],
  ["play-state", "crates/engine/src/front.rs", `impl Sender { fn free(&self, live: &Live) -> bool { !live.fading } }`],
  ["play-state", "crates/engine-server/src/paths.rs", `fn on(play: &Play) -> bool { match play.state { engine_core::PlayState::Playing => true, _ => false } }`],
  ["play-state", "crates/engine-server/src/names.rs", `use engine_core::PlayState::*;`],
  ["play-state", "crates/engine-server/src/strip.rs", `struct Strip { look: u16, paused: bool }`],
  ["play-state", "crates/engine-server/src/strips.rs", `struct Strips { is_fading: [bool; 8] }`],
  ["play-state", "crates/engine-server/src/stops.rs", `struct Stops { stopping: std::collections::HashSet<u16> }`],
  ["play-state", "crates/engine-server/src/shown.rs", `fn on(play: &Play) -> bool { play.state.fade().is_none() }`],
  ["play-state", "crates/engine-server/src/shown.rs", `fn off(play: &Play) -> bool { play.state.fade().is_some() }`],
  ["play-state", "crates/engine-core/src/playback.rs", `impl PlayState { fn sounds(self) -> bool { matches!(self.0, Stage::Playing | Stage::Kept) } }`],
  ["play-state", "crates/engine-core/src/playback.rs", `impl PlayState { fn plays(self) -> bool { if let Stage::Playing = self.0 { true } else { false } } }`],
  ["chosen-command", "ui/src/Pause.tsx", `const press = () => send(runs() ? { StopLook: { play } } : { StartLook: { look } });`],
  ["chosen-command", "ui/src/PauseIf.tsx", `const press = () => { if (runs()) send({ StopLook: { play } }); else send({ StartLook: { look } }); };`],
  ["chosen-command", "ui/src/PauseReturn.tsx", `const press = () => { if (play()?.waits) return void send({ StopLook: { play } }); void send({ StartLook: { look } }); };`],
  ["chosen-command", "ui/src/PauseLet.tsx", `const press = () => { let command: Command = { StartLook: { look } }; if (play()) command = { StopLook: { play } }; void send(command); };`],
  ["chosen-command", "ui/src/Song.tsx", `const press = () => void engine.request(plays() ? "PauseSong" : { OpenSong: { song } });`],
  ["chosen-command", "ui/src/SongObjects.tsx", `const press = () => void engine.request(again() ? { PlayAgain: {} } : { OpenSong: { song } });`],
  ["command-for-each", "ui/src/StopAll.tsx", `const stopAll = () => plays().map((play) => engine.command({ StopLook: { play: play.play } }));`],
  ["old-object", "ui/src/Size.tsx", `const size = (size: number) => send({ PutFx: { look, cue, at, fx: { ...fx(), size } } });`],
  ["old-object", "ui/src/SizeFirst.tsx", `const size = (size: number) => { const next = { ...fx(), size }; send({ PutFx: { look, cue, at, fx: next } }); };`],
  ["old-object", "ui/src/SizeAssign.tsx", `const size = (size: number) => send({ PutFx: { look, cue, at, fx: Object.assign({}, fx(), { size }) } });`],
  ["name", "ui/src/Taken.tsx", `const taken = looks().some((each) => each.look !== look && each.name.trim().toLowerCase() === typed.trim().toLowerCase());`],
  ["name", "ui/src/Long.tsx", `const long = (text: string) => text.trim().length > 64;`],
  ["name", "ui/src/Input.tsx", `const field = <input maxlength={64} />;`],
  ["limit", "ui/src/Layer.tsx", `const MOST_LAYERS = 4;`],
  ["limit", "ui/src/Swing.tsx", `const field = <Field kind="number" label="Swing" least={-50} most={50} />;`],
  ["blackout", "crates/engine-server/src/pedal.rs", `fn tap(latched: bool) -> Command { Command::SetBlackoutLatch { on: latched } }`],
  ["lock", "ui/src/Move.tsx", `const move = () => { if (locked()) return setReason("Lock is on."); send({ MoveButton: { look, page, cell } }); };`],
  ["refusal-words", "ui/src/Words.tsx", `const words = (reason: Refusal) => { if (reason === "NoFreeFx") return "Too many FX."; };`],
];
const RIGHT = [
  ["ui/src/Switch.tsx", `const lock = () => void engine.command({ LockExecute: { on: !locked() } });`],
  ["ui/src/Good.tsx", `const press = () => void send([{ PressButton: { look } }]);\nconst shown = (play: Play) => (play.waits ? "Waits" : "");\nconst size = (size: number) => send({ SetFxSize: { look, cue, at, size } });\nconst texts = { ...typed() };\nconst rename = (name: string) => { if (name === shown()) return; send({ SetName: { look, name } }); };`],
  ["crates/engine-server/src/good.rs", `fn lit(play: &Play) -> bool { play.runs() && !matches!(press, Press::Flash) }`],
];

test("the gate finds each planted fault, names its owner, and says nothing about code that is right", () => {
  const root = mkdtempSync(join(tmpdir(), "planted-"));
  try {
    const lines = {};
    const planted = [...PLANTED, ...RIGHT.map((right) => [undefined, ...right])].map(([id, file, text]) => {
      const first = (lines[file] ??= []).push(...text.split("\n")) - text.split("\n").length + 1;
      return { id, file, text, first, last: lines[file].length };
    });
    for (const [file, texts] of Object.entries(lines)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), `${texts.join("\n")}\n`);
    }
    const places = placesIn(settings, root, TOOL);
    for (const { id, file, text, first, last } of planted.filter(({ id }) => id)) {
      assert.ok(places.some((place) => place.id === id && place.file === file && place.line >= first && place.line <= last), `${id} in ${file}: ${text}`);
      const { owner } = settings.decisions.find((each) => each.id === id);
      for (const each of [owner].flatMap((one) => (typeof one === "string" ? one : Object.values(one)))) assert.ok(messageOf(settings, id).includes(each.replace("#", ", ")), `the message for ${file} names ${each}`);
    }
    assert.deepEqual(places.filter(({ file }) => RIGHT.some(([right]) => right === file)), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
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
  assert.ok(crates.includes("engine-core") && types.includes("PlayState"), "the words come from the code");
  const words = ["bossylights", "ui/src", "harness", "shell/", "play", "plays", "cue", "cues", "fixture", "fixtures", "dmx", "blackout", "song", "songs", ...types, ...crates.flatMap((name) => [name, name.replaceAll("-", "_")])];
  const known = new RegExp(`(?<![\\w-])(${words.join("|")})(?![\\w-])`, "i");
  const found = readdirSync("design").filter((file) => /\.\w+$/.test(file) && !OF_THE_PROJECT.includes(file))
    .flatMap((file) => readFileSync(join("design", file), "utf8").split("\n").flatMap((line, at) => known.exec(line)?.slice(1).map((word) => `design/${file}:${at + 1}: ${word}`) ?? []));
  assert.deepEqual(found, []);
});
