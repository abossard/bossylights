// #386 ux-fable: the shared scenarios S1 to S10 and the show-off scenarios B1 to B3 (beginner) and X1 to X3 (expert).
// Run from the repo root:  node research/386-apc-midi/fable/scenarios.spec.mjs [prototype.html]
// Every input goes through window.apc.input as the real APC mini mk2 sends it. Time is a fake clock, so taps and holds are exact.
// It never asks for MIDI access: the real device is not touched.
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(process.argv[2] || path.join(dir, "prototype.html"));
mkdirSync(path.join(dir, "shots"), { recursive: true });

// ---- where things are on the surface (concept.md, "The surface")
const L = { mover: 0, ball: 1, rows: 2, uv: 3, strobe: 4, haze: 5 };           // a light is a column
const cell = (light, look) => (7 - look) * 8 + light;                           // a look is a row, look 0 at the top
const lookPad = look => (7 - look) * 8 + 7;                                     // the right pad column: the looks
const strip = (x, y) => y * 8 + x;                                              // inside a light: column x, pad y from the bottom
const barsPad = n => (7 - ((n - 1) & 7)) * 8 + ((n - 1) >> 3);                  // a look is held: pad n is n bars
const DOOR = 56, stepPad = i => 57 + i, page = k => 100 + k, red = light => 100 + light;
const T = { UNDO: 112, CLEAR: 113, RELEASE: 114, BLACKOUT: 115, AUTO: 116, TAP: 117, BACK: 118, GO: 119 };
const B = { DIM: 0, LOW: 1, HALF: 2, FULL: 6, PULSE8: 8, PULSE4: 9, PULSE2: 10, BLINK16: 12, BLINK8: 13, BLINK4: 14 };
const C = { WHITE: 3, RED: 72, YELLOW: 13, GREEN: 21, CYAN: 37, BLUE: 45, MAGENTA: 53, WARM: 8 };

const browser = await chromium.launch();
const page0 = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page0.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
page0.on("pageerror", e => errors.push("PAGE ERROR " + e.message));
await page0.clock.install({ time: 0 });
await page0.goto("file://" + file);
await page0.clock.pauseAt(1000);                                            // from here on time moves only when the script says so
await page0.clock.runFor(200);

const run = ms => page0.clock.runFor(ms);
const input = d => page0.evaluate(d => window.apc.input(d), d);
const down = n => input([0x90, n, 127]), up = n => input([0x80, n, 0]);
const press = async (n, ms = 60) => { await down(n); await run(ms); await up(n); await run(40); };
const hold = async (n, fn) => { await down(n); await run(400); await fn(); await up(n); await run(50); };
const cc = (fader, v) => input([0xB0, 48 + fader, v]);
const state = () => page0.evaluate(() => window.apc.state());
const leds = async () => Object.fromEntries((await page0.evaluate(() => window.apc.leds())).map(l => [l.note, l]));
const reset = async example => { await page0.evaluate(e => window.apc.reset(e), !!example); await run(60); };
const shot = async (name, phase = 0.28) => {                                    // a picture a quarter into a beat: blinking pads are on, pulsing pads are bright
  await page0.evaluate(() => window.scrollTo(0, 0)); await run(120); const t = await page0.evaluate(() => window.apc.state().tempo);
  await run(Math.round(((phase - t.phase + 1) % 1) * 60000 / t.bpm));
  await page0.screenshot({ path: path.join(dir, "shots", name + ".png") });
};
const afterBeat = async () => { const t = (await state()).tempo; await run(Math.round((1 - t.phase) * 60000 / t.bpm) + 12); };      // wait until just after a beat
const tapTempo128 = async () => { for (const gap of [0, 468, 469, 469, 469]) { await run(gap); await down(T.TAP); await up(T.TAP); } };

let failed = 0, passed = 0, scenario = "";
const check = (what, ok, detail) => { if (ok) { passed++; console.log(`  pass  ${scenario}  ${what}`); } else { failed++; console.log(`  FAIL  ${scenario}  ${what}${detail === undefined ? "" : "  -> " + JSON.stringify(detail)}`); } };
const begin = (id, title) => { scenario = id; console.log(`\n${id}  ${title}`); };
const rowsLit = s => Object.entries(s.dmx).some(([k, v]) => /^[2-5]\./.test(k) && v > 0);
const emitters = s => ["1.6", "1.14", "1.36", "1.27", "1.81", "1.82", "1.83", "1.84", "1.85"].map(k => s.dmx[k]).concat(rowsLit(s) ? [1] : []);
const dark = s => emitters(s).every(v => v === 0);
const projectOf = s => JSON.stringify([s.setups, s.looks]);

// =====================================================================================================================
begin("S1", "Lock onto the Mover, Colour Red, Tilt 30 %, save the setup");
await reset();
await press(cell(L.mover, 0));                                                  // one press on a free pad of the Mover: inside
let s = await state(), l = await leds();
check("locked on the Mover", s.locked && s.locked.light === "mover", s.locked);
check("LEDs show the lock: the white way out blinks on the beat", l[DOOR].colour === C.WHITE && l[DOOR].channel === B.BLINK4, l[DOOR]);
check("the light woke: spot dimmer 255 in DMX", s.dmx["1.6"] === 255, s.dmx["1.6"]);
await shot("S1-1-inside-the-mover");
await cc(1, 80);                                                                // fader 2 = Tilt. It is somewhere: nothing may jump
s = await state();
check("fader 2 touched before pick-up: tilt does not jump", s.dmx["1.3"] === 128, s.dmx["1.3"]);
await cc(1, 50); await cc(1, 38);                                               // it crossed the value: picked up. 38 of 127 = 30 %
s = await state();
check("Tilt 30 %", s.locked.values.Tilt === 76 && s.dmx["1.3"] === 76, [s.locked.values.Tilt, s.dmx["1.3"]]);
await press(page(1));                                                           // red button 2: the second page of the Mover
await press(strip(3, 2));                                                       // Color wheel: the red pad
s = await state(); l = await leds();
check("Colour Red (Color wheel, range 14 to 22)", s.locked.values["Color wheel"] === 18 && s.dmx["1.8"] === 18, s.locked.values);
check("the red pad of the colour wheel is lit red and full", l[strip(3, 2)].colour === C.RED && l[strip(3, 2)].channel === B.FULL, l[strip(3, 2)]);
await shot("S1-2-colour-red");
await press(DOOR);                                                              // the white corner pad: keep it, step out
s = await state(); l = await leds();
check("saved setup holds the values", s.view === "looks" && s.setups.length === 1 && s.setups[0].steps[0].Tilt === 76 && s.setups[0].steps[0]["Color wheel"] === 18, s.setups[0]);
check("DMX still shows them (no change on stage at the save)", s.dmx["1.3"] === 76 && s.dmx["1.8"] === 18 && s.dmx["1.6"] === 255);
check("LEDs show the save: the pad is red and full, the red lamp under the Mover says your hand holds it", l[cell(L.mover, 0)].colour === C.RED && l[cell(L.mover, 0)].channel === B.FULL && l[red(L.mover)].colour === 1, [l[cell(L.mover, 0)], l[red(L.mover)]]);
await shot("S1-3-saved");

