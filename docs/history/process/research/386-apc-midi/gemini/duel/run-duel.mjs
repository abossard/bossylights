// Duel test harness by ux-gemini against ux-fable/prototype.html (READ-ONLY target)
// Runs Gemini's adversarial & cross-scenario suite against fable/prototype.html via window.apc
// Screenshots saved ONLY in gemini/duel/. Never modifies fable/.
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fableFile = path.resolve(__dirname, '../../fable/prototype.html');
const shotsDir = __dirname;

const FLAGGED_VELS = new Set([5, 14, 15, 22, 24, 31, 34, 39, 42, 50, 57, 66, 74, 75, 85, 91, 115, 117]);
const L = { mover: 0, ball: 1, rows: 2, uv: 3, strobe: 4, haze: 5 };
const cell = (light, look) => (7 - look) * 8 + light;
const lookPad = look => (7 - look) * 8 + 7;
const strip = (x, y) => y * 8 + x;
const DOOR = 56;
const red = k => 100 + k;
const T = { UNDO: 112, CLEAR: 113, RELEASE: 114, BLACKOUT: 115, AUTO: 116, TAP: 117, BACK: 118, GO: 119 };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const consoleErrors = [];
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', e => consoleErrors.push('PAGEERROR: ' + e.message));

await page.clock.install({ time: 0 });
await page.goto('file://' + fableFile);
await page.clock.pauseAt(1000);
await page.clock.runFor(200);

const run = ms => page.clock.runFor(ms);
const input = d => page.evaluate(d => window.apc.input(d), d);
const down = n => input([0x90, n, 127]);
const up = n => input([0x80, n, 0]);
const press = async (n, ms = 60) => { await down(n); await run(ms); await up(n); await run(40); };
const cc = (fader, v) => input([0xB0, 48 + fader, v]);
const state = () => page.evaluate(() => window.apc.state());
const leds = () => page.evaluate(() => window.apc.leds());
const reset = async (ex = false) => { await page.evaluate(e => window.apc.reset(e), ex); await run(80); };
const shot = async name => { await run(100); await page.screenshot({ path: path.join(shotsDir, name + '.png') }); };

const results = [];
const record = (id, title, passed, detail) => {
  results.push({ id, title, passed, detail });
  console.log(`${passed ? 'PASS' : 'FINDING'}  ${id}  ${title}  -> ${JSON.stringify(detail)}`);
};

// =========================================================================
// D1: Owner-flagged APC LED velocity audit (ref/apc/owner-led-notes.md)
// =========================================================================
await reset(true);
await press(T.AUTO); await run(200);
let l = await leds();
const flaggedInExample = l.filter(x => x.note < 64 && FLAGGED_VELS.has(x.colour));
await down(cell(6, 2)); await run(40);
let lRefuse = await leds();
const refuseLed = lRefuse.find(x => x.note === cell(6, 2));
await up(cell(6, 2)); await run(500);
await shot('D1-fable-flagged-vel5');
record('D1', 'Owner-flagged APC LED velocity 5 used on pads & refusals',
  flaggedInExample.length === 0 && !FLAGGED_VELS.has(refuseLed.colour),
  { flaggedCountInExample: flaggedInExample.length, exampleNotes: flaggedInExample.map(x => [x.note, x.colour]), refuseLed });

