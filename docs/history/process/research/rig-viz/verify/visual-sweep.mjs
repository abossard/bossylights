import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { loadRigGroundTruth } from './qxf-ground-truth.mjs';
import { decodePng, imageStats, diffImages, lumaSeriesStats } from './png-metrics.mjs';
import { runApiContractSuite } from './api-contract.mjs';
import { describeChannelExpected, writeVerifyMd } from './generate-verify-md.mjs';

const HTTP_BASE = process.env.RIG_VIZ_URL ?? 'http://127.0.0.1:7477';
const WS_URL = process.env.RIG_VIZ_WS ?? 'ws://127.0.0.1:7477/dmx';
const SHOTS_DIR = path.resolve('research/rig-viz/verify-shots');
const RESULTS_JSON = path.resolve('research/rig-viz/verify/last-results.json');
const WLED_1280_JSON = path.resolve('research/rig-viz/verify/wled-1280-results.json');
const BEAT_WAV_PATH = '/tmp/verify-beat.wav';
const SOURCE = 'verify';

fs.mkdirSync(SHOTS_DIR, { recursive: true });

function writeIndependentBeatWav(filePath) {
  // Independent synthetic 2 Hz rhythmic beat (240 Hz tone, 150 ms ON / 350 ms OFF, amp 0.22)
  const sr = 16000;
  const durSec = 4;
  const samples = sr * durSec;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / sr;
    const phase = t % 0.5;
    const amp = phase < 0.15 ? 0.22 * Math.sin(Math.PI * (phase / 0.15)) : 0;
    const val = Math.round(amp * Math.sin(2 * Math.PI * 240 * t) * 32767);
    buf.writeInt16LE(val, 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function makeFrame(slotMap = {}) {
  const arr = new Array(512).fill(0);
  for (const [dmx1, val] of Object.entries(slotMap)) {
    const idx = Number(dmx1) - 1;
    if (idx >= 0 && idx < 512) arr[idx] = Math.max(0, Math.min(255, Math.round(val)));
  }
  return arr;
}

class DmxDriver {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.lastSendAt = 0;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('WS connect timeout')), 5000);
      this.ws.addEventListener('open', () => { clearTimeout(t); res(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); rej(e); }, { once: true });
    });
  }

  async send(universe, data, source = SOURCE) {
    // Pace strictly under 44 fps per source (~30ms min gap -> <= 33 fps)
    const now = Date.now();
    const wait = Math.max(0, 30 - (now - this.lastSendAt));
    if (wait > 0) await sleep(wait);
    this.ws.send(JSON.stringify({ type: 'frame', source, universe, data }));
    this.lastSendAt = Date.now();
  }

  async clearAll(source = SOURCE) {
    const zero = makeFrame();
    for (let u = 1; u <= 5; u++) {
      await this.send(u, zero, source);
    }
  }

  close() {
    if (this.ws && this.ws.readyState < 2) this.ws.close();
  }
}

async function waitFrames(page, minRenderDelta = 3, extraMs = 60) {
  if (extraMs > 0) await sleep(extraMs);
  const startRender = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0));
  await page.waitForFunction(
    (target) => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0) >= target,
    startRender + minRenderDelta,
    { timeout: 5000 }
  );
}

async function setCamera(page, camId) {
  await page.click(`button[data-camera="${camId}"]`);
  await waitFrames(page, 4, 80);
}

async function focusFixture(page, fixtureId) {
  await page.click(`.patch-row[data-fixture="${fixtureId}"]`);
  await waitFrames(page, 4, 120);
}

async function getTelemetry(page) {
  return page.evaluate(() => document.getElementById('telemetry')?.textContent?.trim() ?? '');
}

async function captureCanvas(page) {
  const buf = await page.locator('#view').screenshot({ type: 'png' });
  const img = decodePng(buf);
  return { buf, img };
}

async function captureBurst(page, count = 10, intervalMs = 55) {
  const frames = [];
  for (let i = 0; i < count; i++) {
    frames.push(await captureCanvas(page));
    if (i + 1 < count) await sleep(intervalMs);
  }
  return frames;
}

