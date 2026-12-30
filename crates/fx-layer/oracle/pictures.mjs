// The pictures of a layer as the mockup calculates them (theorylab/src/round4/fxrun.js). It shares no code with the crate.
// Use: node crates/fx-layer/oracle/pictures.mjs   It writes crates/fx-layer/reference/pictures.json.
import fs from "node:fs";
import { newFx, runner } from "../../../theorylab/src/round4/fxrun.js";
import { draw, make } from "../../../theorylab/src/round4/scripts.js";
import { quiet } from "../../../theorylab/src/round4/music.js";

const CASES = [
  {}, { back: true, round: 2 }, { order: "Ping-pong", round: 2 }, { order: "Once", round: 2 }, { order: "Once", back: true, round: 2 }, { hold: 0.5 }, { hold: 0.75, order: "Ping-pong", round: 2 },
  { fadeIn: 1 }, { fadeOut: 0.5 }, { fadeIn: 0.25, fadeOut: 2, hold: 1 }, { x: 1 }, { x: -2, y: 1 }, { background: [0, 0.2, 1] }, { background: [1, 1, 1], x: 5, fadeIn: 0.5 }, { per: "Seconds", hold: 0.5, fadeOut: 0.5, back: true, round: 2 },
];
const COLUMNS = 3, ROWS = 2, COLOURS = [[1, 0.4, 0], [0, 1, 0]], cells = (p) => Array.from({ length: COLUMNS * ROWS }, (_, i) => [p[i * 4], p[i * 4 + 1], p[i * 4 + 2]]);
const cases = CASES.map((settings) => {
  const fx = newFx("Intensity/Chase"), [layer] = fx.layers; Object.assign(layer, { colours: COLOURS, settings: { beats: "2" } }, settings);
  const run = runner(), live = make(layer.script, COLUMNS, ROWS, layer.settings, COLOURS, layer), frames = [];
  for (let n = 0; n < 75; n++) { const now = quiet(n / 15, 120), at = settings.per === "Seconds" ? now.time : now.beat; frames.push({ at, live: cells(draw(live, now)), shown: cells(run.picture(fx, COLUMNS, ROWS, now)) }); }
  return { settings: { order: "Loop", back: false, round: 8, hold: 0, fadeIn: 0, fadeOut: 0, x: 0, y: 0, background: null, ...settings, ...(settings.background ? { background: settings.background.map((v) => Math.round(v * 255)) } : {}) }, frames };
});
// the clock of a script: 2 seconds at 90 beats, then 1 second at 150 beats with 2 times the speed
const clock = ["Beats", "Seconds"].map((per) => { const one = make("Intensity/Chase", 1, 1, {}, COLOURS, { speed: 1, per }), at = []; let beat = 0; for (let n = 0; n <= 90; n++) { const bpm = n <= 60 ? 90 : 150; if (n) beat += bpm / 60 / 30; if (n === 61) one.look.speed = 2; draw(one, quiet(beat, bpm, n / 30)); at.push([n / 30, beat, bpm, n <= 60 ? 1 : 2, one.ms / 1000, one.elapsed, one.beats]); } return { per, at }; });
fs.writeFileSync(new URL("../reference/pictures.json", import.meta.url), `${JSON.stringify({ columns: COLUMNS, cases, clock }).replaceAll('{"settings"', '\n{"settings"')}\n`);
console.log(`${cases.length} cases`);
process.exit(0);