// =====================================================================================================================
begin("S2", "Ball heads blue, Plasma on the four rows, a look from the three saved setups on a pad");
await run(400);
await press(cell(L.ball, 1));
await press(strip(5, 5));                                                       // All heads colour: the blue pad
s = await state();
check("ten heads blue in DMX", [...Array(10).keys()].every(h => s.dmx["1." + (31 + 7 + h * 4 + 2)] === 255 && s.dmx["1." + (31 + 7 + h * 4)] === 0));
await press(DOOR); await run(400);
await press(cell(L.rows, 2));
await press(page(1));                                                           // the Effect page of the rows
await press(strip(0, 3));                                                       // Effect: Plasma
s = await state();
check("Plasma on the rows", s.locked.effect === "Plasma" && rowsLit(s), s.locked);
await run(700); await shot("S2-1-plasma-on-the-rows");
await press(DOOR); await run(400);
for (const [light, look] of [[L.mover, 0], [L.ball, 1], [L.rows, 2]]) {         // carry: hold a saved pad, press the free pad in look 4
  await hold(cell(light, look), async () => {
    l = await leds();
    if (light === L.mover) { check("while a pad is held, the free pads of its light blink: press here", l[cell(light, 3)].channel === B.BLINK8, l[cell(light, 3)]); await shot("S2-2-carry"); }
    await press(cell(light, 3));
  });
}
s = await state();
const look4 = s.looks.find(k => k.look === 4);
check("look 4 exists on its pad, made of the Mover, Ball and Rows setups", !!look4 && look4.pad === lookPad(3) && ["mover", "ball", "rows"].every(id => look4.parts[id]), look4 && Object.keys(look4.parts));
check("they are the saved setups themselves, not copies", !!look4 && look4.parts.mover.setup === s.looks.find(k => k.look === 1).parts.mover.setup && look4.parts.rows.setup === s.looks.find(k => k.look === 3).parts.rows.setup);
await press(T.RELEASE);
await press(lookPad(3));
s = await state(); l = await leds();
check("pressing the pad plays all three setups", s.playing.look === 4 && ["mover", "ball", "rows"].every(id => s.playing.cells.some(c => c.light === id && c.look === 4 && c.wins)), s.playing);
check("DMX: Mover tilt and red, Ball blue, rows lit", s.dmx["1.3"] === 76 && s.dmx["1.8"] === 18 && s.dmx["1.40"] === 255 && rowsLit(s));
check("the look pad is full, its three pads are full", l[lookPad(3)].channel === B.FULL && [L.mover, L.ball, L.rows].every(x => l[cell(x, 3)].channel === B.FULL));
await run(500); await shot("S2-3-look-4-plays");

// =====================================================================================================================
begin("S3", "Three looks, 128 BPM, on the timeline with 4 beats each");
await reset();
for (const [light, look] of [[L.uv, 0], [L.strobe, 1], [L.rows, 2]]) { await press(cell(light, look)); await press(DOOR); await run(400); }
await press(T.RELEASE);
await tapTempo128();                                                            // five taps, 468.75 ms apart
await hold(lookPad(0), async () => {
  l = await leds();
  check("a held look shows its bars on the pads, in green", l[barsPad(1)].colour === C.GREEN && l[barsPad(1)].channel === B.FULL && l[barsPad(2)].channel === B.DIM, [l[barsPad(1)], l[barsPad(2)]]);
  await press(barsPad(2)); await shot("S3-1-a-look-is-held-two-bars"); await press(barsPad(1));
});
for (const k of [1, 2]) await hold(lookPad(k), async () => { await press(barsPad(1)); });
s = await state();
check("tempo 128 BPM, from the taps", s.tempo.bpm === 128 && s.tempo.source === "tap", s.tempo);
check("three looks on the timeline, 4 beats each", s.timeline.length === 3 && s.timeline.every(t => t.beats === 4), s.timeline);

// =====================================================================================================================
begin("S4", "Run: Go, Go, Back, Go, release everything");
await press(T.RELEASE);
s = await state();
const haze0 = [s.dmx["1.25"], s.dmx["1.26"]], seen = [];
for (const [button, want] of [[T.GO, 1], [T.GO, 2], [T.BACK, 1], [T.GO, 2]]) {
  await down(button); s = await state(); l = await leds(); await up(button);   // read in the same instant: the press is in the next frame
  seen.push(s.playing.look);
  check(`${button === T.GO ? "Go" : "Back"}: look ${want} plays at once, its pad is full`, s.playing.look === want && l[lookPad(want - 1)].channel === B.FULL, s.playing.look);
  if (want === 1) check("look 1 on stage: UV at 255, strobe dark", s.dmx["1.27"] === 255 && s.dmx["1.81"] === 0);
  if (want === 2) check("look 2 on stage: strobe white, UV dark again", s.dmx["1.81"] === 255 && s.dmx["1.27"] === 0);
  await run(300);
}
await shot("S4-1-go-go-back-go");
await press(T.RELEASE);
s = await state(); l = await leds();
check("release: nothing plays, the rig is dark", s.playing.look === null && dark(s), emitters(s));
check("haze untouched from start to end", s.dmx["1.25"] === haze0[0] && s.dmx["1.26"] === haze0[1] && haze0[0] === 0);
check("the RELEASE lamp is off: nothing left in the hand", l[T.RELEASE].colour === 0);
await shot("S4-2-released-dark");

// =====================================================================================================================
begin("S5", "Safety: fader 1 high, another light whose value is low, move fader 1 a little");
await reset();
await press(cell(L.uv, 0));                                                     // inside the UV wash: fader 1 = Dimmer, woken to 100 %
await cc(0, 127); await cc(0, 120);                                             // fader 1 is high, and it has the dimmer
s = await state();
check("fader 1 high: UV dimmer follows it (120 of 127)", s.dmx["1.27"] === 241, s.dmx["1.27"]);
await press(DOOR); await run(400);
await press(cell(L.haze, 0));                                                   // inside the Haze: fader 1 = Haze, value 0
await cc(0, 118); await cc(0, 115);
s = await state(); l = await leds();
check("no jump: haze stays 0 while fader 1 moves at 115", s.dmx["1.25"] === 0 && s.faders.pickedUp[0] === false, [s.dmx["1.25"], s.faders.pickedUp[0]]);
check("the white pad above fader 1 shows where the fader stands", l[strip(0, 5)].colour === C.WHITE && l[strip(0, 5)].channel === B.PULSE8, l[strip(0, 5)]);
await shot("S5-1-white-is-your-fader");
await cc(0, 60); s = await state();
check("still no jump on the way down (60)", s.dmx["1.25"] === 0);
await cc(0, 0); await cc(0, 30); s = await state();
check("picked up at the value, then it follows: haze 30 of 127", s.dmx["1.25"] === 60 && s.faders.pickedUp[0] === true, s.dmx["1.25"]);
await press(T.RELEASE);                                                         // drop it: nothing kept, haze back to 0
s = await state();
check("RELEASE drops it: haze 0, nothing saved", s.dmx["1.25"] === 0 && s.view === "looks" && s.setups.length === 1);
await reset(); await cc(L.uv, 40); l = await leds();                             // on the sheet white means the same (found by ux-gemini, D2)
check("sheet: a moved fader shows white in its column", l[strip(L.uv, 2)].colour === C.WHITE && l[strip(L.uv, 2)].channel === B.PULSE8, l[strip(L.uv, 2)]);
await press(strip(L.uv, 2)); s = await state();
check("sheet: pressing that white pad takes hold of the level. It does not step inside the light and the stage stays dark", s.view === "looks" && s.faders.pickedUp[L.uv] === true && s.faders.groupMasters.uv === 80 && s.dmx["1.27"] === 0, [s.view, s.faders.groupMasters.uv, s.dmx["1.27"]]);