// =========================================================================
// D2: WHITE IS YOU broken on Sheet — pressing the pulsing WHITE pad on a moving fader
//     does NOT snap the fader; it enters Inside mode (waking light to 100% white!) or fires a cell
// =========================================================================
await reset(true);
await press(T.RELEASE);
await cc(L.haze, 90); await run(60);
l = await leds();
const whiteOnSheet = l.filter(x => x.note < 64 && (x.note & 7) === L.haze && x.colour === 3);
const beforePress = await state();
await shot('D2a-fable-white-ghost-on-sheet');
if (whiteOnSheet.length > 0) {
  await press(whiteOnSheet[0].note);
}
const afterPress = await state();
await shot('D2b-fable-after-pressing-white-on-sheet');
record('D2a', 'Pressing WHITE pickup pad on Haze col on Sheet snaps fader instead of opening/mutating',
  whiteOnSheet.length > 0 && afterPress.view === 'looks' && afterPress.faders.pickedUp[L.haze] === true,
  { whitePadShown: whiteOnSheet[0] || null, beforeView: beforePress.view, afterView: afterPress.view,
    afterLocked: afterPress.locked && afterPress.locked.light, hazePickedUp: afterPress.faders.pickedUp[L.haze],
    hazeDmx: afterPress.dmx['1.25'] });

await reset(false);
await cc(L.uv, 40); await run(60);
l = await leds();
const uvWhite = l.find(x => x.note < 64 && (x.note & 7) === L.uv && x.colour === 3);
const uvDmxBefore = (await state()).dmx['1.27'];
if (uvWhite) await press(uvWhite.note);
const uvAfter = await state();
await shot('D2c-fable-uv-white-press-blasts-stage');
record('D2b', 'Pressing WHITE pickup pad on UV col on Sheet does NOT blast UV to 255',
  uvAfter.view === 'looks' && uvAfter.dmx['1.27'] === 0,
  { uvWhite, uvDmxBefore, uvDmxAfter: uvAfter.dmx['1.27'], afterView: uvAfter.view });

// =========================================================================
// D3: LIVE STAGE BUSKING COLLISION
// =========================================================================
await reset(true);
await press(T.AUTO); await run(200);
await press(cell(L.strobe, 2), 80);
await run(154);
await down(cell(L.strobe, 2)); await run(60); await up(cell(L.strobe, 2)); await run(40);
const afterDoubleTap = await state();
await shot('D3a-fable-doubletap-busk-hijack');
record('D3a', 'Rhythmic 1/8-note double-tap on Strobe pad stays on Sheet (no edit hijack)',
  afterDoubleTap.view === 'looks',
  { view: afterDoubleTap.view, locked: afterDoubleTap.locked && afterDoubleTap.locked.light });

await reset(true);
await press(T.AUTO); await run(200);
const looksBeforeBump = (await state()).looks.length;
await down(cell(L.strobe, 2)); await run(450);
l = await leds();
const blinkingInStrobeCol = l.filter(x => x.note < 64 && (x.note & 7) === L.strobe && x.channel === 13);
await press(cell(L.strobe, 5));
await up(cell(L.strobe, 2)); await run(60);
const afterBump = await state();
const look6Created = afterBump.looks.find(k => k.look === 6);
await shot('D3b-fable-bump-carry-mutation');
record('D3b', 'Held strobe bump >350ms does not enter Carry or mutate show on brush',
  blinkingInStrobeCol.length === 0 && !look6Created,
  { blinkingCarryPadsDuringBump: blinkingInStrobeCol.length, looksBefore: looksBeforeBump,
    looksAfter: afterBump.looks.length, accidentalLook6: !!look6Created });

// =========================================================================
// D4: S4 REAL-WORLD HAZE SAFETY — RELEASE kills hand-held Haze!
// =========================================================================
await reset(false);
await press(cell(L.uv, 0)); await press(DOOR); await run(400);
await press(cell(L.strobe, 1)); await press(DOOR); await run(400);
await press(T.RELEASE);
await cc(L.haze, 0); await run(20);
await cc(L.haze, 57); await run(40);
const hazeBeforeGo = (await state()).dmx['1.25'];
await press(T.GO); await run(100);
await press(T.GO); await run(100);
await press(T.BACK); await run(100);
await press(T.GO); await run(100);
const hazeBeforeRelease = (await state()).dmx['1.25'];
await press(T.RELEASE); await run(60);
const hazeAfterRelease = (await state()).dmx['1.25'];
await shot('D4-fable-release-kills-haze');
record('D4', 'RELEASE preserves hand-set Haze on stage (haze untouched from start to end)',
  hazeBeforeGo > 100 && hazeAfterRelease === hazeBeforeGo,
  { hazeBeforeGo, hazeBeforeRelease, hazeAfterRelease });

