// Independent end-to-end Show Programming verification for BOTH desks (Fable & Gemini)
// against the 3D garage viewer on a PRIVATE relay (never touches port 7477).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { privateServer } from '../test/capture.mjs';
import { decodePng, imageStats, diffImages } from './png-metrics.mjs';

const SHOTS_DIR = path.resolve('research/rig-viz/verify-shots');
const OUT_JSON = path.resolve('research/rig-viz/verify/show-playback-results.json');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function summarizeU1(d) {
  if (!d) return null;
  const hero = {
    pan: d[0], panFine: d[1], tilt: d[2], tiltFine: d[3], ptSpeed: d[4],
    spotDim: d[5], spotStrobe: d[6], colorWhl: d[7], gobo1: d[8], gobo2: d[9],
    goboRot: d[10], focus: d[11], prism: d[12], washDim: d[13], washStrobe: d[14],
    rgbw: [d[15], d[16], d[17], d[18]], colTemp: d[19], colMacro: d[20], colSeq: d[21], autoReset: d[22],
  };
  const haze = { haze: d[24], fan: d[25] };
  const uv = { dim: d[26], strobe: d[27], duration: d[28], sound: d[29] };
  const ballHeads = [];
  for (let h = 0; h < 10; h++) {
    const b = 30 + 7 + h * 4;
    ballHeads.push([d[b], d[b + 1], d[b + 2], d[b + 3]]);
  }
  const ball = {
    pan: d[30], panFine: d[31], tilt: d[32], tiltFine: d[33], ptSpeed: d[34],
    dim: d[35], strobe: d[36], head1: ballHeads[0], head6: ballHeads[5],
    litHeads: ballHeads.filter((h) => h[0] + h[1] + h[2] + h[3] > 0).length,
    prog: d[77], mic: d[78],
  };
  const strobe = { r: d[80], g: d[81], b: d[82], ww: d[83], cw: d[84], strobe: d[85], frost: d[86] };
  return { hero, haze, uv, ball, strobe };
}

function summarizeRows(srcObj) {
  const rows = [];
  for (let u = 2; u <= 5; u++) {
    const arr = srcObj?.[String(u)]?.data ?? [];
    let lit = 0, sumR = 0, sumG = 0, sumB = 0, sumW = 0;
    for (let i = 0; i < 80; i++) {
      const r = arr[i * 4] || 0, g = arr[i * 4 + 1] || 0, b = arr[i * 4 + 2] || 0, w = arr[i * 4 + 3] || 0;
      if (r + g + b + w > 0) lit++;
      sumR += r; sumG += g; sumB += b; sumW += w;
    }
    rows.push({ u, lit, avg: [+(sumR / 80).toFixed(1), +(sumG / 80).toFixed(1), +(sumB / 80).toFixed(1), +(sumW / 80).toFixed(1)] });
  }
  return rows;
}

async function getRelayState(origin, source) {
  const res = await fetch(`${origin}/state`);
  const json = await res.json();
  return json.sources?.[source] ?? {};
}

async function getTelemetry(page) {
  return page.evaluate(() => document.getElementById('telemetry')?.textContent?.trim() ?? '');
}

async function waitGarageFrames(page, delta = 4, ms = 120) {
  if (ms > 0) await sleep(ms);
  const start = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0));
  await page.waitForFunction(
    (t) => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0) >= t,
    start + delta,
    { timeout: 8000 }
  );
}

async function snap(page, filename) {
  const buf = await page.locator('#view').screenshot({ type: 'png' });
  fs.writeFileSync(path.join(SHOTS_DIR, filename), buf);
  const img = decodePng(buf);
  return { buf, img, stats: imageStats(img), file: filename };
}

