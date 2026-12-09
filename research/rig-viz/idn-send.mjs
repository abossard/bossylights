
import dgram from 'node:dgram';
import { readFile } from 'node:fs/promises';
import { encodeIdn, parseIlda } from './ilda.mjs';

const DEFAULT_PORT = Number(process.env.RIG_IDN_PORT) || 7255;
const FPS = 30;
const FRAME_MS = 1000 / FPS;
const FRAME_US = Math.round(1_000_000 / FPS);
const PPS = 20000;
const SCENE_FRAMES = FPS * 4;

function parseArgs(argv) {
  let target = '127.0.0.1';
  let filePath = null;
  if (argv.length === 1 && /\.ild$/i.test(argv[0])) {
    filePath = argv[0];
  } else {
    if (argv[0]) target = argv[0];
    if (argv[1]) filePath = argv[1];
  }
  const match = target.match(/^(.+):(\d+)$/);
  return {
    host: match ? match[1] : target,
    port: match ? Number(match[2]) : DEFAULT_PORT,
    filePath,
  };
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function hueToRgb(hue) {
  const h = (((hue % 1) + 1) % 1) * 6;
  const x = 1 - Math.abs((h % 2) - 1);
  if (h < 1) return [1, x, 0];
  if (h < 2) return [x, 1, 0];
  if (h < 3) return [0, 1, x];
  if (h < 4) return [0, x, 1];
  if (h < 5) return [x, 0, 1];
  return [1, 0, x];
}

function pushPoint(points, x, y, r, g, b) {
  points.push(
    clamp(x, -1, 1),
    clamp(y, -1, 1),
    clamp(r, 0, 1),
    clamp(g, 0, 1),
    clamp(b, 0, 1),
  );
}

function pushPolyline(points, vertices, color, stepsPerEdge, closed) {
  if (!vertices.length) return;
  const [x0, y0] = vertices[0];
  const [r, g, b] = color;
  pushPoint(points, x0, y0, 0, 0, 0);
  pushPoint(points, x0, y0, r, g, b);
  const edges = closed ? vertices.length : vertices.length - 1;
  for (let e = 0; e < edges; e++) {
    const [ax, ay] = vertices[e];
    const [bx, by] = vertices[(e + 1) % vertices.length];
    for (let s = 1; s <= stepsPerEdge; s++) {
      const f = s / stepsPerEdge;
      pushPoint(points, ax + (bx - ax) * f, ay + (by - ay) * f, r, g, b);
    }
  }
}

function tunnelCircle(t) {
  const points = [];
  const count = 96;
  const radius = 0.44 + 0.24 * Math.sin(t * Math.PI * 2);
  const cx = 0.08 * Math.sin(t * Math.PI * 2);
  const cy = 0.06 * Math.cos(t * Math.PI * 4);
  for (let i = 0; i <= count; i++) {
    const frac = i / count;
    const angle = frac * Math.PI * 2;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    const [r, g, b] = hueToRgb(frac + t * 2);
    if (i === 0) pushPoint(points, x, y, 0, 0, 0);
    pushPoint(points, x, y, r, g, b);
  }
  return points;
}

function beamFan(t) {
  const points = [];
  const beams = 9;
  const tilt = 0.26 * Math.sin(t * Math.PI * 2);
  const lift = 0.18 * Math.sin(t * Math.PI * 4);
  for (let i = 0; i < beams; i++) {
    const u = (i / (beams - 1)) * 2 - 1;
    const x = u * 0.85;
    const y = lift + u * tilt;
    const [r, g, b] = i % 2 === 0 ? [0, 0.9, 1] : [1, 0.1, 0.85];
    pushPoint(points, x, y, 0, 0, 0);
    for (let d = 0; d < 8; d++) pushPoint(points, x, y, r, g, b);
  }
  return points;
}

function waveLine(t) {
  const points = [];
  const count = 120;
  const phase = t * Math.PI * 4;
  for (let i = 0; i <= count; i++) {
    const frac = i / count;
    const x = frac * 1.84 - 0.92;
    const y =
      0.3 * Math.sin(x * Math.PI * 2.5 - phase) +
      0.14 * Math.sin(x * Math.PI * 5 + phase * 0.5);
    const [r, g, b] = hueToRgb(0.32 + frac * 0.42 + t * 0.5);
    if (i === 0) pushPoint(points, x, y, 0, 0, 0);
    pushPoint(points, x, y, r, g, b);
  }
  return points;
}

function logoShape(t) {
  const points = [];
  const rot = (t * Math.PI * 2) / 3;
  const hex = [];
  for (let i = 0; i < 6; i++) {
    const a = rot + (i / 6) * Math.PI * 2;
    hex.push([Math.cos(a) * 0.68, Math.sin(a) * 0.68]);
  }
  pushPolyline(points, hex, [0.1, 0.95, 1], 8, true);

  const star = [];
  for (let i = 0; i < 8; i++) {
    const a = -rot * 1.5 + (i / 8) * Math.PI * 2;
    const radius = i % 2 === 0 ? 0.5 : 0.18;
    star.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  pushPolyline(points, star, [1, 0.15, 0.75], 6, true);
  return points;
}

const builtInScenes = [tunnelCircle, beamFan, waveLine, logoShape];

function builtInFrame(frameIndex) {
  const sceneIndex = Math.floor(frameIndex / SCENE_FRAMES) % builtInScenes.length;
  const t = (frameIndex % SCENE_FRAMES) / SCENE_FRAMES;
  return {
    source: 'idn',
    fixture: 'laser',
    pps: PPS,
    points: builtInScenes[sceneIndex](t),
  };
}

const { host, port, filePath } = parseArgs(process.argv.slice(2));

let ildaFrames = null;
if (filePath) {
  ildaFrames = parseIlda(await readFile(filePath));
  if (!Array.isArray(ildaFrames) || ildaFrames.length === 0) {
    console.error('No laser frames found in ' + filePath);
    process.exit(1);
  }
}

const socket = dgram.createSocket('udp4');
let timer = null;
let stopped = false;
let frameIndex = 0;
const startedAt = performance.now();

function sendPacket(packet) {
  return new Promise((resolve, reject) => {
    socket.send(packet, port, host, (error) => (error ? reject(error) : resolve()));
  });
}

function stop() {
  if (stopped) return;
  stopped = true;
  clearTimeout(timer);
  socket.close();
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
socket.on('error', (error) => {
  console.error('IDN sender error: ' + error.message);
  stop();
  process.exitCode = 1;
});

async function tick() {
  if (stopped) return;
  const raw = ildaFrames ? ildaFrames[frameIndex % ildaFrames.length] : builtInFrame(frameIndex);
  const frame = {
    source: raw.source || 'idn',
    fixture: raw.fixture || 'laser',
    pps: raw.pps > 0 ? raw.pps : PPS,
    points: raw.points,
  };
  const timestampUs = (frameIndex * FRAME_US) >>> 0;
  // Re-send channel configuration once per second so a restarted receiver locks on.
  const packets = encodeIdn(frame, {
    channelId: 0,
    timestampUs,
    configure: frameIndex % FPS === 0,
  });
  try {
    for (const packet of packets) {
      if (stopped) return;
      await sendPacket(packet);
    }
  } catch (error) {
    if (!stopped) {
      console.error('Could not send IDN frame: ' + error.message);
      stop();
      process.exitCode = 1;
    }
    return;
  }
  frameIndex++;
  if (stopped) return;
  const delayMs = Math.max(0, startedAt + frameIndex * FRAME_MS - performance.now());
  timer = setTimeout(tick, delayMs);
}

const label = filePath ? `${filePath} (${ildaFrames.length} frames)` : 'built-in show';
console.log(`Sending ${label} to ${host}:${port} at ${FPS} fps`);
tick();