// =====================================================================================================================
begin("S6", "A wrong press in every mode: refused, visibly, and nothing changes");
await reset();
await press(cell(L.mover, 0)); await press(DOOR); await run(400); await press(T.RELEASE);
s = await state(); const before = projectOf(s);
const refusedPad = async (note, why) => { await down(note); l = await leds(); await up(note); check(`${why}: the pad answers in fast red`, l[note].colour === C.RED && l[note].channel === B.BLINK16, l[note]); await run(500); };
const refusedButton = async (note, why) => { await down(note); l = await leds(); await up(note); check(`${why}: its lamp blinks`, l[note].colour === 2, l[note]); await run(500); };
await refusedPad(cell(6, 2), "Looks: a pad in the column with no light");
await refusedPad(lookPad(5), "Looks: the pad of a look that does not exist");
await refusedButton(red(L.ball), "Looks: give back a light that the hand does not hold");
await refusedButton(T.BACK, "Looks: Back when nothing runs");
await refusedButton(T.BLACKOUT, "Looks: Blackout when nothing is lit");
await down(cell(L.mover, 0)); await run(400);                                   // carry onto another kind of light
await down(cell(L.ball, 0)); l = await leds();
check("Carry: a Mover setup onto the Ball: the pad answers in fast red", l[cell(L.ball, 0)].colour === C.RED && l[cell(L.ball, 0)].channel === B.BLINK16, l[cell(L.ball, 0)]);
for (let i = 0; i < 12; i++) { await run(16); if (await page0.evaluate(n => !!document.querySelector(`[data-note="${n}"]`).style.background, cell(L.ball, 0))) break; }
await page0.screenshot({ path: path.join(dir, "shots", "S6-1-refused.png") });      // the red pad, and the reason on the screen
check("the screen says why", (await page0.textContent("#hint")).includes("does not fit"));
await up(cell(L.ball, 0)); await up(cell(L.mover, 0)); await run(500);
await press(cell(L.uv, 3));                                                     // inside a light
await refusedPad(strip(6, 2), "Inside: a pad where this page has no strip");
await refusedPad(stepPad(3), "Inside: a step far beyond the next free one");
await refusedButton(page(6), "Inside: a page this light does not have");
await press(T.RELEASE); await press(cell(L.mover, 4)); await press(page(4));    // the Mover's "Automatic Shows & Reset" (found by ux-gemini, D5)
const sent = []; for (const [x, y] of [[5, 0], [5, 3], [5, 6], [6, 0], [6, 1], [6, 2], [6, 3]]) { await press(strip(x, y)); sent.push((await state()).dmx["1.23"]); }
check("no pad of the Mover can send its reset range (231 to 240)", sent.every(b => b < 231 || b > 240) && sent.some(b => b > 0), sent);
await refusedPad(strip(6, 4), "Inside: the place where a reset pad would be");
await press(T.RELEASE);
await press(red(7)); s = await state(); l = await leds();                       // LIVE from the device: the red button under the looks (asked for by ux-gemini, D3)
check("LIVE by one press on the device, its lamp is on", s.live === true && l[red(7)].colour === 1);
await refusedPad(cell(L.rows, 0), "LIVE: stepping inside a light");
await press(cell(L.mover, 0)); await press(cell(L.mover, 0)); s = await state();
check("LIVE: pressing a saved pad twice in time with the music does not step inside it", s.view === "looks");
await press(T.RELEASE);
await refusedButton(T.CLEAR, "LIVE: Clear");
await refusedButton(T.UNDO, "LIVE: Undo");
await hold(lookPad(0), async () => { await refusedPad(barsPad(5), "LIVE: changing the length of a look"); });
await down(red(7)); l = await leds(); await up(red(7)); s = await state();
check("LIVE: a short press does not unlock, the lamp blinks no", s.live === true);
await run(500); await down(red(7)); await run(400); await up(red(7)); s = await state();
check("LIVE: holding the button unlocks", s.live === false);
await press(T.RELEASE);
s = await state();
check("after every wrong press the project is exactly as before", projectOf(s) === before);

// =====================================================================================================================
begin("S7", "A beginner's first 2 minutes: what the lit pads say at each step (the argument is in concept.md)");
await reset(); l = await leds();
const lit = m => Object.values(m).filter(x => x.colour > 0);
check("empty show: only free pads glow (6 lights x 8, dim). Of the buttons only the beat lamp can be lit", lit(l).filter(x => x.note < 64).length === 48 && lit(l).filter(x => x.note < 64).every(x => x.channel === B.DIM) && lit(l).filter(x => x.note >= 100).every(x => x.note === T.TAP));
await shot("S7-1-empty-show");
await press(cell(L.rows, 0)); l = await leds(); s = await state();
check("one press: the rows are lit on stage and exactly one pad blinks, the way out", rowsLit(s) && lit(l).filter(x => x.note < 64 && x.channel >= 11).length === 1 && l[DOOR].channel === B.BLINK4);
await press(strip(0, 5)); s = await state();
check("a colour pad: the stage answers at once (blue pixels)", s.dmx["2.3"] === 255 && s.dmx["2.1"] === 0, [s.dmx["2.1"], s.dmx["2.3"]]);
await shot("S7-2-inside-the-rows");
await press(DOOR); l = await leds();
check("the blinking pad: back on the sheet, the pad is full, a look pad appeared, GO and UNDO are lit", l[cell(L.rows, 0)].channel === B.FULL && l[lookPad(0)].colour > 0 && l[T.GO].colour === 1 && l[T.UNDO].colour === 1);
await press(lookPad(0)); s = await state();
check("the look pad plays the look", s.playing.look === 1);
await shot("S7-3-first-look");

// =====================================================================================================================
begin("S8", "Compose a look the Bossylights way: a step, a sequence of 3 steps, a pattern with colours from a step");
await reset();
await press(cell(L.mover, 0)); await press(strip(2, 3));                        // Mover: a position on the stage field
await press(page(1)); await press(strip(3, 2)); await press(DOOR); await run(400);   // and red from the colour wheel: one step
await press(cell(L.ball, 0)); await press(strip(5, 5));                         // Ball step 1: blue
await press(stepPad(1)); await press(strip(5, 0));                              // step 2 (a copy of step 1): red
await press(stepPad(2)); await press(strip(5, 3));                              // step 3: green
s = await state();
check("inside the Ball: three steps, the third open", s.locked.steps === 3 && s.locked.step === 3, s.locked);
await shot("S8-1-ball-three-steps");
await press(DOOR); await run(400);
await press(cell(L.rows, 0)); await press(strip(0, 4)); await press(strip(2, 6));   // Rows: the step lends two colours, cyan and magenta
await press(page(1)); await press(strip(0, 3)); await press(DOOR); await run(400);  // the pattern: Plasma
s = await state();
const look1 = s.looks.find(k => k.look === 1), P = look1 && look1.parts;
check("the look holds a step for the Mover", !!P && P.mover.kind === "step" && P.mover.steps.length === 1 && P.mover.steps[0].sets.includes("Tilt") && P.mover.steps[0].sets.includes("Color wheel"), P && P.mover);
check("the step sets only what was touched (no gobo, no prism, no strobe): it stacks by property", !!P && !P.mover.steps[0].sets.some(n => /gobo|Prism|Stroboscope|macro/i.test(n)), P && P.mover.steps[0].sets);
check("a sequence of 3 steps for the Ball, one beat each, looping", !!P && P.ball.kind === "sequence" && P.ball.steps.length === 3 && P.ball.sequence.beatsPerStep === 1 && P.ball.sequence.loop === true, P && P.ball.sequence);
check("a pattern on the rows that takes its 2 colours from a step", !!P && P.rows.kind === "pattern" && P.rows.pattern.kind === "Plasma" && P.rows.pattern.colours.from === "step" && P.rows.pattern.colours.count === 2, P && P.rows.pattern);
await press(T.RELEASE); await afterBeat(); await press(lookPad(0));
const blueOfHead1 = async () => (await state()).dmx["1.40"], seq = [];
for (let i = 0; i < 4; i++) { seq.push(await blueOfHead1()); await run(Math.round(60000 / 124)); }
check("the Ball walks its steps on the beat: blue, red, green, blue", seq[0] === 255 && seq[1] === 0 && seq[2] === 0 && seq[3] === 255, seq);
await shot("S8-2-the-look-plays");
// each part can be changed later on its own
const dbl = async n => { await press(n); await press(n); };
await run(500); await dbl(cell(L.rows, 0)); await press(strip(0, 2)); await press(DOOR); await run(500);     // only the first colour of the step: yellow
let s2 = await state(), R = s2.looks.find(k => k.look === 1).parts.rows;
check("change only the colours: the pattern is untouched", R.pattern.kind === "Plasma" && JSON.stringify(R.pattern.settings) === JSON.stringify(P.rows.pattern.settings) && R.steps[0].values["Colour 1"] !== P.rows.steps[0].values["Colour 1"], R.steps[0].values);
await dbl(cell(L.rows, 0)); await press(page(1)); await press(strip(1, 3)); await press(DOOR); await run(500);      // only the measure of the pattern: 8 beats
s2 = await state(); const R2 = s2.looks.find(k => k.look === 1).parts.rows;
check("change only the pattern: the colours are untouched", R2.pattern.measureBeats === 8 && JSON.stringify(R2.steps) === JSON.stringify(R.steps), R2.pattern);
await dbl(cell(L.ball, 0)); await press(stepPad(1)); await press(strip(5, 6)); await press(DOOR); await run(500);     // only step 2 of the Ball: magenta
s2 = await state(); const Bq = s2.looks.find(k => k.look === 1).parts.ball;
check("change only one step of the sequence", Bq.steps.length === 3 && JSON.stringify(Bq.steps[0]) === JSON.stringify(P.ball.steps[0]) && JSON.stringify(Bq.steps[2]) === JSON.stringify(P.ball.steps[2]) && JSON.stringify(Bq.steps[1]) !== JSON.stringify(P.ball.steps[1]));
check("the Mover step was never touched by any of it", JSON.stringify(s2.looks.find(k => k.look === 1).parts.mover) === JSON.stringify(P.mover));

