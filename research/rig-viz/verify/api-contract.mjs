import { loadRigGroundTruth } from './qxf-ground-truth.mjs';

const HTTP_BASE = process.env.RIG_VIZ_URL ?? 'http://127.0.0.1:7477';
const WS_URL = process.env.RIG_VIZ_WS ?? 'ws://127.0.0.1:7477/dmx';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function makeFrame(fill = 0, overrides = {}) {
  const data = new Array(512).fill(fill);
  for (const [idx, val] of Object.entries(overrides)) {
    data[Number(idx)] = val;
  }
  return data;
}

function openWs(url, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const waiters = [];
    let closed = false;
    let closeInfo = null;
    const closeWaiters = [];

    const timer = setTimeout(() => {
      reject(new Error(`WebSocket open timeout (${url})`));
    }, timeoutMs);

    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        messages,
        isClosed: () => closed,
        closeInfo: () => closeInfo,
        sendJson(obj) {
          ws.send(JSON.stringify(obj));
        },
        waitForClose(waitMs = 1500) {
          if (closed) return Promise.resolve(closeInfo);
          return new Promise((res) => {
            const t = setTimeout(() => res(null), waitMs);
            closeWaiters.push((info) => {
              clearTimeout(t);
              res(info);
            });
          });
        },
        waitFor(predicate, waitMs = 2500) {
          const existingIdx = messages.findIndex(predicate);
          if (existingIdx !== -1) return Promise.resolve(messages[existingIdx]);
          return new Promise((res, rej) => {
            const t = setTimeout(() => {
              const i = waiters.indexOf(entry);
              if (i !== -1) waiters.splice(i, 1);
              rej(new Error(`Timeout waiting for WS message (${waitMs}ms), received ${messages.length} msgs`));
            }, waitMs);
            const entry = { predicate, resolve: (m) => { clearTimeout(t); res(m); } };
            waiters.push(entry);
          });
        },
        close() {
          return new Promise((res) => {
            if (closed || ws.readyState === WebSocket.CLOSED) return res();
            ws.addEventListener('close', () => res(), { once: true });
            ws.close();
            setTimeout(res, 500);
          });
        },
      });
    });

    ws.addEventListener('message', (ev) => {
      let parsed = null;
      try {
        parsed = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      } catch {
        parsed = { _raw: ev.data };
      }
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].predicate(parsed)) {
          const w = waiters.splice(i, 1)[0];
          w.resolve(parsed);
        }
      }
    });

    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      if (ws.readyState === WebSocket.CONNECTING) {
        reject(new Error(`WebSocket connection failed: ${err?.message ?? 'error'}`));
      }
    });

    ws.addEventListener('close', (ev) => {
      closed = true;
      closeInfo = { code: ev.code, reason: ev.reason };
      while (closeWaiters.length) closeWaiters.shift()(closeInfo);
    });
  });
}

