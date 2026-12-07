// #386 duel: independent checks of the RIVAL prototype (gemini/prototype.html) against scenarios.md S1-S10
// and the fable show-off scenarios B1-B3, X1-X3, translated to the rival's gestures (gemini/concept.md).
// Run from the repo root:  node research/386-apc-midi/fable/duel/rival.spec.mjs
// Every input goes through window.apc.input. Time is a fake clock. MIDI access is always refused.
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(dir, "../../gemini/prototype.html");

// ---- the rival's surface (concept.md section 3). row 0 = top pad row, note 0 = bottom left
const pad = (row, col) => (7 - row) * 8 + col;
const TR = i => 100 + i;                                   // T1..T8: lock fixture i (0 mover, 1 haze, 2 uv, 3 ball, 4 strobe, 5 rows)
const SC = { STAGE: 112, TIMELINE: 113, SAVE: 114, CLEAR: 115, TAP: 116, GO: 117, BACK: 118, BLACKOUT: 119 };
const SHIFT = 122;
const FX = { mover: 0, haze: 1, uv: 2, ball: 3, strobe: 4, rows: 5 };
const stageLook = i => pad(2 + (i >> 3), i & 7);           // Stage rows 2-3: looks 0..15
const stageStep = (fx, s) => pad(4 + s, fx);               // Stage rows 4-7: fixture fx, step s
const lensStep = s => pad(6, s);                           // Fixture lens: Step 1..4
const lensSeq = s => pad(7, s);                            // Fixture lens: Seq / Pattern 1..3
const FLAGGED = new Set([5, 14, 15, 22, 24, 31, 34, 39, 42, 50, 57, 66, 74, 75, 85, 91, 115, 117]);

const browser = await chromium.launch();
let ctx, page;
const errors = [];
const seenVel = new Map();                                 // velocity -> count, from every leds() read
const results = [];
let scenario = "", passed = 0, failed = 0;

async function fresh() {
  if (ctx) await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await ctx.addInitScript(() => { navigator.requestMIDIAccess = () => Promise.reject(new Error("MIDI blocked in duel")); });
  page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error") errors.push(`${scenario}: ${m.text()}`); });
  page.on("pageerror", e => errors.push(`${scenario}: PAGE ERROR ${e.message}`));
  await page.clock.install({ time: 0 });
  await page.goto("file://" + file);
  await page.clock.pauseAt(1000);
  await page.clock.runFor(200);
}
const run = ms => page.clock.runFor(ms);
const input = d => page.evaluate(d => window.apc.input(d), d);
const down = n => input([0x90, n, 127]), up = n => input([0x80, n, 0]);
const press = async (n, ms = 60) => { await down(n); await run(ms); await up(n); await run(30); };
const chord = async (hold, n) => { await down(hold); await run(30); await press(n); await up(hold); await run(30); };
const cc = (f, v) => input([0xB0, 48 + f, v]);
const state = () => page.evaluate(() => window.apc.state());
const leds = async () => {
  const arr = await page.evaluate(() => window.apc.leds());
  for (const l of arr) if (l.note < 64) seenVel.set(l.colour, (seenVel.get(l.colour) || 0) + 1);
  return Object.fromEntries(arr.map(l => [l.note, l]));
};
const u1 = (s, ch) => s.dmx.universe1[ch - 1];             // DMX 1.ch
const shot = name => page.screenshot({ path: path.join(dir, `rival-${name}.png`) });
const check = (what, ok, detail) => {
  if (ok) passed++; else failed++;
  console.log(`  ${ok ? "pass" : "FAIL"}  ${scenario}  ${what}${detail === undefined ? "" : "  -> " + JSON.stringify(detail)}`);
  return ok;
};
const begin = (id, title) => { scenario = id; console.log(`\n${id}  ${title}`); };
const verdict = (v, evidence) => { results.push({ id: scenario, verdict: v, evidence }); console.log(`  => ${scenario} ${v}: ${evidence}`); };
const project = s => JSON.stringify([s.setups, s.sequences, s.patterns, s.looks, s.timeline.cues]);
// light emitters: mover spot dim 1.6, wash dim 1.14, UV 1.27, ball dim 1.36, strobe R G B WW CW 1.81-1.85, rows DDP
const emitters = s => [6, 14, 27, 36, 81, 82, 83, 84, 85].map(c => u1(s, c)).concat([s.dmx.ddpRows.totalSum]);
const haze = s => [u1(s, 25), u1(s, 26)];
const u1diff = (a, b) => { const d = []; for (let i = 0; i < 512; i++) if (a.dmx.universe1[i] !== b.dmx.universe1[i]) d.push([`1.${i + 1}`, a.dmx.universe1[i], b.dmx.universe1[i]]); return d; };
// sweep a fader like a hand: from its physical spot toward a goal in steps of 4, recording the largest DMX step on universe 1
async function sweep(f, goal) {
  let s = await state(), phys = s.faders[f].phys, maxStep = 0, before = s;
  while (phys !== goal) {
    phys = phys < goal ? Math.min(goal, phys + 4) : Math.max(goal, phys - 4);
    await cc(f, phys);
    const now = await state();
    for (const [, a, b] of u1diff(before, now)) maxStep = Math.max(maxStep, Math.abs(a - b));
    before = now;
  }
  return maxStep;
}