// =====================================================================================================================
begin("S9", "A show for one song: intro, build, drop, break, outro on the timeline, in beats from the tempo");
await reset();
const parts = [[L.rows, 8], [L.uv, 8], [L.strobe, 16], [L.ball, 8], [L.mover, 8]];
for (let k = 0; k < 5; k++) { await press(cell(parts[k][0], k)); await press(DOOR); await run(400); }
await press(T.RELEASE);
await tapTempo128();
for (let k = 0; k < 5; k++) await hold(lookPad(k), async () => {
  await press(red(k));                                                           // while a look is held, the red buttons name the part: Intro, Build, Drop, Break, Outro
  await press(barsPad(parts[k][1]));                                             // and the pads are its bars
  if (k === 2) { l = await leds(); check("Drop held: 16 bars lit, two columns of eight", l[barsPad(16)].channel === B.FULL && l[barsPad(17)].channel !== B.FULL); await shot("S9-1-drop-16-bars"); }
});
await press(T.RELEASE);
s = await state(); l = await leds();
check("the song has one show", s.show.oneShowPerSong === true && s.show.song.title === "Animals" && s.show.song.bpm === 128, s.show.song);
check("five parts in order, named", s.show.parts.map(p => p.part).join() === "Intro,Build,Drop,Break,Outro", s.show.parts.map(p => p.part));
check("timing in beats from the tempo: 32, 32, 64, 32, 32 beats at 128 BPM (15 s, 15 s, 30 s ...)", s.show.parts.map(p => p.beats).join() === "32,32,64,32,32" && s.show.parts[0].seconds === 15 && s.tempo.bpm === 128, s.show.parts);
check("the look pads carry the colours of the parts", [C.CYAN, C.YELLOW, C.MAGENTA, C.BLUE, C.GREEN].every((c, k) => l[lookPad(k)].colour === c), [0, 1, 2, 3, 4].map(k => l[lookPad(k)].colour));
await press(cell(L.uv, 6)); await press(DOOR); await run(400); await press(T.RELEASE);      // a look without a name: a shelf for the hand
s = await state();
check("a look without a name is kept, but is not a part of the song", s.looks.length === 6 && s.show.parts.length === 5);
const walked = [];
for (let i = 0; i < 6; i++) { await press(T.GO); walked.push((await state()).playing.look); }
check("Go walks the parts, and after the last one it is back before the first", walked.join() === "1,2,3,4,5," , walked);
await hold(lookPad(1), async () => { l = await leds(); check("a held look shows its fade in the seventh column, a cut by default", l[strip(6, 7)].colour === C.CYAN && l[strip(6, 7)].channel === B.FULL && l[strip(6, 3)].channel === B.LOW); await press(strip(6, 3)); });      // Build comes in over 4 beats (the fade row is ux-gemini's idea)
await press(T.RELEASE); await afterBeat(); await press(T.GO); s = await state();
check("Intro on stage: the rows at full", s.playing.look === 1 && s.dmx["2.4"] === 255, s.dmx["2.4"]);
await press(T.GO); await run(Math.round(60000 / 128 * 2) - 100); s = await state();
check("Go into Build with a fade of 4 beats: after 2 beats the rows are half way down and the UV half way up", s.playing.look === 2 && s.dmx["2.4"] > 100 && s.dmx["2.4"] < 155 && s.dmx["1.27"] > 100 && s.dmx["1.27"] < 155 && s.looks[1].fadeBeats === 4, [s.dmx["2.4"], s.dmx["1.27"]]);
await run(Math.round(60000 / 128 * 2) + 60); s = await state();
check("after 4 beats the fade is done: rows dark, UV full", s.dmx["2.4"] === 0 && s.dmx["1.27"] === 255, [s.dmx["2.4"], s.dmx["1.27"]]);
await press(T.RELEASE);
await press(T.AUTO); await run(100); s = await state();
check("AUTO: the show runs itself from the first part, at show rank", s.playing.look === 1 && s.playing.by === "show" && s.playing.onTheBeat === true, s.playing);
await run(15000); s = await state(); l = await leds();
check("after 32 beats (15 s at 128 BPM) the show is at Build, and its pad pulses on the beat", s.playing.look === 2 && l[lookPad(1)].channel === B.PULSE4, [s.playing.look, l[lookPad(1)]]);
await shot("S9-2-the-show-runs");
await run(15000); s = await state();
check("after 64 beats it is at the Drop", s.playing.look === 3);
await press(T.AUTO); await press(T.RELEASE);

