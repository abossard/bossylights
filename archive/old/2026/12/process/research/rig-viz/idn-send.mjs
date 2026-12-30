
import dgram from 'node:dgram';
import { readFile } from 'node:fs/promises';
import { encodeIdn, parseIlda } from './ilda.mjs';
import { LASER_SCENES, laserScene, laserShow } from './laser-scenes.mjs';

const DEFAULT_PORT = Number(process.env.RIG_IDN_PORT) || 7255;
const FPS = 30;
const FRAME_MS = 1000 / FPS;
const FRAME_US = Math.round(1_000_000 / FPS);
const PPS = 20000;

function parseArgs(argv) {
  const flag = argv.indexOf('--scene');
  const scene = flag >= 0 ? argv[flag + 1] : null;
  const list = argv.includes('--list');
  const rest = argv.filter((arg, i) => arg !== '--list' && i !== flag && i !== flag + 1);
  let target = '127.0.0.1';
  let filePath = null;
  if (rest.length === 1 && /\.ild$/i.test(rest[0])) {
    filePath = rest[0];
  } else {
    if (rest[0]) target = rest[0];
    if (rest[1]) filePath = rest[1];
  }
  const match = target.match(/^(.+):(\d+)$/);
  return {
    host: match ? match[1] : target,
    port: match ? Number(match[2]) : DEFAULT_PORT,
    filePath,
    scene,
    list,
  };
}

const { host, port, filePath, scene, list } = parseArgs(process.argv.slice(2));

if (list) {
  console.log(LASER_SCENES.join('\n'));
  process.exit(0);
}
if (scene && !LASER_SCENES.includes(scene)) {
  console.error(`Unknown scene "${scene}". Scenes: ${LASER_SCENES.join(', ')}`);
  process.exit(1);
}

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
  const seconds = frameIndex / FPS;
  const raw = ildaFrames
    ? ildaFrames[frameIndex % ildaFrames.length]
    : scene
      ? laserScene(scene, seconds)
      : laserShow(seconds);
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

const label = filePath
  ? `${filePath} (${ildaFrames.length} frames)`
  : scene
    ? `scene ${scene}`
    : `${LASER_SCENES.length} scenes in turn`;
console.log(`Sending ${label} to ${host}:${port} at ${FPS} fps`);
tick();