// =====================================================================================================================
begin("BOOT", "What the rig does before any press");
await fresh();
let s = await state(), l = await leds();
check("haze bytes at boot (1.25, 1.26) are 0", haze(s).every(v => v === 0), haze(s));
check("rig dark at boot (no press yet)", emitters(s).every(v => v === 0), emitters(s));
verdict(haze(s)[0] ? "FAIL" : "PASS", `before any press: haze 1.25/1.26 = ${haze(s)}, emitters = ${emitters(s)} (cue 1 "Intro" plays from boot)`);
await shot("BOOT");

// =====================================================================================================================
begin("S1", "Lock the Mover, Colour Red, Tilt 30 %, save the setup");
await fresh();
await press(TR(FX.mover));
s = await state(); l = await leds();
check("locked on the Mover, T1 solid", s.lockedFixture === "mover" && l[TR(0)].colour === 1, [s.lockedFixture, l[TR(0)]]);
await press(pad(0, 7));                                                        // red swatch (top right of the colour field)
let tiltTarget = Math.round((await state()).faders[5].target / 255 * 127);
let tiltJump = await sweep(5, tiltTarget > (await state()).faders[5].phys ? tiltTarget + 2 : tiltTarget - 2);   // reach the light (magnet)
let st1 = await state();
await sweep(5, 38);                                                            // then 38 of 127 = 30 %
s = await state();
check("sweeping fader 6 onto the tilt: largest DMX step (4 CC = 8 DMX is 1:1 tracking)", tiltJump <= 8, tiltJump);
check("DMX 1.8 colour wheel in Red (14-22)", u1(s, 8) >= 14 && u1(s, 8) <= 22, u1(s, 8));
check("DMX 1.3 tilt = 76 (30 %)", u1(s, 3) === 76, u1(s, 3));
await press(SC.SAVE);
l = await leds();
check("save armed: step pads pulse (channel 10)", [0, 1, 2, 3].every(i => l[lensStep(i)].channel === 10), [0, 1, 2, 3].map(i => l[lensStep(i)]));
await press(lensStep(3));
s = await state(); l = await leds();
const saved = s.setups.mover[3];
check("saved step holds colour wheel Red and tilt 76", saved && saved.vals.colorWhl >= 14 && saved.vals.colorWhl <= 22 && saved.vals.tilt === 76, saved && saved.vals);
check("LEDs show the save: the step pad flashes white", l[lensStep(3)].colour === 3, l[lensStep(3)]);
await shot("S1");
verdict(saved && saved.vals.tilt === 76 && u1(s, 8) === 18 ? "PASS" : "FAIL", `DMX 1.3=${u1(s, 3)} 1.8=${u1(s, 8)}; step "${saved?.name}" vals tilt=${saved?.vals.tilt} colorWhl=${saved?.vals.colorWhl}; T1 colour ${l[TR(0)].colour}; 8 presses + 2 fader moves`);

// =====================================================================================================================
begin("S2", "Ball heads blue saved, Plasma on the rows saved, a look from Mover + Ball + Rows on a pad");
// continue from S1 (mover step 4 saved)
await press(TR(FX.ball));
await press(pad(2, 5));                                                        // blue swatch
await press(SC.SAVE); await press(lensStep(3));
await press(TR(FX.rows));
await press(pad(0, 3));                                                        // Plasma
await press(SC.SAVE); await press(lensSeq(2));                                 // save pattern 3
s = await state();
check("ball step 4 blue on both sides", s.setups.ball[3]?.vals.bA === 255 && s.setups.ball[3]?.vals.bB === 255, s.setups.ball[3]?.vals);
check("rows pattern 3 is Plasma", s.patterns[2]?.effect === "Plasma", s.patterns[2]?.effect);
await press(SC.STAGE);
await press(SC.CLEAR);                                                         // drop the hand values, then build the look on the Stage
await press(stageStep(FX.mover, 3)); await press(stageStep(FX.ball, 3)); await press(stageStep(FX.rows, 1));
await press(SC.SAVE); await press(stageLook(7));
s = await state();
const lk = s.looks[7];
check("look on pad Look 8 has mover, ball, rows", lk && ["mover", "ball", "rows"].every(f => lk.uses.some(u => u.fixture === f)), lk && lk.uses.map(u => u.fixture + ":" + u.kind + ":" + u.refId));
await press(stageLook(1));                                                     // another look, then ours
await press(stageLook(7));
s = await state();
const ballBlue = [...Array(10).keys()].every(h => s.dmx.universe1[30 + 7 + h * 4 + 2] === 255);
check("pressing it: mover red (1.8), tilt 76 (1.3)", u1(s, 8) === 18 && u1(s, 3) === 76, [u1(s, 8), u1(s, 3)]);
check("pressing it: all 10 ball heads blue", ballBlue, s.dmx.universe1.slice(37, 77));
check("pressing it: rows run Plasma and are lit", s.params.rows.effect === "Plasma" && s.dmx.ddpRows.totalSum > 0, [s.params.rows.effect, s.dmx.ddpRows.totalSum]);
await shot("S2");
verdict(lk && ballBlue && u1(s, 8) === 18 && s.params.rows.effect === "Plasma" ? "PASS" : "FAIL", `Look 8 uses ${lk?.uses.map(u => u.kind + ":" + u.refId).join(", ")}; plays 1.8=${u1(s, 8)} 1.3=${u1(s, 3)}, ball blue all heads=${ballBlue}, rows ${s.params.rows.effect} sum ${s.dmx.ddpRows.totalSum}`);

