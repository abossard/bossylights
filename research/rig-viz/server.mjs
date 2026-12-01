import http from 'node:http';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from './vendor/ws/wrapper.mjs';
import { parseQxf } from './qxf.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const scene = JSON.parse(await readFile(path.join(root, 'scene.json'), 'utf8'));
const occupied = new Set();
const fixtures = await Promise.all(
  scene.fixtures.map(async (spec) => {
    const parsed =
      spec.kind === 'pixels'
        ? pixelMode(spec)
        : parseQxf(await readFile(path.join(root, spec.file), 'utf8'), spec.mode);
    if (
      !Number.isInteger(spec.address) ||
      spec.address < 1 ||
      !Number.isInteger(spec.universe) ||
      spec.universe < 1 ||
      spec.address + parsed.channels.length - 1 > 512
    )
      throw Error('Invalid patch for ' + spec.name);
    for (const channel of parsed.channels) {
      const key = [spec.universe, spec.address + channel.offset].join('.');
      if (occupied.has(key)) throw Error('Overlapping address ' + key);
      occupied.add(key);
    }
    return { ...parsed, ...spec };
  }),
);

function pixelMode(spec) {
  if (!Number.isInteger(spec.pixels) || spec.pixels < 1 || spec.mode !== 'RGBW') {
    throw Error('Invalid pixel row ' + spec.name);
  }
  const colors = ['Red', 'Green', 'Blue', 'White'];
  return {
    manufacturer: 'WLED',
    model: spec.pixels + ' RGBW pixels',
    channels: Array.from({ length: spec.pixels * 4 }, (_, i) => ({
      offset: i,
      name: 'Pixel ' + (1 + Math.floor(i / 4)) + ' ' + colors[i % 4],
      preset: 'Intensity' + colors[i % 4],
    })),
  };
}

const deskFiles = new Map();
for (const name of ['fable', 'gemini']) {
  const candidates = [
    process.env.RIG_DESKS,
    path.resolve(root, '../386-apc-midi'),
    path.resolve(root, '../../../wip-386/research/386-apc-midi'),
  ].filter(Boolean);
  for (const base of candidates) {
    const file = path.join(base, name, 'prototype.html');
    if (
      await access(file).then(
        () => true,
        () => false,
      )
    ) {
      deskFiles.set(name, file);
      break;
    }
  }
}

const universes = new Set(fixtures.map((f) => f.universe));
const sources = new Map();
let serial = 0;
let newest = null;
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.qxf': 'application/xml',
  '.ico': 'image/x-icon',
};
const publicFiles = new Set([
  'index.html',
  'style.css',
  'scene.json',
  'app.mjs',
  'room.mjs',
  'cameras.mjs',
  'pixels.mjs',
  'dmx-client.mjs',
  'fixture-runtime.mjs',
  'fixture-model.mjs',
  'beams.mjs',
  'camera-pipeline.mjs',
  'vendor/three/three.module.min.js',
]);
function publicPath(name) {
  return (
    publicFiles.has(name) || /^(gobos|fixtures|fonts)\/[\w ./+()-]+\.(svg|png|qxf|woff2)$/u.test(name)
  );
}
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Bossylights-Rig', '1');
  res.setHeader('Access-Control-Allow-Origin', '*');
  const json = (value) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(value));
  };
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/rig') return json({ ...scene, fixtures, desks: [...deskFiles.keys()] });
    if (url.pathname === '/state')
      return json({
        newest,
        sources: Object.fromEntries(
          [...sources].map(([name, s]) => [
            name,
            Object.fromEntries([...s.frames].map(([u, v]) => [u, v.frame])),
          ]),
        ),
      });
    const name = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
    if (name.split('/').some((x) => x === '..' || x === '.')) {
      res.writeHead(404).end();
      return;
    }
    const desk = name.startsWith('desks/') && deskFiles.get(name.slice(6));
    if (!desk && !publicPath(name)) {
      res.writeHead(404).end();
      return;
    }
    const file = desk || path.join(root, name);
    const bytes = await readFile(file);
    res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});

const ws = new WebSocketServer({ noServer: true, maxPayload: 16384, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/dmx') {
    socket.destroy();
    return;
  }
  ws.handleUpgrade(req, socket, head, (client) => ws.emit('connection', client));
});
function publish(source, frame) {
  const text = JSON.stringify(frame);
  newest = frame.source;
  source.frames.set(frame.universe, { frame, text, serial: ++serial });
  source.times.push(performance.now());
  for (const client of ws.clients) if (client.readyState === WebSocket.OPEN) client.send(text);
}
// Five universes may arrive as a burst. Above the rolling limit keep the newest pending
// frame per universe. A stopped sender's final byte values still reach every viewer.
function drain(source) {
  clearTimeout(source.timer);
  source.timer = null;
  const now = performance.now();
  source.times = source.times.filter((t) => now - t < 1000);
  while (source.pending.size && source.times.length < 44) {
    const [u, frame] = source.pending.entries().next().value;
    source.pending.delete(u);
    publish(source, frame);
  }
  if (source.pending.size)
    source.timer = setTimeout(() => drain(source), Math.max(1, 1001 - (now - source.times[0])));
}
ws.on('connection', (client) => {
  const replay = [...sources.values()]
    .flatMap((s) => [...s.frames.values()])
    .sort((a, b) => a.serial - b.serial);
  for (const last of replay) client.send(last.text);
  client.on('error', () => {});
  client.on('message', (bytes, binary) => {
    let frame;
    try {
      if (!binary) frame = JSON.parse(bytes.toString());
    } catch {
      /* refused below */
    }
    if (
      frame?.type !== 'frame' ||
      typeof frame.source !== 'string' ||
      !frame.source.trim() ||
      frame.source.length > 80 ||
      !universes.has(frame.universe) ||
      !Array.isArray(frame.data) ||
      frame.data.length !== 512 ||
      !frame.data.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)
    ) {
      client.close(1008, 'Expected a source, patched universe and 512 DMX bytes');
      return;
    }
    if (!sources.has(frame.source))
      sources.set(frame.source, { frames: new Map(), pending: new Map(), times: [], timer: null });
    const source = sources.get(frame.source);
    source.pending.set(frame.universe, {
      type: 'frame',
      source: frame.source,
      universe: frame.universe,
      data: frame.data,
    });
    drain(source);
  });
});
const port = Number(process.env.RIG_PORT || 7477);
server.on('error', async (error) => {
  const origin = 'http://127.0.0.1:' + port;
  if (error.code === 'EADDRINUSE') {
    const response = await fetch(origin + '/rig', {
      method: 'HEAD',
      signal: AbortSignal.timeout(1500),
    }).catch(() => null);
    if (response?.headers.get('X-Bossylights-Rig') === '1') {
      console.log('Garage rig is already running at ' + origin);
      return;
    }
  }
  console.error('Could not start the rig at ' + origin + '. ' + error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () =>
  console.log('Garage rig at http://127.0.0.1:' + server.address().port),
);