async function simulateHiddenTab(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    window.__origRAF = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function main() {
  const report = { startedAt: new Date().toISOString(), live7477Passive: null, fable: {}, gemini: {}, defects: [] };

  // Passive read-only check on live 7477 (NO WRITES!)
  try {
    const live = await (await fetch('http://127.0.0.1:7477/state')).json();
    const summary = { newest: live.newest };
    for (const [src, obj] of Object.entries(live.sources ?? {})) {
      summary[src] = {
        u1: summarizeU1(obj?.['1']?.data),
        rows: summarizeRows(obj),
      };
    }
    report.live7477Passive = summary;
  } catch (e) {
    report.live7477Passive = { error: String(e) };
  }

  const relay = await privateServer();
  const origin = relay.origin;
  const port = new URL(origin).port;
  console.log(`Private relay started at ${origin} (port ${port})`);
  if (port === '7477') throw new Error('Refusing to run active tests on 7477');

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  try {
    // =========================================================================
    // PART 1: FABLE DESK ("Example show" — 5 song parts + AUTO + hidden tab)
    // =========================================================================
    {
      console.log('\n=== PART 1: FABLE DESK SHOW VERIFICATION ===');
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
      const errors = [];
      ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(`[${p.url()}] ${e.message}`)));
      await ctx.addInitScript((relayOrigin) => {
        const NativeWS = window.WebSocket;
        window.WebSocket = class extends NativeWS {
          constructor(url, protocols) {
            const dest = new URL(url, location.href);
            if (dest.href === 'ws://127.0.0.1:7477/dmx') {
              const target = relayOrigin.replace('http:', 'ws:') + '/dmx';
              return protocols === undefined ? super(target) : super(target, protocols);
            }
            return protocols === undefined ? super(url) : super(url, protocols);
          }
        };
      }, origin);

      const garage = await ctx.newPage();
      await garage.goto(`${origin}/?source=fable`, { waitUntil: 'domcontentloaded' });
      await garage.waitForFunction(() => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0) >= 5, { timeout: 15000 });
      await garage.click('button[data-camera="audience"]');
      await waitGarageFrames(garage, 4, 150);
      const darkBase = await snap(garage, 'show-fable-0-dark.png');

      const fable = await ctx.newPage();
      await fable.goto(`${origin}/desks/fable?dmx`, { waitUntil: 'domcontentloaded' });
      await fable.waitForFunction(() => typeof window.apc !== 'undefined' && document.getElementById('exampleBtn'), { timeout: 10000 });

      // Load Example Show
      await fable.click('#exampleBtn');
      await sleep(250);

      // Step through all 5 programmed looks (notes 100..104 are the 5 track/look buttons, wait: let's check look notes!)
      // In Fable: Look row is the bottom row of the 8x8 grid (notes 0..7) or scene/look pads! Let's inspect Fable look trigger via apc/DOM.
      const fableMeta = await fable.evaluate(() => {
        // Trigger look pads via DOM or inspect state
        const s = window.apc.state();
        return { lookCount: s.looks?.length, bpm: s.tempo?.bpm, view: s.view, auto: s.auto };
      });
      console.log('Fable loaded Example Show:', fableMeta);

      // Walk each of the 5 song parts (Intro=0..Outro=4 via right column Look pads: notes 63, 55, 47, 39, 31)
      const partNames = ['intro', 'build', 'drop', 'break', 'outro'];
      const lookNotes = [63, 55, 47, 39, 31];
      const lookChecks = [];
      for (let i = 0; i < 5; i++) {
        await fable.locator(`[data-note="${lookNotes[i]}"]`).click();
        // Let fade settle (4 beats at 128 BPM = 1.875s -> wait 2.3s for smooth fade to reach steady state, or 0.7s for Drop cut)
        await sleep(i === 2 ? 700 : 2400);
        await waitGarageFrames(garage, 5, 150);

        const st = await getRelayState(origin, 'fable');
        const u1 = summarizeU1(st?.['1']?.data);
        const rows = summarizeRows(st);
        const tele = await getTelemetry(garage);
        const shot = await snap(garage, `show-fable-${i + 1}-${partNames[i]}.png`);
        const diffFromDark = diffImages(darkBase.img, shot.img);
        const fablePlay = await fable.evaluate(() => window.apc.state().playing);

        // During Drop (i=2), also verify dynamic sequence motion (Mover 2-step + Ball 3-step + Plasma rows) over 3.2s!
        let dropMotion = null;
        if (i === 2) {
          const seenPan = new Set(), seenBallH1 = new Set(), seenRow2 = new Set();
          const t0 = Date.now();
          while (Date.now() - t0 < 3200) {
            const s2 = await getRelayState(origin, 'fable');
            const d1 = s2?.['1']?.data;
            if (d1) {
              seenPan.add(d1[0]);
              seenBallH1.add(`${d1[37]},${d1[38]},${d1[39]},${d1[40]}`);
            }
            const d2 = s2?.['2']?.data;
            if (d2) seenRow2.add(d2.slice(0, 64).join(','));
            await sleep(160);
          }
          const shot2 = await snap(garage, 'show-fable-3-drop-later.png');
          dropMotion = {
            distinctMoverPanValues: [...seenPan],
            distinctBallHead1Colors: [...seenBallH1],
            distinctRow2Frames: seenRow2.size,
            canvasDiffOverTime: diffImages(shot.img, shot2.img),
          };
          console.log('Fable Drop live motion:', dropMotion);
        }

        const entry = {
          lookIndex: i,
          part: partNames[i],
          fablePlaying: fablePlay,
          u1,
          rows,
          telemetry: tele,
          diffFromDark,
          shot: shot.file,
          dropMotion,
        };
        lookChecks.push(entry);
        console.log(`Fable Look ${i} (${partNames[i]}): playing.look=${fablePlay?.look}, moverSpot=${u1?.hero.spotDim} clr=${u1?.hero.colorWhl} gobo1=${u1?.hero.gobo1} pan=${u1?.hero.pan} tilt=${u1?.hero.tilt}, uv=${u1?.uv.dim}, ballDim=${u1?.ball.dim} litH=${u1?.ball.litHeads}, strobe=${u1?.strobe.r}/${u1?.strobe.g}/${u1?.strobe.b}/ww${u1?.strobe.ww}/st${u1?.strobe.strobe}, haze=${u1?.haze.haze}/${u1?.haze.fan}, rowsLit=${rows.map((r) => r.lit).join('/')}, canvasDiff=${diffFromDark.changedPixels}`);
      }

      // Test Fable AUTO + hidden-tab playback (on Drop with moving sequences)
      await fable.locator('[data-note="116"]').click(); // AUTO
      await sleep(250);
      await fable.locator('[data-note="47"]').click(); // Drop (look 2)
      await sleep(400);
      await simulateHiddenTab(fable);
      await garage.bringToFront();

      const hiddenBefore = await snap(garage, 'show-fable-hidden-t0.png');
      const hiddenPan = new Set(), hiddenBall = new Set(), hiddenRow2 = new Set();
      const th0 = Date.now();
      while (Date.now() - th0 < 3200) {
        const st = await getRelayState(origin, 'fable');
        const d1 = st?.['1']?.data;
        if (d1) { hiddenPan.add(d1[0]); hiddenBall.add(`${d1[37]},${d1[38]},${d1[39]}`); }
        const d2 = st?.['2']?.data;
        if (d2) hiddenRow2.add(d2.slice(0, 64).join(','));
        await sleep(160);
      }
      const hiddenAfter = await snap(garage, 'show-fable-hidden-t1.png');
      const fableHidden = {
        distinctMoverPan: [...hiddenPan],
        distinctBallColors: [...hiddenBall],
        distinctRow2Frames: hiddenRow2.size,
        canvasDiff: diffImages(hiddenBefore.img, hiddenAfter.img),
        passed: hiddenRow2.size >= 4 && hiddenBall.size >= 2 && hiddenPan.size >= 2,
      };
      console.log('Fable hidden-tab playback:', fableHidden);

      report.fable = { meta: fableMeta, looks: lookChecks, hiddenTab: fableHidden, pageErrors: errors };
      await ctx.close();
    }

    // =========================================================================
    // PART 2: GEMINI DESK ("Owner Rig · Midnight Drive" — 7 Looks + Play + hidden tab)
    // =========================================================================
    {
      console.log('\n=== PART 2: GEMINI DESK SHOW VERIFICATION ===');
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
      const errors = [];
      ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(`[${p.url()}] ${e.message}`)));

      const garage = await ctx.newPage();
      await garage.goto(`${origin}/?source=gemini`, { waitUntil: 'domcontentloaded' });
      await garage.waitForFunction(() => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0) >= 5, { timeout: 15000 });
      await garage.click('button[data-camera="audience"]');
      await waitGarageFrames(garage, 4, 150);
      const darkBase = await snap(garage, 'show-gemini-0-dark.png');

      const gemini = await ctx.newPage();
      await gemini.goto(`${origin}/desks/gemini`, { waitUntil: 'domcontentloaded' });
      await gemini.waitForFunction(() => document.getElementById('btn-play') && document.getElementById('viz-label'), { timeout: 10000 });
      // Wait for Gemini WebSocket to connect to private relay
      await gemini.waitForFunction(() => document.getElementById('viz-label')?.textContent?.includes('Live'), { timeout: 10000 });
      await sleep(400);

      const lookNames = ['lk0-intro-warm', 'lk1-build-wave', 'lk2-uv-stripes', 'lk3-full-drop', 'lk4-uv-break', 'lk5-white-peak', 'lk6-warm-outro'];
      // Find how Gemini triggers each cue / look on its UI
      const cueOrder = [
        { cueIdx: 0, expectedLook: 0, label: 'Intro Warm' },
        { cueIdx: 1, expectedLook: 1, label: 'Build Wave' },
        { cueIdx: 5, expectedLook: 2, label: 'UV Stripes (Lift)' },
        { cueIdx: 2, expectedLook: 3, label: 'Full Drop' },
        { cueIdx: 3, expectedLook: 4, label: 'UV Break' },
        { cueIdx: 6, expectedLook: 5, label: 'White Peak' },
        { cueIdx: 4, expectedLook: 6, label: 'Warm Outro' },
      ];

      const geminiChecks = [];
      for (const item of cueOrder) {
        // Click cue button in cue strip, or call applyCueToShow via UI click
        const triggered = await gemini.evaluate((idx) => {
          const cards = [...document.querySelectorAll('#cue-strip .cue-card, [data-cue-idx], .cue-btn, .cue-pill')];
          if (cards[idx]) { cards[idx].click(); return `clicked:${cards[idx].className}`; }
          if (typeof applyCueToShow === 'function') { applyCueToShow(idx, false); renderAll(); return 'fn:applyCueToShow'; }
          return 'none';
        }, item.cueIdx);
        // Wait for fade or instant update + sequence tick
        await sleep(item.expectedLook === 3 || item.expectedLook === 5 ? 600 : 1200);
        await waitGarageFrames(garage, 5, 150);

        const st = await getRelayState(origin, 'gemini');
        const u1 = summarizeU1(st?.['1']?.data);
        const rows = summarizeRows(st);
        const tele = await getTelemetry(garage);
        const shot = await snap(garage, `show-gemini-${lookNames[item.expectedLook]}.png`);
        const diffFromDark = diffImages(darkBase.img, shot.img);

        // During Full Drop (lk3), sample dynamic Mover Sweep + Ball 3-Step (2x) + Rows Plasma!
        let dropMotion = null;
        if (item.expectedLook === 3) {
          const seenMoverPan = new Set(), seenMoverPrism = new Set(), seenBallTilt = new Set(), seenRow2 = new Set();
          const t0 = Date.now();
          while (Date.now() - t0 < 2800) {
            const s2 = await getRelayState(origin, 'gemini');
            const d1 = s2?.['1']?.data;
            if (d1) {
              seenMoverPan.add(d1[0]);
              seenMoverPrism.add(d1[12]);
              seenBallTilt.add(d1[32]);
            }
            const d2 = s2?.['2']?.data;
            if (d2) seenRow2.add(d2.slice(0, 64).join(','));
            await sleep(160);
          }
          const shot2 = await snap(garage, 'show-gemini-lk3-full-drop-later.png');
          dropMotion = {
            distinctMoverPan: [...seenMoverPan],
            distinctMoverPrism: [...seenMoverPrism],
            distinctBallTilt: [...seenBallTilt],
            distinctRow2Frames: seenRow2.size,
            canvasDiffOverTime: diffImages(shot.img, shot2.img),
          };
          console.log('Gemini Full Drop foreground motion:', dropMotion);
        }

        const entry = {
          cueIdx: item.cueIdx,
          look: lookNames[item.expectedLook],
          label: item.label,
          triggered,
          u1,
          rows,
          telemetry: tele,
          diffFromDark,
          shot: shot.file,
          dropMotion,
        };
        geminiChecks.push(entry);
        console.log(`Gemini ${lookNames[item.expectedLook]} (${triggered}): moverSpot=${u1?.hero.spotDim} wash=${u1?.hero.washDim} clr=${u1?.hero.colorWhl} gobo1=${u1?.hero.gobo1} prism=${u1?.hero.prism} focus=${u1?.hero.focus} pan=${u1?.hero.pan} tilt=${u1?.hero.tilt}, ballDim=${u1?.ball.dim} tilt=${u1?.ball.tilt} litH=${u1?.ball.litHeads}, uv=${u1?.uv.dim}/st${u1?.uv.strobe}/dur${u1?.uv.duration}, strobe=${u1?.strobe.r}/${u1?.strobe.g}/${u1?.strobe.b}/ww${u1?.strobe.ww}/cw${u1?.strobe.cw}/fr${u1?.strobe.frost}, rowsLit=${rows.map((r) => r.lit).join('/')}, canvasDiff=${diffFromDark.changedPixels}`);
      }

      // Test Gemini Timeline Play auto-advance (foreground): bring Gemini to front so its rAF runs!
      await gemini.bringToFront();
      await gemini.evaluate(() => {
        if (typeof applyCueToShow === 'function') { applyCueToShow(0, false); state.beatPhase = 6.5; state.playing = true; renderAll(); }
      });
      await sleep(1600);
      const autoAdv = await gemini.evaluate(() => ({ activeCue: state.activeCue, beatPhase: +state.beatPhase.toFixed(2), playing: state.playing }));
      console.log('Gemini timeline auto-advance (foreground):', autoAdv);

      // Test Gemini HIDDEN-TAB playback (put on Full Drop with Play=true, then hide Gemini tab!)
      await gemini.evaluate(() => {
        applyCueToShow(2, false); // Drop (lk3: Mover Sweep, Ball 3-Step 2x, Plasma)
        state.playing = true;
        renderAll();
      });
      await sleep(400);
      const hiddenStartState = await gemini.evaluate(() => ({ globalBeat: +state.globalBeat.toFixed(2), framesSent: dmxRelay.framesSent }));
      await simulateHiddenTab(gemini);
      await garage.bringToFront();

      const gHiddenBefore = await snap(garage, 'show-gemini-hidden-t0.png');
      const gHiddenPan = new Set(), gHiddenBallTilt = new Set(), gHiddenRow2 = new Set();
      const gh0 = Date.now();
      while (Date.now() - gh0 < 2400) {
        const st = await getRelayState(origin, 'gemini');
        const d1 = st?.['1']?.data;
        if (d1) { gHiddenPan.add(d1[0]); gHiddenBallTilt.add(d1[32]); }
        const d2 = st?.['2']?.data;
        if (d2) gHiddenRow2.add(d2.slice(0, 64).join(','));
        await sleep(160);
      }
      const gHiddenAfter = await snap(garage, 'show-gemini-hidden-t1.png');
      const hiddenEndState = await gemini.evaluate(() => ({ globalBeat: +state.globalBeat.toFixed(2), framesSent: dmxRelay.framesSent }));

      const geminiHidden = {
        start: hiddenStartState,
        end: hiddenEndState,
        framesSentDelta: hiddenEndState.framesSent - hiddenStartState.framesSent,
        beatDelta: +(hiddenEndState.globalBeat - hiddenStartState.globalBeat).toFixed(2),
        distinctMoverPan: [...gHiddenPan],
        distinctBallTilt: [...gHiddenBallTilt],
        distinctRow2Frames: gHiddenRow2.size,
        canvasDiff: diffImages(gHiddenBefore.img, gHiddenAfter.img),
        passed: (hiddenEndState.framesSent - hiddenStartState.framesSent) >= 10 && gHiddenRow2.size >= 4,
      };
      console.log('Gemini hidden-tab playback:', geminiHidden);
      if (!geminiHidden.passed) {
        report.defects.push({
          severity: 'high',
          area: 'gemini-desk',
          summary: 'Gemini desk freezes completely when its tab is hidden (rAF-only clock, no Worker/timer/ws fallback)',
          evidence: geminiHidden,
        });
      }

      report.gemini = { looks: geminiChecks, foregroundAutoAdvance: autoAdv, hiddenTab: geminiHidden, pageErrors: errors };
      await ctx.close();
    }
  } finally {
    await browser.close();
    await relay.stop();
  }

  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log(`\nSaved show playback report to ${OUT_JSON}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