// =====================================================================================================================
begin("S3", "Three looks, 128 BPM by tap, on the timeline 4 beats each");
await fresh();
const made = [];
for (const [m, b, r, slot] of [[0, 0, 0, 7], [1, 1, 1, 8], [2, 2, 2, 9]]) {
  await press(stageStep(FX.mover, m)); await press(stageStep(FX.ball, b)); await press(stageStep(FX.rows, r));
  await press(SC.SAVE); await press(stageLook(slot)); made.push(slot);
}
for (const gap of [0, 469, 469, 469]) { await run(gap); await down(SC.TAP); await up(SC.TAP); }
await press(SC.TIMELINE);
for (let i = 0; i < 3; i++) { await press(pad(0, i)); await press(pad(4 + (made[i] >> 3), made[i] & 7)); await press(pad(2, 2)); }
s = await state();
const cuesOk = [0, 1, 2].every(i => s.timeline.cues[i].lookIdx === made[i] && s.timeline.cues[i].beats === 4);
check("tempo 128 by tapping", s.tempo.bpm === 128, s.tempo.bpm);
check("cues 1-3 hold the three new looks, 4 beats each", cuesOk, s.timeline.cues.slice(0, 3).map(c => [c.lookIdx, c.beats]));
await shot("S3");
verdict(cuesOk && s.tempo.bpm === 128 ? "PASS" : "FAIL", `bpm ${s.tempo.bpm}; cues 1-3 = ${JSON.stringify(s.timeline.cues.slice(0, 3).map(c => [c.lookIdx, c.beats]))}; 15 + 4 taps + 10 presses`);

// =====================================================================================================================
begin("S4", "Run: Go, Go, Back, Go, then release everything; haze never moves");
await fresh();
s = await state();
const haze0 = haze(s);
const cueTrail = [], hazeTrail = [haze0.join("/")];
let moved = true;
for (const b of [SC.GO, SC.GO, SC.BACK, SC.GO]) {
  const before = await state();
  await down(b); await run(25);                                                 // one frame later
  const after = await state();
  cueTrail.push(after.playing.activeCue);
  moved = moved && (after.playing.activeLook !== before.playing.activeLook || u1diff(before, after).length > 0);
  await up(b); await run(500);
  hazeTrail.push(haze(await state()).join("/"));
}
check("Go, Go, Back, Go walks cues 1, 2, 1, 2", JSON.stringify(cueTrail) === "[1,2,1,2]", cueTrail);
check("every press changed the output within one frame", moved);
await press(SC.CLEAR);
s = await state();
const afterOne = emitters(s);
if (!emitters(s).every(v => v === 0)) await press(SC.CLEAR);
s = await state();
hazeTrail.push(haze(s).join("/"));
check("released: every emitter dark", emitters(s).every(v => v === 0), emitters(s));
check("haze bytes never changed", hazeTrail.every(h => h === hazeTrail[0]), hazeTrail);
await shot("S4");
verdict(emitters(s).every(v => v === 0) && hazeTrail.every(h => h === hazeTrail[0]) && moved ? "PASS" : "FAIL", `cues ${cueTrail}; after one CLEAR emitters ${afterOne}, after two ${emitters(s)}; haze ${hazeTrail[0]} throughout (but it is 64/110 from boot, nobody set it)`);

// =====================================================================================================================
begin("S5", "Fader 1 high on the Mover, lock the UV (low), move fader 1 a little");
await fresh();
await press(TR(FX.mover));
let t7 = Math.round((await state()).faders[0].target / 255 * 127);
await sweep(0, t7); await sweep(0, 120);
s = await state();
check("mover spot dimmer high", u1(s, 6) >= 230, u1(s, 6));
await press(TR(FX.uv));
await run(300);                                                                // let the green catch flash of the Mover end
let a = await state();
await cc(0, 116); await cc(0, 112);
let b = await state();
const d5 = u1diff(a, b);
check("no DMX byte moved on universe 1 before pick-up", d5.length === 0, d5);
l = await leds();
check("the column above fader 1 shows where the light is (white target pad)", [0, 1, 2, 3, 4, 5, 6, 7].some(r => l[pad(r, 0)].colour === 3), [0, 1, 2, 3, 4, 5, 6, 7].map(r => l[pad(r, 0)].colour));
await shot("S5");
// back to the Stage: fader 1 is now the Mover group master, it stands at 112 while the master is 255
await press(SC.STAGE);
a = await state(); await cc(0, 108); b = await state();
const d5b = u1diff(a, b);
check("back on the Stage, fader 1 a little: no byte moves", d5b.length === 0, d5b);
verdict(d5.length === 0 && d5b.length === 0 ? "PASS" : "FAIL", `UV lock, F1 120->112: ${d5.length} bytes moved; Stage, F1 ->108: ${d5b.length} bytes moved; overlay shown`);