// =====================================================================================================================
begin("S10", "Busk the song: looks on pads, group masters on faders, speed, a bump, Blackout, Master, who wins on the LEDs");
await reset(true);                                                              // the example show for the song: five parts, 128 BPM
await press(T.AUTO); await run(300);
s = await state();
check("the show runs: Intro at show rank (rows and haze)", s.playing.by === "show" && s.whoWins.perLight.rows.Level === "show" && s.dmx["1.25"] > 0, s.playing);
await press(cell(L.mover, 4));                                                  // your hand: the Mover pad of the Outro, over the show
s = await state(); l = await leds();
check("hand over show: the Mover is yours, the rows stay with the show", s.whoWins.perLight.mover["Spot: Dimmer"] === "hand" && s.whoWins.perLight.rows.Level === "show" && s.dmx["1.6"] === 255, s.whoWins.perLight.mover);
check("who wins on the LEDs: the red lamp under the Mover is on, RELEASE is lit", l[red(L.mover)].colour === 1 && l[red(L.rows)].colour === 0 && l[T.RELEASE].colour === 1);
await down(cell(L.strobe, 2)); await run(450); s = await state();                // a bump: hold the strobe pad of the Drop
check("a bump: the strobe flashes while the pad is held", s.dmx["1.81"] === 255 && s.dmx["1.86"] > 8, [s.dmx["1.81"], s.dmx["1.86"]]);
await shot("S10-1-hand-over-show-and-a-bump");
await up(cell(L.strobe, 2)); s = await state();
check("and is gone when the finger lifts", s.dmx["1.81"] === 0 && s.dmx["1.86"] === 0);
await cc(L.rows, 127); await cc(L.rows, 64);                                    // group master of the rows on the fader under them
s = await state(); l = await leds();
check("group master: fader 3 takes the rows to half, picked up at the top first", s.faders.groupMasters.rows === 129 && Math.max(...Object.entries(s.dmx).filter(([k]) => /^[2-5]\./.test(k)).map(e => e[1])) <= 129, s.faders.groupMasters);
check("the column above the moving fader shows its level for a moment", l[strip(L.rows, 0)].colour === C.YELLOW && l[strip(L.rows, 0)].channel === B.FULL && l[strip(L.rows, 7)].channel === B.DIM);
await cc(7, 64); await cc(7, 95);                                               // fader 8: the speed of sequences and effects, in steps of the beat
s = await state();
check("speed: double, a whole factor of the beat", s.playing.speed === 2, s.playing.speed);
await run(1000);
await down(T.BLACKOUT); await run(450); s = await state(); l = await leds();     // Blackout: dark while held
check("Blackout held: every light dark, haze not touched, the lamp blinks", dark(s) && s.dmx["1.25"] > 0 && l[T.BLACKOUT].colour === 2, emitters(s));
await up(T.BLACKOUT); s = await state();
check("lifted: the light is back at once", s.dmx["1.6"] === 255 && rowsLit(s));
await cc(8, 127); await cc(8, 64); s = await state();
check("Master at half: a dimmer at 100 % sends 50 %, haze still its own", s.master === 129 && s.dmx["1.6"] === 129 && s.dmx["1.25"] === 115, [s.master, s.dmx["1.6"], s.dmx["1.25"]]);
await cc(8, 127);
await run(15000 - 3400); await run(1500);                                       // the show has moved on to Build, which has a Mover pad of its own
s = await state(); l = await leds();
check("the show moved on under the hand: Build runs, its Mover pad is half (covered), the hand's pad is full", s.playing.look === 2 && l[cell(L.mover, 1)].channel === B.HALF && l[cell(L.mover, 4)].channel === B.FULL, [s.playing.look, l[cell(L.mover, 1)], l[cell(L.mover, 4)]]);
await shot("S10-2-who-wins-on-the-pads");
await press(red(L.mover));                                                      // give the Mover back
s = await state(); l = await leds();
check("red button: the Mover is the show's again in the next frame", s.whoWins.perLight.mover["Spot: Dimmer"] === "show" && l[cell(L.mover, 1)].channel === B.FULL && l[red(L.mover)].colour === 0, s.whoWins.perLight.mover["Spot: Dimmer"]);
await press(T.RELEASE); s = await state();
check("RELEASE gives back the hand only: the show goes on", s.playing.look === 2 && s.playing.by === "show");
await press(T.AUTO); await press(T.RELEASE);

// =====================================================================================================================
begin("B1", "Beginner: light on stage with the first press, a saved look with four");
await reset();
await press(cell(L.ball, 0)); s = await state();
check("press 1 (any dim pad): that light is on, on stage", s.dmx["1.36"] === 255 && s.dmx["1.41"] === 255, [s.dmx["1.36"], s.dmx["1.41"]]);
await press(strip(5, 6)); s = await state();
check("press 2 (a coloured pad): the stage has that colour", s.dmx["1.38"] === 255 && s.dmx["1.40"] === 255 && s.dmx["1.39"] === 0);
await press(DOOR); await run(400); await press(lookPad(0)); s = await state();
check("press 3 (the blinking pad) and 4 (the pad that appeared on the right): a look, playing", s.looks.length === 1 && s.playing.look === 1 && s.dmx["1.38"] === 255);
await shot("B1-four-presses");

begin("B2", "Beginner: cannot break anything. 400 random presses and fader moves, then Undo brings every bit back");
await reset(true); await press(T.RELEASE);
s = await state(); const start = projectOf(s);
let seed = 386; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const anyNote = () => [rnd(64), rnd(64), rnd(64), 100 + rnd(8), 112 + rnd(8), 122][rnd(6)];
for (let i = 0; i < 400; i++) {
  if (rnd(5) === 0) { await cc(rnd(9), rnd(128)); continue; }
  const n = anyNote(); await down(n); await run([30, 120, 500][rnd(3)]); if (rnd(4) === 0) { const m = anyNote(); await down(m); await run(40); await up(m); } await up(n); await run([20, 200][rnd(2)]);
}
await up(T.CLEAR); await press(T.RELEASE); s = await state();
if (s.blackout) await press(T.BLACKOUT);
check("after the storm the desk is whole: a view, no error on the page", (s.view === "looks" || s.view === "light") && errors.length === 0, errors);
await shot("B2-after-400-random-presses");
for (let i = 0, n = (await state()).canUndo; i < n; i++) await press(T.UNDO);
s = await state();
check("Undo, as often as its lamp is lit: the show is exactly what it was", projectOf(s) === start && s.canUndo === 0);
await page0.click("#liveBtn"); await run(60);
for (let i = 0; i < 200; i++) { const n = anyNote(); await down(n); await run([30, 500][rnd(2)]); await up(n); await run(30); }
await press(T.RELEASE); s = await state(); if (s.blackout) await press(T.BLACKOUT);
check("LIVE: 200 more random presses change nothing in the show at all", projectOf(await state()) === start);
await page0.click("#liveBtn"); await run(60);

begin("B3", "Beginner: a great-looking song in the first minute. AUTO, and the pads keep time by themselves");
await reset(true);
await press(T.AUTO); await run(200); l = await leds(); s = await state();
check("one press on AUTO: the show plays, the Intro pad pulses on the beat, its pads are full", s.playing.look === 1 && l[lookPad(0)].channel === B.PULSE4 && l[cell(L.rows, 0)].channel === B.FULL);
const tapLamp = []; for (let i = 0; i < 8; i++) { tapLamp.push((await leds())[T.TAP].colour); await run(Math.round(60000 / 128 / 4)); }
check("the TAP lamp is the beat: on for the first quarter of every beat", tapLamp.filter(v => v === 1).length === 2 && tapLamp.filter(v => v === 0).length === 6, tapLamp);
await press(lookPad(2)); await run(900); s = await state();
check("a pad on the right: the show jumps to the Drop and goes on from there", s.playing.look === 3 && s.playing.by === "show" && s.dmx["1.81"] === 255);
await shot("B3-the-drop");
await press(T.AUTO); await press(T.RELEASE);

// =====================================================================================================================
begin("X1", "Expert: stack by property at speed. Two pads of one light both win; swap the colours, the motion stays");
await reset();
await press(cell(L.mover, 0)); await press(strip(5, 5)); await press(DOOR); await run(400);              // pad A: a position (with the dimmers that woke)
await press(cell(L.mover, 1)); await press(page(1)); await press(strip(4, 1));                           // pad B: colour wheel Blue ...
await down(T.CLEAR); await press(strip(1, 6)); await press(page(3)); await press(strip(2, 6)); await press(strip(4, 0)); await up(T.CLEAR);   // ... and nothing else: Clear takes the dimmers and the wash colour out
s = await state();
check("pad B sets one thing only: the colour wheel", JSON.stringify(Object.keys(s.locked.values)) === '["Color wheel"]', s.locked.values);
await press(DOOR); await run(400); await press(T.RELEASE);
await press(cell(L.mover, 0)); await run(400); await press(cell(L.mover, 1));
s = await state(); l = await leds();
check("both pads of the Mover are full: A wins the position and the dimmer, B wins the colour", l[cell(L.mover, 0)].channel === B.FULL && l[cell(L.mover, 1)].channel === B.FULL && s.dmx["1.8"] === 72 && s.dmx["1.1"] === (Math.round(5 / 6 * 65535) >> 8) && s.dmx["1.6"] === 255, [s.dmx["1.8"], s.dmx["1.1"], s.dmx["1.6"]]);
await shot("X1-1-two-pads-one-light");
await press(cell(L.rows, 0)); await press(page(1)); await press(strip(0, 3));                            // rows pad P: Plasma ...
await press(page(0)); await down(T.CLEAR); await press(strip(0, 0)); await press(strip(6, 0)); await up(T.CLEAR); await press(DOOR); await run(400);   // ... and no colour of its own
for (const [look, hue] of [[1, 4], [2, 6]]) { await press(cell(L.rows, look)); await press(strip(0, hue)); await press(DOOR); await run(400); }           // two colour steps: cyan, magenta
await press(red(L.rows)); await run(100);
await press(cell(L.rows, 0)); await run(400); await press(cell(L.rows, 1)); await run(600);
s = await state();
const pix = s => [s.dmx["2.1"], s.dmx["2.2"], s.dmx["2.3"]];
const cyanOnly = Object.entries(s.dmx).filter(([k]) => /^[2-5]\./.test(k)).every(([k, v]) => (+k.split(".")[1] - 1) % 4 === 0 ? v === 0 : true);
check("pattern from one pad, colours from another: Plasma in cyan (no red anywhere)", s.lights.find(x => x.id === "rows").effect === "Plasma" && cyanOnly && rowsLit(s), pix(s));
await press(cell(L.rows, 2)); await run(300); s = await state();
const magentaOnly = Object.entries(s.dmx).filter(([k]) => /^[2-5]\./.test(k)).every(([k, v]) => (+k.split(".")[1] - 1) % 4 === 1 ? v === 0 : true);
check("swap the step, the motion stays: Plasma in magenta, the pattern pad still wins", s.lights.find(x => x.id === "rows").effect === "Plasma" && magentaOnly && s.playing.cells.some(c => c.light === "rows" && c.look === 1 && c.wins), pix(s));
await shot("X1-2-swap-the-colours-the-motion-stays");

