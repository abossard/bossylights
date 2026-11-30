// Bossylights #386 UX Competition: ux-gemini Playwright Scenario Harness
// Runs S1..S10 + Beginner show-offs (B1..B3) + Expert show-offs (X1..X3)
// exclusively via real APC Mini MK2 MIDI messages through window.apc.input([status, d1, d2]).
// Usage:
//   NODE_PATH=<repo>/node_modules node scenarios.spec.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROTO_URL = pathToFileURL(path.join(__dirname, "prototype.html")).href;
const SHOTS_DIR = path.join(__dirname, "shots");

fs.mkdirSync(SHOTS_DIR, { recursive: true });

// 18 owner-flagged APC Mini MK2 LED velocities (ref/apc/led-tour.jsonl), strictly forbidden.
const FLAGGED_VELOCITIES = new Set([
  5, 14, 15, 22, 24, 31, 34, 39, 42, 50, 57, 66, 74, 75, 85, 91, 115, 117
]);

// APC Mini MK2 note constants (ref/apc/controls.jsonl)
const pad = (row, col) => (7 - row) * 8 + col; // row 0 = top, row 7 = bottom (note 0 = bottom-left)
const T = (i) => 100 + i;   // Track buttons T1..T8 -> 100..107
const S = (i) => 112 + i;   // Scene buttons S1..S8 -> 112..119
const SHIFT = 122;
const FADER = (i) => 48 + i; // Faders F1..F9 -> CC 48..56

const S1_STAGE = S(0);
const S2_TIMELINE = S(1);
const S3_SAVE = S(2);
const S4_CLEAR = S(3);
const S5_TAP = S(4);
const S6_GO = S(5);
const S7_BACK = S(6);
const S8_BLACKOUT = S(7);

async function makeHarness(page) {
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(PROTO_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.apc && window.apc.input && window.apc.leds && window.apc.state));

  // Helpers that feed ONLY real APC MIDI bytes through window.apc.input
  const send = (bytes) => page.evaluate((b) => window.apc.input(b), bytes);
  const noteDown = (note, vel = 127) => send([0x90, note, vel]);
  const noteUp = (note) => send([0x80, note, 0]);
  const tap = async (note, holdMs = 30) => {
    await noteDown(note, 127);
    if (holdMs > 0) await page.waitForTimeout(holdMs);
    await noteUp(note);
    await page.waitForTimeout(25);
  };
  const fader = async (idx, val0to127) => {
    await send([0xB0, FADER(idx), Math.max(0, Math.min(127, Math.round(val0to127)))]);
    await page.waitForTimeout(20);
  };
  const state = () => page.evaluate(() => window.apc.state());
  const leds = () => page.evaluate(() => window.apc.leds());

  const assertCleanLEDs = async (label) => {
    const arr = await leds();
    assert.equal(arr.length, 81, `${label}: expected 81 LEDs (64 pads + 17 buttons), got ${arr.length}`);
    const bad = arr.filter((l) => l.note <= 63 && FLAGGED_VELOCITIES.has(l.colour));
    assert.equal(bad.length, 0, `${label}: forbidden APC LED velocities found: ${JSON.stringify(bad)}`);
    return arr;
  };

  const shot = async (name) => {
    await page.waitForTimeout(60);
    await assertCleanLEDs(name);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    assert.equal(overflow, false, `${name}: horizontal overflow detected`);
    await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), fullPage: false });
  };

  const reset = async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean(window.apc && window.apc.state));
    await page.waitForTimeout(60);
  };

  return {
    send, noteDown, noteUp, tap, fader, state, leds, assertCleanLEDs, shot, reset,
    assertNoErrors: () => {
      assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join("; ")}`);
      assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join("; ")}`);
    }
  };
}

const results = [];