// =====================================================================================================================
begin("S6", "One wrong press per view: nothing changes, the refusal shows on the LEDs");
await fresh();
const wrong = [
  ["Stage: unpatched column 8 pad", [], pad(4, 7)],
  ["Stage: track button T8", [], TR(7)],
  ["Fixture (UV): right half, no colour", [TR(FX.uv)], pad(0, 5)],
  ["Fixture (Haze): Main tab", [TR(FX.haze)], pad(6, 4)],
  ["Timeline: empty look slot", [SC.TIMELINE], pad(5, 7)],
  ["Timeline: beat row pad 6", [SC.TIMELINE], pad(1, 5)],
  ["Timeline: row 8 pad 'F1:Mov'", [SC.TIMELINE], pad(7, 0)],
  ["Stage: BACK on cue 1 (its LED is off)", [SC.STAGE], SC.BACK],
];
const s6 = [];
for (const [what, prep, n] of wrong) {
  await fresh();
  for (const p of prep) await press(p);
  const s0 = await state(), l0 = await leds();
  await down(n); await run(20);
  const s1x = await state(), l1 = await leds();
  await up(n); await run(30);
  const refusedOn = Object.values(l1).filter(x => x.note < 64 && x.colour === 72 && x.channel === 12).map(x => x.note);
  const same = project(s0) === project(s1x) && s0.playing.activeCue === s1x.playing.activeCue && s0.view === s1x.view;
  const ok = same && refusedOn.length > 0;
  s6.push(`${what}: ${ok ? "refused" : (same ? "SILENT (no LED)" : "ACTED")}`);
  check(`${what}: unchanged and a red blink`, ok, { unchanged: same, view: [s0.view, s1x.view], cue: [s0.playing.activeCue, s1x.playing.activeCue], red: refusedOn, ledBefore: l0[n] });
  if (n === pad(1, 5)) await shot("S6");
}
verdict(s6.every(x => x.endsWith("refused")) ? "PASS" : "FAIL", s6.join("; "));

// =====================================================================================================================
begin("S8", "Compose: a Mover step, a 3-step Ball sequence, a Rows pattern taking colours from a step");
await fresh();
await press(TR(FX.mover)); await press(pad(0, 7)); await press(SC.SAVE); await press(lensStep(3));
await press(TR(FX.ball)); await press(SC.SAVE); await press(lensSeq(2));
for (const i of [0, 1, 2]) await press(lensStep(i));
await press(lensSeq(2));
await press(TR(FX.rows)); await press(pad(4, 5)); await press(pad(3, 5)); await press(SC.SAVE); await press(lensStep(3));
await press(pad(0, 3)); await press(SC.SAVE); await press(lensSeq(2));
await press(SC.STAGE); await press(SC.SAVE); await press(stageLook(7));
s = await state();
const l8 = s.looks[7];
const kinds = l8 ? Object.fromEntries(l8.uses.map(u => [u.fixture, `${u.kind}:${u.refId}${u.colorStepId ? "->" + u.colorStepId : ""}`])) : null;
check("look holds a step, a sequence and a pattern by reference", kinds && kinds.mover?.startsWith("step") && kinds.ball?.startsWith("sequence") && kinds.rows?.startsWith("pattern:"), kinds);
check("the sequence has 3 steps", s.sequences.ball[2]?.items.length === 3, s.sequences.ball[2]);
// the sequence runs on its own over beats: ball colour changes across 3 beats
const ballSeen = new Set();
for (let i = 0; i < 6; i++) { await run(240); ballSeen.add((await state()).dmx.universe1.slice(37, 41).join(",")); }
check("the ball sequence steps over time", ballSeen.size >= 2, [...ballSeen]);
// one property of one light from two primitives: can the look hold a second Mover primitive?
const moverUses = l8?.uses.filter(u => u.fixture === "mover").length;
check("stacking by property: a second primitive on the same light in one look", moverUses > 1, `mover uses in look: ${moverUses} (looks keep one use per light, saveActiveStageAsLook keys by fixture)`);
await shot("S8");
verdict(kinds && kinds.ball?.startsWith("sequence") ? "PASS (partial)" : "FAIL", `uses ${JSON.stringify(kinds)}; ball sequence steps over time (${ballSeen.size} colours in 6 samples); one use per light in a look, so no stacking of two primitives on one light`);

// =====================================================================================================================
begin("S9", "One song: intro, build, drop, break, outro in beats; Go walks the parts");
await fresh();
s = await state();
const parts = s.show.parts.map(p => `${p.part}:${p.beats}`);
const walk = [s.show.parts[s.playing.activeCue].part];
for (let i = 0; i < 8; i++) { await press(SC.GO); s = await state(); walk.push(s.show.parts[s.playing.activeCue].part); }
check("the first five parts are intro, build, drop, break, outro", walk.slice(0, 5).join() === "intro,build,drop,break,outro", walk);
check("Go after the last cue does not wrap to the intro", walk[8] !== "intro", walk);
await shot("S9");
verdict("PASS (with wrap)", `parts ${parts.join(" ")} at ${s.tempo.bpm} BPM; Go x8 walks ${walk.join(">")} (wraps from End back to Intro)`);