begin("X2", "Expert: a motorless fader, three ways, never a jump. Slide to the light, press white, or press a level");
await reset();
await press(cell(L.uv, 0));                                                     // UV dimmer woke at 100 %; fader 1 stands wherever
await cc(0, 40); s = await state(); l = await leds();
check("way 0, the trap: the fader at 31 % moves nothing, the light stays at 100 %", s.dmx["1.27"] === 255 && l[strip(0, 2)].colour === C.WHITE, s.dmx["1.27"]);
await press(strip(0, 2)); s = await state();                                    // press the white pad: the light comes to the fader, exactly
check("way 1, press white: the light comes to the fader (40 of 127), and now it follows", s.dmx["1.27"] === 80 && s.faders.pickedUp[0] === true, s.dmx["1.27"]);
await cc(0, 41); s = await state(); check("it follows from there, step by step", s.dmx["1.27"] === 82);
await press(strip(0, 6)); s = await state(); l = await leds();                   // press a level: a jump on purpose, the fader is left behind
check("way 2, press a level: full at once, on purpose. The fader is behind again and white says where", s.dmx["1.27"] === 255 && s.faders.pickedUp[0] === false && l[strip(0, 2)].colour === C.WHITE);
await cc(0, 90); s = await state(); check("moving it again changes nothing ...", s.dmx["1.27"] === 255);
await shot("X2-white-is-your-fader");
await cc(0, 127); await cc(0, 100); s = await state();
check("way 3, slide to the light: at the top it has it, then it follows down (100 of 127)", s.dmx["1.27"] === 201, s.dmx["1.27"]);
await press(T.RELEASE);
await press(cell(L.mover, 0));                                                  // fine: hold a pad, the fader under it trims (the idea is in ux-gemini's concept too)
await down(strip(3, 3)); s = await state(); const pan0 = [s.dmx["1.1"], s.dmx["1.2"]];      // fader 1 still stands at 100, far from the pan
await cc(0, 108); s = await state();
check("pin and trim: a field pad held, fader 1 moved 8 steps: pan moves by 1/127 of its range, in 16 bit, no pick-up needed", pan0[0] === 128 && pan0[1] === 0 && s.dmx["1.1"] === 130 && s.dmx["1.2"] === 4, [pan0, s.dmx["1.1"], s.dmx["1.2"]]);
await up(strip(3, 3)); await cc(0, 120); const after = await state();
check("pad lifted: the fader is an ordinary fader again and moves nothing until it reaches the value", after.dmx["1.1"] === 130 && after.dmx["1.2"] === 4);
await press(T.RELEASE);

begin("X3", "Expert: a four-step chase and a new look from old parts in seconds, counted in presses");
await reset();
let presses = 0; const p = async (n, ms) => { presses++; await press(n, ms); };
await p(cell(L.ball, 0)); await p(strip(5, 0)); await p(stepPad(1)); await p(strip(5, 2)); await p(stepPad(2)); await p(strip(5, 4)); await p(stepPad(3)); await p(strip(5, 6));
await p(page(4)); await p(strip(0, 1)); await p(DOOR);                          // Timing: half a beat a step
s = await state();
check("a four-colour chase on the Ball at half a beat a step: 11 presses", presses === 11 && s.setups[0].kind === "sequence" && s.setups[0].steps.length === 4 && s.setups[0].cells[0].beatsPerStep === 0.5, [presses, s.setups[0] && s.setups[0].cells]);
await run(400); await press(cell(L.uv, 1)); await press(DOOR); await run(400); await press(cell(L.rows, 2)); await press(page(1)); await press(strip(0, 4)); await press(DOOR); await run(400);
await press(T.RELEASE);
presses = 0;
for (const [light, look] of [[L.ball, 0], [L.uv, 1], [L.rows, 2]]) { presses += 2; await hold(cell(light, look), async () => { await press(cell(light, 5)); }); }
presses += 2; await hold(lookPad(5), async () => { await press(red(2)); presses++; await press(barsPad(16)); });
s = await state(); const drop = s.looks.find(k => k.look === 6);
check("a new part from three saved things, named Drop, 16 bars: 9 presses, no menu", presses === 9 && !!drop && drop.name === "Drop" && drop.beats === 64 && Object.keys(drop.parts).length === 3, [presses, drop && drop.name]);
await afterBeat(); await press(lookPad(5)); s = await state();
check("a press is in the next frame: the chase starts on its first colour", s.playing.cells.find(c => c.light === "ball").step === 1);
await run(Math.round(60000 / 124 * 0.5)); s = await state();
check("it plays: the chase is on its second colour after half a beat", s.playing.look === 6 && s.playing.cells.find(c => c.light === "ball").step === 2, s.playing.cells);
await press(cell(L.mover, 5));                                                  // tune in context: step inside the Mover while the new part plays
await press(lookPad(0)); s = await state(); l = await leds();
check("inside a light the right column is still the looks: another look plays, the Mover stays in the hand", s.locked && s.locked.light === "mover" && s.playing.look === 1 && l[lookPad(0)].channel === B.FULL && l[DOOR].colour === C.WHITE, [s.locked && s.locked.light, s.playing.look]);
await press(lookPad(5)); await press(strip(3, 4)); await press(DOOR); s = await state();
check("and what was tuned in context lands in the part it was made for", Object.keys(s.looks.find(k => k.look === 6).parts).length === 4 && s.playing.look === 6);
await shot("X3-chase-and-a-new-part");

// =====================================================================================================================
begin("C1", "The same core flow by clicking the simulated device with a mouse: pads, the hold helper, a fader");
await reset();
const pad = n => page0.locator(`#apc [data-note="${n}"]`);
const click = async n => { await pad(n).click(); await run(60); };
await click(cell(L.rows, 0)); await click(strip(0, 4)); s = await state();           // inside the rows, cyan
check("click a free pad, click a colour pad: locked and on stage", s.locked && s.locked.light === "rows" && s.dmx["2.2"] > 0 && s.dmx["2.1"] === 0, s.locked && s.locked.light);
const f = page0.locator('#apc .fader[data-i="6"]'), box = await f.boundingBox();     // fader 7 = Level: drag it from the top down to a third
await page0.mouse.move(box.x + box.width / 2, box.y + 4); await page0.mouse.down(); await page0.mouse.move(box.x + box.width / 2, box.y + box.height * 0.66, { steps: 12 }); await page0.mouse.up(); await run(60);
s = await state();
check("drag a fader with the mouse: picked up at the top, then the level follows", s.faders.pickedUp[6] === true && s.locked.values.Level > 60 && s.locked.values.Level < 120, s.locked.values.Level);
await click(DOOR); await run(400); s = await state();
check("click the white corner: saved", s.setups.length === 1 && s.view === "looks");
await page0.click("#holdBtn"); await click(cell(L.rows, 0)); await run(400);          // the hand helper keeps the pad down
await click(cell(L.rows, 1)); await click(cell(L.rows, 0)); await run(400);           // carry it into look 2, then let go
s = await state();
check("hold helper, click, click: the setup is in two looks", s.setups[0].cells.length === 2, s.setups[0].cells);
await click(T.RELEASE); await click(T.GO); s = await state(); const first = s.playing.look;
await click(T.GO); s = await state();
check("click GO twice: look 1, then look 2", first === 1 && s.playing.look === 2);
await shot("C1-clicked-through");
await click(T.RELEASE);

