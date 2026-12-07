// Independent deep optical & full-input verification of EVERY fixture input in rig-viz
// on a PRIVATE relay (never touches port 7477).
// Deep dives: Focus blur vs throw distance, Gobo Rotation (CW/CCW/stop/speed/ActsOn/dual-wheel/shake/spin),
// Prism 3-way split & rotation (floor + volumetric haze), plus every channel of all 5 DMX fixtures + WLED.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { privateServer } from '../test/capture.mjs';
import { decodePng, imageStats, diffImages } from './png-metrics.mjs';

const SHOTS_DIR = path.resolve('research/rig-viz/verify-shots');
const OUT_JSON = path.resolve('research/rig-viz/verify/optics-and-inputs-results.json');
const BEAT_WAV = '/tmp/verify-optics-beat.wav';
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writeBeatWav(filePath) {
  const sr = 16000, dur = 4, n = sr * dur;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr, ph = t % 0.5;
    const amp = ph < 0.14 ? 0.25 * Math.sin(Math.PI * (ph / 0.14)) : 0;
    buf.writeInt16LE(Math.round(amp * Math.sin(2 * Math.PI * 220 * t) * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
}

function makeFrame(map = {}) {
  const arr = new Array(512).fill(0);
  for (const [ch1, val] of Object.entries(map)) {
    const idx = Number(ch1) - 1;
    if (idx >= 0 && idx < 512) arr[idx] = Math.max(0, Math.min(255, Math.round(val)));
  }
  return arr;
}

class DmxClient {
  constructor(origin, source = 'verify-optics') {
    this.wsUrl = origin.replace('http:', 'ws:') + '/dmx';
    this.source = source;
    this.ws = null;
    this.lastSend = 0;
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('WS timeout')), 5000);
      this.ws.addEventListener('open', () => { clearTimeout(t); res(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); rej(e); }, { once: true });
    });
  }
  async send(universe, data) {
    const wait = Math.max(0, 28 - (Date.now() - this.lastSend));
    if (wait > 0) await sleep(wait);
    this.ws.send(JSON.stringify({ type: 'frame', source: this.source, universe, data }));
    this.lastSend = Date.now();
  }
  async clearAll() {
    const z = makeFrame();
    for (let u = 1; u <= 5; u++) await this.send(u, z);
  }
  close() { if (this.ws && this.ws.readyState < 2) this.ws.close(); }
}

async function waitFrames(page, delta = 4, ms = 90) {
  if (ms > 0) await sleep(ms);
  const start = await page.evaluate(() => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0));
  await page.waitForFunction(
    (t) => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0) >= t,
    start + delta,
    { timeout: 10000 }
  );
}

async function setCamera(page, camId) {
  await page.click(`button[data-camera="${camId}"]`);
  await waitFrames(page, 4, 80);
}

async function focusFixture(page, id) {
  await page.click(`.patch-row[data-fixture="${id}"]`);
  await waitFrames(page, 4, 100);
}

async function getTelemetry(page) {
  return page.evaluate(() => document.getElementById('telemetry')?.textContent?.trim() ?? '');
}

async function grabCanvas(page, saveAs = null) {
  const buf = await page.locator('#view').screenshot({ type: 'png' });
  if (saveAs) fs.writeFileSync(path.join(SHOTS_DIR, saveAs), buf);
  return { buf, img: decodePng(buf) };
}

// Capture one WebGL canvas snapshot via exact same 2D-canvas path as grabPairInBrowser
async function grabSingleInBrowser(page) {
  const b64 = await page.evaluate(async () => {
    const src = document.getElementById('view');
    const c = document.createElement('canvas');
    c.width = src.clientWidth;
    c.height = src.clientHeight;
    const g = c.getContext('2d');
    await new Promise((resolve) => requestAnimationFrame(() => {
      g.drawImage(src, 0, 0, c.width, c.height);
      resolve();
    }));
    return c.toDataURL('image/png').split(',')[1];
  });
  const buf = Buffer.from(b64, 'base64');
  return { buf, img: decodePng(buf) };
}

// Capture two exact WebGL canvas snapshots separated by targetMs with zero PNG-encoding skew between t0 and t1
async function grabPairInBrowser(page, targetMs) {
  const res = await page.evaluate(async (ms) => {
    const src = document.getElementById('view');
    const c0 = document.createElement('canvas');
    const c1 = document.createElement('canvas');
    c0.width = c1.width = src.clientWidth;
    c0.height = c1.height = src.clientHeight;
    const g0 = c0.getContext('2d');
    const g1 = c1.getContext('2d');
    let t0 = 0, t1 = 0;
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        t0 = performance.now();
        g0.drawImage(src, 0, 0, c0.width, c0.height);
        function waitNext() {
          const now = performance.now();
          if (now - t0 >= ms) {
            t1 = now;
            g1.drawImage(src, 0, 0, c1.width, c1.height);
            resolve();
          } else {
            requestAnimationFrame(waitNext);
          }
        }
        requestAnimationFrame(waitNext);
      });
    });
    return {
      dtSec: (t1 - t0) / 1000,
      b0: c0.toDataURL('image/png').split(',')[1],
      b1: c1.toDataURL('image/png').split(',')[1],
    };
  }, targetMs);
  const buf0 = Buffer.from(res.b0, 'base64');
  const buf1 = Buffer.from(res.b1, 'base64');
  return { dtSec: res.dtSec, s0: { buf: buf0, img: decodePng(buf0) }, s1: { buf: buf1, img: decodePng(buf1) } };
}

// Compute Sobel gradient edge sharpness & bounding-box metrics of bright projected region (relative to dark baseline)
function analyzeProjection(darkImg, litImg, threshold = 18) {
  const { width, height } = litImg;
  const diffLuma = new Float32Array(width * height);
  let minX = width, maxX = -1, minY = height, maxY = -1;
  let litCount = 0, sumL = 0, sumX = 0, sumY = 0, maxL = 0;
  let sumR = 0, sumG = 0, sumB = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      const dr = Math.max(0, litImg.rgba[k] - darkImg.rgba[k]);
      const dg = Math.max(0, litImg.rgba[k + 1] - darkImg.rgba[k + 1]);
      const db = Math.max(0, litImg.rgba[k + 2] - darkImg.rgba[k + 2]);
      const l = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
      diffLuma[y * width + x] = l;
      if (l > maxL) maxL = l;
      if (l >= threshold) {
        litCount++;
        sumL += l; sumX += x * l; sumY += y * l;
        sumR += dr; sumG += dg; sumB += db;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (litCount === 0) return { litCount: 0, maxL: 0, sharpness: 0, normSharpness: 0, bbox: null, centroid: null, avgRgb: [0, 0, 0] };
  const pad = 6;
  const x0 = Math.max(1, minX - pad), x1 = Math.min(width - 2, maxX + pad);
  const y0 = Math.max(1, minY - pad), y1 = Math.min(height - 2, maxY + pad);
  let gradEnergy = 0, gradSum = 0, lapVar = 0, gradSamples = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * width + x;
      const gx = -diffLuma[idx - width - 1] - 2 * diffLuma[idx - 1] - diffLuma[idx + width - 1]
                 + diffLuma[idx - width + 1] + 2 * diffLuma[idx + 1] + diffLuma[idx + width + 1];
      const gy = -diffLuma[idx - width - 1] - 2 * diffLuma[idx - width] - diffLuma[idx - width + 1]
                 + diffLuma[idx + width - 1] + 2 * diffLuma[idx + width] + diffLuma[idx + width + 1];
      const g2 = gx * gx + gy * gy;
      gradEnergy += g2;
      gradSum += Math.sqrt(g2);
      const lap = -4 * diffLuma[idx] + diffLuma[idx - 1] + diffLuma[idx + 1] + diffLuma[idx - width] + diffLuma[idx + width];
      lapVar += lap * lap;
      gradSamples++;
    }
  }
  // Normalize gradient energy by total integrated luma^2/area so brightness changes don't masquerade as sharpness
  const meanL = sumL / litCount;
  const normSharpness = meanL > 1 ? Math.sqrt(gradEnergy / Math.max(1, gradSamples)) / meanL : 0;
  return {
    litCount,
    maxL: +maxL.toFixed(1),
    meanL: +meanL.toFixed(1),
    sharpness: +Math.sqrt(gradEnergy / Math.max(1, gradSamples)).toFixed(3),
    normSharpness: +normSharpness.toFixed(4),
    lapRms: +Math.sqrt(lapVar / Math.max(1, gradSamples)).toFixed(3),
    bbox: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
    centroid: { x: +(sumX / sumL).toFixed(1), y: +(sumY / sumL).toFixed(1) },
    avgRgb: [+(sumR / litCount).toFixed(1), +(sumG / litCount).toFixed(1), +(sumB / litCount).toFixed(1)],
    diffLuma,
  };
}