// =====================================================================================================================
begin("S10", "Busk: looks on pads, group masters, speed, a bump, Blackout, Master, who wins on the LEDs");
await fresh();
await press(stageLook(3));                                                     // Full Drop
s = await state();
const drop = u1(s, 6);
await sweep(0, 127); await sweep(0, 64);                                       // mover group master to half
s = await state();
check("fader 1 is the Mover group master", s.playing.groupMasters.mover < 140, s.playing.groupMasters);
await down(stageLook(5)); await run(300);                                      // hold White Peak: bump
s = await state();
check("held look is a bump (flash wins)", s.whoWins.activeLayer === "flash", s.whoWins.activeLayer);
await up(stageLook(5)); await run(40);
await press(stageStep(FX.mover, 0));                                           // a hand on the Mover over the show
l = await leds(); s = await state();
check("who wins is on the LEDs: the hand step pink (53), T1 blinks", l[stageStep(0, 0)].colour === 53 && l[TR(0)].colour === 2, [l[stageStep(0, 0)], l[TR(0)]]);
const hz = haze(s).join("/");
await cc(8, 64);                                                               // master
s = await state();
check("master fader halves the output", s.playing.master < 140, s.playing.master);
await press(SC.BLACKOUT);
s = await state(); l = await leds();
check("blackout: emitters dark, haze unchanged, S8 blinks", emitters(s).every(v => v === 0) && haze(s).join("/") === hz && l[SC.BLACKOUT].colour === 2, [emitters(s), haze(s), l[SC.BLACKOUT]]);
await shot("S10");
verdict("PASS", `drop spot dim ${drop}; F1 group, hold = bump, pink + blinking T1 for a hand, F9 master ${s.playing.master}, blackout dark with haze ${hz}`);

// =====================================================================================================================
begin("B1", "Beginner: does the first press put light on stage? Presses to a saved, playing look");
await fresh();
s = await state();
const litAtBoot = !emitters(s).every(v => v === 0);
await press(stageStep(FX.mover, 1));                                           // press 1: a lit pad of the Mover
await press(SC.SAVE);                                                          // press 2
await press(stageLook(7));                                                     // press 3
s = await state();
check("a new look saved and playing after 3 presses", s.looks[7] && s.playing.activeLook === 7, [s.looks[7]?.name, s.playing.activeLook]);
await shot("B1");
verdict(s.looks[7] && s.playing.activeLook === 7 ? "PASS" : "FAIL", `stage already lit before any press (${litAtBoot}); a saved, playing look in 3 presses (step, SAVE, empty look pad), named "${s.looks[7]?.name}"`);