// =====================================================================================================================
begin("F1", "First look: within seconds it is clear what to press, and why");
await reset(); await run(300);
const gd = () => page0.evaluate(() => window.apc.guide());
let q = await gd();
const rings = await page0.evaluate(() => [...document.querySelectorAll("#apc .ring")].map(e => e.dataset.note || "fader " + e.dataset.i));
check("exactly one control is ringed on the device: the first pad of the Mover", rings.length === 1 && rings[0] === String(cell(L.mover, 0)), rings);
check("the guide says what to press in five words or fewer, and why in one short line", q.key === "lock" && q.title.split(" ").length <= 5 && q.why.split(" ").length <= 16, [q.title, q.why]);
const tip = await page0.evaluate(() => { const t = document.querySelector("#tip"), r = document.querySelector("#apc .ring").getBoundingClientRect(), b = t.getBoundingClientRect();
  return { text: t.textContent, shown: getComputedStyle(t).display !== "none", gap: Math.round(b.top - r.bottom), dx: Math.round(Math.abs((b.left + b.right) / 2 - (r.left + r.right) / 2)) }; });
check("the verb sits at the ringed pad itself: PRESS, right under it", tip.shown && tip.text === "press" && tip.gap >= 0 && tip.gap < 24 && tip.dx <= 2, tip);
const bezel = await page0.evaluate(() => [...document.querySelectorAll("#apc .bezel span")].map(e => e.textContent));
check("the columns have names above them: six lights, and LOOKS", bezel.slice(0, 6).join() === "Mover,Ball,Rows,UV wash,Strobe,Haze" && bezel[7] === "LOOKS", bezel);
const stops = await page0.evaluate(() => [...document.querySelectorAll("#quest .stop")].map(e => ({ word: e.querySelector("b").textContent.replace(/^\d+ /, ""), cls: e.className, pic: !!e.querySelector("svg"), cut: e.querySelector("small").scrollWidth > e.querySelector("small").clientWidth + 1 })));
check("the path is ten words, each with its picture. None is ticked yet, the first one is lit", stops.length === 10 && stops.every(x => x.pic) && !stops.some(x => /done/.test(x.cls)) && /now/.test(stops[0].cls) && stops.map(x => x.word).join() === "LIGHT,TUNE,WHITE,STEP,LOOK,SEQUENCE,MANAGE,BEAT,SONG,WHO WINS", stops.map(x => x.word + ":" + x.cls));
check("no caption of a word is cut off", stops.every(x => !x.cut), stops.filter(x => x.cut).map(x => x.word));
const where = await page0.evaluate(() => [...document.querySelectorAll(".where")].map(e => e.textContent));
check("the three places are named: on stage, on the screen, in your hands", where.length === 3 && /stage/i.test(where.join()) && /screen/i.test(where.join()) && /hands/i.test(where.join()), where);
await page0.evaluate(() => window.scrollTo(0, 0));
check("guide, pads and faders fit one screen of 1280 by 860", await page0.evaluate(() => scrollY === 0 && document.querySelector("#apc").getBoundingClientRect().bottom <= innerHeight && document.querySelector("#quest").getBoundingClientRect().top >= 0), await page0.evaluate(() => Math.round(document.querySelector("#apc").getBoundingClientRect().bottom)));
const words = await page0.evaluate(() => { const n = sel => [...document.querySelectorAll(sel)].reduce((a, e) => a + (e.innerText || "").trim().split(/\s+/).filter(Boolean).length, 0); return { say: n("#quest .say"), page: n("#quest") + n(".left") + n("#apc") }; });
check(`little to read: the instruction is ${words.say} words, the whole first screen ${words.page}`, words.say <= 20 && words.page <= 150, words);
await shot("F1-1-first-look");

// press only what the guide rings, until it is done or says stopAt
const follow = async (stopAt, onStep) => {
  let inputs = 0; const keys = [];
  for (let i = 0; i < 90; i++) {
    const q = await gd(); if (q.key === "done" || q.key === stopAt) break;
    if (keys[keys.length - 1] !== q.key) keys.push(q.key);
    if (onStep) await onStep(q);
    const t = q.targets[0];
    if (t.fader != null) { for (const v of [127, 110, 96, 80, 64, 48, 32, 16, 0, 32, 64, 96, 127]) { await cc(t.fader, v); if ((await gd()).key !== q.key) break; } inputs++; }
    else if (t.lift) { await up(t.note); await run(60); inputs++; }
    else if (t.hold) { await down(t.note); await run(420); const q2 = await gd(); if (onStep) await onStep(q2);
      if (q2.key !== q.key && q2.targets[0] && q2.targets[0].note !== t.note) { await press(q2.targets[0].note); inputs++; } await up(t.note); await run(60); inputs++; }
    else if (t.fast) { await press(t.note, 40); await press(t.note, 40); await run(200); inputs += 2; }
    else if (t.times) { for (let n = 0; n < t.times; n++) { await down(t.note); await up(t.note); await run(469); } inputs += t.times; }
    else { await press(t.note); await run(400); inputs++; }
  }
  return { inputs, keys };
};

begin("F2", "Follow the ring: a robot that presses only what the guide rings builds and plays a show");
const shown = new Set(), once = async (key, name, phase) => { if (!shown.has(key)) { shown.add(key); await shot(name, phase); } };
let padTags = [], keepTags = [], seqTags = [], whiteSaid = [], whiteTag = "", trailShown = false; const waits = {};
const waiting = () => page0.evaluate(() => ({ cls: document.querySelector("#apc").className, tabs: document.querySelectorAll("#view .tabs").length, numbers: /bytes \d/.test(document.querySelector("#view").innerText) }));
const tagsNow = () => page0.evaluate(() => [...document.querySelectorAll("#apc [data-tag]")].map(e => e.dataset.tag));
const walk = await follow(null, async q => {
  if (!waits[q.key] && ["tune", "page", "white", "keep"].includes(q.key)) { await run(40); waits[q.key] = await waiting(); }
  if (q.key === "tune") await once("tune", "F2-1-inside-a-light");
  if (q.key === "white" && !shown.has("white")) { whiteSaid.push(q.title); await cc(q.targets[0].fader, 30); await run(40); whiteSaid.push((await gd()).title);     // the fader stands somewhere else: its white pad shows where
    padTags = await tagsNow(); whiteTag = await page0.textContent("#tip");
    trailShown = await page0.evaluate(() => { const t = document.querySelector("#trail"), r = t.getBoundingClientRect(); return getComputedStyle(t).display === "block" && Math.max(r.width, r.height) > 40; });
    await once("white", "F2-2-white-is-your-fader", 0.48); }
  if (q.key === "keep" && !keepTags.length) { await run(40); keepTags = await tagsNow(); }
  if (q.key === "addstep" && !seqTags.length) { await run(40); seqTags = await tagsNow(); }
  if (q.key === "look") await once("look", "F2-3-a-step-is-kept");
  if (q.key === "bars") await once("bars", "F2-4-a-look-is-held");
  if (q.key === "hand") await once("hand", "F2-5-the-show-runs");
});
q = await gd(); s = await state();
check("the robot reached the end of the guide", q.key === "done", walk.keys);
check("on the way it made a step, a look of two lights, a sequence in a second look, set bars, tapped the tempo, walked, ran the show, took a light by hand and gave it back",
  s.setups.length >= 3 && s.looks.length >= 2 && s.setups.some(x => x.kind === "sequence") && s.looks.some(k => Object.keys(k.parts).length >= 2) && s.looks.some(k => k.bars === 2) && s.tempo.source === "tap" && s.playing.onTheBeat === true && s.playing.heldByHand.length === 0,
  [s.setups.length, s.looks.length, s.tempo, s.playing]);