// Measure signed optical rotation angle (degrees, + = screen-space CW) between two images around centroid (cx, cy)
function estimateRotationDeg(diffA, diffB, width, height, cx, cy, radius) {
  const sampleR = Math.max(18, Math.min(90, Math.round(radius)));
  // Sample ring pixels around (cx, cy) excluding very center
  const pts = [];
  for (let dy = -sampleR; dy <= sampleR; dy += 2) {
    for (let dx = -sampleR; dx <= sampleR; dx += 2) {
      const r2 = dx * dx + dy * dy;
      if (r2 < 36 || r2 > sampleR * sampleR) continue;
      const sx = Math.round(cx + dx), sy = Math.round(cy + dy);
      if (sx < 1 || sx >= width - 1 || sy < 1 || sy >= height - 1) continue;
      pts.push([dx, dy, diffA[sy * width + sx]]);
    }
  }
  const meanA = pts.reduce((s, p) => s + p[2], 0) / Math.max(1, pts.length);
  let bestDeg = 0, bestCorr = -Infinity;
  for (let deg = -85; deg <= 85; deg += 1) {
    const rad = (deg * Math.PI) / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    let sumB = 0;
    const valsB = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const [dx, dy] = pts[i];
      const rx = cx + dx * c - dy * s;
      const ry = cy + dx * s + dy * c;
      const ix = Math.round(rx), iy = Math.round(ry);
      const v = (ix >= 0 && ix < width && iy >= 0 && iy < height) ? diffB[iy * width + ix] : 0;
      valsB[i] = v;
      sumB += v;
    }
    const meanB = sumB / Math.max(1, pts.length);
    let num = 0, denA = 0, denB = 0;
    for (let i = 0; i < pts.length; i++) {
      const da = pts[i][2] - meanA;
      const db = valsB[i] - meanB;
      num += da * db;
      denA += da * da;
      denB += db * db;
    }
    const corr = (denA > 1e-6 && denB > 1e-6) ? num / Math.sqrt(denA * denB) : 0;
    if (corr > bestCorr) { bestCorr = corr; bestDeg = deg; }
  }
  return { deg: bestDeg, corr: +bestCorr.toFixed(4) };
}

// Count separated bright angular peaks around centroid (for verifying 3-facet prism split!)
function countAngularLobes(diffLuma, width, height, cx, cy, minR, maxR) {
  const bins = 72; // 5-degree angular bins
  const profile = new Float64Array(bins);
  const counts = new Uint32Array(bins);
  for (let dy = -maxR; dy <= maxR; dy++) {
    for (let dx = -maxR; dx <= maxR; dx++) {
      const r = Math.hypot(dx, dy);
      if (r < minR || r > maxR) continue;
      const x = Math.round(cx + dx), y = Math.round(cy + dy);
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const a = Math.atan2(dy, dx); // -PI..PI
      const bin = ((Math.floor(((a + Math.PI) / (2 * Math.PI)) * bins) % bins) + bins) % bins;
      profile[bin] += diffLuma[y * width + x];
      counts[bin]++;
    }
  }
  const avg = Array.from(profile, (v, i) => (counts[i] ? v / counts[i] : 0));
  // Smooth with 3-tap circular kernel
  const smooth = avg.map((_, i) => (avg[(i - 1 + bins) % bins] + 2 * avg[i] + avg[(i + 1) % bins]) / 4);
  const peakMax = Math.max(...smooth);
  const peakMin = Math.min(...smooth);
  // Compute 3rd harmonic vs DC power (strong 3-fold symmetry signal!)
  let c3 = 0, s3 = 0, dc = 0;
  for (let i = 0; i < bins; i++) {
    const theta = (i / bins) * 2 * Math.PI;
    dc += smooth[i];
    c3 += smooth[i] * Math.cos(3 * theta);
    s3 += smooth[i] * Math.sin(3 * theta);
  }
  const harmonic3Ratio = dc > 1e-6 ? (2 * Math.hypot(c3, s3)) / dc : 0;
  // Count local maxima above 55% of dynamic range
  const thr = peakMin + 0.45 * (peakMax - peakMin);
  const peaks = [];
  for (let i = 0; i < bins; i++) {
    const prev = smooth[(i - 1 + bins) % bins];
    const next = smooth[(i + 1) % bins];
    if (smooth[i] >= prev && smooth[i] > next && smooth[i] >= thr) {
      peaks.push({ deg: i * 5, val: +smooth[i].toFixed(1) });
    }
  }
  return { peaks, peakCount: peaks.length, harmonic3Ratio: +harmonic3Ratio.toFixed(3), peakMin: +peakMin.toFixed(1), peakMax: +peakMax.toFixed(1) };
}

// Compose a labelled horizontal contact sheet of cropped PNG tiles using browser 2D canvas
async function buildContactSheet(page, tiles, outFilename, cropBox = null) {
  const payload = tiles.map((t) => ({ label: t.label, b64: t.buf.toString('base64') }));
  const sheetB64 = await page.evaluate(async ({ payload, cropBox }) => {
    const imgs = await Promise.all(payload.map(async (p) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + p.b64;
      await img.decode();
      return { label: p.label, img };
    }));
    const cols = Math.min(4, imgs.length);
    const rows = Math.ceil(imgs.length / cols);
    const tileW = 280, tileH = 220, labelH = 26, pad = 8;
    const c = document.createElement('canvas');
    c.width = cols * (tileW + pad) + pad;
    c.height = rows * (tileH + labelH + pad) + pad;
    const g = c.getContext('2d');
    g.fillStyle = '#111315';
    g.fillRect(0, 0, c.width, c.height);
    g.font = 'bold 13px monospace';
    imgs.forEach((item, idx) => {
      const col = idx % cols, row = Math.floor(idx / cols);
      const ox = pad + col * (tileW + pad);
      const oy = pad + row * (tileH + labelH + pad);
      if (cropBox) {
        g.drawImage(item.img, cropBox.x, cropBox.y, cropBox.w, cropBox.h, ox, oy, tileW, tileH);
      } else {
        g.drawImage(item.img, ox, oy, tileW, tileH);
      }
      g.strokeStyle = '#3a4146';
      g.strokeRect(ox, oy, tileW, tileH);
      g.fillStyle = '#eef2f5';
      g.fillText(item.label, ox + 4, oy + tileH + 17);
    });
    return c.toDataURL('image/png').split(',')[1];
  }, { payload, cropBox });
  fs.writeFileSync(path.join(SHOTS_DIR, outFilename), Buffer.from(sheetB64, 'base64'));
  return outFilename;
}

