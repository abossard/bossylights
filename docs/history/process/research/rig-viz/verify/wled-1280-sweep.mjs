import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const HTTP_BASE = process.env.RIG_VIZ_URL ?? 'http://127.0.0.1:7477';
const WS_URL = process.env.RIG_VIZ_WS ?? 'ws://127.0.0.1:7477/dmx';
const SOURCE = 'verify-wled';
const SHOTS_DIR = path.resolve('research/rig-viz/verify-shots');
const VERIFY_DIR = path.resolve('research/rig-viz/verify');

const ROWS = [
  { id: 'row-1', fixtureKey: 'strip1', name: 'Row 1', universe: 2, z: -2.78 },
  { id: 'row-2', fixtureKey: 'strip2', name: 'Row 2', universe: 3, z: -2.28 },
  { id: 'row-3', fixtureKey: 'strip3', name: 'Row 3', universe: 4, z: -1.78 },
  { id: 'row-4', fixtureKey: 'strip4', name: 'Row 4', universe: 5, z: -1.28 },
];
const COLOR_NAMES = ['R', 'G', 'B', 'W'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeFrame(overrides = {}) {
  const data = new Array(512).fill(0);
  for (const [slot1, val] of Object.entries(overrides)) {
    data[Number(slot1) - 1] = val;
  }
  return data;
}

class PacedSender {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.lastSendAt = 0;
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('WS timeout')), 5000);
      this.ws.addEventListener('open', () => { clearTimeout(t); res(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); rej(e); }, { once: true });
    });
  }
  async send(universe, data, source = SOURCE) {
    // Stay strictly under 44 fps/source (~26ms min gap -> <= 38 fps)
    const now = Date.now();
    const wait = Math.max(0, 26 - (now - this.lastSendAt));
    if (wait > 0) await sleep(wait);
    this.ws.send(JSON.stringify({ type: 'frame', source, universe, data }));
    this.lastSendAt = Date.now();
  }
  async clearAll() {
    const zero = makeFrame();
    for (let u = 1; u <= 5; u++) await this.send(u, zero);
  }
  close() {
    if (this.ws && this.ws.readyState < 2) this.ws.close();
  }
}

async function waitInputAndRender(page, prevInput) {
  await page.waitForFunction(
    (target) => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0) > target,
    prevInput,
    { timeout: 5000 }
  );
  // Wait 1 rAF so the next rAF drawImage captures the rendered DMX frame cleanly
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
}

function checkColorMatch(color, rShare, gShare, bShare) {
  if (color === 'R') return rShare >= 0.65 && rShare > gShare * 3.0 && rShare > bShare * 3.0;
  if (color === 'G') return gShare >= 0.60 && gShare > rShare * 3.0 && gShare > bShare * 3.0;
  if (color === 'B') return bShare >= 0.65 && bShare > rShare * 3.0 && bShare > gShare * 3.0;
  const maxS = Math.max(rShare, gShare, bShare);
  const minS = Math.min(rShare, gShare, bShare);
  return (maxS - minS) <= 0.12;
}

async function makeStripSheet(page, title, panels, outPath) {
  const b64Panels = panels.map((p) => ({ label: p.label, src: `data:image/png;base64,${p.buf.toString('base64')}` }));
  const dataUrl = await page.evaluate(async ({ title, panels }) => {
    const imgs = await Promise.all(
      panels.map((p) => new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res({ label: p.label, img });
        img.onerror = rej;
        img.src = p.src;
      }))
    );
    const cols = 2;
    const rows = Math.ceil(imgs.length / cols);
    const cellW = 640, cellH = 260, pad = 12, headH = 38, capH = 24;
    const W = pad + cols * (cellW + pad);
    const H = headH + pad + rows * (cellH + capH + pad);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0e1116'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#181e27'; ctx.fillRect(0, 0, W, headH);
    ctx.fillStyle = '#f1f5f9'; ctx.font = 'bold 16px ui-monospace, Menlo, monospace';
    ctx.fillText(title, pad, 24);
    imgs.forEach(({ label, img }, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const x = pad + col * (cellW + pad);
      const y = headH + pad + row * (cellH + capH + pad);
      ctx.fillStyle = '#1a202c'; ctx.fillRect(x, y, cellW, capH);
      ctx.fillStyle = '#e2e8f0'; ctx.font = '13px ui-monospace, Menlo, monospace';
      ctx.fillText(label, x + 8, y + 17);
      // Crop the middle vertical strip band of the 1280x720 screenshot so all 80 pixels are large and crisp
      ctx.drawImage(img, 0, 140, img.width, 520, x, y + capH, cellW, cellH);
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 1;
      ctx.strokeRect(x, y, cellW, capH + cellH);
    });
    return c.toDataURL('image/png');
  }, { title, panels: b64Panels });
  fs.writeFileSync(outPath, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64'));
}