check(`it took ${walk.inputs} inputs and not one word of a manual`, walk.inputs <= 32, walk.inputs);
check("the white lesson has two beats: move the fader and see its white pad, then slide up until white reaches the light", whiteSaid[0] === "Move the ringed fader" && whiteSaid[1] === "Slide up until white reaches the light", whiteSaid);
check("it gives the way: an arrow on the fader, an arrow on its white pad, and a dotted line from that pad up to the light", whiteTag === "slide \u2191" && padTags.includes("fader \u2191") && padTags.includes("light") && trailShown, [whiteTag, padTags, trailShown]);
check("the fader lesson is on a straight column that shows on stage: the fader, its white pad and the dimmer bar are one above the other", walk.keys.join().includes("tune,page,white") && padTags.length === 2, [walk.keys.slice(0, 5), padTags]);
check("one new thing at a time inside a light: at first the top row, the red buttons and the faders wait, faded, and the screen shows no tabs and no numbers",
  ["c-top", "c-red", "c-fad"].every(c => waits.tune.cls.includes(c)) && waits.tune.tabs === 0 && !waits.tune.numbers, waits.tune);
check("each comes in with its lesson: the red buttons at pages, the faders at white, the top row at keep",
  !waits.page.cls.includes("c-red") && waits.page.cls.includes("c-fad") && waits.page.tabs === 1 && !waits.white.cls.includes("c-fad") && waits.white.cls.includes("c-top") && !waits.keep.cls.includes("c-") && waits.keep.tabs === 2, waits);
check("a name comes with its lesson: keep at the keep lesson, the steps at the sequence lesson", keepTags.includes("keep") && !keepTags.some(x => x.startsWith("step")) && seqTags.includes("step 1") && seqTags.includes("+ step"), [keepTags, seqTags]);
check("all ten words are ticked", q.done.length === 10 && q.done.every(Boolean), q.done);
const cutNow = await page0.evaluate(() => [...document.querySelectorAll("#quest .stop small")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent));
check("with every caption shown, none is cut off", cutNow.length === 0, cutNow);
await shot("F2-6-done");

begin("F3", "Show me: the page does the ringed step itself, and can play the whole path");
await reset(); await run(200);
await page0.click('#quest [data-show="one"]'); await run(700);
s = await state();
check("one click on Show me: the page pressed the ringed pad, and we are inside the Mover", s.view === "light" && s.locked && s.locked.light === "mover", s.view);
await page0.click('#quest [data-show="all"]');
let secs = 0; for (; secs < 150; secs++) { await run(1000); if ((await gd()).key === "done") break; }
await run(3000); q = await gd(); s = await state();
check(`Watch it all: the page plays the whole path by itself, in ${secs} seconds`, q.key === "done" && q.done.every(Boolean) && secs < 120, [q.key, secs]);
check("what it made is a real show: two looks, a sequence, a tapped tempo, the show on the beat", s.looks.length >= 2 && s.setups.some(x => x.kind === "sequence") && s.tempo.source === "tap" && s.playing.onTheBeat === true, [s.looks.length, s.tempo.source, s.playing.onTheBeat]);
const leftDown = await page0.evaluate(() => [...document.querySelectorAll("#apc .down, #apc .stuck")].map(e => e.dataset.note));
check("it played on the simulated device as a hand would: no pad is left down, and it has stopped", leftDown.length === 0 && q.showing === false, [leftDown, q.showing]);
await shot("F3-1-the-page-played-it");
await reset(); await run(100); await page0.click('#quest [data-show="all"]'); await run(2500);
await pad(T.TAP).click(); await run(1500); const keyThen = (await gd()).key; await run(6000); q = await gd();
check("a press of yours stops it at once: it is your desk", q.showing === false && q.key === keyThen && q.key !== "done", [q.key, keyThen, q.showing]);

begin("F4", "The guide never points at something that cannot work: dark, locked, a mouse, or a show that is there already");
await reset(); await run(100);
await press(107); q = await gd();
check("LIVE is on and the next step would change the show: the guide asks to unlock first", q.key === "unlock" && q.targets[0].note === 107 && q.verb === "hold", [q.key, q.title]);
await down(107); await run(420); await up(107); await run(60); q = await gd();
check("held: unlocked, and the lesson goes on where it was", q.key === "lock" && (await state()).live === false, q.key);
await follow("white"); await press(T.BLACKOUT); await run(60); q = await gd();
check("Blackout is on: the guide rings BLACKOUT, nothing else", q.key === "blackout" && q.targets[0].note === T.BLACKOUT, [q.key, q.title]);
await press(T.BLACKOUT); await run(60); q = await gd();
check("pressed again: the lesson goes on", q.key === "white", q.key);
await cc(8, 127); await cc(8, 60); await cc(8, 0); q = await gd();
check("the Master is down: the guide rings the last fader", q.key === "master" && q.targets[0].fader === 8 && q.verb.startsWith("slide"), [q.key, (await state()).master]);
await page0.evaluate(() => window.apc.show()); await run(2500); q = await gd(); s = await state();
check("Show me pushes it up again, on the simulated fader", q.key === "white" && s.master === 255, [q.key, s.master]);
await follow("manage"); q = await gd();
const lookPadNote = q.targets[0].note;
await pad(lookPadNote).click(); await run(450); q = await gd();
check("a mouse has one finger: the look pad the guide wants held stays down by itself, and the pads show its bars", q.key === "bars" && (await page0.evaluate(n => document.querySelector(`#apc [data-note="${n}"]`).classList.contains("stuck"), lookPadNote)), q.key);
await pad(q.targets[0].note).click(); await run(100); q = await gd();
check("after the bars pad the guide says to let go, and rings the held pad", q.key === "letgo" && q.targets[0].note === lookPadNote && q.verb === "let go", [q.key, q.verb]);
await pad(lookPadNote).click(); await run(100); q = await gd();
check("clicked again: it is up, and the lesson moves on to the beat", q.key === "tap" && (await page0.evaluate(() => document.querySelectorAll("#apc .stuck").length)) === 0, q.key);
await reset(); await run(100); await press(cell(L.haze, 0)); await run(100); q = await gd(); s = await state();
check("inside the Haze the guide rings the way out, never a haze control: haze and fan stay 0", q.key === "out" && q.targets[0].note === DOOR && s.dmx["1.25"] === 0 && s.dmx["1.26"] === 0, [q.key, q.targets, s.dmx["1.25"]]);
await follow("lock"); s = await state();
check("followed: stepped out again, nothing saved, haze still 0", s.view === "looks" && s.setups.length === 0 && s.dmx["1.25"] === 0, [s.view, s.setups.length]);
await reset(true); await run(200); q = await gd();
check("the example show is built already: the guide starts with playing it, a pad in the right column", q.key === "play" && q.targets[0].note % 8 === 7 && (await page0.textContent("#now b")) === "Animals", [q.key, q.targets]);
await shot("F4-1-example-show-first-look");
await page0.click("#guideBtn"); await run(250);
check("Guide off: no band, no ring, no tag. The desk alone", (await page0.evaluate(() => getComputedStyle(document.querySelector("#quest")).display === "none" && document.querySelectorAll("#apc .ring").length === 0 && getComputedStyle(document.querySelector("#tip")).display === "none")));
await shot("F4-2-guide-off");
await page0.click("#guideBtn"); await run(100);

console.log(`\n${passed} passed, ${failed} failed, ${errors.length} page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