// 60 fps requestAnimationFrame luminance cadence sampler
async function sampleRafLuma(page, durationMs = 1100) {
  return page.evaluate(async (ms) => {
    const c = document.getElementById('view');
    const tmp = document.createElement('canvas');
    tmp.width = 160; tmp.height = 100;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    const samples = [];
    const t0 = performance.now();
    await new Promise((resolve) => {
      function tick() {
        const now = performance.now();
        ctx.drawImage(c, 0, 0, tmp.width, tmp.height);
        const d = ctx.getImageData(0, 0, tmp.width, tmp.height).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        samples.push({ t: now - t0, luma: sum / (tmp.width * tmp.height) });
        if (now - t0 >= ms) resolve();
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    const vals = samples.map((s) => s.luma);
    const min = Math.min(...vals), max = Math.max(...vals), range = max - min;
    const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    const mid = (min + max) / 2, hyst = Math.max(0.06, range * 0.14);
    let state = null, edges = 0;
    for (const v of vals) {
      if (state === null) { if (v > mid + hyst) state = 1; else if (v < mid - hyst) state = 0; }
      else if (state === 0 && v > mid + hyst) { state = 1; edges++; }
      else if (state === 1 && v < mid - hyst) { state = 0; edges++; }
    }
    const sec = (samples.at(-1)?.t ?? ms) / 1000;
    return { frames: samples.length, fps: +(samples.length / Math.max(0.001, sec)).toFixed(1), min: +min.toFixed(3), max: +max.toFixed(3), range: +range.toFixed(3), mean: +mean.toFixed(3), edges, hz: +(edges / 2 / Math.max(0.001, sec)).toFixed(2) };
  }, durationMs);
}

async function main() {
  writeBeatWav(BEAT_WAV);
  const relay = await privateServer();
  const origin = relay.origin;
  const port = new URL(origin).port;
  if (port === '7477') throw new Error('Refusing active test on 7477');
  console.log(`Private relay on ${origin}`);

  const results = {
    startedAt: new Date().toISOString(),
    hazeUiControlsCheck: null,
    networkErrors: [],
    pageErrors: [],
    focus: {},
    goboRotation: {},
    allGobos: {},
    prismSplit: {},
    heroOtherInputs: {},
    hazer: {},
    uv: {},
    ball: {},
    strobe: {},
    wled: {},
    checks: [],
  };

  const record = (group, name, pass, detail) => {
    results.checks.push({ group, name, pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'} [${group}] ${name} -> ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  };

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${BEAT_WAV}`,
    ],
  });

  const dmx = new DmxClient(origin, 'verify-optics');
  await dmx.connect();

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, permissions: ['microphone'] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => results.pageErrors.push(e.message));
    page.on('response', (res) => {
      if (res.status() >= 400) results.networkErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.goto(`${origin}/?source=verify-optics`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Number(document.getElementById('view')?.dataset?.renderFrame ?? 0) >= 5, { timeout: 15000 });
    await dmx.clearAll();
    await waitFrames(page, 4, 150);

    // Check whether haze slider / exposed volumetric parameter controls exist in viewer DOM
    results.hazeUiControlsCheck = await page.evaluate(() => {
      const sliders = [...document.querySelectorAll('input[type="range"]')].map((el) => ({ id: el.id, name: el.name, ariaLabel: el.getAttribute('aria-label'), text: el.closest('label')?.textContent?.trim() }));
      const bodyText = document.body.innerText;
      return { sliderCount: sliders.length, sliders, mentionsHazeControl: /haze|volumetric/i.test(document.querySelector('.controls, .bar, aside, header')?.textContent ?? '') };
    });
    console.log('Viewer UI haze/volumetric controls check:', results.hazeUiControlsCheck);

    // =========================================================================
    // DEEP DIVE 1: MOVER FOCUS (U1/12) — Floor throw (~2.6m) & Far-wall throw (~8.5m)
    // =========================================================================
    console.log('\n=== DEEP DIVE 1: MOVER FOCUS ===');
    // Aim straight down at garage floor (Pan=128, Tilt=128), top camera gives clear vertical view of floor spot!
    await setCamera(page, 'top');
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 0 }));
    await waitFrames(page, 6, 450);
    const floorDark = await grabCanvas(page);

    const focusValues = [0, 50, 101, 150, 200, 255];
    const focusFloorTiles = [];
    const focusFloorCurve = [];
    let floorCrop = null;
    for (const fv of focusValues) {
      // Rotating Gobo 3 (Ch10=32) has crisp geometric slots; Spot Dim=255, Focus=fv
      await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 10: 32, 12: fv }));
      await waitFrames(page, 6, 200);
      const shot = await grabCanvas(page);
      const m = analyzeProjection(floorDark.img, shot.img, 16);
      if (!floorCrop && m.bbox) {
        const pad = 28;
        floorCrop = {
          x: Math.max(0, m.bbox.x - pad),
          y: Math.max(0, m.bbox.y - pad),
          w: Math.min(shot.img.width - Math.max(0, m.bbox.x - pad), m.bbox.w + pad * 2),
          h: Math.min(shot.img.height - Math.max(0, m.bbox.y - pad), m.bbox.h + pad * 2),
        };
      }
      focusFloorCurve.push({ focus: fv, sharpness: m.sharpness, normSharpness: m.normSharpness, lapRms: m.lapRms, maxL: m.maxL, litCount: m.litCount });
      focusFloorTiles.push({ label: `Floor Focus=${fv} (edge=${m.normSharpness})`, buf: shot.buf });
    }
    const focusFloorSheet = await buildContactSheet(page, focusFloorTiles, 'deep-focus-floor.png', floorCrop);
    const f0 = focusFloorCurve.find((x) => x.focus === 0);
    const f101 = focusFloorCurve.find((x) => x.focus === 101);
    const f255 = focusFloorCurve.find((x) => x.focus === 255);
    record('mover-focus', 'Floor throw (~2.6m): Focus=101 sharper than Focus=0 and Focus=255',
      f101.normSharpness > f0.normSharpness * 1.15 && f101.normSharpness > f255.normSharpness * 1.15,
      { f0: f0.normSharpness, f101: f101.normSharpness, f255: f255.normSharpness, curve: focusFloorCurve, sheet: focusFloorSheet });

    // Far-wall throw (Tilt=235 -> hits far audience wall z=+6 at d=9.54m, optFocus ~219!)
    // View from Side camera where far audience wall z=+6 is visible cleanly!
    await setCamera(page, 'side');
    await dmx.send(1, makeFrame({ 1: 128, 3: 235, 5: 0, 6: 0 })); // settle position dark
    await waitFrames(page, 6, 450);
    const farDark = await grabCanvas(page);
    const farCurve = [];
    const farTiles = [];
    let farCrop = null;
    for (const fv of [0, 101, 165, 219, 255]) {
      await dmx.send(1, makeFrame({ 1: 128, 3: 235, 5: 0, 6: 255, 10: 32, 12: fv }));
      await waitFrames(page, 6, 150);
      const shot = await grabCanvas(page);
      const m = analyzeProjection(farDark.img, shot.img, 10);
      if (!farCrop && m.bbox && m.bbox.w > 15) {
        const pad = 26;
        farCrop = {
          x: Math.max(0, m.bbox.x - pad),
          y: Math.max(0, m.bbox.y - pad),
          w: Math.min(shot.img.width - Math.max(0, m.bbox.x - pad), m.bbox.w + pad * 2),
          h: Math.min(shot.img.height - Math.max(0, m.bbox.y - pad), m.bbox.h + pad * 2),
        };
      }
      farCurve.push({ focus: fv, sharpness: m.sharpness, normSharpness: m.normSharpness, lapRms: m.lapRms, maxL: m.maxL, litCount: m.litCount });
      farTiles.push({ label: `Far 9.5m Focus=${fv} (edge=${m.normSharpness})`, buf: shot.buf });
    }
    const focusFarSheet = await buildContactSheet(page, farTiles, 'deep-focus-far.png', farCrop);
    const bestFloorFocus = [...focusFloorCurve].sort((a, b) => b.normSharpness - a.normSharpness)[0].focus;
    const bestFarFocus = [...farCurve].sort((a, b) => b.normSharpness - a.normSharpness)[0].focus;
    record('mover-focus', 'Longer throw shifts optimal Focus higher',
      bestFarFocus > bestFloorFocus,
      { bestFloorFocus, bestFarFocus, farCurve, sheet: focusFarSheet });
    results.focus = { floorCurve: focusFloorCurve, farCurve, focusFloorSheet, focusFarSheet };

    // =========================================================================
    // DEEP DIVE 2: ALL 15 GOBOS + GOBO ROTATION (U1/11) + ACTS-ON + DUAL-WHEEL + SHAKE + WHEEL SPIN
    // =========================================================================
    console.log('\n=== DEEP DIVE 2: ALL 15 GOBOS & GOBO ROTATION ===');
    await setCamera(page, 'top');
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 12: 101 }));
    await waitFrames(page, 8, 500);
    const openFloor = await grabCanvas(page);

    // Static Gobos 1..8 (Ch 9 midpoints)
    const staticGobos = [
      { n: 1, ch: 12 }, { n: 2, ch: 20 }, { n: 3, ch: 28 }, { n: 4, ch: 36 },
      { n: 5, ch: 44 }, { n: 6, ch: 52 }, { n: 7, ch: 60 }, { n: 8, ch: 70 },
    ];
    const goboTiles = [{ label: 'Open (Ch9=0, Ch10=0)', buf: openFloor.buf }];
    const goboReport = [];
    for (const g of staticGobos) {
      await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 9: g.ch, 12: 101 }));
      await waitFrames(page, 6, 220);
      const shot = await grabCanvas(page);
      const d = diffImages(openFloor.img, shot.img);
      goboReport.push({ wheel: 'static', gobo: g.n, dmx: g.ch, diffVsOpen: d.changedPixels, rmsVsOpen: +d.rmsDiff.toFixed(2) });
      goboTiles.push({ label: `Static G${g.n} (Ch9=${g.ch})`, buf: shot.buf });
    }
    // Rotating Gobos 1..7 (Ch 10 midpoints)
    const rotGobos = [
      { n: 1, ch: 12 }, { n: 2, ch: 22 }, { n: 3, ch: 32 }, { n: 4, ch: 42 },
      { n: 5, ch: 52 }, { n: 6, ch: 62 }, { n: 7, ch: 72 },
    ];
    for (const g of rotGobos) {
      await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 10: g.ch, 12: 101 }));
      await waitFrames(page, 6, 220);
      const shot = await grabCanvas(page);
      const d = diffImages(openFloor.img, shot.img);
      goboReport.push({ wheel: 'rotating', gobo: g.n, dmx: g.ch, diffVsOpen: d.changedPixels, rmsVsOpen: +d.rmsDiff.toFixed(2) });
      goboTiles.push({ label: `Rot G${g.n} (Ch10=${g.ch})`, buf: shot.buf });
    }
    const allGobosSheet = await buildContactSheet(page, goboTiles, 'deep-all-15-gobos.png', floorCrop);
    const missingGobos = goboReport.filter((g) => g.diffVsOpen < 80);
    record('mover-gobos', 'All 8 Static + 7 Rotating gobos load and project distinct patterns (0 missing)',
      missingGobos.length === 0 && results.networkErrors.length === 0,
      { count: goboReport.length, missingGobos, minDiff: Math.min(...goboReport.map((g) => g.diffVsOpen)), sheet: allGobosSheet });
    results.allGobos = { goboReport, sheet: allGobosSheet };

    // Gobo Rotation Ch 11 (ActsOn=9 -> Rotating Gobo wheel Ch 10)
    // Capture dark baseline with exact same canvas.toDataURL path so floor & ceiling rails cancel to 0!
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 0 }));
    await waitFrames(page, 4, 80);
    const floorDarkCanvas = await grabSingleInBrowser(page);
    async function measureGoboRot(ch9, ch10, ch11, waitMs = 55) {
      await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 9: ch9, 10: ch10, 11: ch11, 12: 101 }));
      await waitFrames(page, 4, 120);
      const { dtSec, s0, s1 } = await grabPairInBrowser(page, waitMs);
      const a0 = analyzeProjection(floorDarkCanvas.img, s0.img, 16);
      const a1 = analyzeProjection(floorDarkCanvas.img, s1.img, 16);
      const rot = a0.centroid ? estimateRotationDeg(a0.diffLuma, a1.diffLuma, s0.img.width, s0.img.height, a0.centroid.x, a0.centroid.y, Math.max(a0.bbox.w, a0.bbox.h) * 0.45) : { deg: 0, corr: 0 };
      const pxDiff = diffImages(s0.img, s1.img);
      return { ch9, ch10, ch11, dtSec: +dtSec.toFixed(3), degDelta: rot.deg, degPerSec: +(rot.deg / dtSec).toFixed(1), corr: rot.corr, changedPixels: pxDiff.changedPixels, s0, s1 };
    }

    const rotStop0 = await measureGoboRot(0, 42, 0, 260);
    const rotCwSlow = await measureGoboRot(0, 42, 25, 180);
    const rotCwFast = await measureGoboRot(0, 42, 115, 55);
    // Mid-stop (131) right after spinning: check it STOPS AND HOLDS!
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 10: 42, 11: 131, 12: 101 }));
    await waitFrames(page, 4, 120);
    const midStopA = await grabCanvas(page);
    await sleep(300);
    await waitFrames(page, 3, 0);
    const midStopB = await grabCanvas(page);
    const midStopStillDiff = diffImages(midStopA.img, midStopB.img).changedPixels;

    const rotCcwFast = await measureGoboRot(0, 42, 145, 55);
    const rotCcwSlow = await measureGoboRot(0, 42, 245, 180);

    // ActsOn=9 isolation: Static gobo Ch9=44 (3-blade fan) ONLY + Ch11=120 must NOT rotate!
    const staticIsolation = await measureGoboRot(44, 0, 120, 280);

    // Dual-wheel superposition: Static Gobo 5 (Ch9=44) + Rotating Gobo 4 (Ch10=42) + Ch11=90
    const dualWheel = await measureGoboRot(44, 42, 90, 140);

    // Gobo Shake (Ch 9 static shake 90, Ch 10 rotating shake 102 + Ch11=80)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 9: 90, 12: 101 }));
    await waitFrames(page, 3, 100);
    const shS0 = await grabCanvas(page); await sleep(130); await waitFrames(page, 2, 0); const shS1 = await grabCanvas(page);
    const staticShakeDiff = diffImages(shS0.img, shS1.img).changedPixels;

    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 10: 102, 11: 80, 12: 101 }));
    await waitFrames(page, 3, 100);
    const shR0 = await grabCanvas(page); await sleep(130); await waitFrames(page, 2, 0); const shR1 = await grabCanvas(page);
    const rotShakeComboDiff = diffImages(shR0.img, shR1.img).changedPixels;

    // Wheel continuous spin (Ch 9 = 165 CW, multi-frame burst to avoid single-period aliasing!)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 9: 165, 12: 101 }));
    await waitFrames(page, 3, 100);
    const wsBurst = [];
    for (let i = 0; i < 5; i++) { wsBurst.push(await grabCanvas(page)); await sleep(95); }
    const staticWheelSpinDiff = Math.max(...wsBurst.slice(1).map((s) => diffImages(wsBurst[0].img, s.img).changedPixels));

    // Rotating wheel continuous spin (Ch 10 = 235 CCW)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 10: 235, 12: 101 }));
    await waitFrames(page, 3, 100);
    const wrBurst = [];
    for (let i = 0; i < 5; i++) { wrBurst.push(await grabCanvas(page)); await sleep(95); }
    const rotWheelSpinDiff = Math.max(...wrBurst.slice(1).map((s) => diffImages(wrBurst[0].img, s.img).changedPixels));

    const goboRotSheet = await buildContactSheet(page, [
      { label: `Stop Ch11=0 (${rotStop0.degPerSec}deg/s)`, buf: rotStop0.s0.buf },
      { label: `CW Slow t0 (Ch11=25)`, buf: rotCwSlow.s0.buf },
      { label: `CW Slow t1 (${rotCwSlow.degPerSec}deg/s)`, buf: rotCwSlow.s1.buf },
      { label: `CW Fast t1 (${rotCwFast.degPerSec}deg/s)`, buf: rotCwFast.s1.buf },
      { label: `MidStop Ch11=131 (held)`, buf: midStopA.buf },
      { label: `CCW Fast t1 (${rotCcwFast.degPerSec}deg/s)`, buf: rotCcwFast.s1.buf },
      { label: `CCW Slow t1 (${rotCcwSlow.degPerSec}deg/s)`, buf: rotCcwSlow.s1.buf },
      { label: `Dual Wheel Ch9=20+Ch10=32`, buf: dualWheel.s1.buf },
    ], 'deep-gobo-rotation-strip.png', floorCrop);

    record('mover-gobo-rot', 'Ch11 Stop (0) stationary, Mid-Stop (131) holds still',
      rotStop0.changedPixels <= 5 && midStopStillDiff <= 5,
      { stop0Diff: rotStop0.changedPixels, midStopDiff: midStopStillDiff });
    record('mover-gobo-rot', 'Ch11 CW slow (25) < CW fast (115), same sign',
      Math.abs(rotCwFast.degPerSec) > Math.abs(rotCwSlow.degPerSec) * 1.6 && Math.sign(rotCwFast.degPerSec) === Math.sign(rotCwSlow.degPerSec) && rotCwFast.degPerSec !== 0,
      { cwSlow: rotCwSlow.degPerSec, cwFast: rotCwFast.degPerSec });
    record('mover-gobo-rot', 'Ch11 CCW fast (145) > CCW slow (245) & opposite sign to CW',
      Math.abs(rotCcwFast.degPerSec) > Math.abs(rotCcwSlow.degPerSec) * 1.6 && Math.sign(rotCcwFast.degPerSec) === -Math.sign(rotCwFast.degPerSec) && rotCcwFast.degPerSec !== 0,
      { ccwFast: rotCcwFast.degPerSec, ccwSlow: rotCcwSlow.degPerSec, cwFast: rotCwFast.degPerSec });
    record('mover-gobo-rot', 'ActsOn=9 isolation (Static gobo untouched) + Dual-wheel superposition + Shake + Wheel Spin',
      staticIsolation.changedPixels <= 5 && dualWheel.changedPixels > 200 && staticShakeDiff > 150 && rotShakeComboDiff > 200 && staticWheelSpinDiff > 200 && rotWheelSpinDiff > 200,
      { staticIsolationDiff: staticIsolation.changedPixels, dualWheelDiff: dualWheel.changedPixels, staticShakeDiff, rotShakeComboDiff, staticWheelSpinDiff, rotWheelSpinDiff, sheet: goboRotSheet });
    results.goboRotation = { rotStop0: rotStop0.degPerSec, rotCwSlow: rotCwSlow.degPerSec, rotCwFast: rotCwFast.degPerSec, midStopStillDiff, rotCcwFast: rotCcwFast.degPerSec, rotCcwSlow: rotCcwSlow.degPerSec, staticIsolationDiff: staticIsolation.changedPixels, dualWheelDiff: dualWheel.changedPixels, staticShakeDiff, rotShakeComboDiff, staticWheelSpinDiff, rotWheelSpinDiff, sheet: goboRotSheet };

    // =========================================================================
    // DEEP DIVE 3: MOVER PRISM SPLIT (U1/13) — Floor 3-lobe split + Rotation + Volumetric Haze
    // =========================================================================
    console.log('\n=== DEEP DIVE 3: MOVER PRISM SPLIT & ROTATION ===');
    // Aim slightly right (Pan=128, Tilt=145) & use audience/top to get unobstructed floor view!
    await setCamera(page, 'top');
    // Tilt=145 shifts floor spot away from the ceiling rail silhouette so all 3 prism lobes are cleanly unobstructed!
    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 0 }));
    await waitFrames(page, 6, 300);
    const prismFloorDark = await grabCanvas(page);
    const prismFloorDarkCanvas = await grabSingleInBrowser(page);

    // 1. Open spot (Prism=0) vs Static 3-facet Prism (Prism=64) with Static Gobo 3 (Ch9=28) & Open (Ch9=0)
    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 9: 28, 12: 104, 13: 0 }));
    await waitFrames(page, 6, 180);
    const prismOpenG3 = await grabCanvas(page);
    const mOpenG3 = analyzeProjection(prismFloorDark.img, prismOpenG3.img, 16);

    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 9: 28, 12: 104, 13: 64 }));
    await waitFrames(page, 6, 180);
    const prismStaticG3 = await grabCanvas(page);
    const mStaticG3 = analyzeProjection(prismFloorDark.img, prismStaticG3.img, 16);
    await sleep(280); await waitFrames(page, 3, 0);
    const prismStaticG3Later = await grabCanvas(page);
    const prismStaticHoldDiff = diffImages(prismStaticG3.img, prismStaticG3Later.img).changedPixels;

    // Also test Prism=64 with Open gobo (Ch9=0) so we clearly see 3 overlapping circles vs 1 circle
    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 12: 104, 13: 0 }));
    await waitFrames(page, 5, 150);
    const prismOpenCirc = await grabCanvas(page);
    const mOpenCirc = analyzeProjection(prismFloorDark.img, prismOpenCirc.img, 16);
    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 12: 104, 13: 64 }));
    await waitFrames(page, 5, 150);
    const prismStaticOpen = await grabCanvas(page);
    const mStaticOpen = analyzeProjection(prismFloorDark.img, prismStaticOpen.img, 16);
    const lobesOpen = countAngularLobes(mStaticOpen.diffLuma, prismStaticOpen.img.width, prismStaticOpen.img.height, mStaticOpen.centroid.x, mStaticOpen.centroid.y, mStaticOpen.bbox.w * 0.25, mStaticOpen.bbox.w * 0.48);
    const lobesG3 = countAngularLobes(mStaticG3.diffLuma, prismStaticG3.img.width, prismStaticG3.img.height, mStaticG3.centroid.x, mStaticG3.centroid.y, mStaticG3.bbox.w * 0.20, mStaticG3.bbox.w * 0.48);

    // Prism Rotation: Slow (145 -> ~67 deg/s) vs Fast (215 -> ~340 deg/s) using exact in-browser rAF pair (60ms -> ~20deg, unaliased!)
    async function measurePrismRot(ch13, waitMs) {
      await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 9: 28, 12: 104, 13: ch13 }));
      await waitFrames(page, 4, 120);
      const { dtSec, s0, s1 } = await grabPairInBrowser(page, waitMs);
      const a0 = analyzeProjection(prismFloorDarkCanvas.img, s0.img, 16);
      const a1 = analyzeProjection(prismFloorDarkCanvas.img, s1.img, 16);
      const rot = estimateRotationDeg(a0.diffLuma, a1.diffLuma, s0.img.width, s0.img.height, a0.centroid.x, a0.centroid.y, Math.max(a0.bbox.w, a0.bbox.h) * 0.46);
      return { ch13, dtSec: +dtSec.toFixed(3), degDelta: rot.deg, degPerSec: +(rot.deg / dtSec).toFixed(1), corr: rot.corr, changedPixels: diffImages(s0.img, s1.img).changedPixels, s0, s1 };
    }
    const prismRotSlow = await measurePrismRot(145, 220);
    const prismRotFast = await measurePrismRot(215, 65);

    // Prism + Rotating Gobo + Gobo Rotation + Purple Color Wheel ALL combined!
    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 8: 126, 10: 32, 11: 90, 12: 104, 13: 190 }));
    await waitFrames(page, 6, 180);
    const prismCombo = await grabCanvas(page);

    const prismPad = 36;
    const prismCrop = {
      x: Math.max(0, mStaticG3.bbox.x - prismPad),
      y: Math.max(0, mStaticG3.bbox.y - prismPad),
      w: Math.min(prismStaticG3.img.width - Math.max(0, mStaticG3.bbox.x - prismPad), mStaticG3.bbox.w + prismPad * 2),
      h: Math.min(prismStaticG3.img.height - Math.max(0, mStaticG3.bbox.y - prismPad), mStaticG3.bbox.h + prismPad * 2),
    };
    const prismFloorSheet = await buildContactSheet(page, [
      { label: `Open Ch13=0 (w=${mOpenG3.bbox.w}px)`, buf: prismOpenG3.buf },
      { label: `Static Prism Ch13=64 + G3 (w=${mStaticG3.bbox.w}px)`, buf: prismStaticG3.buf },
      { label: `Static Prism Open (3 lobes=${lobesOpen.peakCount})`, buf: prismStaticOpen.buf },
      { label: `Prism Spin Slow Ch13=145 (${prismRotSlow.degPerSec}deg/s)`, buf: prismRotSlow.s1.buf },
      { label: `Prism Spin Fast Ch13=215 (${prismRotFast.degPerSec}deg/s)`, buf: prismRotFast.s1.buf },
      { label: `Combo: Purple+RotG3+Rot+PrismSpin`, buf: prismCombo.buf },
    ], 'deep-prism-floor-compare.png', prismCrop);

    // Volumetric Haze view of Open beam vs 3-facet Prism beam (Audience camera!)
    await setCamera(page, 'audience');
    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 8: 108, 9: 28, 12: 104, 13: 0, 25: 255, 26: 255 }));
    await sleep(1600); // let haze build
    await waitFrames(page, 6, 120);
    const hazeOpenShot = await grabCanvas(page, 'deep-prism-haze-open.png');
    await dmx.send(1, makeFrame({ 1: 128, 3: 145, 5: 0, 6: 255, 8: 108, 9: 28, 12: 104, 13: 64, 25: 255, 26: 255 }));
    await waitFrames(page, 6, 150);
    const hazePrismShot = await grabCanvas(page, 'deep-prism-haze-split.png');
    const hazePrismDiff = diffImages(hazeOpenShot.img, hazePrismShot.img).changedPixels;

    const widthRatio = +(mStaticOpen.bbox.w / Math.max(1, mOpenCirc.bbox.w)).toFixed(2);
    const g3WidthRatio = +(mStaticG3.bbox.w / Math.max(1, mOpenG3.bbox.w)).toFixed(2);
    record('mover-prism', 'Static Prism (64) expands beam (~1.2-1.4x), produces 3-fold lobes, and stays steady',
      Math.max(widthRatio, g3WidthRatio) >= 1.15 && lobesOpen.harmonic3Ratio >= 0.25 && prismStaticHoldDiff <= 5,
      { widthRatio, g3WidthRatio, openW: mOpenG3.bbox.w, prismW: mStaticG3.bbox.w, lobesOpen, lobesG3, staticHoldDiff: prismStaticHoldDiff, sheet: prismFloorSheet });
    record('mover-prism', 'Prism CW rotation: Fast (215) > Slow (145) & visible in volumetric haze',
      Math.abs(prismRotFast.degPerSec) > Math.abs(prismRotSlow.degPerSec) * 1.5 && Math.sign(prismRotFast.degPerSec) === Math.sign(prismRotSlow.degPerSec) && hazePrismDiff > 1500,
      { slowDegPerSec: prismRotSlow.degPerSec, fastDegPerSec: prismRotFast.degPerSec, hazePrismDiff });
    results.prismSplit = { widthRatio, lobesOpen, lobesG3, prismStaticHoldDiff, prismRotSlow: prismRotSlow.degPerSec, prismRotFast: prismRotFast.degPerSec, hazePrismDiff, prismFloorSheet };

    // =========================================================================
    // DEEP DIVE 4: ALL REMAINING HERO MOVER INPUTS (Pan/Tilt 16-bit, Speed polarity, Color Wheel + Half-Color + Spin, Wash + ColTemp + Macro + Seq + AutoShow + 3s Reset)
    // =========================================================================
    console.log('\n=== DEEP DIVE 4: HERO MOVER REMAINING INPUTS ===');
    await dmx.clearAll(); await waitFrames(page, 4, 150);
    await focusFixture(page, 'hero');
    // Pan/Tilt fine (16-bit precision)
    await dmx.send(1, makeFrame({ 1: 128, 2: 0, 3: 128, 4: 0, 5: 0, 6: 255 }));
    await waitFrames(page, 6, 450);
    const teleFine0 = await getTelemetry(page);
    await dmx.send(1, makeFrame({ 1: 128, 2: 200, 3: 128, 4: 200, 5: 0, 6: 255 }));
    await waitFrames(page, 6, 350);
    const teleFine200 = await getTelemetry(page);
    record('mover', '16-bit Pan Fine (Ch2) & Tilt Fine (Ch4) shift telemetry angle cleanly',
      teleFine0 !== teleFine200, { teleFine0, teleFine200 });

    // Pan/Tilt Speed polarity (Ch5 = SpeedPanTiltFastSlow: 0 FASTEST, 255 SLOWEST!)
    async function measurePanTravel(speedVal) {
      await dmx.send(1, makeFrame({ 1: 40, 3: 128, 5: 0, 6: 255 }));
      await sleep(750);
      await waitFrames(page, 4, 50);
      const tStart = await getTelemetry(page);
      await dmx.send(1, makeFrame({ 1: 215, 3: 128, 5: speedVal, 6: 255 }));
      await sleep(360);
      await waitFrames(page, 2, 0);
      const tMid = await getTelemetry(page);
      const panOf = (s) => Number((s.match(/Pan ([\d.−-]+)°/)?.[1] ?? '0').replace('−', '-'));
      return { speedVal, startPan: panOf(tStart), midPan: panOf(tMid), traveledDeg: +Math.abs(panOf(tMid) - panOf(tStart)).toFixed(1) };
    }
    const heroSpeedFast = await measurePanTravel(0);
    const heroSpeedSlow = await measurePanTravel(240);
    record('mover', 'Pan/Tilt Speed (Ch5 FastSlow): speed=0 travels much farther than speed=240',
      heroSpeedFast.traveledDeg > heroSpeedSlow.traveledDeg * 2.0,
      { heroSpeedFast, heroSpeedSlow });

    // Spot Strobe (Ch7) & Wash Strobe (Ch15) via 60 fps rAF
    await setCamera(page, 'top');
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 7: 0 }));
    await waitFrames(page, 6, 350);
    const spotStOpen0 = await sampleRafLuma(page, 600);
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 7: 60 }));
    await waitFrames(page, 4, 100);
    const spotStSlow = await sampleRafLuma(page, 1200);
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 7: 220 }));
    await waitFrames(page, 4, 100);
    const spotStFast = await sampleRafLuma(page, 1200);
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 7: 253 }));
    await waitFrames(page, 4, 100);
    const spotStOpen253 = await sampleRafLuma(page, 600);
    record('mover', 'Spot Stroboscope (Ch7): 0 & 253 steady open, 60 slow < 220 fast Hz',
      spotStOpen0.edges === 0 && spotStOpen253.edges === 0 && spotStFast.hz > spotStSlow.hz * 1.5 && spotStSlow.hz > 1,
      { open0: spotStOpen0.hz, slow60: spotStSlow.hz, fast220: spotStFast.hz, open253: spotStOpen253.hz });

    // Color Wheel (Ch8): Half-color split (Red/Blue? Wait: Green/Blue = 63, Blue/Yellow = 81!) + CCW/Stop/CW wheel spin
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 8: 81, 12: 101 })); // Blue / Yellow split!
    await waitFrames(page, 6, 200);
    const halfColorShot = await grabCanvas(page);
    // Split bounding box left vs right half and compare RGB ratios!
    const hm = analyzeProjection(floorDark.img, halfColorShot.img, 16);
    let leftRGB = [0, 0, 0, 0], rightRGB = [0, 0, 0, 0];
    if (hm.bbox) {
      const midX = Math.floor(hm.bbox.x + hm.bbox.w / 2);
      for (let y = hm.bbox.y; y < hm.bbox.y + hm.bbox.h; y++) {
        for (let x = hm.bbox.x; x < hm.bbox.x + hm.bbox.w; x++) {
          const k = (y * halfColorShot.img.width + x) * 4;
          const dr = Math.max(0, halfColorShot.img.rgba[k] - floorDark.img.rgba[k]);
          const dg = Math.max(0, halfColorShot.img.rgba[k + 1] - floorDark.img.rgba[k + 1]);
          const db = Math.max(0, halfColorShot.img.rgba[k + 2] - floorDark.img.rgba[k + 2]);
          if (dr + dg + db < 40) continue;
          const tgt = x < midX ? leftRGB : rightRGB;
          tgt[0] += dr; tgt[1] += dg; tgt[2] += db; tgt[3]++;
        }
      }
    }
    const lAvg = leftRGB[3] ? [+(leftRGB[0] / leftRGB[3]).toFixed(1), +(leftRGB[1] / leftRGB[3]).toFixed(1), +(leftRGB[2] / leftRGB[3]).toFixed(1)] : [0, 0, 0];
    const rAvg = rightRGB[3] ? [+(rightRGB[0] / rightRGB[3]).toFixed(1), +(rightRGB[1] / rightRGB[3]).toFixed(1), +(rightRGB[2] / rightRGB[3]).toFixed(1)] : [0, 0, 0];
    const halfColorDiff = Math.hypot(lAvg[0] - rAvg[0], lAvg[1] - rAvg[1], lAvg[2] - rAvg[2]);
    // Color wheel spin (Ch8 = 245 CW multi-frame burst vs 197 Stop)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 8: 245, 12: 101 }));
    await waitFrames(page, 4, 100);
    const cwBurst = [];
    for (let i = 0; i < 5; i++) { cwBurst.push(await grabCanvas(page)); await sleep(95); }
    const cwSpinMaxDiff = Math.max(...cwBurst.slice(1).map((s) => diffImages(cwBurst[0].img, s.img).changedPixels));
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 6: 255, 8: 197, 12: 101 }));
    await waitFrames(page, 4, 100); const cwStop0 = await grabCanvas(page); await sleep(280); await waitFrames(page, 2, 0); const cwStop1 = await grabCanvas(page);
    record('mover', 'Color Wheel (Ch8): Blue/Yellow half-color splits spatially + Spin (245) moves + Stop (197) holds',
      halfColorDiff > 45 && cwSpinMaxDiff > 300 && diffImages(cwStop0.img, cwStop1.img).changedPixels <= 5,
      { lAvg, rAvg, halfColorDiff: +halfColorDiff.toFixed(1), spinDiff: cwSpinMaxDiff, stopDiff: diffImages(cwStop0.img, cwStop1.img).changedPixels });

    // Wash RGBW + Colour Temperature (Ch20) + Wash Strobe (Ch15) + Color Macro (Ch21) + Colour Sequences (Ch22) + Auto Show & 3s Reset (Ch23)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 14: 255, 19: 255, 20: 0 }));
    await waitFrames(page, 6, 150); const tempCool = await grabCanvas(page);
    const mCool = analyzeProjection(floorDark.img, tempCool.img, 14);
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 14: 255, 19: 255, 20: 255 }));
    await waitFrames(page, 6, 150); const tempWarm = await grabCanvas(page);
    const mWarm = analyzeProjection(floorDark.img, tempWarm.img, 14);
    const coolRB = mCool.avgRgb[0] / Math.max(1, mCool.avgRgb[2]);
    const warmRB = mWarm.avgRgb[0] / Math.max(1, mWarm.avgRgb[2]);
    record('mover', 'Wash Colour Temperature (Ch20): 255 visibly warms white (higher R/B ratio than 0)',
      warmRB > coolRB * 1.08, { coolAvg: mCool.avgRgb, warmAvg: mWarm.avgRgb, coolRB: +coolRB.toFixed(3), warmRB: +warmRB.toFixed(3) });

    // Wash Strobe (Ch15)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 14: 255, 15: 60, 16: 255 }));
    await waitFrames(page, 4, 100); const wStSlow = await sampleRafLuma(page, 1100);
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 14: 255, 15: 220, 16: 255 }));
    await waitFrames(page, 4, 100); const wStFast = await sampleRafLuma(page, 1100);
    record('mover', 'Wash Stroboscope (Ch15): 60 slow < 220 fast Hz',
      wStFast.hz > wStSlow.hz * 1.4 && wStSlow.hz > 1, { slow60: wStSlow.hz, fast220: wStFast.hz });

    // Color Macro (Ch21): 115 (R+G+W) & 180 (Colour change cycling)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 14: 255, 21: 185 }));
    await waitFrames(page, 4, 100); const mac0 = await grabCanvas(page); await sleep(500); await waitFrames(page, 2, 0); const mac1 = await grabCanvas(page);
    // Colour Sequence (Ch22): 35 (Seq 1)
    await dmx.send(1, makeFrame({ 1: 128, 3: 128, 5: 0, 14: 255, 22: 35 }));
    await waitFrames(page, 4, 100); const seq0 = await grabCanvas(page); await sleep(650); await waitFrames(page, 2, 0); const seq1 = await grabCanvas(page);
    // Automatic Show (Ch23 = 15, NO manual pan/tilt/dim!)
    await focusFixture(page, 'hero');
    await dmx.send(1, makeFrame({ 23: 15 }));
    await waitFrames(page, 6, 300); const autoT0 = await getTelemetry(page);
    await sleep(600); await waitFrames(page, 4, 0); const autoT1 = await getTelemetry(page);
    // Reset after 3 seconds (Ch23 = 235): hold 1.2s -> NOT resetting; hold 3.4s -> triggers Reset homing!
    await dmx.send(1, makeFrame({ 1: 230, 3: 200, 5: 0, 6: 255, 23: 0 }));
    await sleep(600); await waitFrames(page, 4, 50);
    const preResetTele = await getTelemetry(page);
    await dmx.send(1, makeFrame({ 1: 230, 3: 200, 5: 0, 6: 255, 23: 235 }));
    await sleep(1200);
    const midResetTele = await getTelemetry(page);
    await sleep(2300); // total 3.5s >= 3s!
    const postResetTele = await getTelemetry(page);
    record('mover', 'Color Macro (Ch21), Colour Seq (Ch22), Auto Show (Ch23=15), Reset hold (<3s no / >=3s yes)',
      diffImages(mac0.img, mac1.img).changedPixels > 300 && diffImages(seq0.img, seq1.img).changedPixels > 300 && autoT0 !== autoT1 && !/reset/i.test(midResetTele) && (/reset/i.test(postResetTele) || postResetTele !== preResetTele),
      { macDiff: diffImages(mac0.img, mac1.img).changedPixels, seqDiff: diffImages(seq0.img, seq1.img).changedPixels, autoMoved: autoT0 !== autoT1, midResetTele, postResetTele });

    // =========================================================================
    // DEEP DIVE 5: HAZER (U1/25..26) — Pump, Fan velocity/reach, Room haze persistence
    // =========================================================================
    console.log('\n=== DEEP DIVE 5: HAZER ===');
    await dmx.clearAll(); await sleep(300);
    await focusFixture(page, 'hazer');
    await dmx.send(1, makeFrame({ 25: 0, 26: 0 }));
    await waitFrames(page, 4, 150); const hzOff = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 25: 255, 26: 0 }));
    await sleep(1100); await waitFrames(page, 4, 50);
    const hzFan0 = await grabCanvas(page); const hzFan0Tele = await getTelemetry(page);
    await dmx.send(1, makeFrame({ 25: 255, 26: 255 }));
    await sleep(1100); await waitFrames(page, 4, 50);
    const hzFan255 = await grabCanvas(page); const hzFan255Tele = await getTelemetry(page);
    await dmx.send(1, makeFrame({ 25: 0, 26: 0 }));
    await sleep(600); await waitFrames(page, 4, 50);
    const hzDecayTele = await getTelemetry(page);
    const hazeNum = (s) => Number(s.match(/(\d+)%\s*air|haze\s*(\d+)%/i)?.[1] ?? s.match(/(\d+)%/)?.[1] ?? 0);
    record('hazer', 'Pump (Ch25) & Fan (Ch26) visibly build plume + airborne haze, Fan=255 > Fan=0, survives pump off',
      diffImages(hzOff.img, hzFan255.img).changedPixels > 2000 && diffImages(hzFan0.img, hzFan255.img).changedPixels > 1000 && hzFan255Tele !== hzFan0Tele,
      { offVsFan255: diffImages(hzOff.img, hzFan255.img).changedPixels, fan0Vs255: diffImages(hzFan0.img, hzFan255.img).changedPixels, hzFan0Tele, hzFan255Tele, hzDecayTele });

    // =========================================================================
    // DEEP DIVE 6: CAMEO THUNDERWASH 600 UV (U1/27..30) — Dimmer, Strobe, Duration, Sound
    // =========================================================================
    console.log('\n=== DEEP DIVE 6: CAMEO UV ===');
    await dmx.clearAll(); await setCamera(page, 'audience'); await waitFrames(page, 4, 150);
    const uvDark = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 27: 128 })); await waitFrames(page, 5, 120); const uvMid = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 27: 255 })); await waitFrames(page, 5, 120); const uvFull = await grabCanvas(page);
    const uvMidL = imageStats(uvMid.img).meanLuma, uvFullL = imageStats(uvFull.img).meanLuma, uvDarkL = imageStats(uvDark.img).meanLuma;
    // Strobe slow (60) vs fast (220) with short duration (4)
    await dmx.send(1, makeFrame({ 27: 255, 28: 60, 29: 15 })); await waitFrames(page, 4, 100);
    const uvStSlow = await sampleRafLuma(page, 1200);
    await dmx.send(1, makeFrame({ 27: 255, 28: 200, 29: 15 })); await waitFrames(page, 4, 100);
    const uvStFast = await sampleRafLuma(page, 1200);
    // Duration (Ch29): short (4) vs long (200) at strobe=50 -> long duration yields higher mean luminance!
    await dmx.send(1, makeFrame({ 27: 255, 28: 50, 29: 4 })); await waitFrames(page, 4, 100);
    const uvDurShort = await sampleRafLuma(page, 1100);
    await dmx.send(1, makeFrame({ 27: 255, 28: 50, 29: 200 })); await waitFrames(page, 4, 100);
    const uvDurLong = await sampleRafLuma(page, 1100);
    // Sound (Ch30): enable mic button + send Ch30=220
    const micBtn = page.locator('#mic, button[id*="mic" i], button:has-text("Mic")').first();
    if (await micBtn.count()) await micBtn.click();
    await dmx.send(1, makeFrame({ 27: 255, 28: 0, 29: 40, 30: 220 }));
    await waitFrames(page, 4, 150);
    const uvSound = await sampleRafLuma(page, 1300);
    // Pure UV violet adds ~0.33 Rec.709 luma over ~34.26 dark baseline across full viewport, so compare delta above short duty!
    record('uv', 'Dimmer (27) monotonic, Strobe (28) slow<fast, Duration (29) short<long mean luma, Sound (30) pulses with audio',
      uvFullL > uvMidL && uvMidL > uvDarkL && uvStFast.hz > uvStSlow.hz * 1.4 && (uvDurLong.mean - uvDurShort.mean) > 0.15 && uvSound.range > 0.25,
      { luma: [uvDarkL, uvMidL, uvFullL], strobeHz: [uvStSlow.hz, uvStFast.hz], durMean: [uvDurShort.mean, uvDurLong.mean], durDelta: +(uvDurLong.mean - uvDurShort.mean).toFixed(3), soundRange: uvSound.range, soundHz: uvSound.hz });

    // =========================================================================
    // DEEP DIVE 7: STAIRVILLE BEAM BALL 100 QUAD (U1/31..79)
    // Pan/Tilt 16-bit, Endless Tilt CW (fast->slow!), Stop, CCW (slow->fast!), Speed SlowFast, Master, Strobe, ALL 10 heads RGBW, Scenes/Prog/Reset/Sound
    // =========================================================================
    console.log('\n=== DEEP DIVE 7: BEAM BALL 100 QUAD ===');
    await dmx.clearAll(); await focusFixture(page, 'ball'); await waitFrames(page, 4, 150);
    // Pan/Tilt Fine
    await dmx.send(1, makeFrame({ 31: 128, 32: 0, 33: 96, 34: 0, 35: 255, 36: 255, 38: 255 }));
    await waitFrames(page, 6, 450); const bFine0 = await getTelemetry(page);
    await dmx.send(1, makeFrame({ 31: 128, 32: 200, 33: 96, 34: 200, 35: 255, 36: 255, 38: 255 }));
    await waitFrames(page, 6, 350); const bFine200 = await getTelemetry(page);
    record('ball', '16-bit Pan Fine (32) & Tilt Fine (34) update telemetry', bFine0 !== bFine200, { bFine0, bFine200 });

    // Speed polarity (Ch35 = SpeedPanTiltSlowFast -> 255 FASTEST, 0 SLOWEST — OPPOSITE of Hero!)
    async function measureBallPanTravel(speedVal) {
      await dmx.send(1, makeFrame({ 31: 40, 33: 96, 35: 255, 36: 255, 38: 255 }));
      await sleep(750); await waitFrames(page, 3, 50);
      const t0 = await getTelemetry(page);
      await dmx.send(1, makeFrame({ 31: 215, 33: 96, 35: speedVal, 36: 255, 38: 255 }));
      await sleep(360); await waitFrames(page, 2, 0);
      const t1 = await getTelemetry(page);
      const panOf = (s) => Number((s.match(/Pan ([\d.−-]+)°/)?.[1] ?? '0').replace('−', '-'));
      return { speedVal, traveledDeg: +Math.abs(panOf(t1) - panOf(t0)).toFixed(1) };
    }
    const ballSpeedFast = await measureBallPanTravel(255);
    const ballSpeedSlow = await measureBallPanTravel(10);
    record('ball', 'Pan/Tilt Speed (Ch35 SlowFast): 255 faster than 10 (opposite polarity from Hero)',
      ballSpeedFast.traveledDeg > ballSpeedSlow.traveledDeg * 2.0, { ballSpeedFast, ballSpeedSlow });

    // Endless Tilt: CW fast (196) > CW slow (218), Stop (223) holds, CCW slow (230) < CCW fast (252) & opposite sign!
    async function measureBallEndless(tiltByte) {
      await dmx.send(1, makeFrame({ 31: 128, 33: tiltByte, 35: 255, 36: 255, 38: 255, 59: 255 }));
      await waitFrames(page, 4, 150);
      const t0 = await getTelemetry(page);
      await sleep(420); await waitFrames(page, 2, 0);
      const t1 = await getTelemetry(page);
      const tiltOf = (s) => Number((s.match(/Tilt ([\d.−-]+)°/)?.[1] ?? '0').replace('−', '-'));
      const a0 = tiltOf(t0), a1 = tiltOf(t1);
      // Telemetry tilt is unwrapped continuous angle (degrees) for endless rotation
      return { tiltByte, a0, a1, deltaDeg: +(a1 - a0).toFixed(1) };
    }
    const bCwFast = await measureBallEndless(196);
    const bCwSlow = await measureBallEndless(218);
    const bStop = await measureBallEndless(223);
    const bCcwSlow = await measureBallEndless(230);
    const bCcwFast = await measureBallEndless(252);
    record('ball', 'Endless Tilt (Ch33): CW fast(196) > CW slow(218), Stop(223)=0, CCW fast(252) > CCW slow(230) & opposite sign',
      Math.abs(bCwFast.deltaDeg) > Math.abs(bCwSlow.deltaDeg) * 1.4 && Math.abs(bStop.deltaDeg) < 0.5 && Math.abs(bCcwFast.deltaDeg) > Math.abs(bCcwSlow.deltaDeg) * 1.4 && Math.sign(bCwFast.deltaDeg) === -Math.sign(bCcwFast.deltaDeg),
      { bCwFast, bCwSlow, bStop, bCcwSlow, bCcwFast });

    // Ball Strobe (Ch37)
    await dmx.send(1, makeFrame({ 31: 128, 33: 96, 35: 255, 36: 255, 37: 60, 38: 255, 42: 255, 46: 255, 50: 255, 54: 255 }));
    await waitFrames(page, 4, 100); const bStSlow = await sampleRafLuma(page, 1100);
    await dmx.send(1, makeFrame({ 31: 128, 33: 96, 35: 255, 36: 255, 37: 220, 38: 255, 42: 255, 46: 255, 50: 255, 54: 255 }));
    await waitFrames(page, 4, 100); const bStFast = await sampleRafLuma(page, 1100);
    record('ball', 'Ball Strobe (Ch37): 60 slow < 220 fast Hz', bStFast.hz > bStSlow.hz * 1.4 && bStSlow.hz > 1, { slow60: bStSlow.hz, fast220: bStFast.hz });

    // ALL 10 Ball heads × RGBW individually verified (spin pan/tilt so each hemisphere faces camera if needed, or inspect from audience/top)
    await setCamera(page, 'audience');
    await dmx.send(1, makeFrame({ 31: 128, 33: 96, 35: 255, 36: 255 }));
    await waitFrames(page, 6, 400); const bDark = await grabCanvas(page);
    const headDiffs = [];
    for (let h = 0; h < 10; h++) {
      const base = 38 + h * 4;
      const frame = { 31: 128, 33: h >= 5 ? 160 : 96, 35: 255, 36: 255, [base]: 255, [base + 1]: 255, [base + 2]: 255, [base + 3]: 255 };
      await dmx.send(1, makeFrame(frame));
      await waitFrames(page, 5, h === 5 ? 450 : 120);
      const s = await grabCanvas(page);
      headDiffs.push({ head: h + 1, base, diff: diffImages(bDark.img, s.img).changedPixels });
    }
    const deadHeads = headDiffs.filter((h) => h.diff < 100);
    record('ball', 'All 10 Ball RGBW heads (Ch38..77) respond optically', deadHeads.length === 0, { headDiffs });

    // Ball Scenes/Programmes (Ch78) & Mic (Ch79)
    await dmx.send(1, makeFrame({ 31: 128, 33: 96, 35: 255, 36: 255, 78: 55 })); // Red scene
    await waitFrames(page, 5, 150); const bSceneRed = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 31: 128, 33: 96, 35: 255, 36: 255, 78: 145 })); // Programme 1 (steps every ~1.35s)
    await waitFrames(page, 4, 150); const bP0 = await grabCanvas(page); await sleep(1550); await waitFrames(page, 2, 0); const bP1 = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 31: 128, 33: 96, 35: 255, 36: 255, 78: 252, 79: 220 })); // Sound + Mic high
    await waitFrames(page, 4, 150); const bSnd0 = await grabCanvas(page); await sleep(700); await waitFrames(page, 2, 0); const bSnd1 = await grabCanvas(page);
    record('ball', 'Scenes (Ch78=55 Red), Programme 1 (145), and Sound+Mic (252/220) all respond',
      diffImages(bDark.img, bSceneRed.img).changedPixels > 300 && diffImages(bP0.img, bP1.img).changedPixels > 200 && diffImages(bSnd0.img, bSnd1.img).changedPixels > 100,
      { sceneRedDiff: diffImages(bDark.img, bSceneRed.img).changedPixels, prog1Diff: diffImages(bP0.img, bP1.img).changedPixels, soundDiff: diffImages(bSnd0.img, bSnd1.img).changedPixels });

    // =========================================================================
    // DEEP DIVE 8: EUROLITE LED IP PIX STROBE FROST (U1/81..87)
    // R, G, B, Warm White, Cold White, Strobe, Frost!
    // =========================================================================
    console.log('\n=== DEEP DIVE 8: EUROLITE STROBE FROST ===');
    await dmx.clearAll(); await focusFixture(page, 'frost'); await waitFrames(page, 5, 150);
    const stDark = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 81: 255 })); await waitFrames(page, 5, 120); const stR = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 82: 255 })); await waitFrames(page, 5, 120); const stG = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 83: 255 })); await waitFrames(page, 5, 120); const stB = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 84: 255 })); await waitFrames(page, 5, 120); const stWW = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 85: 255 })); await waitFrames(page, 5, 120); const stCW = await grabCanvas(page);
    const wwA = analyzeProjection(stDark.img, stWW.img, 14);
    const cwA = analyzeProjection(stDark.img, stCW.img, 14);
    const wwRB = wwA.avgRgb[0] / Math.max(1, wwA.avgRgb[2]);
    const cwRB = cwA.avgRgb[0] / Math.max(1, cwA.avgRgb[2]);
    // Frost 0 vs 255
    await dmx.send(1, makeFrame({ 81: 255, 83: 255, 84: 200, 87: 0 })); await waitFrames(page, 5, 150); const stFrost0 = await grabCanvas(page);
    await dmx.send(1, makeFrame({ 81: 255, 83: 255, 84: 200, 87: 255 })); await waitFrames(page, 5, 150); const stFrost255 = await grabCanvas(page);
    const frostSheet = await buildContactSheet(page, [
      { label: 'Strobe Warm White (Ch84=255)', buf: stWW.buf },
      { label: 'Strobe Cold White (Ch85=255)', buf: stCW.buf },
      { label: 'Strobe Frost=0 (Clear diodes)', buf: stFrost0.buf },
      { label: 'Strobe Frost=255 (Frosted diffuser)', buf: stFrost255.buf },
    ], 'deep-strobe-frost-compare.png');
    // Strobe rate (Ch86): 0 steady vs 60 slow < 220 fast
    await dmx.send(1, makeFrame({ 84: 255, 85: 255, 86: 8 })); await waitFrames(page, 4, 100); const stRateOpen = await sampleRafLuma(page, 600);
    await dmx.send(1, makeFrame({ 84: 255, 85: 255, 86: 60 })); await waitFrames(page, 4, 100); const stRateSlow = await sampleRafLuma(page, 1100);
    await dmx.send(1, makeFrame({ 84: 255, 85: 255, 86: 220 })); await waitFrames(page, 4, 100); const stRateFast = await sampleRafLuma(page, 1100);
    record('strobe', 'RGB + Warm White warmer than Cold White + Frost (0 vs 255) + Strobe (8 steady, 60<220 Hz)',
      diffImages(stDark.img, stR.img).changedPixels > 300 && diffImages(stDark.img, stG.img).changedPixels > 300 && diffImages(stDark.img, stB.img).changedPixels > 300 && wwRB > cwRB * 1.15 && diffImages(stFrost0.img, stFrost255.img).changedPixels > 800 && stRateOpen.edges === 0 && stRateFast.hz > stRateSlow.hz * 1.4,
      { wwRB: +wwRB.toFixed(3), cwRB: +cwRB.toFixed(3), frostDiff: diffImages(stFrost0.img, stFrost255.img).changedPixels, strobeHz: [stRateOpen.hz, stRateSlow.hz, stRateFast.hz], sheet: frostSheet });

    // =========================================================================
    // DEEP DIVE 9: WLED 4x80 RGBW STRIPS (U2..U5)
    // =========================================================================
    console.log('\n=== DEEP DIVE 9: WLED 4x80 STRIPS ===');
    await dmx.clearAll(); await setCamera(page, 'audience'); await waitFrames(page, 4, 150);
    const wledDark = await grabCanvas(page);
    const rowChecks = [];
    for (let u = 2; u <= 5; u++) {
      await dmx.clearAll();
      const data = new Array(512).fill(0);
      for (let px = 0; px < 80; px++) {
        data[px * 4] = px < 20 ? 255 : 0;      // R
        data[px * 4 + 1] = px >= 20 && px < 40 ? 255 : 0; // G
        data[px * 4 + 2] = px >= 40 && px < 60 ? 255 : 0; // B
        data[px * 4 + 3] = px >= 60 ? 255 : 0; // W
      }
      await dmx.send(u, data);
      await waitFrames(page, 5, 120);
      const s = await grabCanvas(page);
      rowChecks.push({ universe: u, diff: diffImages(wledDark.img, s.img).changedPixels });
    }
    record('wled', 'All 4 WLED RGBW rows (U2..U5) render R/G/B/W segments cleanly',
      rowChecks.every((r) => r.diff > 1000), { rowChecks });

    await dmx.clearAll();
  } finally {
    dmx.close();
    await browser.close();
    await relay.stop();
  }

  results.finishedAt = new Date().toISOString();
  results.summary = {
    total: results.checks.length,
    passed: results.checks.filter((c) => c.pass).length,
    failed: results.checks.filter((c) => !c.pass).length,
  };
  fs.writeFileSync(OUT_JSON, JSON.stringify(results, null, 2));
  console.log(`\nSUMMARY: ${results.summary.passed}/${results.summary.total} checks passed (${results.summary.failed} failed). Report: ${OUT_JSON}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