export async function runWled1280Sweep() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(VERIFY_DIR, { recursive: true });

  const sender = new PacedSender(WS_URL);
  await sender.connect();

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });

  await page.goto(`${HTTP_BASE}/`, { waitUntil: 'networkidle' });
  await sender.clearAll();
  for (let i = 0; i < 20; i++) {
    await sender.send(1, makeFrame());
    const found = await page.evaluate((src) => [...document.querySelectorAll('#source option')].some((o) => o.value === src), SOURCE);
    if (found) break;
    await sleep(150);
  }
  await page.selectOption('#source', SOURCE);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  const rowSummaries = [];
  const allSlots = [];
  const tStart = Date.now();

  for (const row of ROWS) {
    await sender.clearAll();
    await page.click(`.patch-row[data-fixture="${row.fixtureKey}"]`);
    await sleep(300);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    // 1. Find exact Y band of this strip on the WebGL canvas by lighting all 80 pixels White
    const prevAll = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
    const allWhite = new Array(512).fill(0);
    for (let p = 0; p < 80; p++) allWhite[p * 4 + 3] = 255;
    await sender.send(row.universe, allWhite);
    await waitInputAndRender(page, prevAll);

    // Clear back to dark and capture baseline + auto-detected strip band
    const prevZero = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
    await sender.send(row.universe, makeFrame());
    await waitInputAndRender(page, prevZero);

    // Prepare helper canvas inside page for full-resolution horizontal strip sampling.
    // Note: WebGL uses preserveDrawingBuffer=false, so drawImage(glCanvas) MUST run inside
    // requestAnimationFrame immediately after three.js renders, before compositor clears it.
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => {
        const src = document.getElementById('view');
        const w = src.width, h = src.height;
        if (!window.__wledSampler) {
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          window.__wledSampler = { c, ctx, w, h, dark: null, bandY: 0, bandH: h };
        }
        const s = window.__wledSampler;
        s.ctx.drawImage(src, 0, 0, s.w, s.h);
        s.dark = new Uint8ClampedArray(s.ctx.getImageData(0, 0, s.w, s.h).data);
        resolve();
      });
    }));

    // Re-send all-white briefly to pinpoint exact Y band of the strip
    const prevBand = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
    await sender.send(row.universe, allWhite);
    await waitInputAndRender(page, prevBand);
    const band = await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => {
        const s = window.__wledSampler;
        const src = document.getElementById('view');
        s.ctx.drawImage(src, 0, 0, s.w, s.h);
        const lit = s.ctx.getImageData(0, 0, s.w, s.h).data;
        let ySum = 0, wSum = 0, yMin = s.h, yMax = 0;
        for (let y = 0; y < s.h; y += 2) {
          for (let x = 0; x < s.w; x += 4) {
            const i = (y * s.w + x) * 4;
            const d = Math.max(0, lit[i] - s.dark[i]) + Math.max(0, lit[i + 1] - s.dark[i + 1]) + Math.max(0, lit[i + 2] - s.dark[i + 2]);
            if (d > 240) {
              ySum += y * d; wSum += d;
              if (y < yMin) yMin = y;
              if (y > yMax) yMax = y;
            }
          }
        }
        const centerY = wSum > 0 ? Math.round(ySum / wSum) : Math.round(s.h / 2);
        s.bandY = Math.max(0, centerY - 24);
        s.bandH = Math.min(s.h - s.bandY, 48);
        s.darkBand = new Uint8ClampedArray(s.bandH * s.w * 4);
        for (let y = 0; y < s.bandH; y++) {
          const srcOff = (s.bandY + y) * s.w * 4;
          s.darkBand.set(s.dark.subarray(srcOff, srcOff + s.w * 4), y * s.w * 4);
        }
        resolve({ canvasW: s.w, canvasH: s.h, centerY, yMin, yMax, bandY: s.bandY, bandH: s.bandH });
      });
    }));

    // Take visual contact sheet screenshots for this row in straight-up strip view!
    // Panel 1: RGBW alternating 80-pixel test pattern (shows EVERY single pixel #1..#80 simultaneously!)
    const patternFrame = new Array(512).fill(0);
    for (let p = 0; p < 80; p++) patternFrame[p * 4 + (p % 4)] = 255;
    const prevPat = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
    await sender.send(row.universe, patternFrame);
    await waitInputAndRender(page, prevPat);
    await sleep(220); // let HUD telemetry settle to 80 / 80 pixels lit
    const patTel = (await page.locator('#telemetry').textContent())?.trim() ?? '';
    const shotPat = await page.screenshot();

    // Panel 2: Every 5th pixel (1,5,10,15,...,70,75,80) lit to inspect spacing + former #5/#70 area clearly
    const markersFrame = new Array(512).fill(0);
    for (const p1 of [1, 5, 10, 20, 30, 40, 50, 60, 70, 75, 80]) {
      markersFrame[(p1 - 1) * 4 + (p1 === 5 || p1 === 70 ? 1 : 3)] = 255; // #5 & #70 green, others white
    }
    const prevMark = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
    await sender.send(row.universe, markersFrame);
    await waitInputAndRender(page, prevMark);
    await sleep(220);
    const markTel = (await page.locator('#telemetry').textContent())?.trim() ?? '';
    const shotMark = await page.screenshot();

    // Panel 3: All 80 Green (checks lensRadiance=3 green saturation visually!)
    const greenFrame = new Array(512).fill(0);
    for (let p = 0; p < 80; p++) greenFrame[p * 4 + 1] = 255;
    const prevG = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
    await sender.send(row.universe, greenFrame);
    await waitInputAndRender(page, prevG);
    const shotG = await page.screenshot();

    // Panel 4: All 80 Blue
    const blueFrame = new Array(512).fill(0);
    for (let p = 0; p < 80; p++) blueFrame[p * 4 + 2] = 255;
    const prevB = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
    await sender.send(row.universe, blueFrame);
    await waitInputAndRender(page, prevB);
    const shotB = await page.screenshot();

    const sheetRel = `verify-shots/pixels-${row.id}-u${row.universe}-strip.png`;
    await makeStripSheet(
      page,
      `${row.name} (U${row.universe}/1-320) — Strip Focus Camera (all 80 RGBW pixels)`,
      [
        { label: `All 80 RGBW cycle (${patTel})`, buf: shotPat },
        { label: `Markers #1,#5(G),#10..#70(G),#75,#80 (${markTel})`, buf: shotMark },
        { label: 'All 80 Green (slots 2,6,...,318)', buf: shotG },
        { label: 'All 80 Blue (slots 3,7,...,319)', buf: shotB },
      ],
      path.resolve('research/rig-viz', sheetRel)
    );

    // 2. Now sweep EVERY SINGLE ONE of the 320 slots (80 pixels × 4 RGBW) ONE BYTE AT A TIME!
    const rowSlotResults = [];
    const pixelWCentroids = [];

    for (let p = 1; p <= 80; p++) {
      const pxCentroids = {};
      for (let c = 0; c < 4; c++) {
        const slot = (p - 1) * 4 + c + 1;
        const color = COLOR_NAMES[c];
        const frame = makeFrame({ [slot]: 255 });
        const prevIn = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.inputFrame ?? 0));
        await sender.send(row.universe, frame);
        await waitInputAndRender(page, prevIn);

        const m = await page.evaluate(() => new Promise((resolve) => {
          requestAnimationFrame(() => {
            const s = window.__wledSampler;
            const src = document.getElementById('view');
            s.ctx.drawImage(src, 0, s.bandY, s.w, s.bandH, 0, s.bandY, s.w, s.bandH);
            const lit = s.ctx.getImageData(0, s.bandY, s.w, s.bandH).data;
            const dark = s.darkBand;
            let changedPx = 0, maxDelta = 0, sumR = 0, sumG = 0, sumB = 0;
            let cxSum = 0, cySum = 0, wSum = 0;
            for (let i = 0; i < lit.length; i += 4) {
              const dr = Math.max(0, lit[i] - dark[i]);
              const dg = Math.max(0, lit[i + 1] - dark[i + 1]);
              const db = Math.max(0, lit[i + 2] - dark[i + 2]);
              const mag = Math.max(dr, dg, db);
              if (mag > maxDelta) maxDelta = mag;
            }
            const coreThresh = Math.max(30, maxDelta * 0.45);
            for (let y = 0; y < s.bandH; y++) {
              const rowOff = y * s.w * 4;
              for (let x = 0; x < s.w; x++) {
                const i = rowOff + x * 4;
                const dr = Math.max(0, lit[i] - dark[i]);
                const dg = Math.max(0, lit[i + 1] - dark[i + 1]);
                const db = Math.max(0, lit[i + 2] - dark[i + 2]);
                const mag = Math.max(dr, dg, db);
                if (mag >= 25) changedPx++;
                if (mag >= coreThresh) {
                  const w = dr + dg + db;
                  sumR += dr; sumG += dg; sumB += db;
                  cxSum += x * w; cySum += (s.bandY + y) * w; wSum += w;
                }
              }
            }
            const rgbTot = sumR + sumG + sumB || 1;
            resolve({
              changedPx,
              maxDelta,
              cx: wSum > 0 ? +(cxSum / wSum).toFixed(1) : null,
              cy: wSum > 0 ? +(cySum / wSum).toFixed(1) : null,
              rShare: +(sumR / rgbTot).toFixed(3),
              gShare: +(sumG / rgbTot).toFixed(3),
              bShare: +(sumB / rgbTot).toFixed(3),
            });
          });
        }));

        const litOk = m.changedPx >= 4 && m.maxDelta >= 60 && m.cx !== null;
        const colorOk = litOk && checkColorMatch(color, m.rShare, m.gShare, m.bShare);
        pxCentroids[color] = m.cx;

        rowSlotResults.push({
          row: row.id,
          universe: row.universe,
          pixel: p,
          slot,
          color,
          litOk,
          colorOk,
          ...m,
          posOk: true, // filled after monotonic check
          pass: false,
        });
      }
      pixelWCentroids.push({ pixel: p, cxW: pxCentroids.W, cxR: pxCentroids.R, cxG: pxCentroids.G, cxB: pxCentroids.B });
    }

    // 3. Check strict left-to-right monotonic ordering & R/G/B/W co-location across all 80 pixels!
    const validW = pixelWCentroids.filter((x) => x.cxW !== null);
    const xFirst = validW[0]?.cxW ?? 0;
    const xLast = validW[validW.length - 1]?.cxW ?? 0;
    const step = validW.length > 1 ? (xLast - xFirst) / 79 : 0;

    let posFails = 0;
    let colorFails = 0;
    let litFails = 0;
    let maxLinErr = 0;

    for (let i = 0; i < pixelWCentroids.length; i++) {
      const cur = pixelWCentroids[i];
      const prev = i > 0 ? pixelWCentroids[i - 1] : null;
      const expectedX = xFirst + i * step;
      const linErr = cur.cxW !== null ? Math.abs(cur.cxW - expectedX) : 999;
      if (linErr > maxLinErr && cur.cxW !== null) maxLinErr = linErr;
      const monoOk = cur.cxW !== null && (!prev || prev.cxW === null || cur.cxW > prev.cxW + 2) && linErr <= 18;

      for (let c = 0; c < 4; c++) {
        const entry = rowSlotResults[i * 4 + c];
        const colocOk = entry.cx !== null && cur.cxW !== null && Math.abs(entry.cx - cur.cxW) <= 5;
        entry.posOk = monoOk && colocOk;
        entry.pass = entry.litOk && entry.colorOk && entry.posOk;
        if (!entry.litOk) litFails++;
        if (!entry.colorOk) colorFails++;
        if (!entry.posOk) posFails++;
        allSlots.push(entry);
      }
    }

    const rowPassCount = rowSlotResults.filter((s) => s.pass).length;
    const rowSummary = {
      row: row.id,
      name: row.name,
      universe: row.universe,
      totalSlots: 320,
      passedSlots: rowPassCount,
      litFails,
      colorFails,
      posFails,
      xRange: [xFirst, xLast],
      avgStepPx: +step.toFixed(2),
      maxLinErrPx: +maxLinErr.toFixed(1),
      bandY: band.centerY,
      patTel,
      markTel,
      sheet: sheetRel,
      pass: rowPassCount === 320 && patTel === '80 / 80 pixels lit' && markTel === '11 / 80 pixels lit',
      failedSlots: rowSlotResults.filter((s) => !s.pass).slice(0, 20),
    };
    rowSummaries.push(rowSummary);
    console.log(
      `[${rowSummary.pass ? 'PASS' : 'FAIL'}] ${row.name} (U${row.universe}): ${rowPassCount}/320 slots pass ` +
      `(litFails=${litFails}, colorFails=${colorFails}, posFails=${posFails}), ` +
      `X=${xFirst.toFixed(1)}..${xLast.toFixed(1)}px (step=${step.toFixed(2)}px, maxLinErr=${maxLinErr.toFixed(1)}px), ` +
      `tel=[${patTel} | ${markTel}]`
    );
    if (rowSummary.failedSlots.length > 0) {
      for (const f of rowSummary.failedSlots) {
        console.log(`   FAIL U${f.universe}/${f.slot} px#${f.pixel} ${f.color}: chPx=${f.changedPx} maxD=${f.maxDelta} cx=${f.cx} rgb=(${f.rShare},${f.gShare},${f.bShare}) lit=${f.litOk} col=${f.colorOk} pos=${f.posOk}`);
      }
    }
  }

  await sender.clearAll();
  sender.close();
  await browser.close();

  const totalPass = allSlots.filter((s) => s.pass).length;
  const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
  const report = {
    generatedAt: new Date().toISOString(),
    elapsedSec: Number(elapsedSec),
    totalSlots: allSlots.length,
    passedSlots: totalPass,
    failedSlots: allSlots.length - totalPass,
    errors,
    rows: rowSummaries,
    slots: allSlots,
  };
  fs.writeFileSync(path.join(VERIFY_DIR, 'wled-1280-results.json'), JSON.stringify(report, null, 2));

  // Generate concise per-slot Markdown index linked from VERIFY.md
  const lines = [
    '# WLED 1,280-Slot Independent Pixel Verification Index',
    '',
    `Verified every single one of **${allSlots.length} patched pixel slots** (4 rows x 80 pixels x 4 RGBW channels, Universes 2-5) one byte at a time via WebSocket \`ws://127.0.0.1:7477/dmx\` and full-resolution WebGL canvas pixel inspection in ${elapsedSec} s.`,
    '',
    '## Row Summary',
    '',
    '| Row | Universe | Slots | Passed | X Span (px) | Step (px) | Max Linearity Err | Telemetry Check | Contact Sheet | Result |',
    '|---|---|---|---:|---|---|---:|---|---|---|',
  ];
  for (const r of rowSummaries) {
    lines.push(
      `| ${r.name} | U${r.universe} | 1-320 | ${r.passedSlots}/320 | ${r.xRange[0].toFixed(1)} -> ${r.xRange[1].toFixed(1)} | ${r.avgStepPx} | ${r.maxLinErrPx} px | \`${r.patTel}\`, \`${r.markTel}\` | [strip](../${r.sheet}) | **${r.pass ? 'PASS' : 'FAIL'}** |`
    );
  }
  lines.push('');
  lines.push('Each row below covers 1 physical RGBW pixel (4 DMX slots: R, G, B, W). Every slot is verified individually for visibility (`maxDelta >= 60`, `changedPx >= 4`), RGBW color dominance, co-location (`|cx - cx_W| <= 5 px`), and strict left-to-right monotonic ordering.');
  lines.push('');

  for (const row of ROWS) {
    lines.push(`## ${row.name} (Universe ${row.universe}, slots 1-320)`);
    lines.push('');
    lines.push('| Px | Slots (R,G,B,W) | X (px) | R (Δ/R%) | G (Δ/G%) | B (Δ/B%) | W (Δ/R:G:B%) | Result |');
    lines.push('|---:|---|---:|---|---|---|---|---|');
    const rSlots = allSlots.filter((s) => s.row === row.id);
    for (let p = 1; p <= 80; p++) {
      const [sR, sG, sB, sW] = rSlots.slice((p - 1) * 4, p * 4);
      const ok = sR.pass && sG.pass && sB.pass && sW.pass;
      const fmtC = (s, share) => `${s.maxDelta}/${Math.round(share * 100)}%`;
      const fmtW = (s) => `${s.maxDelta}/${Math.round(s.rShare * 100)}:${Math.round(s.gShare * 100)}:${Math.round(s.bShare * 100)}`;
      lines.push(
        `| ${p} | U${row.universe}/${sR.slot}-${sW.slot} | ${sW.cx ?? 'n/a'} | ${fmtC(sR, sR.rShare)} | ${fmtC(sG, sG.gShare)} | ${fmtC(sB, sB.bShare)} | ${fmtW(sW)} | **${ok ? 'PASS' : 'FAIL'}** |`
      );
    }
    lines.push('');
  }
  fs.writeFileSync(path.join(VERIFY_DIR, 'wled-1280-slots.md'), lines.join('\n'));
  console.log(`\n=== WLED 1,280-SLOT SWEEP COMPLETE: ${totalPass}/${allSlots.length} PASS in ${elapsedSec}s (errors=${errors.length}) ===`);
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rep = await runWled1280Sweep();
  process.exit(rep.failedSlots === 0 && rep.errors.length === 0 && rep.rows.every((r) => r.pass) ? 0 : 1);
}