// 60 fps requestAnimationFrame canvas luminance sampler (eliminates screenshot aliasing & preserveDrawingBuffer clears)
async function sampleRafLuma(page, durationMs = 1200) {
  return page.evaluate(async (ms) => {
    const c = document.getElementById('view');
    const tmp = document.createElement('canvas');
    tmp.width = 160;
    tmp.height = 100;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    const samples = [];
    const t0 = performance.now();
    await new Promise((resolve) => {
      function tick() {
        const now = performance.now();
        ctx.drawImage(c, 0, 0, tmp.width, tmp.height);
        const d = ctx.getImageData(0, 0, tmp.width, tmp.height).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) {
          sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        }
        samples.push({ t: now - t0, luma: sum / (tmp.width * tmp.height) });
        if (now - t0 >= ms) resolve();
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    const vals = samples.map((s) => s.luma);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const range = max - min;
    const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    const mid = (min + max) / 2;
    const hyst = Math.max(0.06, range * 0.15);
    let state = null;
    let edges = 0;
    for (const v of vals) {
      if (state === null) {
        if (v > mid + hyst) state = 1;
        else if (v < mid - hyst) state = 0;
      } else if (state === 0 && v > mid + hyst) {
        state = 1;
        edges++;
      } else if (state === 1 && v < mid - hyst) {
        state = 0;
        edges++;
      }
    }
    const elapsedSec = (samples.at(-1)?.t ?? ms) / 1000;
    return {
      frames: samples.length,
      fps: +(samples.length / Math.max(0.001, elapsedSec)).toFixed(1),
      min: +min.toFixed(3),
      max: +max.toFixed(3),
      range: +range.toFixed(3),
      mean: +mean.toFixed(3),
      edges,
      measuredHz: +(edges / 2 / Math.max(0.001, elapsedSec)).toFixed(2),
    };
  }, durationMs);
}

async function setMicEnabled(page, wantOn) {
  const cur = await page.evaluate(() => document.getElementById('mic')?.getAttribute('aria-pressed') === 'true');
  if (cur !== wantOn) {
    await page.click('#mic');
    await sleep(300);
  }
  return page.evaluate(() => ({
    pressed: document.getElementById('mic')?.getAttribute('aria-pressed'),
    status: document.getElementById('mic-status')?.textContent?.trim() ?? '',
  }));
}

async function saveContactSheet(page, relShotPath, title, panels, { cols = null } = {}) {
  const absPath = path.resolve('research/rig-viz', relShotPath);
  const dataUrls = panels.map((p) => ({
    label: p.label,
    url: `data:image/png;base64,${p.buf.toString('base64')}`,
  }));
  const colCount = cols ?? Math.min(panels.length, panels.length <= 4 ? panels.length : 4);

  const outBase64 = await page.evaluate(
    async ({ title, items, colCount }) => {
      const imgs = await Promise.all(
        items.map(
          (it) =>
            new Promise((res, rej) => {
              const im = new Image();
              im.onload = () => res({ label: it.label, im });
              im.onerror = rej;
              im.src = it.url;
            })
        )
      );
      const tileW = 420;
      const tileH = Math.round((imgs[0].im.height / imgs[0].im.width) * tileW);
      const headerH = 34;
      const labelH = 24;
      const pad = 8;
      const rows = Math.ceil(imgs.length / colCount);
      const totalW = pad + colCount * (tileW + pad);
      const totalH = headerH + pad + rows * (tileH + labelH + pad);

      const canvas = document.createElement('canvas');
      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#111417';
      ctx.fillRect(0, 0, totalW, totalH);

      ctx.fillStyle = '#1b2026';
      ctx.fillRect(0, 0, totalW, headerH);
      ctx.fillStyle = '#eef2f6';
      ctx.font = 'bold 14px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(title, 12, 22);

      imgs.forEach((entry, idx) => {
        const r = Math.floor(idx / colCount);
        const c = idx % colCount;
        const x = pad + c * (tileW + pad);
        const y = headerH + pad + r * (tileH + labelH + pad);
        ctx.fillStyle = '#1d232a';
        ctx.fillRect(x, y, tileW, labelH);
        ctx.fillStyle = '#c8d4e0';
        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(entry.label, x + 8, y + 16);
        ctx.drawImage(entry.im, x, y + labelH, tileW, tileH);
        ctx.strokeStyle = '#2c343d';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, tileW - 1, tileH + labelH - 1);
      });

      return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
    },
    { title, items: dataUrls, colCount }
  );

  fs.writeFileSync(absPath, Buffer.from(outBase64, 'base64'));
  return relShotPath;
}

function fmtColor(c) {
  return `R:${(c.r * 100).toFixed(0)}% G:${(c.g * 100).toFixed(0)}% B:${(c.b * 100).toFixed(0)}%`;
}

function isRedDominant(c) {
  return c.r > 0.48 && c.r > c.g * 1.35 && c.r > c.b * 1.35;
}
function isGreenDominant(c) {
  return c.g > 0.45 && c.g > c.r * 1.3 && c.g > c.b * 1.3;
}
function isBlueDominant(c) {
  return c.b > 0.45 && c.b > c.r * 1.3 && c.b > c.g * 1.3;
}
function isWhiteBalanced(c) {
  const maxC = Math.max(c.r, c.g, c.b);
  const minC = Math.min(c.r, c.g, c.b);
  return maxC > 0 && minC / maxC >= 0.45;
}
function isUvDominant(c) {
  return c.b > c.g * 1.35 && (c.r + c.b) > c.g * 2.2;
}

function checkColorDominance(expectedColor, addedRatio) {
  if (expectedColor === 'red') return isRedDominant(addedRatio);
  if (expectedColor === 'green') return isGreenDominant(addedRatio);
  if (expectedColor === 'blue') return isBlueDominant(addedRatio);
  if (expectedColor === 'white') return isWhiteBalanced(addedRatio);
  if (expectedColor === 'uv') return isUvDominant(addedRatio);
  if (expectedColor === 'yellow') return addedRatio.r > 0.32 && addedRatio.g > 0.32 && addedRatio.b < Math.min(addedRatio.r, addedRatio.g) * 0.8;
  if (expectedColor === 'orange') return addedRatio.r > addedRatio.g && addedRatio.g > addedRatio.b * 1.15;
  if (expectedColor === 'cyan') return addedRatio.g > 0.28 && addedRatio.b > 0.28 && addedRatio.r < Math.min(addedRatio.g, addedRatio.b) * 0.85;
  if (expectedColor === 'purple' || expectedColor === 'magenta') return addedRatio.r > addedRatio.g * 1.15 && addedRatio.b > addedRatio.g * 1.15;
  return true;
}

function centroidDist(a, b) {
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

async function runVisualSuite(onlyFilter = null) {
  const truth = loadRigGroundTruth();
  const fixtureMap = new Map(truth.fixtures.map((f) => [f.id, f]));

  const prev = fs.existsSync(RESULTS_JSON)
    ? JSON.parse(fs.readFileSync(RESULTS_JSON, 'utf8'))
    : { apiResults: [], uiResults: [], channelResults: {}, pixelResults: {} };

  const apiResults = onlyFilter && onlyFilter !== 'api' ? prev.apiResults : await runApiContractSuite();
  const uiResults = onlyFilter && onlyFilter !== 'ui' ? prev.uiResults : [];
  const channelResults = new Map(Object.entries(prev.channelResults ?? {}));
  const pixelResults = new Map(Object.entries(prev.pixelResults ?? {}));

  const shouldRun = (group) => !onlyFilter || onlyFilter === group;

  const dmx = new DmxDriver(WS_URL);
  await dmx.connect();
  await dmx.clearAll(SOURCE);

  writeIndependentBeatWav(BEAT_WAV_PATH);
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${BEAT_WAV_PATH}`,
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    permissions: ['microphone'],
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) httpErrors.push(`${r.status()} ${r.url()}`);
  });

  await page.goto(`${HTTP_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    (src) => [...document.querySelectorAll('#source option')].some((o) => o.value === src),
    SOURCE,
    { timeout: 8000 }
  );
  await page.selectOption('#source', SOURCE);
  await waitFrames(page, 5, 200);

  const sendU1 = async (slots, { settleMs = 120, frames = 4 } = {}) => {
    await dmx.send(1, makeFrame(slots), SOURCE);
    await waitFrames(page, frames, settleMs);
  };

  const recordCh = (fixtureId, chNum1, { status, seen, shot }) => {
    const f = fixtureMap.get(fixtureId);
    const ch = f.channels[chNum1 - 1];
    channelResults.set(`${fixtureId}:ch${chNum1}`, {
      fixture: f.name,
      channel: chNum1,
      dmxAddress: ch.dmxAddress,
      name: ch.name,
      expected: describeChannelExpected(f, ch),
      seen,
      status,
      shot,
    });
    console.log(`[${status}] ${f.name} Ch ${chNum1} (U1/${ch.dmxAddress} ${ch.name}): ${seen}`);
  };

  // =========================================================================
  // SECTION 2: UI, CAMERAS, SOURCE SELECTOR, PATCH PANEL
  // =========================================================================
  if (shouldRun('ui')) {
    uiResults.length = 0;
    await dmx.clearAll(SOURCE);
    await page.selectOption('#source', SOURCE);
    await setCamera(page, 'audience');

    // UI-01: Zero-DMX baseline + Three.js r187 + zero errors
    const ui01Shot = 'verify-shots/ui-01-zero-baseline.png';
    await page.screenshot({ path: path.resolve('research/rig-viz', ui01Shot) });
    const baseInfo = await page.evaluate(async () => {
      const THREE = await import('/vendor/three/three.module.min.js');
      const c = document.getElementById('view');
      return {
        rev: THREE.REVISION,
        engine: c.dataset.engine,
        conn: document.getElementById('connection')?.textContent?.trim(),
        renderFrame: Number(c.dataset.renderFrame),
        errHidden: getComputedStyle(document.getElementById('error')).display === 'none' || document.getElementById('error').hidden || getComputedStyle(document.getElementById('error')).opacity === '0',
      };
    });
    const baseCanvas = await captureCanvas(page);
    const baseStats = imageStats(baseCanvas.img);
    const ui01Pass =
      baseInfo.rev === '187' &&
      baseInfo.renderFrame > 0 &&
      baseInfo.errHidden &&
      baseStats.meanLuma > 5 &&
      consoleErrors.length === 0 &&
      pageErrors.length === 0 &&
      httpErrors.length === 0;
    uiResults.push({
      id: 'UI-01',
      expected: 'Zero-DMX room renders cleanly with three.js r187 and zero console/page/HTTP errors',
      seen: `three.js r${baseInfo.rev}, conn="${baseInfo.conn}", meanLuma=${baseStats.meanLuma.toFixed(1)}, errors=${consoleErrors.length + pageErrors.length + httpErrors.length}`,
      status: ui01Pass ? 'PASS' : 'FAIL',
      shot: ui01Shot,
    });
    console.log(`[${ui01Pass ? 'PASS' : 'FAIL'}] UI-01: ${uiResults.at(-1).seen}`);

    // UI-02: Camera presets (button clicks + keys 1-3)
    const camShots = [];
    const camMeta = [];
    for (const [idx, cam] of ['audience', 'side', 'top'].entries()) {
      await setCamera(page, cam);
      const capBtn = await captureCanvas(page);
      const infoBtn = await page.evaluate(() => ({
        viewName: document.getElementById('view-name')?.textContent?.trim(),
        lens: document.getElementById('lens')?.textContent?.trim(),
        cam: document.getElementById('view')?.dataset?.camera,
      }));
      // Switch away then press keyboard key 1/2/3
      const other = cam === 'audience' ? 'side' : 'audience';
      await setCamera(page, other);
      await page.keyboard.press(String(idx + 1));
      await waitFrames(page, 4, 120);
      const capKey = await captureCanvas(page);
      const infoKey = await page.evaluate(() => ({
        viewName: document.getElementById('view-name')?.textContent?.trim(),
        lens: document.getElementById('lens')?.textContent?.trim(),
        cam: document.getElementById('view')?.dataset?.camera,
      }));
      const btnKeyDiff = diffImages(capBtn.img, capKey.img).meanAbsDiff;
      camShots.push({ label: `${infoBtn.viewName} (key ${idx + 1}) | ${infoBtn.lens}`, buf: capBtn.buf, img: capBtn.img });
      camMeta.push({ cam, infoBtn, infoKey, btnKeyDiff });
    }
    const ui02Shot = await saveContactSheet(page, 'verify-shots/ui-02-camera-presets.png', 'UI-02 Camera Presets (Buttons + Keys 1-3)', camShots, { cols: 3 });
    const d01 = diffImages(camShots[0].img, camShots[1].img).meanAbsDiff;
    const d02 = diffImages(camShots[0].img, camShots[2].img).meanAbsDiff;
    const d12 = diffImages(camShots[1].img, camShots[2].img).meanAbsDiff;
    const distinctLenses = new Set(camMeta.map((m) => m.infoBtn.lens)).size;
    const keysMatch = camMeta.every((m) => m.infoBtn.cam === m.cam && m.infoKey.cam === m.cam && m.btnKeyDiff < 4);
    const ui02Pass = d01 > 5 && d02 > 5 && d12 > 5 && distinctLenses === 3 && keysMatch;
    uiResults.push({
      id: 'UI-02',
      expected: '3 camera presets (Audience, Side, Top) with distinct lens/DoF switchable by button and keys 1-3',
      seen: `lenses=[${camMeta.map((m) => m.infoBtn.lens).join(' | ')}], keysMatch=${keysMatch}, diffs=${d01.toFixed(1)}/${d02.toFixed(1)}/${d12.toFixed(1)}`,
      status: ui02Pass ? 'PASS' : 'FAIL',
      shot: ui02Shot,
    });
    console.log(`[${ui02Pass ? 'PASS' : 'FAIL'}] UI-02: ${uiResults.at(-1).seen}`);

    // UI-03: Source selector (Follow newest + Pin isolation)
    await setCamera(page, 'audience');
    await page.selectOption('#source', ''); // Follow newest
    await dmx.clearAll('verify-src-red');
    await dmx.clearAll('verify-src-blue');
    // Light Strobe Red on verify-src-red and Strobe Blue + Row 1 Blue on verify-src-blue
    await dmx.send(1, makeFrame({ 81: 255 }), 'verify-src-red');
    await dmx.send(2, makeFrame(Object.fromEntries(Array.from({ length: 80 }, (_, i) => [i * 4 + 1, 255]))), 'verify-src-red');
    await waitFrames(page, 5, 120);
    const capFollowRed = await captureCanvas(page);
    const srcAfterRed = await page.evaluate(() => document.getElementById('view')?.dataset?.source);

    await dmx.send(1, makeFrame({ 83: 255 }), 'verify-src-blue');
    await dmx.send(2, makeFrame(Object.fromEntries(Array.from({ length: 80 }, (_, i) => [i * 4 + 3, 255]))), 'verify-src-blue');
    await waitFrames(page, 5, 120);
    const capFollowBlue = await captureCanvas(page);
    const srcAfterBlue = await page.evaluate(() => document.getElementById('view')?.dataset?.source);

    // Pin verify-src-blue, then send verify-src-red updates -> must STAY blue!
    await page.selectOption('#source', 'verify-src-blue');
    await waitFrames(page, 4, 80);
    await dmx.send(1, makeFrame({ 81: 255 }), 'verify-src-red');
    await dmx.send(2, makeFrame(Object.fromEntries(Array.from({ length: 80 }, (_, i) => [i * 4 + 1, 255]))), 'verify-src-red');
    await waitFrames(page, 5, 120);
    const capPinnedBlue = await captureCanvas(page);
    const srcWhilePinned = await page.evaluate(() => document.getElementById('view')?.dataset?.source);

    const diffRedVsBlue = diffImages(capFollowRed.img, capFollowBlue.img);
    const diffPinnedDrift = diffImages(capFollowBlue.img, capPinnedBlue.img);
    const hasBothOptions = await page.evaluate(() => {
      const vals = [...document.querySelectorAll('#source option')].map((o) => o.value);
      return vals.includes('verify-src-red') && vals.includes('verify-src-blue');
    });
    const ui03Shot = await saveContactSheet(
      page,
      'verify-shots/ui-03-source-selector.png',
      'UI-03 Source Selector: Follow newest & Pin isolation',
      [
        { label: `Follow newest -> ${srcAfterRed} (red)`, buf: capFollowRed.buf },
        { label: `Follow newest -> ${srcAfterBlue} (blue)`, buf: capFollowBlue.buf },
        { label: `Pinned ${srcWhilePinned} while red sends`, buf: capPinnedBlue.buf },
      ],
      { cols: 3 }
    );
    const ui03Pass =
      hasBothOptions &&
      srcWhilePinned === 'verify-src-blue' &&
      diffRedVsBlue.meanAbsDiff > 3 &&
      diffPinnedDrift.meanAbsDiff < 2;
    uiResults.push({
      id: 'UI-03',
      expected: 'Source selector lists senders, follows newest, pins chosen source without cross-desk bleed',
      seen: `optionsListed=${hasBothOptions}, follow=${srcAfterRed}->${srcAfterBlue}, pinned=${srcWhilePinned}, redVsBlueDiff=${diffRedVsBlue.meanAbsDiff.toFixed(1)}, pinnedDrift=${diffPinnedDrift.meanAbsDiff.toFixed(2)}`,
      status: ui03Pass ? 'PASS' : 'FAIL',
      shot: ui03Shot,
    });
    console.log(`[${ui03Pass ? 'PASS' : 'FAIL'}] UI-03: ${uiResults.at(-1).seen}`);

    // Clean up temporary sources and pin SOURCE="verify"
    await dmx.clearAll('verify-src-red');
    await dmx.clearAll('verify-src-blue');
    await dmx.clearAll(SOURCE);
    await page.selectOption('#source', SOURCE);
    await waitFrames(page, 4, 100);

    // UI-04: Patch panel & fixture telemetry
    const patchCheck = await page.evaluate(async () => {
      const rows = [...document.querySelectorAll('.patch-row[data-fixture]')];
      return rows.map((r) => ({ id: r.dataset.fixture, text: r.textContent.trim() }));
    });
    const telemetrySamples = [];
    for (const r of patchCheck) {
      await page.click(`.patch-row[data-fixture="${r.id}"]`);
      await waitFrames(page, 2, 40);
      const t = await page.evaluate(() => ({
        title: document.getElementById('detail-title')?.textContent?.trim(),
        tel: document.getElementById('telemetry')?.textContent?.trim(),
      }));
      telemetrySamples.push(`${t.title}:${t.tel.split('\n')[0]}`);
    }
    const ui04Shot = 'verify-shots/ui-04-patch-telemetry.png';
    await focusFixture(page, 'hero');
    await page.screenshot({ path: path.resolve('research/rig-viz', ui04Shot) });
    const ui04Pass = patchCheck.length === 9 && telemetrySamples.every((s) => s.includes(':') && s.length > 5);
    uiResults.push({
      id: 'UI-04',
      expected: 'Patch panel lists all 9 entries and fixture selection updates camera focus & telemetry',
      seen: `${patchCheck.length} rows verified (${telemetrySamples.slice(0, 5).join('; ')})`,
      status: ui04Pass ? 'PASS' : 'FAIL',
      shot: ui04Shot,
    });
    console.log(`[${ui04Pass ? 'PASS' : 'FAIL'}] UI-04: ${uiResults.at(-1).seen}`);

    // UI-05: Side cutaway floor/room clipping regression check (no volumetric beam or haze bleed below Y=0 slab)
    await dmx.clearAll(SOURCE);
    await setCamera(page, 'side');
    await waitFrames(page, 4, 150);
    const sideDark = await captureCanvas(page);
    await sendU1({ 1: 128, 3: 128, 5: 0, 6: 255, 14: 255, 19: 255, 25: 255, 26: 255 }, { settleMs: 1400 });
    const sideLit = await captureCanvas(page);
    // Exterior void strictly below concrete floor slab (y=595..660, x=350..750) vs interior room (y=240..520, x=350..750)
    const extBelow = diffImages(sideDark.img, sideLit.img, { threshold: 2, rect: { x: 350, y: 595, w: 400, h: 65 } });
    const intRoom = diffImages(sideDark.img, sideLit.img, { threshold: 4, rect: { x: 350, y: 240, w: 400, h: 280 } });
    const ui05Shot = await saveContactSheet(
      page,
      'verify-shots/ui-05-side-cutaway-clip.png',
      'UI-05 Side Cutaway Clipping (Mover Spot+Wash + Haze — 0 px bleed below floor slab)',
      [
        { label: 'Side dark baseline', buf: sideDark.buf },
        { label: `Side Spot+Wash+Haze (belowSlab=${extBelow.changedPixels}px, interior=${intRoom.changedPixels}px)`, buf: sideLit.buf },
      ]
    );
    const ui05Pass = extBelow.changedPixels === 0 && extBelow.maxPixelDiff < 2 && intRoom.changedPixels > 800;
    uiResults.push({
      id: 'UI-05',
      expected: 'Side cutaway clips Mover volumetric beams & haze to room bounds (0 px bleed below floor slab)',
      seen: `belowFloor changedPx=${extBelow.changedPixels} (maxDiff=${extBelow.maxPixelDiff.toFixed(1)}), interior changedPx=${intRoom.changedPixels} (maxDiff=${intRoom.maxPixelDiff.toFixed(1)})`,
      status: ui05Pass ? 'PASS' : 'FAIL',
      shot: ui05Shot,
    });
    console.log(`[${ui05Pass ? 'PASS' : 'FAIL'}] UI-05: ${uiResults.at(-1).seen}`);
  }

  // =========================================================================
  // SECTION 3A: HAZE (Stairville Hz-200 DMX, U1/25-26)
  // =========================================================================
  if (shouldRun('haze')) {
    await dmx.clearAll(SOURCE);
    await setCamera(page, 'audience');
    // Aim Mover Spot across the room as volumetric probe beam
    const probeBase = { 1: 128, 3: 128, 5: 0, 6: 255 };
    await sendU1({ ...probeBase, 25: 0, 26: 0 }, { settleMs: 400 });
    const capClear = await captureCanvas(page);
    await focusFixture(page, 'hazer');
    const telClear = await getTelemetry(page);
    await setCamera(page, 'audience');

    // Ch 1 (U1/25): Haze 0 -> 255 (5s buildup) -> 0 (10s exponential decay, tau ~90s)
    const parseRoomHaze = (tel) => {
      const m = tel.match(/Room haze\s+([\d.]+)%/i);
      return m ? Number(m[1]) : null;
    };
    const hazeClearPct = parseRoomHaze(telClear);

    await sendU1({ ...probeBase, 25: 255, 26: 200 }, { settleMs: 5000 });
    // Stop pump & immediately capture peak before decay so residual plume stops injecting
    await sendU1({ ...probeBase, 25: 0, 26: 0 }, { settleMs: 250 });
    const capHazePeak = await captureCanvas(page);
    await focusFixture(page, 'hazer');
    await sleep(220);
    const telPeak = await getTelemetry(page);
    const hazePeakPct = parseRoomHaze(telPeak);
    await setCamera(page, 'audience');

    // Observe exponential decay over 10s (1 - exp(-10/90) ~ 10.5% drop)
    await sleep(10000);
    const capHazeDecay = await captureCanvas(page);
    await focusFixture(page, 'hazer');
    await sleep(220);
    const telDecay = await getTelemetry(page);
    const hazeDecayPct = parseRoomHaze(telDecay);

    const diffBuild = diffImages(capClear.img, capHazePeak.img, { threshold: 5 });
    const diffDecayVsClear = diffImages(capClear.img, capHazeDecay.img, { threshold: 5 });
    // Beam ROI: pixels brightened by >= 5 counts at peak
    let roiClear = 0, roiPeak = 0, roiDecay = 0, roiN = 0;
    for (let i = 0; i < capClear.img.rgba.length; i += 4) {
      const lc = 0.2126 * capClear.img.rgba[i] + 0.7152 * capClear.img.rgba[i + 1] + 0.0722 * capClear.img.rgba[i + 2];
      const lp = 0.2126 * capHazePeak.img.rgba[i] + 0.7152 * capHazePeak.img.rgba[i + 1] + 0.0722 * capHazePeak.img.rgba[i + 2];
      if (lp - lc >= 5) {
        const ld = 0.2126 * capHazeDecay.img.rgba[i] + 0.7152 * capHazeDecay.img.rgba[i + 1] + 0.0722 * capHazeDecay.img.rgba[i + 2];
        roiClear += lc; roiPeak += lp; roiDecay += ld; roiN++;
      }
    }
    const beamClear = roiN ? roiClear / roiN : 0;
    const beamPeak = roiN ? roiPeak / roiN : 0;
    const beamDecay = roiN ? roiDecay / roiN : 0;

    const shotHaze = await saveContactSheet(
      page,
      'verify-shots/haze-ch01-haze.png',
      'Haze Ch 1 (U1/25) — Amount of haze 0-100% + 90s Decay',
      [
        { label: `Clear (${hazeClearPct ?? '?'}%, beam ${beamClear.toFixed(1)})`, buf: capClear.buf },
        { label: `Peak @5s (${hazePeakPct ?? '?'}%, beam ${beamPeak.toFixed(1)})`, buf: capHazePeak.buf },
        { label: `Decay @+10s (${hazeDecayPct ?? '?'}%, beam ${beamDecay.toFixed(1)})`, buf: capHazeDecay.buf },
      ],
      { cols: 3 }
    );
    const hazeTelemetryOk =
      hazePeakPct !== null &&
      hazeDecayPct !== null &&
      hazePeakPct > (hazeClearPct ?? 0) + 0.5 &&
      hazeDecayPct < hazePeakPct &&
      hazeDecayPct > (hazeClearPct ?? 0) + 0.3;
    const hazePass =
      roiN > 100 &&
      beamPeak > beamClear + 6 &&
      beamDecay < beamPeak &&
      beamDecay > beamClear + 3 &&
      diffBuild.changedPixels > 100 &&
      diffDecayVsClear.changedPixels > 50 &&
      hazeTelemetryOk;
    recordCh('haze', 1, {
      status: hazePass ? 'PASS' : 'FAIL',
      seen: `roomHaze ${hazeClearPct}% -> ${hazePeakPct}% -> ${hazeDecayPct}% (@+10s); beamROI(${roiN}px) ${beamClear.toFixed(1)} -> ${beamPeak.toFixed(1)} -> ${beamDecay.toFixed(1)}`,
      shot: shotHaze,
    });

    // Ch 2 (U1/26): Fan Speed 0 vs 255 (focus on Hazer machine + plume!)
    await focusFixture(page, 'hazer');
    await sendU1({ ...probeBase, 25: 255, 26: 0 }, { settleMs: 800 });
    const capFan0 = await captureCanvas(page);
    const telFan0 = await getTelemetry(page);
    await sendU1({ ...probeBase, 25: 255, 26: 255 }, { settleMs: 1200 });
    const capFan255 = await captureCanvas(page);
    const telFan255 = await getTelemetry(page);
    await setCamera(page, 'side');
    const capFanSide = await captureCanvas(page);

    const diffFan = diffImages(capFan0.img, capFan255.img);
    const shotFan = await saveContactSheet(
      page,
      'verify-shots/haze-ch02-fan-speed.png',
      'Haze Ch 2 (U1/26) — Fan Speed 0-100%',
      [
        { label: `Hazer focus Fan=0 (${telFan0.split('\n')[0]})`, buf: capFan0.buf },
        { label: `Hazer focus Fan=255 (${telFan255.split('\n')[0]})`, buf: capFan255.buf },
        { label: 'Side camera Haze=255 Fan=255', buf: capFanSide.buf },
      ],
      { cols: 3 }
    );
    const fanPass = diffFan.changedPixels > 20 || diffFan.meanAbsDiff > 0.15;
    recordCh('haze', 2, {
      status: fanPass ? 'PASS' : 'FAIL',
      seen: `Fan 0 vs 255: meanDiff=${diffFan.meanAbsDiff.toFixed(2)}, changedPx=${diffFan.changedPixels}, maxDiff=${diffFan.maxPixelDiff.toFixed(1)}`,
      shot: shotFan,
    });
  }

  // Helper: pre-charge light haze so volumetric beams look vivid for fixture sweeps
  const chargeHaze = async () => {
    await dmx.send(1, makeFrame({ 25: 255, 26: 255 }), SOURCE);
    await sleep(1400);
  };

  // =========================================================================
  // SECTION 3B: MOVER (Varytec Hero Spot Wash 140 2in1, U1/1-23)
  // =========================================================================
  if (shouldRun('mover')) {
    await dmx.clearAll(SOURCE);
    await chargeHaze();
    await setCamera(page, 'audience');

    // Aiming defaults: Pan=128 (center), Tilt=112 (forward/floor-visible!), Speed=0 (fastest!)
    const spotBase = { 1: 128, 2: 0, 3: 112, 4: 0, 5: 0, 6: 255, 7: 0, 25: 180, 26: 180 };
    const washBase = { 1: 128, 2: 0, 3: 112, 4: 0, 5: 0, 6: 0, 14: 255, 15: 0, 25: 180, 26: 180 };

    // Ch 1: Pan
    await sendU1({ ...spotBase, 1: 72 }, { settleMs: 900 });
    const panLow = await captureCanvas(page);
    await sendU1({ ...spotBase, 1: 128 }, { settleMs: 900 });
    const panMid = await captureCanvas(page);
    await sendU1({ ...spotBase, 1: 184 }, { settleMs: 900 });
    const panHigh = await captureCanvas(page);
    const dPanLM = diffImages(panLow.img, panMid.img);
    const dPanMH = diffImages(panMid.img, panHigh.img);
    const shotPan = await saveContactSheet(page, 'verify-shots/mover-ch01-pan.png', 'Mover Ch 1 (U1/1) — Pan (540 deg)', [
      { label: 'Pan = 72', buf: panLow.buf },
      { label: 'Pan = 128 (center)', buf: panMid.buf },
      { label: 'Pan = 184', buf: panHigh.buf },
    ]);
    recordCh('mover', 1, {
      status: dPanLM.meanAbsDiff > 0.8 && dPanMH.meanAbsDiff > 0.8 ? 'PASS' : 'FAIL',
      seen: `72->128 diff=${dPanLM.meanAbsDiff.toFixed(2)} (${dPanLM.changedPixels}px), 128->184 diff=${dPanMH.meanAbsDiff.toFixed(2)} (${dPanMH.changedPixels}px)`,
      shot: shotPan,
    });

    // Ch 2: Pan fine (16-bit LSB) — focus on floor/beam at Pan=128, compare Pan fine 0 vs 255
    await sendU1({ ...spotBase, 1: 128, 2: 0 }, { settleMs: 600 });
    const panF0 = await captureCanvas(page);
    await sendU1({ ...spotBase, 1: 128, 2: 255 }, { settleMs: 600 });
    const panF255 = await captureCanvas(page);
    const dPanF = diffImages(panF0.img, panF255.img, { threshold: 3 });
    const shotPanF = await saveContactSheet(page, 'verify-shots/mover-ch02-pan-fine.png', 'Mover Ch 2 (U1/2) — Pan fine (16-bit LSB)', [
      { label: 'Pan=128, Pan fine=0', buf: panF0.buf },
      { label: 'Pan=128, Pan fine=255', buf: panF255.buf },
    ]);
    recordCh('mover', 2, {
      status: dPanF.changedPixels > 10 && dPanF.maxPixelDiff >= 4 ? 'PASS' : 'FAIL',
      seen: `Pan fine 0 vs 255: meanDiff=${dPanF.meanAbsDiff.toFixed(3)}, changedPx(>3)=${dPanF.changedPixels}, maxDiff=${dPanF.maxPixelDiff.toFixed(1)}`,
      shot: shotPanF,
    });

    // Ch 3: Tilt
    await sendU1({ ...spotBase, 3: 64 }, { settleMs: 900 });
    const tiltLow = await captureCanvas(page);
    await sendU1({ ...spotBase, 3: 128 }, { settleMs: 900 });
    const tiltMid = await captureCanvas(page);
    await sendU1({ ...spotBase, 3: 192 }, { settleMs: 900 });
    const tiltHigh = await captureCanvas(page);
    const dTiltLM = diffImages(tiltLow.img, tiltMid.img);
    const dTiltMH = diffImages(tiltMid.img, tiltHigh.img);
    const shotTilt = await saveContactSheet(page, 'verify-shots/mover-ch03-tilt.png', 'Mover Ch 3 (U1/3) — Tilt (190 deg)', [
      { label: 'Tilt = 64', buf: tiltLow.buf },
      { label: 'Tilt = 128 (center)', buf: tiltMid.buf },
      { label: 'Tilt = 192', buf: tiltHigh.buf },
    ]);
    recordCh('mover', 3, {
      status: dTiltLM.meanAbsDiff > 0.8 && dTiltMH.meanAbsDiff > 0.8 ? 'PASS' : 'FAIL',
      seen: `64->128 diff=${dTiltLM.meanAbsDiff.toFixed(2)} (${dTiltLM.changedPixels}px), 128->192 diff=${dTiltMH.meanAbsDiff.toFixed(2)} (${dTiltMH.changedPixels}px)`,
      shot: shotTilt,
    });

    // Ch 4: Tilt fine (16-bit LSB)
    await sendU1({ ...spotBase, 3: 112, 4: 0 }, { settleMs: 600 });
    const tiltF0 = await captureCanvas(page);
    await sendU1({ ...spotBase, 3: 112, 4: 255 }, { settleMs: 600 });
    const tiltF255 = await captureCanvas(page);
    const dTiltF = diffImages(tiltF0.img, tiltF255.img, { threshold: 3 });
    const shotTiltF = await saveContactSheet(page, 'verify-shots/mover-ch04-tilt-fine.png', 'Mover Ch 4 (U1/4) — Tilt fine (16-bit LSB)', [
      { label: 'Tilt=112, Tilt fine=0', buf: tiltF0.buf },
      { label: 'Tilt=112, Tilt fine=255', buf: tiltF255.buf },
    ]);
    recordCh('mover', 4, {
      status: dTiltF.changedPixels > 10 && dTiltF.maxPixelDiff >= 4 ? 'PASS' : 'FAIL',
      seen: `Tilt fine 0 vs 255: meanDiff=${dTiltF.meanAbsDiff.toFixed(3)}, changedPx(>3)=${dTiltF.changedPixels}, maxDiff=${dTiltF.maxPixelDiff.toFixed(1)}`,
      shot: shotTiltF,
    });

    // Ch 5: Pan/Tilt speed (SpeedPanTiltFastSlow: 0 = FAST, 255 = SLOW!)
    await sendU1({ ...spotBase, 1: 64, 5: 0 }, { settleMs: 1100 });
    const spdStart = await captureCanvas(page);
    await sendU1({ ...spotBase, 1: 192, 5: 0 }, { settleMs: 1200 });
    const spdTarget = await captureCanvas(page);
    // Test FAST (speed=0): jump 64 -> 192, sample at 220ms
    await sendU1({ ...spotBase, 1: 64, 5: 0 }, { settleMs: 1100 });
    await dmx.send(1, makeFrame({ ...spotBase, 1: 192, 5: 0 }), SOURCE);
    await sleep(220);
    const spdFastAt220 = await captureCanvas(page);
    // Test SLOW (speed=245): jump 64 -> 192, sample at 220ms
    await sendU1({ ...spotBase, 1: 64, 5: 0 }, { settleMs: 1100 });
    await dmx.send(1, makeFrame({ ...spotBase, 1: 192, 5: 245 }), SOURCE);
    await sleep(220);
    const spdSlowAt220 = await captureCanvas(page);
    // Wait more at slow speed to confirm it IS still moving toward target
    await sleep(900);
    const spdSlowAt1120 = await captureCanvas(page);

    const fastDistToTarget = diffImages(spdFastAt220.img, spdTarget.img).meanAbsDiff;
    const slowDistToTarget = diffImages(spdSlowAt220.img, spdTarget.img).meanAbsDiff;
    const fastMovedFromStart = diffImages(spdFastAt220.img, spdStart.img).meanAbsDiff;
    const slowMovedFromStart = diffImages(spdSlowAt220.img, spdStart.img).meanAbsDiff;
    const slowProgressed = diffImages(spdSlowAt220.img, spdSlowAt1120.img).meanAbsDiff;

    const shotSpd = await saveContactSheet(page, 'verify-shots/mover-ch05-pan-tilt-speed.png', 'Mover Ch 5 (U1/5) — Pan/Tilt speed (FastSlow: 0=fast, 255=slow)', [
      { label: 'Start Pan=64', buf: spdStart.buf },
      { label: 'Speed=0 (fast) @220ms', buf: spdFastAt220.buf },
      { label: 'Speed=245 (slow) @220ms', buf: spdSlowAt220.buf },
      { label: 'Speed=245 (slow) @1120ms', buf: spdSlowAt1120.buf },
    ]);
    const spdPass = fastDistToTarget < slowDistToTarget && fastMovedFromStart > slowMovedFromStart && slowProgressed > 0.2;
    recordCh('mover', 5, {
      status: spdPass ? 'PASS' : 'FAIL',
      seen: `@220ms distToTarget: fast(0)=${fastDistToTarget.toFixed(2)} vs slow(245)=${slowDistToTarget.toFixed(2)}; movedFromStart: fast=${fastMovedFromStart.toFixed(2)} vs slow=${slowMovedFromStart.toFixed(2)}; slow@1120ms delta=${slowProgressed.toFixed(2)}`,
      shot: shotSpd,
    });

    // Ch 6: Spot: Dimmer (0, 128, 255)
    await sendU1({ ...spotBase, 6: 0 }, { settleMs: 600 });
    const sd0 = await captureCanvas(page);
    await sendU1({ ...spotBase, 6: 128 }, { settleMs: 250 });
    const sd128 = await captureCanvas(page);
    await sendU1({ ...spotBase, 6: 255 }, { settleMs: 250 });
    const sd255 = await captureCanvas(page);
    const l0 = imageStats(sd0.img).meanLuma;
    const l128 = imageStats(sd128.img).meanLuma;
    const l255 = imageStats(sd255.img).meanLuma;
    const shotSd = await saveContactSheet(page, 'verify-shots/mover-ch06-spot-dimmer.png', 'Mover Ch 6 (U1/6) — Spot: Dimmer', [
      { label: `Dimmer=0 (luma ${l0.toFixed(1)})`, buf: sd0.buf },
      { label: `Dimmer=128 (luma ${l128.toFixed(1)})`, buf: sd128.buf },
      { label: `Dimmer=255 (luma ${l255.toFixed(1)})`, buf: sd255.buf },
    ]);
    recordCh('mover', 6, {
      status: l0 < l128 && l128 < l255 && diffImages(sd0.img, sd255.img).changedPixels > 200 ? 'PASS' : 'FAIL',
      seen: `luma 0=${l0.toFixed(2)} < 128=${l128.toFixed(2)} < 255=${l255.toFixed(2)}`,
      shot: shotSd,
    });

    // Ch 7: Spot: Stroboscope (0-9 open, 10-250 slow->fast, 251-255 open) — 60fps rAF optical sampling
    await sendU1({ ...spotBase, 7: 0 }, { settleMs: 180 });
    const sRaf0 = await sampleRafLuma(page, 600);
    await sendU1({ ...spotBase, 7: 35 }, { settleMs: 100 });
    const sRafSlow = await sampleRafLuma(page, 1200);
    const sStrobeSlowFrames = await captureBurst(page, 10, 55);
    const sStrobeSlow = lumaSeriesStats(sStrobeSlowFrames.map((x) => x.img));
    await sendU1({ ...spotBase, 7: 230 }, { settleMs: 100 });
    const sRafFast = await sampleRafLuma(page, 1200);
    const sStrobeFastFrames = await captureBurst(page, 8, 30);
    const sStrobeFast = lumaSeriesStats(sStrobeFastFrames.map((x) => x.img));
    await sendU1({ ...spotBase, 7: 255 }, { settleMs: 180 });
    const sRaf255 = await sampleRafLuma(page, 600);
    const sOpen255Cap = await captureCanvas(page);

    const slowMinIdx = sStrobeSlow.lumas.indexOf(Math.min(...sStrobeSlow.lumas));
    const slowMaxIdx = sStrobeSlow.lumas.indexOf(Math.max(...sStrobeSlow.lumas));
    const fastMinIdx = sStrobeFast.lumas.indexOf(Math.min(...sStrobeFast.lumas));
    const fastMaxIdx = sStrobeFast.lumas.indexOf(Math.max(...sStrobeFast.lumas));
    const shotSStrobe = await saveContactSheet(page, 'verify-shots/mover-ch07-spot-stroboscope.png', 'Mover Ch 7 (U1/7) — Spot: Stroboscope (60fps rAF optical rate)', [
      { label: `Open=0 steady (${sRaf0.mean.toFixed(1)}, range ${sRaf0.range.toFixed(2)})`, buf: sd255.buf },
      { label: `Slow=35 dark (${sRafSlow.measuredHz} Hz)`, buf: sStrobeSlowFrames[slowMinIdx].buf },
      { label: `Slow=35 flash (${sRafSlow.edges} edges)`, buf: sStrobeSlowFrames[slowMaxIdx].buf },
      { label: `Fast=230 dark (${sRafFast.measuredHz} Hz)`, buf: sStrobeFastFrames[fastMinIdx].buf },
      { label: `Fast=230 flash (${sRafFast.edges} edges)`, buf: sStrobeFastFrames[fastMaxIdx].buf },
      { label: `Open=255 steady (${sRaf255.mean.toFixed(1)}, range ${sRaf255.range.toFixed(2)})`, buf: sOpen255Cap.buf },
    ], { cols: 3 });
    const sStrobePass =
      sRaf0.range < 0.8 &&
      sRaf255.range < 0.8 &&
      sRaf255.mean > l0 + 0.5 &&
      sRafSlow.range > 0.5 &&
      sRafFast.range > 0.5 &&
      sRafFast.edges > sRafSlow.edges * 3;
    recordCh('mover', 7, {
      status: sStrobePass ? 'PASS' : 'FAIL',
      seen: `60fps rAF: open0 range=${sRaf0.range.toFixed(2)}, slow35=${sRafSlow.measuredHz}Hz (${sRafSlow.edges} edges, range=${sRafSlow.range.toFixed(2)}), fast230=${sRafFast.measuredHz}Hz (${sRafFast.edges} edges, range=${sRafFast.range.toFixed(2)}), open255 range=${sRaf255.range.toFixed(2)}`,
      shot: shotSStrobe,
    });

    // Ch 8: Color wheel (white, split, red, orange, green, blue, yellow, purple, CCW spin, stop, CW spin)
    const cwSteps = [
      { v: 2, label: '2 White', expect: 'white' },
      { v: 9, label: '9 Split W/R', expect: null },
      { v: 18, label: '18 Red', expect: 'red' },
      { v: 36, label: '36 Orange', expect: 'orange' },
      { v: 54, label: '54 Green', expect: 'green' },
      { v: 72, label: '72 Blue', expect: 'blue' },
      { v: 90, label: '90 Yellow', expect: 'yellow' },
      { v: 126, label: '126 Purple', expect: 'purple' },
    ];
    const cwCaps = [];
    const cwChecks = [];
    for (const st of cwSteps) {
      await sendU1({ ...spotBase, 8: st.v }, { settleMs: 220 });
      const cap = await captureCanvas(page);
      const diff = diffImages(sd0.img, cap.img);
      const ok = st.expect ? checkColorDominance(st.expect, diff.addedColorRatio) : diff.changedPixels > 100;
      cwChecks.push({ label: st.label, ok, col: fmtColor(diff.addedColorRatio) });
      cwCaps.push({ label: `${st.label} (${fmtColor(diff.addedColorRatio)})`, buf: cap.buf, img: cap.img });
    }
    // Check split differs from both white & red
    const splitDiffW = diffImages(cwCaps[0].img, cwCaps[1].img).meanAbsDiff;
    const splitDiffR = diffImages(cwCaps[2].img, cwCaps[1].img).meanAbsDiff;
    // Check CCW spin (165), Stop (197), CW spin (235)
    await sendU1({ ...spotBase, 8: 165 }, { settleMs: 120 });
    const cwCcwBurst = lumaSeriesStats((await captureBurst(page, 8, 90)).map((x) => x.img));
    await sendU1({ ...spotBase, 8: 197 }, { settleMs: 220 });
    const cwStopBurst = lumaSeriesStats((await captureBurst(page, 5, 90)).map((x) => x.img));
    await sendU1({ ...spotBase, 8: 235 }, { settleMs: 120 });
    const cwCwBurst = lumaSeriesStats((await captureBurst(page, 8, 90)).map((x) => x.img));
    const shotCw = await saveContactSheet(page, 'verify-shots/mover-ch08-color-wheel.png', 'Mover Ch 8 (U1/8) — Color wheel (macros, split, CCW/stop/CW)', cwCaps, { cols: 4 });
    const cwColorsOk = cwChecks.every((c) => c.ok);
    const cwSpinOk = cwCcwBurst.maxFrameToFrameDiff > 0.2 && cwCwBurst.maxFrameToFrameDiff > 0.2 && cwStopBurst.maxFrameToFrameDiff < 0.25;
    recordCh('mover', 8, {
      status: cwColorsOk && splitDiffW > 0.1 && splitDiffR > 0.1 && cwSpinOk ? 'PASS' : 'FAIL',
      seen: `colors=${cwChecks.filter((c) => c.ok).length}/${cwChecks.length} (${cwChecks.filter((c) => !c.ok).map((c) => `${c.label}:${c.col}`).join(', ') || 'all match'}); splitDiff(W=${splitDiffW.toFixed(2)},R=${splitDiffR.toFixed(2)}); spinCCW=${cwCcwBurst.maxFrameToFrameDiff.toFixed(2)}, stop=${cwStopBurst.maxFrameToFrameDiff.toFixed(2)}, spinCW=${cwCwBurst.maxFrameToFrameDiff.toFixed(2)}`,
      shot: shotCw,
    });

    // Aim spot squarely at the floor/garage door for crisp gobo, focus, and prism verification!
    const goboBase = { ...spotBase, 1: 128, 3: 108, 8: 0, 12: 128 };

    // Ch 9: Static gobo (0 open, 8-77 gobos 1..8, 78-147 shake, 148-199 CW, 200-203 stop, 204-255 CCW)
    await sendU1({ ...goboBase, 9: 0 }, { settleMs: 250 });
    const sg0 = await captureCanvas(page);
    await sendU1({ ...goboBase, 9: 11 }, { settleMs: 250 });
    const sg1 = await captureCanvas(page);
    await sendU1({ ...goboBase, 9: 27 }, { settleMs: 250 });
    const sg3 = await captureCanvas(page);
    await sendU1({ ...goboBase, 9: 68 }, { settleMs: 250 });
    const sg8 = await captureCanvas(page);
    await sendU1({ ...goboBase, 9: 82 }, { settleMs: 120 });
    const sgShake = lumaSeriesStats((await captureBurst(page, 8, 70)).map((x) => x.img));
    await sendU1({ ...goboBase, 9: 165 }, { settleMs: 120 });
    const sgCw = lumaSeriesStats((await captureBurst(page, 8, 80)).map((x) => x.img));
    await sendU1({ ...goboBase, 9: 201 }, { settleMs: 200 });
    const sgStop = lumaSeriesStats((await captureBurst(page, 5, 70)).map((x) => x.img));
    await sendU1({ ...goboBase, 9: 240 }, { settleMs: 120 });
    const sgCcw = lumaSeriesStats((await captureBurst(page, 8, 80)).map((x) => x.img));
    const dSg01 = diffImages(sg0.img, sg1.img).meanAbsDiff;
    const dSg13 = diffImages(sg1.img, sg3.img).meanAbsDiff;
    const dSg38 = diffImages(sg3.img, sg8.img).meanAbsDiff;
    const shotSg = await saveContactSheet(page, 'verify-shots/mover-ch09-static-gobo.png', 'Mover Ch 9 (U1/9) — Static gobo (open, gobos 1/3/8, shake, spin)', [
      { label: '0 Open', buf: sg0.buf },
      { label: '11 Gobo 1', buf: sg1.buf },
      { label: '27 Gobo 3', buf: sg3.buf },
      { label: '68 Gobo 8', buf: sg8.buf },
    ]);
    const sgPass = dSg01 > 0.1 && dSg13 > 0.05 && dSg38 > 0.05 && sgShake.maxFrameToFrameDiff > 0.03 && sgCw.maxFrameToFrameDiff > 0.03 && sgCcw.maxFrameToFrameDiff > 0.03 && sgStop.maxFrameToFrameDiff < 0.2;
    recordCh('mover', 9, {
      status: sgPass ? 'PASS' : 'FAIL',
      seen: `diffs 0/1=${dSg01.toFixed(2)}, 1/3=${dSg13.toFixed(2)}, 3/8=${dSg38.toFixed(2)}; shake=${sgShake.maxFrameToFrameDiff.toFixed(2)}, CW=${sgCw.maxFrameToFrameDiff.toFixed(2)}, stop=${sgStop.maxFrameToFrameDiff.toFixed(2)}, CCW=${sgCcw.maxFrameToFrameDiff.toFixed(2)}`,
      shot: shotSg,
    });

    // Ch 10: Gobo wheel (rotating gobo wheel: 0 open, 8-77 gobos 1..7, 78-147 shake, 148-199 CW, 200-203 stop, 204-255 CCW)
    await sendU1({ ...goboBase, 10: 0 }, { settleMs: 250 });
    const gw0 = await captureCanvas(page);
    await sendU1({ ...goboBase, 10: 12 }, { settleMs: 250 });
    const gw1 = await captureCanvas(page);
    await sendU1({ ...goboBase, 10: 32 }, { settleMs: 250 });
    const gw3 = await captureCanvas(page);
    await sendU1({ ...goboBase, 10: 72 }, { settleMs: 250 });
    const gw7 = await captureCanvas(page);
    await sendU1({ ...goboBase, 10: 82 }, { settleMs: 120 });
    const gwShake = lumaSeriesStats((await captureBurst(page, 8, 70)).map((x) => x.img));
    await sendU1({ ...goboBase, 10: 165 }, { settleMs: 120 });
    const gwCw = lumaSeriesStats((await captureBurst(page, 8, 80)).map((x) => x.img));
    await sendU1({ ...goboBase, 10: 201 }, { settleMs: 200 });
    const gwStop = lumaSeriesStats((await captureBurst(page, 5, 70)).map((x) => x.img));
    await sendU1({ ...goboBase, 10: 240 }, { settleMs: 120 });
    const gwCcw = lumaSeriesStats((await captureBurst(page, 8, 80)).map((x) => x.img));
    const dGw01 = diffImages(gw0.img, gw1.img).meanAbsDiff;
    const dGw13 = diffImages(gw1.img, gw3.img).meanAbsDiff;
    const dGw37 = diffImages(gw3.img, gw7.img).meanAbsDiff;
    const shotGw = await saveContactSheet(page, 'verify-shots/mover-ch10-gobo-wheel.png', 'Mover Ch 10 (U1/10) — Gobo wheel (open, gobos 1/3/7, shake, spin)', [
      { label: '0 Open', buf: gw0.buf },
      { label: '12 Gobo 1', buf: gw1.buf },
      { label: '32 Gobo 3', buf: gw3.buf },
      { label: '72 Gobo 7', buf: gw7.buf },
    ]);
    const gwPass = dGw01 > 0.1 && dGw13 > 0.05 && dGw37 > 0.05 && gwShake.maxFrameToFrameDiff > 0.03 && gwCw.maxFrameToFrameDiff > 0.03 && gwCcw.maxFrameToFrameDiff > 0.03 && gwStop.maxFrameToFrameDiff < 0.2;
    recordCh('mover', 10, {
      status: gwPass ? 'PASS' : 'FAIL',
      seen: `diffs 0/1=${dGw01.toFixed(2)}, 1/3=${dGw13.toFixed(2)}, 3/7=${dGw37.toFixed(2)}; shake=${gwShake.maxFrameToFrameDiff.toFixed(2)}, CW=${gwCw.maxFrameToFrameDiff.toFixed(2)}, stop=${gwStop.maxFrameToFrameDiff.toFixed(2)}, CCW=${gwCcw.maxFrameToFrameDiff.toFixed(2)}`,
      shot: shotGw,
    });

    // Ch 11: Gobo rotation (ActsOn=9 -> Gobo wheel Ch 10 ONLY! 0-7 stop, 8-129 CW, 130-133 stop, 134-255 CCW)
    await sendU1({ ...goboBase, 10: 32, 11: 0 }, { settleMs: 220 });
    const grStop0 = lumaSeriesStats((await captureBurst(page, 5, 70)).map((x) => x.img));
    await sendU1({ ...goboBase, 10: 32, 11: 95 }, { settleMs: 100 });
    const grCwFrames = await captureBurst(page, 8, 80);
    const grCw = lumaSeriesStats(grCwFrames.map((x) => x.img));
    await sendU1({ ...goboBase, 10: 32, 11: 131 }, { settleMs: 220 });
    const grStop131 = lumaSeriesStats((await captureBurst(page, 5, 70)).map((x) => x.img));
    await sendU1({ ...goboBase, 10: 32, 11: 150 }, { settleMs: 100 });
    const grCcwFrames = await captureBurst(page, 8, 80);
    const grCcw = lumaSeriesStats(grCcwFrames.map((x) => x.img));
    // ActsOn isolation check: Ch 11 must NOT rotate Ch 9 Static gobo!
    await sendU1({ ...goboBase, 9: 27, 10: 0, 11: 95 }, { settleMs: 220 });
    const grStaticIso = lumaSeriesStats((await captureBurst(page, 5, 80)).map((x) => x.img));
    const shotGr = await saveContactSheet(page, 'verify-shots/mover-ch11-gobo-rotation.png', 'Mover Ch 11 (U1/11) — Gobo rotation (ActsOn Ch 10 only)', [
      { label: 'Ch10=32 CW 95 t=0', buf: grCwFrames[0].buf },
      { label: 'Ch10=32 CW 95 t=320ms', buf: grCwFrames[4].buf },
      { label: 'Ch10=32 CCW 150 t=0', buf: grCcwFrames[0].buf },
      { label: 'Ch10=32 CCW 150 t=320ms', buf: grCcwFrames[4].buf },
    ]);
    const grPass =
      grStop0.maxFrameToFrameDiff < 0.15 &&
      grStop131.maxFrameToFrameDiff < 0.15 &&
      grCw.maxFrameToFrameDiff > 0.04 &&
      grCcw.maxFrameToFrameDiff > 0.04 &&
      grStaticIso.maxFrameToFrameDiff < grCw.maxFrameToFrameDiff * 0.5;
    recordCh('mover', 11, {
      status: grPass ? 'PASS' : 'FAIL',
      seen: `stop0=${grStop0.maxFrameToFrameDiff.toFixed(3)}, CW95=${grCw.maxFrameToFrameDiff.toFixed(3)}, stop131=${grStop131.maxFrameToFrameDiff.toFixed(3)}, CCW150=${grCcw.maxFrameToFrameDiff.toFixed(3)}, staticCh9Iso=${grStaticIso.maxFrameToFrameDiff.toFixed(3)}`,
      shot: shotGr,
    });

    // Ch 12: Focus (BeamFocusNearFar: 0, 128, 255 with crisp gobo projected)
    await sendU1({ ...goboBase, 10: 32, 11: 0, 12: 0 }, { settleMs: 250 });
    const foc0 = await captureCanvas(page);
    await sendU1({ ...goboBase, 10: 32, 11: 0, 12: 128 }, { settleMs: 250 });
    const foc128 = await captureCanvas(page);
    await sendU1({ ...goboBase, 10: 32, 11: 0, 12: 255 }, { settleMs: 250 });
    const foc255 = await captureCanvas(page);
    const dFoc01 = diffImages(foc0.img, foc128.img, { threshold: 3 });
    const dFoc12 = diffImages(foc128.img, foc255.img, { threshold: 3 });
    const dFoc02 = diffImages(foc0.img, foc255.img, { threshold: 3 });
    const shotFoc = await saveContactSheet(page, 'verify-shots/mover-ch12-focus.png', 'Mover Ch 12 (U1/12) — Focus (Near -> Far)', [
      { label: 'Focus = 0', buf: foc0.buf },
      { label: 'Focus = 128', buf: foc128.buf },
      { label: 'Focus = 255', buf: foc255.buf },
    ]);
    const focPass = dFoc02.changedPixels > 30 && (dFoc01.changedPixels > 10 || dFoc12.changedPixels > 10);
    recordCh('mover', 12, {
      status: focPass ? 'PASS' : 'FAIL',
      seen: `0->128 changedPx=${dFoc01.changedPixels} (diff=${dFoc01.meanAbsDiff.toFixed(3)}), 128->255 changedPx=${dFoc12.changedPixels} (diff=${dFoc12.meanAbsDiff.toFixed(3)}), 0->255 changedPx=${dFoc02.changedPixels}`,
      shot: shotFoc,
    });

    // Ch 13: Prism (0-7 open, 8-130 static prism, 131-255 CW rotation)
    await sendU1({ ...goboBase, 10: 12, 12: 128, 13: 0 }, { settleMs: 250 });
    const pr0 = await captureCanvas(page);
    await sendU1({ ...goboBase, 10: 12, 12: 128, 13: 60 }, { settleMs: 250 });
    const prStaticFrames = await captureBurst(page, 5, 70);
    const prStatic = lumaSeriesStats(prStaticFrames.map((x) => x.img));
    await sendU1({ ...goboBase, 10: 12, 12: 128, 13: 210 }, { settleMs: 120 });
    const prRotFrames = await captureBurst(page, 8, 80);
    const prRot = lumaSeriesStats(prRotFrames.map((x) => x.img));
    const dPrOpenStatic = diffImages(pr0.img, prStaticFrames[0].img).meanAbsDiff;
    const shotPr = await saveContactSheet(page, 'verify-shots/mover-ch13-prism.png', 'Mover Ch 13 (U1/13) — Prism (open, static facet split, CW rotation)', [
      { label: '0 Open', buf: pr0.buf },
      { label: '60 Prism static', buf: prStaticFrames[0].buf },
      { label: '210 Prism rot t=0', buf: prRotFrames[0].buf },
      { label: '210 Prism rot t=320ms', buf: prRotFrames[4].buf },
    ]);
    const prPass = dPrOpenStatic > 0.15 && prStatic.maxFrameToFrameDiff < 0.15 && prRot.maxFrameToFrameDiff > 0.05;
    recordCh('mover', 13, {
      status: prPass ? 'PASS' : 'FAIL',
      seen: `open->prism diff=${dPrOpenStatic.toFixed(2)}, staticDrift=${prStatic.maxFrameToFrameDiff.toFixed(3)}, rot210Motion=${prRot.maxFrameToFrameDiff.toFixed(3)}`,
      shot: shotPr,
    });

    // Ch 14: Wash: Dimmer (0, 128, 255 with Wash RGBW=255, Spot=0)
    await sendU1({ ...washBase, 14: 0, 16: 255, 17: 255, 18: 255, 19: 255 }, { settleMs: 250 });
    const wd0 = await captureCanvas(page);
    await sendU1({ ...washBase, 14: 128, 16: 255, 17: 255, 18: 255, 19: 255 }, { settleMs: 250 });
    const wd128 = await captureCanvas(page);
    await sendU1({ ...washBase, 14: 255, 16: 255, 17: 255, 18: 255, 19: 255 }, { settleMs: 250 });
    const wd255 = await captureCanvas(page);
    const wl0 = imageStats(wd0.img).meanLuma;
    const wl128 = imageStats(wd128.img).meanLuma;
    const wl255 = imageStats(wd255.img).meanLuma;
    const shotWd = await saveContactSheet(page, 'verify-shots/mover-ch14-wash-dimmer.png', 'Mover Ch 14 (U1/14) — Wash: Dimmer', [
      { label: `Wash Dim=0 (luma ${wl0.toFixed(1)})`, buf: wd0.buf },
      { label: `Wash Dim=128 (luma ${wl128.toFixed(1)})`, buf: wd128.buf },
      { label: `Wash Dim=255 (luma ${wl255.toFixed(1)})`, buf: wd255.buf },
    ]);
    recordCh('mover', 14, {
      status: wl0 < wl128 && wl128 < wl255 && diffImages(wd0.img, wd255.img).changedPixels > 200 ? 'PASS' : 'FAIL',
      seen: `luma 0=${wl0.toFixed(2)} < 128=${wl128.toFixed(2)} < 255=${wl255.toFixed(2)}`,
      shot: shotWd,
    });

    // Ch 15: Wash: Stroboscope (0-9 open, 10-250 slow->fast, 251-255 open) — 60fps rAF optical sampling
    const washLit = { ...washBase, 14: 255, 19: 255 };
    await sendU1({ ...washLit, 15: 0 }, { settleMs: 180 });
    const wRaf0 = await sampleRafLuma(page, 600);
    await sendU1({ ...washLit, 15: 35 }, { settleMs: 100 });
    const wRafSlow = await sampleRafLuma(page, 1200);
    const wStrobeSlowF = await captureBurst(page, 10, 55);
    const wStrobeSlow = lumaSeriesStats(wStrobeSlowF.map((x) => x.img));
    await sendU1({ ...washLit, 15: 230 }, { settleMs: 100 });
    const wRafFast = await sampleRafLuma(page, 1200);
    const wStrobeFastF = await captureBurst(page, 8, 30);
    const wStrobeFast = lumaSeriesStats(wStrobeFastF.map((x) => x.img));
    await sendU1({ ...washLit, 15: 255 }, { settleMs: 180 });
    const wRaf255 = await sampleRafLuma(page, 600);
    const wOpen255Cap = await captureCanvas(page);
    const wsMin = wStrobeSlow.lumas.indexOf(Math.min(...wStrobeSlow.lumas));
    const wsMax = wStrobeSlow.lumas.indexOf(Math.max(...wStrobeSlow.lumas));
    const wfMin = wStrobeFast.lumas.indexOf(Math.min(...wStrobeFast.lumas));
    const wfMax = wStrobeFast.lumas.indexOf(Math.max(...wStrobeFast.lumas));
    const shotWStrobe = await saveContactSheet(page, 'verify-shots/mover-ch15-wash-stroboscope.png', 'Mover Ch 15 (U1/15) — Wash: Stroboscope (60fps rAF optical rate)', [
      { label: `Open=0 (${wRaf0.mean.toFixed(1)}, range ${wRaf0.range.toFixed(2)})`, buf: wd255.buf },
      { label: `Slow=35 dark (${wRafSlow.measuredHz} Hz)`, buf: wStrobeSlowF[wsMin].buf },
      { label: `Slow=35 flash (${wRafSlow.edges} edges)`, buf: wStrobeSlowF[wsMax].buf },
      { label: `Fast=230 dark (${wRafFast.measuredHz} Hz)`, buf: wStrobeFastF[wfMin].buf },
      { label: `Fast=230 flash (${wRafFast.edges} edges)`, buf: wStrobeFastF[wfMax].buf },
      { label: `Open=255 (${wRaf255.mean.toFixed(1)}, range ${wRaf255.range.toFixed(2)})`, buf: wOpen255Cap.buf },
    ], { cols: 3 });
    const wStrobePass =
      wRaf0.range < 0.8 &&
      wRaf255.range < 0.8 &&
      wRaf255.mean > wl0 + 0.3 &&
      wRafSlow.range > 0.3 &&
      wRafFast.range > 0.3 &&
      wRafFast.edges > wRafSlow.edges * 3;
    recordCh('mover', 15, {
      status: wStrobePass ? 'PASS' : 'FAIL',
      seen: `60fps rAF: open0 range=${wRaf0.range.toFixed(2)}, slow35=${wRafSlow.measuredHz}Hz (${wRafSlow.edges} edges), fast230=${wRafFast.measuredHz}Hz (${wRafFast.edges} edges), open255 range=${wRaf255.range.toFixed(2)}`,
      shot: shotWStrobe,
    });

    // Ch 16-19: Wash Red, Green, Blue, White
    for (const [chNum, colorKey, label] of [
      [16, 'red', 'Red'],
      [17, 'green', 'Green'],
      [18, 'blue', 'Blue'],
      [19, 'white', 'White'],
    ]) {
      await sendU1({ ...washBase, [chNum]: 128 }, { settleMs: 220 });
      const capMid = await captureCanvas(page);
      await sendU1({ ...washBase, [chNum]: 255 }, { settleMs: 220 });
      const capFull = await captureCanvas(page);
      const dFull = diffImages(wd0.img, capFull.img);
      const lMid = imageStats(capMid.img).meanLuma;
      const lFull = imageStats(capFull.img).meanLuma;
      const colOk = checkColorDominance(colorKey, dFull.addedColorRatio);
      const shot = await saveContactSheet(page, `verify-shots/mover-ch${String(chNum).padStart(2, '0')}-${slug(label)}.png`, `Mover Ch ${chNum} (U1/${chNum}) — Wash ${label}`, [
        { label: `${label}=0`, buf: wd0.buf },
        { label: `${label}=128`, buf: capMid.buf },
        { label: `${label}=255 (${fmtColor(dFull.addedColorRatio)})`, buf: capFull.buf },
      ]);
      recordCh('mover', chNum, {
        status: colOk && lFull > lMid && dFull.changedPixels > 150 ? 'PASS' : 'FAIL',
        seen: `luma 0=${wl0.toFixed(2)} -> 128=${lMid.toFixed(2)} -> 255=${lFull.toFixed(2)}, added ${fmtColor(dFull.addedColorRatio)}, changedPx=${dFull.changedPixels}`,
        shot,
      });
    }

    // Ch 20: Colour temperature (0, 128, 255 with Wash Dimmer=255 + White=255)
    await sendU1({ ...washBase, 19: 255, 20: 0 }, { settleMs: 240 });
    const ct0 = await captureCanvas(page);
    await sendU1({ ...washBase, 19: 255, 20: 128 }, { settleMs: 240 });
    const ct128 = await captureCanvas(page);
    await sendU1({ ...washBase, 19: 255, 20: 255 }, { settleMs: 240 });
    const ct255 = await captureCanvas(page);
    const dCt0 = diffImages(wd0.img, ct0.img).addedColorRatio;
    const dCt255 = diffImages(wd0.img, ct255.img).addedColorRatio;
    const dCtShift = diffImages(ct0.img, ct255.img, { threshold: 3 });
    const rb0 = dCt0.b > 0 ? dCt0.r / dCt0.b : 0;
    const rb255 = dCt255.b > 0 ? dCt255.r / dCt255.b : 0;
    const shotCt = await saveContactSheet(page, 'verify-shots/mover-ch20-colour-temperature.png', 'Mover Ch 20 (U1/20) — Colour temperature', [
      { label: `CTO=0 (${fmtColor(dCt0)})`, buf: ct0.buf },
      { label: 'CTO=128', buf: ct128.buf },
      { label: `CTO=255 (${fmtColor(dCt255)})`, buf: ct255.buf },
    ]);
    const ctPass = dCtShift.changedPixels > 80 && Math.abs(rb0 - rb255) > 0.08;
    recordCh('mover', 20, {
      status: ctPass ? 'PASS' : 'FAIL',
      seen: `R/B ratio 0=${rb0.toFixed(2)} -> 255=${rb255.toFixed(2)}, changedPx=${dCtShift.changedPixels}, meanDiff=${dCtShift.meanAbsDiff.toFixed(2)}`,
      shot: shotCt,
    });

    // Ch 21: Color macro (0-10 off, 11-20 Red, 21-30 Green, 31-40 Blue, 81-90 R+G, 151-200 change, 201-255 transition)
    await sendU1({ ...washBase, 21: 0 }, { settleMs: 200 });
    const cm0 = await captureCanvas(page);
    await sendU1({ ...washBase, 21: 15 }, { settleMs: 220 });
    const cmRed = await captureCanvas(page);
    await sendU1({ ...washBase, 21: 25 }, { settleMs: 220 });
    const cmGreen = await captureCanvas(page);
    await sendU1({ ...washBase, 21: 35 }, { settleMs: 220 });
    const cmBlue = await captureCanvas(page);
    await sendU1({ ...washBase, 21: 175 }, { settleMs: 120 });
    const cmChgBurst = lumaSeriesStats((await captureBurst(page, 8, 90)).map((x) => x.img));
    await sendU1({ ...washBase, 21: 230 }, { settleMs: 120 });
    const cmTransBurst = lumaSeriesStats((await captureBurst(page, 8, 90)).map((x) => x.img));
    const cmROk = checkColorDominance('red', diffImages(cm0.img, cmRed.img).addedColorRatio);
    const cmGOk = checkColorDominance('green', diffImages(cm0.img, cmGreen.img).addedColorRatio);
    const cmBOk = checkColorDominance('blue', diffImages(cm0.img, cmBlue.img).addedColorRatio);
    const shotCm = await saveContactSheet(page, 'verify-shots/mover-ch21-color-macro.png', 'Mover Ch 21 (U1/21) — Color macro', [
      { label: '0 No function', buf: cm0.buf },
      { label: '15 Red', buf: cmRed.buf },
      { label: '25 Green', buf: cmGreen.buf },
      { label: '35 Blue', buf: cmBlue.buf },
    ]);
    recordCh('mover', 21, {
      status: cmROk && cmGOk && cmBOk && cmChgBurst.maxFrameToFrameDiff > 0.1 && cmTransBurst.maxFrameToFrameDiff > 0.1 ? 'PASS' : 'FAIL',
      seen: `R=${cmROk} G=${cmGOk} B=${cmBOk}, change175=${cmChgBurst.maxFrameToFrameDiff.toFixed(2)}, transition230=${cmTransBurst.maxFrameToFrameDiff.toFixed(2)}`,
      shot: shotCm,
    });

    // Ch 22: Colour Sequences (0-24 off, 25-200 seq 1..7, 201-255 sound)
    await sendU1({ ...spotBase, 14: 255, 22: 0 }, { settleMs: 220 });
    const cs0 = await captureCanvas(page);
    await sendU1({ ...spotBase, 14: 255, 22: 38 }, { settleMs: 120 });
    const cs1F = await captureBurst(page, 8, 100);
    const cs1 = lumaSeriesStats(cs1F.map((x) => x.img));
    await sendU1({ ...spotBase, 14: 255, 22: 165 }, { settleMs: 120 });
    const cs6F = await captureBurst(page, 8, 100);
    const cs6 = lumaSeriesStats(cs6F.map((x) => x.img));
    const shotCs = await saveContactSheet(page, 'verify-shots/mover-ch22-colour-sequences.png', 'Mover Ch 22 (U1/22) — Colour Sequences', [
      { label: '0 No function', buf: cs0.buf },
      { label: '38 Seq 1 t=0', buf: cs1F[0].buf },
      { label: '38 Seq 1 t=400ms', buf: cs1F[4].buf },
      { label: '165 Seq 6 t=400ms', buf: cs6F[4].buf },
    ]);
    const csPass = cs1.maxFrameToFrameDiff > 0.08 && cs6.maxFrameToFrameDiff > 0.08;
    recordCh('mover', 22, {
      status: csPass ? 'PASS' : 'FAIL',
      seen: `Seq1(38) motion=${cs1.maxFrameToFrameDiff.toFixed(2)}, Seq6(165) motion=${cs6.maxFrameToFrameDiff.toFixed(2)}`,
      shot: shotCs,
    });

    // Ch 23: Automatic Shows & Reset (0-10 off, 11-90 shows 1..8, 91-230 sound, 231-240 reset after 3s)
    await sendU1({ ...spotBase, 14: 255, 23: 0 }, { settleMs: 300 });
    const as0 = await captureCanvas(page);
    await sendU1({ ...spotBase, 14: 255, 23: 15 }, { settleMs: 120 });
    const as1F = await captureBurst(page, 8, 110);
    const as1 = lumaSeriesStats(as1F.map((x) => x.img));
    await sendU1({ ...spotBase, 14: 255, 23: 55 }, { settleMs: 120 });
    const as5F = await captureBurst(page, 8, 110);
    const as5 = lumaSeriesStats(as5F.map((x) => x.img));
    // Test Reset band (235 held > 3.1s after offset Pan=200)
    await sendU1({ ...spotBase, 1: 200, 3: 170, 23: 235 }, { settleMs: 250 });
    const asResetPre = await captureCanvas(page);
    await sleep(3200);
    const asResetPost = await captureCanvas(page);
    const dReset = diffImages(asResetPre.img, asResetPost.img).meanAbsDiff;
    const shotAs = await saveContactSheet(page, 'verify-shots/mover-ch23-automatic-shows-reset.png', 'Mover Ch 23 (U1/23) — Automatic Shows & Reset', [
      { label: '0 No function', buf: as0.buf },
      { label: '15 Auto Show 1', buf: as1F[4].buf },
      { label: '55 Auto Show 5', buf: as5F[4].buf },
      { label: `235 Reset @3.4s (delta=${dReset.toFixed(2)})`, buf: asResetPost.buf },
    ]);
    const asPass = as1.maxFrameToFrameDiff > 0.15 && as5.maxFrameToFrameDiff > 0.15 && dReset > 0.2;
    recordCh('mover', 23, {
      status: asPass ? 'PASS' : 'FAIL',
      seen: `Show1(15) motion=${as1.maxFrameToFrameDiff.toFixed(2)}, Show5(55) motion=${as5.maxFrameToFrameDiff.toFixed(2)}, Reset(235 @3.4s) delta=${dReset.toFixed(2)}`,
      shot: shotAs,
    });
  }

  // =========================================================================
  // SECTION 3C: UV WASH (Cameo Thunderwash 600 UV, U1/27-30)
  // =========================================================================
  if (shouldRun('uv')) {
    await dmx.clearAll(SOURCE);
    await chargeHaze();
    await setCamera(page, 'audience');
    const uvBase = { 25: 180, 26: 180 };

    // Ch 1 (U1/27): Dimmer
    await sendU1({ ...uvBase, 27: 0 }, { settleMs: 250 });
    const uv0 = await captureCanvas(page);
    await sendU1({ ...uvBase, 27: 128 }, { settleMs: 250 });
    const uv128 = await captureCanvas(page);
    await sendU1({ ...uvBase, 27: 255 }, { settleMs: 250 });
    const uv255 = await captureCanvas(page);
    const uvl0 = imageStats(uv0.img).meanLuma;
    const uvl128 = imageStats(uv128.img).meanLuma;
    const uvl255 = imageStats(uv255.img).meanLuma;
    const dUv = diffImages(uv0.img, uv255.img);
    const shotUvDim = await saveContactSheet(page, 'verify-shots/uv-ch01-dimmer.png', 'UV wash Ch 1 (U1/27) — Dimmer (UV 75 deg)', [
      { label: `Dim=0 (${uvl0.toFixed(1)})`, buf: uv0.buf },
      { label: `Dim=128 (${uvl128.toFixed(1)})`, buf: uv128.buf },
      { label: `Dim=255 (${fmtColor(dUv.addedColorRatio)})`, buf: uv255.buf },
    ]);
    const uvDimPass = uvl0 < uvl128 && uvl128 < uvl255 && isUvDominant(dUv.addedColorRatio) && dUv.changedPixels > 200;
    recordCh('uv-wash', 1, {
      status: uvDimPass ? 'PASS' : 'FAIL',
      seen: `luma 0=${uvl0.toFixed(2)} < 128=${uvl128.toFixed(2)} < 255=${uvl255.toFixed(2)}, added ${fmtColor(dUv.addedColorRatio)}`,
      shot: shotUvDim,
    });

    // Ch 2 (U1/28): Strobe (slow -> fast; Dur=4 ~9ms separates fast ~25.8Hz pulses; Dur=128 ~255ms overlaps continuously)
    await sendU1({ ...uvBase, 27: 255, 28: 0, 29: 4 }, { settleMs: 180 });
    const uvRaf0 = await sampleRafLuma(page, 600);
    await sendU1({ ...uvBase, 27: 255, 28: 35, 29: 4 }, { settleMs: 100 });
    const uvRafSlow = await sampleRafLuma(page, 1200);
    const uvStSlowF = await captureBurst(page, 10, 55);
    const uvStSlow = lumaSeriesStats(uvStSlowF.map((x) => x.img));
    await sendU1({ ...uvBase, 27: 255, 28: 220, 29: 4 }, { settleMs: 100 });
    const uvRafFast = await sampleRafLuma(page, 1200);
    const uvStFastF = await captureBurst(page, 6, 30);
    await sendU1({ ...uvBase, 27: 255, 28: 220, 29: 128 }, { settleMs: 120 });
    const uvRafOverlap = await sampleRafLuma(page, 600);
    const uMin = uvStSlow.lumas.indexOf(Math.min(...uvStSlow.lumas));
    const uMax = uvStSlow.lumas.indexOf(Math.max(...uvStSlow.lumas));
    const shotUvSt = await saveContactSheet(page, 'verify-shots/uv-ch02-strobe.png', 'UV wash Ch 2 (U1/28) — Strobe (60fps rAF optical rate, Dur=4)', [
      { label: `Strobe=0 steady (${uvRaf0.mean.toFixed(1)})`, buf: uv255.buf },
      { label: `Strobe=35 dark (${uvRafSlow.measuredHz} Hz)`, buf: uvStSlowF[uMin].buf },
      { label: `Strobe=35 flash (${uvRafSlow.edges} edges)`, buf: uvStSlowF[uMax].buf },
      { label: `Strobe=220 Dur=4 (${uvRafFast.measuredHz} Hz, ${uvRafFast.edges} edges)`, buf: uvStFastF[0].buf },
    ]);
    const uvStPass =
      uvRaf0.range < 0.8 &&
      uvRafSlow.range > 0.15 &&
      uvRafFast.range > 0.15 &&
      uvRafFast.edges > uvRafSlow.edges * 3 &&
      uvRafOverlap.range < 0.3;
    recordCh('uv-wash', 2, {
      status: uvStPass ? 'PASS' : 'FAIL',
      seen: `60fps rAF: open0 range=${uvRaf0.range.toFixed(2)}, slow35=${uvRafSlow.measuredHz}Hz (${uvRafSlow.edges} edges), fast220(Dur=4)=${uvRafFast.measuredHz}Hz (${uvRafFast.edges} edges), overlap(220,Dur=128) range=${uvRafOverlap.range.toFixed(2)}`,
      shot: shotUvSt,
    });

    // Ch 3 (U1/29): Duration (1ms..510ms flash pulse width during strobe)
    await sendU1({ ...uvBase, 27: 255, 28: 35, 29: 5 }, { settleMs: 120 });
    const durShortF = await captureBurst(page, 18, 45);
    const durShort = lumaSeriesStats(durShortF.map((x) => x.img));
    await sendU1({ ...uvBase, 27: 255, 28: 35, 29: 255 }, { settleMs: 120 });
    const durLongF = await captureBurst(page, 18, 45);
    const durLong = lumaSeriesStats(durLongF.map((x) => x.img));
    const litThresh = (uvl0 + uvl255) / 2;
    const shortLitCount = durShort.lumas.filter((l) => l >= litThresh).length;
    const longLitCount = durLong.lumas.filter((l) => l >= litThresh).length;
    const shotUvDur = await saveContactSheet(page, 'verify-shots/uv-ch03-duration.png', 'UV wash Ch 3 (U1/29) — Flash duration (1ms to 510ms)', [
      { label: `Dur=5 mean=${durShort.meanLuma.toFixed(1)} (${shortLitCount}/18 lit)`, buf: durShortF[0].buf },
      { label: `Dur=5 sample 2`, buf: durShortF[5].buf },
      { label: `Dur=255 mean=${durLong.meanLuma.toFixed(1)} (${longLitCount}/18 lit)`, buf: durLongF[0].buf },
      { label: `Dur=255 sample 2`, buf: durLongF[5].buf },
    ]);
    const durPass = durLong.meanLuma > durShort.meanLuma + 0.15 || longLitCount > shortLitCount;
    recordCh('uv-wash', 3, {
      status: durPass ? 'PASS' : 'FAIL',
      seen: `Dur=5 meanLuma=${durShort.meanLuma.toFixed(2)} (${shortLitCount}/18 lit) vs Dur=255 meanLuma=${durLong.meanLuma.toFixed(2)} (${longLitCount}/18 lit)`,
      shot: shotUvDur,
    });

    // Ch 4 (U1/30): Sound (0-5 OFF, 6-255 ON with synthetic 2 Hz beat WAV mic input!)
    const micStatus = await setMicEnabled(page, true);
    await sendU1({ ...uvBase, 27: 255, 28: 0, 30: 0 }, { settleMs: 220 });
    const sndOff = await captureCanvas(page);
    const sndOffRaf = await sampleRafLuma(page, 900);
    await sendU1({ ...uvBase, 27: 255, 28: 0, 30: 220 }, { settleMs: 220 });
    const sndOnRaf = await sampleRafLuma(page, 1600);
    const sndOnF = await captureBurst(page, 10, 65);
    const sndOn = lumaSeriesStats(sndOnF.map((x) => x.img));
    const dSndOffOn = Math.max(...sndOnF.map((f) => diffImages(sndOff.img, f.img).meanAbsDiff));
    await focusFixture(page, 'thunder');
    await sleep(220);
    const telUvSnd = await getTelemetry(page);
    await setCamera(page, 'audience');
    const shotUvSnd = await saveContactSheet(page, 'verify-shots/uv-ch04-sound.png', 'UV wash Ch 4 (U1/30) — Sound control (2 Hz beat mic)', [
      { label: `Sound=0 OFF (range ${sndOffRaf.range.toFixed(2)})`, buf: sndOff.buf },
      { label: `Sound=220 t=0 (${sndOnRaf.edges} edges, ${sndOnRaf.measuredHz}Hz)`, buf: sndOnF[0].buf },
      { label: `Sound=220 t=260ms`, buf: sndOnF[4].buf },
      { label: `Sound=220 t=520ms`, buf: sndOnF[8].buf },
    ]);
    const uvSndPass =
      micStatus.pressed === 'true' &&
      sndOffRaf.range < 0.15 &&
      (sndOnRaf.edges >= 2 || sndOnRaf.range > 0.15 || dSndOffOn > 0.15);
    recordCh('uv-wash', 4, {
      status: uvSndPass ? 'PASS' : 'FAIL',
      seen: `mic=${micStatus.pressed}; Sound=0 range=${sndOffRaf.range.toFixed(2)} vs Sound=220 range=${sndOnRaf.range.toFixed(2)} (${sndOnRaf.edges} edges, ${sndOnRaf.measuredHz}Hz), maxDiff=${dSndOffOn.toFixed(2)}; tel="${telUvSnd.replace(/\n/g, ' ')}"`,
      shot: shotUvSnd,
    });
    await setMicEnabled(page, false);
  }

  // =========================================================================
  // SECTION 3D: BALL (Stairville Beam Ball 100 Quad LED, U1/31-79 = 49 channels)
  // =========================================================================
  if (shouldRun('ball')) {
    await dmx.clearAll(SOURCE);
    await chargeHaze();
    await setCamera(page, 'audience');

    // All 10 LEDs white helper (U1/38..77)
    const allBallWhite = {};
    for (let i = 0; i < 10; i++) allBallWhite[38 + i * 4 + 3] = 255;
    const ballBase = { 31: 128, 32: 0, 33: 96, 34: 0, 35: 255, 36: 255, 37: 0, 25: 180, 26: 180, ...allBallWhite };

    // Ch 1 (U1/31): Pan
    await sendU1({ ...ballBase, 31: 64 }, { settleMs: 900 });
    const bpLow = await captureCanvas(page);
    await sendU1({ ...ballBase, 31: 128 }, { settleMs: 900 });
    const bpMid = await captureCanvas(page);
    await sendU1({ ...ballBase, 31: 192 }, { settleMs: 900 });
    const bpHigh = await captureCanvas(page);
    const dBp1 = diffImages(bpLow.img, bpMid.img);
    const dBp2 = diffImages(bpMid.img, bpHigh.img);
    const shotBp = await saveContactSheet(page, 'verify-shots/ball-ch01-pan.png', 'Ball Ch 1 (U1/31) — Pan (540 deg)', [
      { label: 'Pan = 64', buf: bpLow.buf },
      { label: 'Pan = 128', buf: bpMid.buf },
      { label: 'Pan = 192', buf: bpHigh.buf },
    ]);
    recordCh('ball', 1, {
      status: dBp1.meanAbsDiff > 0.5 && dBp2.meanAbsDiff > 0.5 ? 'PASS' : 'FAIL',
      seen: `64->128 diff=${dBp1.meanAbsDiff.toFixed(2)} (${dBp1.changedPixels}px), 128->192 diff=${dBp2.meanAbsDiff.toFixed(2)} (${dBp2.changedPixels}px)`,
      shot: shotBp,
    });

    // Ch 2 (U1/32): Pan Fine
    await sendU1({ ...ballBase, 31: 128, 32: 0 }, { settleMs: 600 });
    const bpf0 = await captureCanvas(page);
    await sendU1({ ...ballBase, 31: 128, 32: 255 }, { settleMs: 600 });
    const bpf255 = await captureCanvas(page);
    const dBpf = diffImages(bpf0.img, bpf255.img, { threshold: 3 });
    const shotBpf = await saveContactSheet(page, 'verify-shots/ball-ch02-pan-fine.png', 'Ball Ch 2 (U1/32) — Pan Fine', [
      { label: 'Pan=128, Pan Fine=0', buf: bpf0.buf },
      { label: 'Pan=128, Pan Fine=255', buf: bpf255.buf },
    ]);
    recordCh('ball', 2, {
      status: dBpf.changedPixels > 10 && dBpf.maxPixelDiff >= 4 ? 'PASS' : 'FAIL',
      seen: `Pan Fine 0 vs 255: meanDiff=${dBpf.meanAbsDiff.toFixed(3)}, changedPx(>3)=${dBpf.changedPixels}, maxDiff=${dBpf.maxPixelDiff.toFixed(1)}`,
      shot: shotBpf,
    });

    // Ch 3 (U1/33): Tilt (0-191 fixed, 192-222 endless CW fast->slow, 223-224 stop, 225-255 endless CCW slow->fast)
    await sendU1({ ...ballBase, 33: 32 }, { settleMs: 900 });
    const btFix1 = await captureCanvas(page);
    await sendU1({ ...ballBase, 33: 96 }, { settleMs: 900 });
    const btFix2 = await captureCanvas(page);
    await sendU1({ ...ballBase, 33: 170 }, { settleMs: 900 });
    const btFix3 = await captureCanvas(page);
    await sendU1({ ...ballBase, 33: 196 }, { settleMs: 120 });
    const btCwFastF = await captureBurst(page, 8, 70);
    const btCwFast = lumaSeriesStats(btCwFastF.map((x) => x.img));
    await sendU1({ ...ballBase, 33: 223 }, { settleMs: 250 });
    const btStop = lumaSeriesStats((await captureBurst(page, 6, 70)).map((x) => x.img));
    await sendU1({ ...ballBase, 33: 252 }, { settleMs: 120 });
    const btCcwFastF = await captureBurst(page, 8, 70);
    const btCcwFast = lumaSeriesStats(btCcwFastF.map((x) => x.img));
    const dBt12 = diffImages(btFix1.img, btFix2.img).meanAbsDiff;
    const dBt23 = diffImages(btFix2.img, btFix3.img).meanAbsDiff;
    const shotBt = await saveContactSheet(page, 'verify-shots/ball-ch03-tilt.png', 'Ball Ch 3 (U1/33) — Tilt (0-191 fixed, 192-222 CW, 223-224 stop, 225-255 CCW)', [
      { label: '32 Fixed', buf: btFix1.buf },
      { label: '96 Fixed', buf: btFix2.buf },
      { label: '170 Fixed', buf: btFix3.buf },
      { label: '196 Endless CW t=0', buf: btCwFastF[0].buf },
      { label: '196 Endless CW t=280ms', buf: btCwFastF[4].buf },
      { label: '252 Endless CCW t=280ms', buf: btCcwFastF[4].buf },
    ], { cols: 3 });
    const btPass = dBt12 > 0.5 && dBt23 > 0.5 && btCwFast.maxFrameToFrameDiff > 0.4 && btStop.maxFrameToFrameDiff < 0.2 && btCcwFast.maxFrameToFrameDiff > 0.4;
    recordCh('ball', 3, {
      status: btPass ? 'PASS' : 'FAIL',
      seen: `fixed diffs 32/96=${dBt12.toFixed(2)}, 96/170=${dBt23.toFixed(2)}; CW196=${btCwFast.maxFrameToFrameDiff.toFixed(2)}, stop223=${btStop.maxFrameToFrameDiff.toFixed(2)}, CCW252=${btCcwFast.maxFrameToFrameDiff.toFixed(2)}`,
      shot: shotBt,
    });

    // Ch 4 (U1/34): Tilt Fine
    await sendU1({ ...ballBase, 33: 96, 34: 0 }, { settleMs: 700 });
    const btf0 = await captureCanvas(page);
    await sendU1({ ...ballBase, 33: 96, 34: 255 }, { settleMs: 600 });
    const btf255 = await captureCanvas(page);
    const dBtf = diffImages(btf0.img, btf255.img, { threshold: 3 });
    const shotBtf = await saveContactSheet(page, 'verify-shots/ball-ch04-tilt-fine.png', 'Ball Ch 4 (U1/34) — Tilt Fine', [
      { label: 'Tilt=96, Tilt Fine=0', buf: btf0.buf },
      { label: 'Tilt=96, Tilt Fine=255', buf: btf255.buf },
    ]);
    recordCh('ball', 4, {
      status: dBtf.changedPixels > 10 && dBtf.maxPixelDiff >= 4 ? 'PASS' : 'FAIL',
      seen: `Tilt Fine 0 vs 255: meanDiff=${dBtf.meanAbsDiff.toFixed(3)}, changedPx(>3)=${dBtf.changedPixels}, maxDiff=${dBtf.maxPixelDiff.toFixed(1)}`,
      shot: shotBtf,
    });

    // Ch 5 (U1/35): Pan/Tilt Speed (SpeedPanTiltSlowFast: 0=SLOW, 255=FAST!)
    await sendU1({ ...ballBase, 31: 48, 35: 255 }, { settleMs: 1100 });
    const bSpdStart = await captureCanvas(page);
    await sendU1({ ...ballBase, 31: 208, 35: 255 }, { settleMs: 1200 });
    const bSpdTarget = await captureCanvas(page);
    // FAST = 255
    await sendU1({ ...ballBase, 31: 48, 35: 255 }, { settleMs: 1100 });
    await dmx.send(1, makeFrame({ ...ballBase, 31: 208, 35: 255 }), SOURCE);
    await sleep(220);
    const bSpdFast220 = await captureCanvas(page);
    // SLOW = 10
    await sendU1({ ...ballBase, 31: 48, 35: 255 }, { settleMs: 1100 });
    await dmx.send(1, makeFrame({ ...ballBase, 31: 208, 35: 10 }), SOURCE);
    await sleep(220);
    const bSpdSlow220 = await captureCanvas(page);
    await sleep(900);
    const bSpdSlow1120 = await captureCanvas(page);

    const bfDist = diffImages(bSpdFast220.img, bSpdTarget.img).meanAbsDiff;
    const bsDist = diffImages(bSpdSlow220.img, bSpdTarget.img).meanAbsDiff;
    const bfMoved = diffImages(bSpdFast220.img, bSpdStart.img).meanAbsDiff;
    const bsMoved = diffImages(bSpdSlow220.img, bSpdStart.img).meanAbsDiff;
    const bsProg = diffImages(bSpdSlow220.img, bSpdSlow1120.img).meanAbsDiff;
    const shotBSpd = await saveContactSheet(page, 'verify-shots/ball-ch05-pan-tilt-speed.png', 'Ball Ch 5 (U1/35) — Pan/Tilt Speed (SlowFast: 0=slow, 255=fast)', [
      { label: 'Start Pan=48', buf: bSpdStart.buf },
      { label: 'Speed=255 (fast) @220ms', buf: bSpdFast220.buf },
      { label: 'Speed=10 (slow) @220ms', buf: bSpdSlow220.buf },
      { label: 'Speed=10 (slow) @1120ms', buf: bSpdSlow1120.buf },
    ]);
    const bSpdPass = bfDist < bsDist && bfMoved > bsMoved && bsProg > 0.15;
    recordCh('ball', 5, {
      status: bSpdPass ? 'PASS' : 'FAIL',
      seen: `@220ms distToTarget: fast(255)=${bfDist.toFixed(2)} vs slow(10)=${bsDist.toFixed(2)}; movedFromStart: fast=${bfMoved.toFixed(2)} vs slow=${bsMoved.toFixed(2)}; slow@1120ms delta=${bsProg.toFixed(2)}`,
      shot: shotBSpd,
    });

    // Ch 6 (U1/36): Master Dimmer
    await sendU1({ ...ballBase, 36: 0 }, { settleMs: 600 });
    const bd0 = await captureCanvas(page);
    await sendU1({ ...ballBase, 36: 128 }, { settleMs: 250 });
    const bd128 = await captureCanvas(page);
    await sendU1({ ...ballBase, 36: 255 }, { settleMs: 250 });
    const bd255 = await captureCanvas(page);
    const bl0 = imageStats(bd0.img).meanLuma;
    const bl128 = imageStats(bd128.img).meanLuma;
    const bl255 = imageStats(bd255.img).meanLuma;
    const shotBd = await saveContactSheet(page, 'verify-shots/ball-ch06-master-dimmer.png', 'Ball Ch 6 (U1/36) — Master Dimmer', [
      { label: `Dim=0 (${bl0.toFixed(1)})`, buf: bd0.buf },
      { label: `Dim=128 (${bl128.toFixed(1)})`, buf: bd128.buf },
      { label: `Dim=255 (${bl255.toFixed(1)})`, buf: bd255.buf },
    ]);
    recordCh('ball', 6, {
      status: bl0 < bl128 && bl128 < bl255 && diffImages(bd0.img, bd255.img).changedPixels > 200 ? 'PASS' : 'FAIL',
      seen: `luma 0=${bl0.toFixed(2)} < 128=${bl128.toFixed(2)} < 255=${bl255.toFixed(2)}`,
      shot: shotBd,
    });

    // Ch 7 (U1/37): Strobe (0-9 open, 10-255 slow->fast) — 60fps rAF optical sampling
    await sendU1({ ...ballBase, 37: 0 }, { settleMs: 180 });
    const bRaf0 = await sampleRafLuma(page, 600);
    await sendU1({ ...ballBase, 37: 35 }, { settleMs: 100 });
    const bRafSlow = await sampleRafLuma(page, 1200);
    const bStSlowF = await captureBurst(page, 10, 55);
    const bStSlow = lumaSeriesStats(bStSlowF.map((x) => x.img));
    await sendU1({ ...ballBase, 37: 230 }, { settleMs: 100 });
    const bRafFast = await sampleRafLuma(page, 1200);
    const bStFastF = await captureBurst(page, 6, 30);
    const bsMin = bStSlow.lumas.indexOf(Math.min(...bStSlow.lumas));
    const bsMax = bStSlow.lumas.indexOf(Math.max(...bStSlow.lumas));
    const shotBSt = await saveContactSheet(page, 'verify-shots/ball-ch07-strobe.png', 'Ball Ch 7 (U1/37) — Strobe (60fps rAF optical rate)', [
      { label: `Open=0 (${bRaf0.mean.toFixed(1)})`, buf: bd255.buf },
      { label: `Slow=35 dark (${bRafSlow.measuredHz} Hz)`, buf: bStSlowF[bsMin].buf },
      { label: `Slow=35 flash (${bRafSlow.edges} edges)`, buf: bStSlowF[bsMax].buf },
      { label: `Fast=230 (${bRafFast.measuredHz} Hz, ${bRafFast.edges} edges)`, buf: bStFastF[0].buf },
    ]);
    const bStPass = bRaf0.range < 0.8 && bRafSlow.range > 0.3 && bRafFast.range > 0.3 && bRafFast.edges > bRafSlow.edges * 3;
    recordCh('ball', 7, {
      status: bStPass ? 'PASS' : 'FAIL',
      seen: `60fps rAF: open0 range=${bRaf0.range.toFixed(2)}, slow35=${bRafSlow.measuredHz}Hz (${bRafSlow.edges} edges), fast230=${bRafFast.measuredHz}Hz (${bRafFast.edges} edges)`,
      shot: shotBSt,
    });

    // Ch 8..47 (U1/38..77): 10 LEDs x RGBW = 40 channels individually!
    const ledCentroids = [];
    const ledColors = [
      { offset: 0, key: 'red', label: 'Red' },
      { offset: 1, key: 'green', label: 'Green' },
      { offset: 2, key: 'blue', label: 'Blue' },
      { offset: 3, key: 'white', label: 'White' },
    ];
    await focusFixture(page, 'ball');
    for (let led = 1; led <= 10; led++) {
      // LEDs 1..4 face forward cleanly at Tilt=64; LED 5 points away behind globe at Tilt=64 so tilt to 24; Side B (6..10) at Tilt=160!
      const tiltVal = led <= 4 ? 64 : led === 5 ? 24 : 160;
      const ledBase = { 31: 128, 33: tiltVal, 35: 255, 36: 255, 37: 0, 25: 180, 26: 180 };
      await sendU1(ledBase, { settleMs: led === 1 || led === 5 || led === 6 ? 900 : 120 });
      const ledOff = await captureCanvas(page);

      let whiteCentroid = null;
      for (const col of ledColors) {
        const chNum = 8 + (led - 1) * 4 + col.offset;
        const dmxSlot = 31 + chNum - 1;
        await sendU1({ ...ledBase, [dmxSlot]: 255 }, { settleMs: 140, frames: 3 });
        const capOn = await captureCanvas(page);
        const diff = diffImages(ledOff.img, capOn.img, { threshold: 5 });
        const colOk = checkColorDominance(col.key, diff.addedColorRatio);
        if (col.key === 'white') whiteCentroid = diff.diffCentroid;
        const shotPath = await saveContactSheet(
          page,
          `verify-shots/ball-ch${String(chNum).padStart(2, '0')}-${slug(col.label)}-led${led}.png`,
          `Ball Ch ${chNum} (U1/${dmxSlot}) — ${col.label} LED ${led} (Tilt=${tiltVal})`,
          [
            { label: 'Off', buf: ledOff.buf },
            { label: `${col.label} LED ${led}=255 (${fmtColor(diff.addedColorRatio)})`, buf: capOn.buf },
          ]
        );
        const pass = colOk && diff.changedPixels > 25 && diff.maxPixelDiff > 15;
        recordCh('ball', chNum, {
          status: pass ? 'PASS' : 'FAIL',
          seen: `changedPx=${diff.changedPixels}, maxDiff=${diff.maxPixelDiff.toFixed(0)}, added ${fmtColor(diff.addedColorRatio)}, centroid=${diff.diffCentroid ? `(${diff.diffCentroid.x.toFixed(0)},${diff.diffCentroid.y.toFixed(0)})` : 'none'}`,
          shot: shotPath,
        });
      }
      ledCentroids.push({ led, side: led <= 5 ? 'A' : 'B', c: whiteCentroid });
    }
    console.log('Ball LED centroids:', ledCentroids.map((x) => `L${x.led}(${x.side}):${x.c ? `${x.c.x.toFixed(0)},${x.c.y.toFixed(0)}` : 'null'}`).join(' | '));

    // Ch 48 (U1/78): Scenes/Programmes
    await setCamera(page, 'audience');
    const progBase = { 31: 128, 33: 96, 35: 255, 36: 255, 37: 0, 25: 180, 26: 180 };
    await sendU1({ ...progBase, 78: 0 }, { settleMs: 700 });
    const prgOff = await captureCanvas(page);
    await sendU1({ ...progBase, 78: 55 }, { settleMs: 220 });
    const prgRed = await captureCanvas(page);
    await sendU1({ ...progBase, 78: 65 }, { settleMs: 220 });
    const prgGreen = await captureCanvas(page);
    await sendU1({ ...progBase, 78: 105 }, { settleMs: 220 });
    const prgCyan = await captureCanvas(page);
    await sendU1({ ...progBase, 78: 145 }, { settleMs: 120 });
    const prg1F = await captureBurst(page, 8, 100);
    const prg1 = lumaSeriesStats(prg1F.map((x) => x.img));
    const prgROk = checkColorDominance('red', diffImages(prgOff.img, prgRed.img).addedColorRatio);
    const prgGOk = checkColorDominance('green', diffImages(prgOff.img, prgGreen.img).addedColorRatio);
    const prgCOk = checkColorDominance('cyan', diffImages(prgOff.img, prgCyan.img).addedColorRatio);
    const shotPrg = await saveContactSheet(page, 'verify-shots/ball-ch48-scenes-programmes.png', 'Ball Ch 48 (U1/78) — Scenes/Programmes', [
      { label: '0 No function', buf: prgOff.buf },
      { label: '55 Red', buf: prgRed.buf },
      { label: '65 Green', buf: prgGreen.buf },
      { label: '105 Cyan', buf: prgCyan.buf },
      { label: '145 Prog 1 t=0', buf: prg1F[0].buf },
      { label: '145 Prog 1 t=400ms', buf: prg1F[4].buf },
    ], { cols: 3 });
    recordCh('ball', 48, {
      status: prgROk && prgGOk && prgCOk && prg1.maxFrameToFrameDiff > 0.1 ? 'PASS' : 'FAIL',
      seen: `Red=${prgROk}, Green=${prgGOk}, Cyan=${prgCOk}, Prog1(145) motion=${prg1.maxFrameToFrameDiff.toFixed(2)}`,
      shot: shotPrg,
    });

    // Ch 49 (U1/79): Microphone Sensitivity (with Scenes/Programmes=252 Sound control & synthetic 2 Hz beat mic!)
    const ballMic = await setMicEnabled(page, true);
    await sendU1({ ...progBase, 78: 252, 79: 0 }, { settleMs: 220 });
    const bm0Raf = await sampleRafLuma(page, 1200);
    const bm0F = await captureBurst(page, 6, 70);
    const bm0 = lumaSeriesStats(bm0F.map((x) => x.img));
    await sendU1({ ...progBase, 78: 252, 79: 255 }, { settleMs: 220 });
    const bm255Raf = await sampleRafLuma(page, 1400);
    const bm255F = await captureBurst(page, 8, 70);
    const bm255 = lumaSeriesStats(bm255F.map((x) => x.img));
    const dBm = Math.max(...bm255F.map((f) => diffImages(bm0F[0].img, f.img).meanAbsDiff));
    const shotBm = await saveContactSheet(page, 'verify-shots/ball-ch49-microphone-sensitivity.png', 'Ball Ch 49 (U1/79) — Microphone Sensitivity (Sound=252, 2 Hz beat mic)', [
      { label: `MicSens=0 (range ${bm0Raf.range.toFixed(2)}, motion ${bm0.maxFrameToFrameDiff.toFixed(3)})`, buf: bm0F[0].buf },
      { label: `MicSens=255 t=0 (range ${bm255Raf.range.toFixed(2)})`, buf: bm255F[0].buf },
      { label: `MicSens=255 t=280ms (motion ${bm255.maxFrameToFrameDiff.toFixed(3)})`, buf: bm255F[4].buf },
    ]);
    const bmPass =
      ballMic.pressed === 'true' &&
      (bm255Raf.range > bm0Raf.range + 0.04 || bm255.maxFrameToFrameDiff > bm0.maxFrameToFrameDiff * 3 || dBm > 0.15);
    recordCh('ball', 49, {
      status: bmPass ? 'PASS' : 'FAIL',
      seen: `mic=${ballMic.pressed}; MicSens=0 range=${bm0Raf.range.toFixed(3)} motion=${bm0.maxFrameToFrameDiff.toFixed(3)} vs MicSens=255 range=${bm255Raf.range.toFixed(3)} motion=${bm255.maxFrameToFrameDiff.toFixed(3)}, maxDiff=${dBm.toFixed(2)}`,
      shot: shotBm,
    });
    await setMicEnabled(page, false);
  }

  // =========================================================================
  // SECTION 3E: STROBE (Eurolite LED IP PIX Strobe Frost, U1/81-87 = 7 ch)
  // =========================================================================
  if (shouldRun('strobe')) {
    await dmx.clearAll(SOURCE);
    await chargeHaze();
    await setCamera(page, 'audience');
    const stBase = { 25: 180, 26: 180 };
    await sendU1(stBase, { settleMs: 250 });
    const stOff = await captureCanvas(page);
    const stOffLuma = imageStats(stOff.img).meanLuma;

    // Ch 1-3: Red, Green, Blue (U1/81-83)
    for (const [chNum, dmxSlot, key, label] of [
      [1, 81, 'red', 'Red'],
      [2, 82, 'green', 'Green'],
      [3, 83, 'blue', 'Blue'],
    ]) {
      await sendU1({ ...stBase, [dmxSlot]: 128 }, { settleMs: 220 });
      const capMid = await captureCanvas(page);
      await sendU1({ ...stBase, [dmxSlot]: 255 }, { settleMs: 220 });
      const capFull = await captureCanvas(page);
      const dFull = diffImages(stOff.img, capFull.img);
      const lMid = imageStats(capMid.img).meanLuma;
      const lFull = imageStats(capFull.img).meanLuma;
      const colOk = checkColorDominance(key, dFull.addedColorRatio);
      const shot = await saveContactSheet(page, `verify-shots/strobe-ch0${chNum}-${slug(label)}.png`, `Strobe Ch ${chNum} (U1/${dmxSlot}) — ${label}`, [
        { label: `${label}=0`, buf: stOff.buf },
        { label: `${label}=128`, buf: capMid.buf },
        { label: `${label}=255 (${fmtColor(dFull.addedColorRatio)})`, buf: capFull.buf },
      ]);
      recordCh('strobe', chNum, {
        status: colOk && lFull > lMid && dFull.changedPixels > 200 ? 'PASS' : 'FAIL',
        seen: `luma 0=${stOffLuma.toFixed(2)} -> 128=${lMid.toFixed(2)} -> 255=${lFull.toFixed(2)}, added ${fmtColor(dFull.addedColorRatio)}`,
        shot,
      });
    }

    // Ch 4 & 5: Warm white (U1/84) vs Cold white (U1/85) — check warmth difference!
    await sendU1({ ...stBase, 84: 128 }, { settleMs: 220 });
    const ww128 = await captureCanvas(page);
    await sendU1({ ...stBase, 84: 255 }, { settleMs: 220 });
    const ww255 = await captureCanvas(page);
    await sendU1({ ...stBase, 85: 128 }, { settleMs: 220 });
    const cw128 = await captureCanvas(page);
    await sendU1({ ...stBase, 85: 255 }, { settleMs: 220 });
    const cw255 = await captureCanvas(page);

    const dWw = diffImages(stOff.img, ww255.img);
    const dCw = diffImages(stOff.img, cw255.img);
    const wwRB = dWw.addedColorRatio.b > 0 ? dWw.addedColorRatio.r / dWw.addedColorRatio.b : 99;
    const cwRB = dCw.addedColorRatio.b > 0 ? dCw.addedColorRatio.r / dCw.addedColorRatio.b : 0;
    const wwL128 = imageStats(ww128.img).meanLuma;
    const wwL255 = imageStats(ww255.img).meanLuma;
    const cwL128 = imageStats(cw128.img).meanLuma;
    const cwL255 = imageStats(cw255.img).meanLuma;

    const shotWw = await saveContactSheet(page, 'verify-shots/strobe-ch04-warm-white.png', 'Strobe Ch 4 (U1/84) — Warm white', [
      { label: 'Warm white=0', buf: stOff.buf },
      { label: 'Warm white=128', buf: ww128.buf },
      { label: `Warm white=255 (${fmtColor(dWw.addedColorRatio)})`, buf: ww255.buf },
    ]);
    recordCh('strobe', 4, {
      status: wwL255 > wwL128 && wwL128 > stOffLuma && wwRB > cwRB + 0.08 && dWw.changedPixels > 200 ? 'PASS' : 'FAIL',
      seen: `luma 0=${stOffLuma.toFixed(2)} -> 128=${wwL128.toFixed(2)} -> 255=${wwL255.toFixed(2)}, added ${fmtColor(dWw.addedColorRatio)} (R/B=${wwRB.toFixed(2)} vs Cold R/B=${cwRB.toFixed(2)})`,
      shot: shotWw,
    });

    const shotCwSt = await saveContactSheet(page, 'verify-shots/strobe-ch05-cold-white.png', 'Strobe Ch 5 (U1/85) — Cold white', [
      { label: 'Cold white=0', buf: stOff.buf },
      { label: 'Cold white=128', buf: cw128.buf },
      { label: `Cold white=255 (${fmtColor(dCw.addedColorRatio)})`, buf: cw255.buf },
    ]);
    recordCh('strobe', 5, {
      status: cwL255 > cwL128 && cwL128 > stOffLuma && cwRB < wwRB - 0.08 && dCw.changedPixels > 200 ? 'PASS' : 'FAIL',
      seen: `luma 0=${stOffLuma.toFixed(2)} -> 128=${cwL128.toFixed(2)} -> 255=${cwL255.toFixed(2)}, added ${fmtColor(dCw.addedColorRatio)} (R/B=${cwRB.toFixed(2)} vs Warm R/B=${wwRB.toFixed(2)})`,
      shot: shotCwSt,
    });

    // Ch 6 (U1/86): Strobe (0-8 steady, 9-255 slow->fast) — 60fps rAF optical sampling
    await sendU1({ ...stBase, 85: 255, 86: 0 }, { settleMs: 180 });
    const euRaf0 = await sampleRafLuma(page, 600);
    await sendU1({ ...stBase, 85: 255, 86: 35 }, { settleMs: 100 });
    const euRafSlow = await sampleRafLuma(page, 1200);
    const euStSlowF = await captureBurst(page, 10, 55);
    const euStSlow = lumaSeriesStats(euStSlowF.map((x) => x.img));
    await sendU1({ ...stBase, 85: 255, 86: 230 }, { settleMs: 100 });
    const euRafFast = await sampleRafLuma(page, 1200);
    const euStFastF = await captureBurst(page, 6, 30);
    const esMin = euStSlow.lumas.indexOf(Math.min(...euStSlow.lumas));
    const esMax = euStSlow.lumas.indexOf(Math.max(...euStSlow.lumas));
    const shotEuSt = await saveContactSheet(page, 'verify-shots/strobe-ch06-strobe.png', 'Strobe Ch 6 (U1/86) — Strobe (60fps rAF optical rate)', [
      { label: `Open=0 (${euRaf0.mean.toFixed(1)})`, buf: cw255.buf },
      { label: `Slow=35 dark (${euRafSlow.measuredHz} Hz)`, buf: euStSlowF[esMin].buf },
      { label: `Slow=35 flash (${euRafSlow.edges} edges)`, buf: euStSlowF[esMax].buf },
      { label: `Fast=230 (${euRafFast.measuredHz} Hz, ${euRafFast.edges} edges)`, buf: euStFastF[0].buf },
    ]);
    const euStPass = euRaf0.range < 0.8 && euRafSlow.range > 0.3 && euRafFast.range > 0.3 && euRafFast.edges > euRafSlow.edges * 3;
    recordCh('strobe', 6, {
      status: euStPass ? 'PASS' : 'FAIL',
      seen: `60fps rAF: open0 range=${euRaf0.range.toFixed(2)}, slow35=${euRafSlow.measuredHz}Hz (${euRafSlow.edges} edges), fast230=${euRafFast.measuredHz}Hz (${euRafFast.edges} edges)`,
      shot: shotEuSt,
    });

    // Ch 7 (U1/87): Frost (0-255 increasing frost diffusion — capture both Strobe close-up and Audience!)
    await focusFixture(page, 'frost');
    await sendU1({ ...stBase, 81: 255, 85: 180, 87: 0 }, { settleMs: 240 });
    const fr0 = await captureCanvas(page);
    await sendU1({ ...stBase, 81: 255, 85: 180, 87: 128 }, { settleMs: 240 });
    const fr128 = await captureCanvas(page);
    await sendU1({ ...stBase, 81: 255, 85: 180, 87: 255 }, { settleMs: 240 });
    const fr255 = await captureCanvas(page);
    const dFr01 = diffImages(fr0.img, fr128.img, { threshold: 3 });
    const dFr12 = diffImages(fr128.img, fr255.img, { threshold: 3 });
    const dFr02 = diffImages(fr0.img, fr255.img, { threshold: 3 });
    const shotFr = await saveContactSheet(page, 'verify-shots/strobe-ch07-frost.png', 'Strobe Ch 7 (U1/87) — Frost (0-100% diffusion)', [
      { label: 'Frost = 0 (clear)', buf: fr0.buf },
      { label: 'Frost = 128 (50%)', buf: fr128.buf },
      { label: 'Frost = 255 (100% frosted)', buf: fr255.buf },
    ]);
    const frPass = dFr02.changedPixels > 80 && dFr01.changedPixels > 20 && dFr12.changedPixels > 20;
    recordCh('strobe', 7, {
      status: frPass ? 'PASS' : 'FAIL',
      seen: `0->128 changedPx=${dFr01.changedPixels} (diff=${dFr01.meanAbsDiff.toFixed(2)}), 128->255 changedPx=${dFr12.changedPixels} (diff=${dFr12.meanAbsDiff.toFixed(2)}), 0->255 changedPx=${dFr02.changedPixels}`,
      shot: shotFr,
    });
  }

  // =========================================================================
  // SECTION 4: PIXEL ROWS 1..4 (Universes 2-5, 80 RGBW pixels = 320 ch each)
  // =========================================================================
  if (shouldRun('pixels')) {
    await dmx.clearAll(SOURCE);
    await setCamera(page, 'audience');
    const pxOff = await captureCanvas(page);
    const rowCentroids = [];

    for (const row of truth.pixelRows) {
      await dmx.clearAll(SOURCE);
      const u = row.universe;
      const mkAll = (chOff) => {
        const m = {};
        for (let i = 0; i < 80; i++) m[i * 4 + 1 + chOff] = 255;
        return makeFrame(m);
      };
      const mkSingleBlock = (startPx, count, chOff) => {
        const m = {};
        for (let i = startPx; i < startPx + count; i++) m[i * 4 + 1 + chOff] = 255;
        return makeFrame(m);
      };

      await dmx.send(u, mkAll(0), SOURCE);
      await waitFrames(page, 4, 150);
      const capR = await captureCanvas(page);
      await dmx.send(u, mkAll(1), SOURCE);
      await waitFrames(page, 4, 150);
      const capG = await captureCanvas(page);
      await dmx.send(u, mkAll(2), SOURCE);
      await waitFrames(page, 4, 150);
      const capB = await captureCanvas(page);
      await dmx.send(u, mkAll(3), SOURCE);
      await waitFrames(page, 4, 150);
      const capW = await captureCanvas(page);

      // Spatial pixel addressing across all 80 pixels: Pixel 1 (0..3), Pixel 40 (38..41), Pixel 80 (76..79)
      await dmx.send(u, mkSingleBlock(0, 4, 0), SOURCE);
      await waitFrames(page, 4, 120);
      const capStart = await captureCanvas(page);
      await dmx.send(u, mkSingleBlock(38, 4, 1), SOURCE);
      await waitFrames(page, 4, 120);
      const capMid = await captureCanvas(page);
      await dmx.send(u, mkSingleBlock(76, 4, 2), SOURCE);
      await waitFrames(page, 4, 120);
      const capEnd = await captureCanvas(page);

      const dR = diffImages(pxOff.img, capR.img);
      const dG = diffImages(pxOff.img, capG.img);
      const dB = diffImages(pxOff.img, capB.img);
      const dW = diffImages(pxOff.img, capW.img);
      const dStart = diffImages(pxOff.img, capStart.img);
      const dMid = diffImages(pxOff.img, capMid.img);
      const dEnd = diffImages(pxOff.img, capEnd.img);
      rowCentroids.push({ id: row.id, c: dW.diffCentroid });

      const rOk = isRedDominant(dR.addedColorRatio);
      const gOk = isGreenDominant(dG.addedColorRatio);
      const bOk = isBlueDominant(dB.addedColorRatio);
      const wOk = isWhiteBalanced(dW.addedColorRatio);
      const spanOk =
        dStart.diffCentroid &&
        dMid.diffCentroid &&
        dEnd.diffCentroid &&
        centroidDist(dStart.diffCentroid, dMid.diffCentroid) > 35 &&
        centroidDist(dMid.diffCentroid, dEnd.diffCentroid) > 35 &&
        centroidDist(dStart.diffCentroid, dEnd.diffCentroid) > 80;

      const shot = await saveContactSheet(
        page,
        `verify-shots/pixels-${row.id}-u${u}.png`,
        `${row.name} (U${u}/1-320) — 80 RGBW pixels (R, G, B, W & px 1/40/80 addressing)`,
        [
          { label: `All Red (${fmtColor(dR.addedColorRatio)})`, buf: capR.buf },
          { label: `All Green (${fmtColor(dG.addedColorRatio)})`, buf: capG.buf },
          { label: `All Blue (${fmtColor(dB.addedColorRatio)})`, buf: capB.buf },
          { label: `All White (${fmtColor(dW.addedColorRatio)})`, buf: capW.buf },
          { label: 'Px 1-4 Red (slots 1-16)', buf: capStart.buf },
          { label: 'Px 39-42 Green (slots 153-168)', buf: capMid.buf },
          { label: 'Px 77-80 Blue (slots 305-320)', buf: capEnd.buf },
        ],
        { cols: 4 }
      );
      const pass = rOk && gOk && bOk && wOk && spanOk;
      pixelResults.set(row.id, {
        expected: `U${u}/1-320: 80 RGBW pixels on ceiling strip, independent R/G/B/W and px 1/40/80 addressing`,
        seen: `R=${rOk} G=${gOk} B=${bOk} W=${wOk}; px centroids start=(${dStart.diffCentroid?.x.toFixed(0)},${dStart.diffCentroid?.y.toFixed(0)}) mid=(${dMid.diffCentroid?.x.toFixed(0)},${dMid.diffCentroid?.y.toFixed(0)}) end=(${dEnd.diffCentroid?.x.toFixed(0)},${dEnd.diffCentroid?.y.toFixed(0)})`,
        status: pass ? 'PASS' : 'FAIL',
        shot,
      });
      console.log(`[${pass ? 'PASS' : 'FAIL'}] ${row.name} (U${u}): ${pixelResults.get(row.id).seen}`);
    }

    // Bonus: simultaneous 4-row rainbow/color check in Audience + Top view!
    await dmx.clearAll(SOURCE);
    for (let rIdx = 0; rIdx < 4; rIdx++) {
      const m = {};
      for (let i = 0; i < 80; i++) m[i * 4 + 1 + rIdx] = 255; // Row1=R, Row2=G, Row3=B, Row4=W
      await dmx.send(2 + rIdx, makeFrame(m), SOURCE);
    }
    await waitFrames(page, 5, 180);
    const all4Aud = await captureCanvas(page);
    await setCamera(page, 'top');
    const all4Top = await captureCanvas(page);
    await saveContactSheet(page, 'verify-shots/pixels-all4-simultaneous.png', 'Pixel Rows 1-4 Simultaneous (Row1=R, Row2=G, Row3=B, Row4=W)', [
      { label: 'Audience view (all 4 rows)', buf: all4Aud.buf },
      { label: 'Top view (all 4 rows)', buf: all4Top.buf },
    ]);
    console.log('Pixel row vertical centroids:', rowCentroids.map((x) => `${x.id}:${x.c?.y.toFixed(0)}`).join(', '));
  }

  // Final cleanup: zero our source and remove temp beat WAV
  await dmx.clearAll(SOURCE);
  await browser.close();
  dmx.close();
  if (fs.existsSync(BEAT_WAV_PATH)) fs.unlinkSync(BEAT_WAV_PATH);

  const wled1280 = fs.existsSync(WLED_1280_JSON)
    ? JSON.parse(fs.readFileSync(WLED_1280_JSON, 'utf8'))
    : null;

  const payload = {
    updatedAt: new Date().toISOString(),
    apiResults,
    uiResults,
    channelResults: Object.fromEntries(channelResults),
    pixelResults: Object.fromEntries(pixelResults),
    wled1280Summary: wled1280
      ? { totalSlots: wled1280.totalSlots, passedSlots: wled1280.passedSlots, failedSlots: wled1280.failedSlots }
      : null,
    runtimeErrors: { consoleErrors, pageErrors, httpErrors },
  };
  fs.writeFileSync(RESULTS_JSON, JSON.stringify(payload, null, 2));

  const allFailCount =
    apiResults.filter((r) => !r.pass).length +
    uiResults.filter((r) => r.status === 'FAIL').length +
    [...channelResults.values()].filter((r) => r.status === 'FAIL').length +
    [...pixelResults.values()].filter((r) => r.status === 'FAIL').length +
    (wled1280 ? wled1280.failedSlots : 0);

  const statusNote =
    allFailCount === 0 && channelResults.size === 85 && pixelResults.size === 4 && (!wled1280 || wled1280.passedSlots === 1280)
      ? `ALL CHECKS PASSED (${apiResults.length}/${apiResults.length} API, ${uiResults.length}/${uiResults.length} UI, 85/85 U1 channels, 4/4 pixel rows, ${wled1280 ? `${wled1280.passedSlots}/${wled1280.totalSlots}` : 'pending'} WLED individual slots). Runtime errors: ${consoleErrors.length + pageErrors.length + httpErrors.length}.`
      : `Completed sweep (${onlyFilter ?? 'full'}): ${allFailCount} failures found; runtime errors: ${consoleErrors.length + pageErrors.length + httpErrors.length}.`;

  writeVerifyMd({
    apiResults,
    uiResults,
    channelResults,
    pixelResults,
    wled1280,
    generatedAt: payload.updatedAt,
    statusNote,
  });

  console.log(`\n=== SWEEP COMPLETE ===`);
  console.log(statusNote);
  if (consoleErrors.length || pageErrors.length || httpErrors.length) {
    console.log('Runtime errors:', { consoleErrors, pageErrors, httpErrors });
  }
  process.exit(allFailCount > 0 ? 1 : 0);
}

const onlyIdx = process.argv.indexOf('--only');
const onlyFilter = onlyIdx !== -1 ? process.argv[onlyIdx + 1] : null;
await runVisualSuite(onlyFilter);