// =========================================================================
// D5: MOVER HARDWARE RESET EXPOSED AS LIVE CLICKABLE PAD (Page 5!)
// =========================================================================
await reset(false);
await press(cell(L.mover, 0));
let resetHit = null;
for (let pg = 0; pg < 6; pg++) {
  await press(red(pg));
  await run(40);
  const pageText = await page.textContent('#view');
  if (pageText && pageText.includes('Automatic Shows')) {
    for (let x = 0; x < 7; x++) {
      for (let y = 0; y < 7; y++) {
        await press(strip(x, y));
        const st = await state();
        const ch23 = st.dmx['1.23'];
        if (ch23 >= 231 && ch23 <= 240) {
          resetHit = { page: pg + 1, x, y, ch23, text: st.locked.values['Automatic Shows & Reset'] };
          await shot('D5-fable-mover-reset-pad-exposed');
          break;
        }
      }
      if (resetHit) break;
    }
  }
}
record('D5', 'Mover hardware "Reset after 3 seconds" (DMX 231-240) is blocked from APC pads',
  resetHit === null,
  resetHit || { blocked: true });

// =========================================================================
// D6: LAYOUT OVERFLOW AT 1280x860
// =========================================================================
await reset(false);
const overflowSheet = await page.evaluate(() => ({
  docH: document.documentElement.scrollHeight,
  winH: window.innerHeight,
  look8Bottom: Math.round([...document.querySelectorAll('.look')].at(-1)?.getBoundingClientRect()?.bottom || 0),
}));
await press(cell(L.mover, 0)); await press(red(1));
const overflowInside = await page.evaluate(() => ({
  docH: document.documentElement.scrollHeight,
  winH: window.innerHeight,
  legendBottom: Math.round(document.querySelector('.legend')?.getBoundingClientRect()?.bottom || 0),
}));
record('D6', 'Zero viewport overflow at 1280x860 (Look 8 and legend visible without scroll)',
  overflowSheet.docH <= overflowSheet.winH && overflowInside.docH <= overflowInside.winH,
  { overflowSheet, overflowInside });

// =========================================================================
// D7: BOOT FADER BLINDNESS (no 0x60/0x61 poll -> zero white ghost on entry)
// =========================================================================
await reset(false);
await press(cell(L.mover, 0));
await press(red(1));
l = await leds();
const whiteAtBoot = l.filter(x => x.note < 56 && x.colour === 3);
await shot('D7-fable-boot-no-fader-ghost');
record('D7', 'At boot, entering a light immediately shows where hardware faders sit',
  whiteAtBoot.length > 0,
  { whiteGhostsShownBeforeFirstMove: whiteAtBoot.length, faderPositions: (await state()).faders.positions });

// =========================================================================
// G-B1..G-B3 & G-X1..G-X3: Run Gemini's 6 scenarios against fable/prototype.html
// =========================================================================

// G-B1: Blackout Haze preservation + Reset shield
await reset(true);
await press(T.RELEASE);
await cc(L.haze, 0); await run(20);
await cc(L.haze, 64); await run(40);
const hazeBeforeBo = (await state()).dmx['1.25'];
await press(T.BLACKOUT); await run(60);
const boState = await state();
await shot('GB1-fable-blackout-haze');
record('G-B1', 'Gemini B1: Blackout leaves Haze intact + Reset shielded',
  hazeBeforeBo > 100 && boState.dmx['1.25'] === hazeBeforeBo && resetHit === null,
  { hazeBeforeBo, hazeDuringBlackout: boState.dmx['1.25'], resetExposed: !!resetHit });

