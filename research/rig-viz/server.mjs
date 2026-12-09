import dgram from 'node:dgram';
import http from 'node:http';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from './vendor/ws/wrapper.mjs';
import { buildFixtures } from './rig.mjs';
import { createIdnUnit } from './idn.mjs';
import { encodeIdn, encodeIdnClose } from './ilda.mjs';
import { LASER_SCENES, laserScene, laserShow } from './laser-scenes.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const scene = JSON.parse(await readFile(path.join(root, 'scene.json'), 'utf8'));
const qxfTexts = new Map(
  await Promise.all(
    scene.fixtures
      .filter((spec) => spec.file)
      .map(async (spec) => [spec.file, await readFile(path.join(root, spec.file), 'utf8')]),
  ),
);
const fixtures = buildFixtures(scene, qxfTexts);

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

const universes = new Set(fixtures.map((f) => f.universe).filter(Number.isInteger));
const sources = new Map();
const MAX_LASER_POINTS = 4096;
const LASER_INTERVAL_MS = 1000 / 60;
const SCENE_FPS = 30;
const SCENE_INTERVAL_MS = 1000 / SCENE_FPS;
const LASER_SCENE_SET = new Set(['auto', 'off', ...LASER_SCENES]);
const DEFAULT_IDN_PORT = 7255;
const laserSources = new Map();
const externalIdnTargets = parseIdnTargets(process.env.RIG_IDN_TARGET);
let serial = 0;
let newest = null;
let playing = null;
let laserTimer = null;
let laserFrameIndex = 0;
let laserStartedAt = 0;
let idnSequence = 0;
let idnSender = null;
let senderPort = null;
let idnUnit = null;
let localIdnTarget = null;
let shutdownPromise = null;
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
  '.glb': 'model/gltf-binary',
  '.ico': 'image/x-icon',
};
const publicFiles = new Set([
  'index.html',
  'style.css',
  'scene.json',
  'app.mjs',
  'stage.mjs',
  'room.mjs',
  'cameras.mjs',
  'pixels.mjs',
  'dmx-client.mjs',
  'fixture-runtime.mjs',
  'fixture-model.mjs',
  'beams.mjs',
  'camera-pipeline.mjs',
  'air.mjs',
  'people.mjs',
  'laser.mjs',
  'laser-scenes.mjs',
  'vendor/three/three.module.min.js',
  'vendor/three/loaders/GLTFLoader.js',
  'vendor/three/utils/BufferGeometryUtils.js',
  'vendor/three/utils/SkeletonUtils.js',
]);
function publicPath(name) {
  return (
    publicFiles.has(name) ||
    /^(gobos|fixtures|fonts|models)\/[\w ./+()-]+\.(svg|png|qxf|woff2|glb)$/u.test(name)
  );
}
function parseIdnTargets(value) {
  const targets = new Map();
  for (const raw of String(value || '').split(',')) {
    const text = raw.trim();
    if (!text) continue;
    const match = /^([^:]+?)(?::(\d+))?$/u.exec(text);
    if (!match) continue;
    const host = match[1].trim();
    const port = match[2] === undefined ? DEFAULT_IDN_PORT : Number(match[2]);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) continue;
    targets.set(host + ':' + port, { host, port });
  }
  return [...targets.values()];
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
function round4(value) {
  return Math.round(value * 10000) / 10000 + 0;
}
function formatLaserFrame(frame) {
  if (!frame || !(Array.isArray(frame.points) || ArrayBuffer.isView(frame.points))) return null;
  const rawPps = Number(frame.pps);
  if (!Number.isFinite(rawPps) || rawPps < 0) return null;
  const source = typeof frame.source === 'string' && frame.source.trim() ? frame.source : 'idn';
  const fixture = typeof frame.fixture === 'string' && frame.fixture.trim() ? frame.fixture : 'laser';
  const count = Math.min(Math.floor(frame.points.length / 5), MAX_LASER_POINTS) * 5;
  const points = new Array(count);
  for (let i = 0; i < count; i++) {
    const value = Number(frame.points[i]);
    if (!Number.isFinite(value)) return null;
    points[i] = round4(value);
  }
  return { type: 'laser', source, fixture, pps: rawPps > 0 ? round4(rawPps) : 20000, points };
}
function publishLaser(entry, message) {
  const text = JSON.stringify(message);
  entry.lastText = text;
  entry.lastSent = performance.now();
  for (const client of ws.clients) if (client.readyState === WebSocket.OPEN) client.send(text);
}
function drainLaser(entry) {
  clearTimeout(entry.timer);
  entry.timer = null;
  if (!entry.pending) return;
  const wait = LASER_INTERVAL_MS - (performance.now() - entry.lastSent);
  if (wait > 0) {
    entry.timer = setTimeout(() => drainLaser(entry), Math.ceil(wait));
    return;
  }
  const next = entry.pending;
  entry.pending = null;
  publishLaser(entry, next);
}
function onLaserFrame(frame) {
  const message = formatLaserFrame(frame);
  if (!message) return;
  let entry = laserSources.get(message.source);
  if (!entry) {
    entry = { lastText: null, lastSent: -Infinity, pending: null, timer: null };
    laserSources.set(message.source, entry);
  }
  entry.pending = message;
  drainLaser(entry);
}
function broadcastLaserScene(scene) {
  const text = JSON.stringify({ type: 'laser-scene', scene });
  for (const client of ws.clients) if (client.readyState === WebSocket.OPEN) client.send(text);
}
function idnTargets({ includeExternal = true, includeLocal = true } = {}) {
  const targets = new Map();
  if (includeExternal)
    for (const target of externalIdnTargets) targets.set(target.host + ':' + target.port, target);
  if (includeLocal && localIdnTarget)
    targets.set(localIdnTarget.host + ':' + localIdnTarget.port, localIdnTarget);
  return [...targets.values()];
}
function sendIdnPacket(packet, target) {
  if (!idnSender) return Promise.resolve();
  const output = Buffer.from(packet);
  idnSequence = (idnSequence + 1) & 0xffff;
  output.writeUInt16BE(idnSequence, 2);
  return new Promise((resolve) => {
    idnSender.send(output, target.port, target.host, () => resolve());
  });
}
function sendIdnFrame(frame, { configure, timestampUs }) {
  const sends = [];
  for (const target of idnTargets()) {
    const packets = encodeIdn(frame, { configure, timestampUs });
    for (const packet of packets) sends.push(sendIdnPacket(packet, target));
  }
  if (!idnUnit || !idnSender) onLaserFrame(frame);
  return Promise.all(sends);
}
function sendIdnCloseTargets({ includeExternal = true, includeLocal = false } = {}) {
  const timestampUs =
    laserStartedAt > 0
      ? Math.round((performance.now() - laserStartedAt) * 1000) >>> 0
      : 0;
  const sends = [];
  for (const target of idnTargets({ includeExternal, includeLocal })) {
    const packets = encodeIdnClose({ timestampUs });
    for (const packet of packets) sends.push(sendIdnPacket(packet, target));
  }
  return Promise.all(sends);
}
function stopLaserPlayer({ includeExternal = true, includeLocal = false } = {}) {
  clearInterval(laserTimer);
  laserTimer = null;
  laserFrameIndex = 0;
  return sendIdnCloseTargets({ includeExternal, includeLocal });
}
function tickLaserPlayer() {
  if (playing === null) return;
  const elapsedMs = performance.now() - laserStartedAt;
  const seconds = elapsedMs / 1000;
  const current = playing;
  let frame;
  if (current === 'auto') frame = laserShow(seconds);
  else if (current === 'off')
    frame = { source: 'idn', fixture: 'laser', pps: 20000, points: [] };
  else frame = laserScene(current, seconds);
  const frameIndex = laserFrameIndex++;
  void sendIdnFrame(frame, {
    configure: frameIndex === 0 || frameIndex % 6 === 0,
    timestampUs: Math.round(elapsedMs * 1000) >>> 0,
  });
}
function startLaserPlayer() {
  clearInterval(laserTimer);
  laserStartedAt = performance.now();
  laserFrameIndex = 0;
  tickLaserPlayer();
  laserTimer = setInterval(tickLaserPlayer, SCENE_INTERVAL_MS);
}
function selectLaserScene(scene) {
  const wasPlaying = playing !== null;
  playing = scene;
  broadcastLaserScene(scene);
  if (scene === null) void stopLaserPlayer({ includeExternal: true, includeLocal: wasPlaying });
  else startLaserPlayer();
}
function isLocalIdnSender(rinfo) {
  return (
    senderPort !== null &&
    rinfo.port === senderPort &&
    (rinfo.address === '127.0.0.1' || rinfo.address === '::ffff:127.0.0.1')
  );
}
function onIdnFrame(frame, rinfo) {
  if (rinfo && !isLocalIdnSender(rinfo) && playing !== null) {
    playing = null;
    void stopLaserPlayer({ includeExternal: true, includeLocal: false });
    broadcastLaserScene(null);
  }
  onLaserFrame(frame);
}
ws.on('connection', (client) => {
  if (playing !== null)
    client.send(JSON.stringify({ type: 'laser-scene', scene: playing }));
  const replay = [...sources.values()]
    .flatMap((s) => [...s.frames.values()])
    .sort((a, b) => a.serial - b.serial);
  for (const last of replay) client.send(last.text);
  for (const entry of laserSources.values()) if (entry.lastText) client.send(entry.lastText);
  client.on('error', () => {});
  client.on('message', (bytes, binary) => {
    let frame;
    try {
      if (!binary) frame = JSON.parse(bytes.toString());
    } catch {
      /* refused below */
    }
    if (frame?.type === 'laser-scene') {
      if (frame.scene !== null && !LASER_SCENE_SET.has(frame.scene)) {
        client.close(1008, 'Expected auto, off, null or a laser scene name');
        return;
      }
      selectLaserScene(frame.scene);
      return;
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
const idnPort = process.env.RIG_IDN_PORT?.trim()
  ? Number(process.env.RIG_IDN_PORT)
  : DEFAULT_IDN_PORT;
function bindIdnSender() {
  const socket = dgram.createSocket('udp4');
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(0, '0.0.0.0', () => {
      socket.removeListener('error', reject);
      socket.on('error', () => {});
      idnSender = socket;
      senderPort = socket.address().port;
      resolve();
    });
  });
}
function closeUdpSocket(socket) {
  if (!socket) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      socket.close(() => resolve());
    } catch {
      resolve();
    }
  });
}
function closeHttpServer() {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
}
function shutdownRig() {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    const wasPlaying = playing !== null;
    playing = null;
    await stopLaserPlayer({ includeExternal: true, includeLocal: wasPlaying });
    for (const source of sources.values()) clearTimeout(source.timer);
    for (const entry of laserSources.values()) clearTimeout(entry.timer);
    for (const client of ws.clients) client.terminate();
    await closeHttpServer();
    await idnUnit?.close();
    idnUnit = null;
    localIdnTarget = null;
    const sender = idnSender;
    idnSender = null;
    senderPort = null;
    await closeUdpSocket(sender);
  })();
  return shutdownPromise;
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    void shutdownRig().catch((error) => {
      console.error('Could not stop the rig cleanly. ' + error.message);
      process.exitCode = 1;
    });
  });
}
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
server.listen(port, '127.0.0.1', async () => {
  let idnNote = '';
  try {
    await bindIdnSender();
  } catch (error) {
    console.error('Could not start the IDN sender. ' + error.message);
  }
  if (Number.isInteger(idnPort) && idnPort > 0) {
    try {
      const unit = await createIdnUnit({ port: idnPort, onFrame: onIdnFrame });
      if (shutdownPromise) await unit.close();
      else {
        idnUnit = unit;
        const address = unit.address();
        localIdnTarget = { host: '127.0.0.1', port: address.port };
        idnNote = ' (IDN UDP ' + address.port + ')';
      }
    } catch (error) {
      console.error('Could not start the IDN unit on UDP ' + idnPort + '. ' + error.message);
    }
  }
  if (!shutdownPromise)
    console.log('Garage rig at http://127.0.0.1:' + server.address().port + idnNote);
});