async function runScenario(id, title, fn, h) {
  await h.reset();
  try {
    const detail = await fn(h);
    h.assertNoErrors();
    results.push({ id, title, pass: true, detail });
    console.log(`PASS [${id}] ${title} -> ${detail}`);
  } catch (err) {
    results.push({ id, title, pass: false, detail: err.message });
    console.error(`FAIL [${id}] ${title}: ${err.stack || err.message}`);
    throw err;
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const h = await makeHarness(page);

  try {
    // =========================================================================
    // S1: Lock Mover (Varytec Hero), set Colour = Red & Tilt = 30%, save setup
    // =========================================================================
    await runScenario("S1", "Lock Mover, Red + Tilt 30%, save setup", async (h) => {
      // Lock T1 (Mover)
      await h.tap(T(0));
      let st = await h.state();
      assert.equal(st.view, "FIXTURE");
      assert.equal(st.lockedFixture, "mover");
      let l = await h.assertCleanLEDs("S1-lock");
      assert.equal(l.find((x) => x.note === T(0)).colour, 1, "T1 track button must light solid Red when locked");

      // Set Colour = Red (COLOR_SWATCHES_16[3] = Row 0 Col 7 = note 63)
      await h.tap(pad(0, 7));
      // Sweep F6 (Tilt, CC 53) to catch Mover's rest tilt (110 -> CC 55) then pull to 30% (CC 38 -> DMX 76 = 29.8%)
      await h.fader(5, 55);
      await h.fader(5, 38);
      st = await h.state();
      assert.equal(st.params.mover.rgbw[0], 255, "Mover Red channel must be 255");
      assert.ok(st.params.mover.rgbw[1] < 32 && st.params.mover.rgbw[2] < 32, "Mover G/B must be near 0 for Red");
      assert.ok(st.params.mover.tiltPct >= 28 && st.params.mover.tiltPct <= 32, `Mover Tilt must be ~30%, got ${st.params.mover.tiltPct}%`);
      // Verify real Universe 1 DMX output bytes (Mover U1 Ch 1..23: Tilt off 2 -> idx 2; ColorWhl off 7 -> idx 7 = 18 Red; Wash Red off 15 -> idx 15 = 255)
      assert.equal(st.dmx.universe1[2], st.params.mover.tilt, "U1 Ch 3 (Tilt) must match Mover tilt");
      assert.equal(st.dmx.universe1[7], 18, "U1 Ch 8 (Spot Color Wheel) must be Red (18)");
      assert.equal(st.dmx.universe1[15], 255, "U1 Ch 16 (Wash Red) must be 255");

      // Arm S3 SAVE -> Row 6 Steps pulse Green -> tap Step 4 (Row 6 Col 3)
      await h.tap(S3_SAVE);
      l = await h.assertCleanLEDs("S1-save-armed");
      assert.equal(l.find((x) => x.note === pad(6, 3)).channel, 10, "Step 4 pad must pulse on save arm (ch 10 = 0x9A)");
      await h.shot("S1-mover-save-armed");

      await h.tap(pad(6, 3));
      st = await h.state();
      const saved = st.steps.mover[3];
      assert.ok(saved, "Mover Step 4 must be saved");
      assert.equal(saved.vals.r, 255, "Saved Mover Step must store Red = 255");
      assert.ok(saved.vals.tilt >= 72 && saved.vals.tilt <= 80, `Saved Mover Step tilt expected ~76, got ${saved.vals.tilt}`);
      await h.shot("S1-mover-saved");
      return `Mover saved "${saved.name}" (R=${saved.vals.r}, Tilt=${st.params.mover.tiltPct}%, U1[2]=${st.dmx.universe1[2]})`;
    }, h);

    // =========================================================================
    // S2: Lock Ball -> Blue -> save; Rows -> Plasma -> save; build Look on pad
    // =========================================================================
    await runScenario("S2", "Ball Blue + Rows Plasma + Mover -> Look on pad", async (h) => {
      // 1. Mover Red + Tilt 30% -> save Step 4
      await h.tap(T(0));
      await h.tap(pad(0, 7)); // Red
      await h.fader(5, 55);
      await h.fader(5, 38);   // Tilt ~30%
      await h.tap(S3_SAVE);
      await h.tap(pad(6, 3)); // Mover Step 4

      // 2. Lock Ball (T4), set heads Blue (COLOR_SWATCHES_16[9] = Row 2 Col 5), save Step 4
      await h.tap(T(3));
      let st = await h.state();
      assert.equal(st.lockedFixture, "ball");
      await h.tap(pad(2, 5)); // Blue
      st = await h.state();
      assert.equal(st.params.ball.sideA[2], 255, "Ball Side A Blue must be 255");
      assert.equal(st.params.ball.sideB[2], 255, "Ball Side B Blue must be 255");
      await h.tap(S3_SAVE);
      await h.tap(pad(6, 3)); // Ball Step 4
      st = await h.state();
      assert.equal(st.steps.ball[3].vals.bA, 255, "Saved Ball Step 4 must have Blue=255");

      // 3. Lock WLED Rows (T6), set Plasma (Row 0 Col 3), save Pattern 3 (Row 7 Col 2)
      await h.tap(T(5));
      await h.tap(pad(0, 3)); // Plasma (kind=3)
      st = await h.state();
      assert.equal(st.params.rows.effect, "Plasma");
      await h.tap(S3_SAVE);
      await h.tap(pad(7, 2)); // Save Pattern 3 (pt_rows_2 = Plasma)
      st = await h.state();
      assert.equal(st.patterns[2].effect, "Plasma", "Saved Rows Pattern 3 must be Plasma");
      await h.shot("S2-rows-plasma-saved");

      // 4. Return to STAGE, store combined Mover + Ball + Rows Look onto empty Look pad #8 (STAGE Row 2 Col 7 -> index 7)
      await h.tap(S1_STAGE);
      await h.tap(S3_SAVE);
      await h.tap(pad(2, 7)); // Empty Look #8 (index 7)
      st = await h.state();
      const lk8 = st.looks[7];
      assert.ok(lk8, "Look #8 must exist on pad Row 2 Col 7");
      const fixturesInLook = new Set(lk8.uses.map((u) => u.fixture));
      assert.ok(fixturesInLook.has("mover") && fixturesInLook.has("ball") && fixturesInLook.has("rows"),
        `Look #8 must combine mover+ball+rows, got ${[...fixturesInLook].join(",")}`);

      // Switch to Look #1 (Row 2 Col 0) then press Look #8 pad (Row 2 Col 7) and verify Mover Red + Ball Blue + Rows Plasma play!
      await h.tap(pad(2, 0));
      await h.tap(pad(2, 7));
      st = await h.state();
      assert.equal(st.playing.activeLook, 7);
      assert.equal(st.params.mover.rgbw[0], 255, "Playing Look #8 must drive Mover Red");
      assert.equal(st.params.ball.sideA[2], 255, "Playing Look #8 must drive Ball Blue");
      assert.equal(st.params.rows.effect, "Plasma", "Playing Look #8 must drive Rows Plasma");
      assert.ok(st.dmx.ddpRows.totalSum > 0, "4x80 WLED DDP pixels must be lit");
      // Verify exact /rig 512-byte DMX layout: Ball 49ch @ U1/31 (0-idx 30: +5=Dim, +7..+26=LED1-5, +27..+46=LED6-10) & U1..U5 length 512
      assert.equal(st.dmx.universe1.length, 512, "U1 must be 512 bytes");
      for (let u = 1; u <= 5; u++) assert.equal(st.dmx.universes[u].length, 512, `U${u} must be 512 bytes`);
      assert.ok(st.dmx.universe1[35] > 0, "U1[35] (Ball ch 6 Master Dimmer @ DMX 36) must be > 0");
      assert.equal(st.dmx.universe1[39], 255, "U1[39] (Ball LED 1 Blue @ DMX 40) must be 255");
      assert.equal(st.dmx.universe1[59], 255, "U1[59] (Ball LED 6 Blue @ DMX 60) must be 255");
      await h.shot("S2-look-playing");
      return `Look #8 "${lk8.name}" plays Mover Red + Ball Blue + Rows Plasma (${st.dmx.ddpRows.totalSum} DDP sum)`;
    }, h);

    // =========================================================================
    // S3: Build 3 looks, set tempo 128 BPM, put 3 looks on timeline, 4 beats each
    // =========================================================================
    await runScenario("S3", "3 looks + 128 BPM + timeline 4 beats each", async (h) => {
      // Build 3 fresh looks onto empty slots #8, #9, #10 (STAGE Row 2 Col 7, Row 3 Col 0, Row 3 Col 1)
      const combos = [
        [pad(4, 0), pad(4, 3), pad(4, 5), pad(2, 7)], // Look #8 (index 7)
        [pad(5, 0), pad(5, 3), pad(5, 5), pad(3, 0)], // Look #9 (index 8)
        [pad(6, 0), pad(6, 3), pad(6, 5), pad(3, 1)]  // Look #10 (index 9)
      ];
      for (const [mPad, bPad, rPad, destLook] of combos) {
        await h.tap(mPad);
        await h.tap(bPad);
        await h.tap(rPad);
        await h.tap(S3_SAVE);
        await h.tap(destLook);
      }
      let st = await h.state();
      assert.ok(st.looks[7] && st.looks[8] && st.looks[9], "All 3 newly built looks (#8,#9,#10) must exist");

      // Switch to TIMELINE (S2)
      await h.tap(S2_TIMELINE);
      st = await h.state();
      assert.equal(st.view, "TIMELINE");

      // Set Tempo to 128 BPM via S5 TAP TEMPO (468.75 ms interval -> 128 BPM), then fine-nudge if JS timer jitters
      await h.tap(S5_TAP, 10);
      await page.waitForTimeout(458);
      await h.tap(S5_TAP, 10);
      await page.waitForTimeout(458);
      await h.tap(S5_TAP, 10);
      st = await h.state();
      // Fine-nudge to exact 128 BPM using hardware Timeline BPM pads (Row 6 Col 1 = -1, Col 2 = +1)
      let guard = 0;
      while (st.tempo.bpm !== 128 && guard++ < 30) {
        await h.tap(st.tempo.bpm < 128 ? pad(6, 2) : pad(6, 1));
        st = await h.state();
      }
      assert.equal(st.tempo.bpm, 128, `Tempo must be 128 BPM, got ${st.tempo.bpm}`);

      // Assign Looks #8, #9, #10 (Timeline Rows 4-5) to Cues 1, 2, 3 (Row 0 Cols 0, 1, 2) with 4 beats each (Row 2 Col 2)
      const cueTargets = [
        { cueCol: 0, lookPad: pad(4, 7), expectedLookIdx: 7 },
        { cueCol: 1, lookPad: pad(5, 0), expectedLookIdx: 8 },
        { cueCol: 2, lookPad: pad(5, 1), expectedLookIdx: 9 }
      ];
      for (const ct of cueTargets) {
        await h.tap(pad(0, ct.cueCol)); // Select Cue
        await h.tap(ct.lookPad);        // Bind Look #8/#9/#10
        await h.tap(pad(2, 2));         // Set Length = 4 beats (BEAT_LENGTHS[2] = 4)
        await h.tap(pad(3, 0));         // Snap fade = 0 beats
      }
      st = await h.state();
      assert.equal(st.timeline.cues[0].lookIdx, 7);
      assert.equal(st.timeline.cues[0].beats, 4);
      assert.equal(st.timeline.cues[1].lookIdx, 8);
      assert.equal(st.timeline.cues[1].beats, 4);
      assert.equal(st.timeline.cues[2].lookIdx, 9);
      assert.equal(st.timeline.cues[2].beats, 4);
      await h.shot("S3-timeline-128bpm");
      return `3 new looks on Cues 1-3 (4 beats each) @ ${st.tempo.bpm} BPM`;
    }, h);

    // =========================================================================
    // S4: Run the show: Go, Go, Back, Go, then release everything (Haze untouched)
    // =========================================================================
    await runScenario("S4", "Run show: Go, Go, Back, Go, Release (Haze safe)", async (h) => {
      // First bring Haze up to ~40% on T2 so we prove Release leaves Haze untouched!
      await h.tap(T(1)); // Lock T2 Haze (starts at rest 0!)
      await h.fader(0, 0);  // Catch F1 at rest 0
      await h.fader(0, 52); // F1 = Haze level ~40% (~104 DMX)
      let st = await h.state();
      const hazeBefore = st.params.haze.haze;
      assert.ok(hazeBefore >= 90, `Haze must be active before show test, got ${hazeBefore}`);
      await h.tap(S1_STAGE);

      // Clean dark boot: activeCue starts null -> 1st Go starts Cue 0 (Intro)
      assert.equal((await h.state()).playing.activeCue, null);
      await h.tap(S6_GO);
      assert.equal((await h.state()).playing.activeCue, 0, "1st Go from dark -> Cue 0 (Intro)");

      // Go -> Cue 1 (Build)
      await h.tap(S6_GO);
      st = await h.state();
      assert.equal(st.playing.activeCue, 1, "2nd Go -> Cue 1 (Build)");

      // Go -> Cue 2 (Drop)
      await h.tap(S6_GO);
      st = await h.state();
      assert.equal(st.playing.activeCue, 2, "3rd Go -> Cue 2 (Drop)");
      await h.shot("S4-drop-playing");

      // Back -> Cue 1 (Build)
      await h.tap(S7_BACK);
      st = await h.state();
      assert.equal(st.playing.activeCue, 1, "Back -> Cue 1");

      // Go -> Cue 2 (Drop)
      await h.tap(S6_GO);
      st = await h.state();
      assert.equal(st.playing.activeCue, 2, "Next Go -> Cue 2");

      // Release everything: S4 CLEAR releases Show -> all 5 lights dark, Haze untouched!
      await h.tap(S4_CLEAR);
      st = await h.state();
      if (st.playing.activeLook !== null) {
        await h.tap(S4_CLEAR);
        st = await h.state();
      }
      assert.equal(st.playing.activeLook, null, "Show must be released");
      assert.equal(st.params.mover.spotDim, 0, "Mover spot dark");
      assert.equal(st.params.mover.washDim, 0, "Mover wash dark");
      assert.equal(st.params.uv.dim, 0, "UV dark");
      assert.equal(st.params.ball.dim, 0, "Ball dark");
      assert.equal(st.params.strobe.dim, 0, "Strobe dark");
      assert.equal(st.params.rows.bright, 0, "Rows dark");
      assert.equal(st.dmx.ddpRows.totalSum, 0, "DDP rows sum must be 0");
      assert.equal(st.params.haze.haze, hazeBefore, "Haze MUST remain untouched after full release!");
      await h.shot("S4-released-dark-haze-safe");
      return `Go/Go/Back/Go followed next-frame; Release darkened all 5 lights while Haze stayed ${st.params.haze.haze}`;
    }, h);

    // =========================================================================
    // S5: Safety (Magnet Catch): Fader 1 high -> lock low fixture -> nudge F1 -> NO DMX jump!
    // =========================================================================
    await runScenario("S5", "Safety: Magnet Catch prevents DMX jump", async (h) => {
      // Lock T1 Mover and push F1 (Spot Dim) HIGH (CC 120 -> DMX ~241)
      await h.tap(T(0));
      await h.fader(0, 0);   // Catch rest Spot Dim (0 -> CC 0)
      await h.fader(0, 120); // Push F1 high (DMX ~241)
      let st = await h.state();
      assert.ok(st.params.mover.spotDim >= 230, "Mover Spot Dim must be high");

      // Now lock T3 UV whose dimmer is LOW (0)
      await h.tap(T(2));
      st = await h.state();
      assert.equal(st.lockedFixture, "uv");
      assert.equal(st.params.uv.dim, 0, "UV dim starts at 0");
      assert.equal(st.faders[0].caught, false, "F1 MUST be uncaught when switching from high to low");

      // Nudge F1 slightly (120 -> 110 -> 100): UV dim MUST stay 0 (NO jump!)
      await h.fader(0, 110);
      st = await h.state();
      assert.equal(st.params.uv.dim, 0, "UV dim MUST NOT jump on small F1 move while uncaught");
      assert.equal(st.faders[0].overlayActive, true, "Magnet Catch elevator overlay must be visible on 8x8 LEDs");
      await h.shot("S5-magnet-catch-elevator");

      // Sweep F1 down to target (0) -> picks up cleanly -> push to 64 -> UV dim tracks smoothly
      await h.fader(0, 0);
      st = await h.state();
      assert.equal(st.faders[0].caught, true, "F1 must catch when crossing target 0");
      await h.fader(0, 64);
      st = await h.state();
      assert.ok(st.params.uv.dim >= 120 && st.params.uv.dim <= 136, `After catch, UV dim tracks smoothly (${st.params.uv.dim})`);
      await h.shot("S5-caught-smooth");
      return `No jump on uncaught move (UV stayed 0); caught cleanly at 0 then tracked to ${st.params.uv.dim}`;
    }, h);

    // =========================================================================
    // S6: A wrong press in every mode -> nothing invalid happens; refusal visible on LEDs
    // =========================================================================
    await runScenario("S6", "Wrong press refused in every mode", async (h) => {
      // 1. STAGE mode: tap unpatched T8 (Col 7, Row 4 = pad(4,7)) -> refused!
      await h.tap(pad(4, 7));
      let st = await h.state();
      assert.ok(st.lastRefusal && st.lastRefusal.reason.includes("No fixture"), "STAGE refusal recorded");
      let l = await h.assertCleanLEDs("S6-stage-refusal");
      assert.equal(l.find((x) => x.note === pad(4, 7)).channel, 12, "STAGE refused pad blinks red (ch 12 = 0x9C)");
      await h.shot("S6-stage-refusal");

      // 2. FIXTURE mode: lock T2 (Haze, guard-only) and tap Main tab (Row 6 Col 4) -> refused!
      await h.tap(T(1));
      await h.tap(pad(6, 4));
      st = await h.state();
      assert.ok(st.lastRefusal && st.lastRefusal.reason.includes("Guarded"), "FIXTURE refusal recorded");
      l = await h.assertCleanLEDs("S6-fixture-refusal");
      assert.equal(l.find((x) => x.note === pad(6, 4)).channel, 12, "FIXTURE refused pad blinks red (ch 12 = 0x9C)");
      await h.shot("S6-fixture-refusal");

      // 3. TIMELINE mode: bind Cue 1 to empty Look #16 (Row 5 Col 7) -> refused!
      await h.tap(S2_TIMELINE);
      await h.tap(pad(5, 7));
      st = await h.state();
      assert.ok(st.lastRefusal && st.lastRefusal.reason.includes("Empty"), "TIMELINE refusal recorded");
      l = await h.assertCleanLEDs("S6-timeline-refusal");
      assert.equal(l.find((x) => x.note === pad(5, 7)).channel, 12, "TIMELINE refused pad blinks red (ch 12 = 0x9C)");
      await h.shot("S6-timeline-refusal");

      return "Refusals cleanly blocked & flashed 0x9C Red in STAGE, FIXTURE, and TIMELINE";
    }, h);

    // =========================================================================
    // S8: Bossylights 5 primitives (Mover Step + Ball 3-Step Seq + Rows Pattern->ColorStep, stacked & editable)
    // =========================================================================
    await runScenario("S8", "Compose Look from 5 Bossylights primitives", async (h) => {
      // 1. Mover Step: lock T1, set Red + Tilt 30%, set Prop Scope = All, save Step 4 (st_mover_3)
      await h.tap(T(0));
      await h.tap(pad(0, 7)); // Red
      await h.fader(5, 55);
      await h.fader(5, 38);   // Tilt ~30%
      await h.tap(S3_SAVE);
      await h.tap(pad(6, 3)); // Save st_mover_3

      // 2. Ball 3-Step Sequence: lock T4, press S3 SAVE -> Row 7 Col 2 (Seq 3) -> pick Steps 1, 2, 3 -> commit!
      await h.tap(T(3));
      await h.tap(S3_SAVE);
      await h.tap(pad(7, 2)); // Start building Ball Seq #3
      let st = await h.state();
      assert.ok(st.seqBuild && st.seqBuild.fixId === "ball", "Ball Sequence builder must be active");
      await h.tap(pad(6, 0)); // Pick Step 1 (st_ball_0)
      await h.tap(pad(6, 1)); // Pick Step 2 (st_ball_1)
      await h.tap(pad(6, 2)); // Pick Step 3 (st_ball_2)
      await h.shot("S8-ball-seq-building");
      await h.tap(pad(7, 2)); // Commit 3-step Sequence (sq_ball_2)!
      st = await h.state();
      const ballSeq = st.sequences.ball[2];
      assert.ok(ballSeq && ballSeq.items.length === 3, "Ball Sequence must hold 3 step references");

      // 3. Rows Matrix Pattern referencing a Colour Step: lock T6, create Colour Step 4 (st_rows_3), pick Plasma, save Pattern 3
      await h.tap(T(5));
      await h.tap(pad(4, 5)); // Pal C1
      await h.tap(pad(3, 5)); // Green
      await h.tap(pad(4, 6)); // Pal C2
      await h.tap(pad(2, 6)); // Cyan
      await h.tap(S3_SAVE);
      await h.tap(pad(6, 3)); // Save Colour Step 4 (st_rows_3)
      await h.tap(pad(0, 3)); // Select Plasma effect
      await h.tap(S3_SAVE);
      await h.tap(pad(7, 2)); // Save Pattern 3 (pt_rows_2 referencing st_rows_3!)
      st = await h.state();
      const rowsPat = st.patterns[2];
      assert.equal(rowsPat.effect, "Plasma");
      assert.equal(rowsPat.colorStepId, "st_rows_3", "Rows Pattern must reference Colour Step st_rows_3 by ID");

      // 4. Stamp empty Look #8 (STAGE Row 2 Col 7 -> index 7) on STAGE from these 3 live primitives
      await h.tap(S1_STAGE);
      await h.tap(S3_SAVE);
      await h.tap(pad(2, 7)); // Empty Look #8 (index 7)
      st = await h.state();
      const lk8 = st.looks[7];
      const uMover = lk8.uses.find((u) => u.fixture === "mover");
      const uBall = lk8.uses.find((u) => u.fixture === "ball");
      const uRows = lk8.uses.find((u) => u.fixture === "rows");
      assert.equal(uMover.kind, "step");
      assert.equal(uMover.refId, "st_mover_3");
      assert.equal(uBall.kind, "sequence");
      assert.equal(uBall.refId, "sq_ball_2");
      assert.equal(uRows.kind, "pattern");
      assert.equal(uRows.refId, "pt_rows_2");
      assert.equal(uRows.colorStepId, "st_rows_3");
      await h.shot("S8-primitives-look-live");

      // 5. Prove live editability by reference: edit Colour Step st_rows_3 to Red -> Look #8 immediately updates without re-saving!
      await h.tap(T(5));
      await h.tap(pad(4, 5)); // Pal C1
      await h.tap(pad(0, 7)); // Red [255, 16, 16]
      await h.tap(S3_SAVE);
      await h.tap(pad(6, 3)); // Overwrite st_rows_3
      await h.tap(S4_CLEAR);  // Release manual so Look #8 Show drives stage alone!
      await h.tap(S1_STAGE);
      st = await h.state();
      assert.equal(st.playing.activeLook, 7, "Look #8 still playing");
      assert.equal(st.params.rows.effect, "Plasma", "Plasma motion stayed intact");
      assert.equal(st.params.rows.palette[0][0], 255, "Live-edited Colour Step propagated into playing Look #8!");
      await h.shot("S8-live-ref-propagated");
      return `Look #8 stores Step(${uMover.refId}) + 3-Step Seq(${uBall.refId}) + Pattern(${uRows.refId}->${uRows.colorStepId}); live Step edit propagated!`;
    }, h);

    // =========================================================================
    // S9: One song -> one show (intro, build, drop, break, outro in beats; Go walks parts)
    // =========================================================================
    await runScenario("S9", "One song -> one show (intro/build/drop/break/outro)", async (h) => {
      await h.tap(S2_TIMELINE);
      let st = await h.state();
      assert.equal(st.show.version, 8, "Show format v8");
      assert.equal(st.show.song.title, "Midnight Drive");
      const parts = st.show.parts.slice(0, 5).map((p) => p.part);
      assert.deepEqual(parts, ["intro", "build", "drop", "break", "outro"], "Show must contain all 5 song parts");
      assert.ok(st.show.parts.every((p) => typeof p.beats === "number" && p.beats > 0), "Every song part timed in beats");

      // Walk all 5 song parts via S6 GO from clean dark boot and verify each part advances cleanly
      const visited = [];
      for (let i = 0; i < 5; i++) {
        await h.tap(S6_GO);
        st = await h.state();
        visited.push(st.show.parts[st.playing.activeCue].part);
        if (st.show.parts[st.playing.activeCue].part === "drop") {
          await h.shot("S9-song-show-drop");
        }
      }
      assert.deepEqual(visited, ["intro", "build", "drop", "break", "outro"]);
      await h.shot("S9-song-show-outro");
      return `Show "${st.show.song.title}" walked [${visited.join(" -> ")}] in beats @ ${st.tempo.bpm} BPM`;
    }, h);

    // =========================================================================
    // S10: Busking (Looks, Group Masters, FX Speed, Flash, Blackout, Master, One Who-Wins Table)
    // =========================================================================
    await runScenario("S10", "Live busking + single Who-Wins table", async (h) => {
      // 1. Trigger Full Drop Look #4 (STAGE Row 2 Col 3 -> index 3)
      await h.tap(pad(2, 3));
      let st = await h.state();
      assert.equal(st.playing.activeLook, 3);

      // 2. Group Master on F1 (Mover dimmer scale to 50%) + Effect Speed on F8 (x2, catch at 64 first!)
      await h.fader(0, 127); // Catch F1 at 100%
      await h.fader(0, 64);  // Scale Mover group to ~50%
      await h.fader(7, 64);  // Catch F8 FX Speed at x1 (128 -> CC 64)
      await h.fader(7, 120); // F8 FX Speed -> x2
      st = await h.state();
      assert.equal(st.tempo.effectSpeed, 2, "F8 must set live FX speed to x2");
      assert.ok(st.playing.groupMasters.mover < 140, "F1 Group Master scales Mover");

      // 3. Momentary Flash/Bump on White Peak Look #6 (STAGE Row 2 Col 5, hold >240ms) -> Who-Wins rank becomes 'flash'
      await h.noteDown(pad(2, 5), 127);
      await page.waitForTimeout(280);
      st = await h.state();
      assert.equal(st.whoWins.activeLayer, "flash", "Flash must beat Show & Manual in Who-Wins table");
      assert.equal(st.playing.flashLook, 5);
      await h.shot("S10-busking-flash");
      await h.noteUp(pad(2, 5));
      await page.waitForTimeout(25);

      // 4. Master F9 catch at 100% (127) then pull down to 50% (64), then Blackout S8 -> Who-Wins rank becomes 'blackout'
      await h.fader(8, 127); // Catch F9 Master at 100%
      await h.fader(8, 64);  // Pull Master to 50%
      st = await h.state();
      assert.ok(st.playing.master >= 120 && st.playing.master <= 135, "Master fader F9 scales rig");

      await h.tap(S8_BLACKOUT);
      st = await h.state();
      assert.equal(st.whoWins.activeLayer, "blackout", "Blackout is top rank in Who-Wins table");
      assert.equal(st.params.mover.spotDim, 0);
      assert.equal(st.params.strobe.dim, 0);
      assert.equal(st.dmx.ddpRows.totalSum, 0);
      await h.shot("S10-busking-blackout");
      return "Busked Drop + F1 Group Master + F8 x2 FX + Flash + F9 Master + Blackout (all via Who-Wins)";
    }, h);

    // =========================================================================
    // S7: Beginner first 2 minutes, LED-only discoverability snapshot & checks
    // =========================================================================
    await runScenario("S7", "Beginner LED-only discoverability (S1..S4)", async (h) => {
      // Fresh boot STAGE: Look pads lit Cyan/White (Row 2), S1 STAGE solid, S3 SAVE ready, S6 GO bright, S8 BLACKOUT off
      const stageLeds = await h.assertCleanLEDs("S7-boot-stage");
      assert.equal(stageLeds.find((x) => x.note === S1_STAGE).colour, 1, "S1 lit solid on Stage");
      assert.ok(stageLeds.find((x) => x.note === pad(2, 0)).colour > 0, "Look #1 lit on Stage");
      await h.shot("S7-beginner-boot");

      // Press T1 -> Track lights solid Red, XY (left 4x4) + Colour (right 4x4) immediately illuminate
      await h.tap(T(0));
      const fixLeds = await h.assertCleanLEDs("S7-fixture-discover");
      assert.equal(fixLeds.find((x) => x.note === T(0)).colour, 1, "Locked T1 solid Red");
      assert.ok(fixLeds.find((x) => x.note === pad(0, 7)).colour === 72, "Red swatch pad visibly lit Red (72)");
      await h.shot("S7-beginner-fixture");
      return "All discovery signifiers verified on 81 hardware LEDs with zero flagged velocities";
    }, h);

    // =========================================================================
    // B1 (Beginner Show-Off): Zero-Panic Haze & Patch-Only Reset Safety Shield
    // =========================================================================
    await runScenario("B1", "Beginner: Haze & zero-Reset safety shield + safe Blackout", async (h) => {
      // Turn Haze up to 50% (catch F1 at rest 0 first)
      await h.tap(T(1));
      await h.fader(0, 0);
      await h.fader(0, 64);
      const hazeLevel = (await h.state()).params.haze.haze;
      assert.ok(hazeLevel > 110);

      // Beginner taps ID on Haze (Row 6 Col 7) -> refused!
      await h.tap(pad(6, 7));
      let st = await h.state();
      assert.ok(st.lastRefusal && st.lastRefusal.reason.includes("Haze safety"));

      // Beginner locks Mover, opens Guard! tab (Row 6 Col 6) -> NO Reset pad exists on hardware (Patch-only!)
      await h.tap(T(0));
      await h.tap(pad(6, 6));
      await h.tap(pad(1, 1));
      st = await h.state();
      assert.equal(st.dmx.byChannel["mover.autoReset"], 0, "Hardware Guard tab has zero Reset pads (Patch-only)");

      // Panic Blackout (S8): all lights 0, Haze untouched!
      await h.tap(S8_BLACKOUT);
      st = await h.state();
      assert.equal(st.params.mover.spotDim, 0);
      assert.equal(st.params.haze.haze, hazeLevel, "Panic Blackout must never drop Haze");
      await h.shot("B1-beginner-safety-shield");
      return `Haze ID refused, zero hardware Reset pads, Blackout left Haze intact at ${hazeLevel}`;
    }, h);

    // =========================================================================
    // B2 (Beginner Show-Off): Zero-Shift Hold S3 UNDO + Hold S1 LIVE Show Guard
    // =========================================================================
    await runScenario("B2", "Beginner: Hold S3 Hardware UNDO + Hold S1 LIVE Lock (zero Shift)", async (h) => {
      const origName = (await h.state()).looks[0].name;
      const origUses = JSON.stringify((await h.state()).looks[0].uses);

      // Beginner accidentally alters Mover to Step 3 and overwrites Look #1 (Row 2 Col 0)
      await h.tap(pad(6, 0));
      await h.tap(S3_SAVE);
      await h.tap(pad(2, 0));
      let st = await h.state();
      assert.notEqual(JSON.stringify(st.looks[0].uses), origUses, "Look #1 was modified");

      // Panic! Hold S3 SAVE (>= 500ms, zero Shift!) -> Hardware UNDO restores Look #1 cleanly
      await h.noteDown(S3_SAVE, 127);
      await page.waitForTimeout(560);
      await h.noteUp(S3_SAVE);
      await page.waitForTimeout(40);
      st = await h.state();
      assert.equal(JSON.stringify(st.looks[0].uses), origUses, "Hold S3 Hardware UNDO restored Look #1!");

      // Lock show with Hold S1 STAGE (>= 500ms, zero Shift!) -> LIVE ON! Try S3 SAVE -> refused; S6 GO still works!
      await h.noteDown(S1_STAGE, 127);
      await page.waitForTimeout(560);
      await h.noteUp(S1_STAGE);
      await page.waitForTimeout(40);
      st = await h.state();
      assert.equal(st.playing.live, true, "LIVE lock must be active");
      await h.tap(S3_SAVE);
      st = await h.state();
      assert.equal(st.saveArmed, false, "SAVE refused under LIVE lock");
      assert.ok(st.lastRefusal && st.lastRefusal.reason.includes("LIVE"));
      await h.tap(S6_GO);
      st = await h.state();
      assert.equal(st.playing.activeCue, 0, "GO starts Cue 1 (Intro) cleanly under LIVE lock");
      await h.shot("B2-beginner-undo-live");
      return `Hold S3 UNDO restored "${origName}"; Hold S1 LIVE blocked SAVE while GO worked`;
    }, h);

    // =========================================================================
    // B3 (Beginner Show-Off): Instant 2-Pad Blend & Stamp on Stage
    // =========================================================================
    await runScenario("B3", "Beginner: 2-pad instant Stage blend + stamp", async (h) => {
      // On Stage, tap Mover Step 3 (Row 6 Col 0) + Rows Palette 3 (Row 6 Col 5) -> instant Pink manual preview
      await h.tap(pad(6, 0));
      await h.tap(pad(6, 5));
      let st = await h.state();
      assert.equal(st.whoWins.activeLayer, "manual");
      await h.shot("B3-beginner-blend-preview");

      // Stamp onto empty Look #8 (STAGE Row 2 Col 7 -> index 7)
      await h.tap(S3_SAVE);
      await h.tap(pad(2, 7));
      st = await h.state();
      assert.ok(st.looks[7], "New Look #8 stamped in 4 taps total");
      assert.equal(st.playing.activeLook, 7);
      await h.shot("B3-beginner-blend-stamped");
      return `2-pad Stage blend stamped to Look #8 "${st.looks[7].name}" in 4 taps`;
    }, h);

    // =========================================================================
    // X1 (Expert Show-Off): Multi-Fixture Busk Stack + Beams Master + HTP + Surgical Release
    // =========================================================================
    await runScenario("X1", "Expert: Colour stack + Beams F7 + HTP + surgical release", async (h) => {
      // Fire Full Drop Look #4 (STAGE Row 2 Col 3 -> index 3)
      await h.tap(pad(2, 3));
      // Stack Red Colour Override across all RGB fixtures (STAGE Row 4 Col 6)
      await h.tap(pad(4, 6));
      // Toggle Who-Wins Dimmer Rule to HTP (STAGE Row 7 Col 6)
      await h.tap(pad(7, 6));
      // Pull Beams Group Master F7 (index 6) to 50% (scales Mover + Ball + Strobe, keeps WLED Rows 100%)
      await h.fader(6, 127); // Catch 100%
      await h.fader(6, 64);  // 50%
      let st = await h.state();
      assert.equal(st.whoWins.colorStackOverride, "red");
      assert.equal(st.whoWins.dimmerRule, "highest");
      assert.equal(st.params.mover.rgbw[0], 255);
      assert.equal(st.params.ball.sideA[0], 255);
      assert.ok(st.playing.groupMasters.beams < 140, "Beams master scaled to ~50%");
      await h.shot("X1-expert-busk-stack");

      // Hold S4 CLEAR + tap T1 (Mover) -> surgical release of ONLY Mover while Ball/Strobe keep Red stack!
      await h.noteDown(S4_CLEAR, 127);
      await h.tap(T(0));
      await h.noteUp(S4_CLEAR);
      st = await h.state();
      assert.equal(st.whoWins.perFixture.mover.winner, "show", "Mover surgically released back to Show");
      assert.equal(st.whoWins.perFixture.ball.winner, "manual", "Ball still holds Manual Red stack");
      await h.shot("X1-expert-surgical-release");
      return "Red stack + Beams F7 + HTP + surgical CLEAR+T1 released Mover alone";
    }, h);

    // =========================================================================
    // X2 (Expert Show-Off): Tempo Feed Switch + Beat-Quantized GO + x2 FX Speed
    // =========================================================================
    await runScenario("X2", "Expert: Tempo Feed + Quantized GO + x2 FX Speed", async (h) => {
      // First start Cue 0 (Intro) from clean dark boot
      await h.tap(S6_GO);
      await h.tap(S2_TIMELINE);
      // Cycle Tempo Feed (Row 7 Col 6): Tap -> Audio -> MidiClock
      await h.tap(pad(7, 6));
      await h.tap(pad(7, 6));
      // Start Transport (Row 6 Col 4) & ensure Beat Quantize (Row 6 Col 7) is ON
      await h.tap(pad(6, 4));
      if (!(await h.state()).tempo.quantize) await h.tap(pad(6, 7));
      // Catch F8 FX Speed at x1 (64), then double FX Speed via F8 (CC 55 -> 120 = x2)
      await h.fader(7, 64);
      await h.fader(7, 120);
      // Hit S6 GO -> must QUEUE for next beat instead of firing off-beat!
      await h.tap(S6_GO);
      let st = await h.state();
      assert.equal(st.tempo.feed, "MidiClock");
      assert.equal(st.tempo.quantize, true);
      assert.equal(st.tempo.effectSpeed, 2);
      assert.equal(st.tempo.queuedGo, 1, "GO under Quantize+Playing must queue Cue 2 cleanly");
      await h.shot("X2-expert-quantized-go");
      return `Feed=${st.tempo.feed}, FX=x${st.tempo.effectSpeed}, Quantized GO queued Cue #${st.tempo.queuedGo + 1}`;
    }, h);

    // =========================================================================
    // X3 (Expert Show-Off): Live Reference Swap Under Load (Pattern Motion Preserved, Saved Pattern Immutable)
    // =========================================================================
    await runScenario("X3", "Expert: Live Colour Step hot-swap without mutating saved Pattern", async (h) => {
      // Start Show Drop Look #4 (STAGE Row 2 Col 3 -> index 3: Full Drop using sq_ball_0 + pt_rows_2 -> st_rows_2)
      await h.tap(pad(2, 3));
      let st1 = await h.state();
      assert.equal(st1.params.rows.effect, "Plasma");
      const palBefore = JSON.stringify(st1.params.rows.palette);
      const savedPatColorBefore = st1.patterns[2].colorStepId;

      // Lock T6 Rows and tap Colour Step 1 (Row 6 Col 0) -> swaps palette LIVE while keeping Plasma motion & saved pattern intact!
      await h.tap(T(5));
      await h.tap(pad(6, 0));
      let st2 = await h.state();
      assert.equal(st2.params.rows.effect, "Plasma", "Plasma motion MUST stay uninterrupted on Colour Step swap");
      assert.notEqual(JSON.stringify(st2.params.rows.palette), palBefore, "DDP palette hot-swapped live");
      assert.equal(st2.playing.manualParts.rows.refId, "pt_rows_2", "Pattern ref preserved");
      assert.equal(st2.playing.manualParts.rows.colorStepId, "st_rows_0", "Colour Step ref hot-swapped in manual");
      assert.equal(st2.patterns[2].colorStepId, savedPatColorBefore, "Saved Pattern definition MUST NOT be mutated on live preview!");
      await h.shot("X3-expert-live-palette-hotswap");
      return "Hot-swapped Rows Colour Step live while preserving Plasma motion & saved pattern immutability";
    }, h);

    // =========================================================================
    // D_A1 (Duel Attack 1 Fix): Cold-Boot Unknown Faders + Master Zero-Jump + White-is-YOU Snap
    // =========================================================================
    await runScenario("D_A1", "Duel A1: Cold-boot zero-jump Master F9 + White-is-YOU snap", async (h) => {
      // At cold boot, all 9 faders are unknown (phys=null, caught=false)
      let st = await h.state();
      assert.ok(st.faders.every((f) => f.phys === null && f.caught === false), "All 9 faders must start unknown & uncaught at cold boot");

      // Fire Full Drop Look #4 so stage is bright
      await h.tap(pad(2, 3));
      const dmxBefore = (await h.state()).dmx.universe1.reduce((a, b) => a + b, 0);
      assert.ok(dmxBefore > 200, "Stage must be lit before cold Master test");

      // Operator nudges Master F9 from unknown position to 1 (near bottom): MUST NOT kill the show!
      await h.fader(8, 1);
      st = await h.state();
      assert.equal(st.playing.master, 255, "Master MUST stay 255 on first cold CC=1 (zero DMX jump!)");
      assert.equal(st.faders[8].caught, false, "Master F9 must remain uncaught until target crossed or snapped");
      assert.equal(st.faders[8].overlayActive, true, "Master F9 elevator shaft must show on Col 7");

      // Check WHITE IS YOU pad (row 7, col 7 -> note 7) is pulsing White (ch=8 -> 0x98, colour=3)
      let l = await h.assertCleanLEDs("D_A1-elevator-white-you");
      const youPad = l.find((x) => x.note === pad(7, 7));
      assert.equal(youPad.colour, 3, "WHITE IS YOU pad must be White (vel 3)");
      assert.equal(youPad.channel, 8, "WHITE IS YOU pad must pulse (ch 8 = 0x98)");

      // Tap the pulsing WHITE IS YOU pad -> snaps Master cleanly to phys=1 (~2) AND consumes press without triggering underneath!
      await h.tap(pad(7, 7));
      st = await h.state();
      assert.equal(st.faders[8].caught, true, "Tapping WHITE IS YOU must lock Master fader");
      assert.ok(st.playing.master <= 4, `Master snapped to phys=1 (~2), got ${st.playing.master}`);
      assert.equal(st.view, "STAGE", "WHITE IS YOU press must be consumed without switching view or firing underlying pad");
      await h.shot("D_A1-cold-fader-white-you");
      return "Cold Master F9 CC=1 caused 0 DMX jump; pulsing WHITE IS YOU pad snapped & consumed cleanly";
    }, h);

    // =========================================================================
    // D_A2 (Duel Attack 2 Fix): Clean Dark Boot, Blank Show, No Wrap, Ref-Safe Delete, LIVE Clear Guard
    // =========================================================================
    await runScenario("D_A2", "Duel A2: Dark boot, blank reset(false), no wrap, ref-safe delete, LIVE Clear", async (h) => {
      // 1. Default cold boot is 100% dark & silent (zero light dimmers, zero Haze/Fan, zero Strobe/Reset, zero DDP, activeCue=null)
      let st = await h.state();
      assert.equal(st.playing.activeCue, null, "Boot activeCue must be null (dark)");
      assert.equal(st.playing.activeLook, null, "Boot activeLook must be null (dark)");
      assert.equal(st.params.mover.spotDim, 0, "Boot Mover Spot Dim must be 0");
      assert.equal(st.params.mover.washDim, 0, "Boot Mover Wash Dim must be 0");
      assert.equal(st.params.haze.haze, 0, "Boot Haze must be 0");
      assert.equal(st.params.haze.fan, 0, "Boot Fan must be 0");
      assert.equal(st.params.uv.dim, 0, "Boot UV Dim must be 0");
      assert.equal(st.params.ball.dim, 0, "Boot Ball Dim must be 0");
      assert.equal(st.params.strobe.dim, 0, "Boot Strobe Dim must be 0");
      assert.equal(st.params.rows.bright, 0, "Boot Rows Bright must be 0");
      assert.equal(st.dmx.ddpRows.totalSum, 0, "Boot DDP rows must be 0");
      // Raw U1 safety bytes (dimmers, haze, fan, strobes, macros, resets) all 0
      const darkSafeOffsets = [5, 6, 13, 14, 21, 22, 23, 24, 25, 27, 29, 35, 36, 77, 78, 79, 80, 81, 82, 83];
      for (const off of darkSafeOffsets) {
        assert.equal(st.dmx.universe1[off], 0, `Boot U1[${off}] (DMX ${off + 1}) must be 0`);
      }

      // 2. Non-wrapping BACK at start & Cue 1, non-wrapping GO at last Cue
      await h.tap(S7_BACK);
      st = await h.state();
      assert.equal(st.playing.activeCue, null, "BACK at dark boot must NOT wrap to last cue");
      assert.ok(st.lastRefusal && st.lastRefusal.reason.toLowerCase().includes("start"), "BACK refusal recorded");

      await h.tap(S6_GO); // Cue 0
      await h.tap(S7_BACK); // Refuse at Cue 0!
      st = await h.state();
      assert.equal(st.playing.activeCue, 0, "BACK at Cue 1 must NOT wrap to Cue 8");

      for (let i = 0; i < 8; i++) await h.tap(S6_GO); // Walk to last cue (7) + 1 extra press
      st = await h.state();
      assert.equal(st.playing.activeCue, 7, "GO at last Cue must stop and refuse (never wrap to Cue 1!)");

      // 3. Ref-protected deletion: CLEAR + Mover Step 1 (referenced by Looks) -> REFUSED!
      await h.tap(T(0));
      await h.noteDown(S4_CLEAR, 127);
      await h.tap(pad(6, 0));
      await h.noteUp(S4_CLEAR);
      st = await h.state();
      assert.ok(st.steps.mover[0], "Referenced Mover Step 1 must NOT be deleted");
      assert.ok(st.lastRefusal && st.lastRefusal.reason.includes("used by"), "Ref-safe delete refusal recorded");

      // 4. LIVE double-CLEAR refuses dropping the running Show!
      await h.tap(S1_STAGE);
      await h.tap(pad(2, 3)); // Fire Full Drop Look #4
      await h.noteDown(S1_STAGE, 127);
      await page.waitForTimeout(560);
      await h.noteUp(S1_STAGE);
      await page.waitForTimeout(40);
      assert.equal((await h.state()).playing.live, true);
      await h.tap(S4_CLEAR);
      await h.tap(S4_CLEAR);
      st = await h.state();
      assert.equal(st.playing.activeLook, 3, "Double S4 CLEAR under LIVE must NOT drop the running Show!");
      assert.ok(st.lastRefusal && st.lastRefusal.reason.includes("LIVE"), "LIVE Show protection refusal recorded");

      // 5. Blank empty show via window.apc.reset(false)
      await page.evaluate(() => window.apc.reset(false));
      await page.waitForTimeout(40);
      st = await h.state();
      assert.equal(st.looks.filter(Boolean).length, 0, "Empty show must have 0 looks");
      assert.equal(st.timeline.cues.length, 0, "Empty show must have 0 cues");
      assert.equal(st.dmx.ddpRows.totalSum, 0, "Empty show DDP must be 0");
      for (const off of darkSafeOffsets) {
        assert.equal(st.dmx.universe1[off], 0, `Empty show U1[${off}] must be 0`);
      }
      return "Dark boot 0 DMX, no BACK/GO wrap, ref-safe delete, LIVE Clear guard, blank reset(false) verified";
    }, h);

    // =========================================================================
    // D_A3 (Duel Attack 3 Fix): Inert Shift, Hold S5 BPM Digits, 19/19 Colour Wheel, 1-Press XY Wake
    // =========================================================================
    await runScenario("D_A3", "Duel A3: Inert Shift, Hold S5 BPM digits, 19/19 Colour Wheel, 1-press XY wake", async (h) => {
      // 1. Shift (122) is 100% inert (zero Shift chords, LED stays 0)
      await h.noteDown(SHIFT, 127);
      await h.tap(S8_BLACKOUT);
      await h.noteUp(SHIFT);
      let st = await h.state();
      assert.equal(st.playing.live, false, "Shift+S8 must NOT toggle LIVE (Shift is inert!)");
      assert.equal(st.playing.blackout, true, "S8 alone still works as Blackout");
      await h.tap(S8_BLACKOUT); // release blackout

      // 2. Hold S5 TAP (>= 350ms) displays BPM digits on the 8x8 pads (credit ux-fable!)
      await h.noteDown(S5_TAP, 127);
      await page.waitForTimeout(400);
      let l = await h.assertCleanLEDs("D_A3-bpm-digits");
      const whiteDigitPads = l.filter((x) => x.note <= 63 && x.colour === 3);
      assert.ok(whiteDigitPads.length >= 10, `BPM 2-digit pixel readout must light >=10 white pads, got ${whiteDigitPads.length}`);
      await h.shot("D_A3-bpm-pad-digits");
      await h.noteUp(S5_TAP);
      await page.waitForTimeout(40);

      // 3. 1-press light wake on Mover XY aim from clean dark boot!
      await h.tap(T(0));
      assert.equal((await h.state()).params.mover.spotDim, 0, "Mover starts dark at boot");
      await h.tap(pad(1, 2)); // Tap XY grid pad directly!
      st = await h.state();
      assert.ok(st.params.mover.spotDim >= 180, `1-press XY aim must safely wake Mover beam, got ${st.params.mover.spotDim}`);
      assert.equal(st.params.haze.haze, 0, "1-press XY wake must NEVER wake Haze");

      // 4. All 19/19 Varytec Hero Spot Wash 140 Colour Wheel capabilities reachable (8 Main Row 4 [1-based Row 5] + 11 Extra Rows 0-1)!
      const reachedWheelVals = new Set();
      for (let c = 0; c < 8; c++) {
        await h.tap(pad(4, c));
        reachedWheelVals.add((await h.state()).dmx.universe1[7]);
      }
      await h.tap(pad(6, 5)); // Extra tab!
      for (let i = 0; i < 11; i++) {
        const r = Math.floor(i / 8);
        const c = i % 8;
        await h.tap(pad(r, c));
        reachedWheelVals.add((await h.state()).dmx.universe1[7]);
      }
      assert.equal(reachedWheelVals.size, 19, `Expected all 19 distinct Varytec Colour Wheel DMX values, got ${reachedWheelVals.size}`);
      await h.shot("D_A3-varytec-extra-wheel");
      return `Shift inert, Hold S5 lit ${whiteDigitPads.length} BPM digit pads, 1-press XY woke beam, ${reachedWheelVals.size}/19 Varytec Colour Wheel ranges reachable`;
    }, h);

    // =========================================================================
    // D_FUZZ (Adopted from ux-fable): 400 LIVE + 200 Unlocked Random MIDI Fuzz
    // =========================================================================
    await runScenario("D_FUZZ", "Duel Fuzz: 400 LIVE + 200 unlocked random MIDI inputs", async (h) => {
      // Start Show Drop Look #4, snapshot structural state, engage LIVE Lock (Hold S1 >= 500ms)
      await h.tap(pad(2, 3));
      const snapshotBefore = await page.evaluate(() => {
        const s = window.apc.state();
        return {
          looksJson: JSON.stringify(s.looks),
          cuesJson: JSON.stringify(s.timeline.cues),
          stepsJson: JSON.stringify(s.steps),
          patternsJson: JSON.stringify(s.patterns)
        };
      });
      await h.noteDown(S1_STAGE, 127);
      await page.waitForTimeout(560);
      await h.noteUp(S1_STAGE);
      await page.waitForTimeout(30);
      assert.equal((await h.state()).playing.live, true);

      // Deterministic PRNG for 400 LIVE random MIDI presses (excluding Hold S1 >= 500ms & Haze T2)
      let seed = 3862026;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const livePool = [];
      for (let n = 0; n < 64; n++) livePool.push(n);
      for (const n of [T(0), T(2), T(3), T(4), T(5), S1_STAGE, S2_TIMELINE, S3_SAVE, S4_CLEAR, S5_TAP, S6_GO, S7_BACK, S8_BLACKOUT, SHIFT]) {
        livePool.push(n);
      }

      await page.evaluate(({ pool }) => {
        let s = 3862026;
        const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        for (let i = 0; i < 400; i++) {
          if (r() < 0.25) {
            const f = Math.floor(r() * 9);
            const v = Math.floor(r() * 128);
            window.apc.input([0xB0, 48 + f, v]);
          } else {
            const n = pool[Math.floor(r() * pool.length)];
            window.apc.input([0x90, n, 127]);
            window.apc.input([0x80, n, 0]);
          }
        }
      }, { pool: livePool });

      await h.assertCleanLEDs("D_FUZZ-after-live");
      const snapshotAfterLive = await page.evaluate(() => {
        const s = window.apc.state();
        return {
          looksJson: JSON.stringify(s.looks),
          cuesJson: JSON.stringify(s.timeline.cues),
          stepsJson: JSON.stringify(s.steps),
          patternsJson: JSON.stringify(s.patterns),
          haze: s.params.haze.haze,
          autoReset: s.dmx.byChannel["mover.autoReset"],
          live: s.playing.live
        };
      });
      assert.equal(snapshotAfterLive.live, true, "LIVE lock must survive 400 short presses");
      assert.equal(snapshotAfterLive.looksJson, snapshotBefore.looksJson, "0 Look mutations during 400 LIVE fuzz events");
      assert.equal(snapshotAfterLive.cuesJson, snapshotBefore.cuesJson, "0 Cue mutations during 400 LIVE fuzz events");
      assert.equal(snapshotAfterLive.stepsJson, snapshotBefore.stepsJson, "0 Step mutations during 400 LIVE fuzz events");
      assert.equal(snapshotAfterLive.patternsJson, snapshotBefore.patternsJson, "0 Pattern mutations during 400 LIVE fuzz events");
      assert.equal(snapshotAfterLive.haze, 0, "Haze stayed 0 during 400 LIVE fuzz events");
      assert.equal(snapshotAfterLive.autoReset, 0, "Mover reset stayed 0 during 400 LIVE fuzz events");

      // Now unlock LIVE (Hold S1) and run 200 unlocked fuzz events -> 0 crashes, 0 flagged velocities, 0 fixture resets!
      await h.noteDown(S1_STAGE, 127);
      await page.waitForTimeout(560);
      await h.noteUp(S1_STAGE);
      await page.evaluate(({ pool }) => {
        let s = 999386;
        const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        for (let i = 0; i < 200; i++) {
          if (r() < 0.2) {
            window.apc.input([0xB0, 48 + Math.floor(r() * 9), Math.floor(r() * 128)]);
          } else {
            const n = pool[Math.floor(r() * pool.length)];
            window.apc.input([0x90, n, 127]);
            window.apc.input([0x80, n, 0]);
          }
        }
      }, { pool: livePool });
      await h.assertCleanLEDs("D_FUZZ-after-unlocked");
      const stEnd = await h.state();
      assert.equal(stEnd.dmx.byChannel["mover.autoReset"], 0, "Mover reset stayed 0 during 200 unlocked fuzz events");
      return "400 LIVE fuzz (0 show mutations, 0 haze/reset) + 200 unlocked fuzz (0 crashes, 0 flagged LEDs)";
    }, h);

    console.log(`\nALL ${results.length} SCENARIOS PASSED (0 console errors, 0 flagged APC LED velocities, 0 overflow)!`);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