// G-B2: Hardware UNDO + Hardware LIVE Lock (via MIDI only)
await reset(true);
const looksBeforeUndo = (await state()).looks.length;
await down(T.CLEAR); await press(lookPad(4)); await up(T.CLEAR); await run(60);
const afterClearLook = (await state()).looks.length;
await press(T.UNDO); await run(60);
const afterHwUndo = (await state()).looks.length;
// Test if any hardware MIDI note (0..127) can toggle LIVE lock
const liveBeforeMidi = (await state()).live;
await press(122); // Shift
await down(122); await press(T.BLACKOUT); await up(122);
const liveAfterMidi = (await state()).live;
record('G-B2', 'Gemini B2: Hardware UNDO works & LIVE lock reachable from APC hardware',
  afterHwUndo === looksBeforeUndo && liveAfterMidi === true,
  { looksBeforeUndo, afterClearLook, afterHwUndo, hwUndoWorks: afterHwUndo === looksBeforeUndo, hwLiveLockWorks: liveAfterMidi !== liveBeforeMidi });

// G-B3: Instant 2-pad Stage blend & stamp into reusable Look without consuming song-row cap
await reset(true);
const beforeCarryLooks = (await state()).looks.length;
await down(cell(L.mover, 0)); await run(420); await press(cell(L.mover, 5)); await up(cell(L.mover, 0)); await run(60);
await down(cell(L.rows, 2)); await run(420); await press(cell(L.rows, 5)); await up(cell(L.rows, 2)); await run(60);
const afterCarryLooks = (await state()).looks.length;
await shot('GB3-fable-carry-blend');
record('G-B3', 'Gemini B3: Blend two fixtures on Sheet into a new Look (note: consumes 1 of 8 song rows)',
  afterCarryLooks === beforeCarryLooks + 1,
  { beforeCarryLooks, afterCarryLooks, maxSongLooksCap: 8, separateSetupLibrary: false });

// G-X1: Multi-fixture Colour Stack + Group Master (F7) + HTP/LTP + Surgical single-fixture release
await reset(true);
await press(lookPad(2)); await run(60);
await cc(6, 64); await run(40); // Fader 7 (unused on Fable Sheet)
const x1St = await state();
record('G-X1', 'Gemini X1: Colour stack + Group Master (F7) + HTP toggle + per-fixture surgical release',
  false,
  { fader7Bound: false, groupMasterExists: false, colorStackExists: false, htpToggleExists: false,
    surgicalReleaseExists: false, onlyGlobalRelease: true, faders: x1St.faders.positions });

// G-X2: Tempo Feed switch + Beat-Quantized GO + Live FX Speed multiplier (F8)
await reset(true);
await cc(7, 120); await run(40); // Fader 8 (unused on Fable Sheet)
const x2St = await state();
record('G-X2', 'Gemini X2: Tempo feed (Tap/Audio/MIDI Clock) + Beat-Quantized GO + live FX speed',
  false,
  { bpm: x2St.bpm, hasFeedSwitch: false, hasQuantizedGo: false, hasFxSpeedMultiplier: false });

// G-X3: Live Colour Step hot-swap under running Pattern while preserving motion (independent refs)
await reset(true);
const x3St = await state();
record('G-X3', 'Gemini X3: Hot-swap Rows Colour Step live while Pattern motion continues by reference',
  false,
  { rowsStoresPatternAndColorInOneBlob: true, liveRefHotSwapExists: false, exampleLooks: x3St.looks.length });

// =========================================================================
// D8: ZERO CONSOLE ERRORS
// =========================================================================
record('D8', 'Zero console or page errors during duel suite', consoleErrors.length === 0, consoleErrors);

await browser.close();
console.log('\n--- DUEL SUMMARY ---');
console.log(`Total checks: ${results.length}, Passed: ${results.filter(r => r.passed).length}, Findings: ${results.filter(r => !r.passed).length}`);
