// Screenshots of the laser in haze: node tools/shots.mjs <outdir> [scene ...]
// Starts server.mjs on free ports, fills the room with haze from the hazer (DMX),
// streams each laser scene over IDN to the server's unit, and shoots camera presets 1 and 2.
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../../theorylab/node_modules/playwright/index.mjs';
import { encodeIdn } from '../ilda.mjs';
import { LASER_SCENES, laserScene } from '../laser-scenes.mjs';

const [out = 'shots', ...picked] = process.argv.slice(2);
const scenes = picked.length ? picked : LASER_SCENES;
await mkdir(out, { recursive: true });

async function freeUdpPort() {
  const s = dgram.createSocket('udp4');
  await new Promise((r) => s.bind(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}
const idnPort = await freeUdpPort();
const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
  env: { ...process.env, RIG_PORT: '0', RIG_IDN_PORT: String(idnPort) },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const [line] = await once(createInterface({ input: server.stdout }), 'line');
const origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)[0];

const udp = dgram.createSocket('udp4');
let current = null;
let frameIndex = 0;
const sender = setInterval(() => {
  if (!current) return;
  const frame = laserScene(current, frameIndex / 30);
  for (const p of encodeIdn(frame, { channelId: 0, timestampUs: (frameIndex * 33333) >>> 0, configure: frameIndex % 30 === 0 }))
    udp.send(p, idnPort, '127.0.0.1');
  frameIndex++;
}, 1000 / 30);

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 160)));
await page.goto(origin + '/');
// Hazer on universe 1: channel 25 haze 40, channel 26 fan 90.
await page.evaluate(() => {
  const ws = new WebSocket('ws://' + location.host + '/dmx');
  const data = Array(512).fill(0);
  data[24] = 40;
  data[25] = 90;
  ws.onopen = () => setInterval(() => ws.send(JSON.stringify({ type: 'frame', source: 'haze', universe: 1, data })), 500);
});
await page.waitForTimeout(20000); // let the haze fill the room
for (const scene of scenes) {
  current = scene;
  for (const key of ['1', '2']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(1500);
    await page.locator('canvas#view').screenshot({ path: `${out}/${scene}-cam${key}.png` });
  }
  console.log('shot', scene);
}
clearInterval(sender);
udp.close();
await browser.close();
server.kill();