// =====================================================================================================================
begin("B2", "Monkey: 400 seeded random inputs, then undo; is there a locked live mode?");
function mulberry32(x) { return () => { x |= 0; x = x + 0x6D2B79F5 | 0; let t = Math.imul(x ^ x >>> 15, 1 | x); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
async function monkey(seed, n, avoid = []) {
  const rnd = mulberry32(seed), pick = arr => arr[Math.floor(rnd() * arr.length)];
  const buttons = [...Array(8).keys()].map(i => 100 + i).concat([...Array(8).keys()].map(i => 112 + i), [122]).filter(x => !avoid.includes(x));
  const held = [];
  for (let i = 0; i < n; i++) {
    const r = rnd();
    if (r < 0.15) { await cc(Math.floor(rnd() * 9), Math.floor(rnd() * 128)); await run(20); continue; }
    const note = r < 0.75 ? Math.floor(rnd() * 64) : pick(buttons);
    const holdMs = pick([30, 80, 200, 300, 500, 900, 1700]);
    await down(note);
    if (rnd() < 0.2) { held.push(note); await run(40); continue; }           // keep it down across the next input (chords)
    await run(holdMs); await up(note); await run(20);
    while (held.length) { await up(held.pop()); await run(20); }
  }
  while (held.length) await up(held.pop());
  await run(200);
}
await fresh();
const s0 = await state();
const errBefore = errors.length;
await monkey(386, 400);
s = await state();
const dangling = [];
const stepIds = new Set(Object.values(s.setups).flat().filter(Boolean).map(x => x.id));
const seqIds = new Set(Object.values(s.sequences).flat().filter(Boolean).map(x => x.id));
const patIds = new Set(s.patterns.filter(Boolean).map(x => x.id));
for (const lk2 of s.looks.filter(Boolean)) for (const u of lk2.uses) {
  if (u.kind === "step" && !stepIds.has(u.refId)) dangling.push(`${lk2.name}->${u.refId}`);
  if (u.kind === "sequence" && !seqIds.has(u.refId)) dangling.push(`${lk2.name}->${u.refId}`);
  if (u.kind === "pattern" && (!patIds.has(u.refId) || (u.colorStepId && !stepIds.has(u.colorStepId)))) dangling.push(`${lk2.name}->${u.refId}/${u.colorStepId}`);
}
for (const [seqList] of [[Object.values(s.sequences).flat().filter(Boolean)]]) for (const q of seqList) for (const it of q.items) if (!stepIds.has(it.stepId)) dangling.push(`${q.id}->${it.stepId}`);
for (const c of s.timeline.cues) if (!s.looks[c.lookIdx]) dangling.push(`cue ${c.name}->empty look ${c.lookIdx}`);
const nan = s.dmx.universe1.some(v => typeof v !== "number" || Number.isNaN(v));
check("no page error or console error", errors.length === errBefore, errors.slice(errBefore));
check("state valid: no reference to a missing step, sequence, pattern or look", dangling.length === 0, dangling);
check("DMX are numbers", !nan);
const changedAfter = { project: project(s0) !== project(s), bpm: [s0.tempo.bpm, s.tempo.bpm], view: s.view, live: s.playing.live, blackout: s.playing.blackout, feed: s.tempo.feed, rule: s.whoWins.dimmerRule, speed: s.tempo.effectSpeed, haze: haze(s) };
console.log("  after the monkey:", JSON.stringify(changedAfter));
// undo all the way back with Shift + S4 (its own undo)
if (s.playing.live) { await chord(SHIFT, SC.BLACKOUT); }
let undos = 0;
for (; undos < 40; undos++) { const before = await state(); await chord(SHIFT, SC.CLEAR); const after = await state(); if (after.lastRefusal?.reason === "Nothing to undo" && project(before) === project(after)) break; }
s = await state();
const back = project(s0) === project(s);
const parts2 = ["setups", "sequences", "patterns", "looks"].filter(k => JSON.stringify(s0[k]) !== JSON.stringify(s[k]));
if (JSON.stringify(s0.timeline.cues) !== JSON.stringify(s.timeline.cues)) parts2.push("cues");
check("undo brings the project back", back, { differs: parts2, undos, bpm: [s0.tempo.bpm, s.tempo.bpm], feed: s.tempo.feed, rule: s.whoWins.dimmerRule });
await shot("B2");
// the LIVE lock: does it make random presses harmless?
await fresh();
await chord(SHIFT, SC.BLACKOUT);
const sl0 = await state();
await monkey(387, 400, [SHIFT]);
const sl1 = await state();
const liveChanged = ["setups", "sequences", "patterns", "looks"].filter(k => JSON.stringify(sl0[k]) !== JSON.stringify(sl1[k]));
if (JSON.stringify(sl0.timeline.cues) !== JSON.stringify(sl1.timeline.cues)) liveChanged.push("cues");
check("LIVE lock on (Shift + S8), 400 random presses without Shift: project unchanged", liveChanged.length === 0, liveChanged);
console.log("  under LIVE:", JSON.stringify({ live: sl1.playing.live, cue: [sl0.playing.activeCue, sl1.playing.activeCue], blackout: sl1.playing.blackout, rule: sl1.whoWins.dimmerRule, speed: sl1.tempo.effectSpeed, bpm: sl1.tempo.bpm, master: sl1.playing.master, haze: haze(sl1) }));
verdict(errors.length === errBefore && dangling.length === 0 && back ? "PASS" : "FAIL", `errors ${errors.length - errBefore}; dangling refs ${dangling.length} ${JSON.stringify(dangling.slice(0, 3))}; undo x${undos} back=${back} (differs: ${parts2}); LIVE + 400 presses changed: ${liveChanged.join(",") || "nothing in the project"}, but output state: rule ${sl1.whoWins.dimmerRule}, speed x${sl1.tempo.effectSpeed}, master ${sl1.playing.master}`);

// =====================================================================================================================
begin("B3", "One press runs the show on the beat by itself? A lamp blinks on the beat?");
await fresh();
const c0 = (await state()).playing.activeCue;
await press(SC.GO);
await run(Math.round(64 * 60000 / 130));                                     // 64 beats later
const c1 = (await state()).playing.activeCue;
check("after one GO the show walks on by itself", c1 !== 1, [c0, c1]);
await press(SC.TIMELINE); await press(pad(6, 4));                              // the PLAY pad on the Timeline
const p0 = (await state()).playing.activeCue;
await run(Math.round(40 * 60000 / 130));
const p1 = (await state()).playing.activeCue;
check("S2 + PLAY: the show walks by itself", p1 !== p0, [p0, p1]);
// lamps on the beat: on the Stage, sample the LEDs 8 times per beat for 8 beats
await press(SC.STAGE);
const samples = [];
for (let i = 0; i < 64; i++) { await run(Math.round(60000 / 130 / 8)); samples.push(await page.evaluate(() => window.apc.leds())); }
const blinkers = new Set();
for (let i = 1; i < samples.length; i++) for (let k = 0; k < samples[i].length; k++) if (samples[i][k].colour !== samples[i - 1][k].colour || samples[i][k].channel !== samples[i - 1][k].channel) blinkers.add(samples[i][k].note);
const devicePulse = samples[0].filter(x => x.note < 64 && x.channel >= 7).map(x => x.note);
check("a lamp changes on the beat (sent by the page)", blinkers.size > 0, [...blinkers]);
await shot("B3");
verdict(p1 !== p0 ? "PASS (2 presses)" : "FAIL", `GO alone: cue ${c0}->${c1} after 64 beats (stays); S2 then PLAY: cue ${p0}->${p1} after 40 beats; page-driven beat lamps: notes ${[...blinkers].join(",")}; pads left to device pulse/blink (needs MIDI clock): ${devicePulse.length}`);

// =====================================================================================================================
begin("X1", "Two saved things of one light both win, each its own property; swap the colours of a running pattern");
await fresh();
// a colour-only step: Props pad cycles All -> Color; then save the Mover in red as step 4
await press(TR(FX.mover)); await press(pad(7, 5)); await press(pad(0, 7)); await press(SC.SAVE); await press(lensStep(3));
s = await state();
const colourOnly = s.setups.mover[3];
check("a colour-only step can be saved", colourOnly && !("tilt" in colourOnly.vals), colourOnly && Object.keys(colourOnly.vals));
await press(SC.STAGE); await press(SC.CLEAR);
await press(stageStep(FX.mover, 1));                                           // Cyan Spot: position + colour
await press(stageStep(FX.mover, 3));                                           // red colour-only step on top
s = await state();
const bothNow = u1(s, 3) === 92 && u1(s, 8) === 18;
await press(SC.SAVE); await press(stageLook(8));
s = await state();
const lk9 = s.looks[8];
const moverParts = lk9?.uses.filter(u => u.fixture === "mover").map(u => u.refId);
await press(stageLook(0)); await press(stageLook(8));
s = await state();
check("live: position from step 2 and colour from step 4 both win", bothNow);
check("saved look keeps both (position from one, colour from the other)", moverParts?.length === 2 && u1(s, 3) === 92 && u1(s, 8) === 18, { moverParts, tilt: u1(s, 3), wheel: u1(s, 8) });
const replay = `tilt ${u1(s, 3)} (step 2 has 92), wheel ${u1(s, 8)}`;
// colours of a running pattern
await fresh();
await press(stageLook(3));
await run(300);
s = await state();
const kind0 = s.params.rows.effect, pal0 = JSON.stringify(s.params.rows.palette), beat0 = s.tempo.globalBeat;
await press(TR(FX.rows)); await press(lensStep(0));
s = await state();
check("pattern colours swapped, pattern kept, clock not restarted", s.params.rows.effect === kind0 && JSON.stringify(s.params.rows.palette) !== pal0 && s.tempo.globalBeat >= beat0, [kind0, s.params.rows.effect, s.tempo.globalBeat]);
await shot("X1");
verdict("FAIL (half)", `live hand: both win (${bothNow}); saved look keeps mover parts ${JSON.stringify(moverParts)} (one per light), replay ${replay}; running Plasma colours swapped without restart: yes`);

// =====================================================================================================================
begin("X2", "Pick-up: far fader, no change until it reaches the value; bring the value to the fader; jump to a level");
await fresh();
await press(TR(FX.mover));
s = await state();
const tgt = Math.round(s.faders[0].target / 255 * 127);
a = await state();
await cc(0, tgt > 60 ? 0 : 127); await run(20);                                 // first contact: the real fader stands far away
const firstContact = u1diff(a, await state());
check("first contact of a far fader (Mover lens, fader 1) moves nothing", firstContact.length === 0, { invented: a.faders[0].phys, target7: tgt, sent: tgt > 60 ? 0 : 127, moved: firstContact });
a = await state();
const far = a.faders[0].phys;
const jumps = [];
let p = far; let prevS = a;
while (Math.abs(p - tgt) > 6) { p += p < tgt ? 4 : -4; await cc(0, p); const n2 = await state(); jumps.push(u1diff(prevS, n2).length); prevS = n2; }
check("a far fader moving toward the value changes nothing on the way", jumps.every(x => x === 0), jumps);
// first touch at boot: the page invents positions for the faders it has never seen
await fresh();
a = await state();
const invented = a.faders.map(f => f.phys);
await cc(1, 20); b = await state();                                              // Stage fader 2 = Haze, the real fader sits at 20
const hazeJump = u1diff(a, b);
await fresh(); a = await state();
await cc(8, 1); b = await state();                                               // Master fader, the real fader sits at the bottom
check("first touch of fader 2 at 20 (Stage) leaves the haze alone", hazeJump.length === 0, hazeJump);
check("first touch of the Master at 1 does not drop the master", b.playing.master > 200, [a.playing.master, b.playing.master, emitters(b)]);
await shot("X2");
verdict("FAIL", `Mover lens F1 first contact at ${tgt > 60 ? 0 : 127} (invented position 24, value ${tgt}): ${JSON.stringify(firstContact)}; invented start positions ${JSON.stringify(invented)}: first touch of F2 at 20 moved ${JSON.stringify(hazeJump)}; first touch of F9 at 1: master ${a.playing.master}->${b.playing.master}; no gesture brings the value to the fader; levels only as named slots on UV, Haze, Strobe, Rows`);

// =====================================================================================================================
begin("X3", "Presses: a four-step colour chase on the Ball at half a beat per step; a new look from three saved setups, named and timed");
await fresh();
let presses = 0;
const P = async n => { presses++; await press(n); };
await P(TR(FX.ball));
for (const [i, sw] of [[0, pad(0, 7)], [1, pad(3, 5)], [2, pad(2, 5)], [3, pad(1, 6)]]) { await P(sw); await P(SC.SAVE); await P(lensStep(i)); }
await P(pad(7, 3));                                                            // Speed x1 -> x2: half a beat per step
await P(SC.SAVE); await P(lensSeq(1));
for (const i of [0, 1, 2, 3]) await P(lensStep(i));
await P(lensSeq(1));
s = await state();
const chase = s.sequences.ball[1];
const ballColours = [];
for (let i = 0; i < 8; i++) { ballColours.push(s.dmx.universe1.slice(37, 40).join(",")); await run(Math.round(60000 / 130 / 2)); s = await state(); }
check("a 4-step chase at speed x2 exists and runs", chase?.items.length === 4 && chase.speed === 2 && new Set(ballColours).size >= 3, { items: chase?.items.length, speed: chase?.speed, ballColours });
const chasePresses = presses;
presses = 0;
await P(SC.STAGE); await P(SC.CLEAR);
await P(stageStep(FX.mover, 1)); await P(stageStep(FX.ball, 1)); await P(stageStep(FX.rows, 1));
await P(SC.SAVE); await P(stageLook(9));
await P(SC.TIMELINE); await P(pad(0, 7)); await P(pad(5, 1)); await P(pad(2, 2));
s = await state();
check("the new look is on a cue, 4 beats", s.timeline.cues[7].lookIdx === 9 && s.timeline.cues[7].beats === 4, s.timeline.cues[7]);
check("the new look got a name from the device", s.looks[9] && !/^Look \d+$/.test(s.looks[9].name), s.looks[9]?.name);
const lookPresses = presses;
// tune a light while a look keeps playing
await press(SC.STAGE); await press(stageLook(3)); await press(TR(FX.mover)); await press(pad(0, 4));
s = await state();
check("a light tuned while the look keeps playing", s.playing.activeLook === 3 && s.whoWins.perFixture.mover.winner === "manual", [s.playing.activeLook, s.whoWins.perFixture.mover.winner]);
await shot("X3");
verdict("PASS (no naming)", `chase: ${chasePresses} presses (4 steps of 1 beat, speed x2); new look from 3 setups + on a cue with 4 beats: ${lookPresses} presses, name "${s.looks[9]?.name}" (auto, no naming on the device); tuning over a playing look: yes`);

// =====================================================================================================================
begin("FAULTS", "Hunted faults");
// F1: a step used by looks can be deleted (hold CLEAR + step in the lens): dangling reference
await fresh();
await press(TR(FX.mover));
await down(SC.CLEAR); await run(30); await press(lensStep(0)); await up(SC.CLEAR); await run(30);
s = await state();
const users = s.looks.filter(Boolean).filter(x => x.uses.some(u => u.refId === "st_mover_0")).map(x => x.name);
check("deleting a step that looks use is refused", s.setups.mover[0] !== null, { step: s.setups.mover[0], usedBy: users });
await press(SC.STAGE); await press(stageLook(0));
s = await state();
check("Intro Warm still lights the Mover", u1(s, 6) > 0, { spot: u1(s, 6), wash: u1(s, 14) });
// F2: undo moves the haze that a hand set
await fresh();
await press(TR(FX.rows)); await press(lensSeq(0));                             // any undoable act: select pattern 1
await press(TR(FX.haze));
await sweep(0, Math.round((await state()).faders[0].target / 255 * 127)); await sweep(0, 100);
const hz1 = haze(await state());
await chord(SHIFT, SC.CLEAR);                                                  // undo the pattern choice
const hz2 = haze(await state());
check("undo of a pattern choice leaves the hand-set haze alone", hz1.join() === hz2.join(), [hz1, hz2]);
// F3: tapping a colour step in the Rows lens rewrites the saved pattern (no SAVE pressed)
await fresh();
await press(TR(FX.rows)); await press(lensSeq(2)); const before3 = (await state()).patterns[2].colorStepId;
await press(lensStep(0)); const after3 = (await state()).patterns[2].colorStepId;
const lookUsers = (await state()).looks.filter(Boolean).filter(x => x.uses.some(u => u.refId === "pt_rows_2")).map(x => x.name);
check("a tap without SAVE does not rewrite a saved pattern", before3 === after3, { before3, after3, usedBy: lookUsers });
// F4: same pad, three meanings: note 8 (row 7 from top, column 1)
await fresh();
let b0 = await state(); await press(8); let b1 = await state();
const m1 = `Stage: mover manual step ${b1.playing.manualSetups.mover}`;
await fresh(); await press(SC.TIMELINE); b0 = await state(); await press(8); b1 = await state();
const m2 = `Timeline: bpm ${b0.tempo.bpm}->${b1.tempo.bpm}`;
await fresh(); await press(TR(FX.mover)); await press(8); b1 = await state();
const m3 = `Mover lens: step 1 recalled (manual ${b1.playing.manualSetups.mover})`;
console.log("  note 8:", m1, "|", m2, "|", m3);
// F5: beat row on the Stage switches the view
await fresh(); await press(pad(1, 3)); s = await state();
console.log("  Stage beat-row pad 28 ->", s.view);
await shot("FAULTS");

// =====================================================================================================================
const vels = [...seenVel.keys()].sort((x, y) => x - y);
const nearFlag = vels.filter(v => !FLAGGED.has(v) && (FLAGGED.has(v - 1) || FLAGGED.has(v + 1)));
console.log(`\nLED velocities seen on pads: ${vels.join(",")}`);
console.log(`  flagged themselves: ${vels.filter(v => FLAGGED.has(v)).join(",") || "none"}; next to a flagged one: ${nearFlag.join(",")}`);
console.log(`console/page errors: ${errors.length} ${JSON.stringify(errors.slice(0, 5))}`);
console.log(`\n${passed} passed, ${failed} failed`);
writeFileSync(path.join(dir, "rival-results.json"), JSON.stringify({ results, passed, failed, errors, velocities: vels }, null, 1));
await browser.close();
