import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const serverFile = fileURLToPath(new URL('../server.mjs', import.meta.url));
const timeout = () => AbortSignal.timeout(5_000);

// Ask the OS for an unused port so these tests never publish to the live desk.
async function startRelay(t, env = {}) {
  const child = spawn(process.execPath, [serverFile], {
    env: { ...process.env, RIG_PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const finished = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await finished;
  });
  const log = createInterface({ input: child.stdout });
  const [line] = await once(log, 'line', { signal: timeout() });
  const { href } = new URL(line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]);
  return {
    socket: href.replace('http:', 'ws:') + 'dmx',
    async get(path) {
      const response = await fetch(new URL(path, href));
      assert.equal(response.status, 200);
      return response.json();
    },
  };
}

async function join(t, relay) {
  const socket = new WebSocket(relay.socket);
  const events = new EventEmitter();
  const received = [];
  socket.addEventListener('message', event => {
    received.push(JSON.parse(event.data));
    events.emit('change');
  });
  t.after(() => socket.close());
  await once(socket, 'open', { signal: timeout() });
  return {
    socket, received,
    send: frame => socket.send(JSON.stringify(frame)),
    async read(count) {
      const signal = timeout();
      while (received.length < count) {
        await once(events, 'change', { signal });
      }
      return received.slice(0, count);
    },
  };
}

function frame(source, universe, value) {
  return { type: 'frame', source, universe, data: Array(512).fill(value) };
}

test('both viewers receive the same live frames and recover the newest look on reconnect', async t => {
  const relay = await startRelay(t);
  const { fixtures } = await relay.get('/rig');
  assert.deepEqual(fixtures.map(f => [f.name, f.universe, f.address, f.channels.length]), [
    ['Mover', 1, 1, 23], ['Haze', 1, 25, 2], ['UV wash', 1, 27, 4],
    ['Ball', 1, 31, 49], ['Strobe', 1, 81, 7], ['LED Matrix line 1', 2, 1, 320],
    ['LED Matrix line 2', 3, 1, 320], ['LED Matrix line 3', 4, 1, 320], ['LED Matrix line 4', 5, 1, 320],
  ]);
  assert.equal(fixtures[0].channels[1].name, 'Pan fine');
  assert.equal(fixtures[5].channels.at(-1).name, 'Pixel 80 White');
  assert.deepEqual(await relay.get('/state'), { newest: null, sources: {} });

  const first = await join(t, relay);
  const second = await join(t, relay);
  const f1 = frame('fable', 1, 16);
  const g1 = frame('gemini', 1, 64);
  const f5 = frame('fable', 5, 128);
  first.send(f1);
  await second.read(1);
  second.send(g1);
  await first.read(2);
  first.send(f5);
  for (const viewer of [first, second]) {
    assert.deepEqual(await viewer.read(3), [f1, g1, f5]);
  }

  const late = await join(t, relay);
  assert.deepEqual(await late.read(3), [f1, g1, f5]);
  const closed = once(late.socket, 'close', { signal: timeout() });
  late.socket.close();
  await closed;

  const g2 = frame('gemini', 1, 254);
  second.send(g2);
  await first.read(4);
  const again = await join(t, relay);
  assert.deepEqual(await again.read(3), [f1, f5, g2]);
  assert.deepEqual(await relay.get('/state'), {
    newest: 'gemini', sources: { fable: { 1: f1, 5: f5 }, gemini: { 1: g2 } },
  });
});

test('a burst admits 44 frames, then delivers the final value of every pending universe', async t => {
  const relay = await startRelay(t);
  const fast = await join(t, relay);
  const other = await join(t, relay);
  const start = performance.now();
  const initial = [];
  for (let i = 0; i < 44; i++) {
    initial.push(frame('fast', 1, i));
    fast.send(initial.at(-1));
  }
  const final = [];
  for (let round = 0; round < 2; round++) {
    for (let u = 1; u <= 5; u++) {
      const next = frame('fast', u, 100 + round * 10 + u);
      fast.send(next);
      if (round === 1) final.push(next);
    }
  }
  // Both source names share one connection, so the limiter must key on the source.
  const independent = frame('other', 3, 255);
  fast.send(independent);
  assert.deepEqual(await other.read(44), initial);
  const published = await other.read(50);
  assert.deepEqual(published.filter(f => f.source === 'fast'), [...initial, ...final]);
  assert.ok(performance.now() - start >= 990, 'burst was published within one second');
  assert.deepEqual(await fast.read(50), published);
  assert.deepEqual(published[44], independent);
  const state = await relay.get('/state');
  assert.deepEqual(Object.values(state.sources.fast), final);
  assert.deepEqual(state.sources.other[3], independent);
});

test('malformed data leaves every source and universe intact', async t => {
  const relay = await startRelay(t);
  const good = await join(t, relay);
  const kept = frame('fable', 4, 24);
  good.send(kept);
  await good.read(1);
  const invalid = [
    { ...kept, type: 'command' }, { ...kept, source: ' ' }, { ...kept, universe: 0 },
    { ...kept, data: kept.data.slice(1) }, { ...kept, data: [...kept.data.slice(1), 256] },
    { ...kept, data: [...kept.data.slice(1), 0.5] },
  ];
  for (const bad of invalid) {
    const sender = await join(t, relay);
    const closed = once(sender.socket, 'close', { signal: timeout() });
    sender.send(bad);
    const [event] = await closed;
    assert.equal(event.code, 1008);
  }
  assert.deepEqual(await relay.get('/state'), { newest: 'fable', sources: { fable: { 4: kept } } });
  assert.deepEqual(good.received, [kept]);
});