async function runCheck(results, id, name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ id, name, pass: true, ms: Date.now() - t0, detail: detail ?? 'ok' });
  } catch (err) {
    results.push({ id, name, pass: false, ms: Date.now() - t0, detail: err?.message ?? String(err) });
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function normalizeFixtureList(rigJson) {
  if (Array.isArray(rigJson)) return rigJson;
  if (Array.isArray(rigJson?.fixtures)) return rigJson.fixtures;
  return null;
}

function getChannelName(ch) {
  if (typeof ch === 'string') return ch;
  return ch?.name ?? ch?.label ?? '';
}

function getStateFrame(stateJson, source, universe) {
  const uKey = String(universe);
  const srcObj = stateJson?.sources?.[source] ?? stateJson?.[source];
  if (!srcObj) return null;
  const entry = srcObj[uKey] ?? srcObj[universe] ?? srcObj?.universes?.[uKey] ?? srcObj?.universes?.[universe];
  if (!entry) return null;
  if (Array.isArray(entry)) return entry;
  if (Array.isArray(entry.data)) return entry.data;
  if (Array.isArray(entry.frame)) return entry.frame;
  return null;
}

export async function runApiContractSuite() {
  const truth = loadRigGroundTruth();
  const results = [];
  const srcA = 'verify-api-a';
  const srcB = 'verify-api-b';

  // 1. GET /
  await runCheck(results, 'API-01', 'GET / serves HTML page', async () => {
    const res = await fetch(`${HTTP_BASE}/`);
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
    const ct = res.headers.get('content-type') ?? '';
    const html = await res.text();
    assert(ct.includes('text/html') || html.toLowerCase().includes('<html'), `Expected HTML response, got content-type=${ct}`);
    return `200 (${html.length} bytes)`;
  });

  // 2. GET /rig matches QXF ground truth
  await runCheck(results, 'API-02', 'GET /rig matches patch and QXF channel definitions', async () => {
    const res = await fetch(`${HTTP_BASE}/rig`);
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
    const rig = await res.json();
    const list = normalizeFixtureList(rig);
    assert(list && list.length >= 5, `Expected fixtures array in /rig, got ${JSON.stringify(rig).slice(0, 200)}`);

    const mismatches = [];
    for (const expected of truth.fixtures) {
      const match = list.find((f) => Number(f.universe) === expected.universe && Number(f.address) === expected.address);
      if (!match) {
        mismatches.push(`Missing fixture at U${expected.universe}/${expected.address} (${expected.name})`);
        continue;
      }
      if (!match.name) mismatches.push(`U${expected.universe}/${expected.address} missing name`);
      if (!match.mode || match.mode !== expected.mode) {
        mismatches.push(`${expected.name}: expected mode "${expected.mode}", got "${match.mode}"`);
      }
      if (!match.file && !match.fixtureFile && !match.qxf) {
        mismatches.push(`${expected.name}: missing fixture file field`);
      }
      const chs = Array.isArray(match.channels) ? match.channels : [];
      if (chs.length !== expected.channelCount) {
        mismatches.push(`${expected.name}: expected ${expected.channelCount} channels, got ${chs.length}`);
      } else {
        for (let i = 0; i < expected.channelCount; i++) {
          const gotName = getChannelName(chs[i]);
          const expName = expected.channels[i].name;
          if (gotName !== expName) {
            mismatches.push(`${expected.name} ch ${i + 1}: expected "${expName}", got "${gotName}"`);
          }
        }
      }
    }

    // Check pixel rows on universes 2..5 (either in fixtures array or pixelRows/rows array)
    const allEntries = [...list, ...(Array.isArray(rig?.pixelRows) ? rig.pixelRows : []), ...(Array.isArray(rig?.rows) ? rig.rows : [])];
    for (const row of truth.pixelRows) {
      const match = allEntries.find((f) => Number(f.universe) === row.universe && Number(f.address ?? 1) === row.address);
      if (!match) {
        mismatches.push(`Missing pixel row at U${row.universe}/${row.address} (${row.name})`);
      }
    }

    assert(mismatches.length === 0, mismatches.join('; '));
    return `${truth.fixtures.length} fixtures (85 ch) + ${truth.pixelRows.length} pixel rows verified against QXF`;
  });

  // 3. Multi-viewer WebSocket fanout
  let viewer1, viewer2, sender;
  await runCheck(results, 'API-03', 'WS /dmx broadcasts frames to every connected viewer', async () => {
    viewer1 = await openWs(WS_URL);
    viewer2 = await openWs(WS_URL);
    sender = await openWs(WS_URL);

    const frameA = makeFrame(0, { 0: 123, 5: 255, 86: 42 });
    sender.sendJson({ type: 'frame', source: srcA, universe: 1, data: frameA });

    const pred = (m) => m.type === 'frame' && m.source === srcA && m.universe === 1 && m.data?.[0] === 123;
    const [m1, m2] = await Promise.all([viewer1.waitFor(pred, 2500), viewer2.waitFor(pred, 2500)]);

    assert(Array.isArray(m1.data) && m1.data.length === 512, `viewer1 expected 512 bytes, got ${m1.data?.length}`);
    assert(Array.isArray(m2.data) && m2.data.length === 512, `viewer2 expected 512 bytes, got ${m2.data?.length}`);
    assert(m1.data[5] === 255 && m1.data[86] === 42, 'viewer1 payload mismatch');
    assert(m2.data[5] === 255 && m2.data[86] === 42, 'viewer2 payload mismatch');
    return '2 viewers received identical 512-byte frame';
  });

  // 4. Multi-universe (U1..U5) and multi-source isolation in GET /state
  await runCheck(results, 'API-04', 'GET /state isolates sources across universes 1..5 and tracks newest', async () => {
    assert(sender && viewer1, 'WS connections not open');
    const u2Frame = makeFrame(0, { 0: 201, 319: 99 });
    const u3Frame = makeFrame(0, { 4: 155 });
    const u4Frame = makeFrame(0, { 8: 166 });
    const u5Frame = makeFrame(0, { 12: 177 });
    const bU1Frame = makeFrame(0, { 0: 222, 24: 180 });

    sender.sendJson({ type: 'frame', source: srcA, universe: 2, data: u2Frame });
    sender.sendJson({ type: 'frame', source: srcA, universe: 3, data: u3Frame });
    sender.sendJson({ type: 'frame', source: srcA, universe: 4, data: u4Frame });
    sender.sendJson({ type: 'frame', source: srcA, universe: 5, data: u5Frame });
    await sleep(60);
    sender.sendJson({ type: 'frame', source: srcB, universe: 1, data: bU1Frame });

    await viewer1.waitFor((m) => m.type === 'frame' && m.source === srcB && m.universe === 1 && m.data?.[0] === 222, 2500);

    const res = await fetch(`${HTTP_BASE}/state`);
    assert(res.status === 200, `GET /state status ${res.status}`);
    const state = await res.json();

    const aU1 = getStateFrame(state, srcA, 1);
    const aU2 = getStateFrame(state, srcA, 2);
    const aU3 = getStateFrame(state, srcA, 3);
    const aU4 = getStateFrame(state, srcA, 4);
    const aU5 = getStateFrame(state, srcA, 5);
    const bU1 = getStateFrame(state, srcB, 1);
    const bU2 = getStateFrame(state, srcB, 2);

    assert(aU1 && aU1[0] === 123 && aU1[5] === 255, `Source A U1 corrupted or missing: ${aU1?.[0]}`);
    assert(aU2 && aU2[0] === 201 && aU2[319] === 99, `Source A U2 mismatch`);
    assert(aU3 && aU3[4] === 155, `Source A U3 mismatch`);
    assert(aU4 && aU4[8] === 166, `Source A U4 mismatch`);
    assert(aU5 && aU5[12] === 177, `Source A U5 mismatch`);
    assert(bU1 && bU1[0] === 222 && bU1[24] === 180, `Source B U1 mismatch`);
    assert(bU2 === null, `Source B U2 leaked from Source A`);
    assert(typeof state.newest === 'string' && state.newest.length > 0, `Expected non-empty newest, got "${state.newest}"`);
    return `sources "${srcA}" (U1-U5) and "${srcB}" (U1) isolated; newest="${state.newest}"`;
  });

  // 5. Late-joining viewer snapshot replay
  await runCheck(results, 'API-05', 'Late-joining WS viewer receives cached frames on connect', async () => {
    const lateViewer = await openWs(WS_URL);
    try {
      await lateViewer.waitFor((m) => m.type === 'frame' && m.source === srcB && m.universe === 1, 2000);
      const hasA = lateViewer.messages.some((m) => m.type === 'frame' && m.source === srcA && m.universe === 1 && m.data?.[0] === 123);
      const hasB = lateViewer.messages.some((m) => m.type === 'frame' && m.source === srcB && m.universe === 1 && m.data?.[0] === 222);
      assert(hasA && hasB, `Replay missing cached frames (hasA=${hasA}, hasB=${hasB}, count=${lateViewer.messages.length})`);
      return `replayed ${lateViewer.messages.length} cached frames`;
    } finally {
      await lateViewer.close();
    }
  });

  // 6. Rate cap (44 fps per source, isolated across sources)
  await runCheck(results, 'API-06', '44 fps cap enforced per source without blocking other sources', async () => {
    const rateSrc = 'verify-api-rate';
    const recvViewer = await openWs(WS_URL);
    try {
      await sleep(1050);
      const baselineCount = recvViewer.messages.filter((m) => m.type === 'frame' && m.source === rateSrc).length;
      for (let i = 1; i <= 60; i++) {
        sender.sendJson({ type: 'frame', source: rateSrc, universe: 1, data: makeFrame(0, { 1: i }) });
      }
      await sleep(150);
      sender.sendJson({ type: 'frame', source: srcA, universe: 1, data: makeFrame(0, { 12: 199 }) });
      await recvViewer.waitFor((m) => m.type === 'frame' && m.source === srcA && m.data?.[12] === 199, 1500);

      const burstDelivered = recvViewer.messages.filter((m) => m.type === 'frame' && m.source === rateSrc).length - baselineCount;
      assert(burstDelivered > 0 && burstDelivered <= 44, `Expected 1..44 frames delivered in 1s burst, got ${burstDelivered}`);
      return `burst delivered ${burstDelivered}/60 (<=44 fps cap), unrelated source "${srcA}" unblocked`;
    } finally {
      await recvViewer.close();
    }
  });

  // 7. Malformed payloads rejected cleanly on offending socket without disturbing healthy clients
  await runCheck(results, 'API-07', 'Malformed WS payloads rejected cleanly without affecting healthy clients', async () => {
    const badCases = [
      { label: 'invalid JSON', raw: 'not-valid-json{{{' },
      { label: 'unknown type', obj: { type: 'unknown', foo: 'bar' } },
      { label: 'non-array data', obj: { type: 'frame', source: 'verify-bad', universe: 1, data: 'oops' } },
      { label: 'unpatched universe 6', obj: { type: 'frame', source: 'verify-bad', universe: 6, data: makeFrame(0) } },
      { label: 'empty source', obj: { type: 'frame', source: '', universe: 1, data: makeFrame(0) } },
      { label: 'short 511-byte array', obj: { type: 'frame', source: 'verify-bad', universe: 1, data: new Array(511).fill(0) } },
      { label: 'out-of-range byte 256', obj: { type: 'frame', source: 'verify-bad', universe: 1, data: makeFrame(0, { 0: 256 }) } },
      { label: 'negative byte -1', obj: { type: 'frame', source: 'verify-bad', universe: 1, data: makeFrame(0, { 0: -1 }) } },
    ];

    const rejected = [];
    for (const tc of badCases) {
      const badWs = await openWs(WS_URL);
      if (tc.raw !== undefined) badWs.ws.send(tc.raw);
      else badWs.sendJson(tc.obj);
      const info = await badWs.waitForClose(500);
      await badWs.close();
      rejected.push(`${tc.label}:${info ? info.code : 'ignored'}`);
    }

    const stateRes = await fetch(`${HTTP_BASE}/state`);
    assert(stateRes.status === 200, `GET /state failed after malformed input: ${stateRes.status}`);
    const state = await stateRes.json();
    assert(!state.sources?.['verify-bad'], 'Invalid frames from verify-bad were stored in /state!');

    const okFrame = makeFrame(0, { 10: 77 });
    sender.sendJson({ type: 'frame', source: srcA, universe: 1, data: okFrame });
    await viewer2.waitFor((m) => m.type === 'frame' && m.source === srcA && m.universe === 1 && m.data?.[10] === 77, 2500);
    return `all ${badCases.length} invalid cases rejected (${rejected.join(', ')}); healthy clients intact`;
  });

  // 8. Disconnect resilience
  await runCheck(results, 'API-08', 'Disconnecting one viewer does not disrupt remaining viewers', async () => {
    await viewer1.close();
    const afterCloseFrame = makeFrame(0, { 11: 88 });
    sender.sendJson({ type: 'frame', source: srcA, universe: 1, data: afterCloseFrame });
    await viewer2.waitFor((m) => m.type === 'frame' && m.source === srcA && m.universe === 1 && m.data?.[11] === 88, 2500);
    return 'viewer2 continued receiving frames after viewer1 disconnected';
  });

  // Cleanup connections and zero out our test sources
  if (sender && !sender.isClosed()) {
    await sleep(1050);
    const zero = makeFrame(0);
    for (const s of [srcA, srcB, 'verify-api-rate']) {
      for (let u = 1; u <= 5; u++) {
        sender.sendJson({ type: 'frame', source: s, universe: u, data: zero });
      }
    }
    await sleep(50);
  }
  await Promise.all([viewer1?.close(), viewer2?.close(), sender?.close()]);

  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const results = await runApiContractSuite();
  let failed = 0;
  for (const r of results) {
    console.log(`[${r.pass ? 'PASS' : 'FAIL'}] ${r.id} ${r.name} (${r.ms}ms): ${r.detail}`);
    if (!r.pass) failed++;
  }
  process.exit(failed > 0 ? 1 : 0);
}
