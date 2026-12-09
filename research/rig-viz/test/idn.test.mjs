
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createIdnUnit, discoverIdnUnits, IDN_CMD } from '../idn.mjs';
import { encodeIdn, encodeIdnClose } from '../ilda.mjs';
import { LASER_SCENES, laserScene } from '../laser-scenes.mjs';

const timeout = () => AbortSignal.timeout(5_000);

function helloPacket(command, sequence = 1) {
  const packet = Buffer.alloc(4);
  packet[0] = command;
  packet[1] = 0;
  packet.writeUInt16BE(sequence, 2);
  return packet;
}

async function startUnit(t, options = {}) {
  const frames = [];
  const rinfos = [];
  const events = new EventEmitter();
  const unit = await createIdnUnit({
    port: 0,
    host: '127.0.0.1',
    ...options,
    onFrame(frame, rinfo) {
      frames.push(frame);
      rinfos.push(rinfo);
      events.emit('frame');
    },
  });
  t.after(() => unit.close());
  let addr;
  for (let i = 0; i < 40; i++) {
    try {
      addr = unit.address();
      if (addr?.port) break;
    } catch {
      await delay(5);
    }
  }
  assert.ok(addr?.port > 0, 'IDN unit did not bind a UDP port');
  return {
    port: addr.port,
    frames,
    rinfos,
    async nextFrame(index) {
      const signal = timeout();
      while (frames.length <= index) {
        await once(events, 'frame', { signal });
      }
      return frames[index];
    },
  };
}

async function openClient(t) {
  const socket = dgram.createSocket('udp4');
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(0, '127.0.0.1', () => {
      socket.off('error', reject);
      resolve();
    });
  });
  t.after(() => new Promise((resolve) => socket.close(resolve)));
  return {
    send(packet, port) {
      return new Promise((resolve, reject) => {
        socket.send(packet, port, '127.0.0.1', (error) => (error ? reject(error) : resolve()));
      });
    },
    async exchange(packet, port) {
      const reply = once(socket, 'message', { signal: timeout() });
      await this.send(packet, port);
      const [message] = await reply;
      return message;
    },
  };
}

function makeLargePoints(count) {
  const points = new Array(count * 5);
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const blank = i % 256 === 0;
    const base = i * 5;
    points[base] = Math.sin(angle * 3) * 0.9;
    points[base + 1] = Math.cos(angle * 2) * 0.9;
    points[base + 2] = blank ? 0 : 0.5 + 0.5 * Math.sin(angle);
    points[base + 3] = blank ? 0 : 0.5 + 0.5 * Math.cos(angle);
    points[base + 4] = blank ? 0 : (i % 100) / 100;
  }
  return points;
}

const scanCases = [
  { name: 'default unit name', options: {}, expectedName: 'Laserabc A2', seq: 1 },
  { name: 'custom unit name', options: { unitName: 'Garage Laser' }, expectedName: 'Garage Laser', seq: 42 },
];

test('scan request gets a scan response with the unit name', async (t) => {
  for (const row of scanCases) {
    await t.test(row.name, async (st) => {
      const unit = await startUnit(st, row.options);
      const client = await openClient(st);
      const response = await client.exchange(helloPacket(0x10, row.seq), unit.port);
      assert.equal(response[0], 0x11);
      assert.equal(response.readUInt16BE(2), row.seq);
      assert.ok(response.length >= 40);
      const hostName = response
        .subarray(response.length - 20)
        .toString('utf8')
        .replace(/\0.*$/, '');
      assert.equal(hostName, row.expectedName);
    });
  }
});

const scanStatusCases = [
  { name: 'idle unit', occupied: false },
  { name: 'unit with an open channel', occupied: true },
];

test('scan response reports realtime and occupied status', async (t) => {
  for (const [index, row] of scanStatusCases.entries()) {
    await t.test(row.name, async (st) => {
      const unit = await startUnit(st);
      const client = await openClient(st);
      if (row.occupied) {
        const [packet] = encodeIdn(
          { source: 'idn', fixture: 'laser', pps: 20000, points: [0, 0, 1, 0, 0] },
          { sequence: index },
        );
        await client.send(packet, unit.port);
        await unit.nextFrame(0);
      }
      const response = await client.exchange(helloPacket(IDN_CMD.SCAN_REQUEST, 10 + index), unit.port);
      assert.equal(response[6] & 0x01, 0x01);
      assert.equal(response[6] & 0x10, row.occupied ? 0x10 : 0x00);
    });
  }
});

test('service map lists the laser service', async (t) => {
  const unit = await startUnit(t);
  const client = await openClient(t);
  const seq = 7;
  const response = await client.exchange(helloPacket(0x12, seq), unit.port);
  assert.equal(response[0], 0x13);
  assert.equal(response.readUInt16BE(2), seq);
  const structSize = response[4];
  const entrySize = response[5];
  const relayCount = response[6];
  const serviceCount = response[7];
  assert.ok(structSize >= 4);
  assert.ok(entrySize >= 24);
  assert.equal(serviceCount, 1);
  const entryOffset = 4 + structSize + relayCount * entrySize;
  assert.ok(response.length >= entryOffset + entrySize);
  assert.equal(response[entryOffset], 1);
  assert.equal(response[entryOffset + 1], 0x80);
  const serviceName = response
    .subarray(entryOffset + 4, entryOffset + 24)
    .toString('utf8')
    .replace(/\0.*$/, '');
  assert.equal(serviceName, 'Laser');
});

test('unit discovery finds a local laser service', async (t) => {
  const unit = await startUnit(t, { unitName: 'Discovery Laser' });
  const units = await discoverIdnUnits({
    host: '127.0.0.1',
    port: unit.port,
    timeoutMs: 100,
  });
  assert.equal(units.length, 1);
  assert.equal(units[0].hostName, 'Discovery Laser');
  assert.equal(units[0].address, '127.0.0.1');
  assert.equal(units[0].port, unit.port);
  assert.equal(units[0].protocolVersion, 1);
  assert.match(units[0].unitId, /^[0-9a-f]{32}$/);
  assert.equal(units[0].status & 0x01, 0x01);
  assert.deepEqual(
    units[0].services.map(({ serviceId, serviceType, name }) => ({
      serviceId,
      serviceType,
      name,
    })),
    [{ serviceId: 1, serviceType: 0x80, name: 'Laser' }],
  );
});

const frameCases = [
  {
    name: 'a single dot',
    pps: 20000,
    points: [0.25, -0.5, 1, 0.5, 0.25],
    multiPacket: false,
  },
  {
    name: 'a blanked move then a lit line',
    pps: 20000,
    points: [-0.8, 0.6, 0, 0, 0, -0.8, 0.6, 0, 1, 0.5, 0.8, -0.6, 0, 1, 0.5],
    multiPacket: false,
  },
  {
    name: '4096 points split over several packets',
    pps: 20000,
    points: makeLargePoints(4096),
    multiPacket: true,
  },
  ...LASER_SCENES.map((scene) => ({
    name: `the example scene ${scene}`,
    pps: 20000,
    points: laserScene(scene, 2.5).points,
    multiPacket: false,
  })),
];

test('encoded laser frames survive UDP transport and decode cleanly', async (t) => {
  for (const row of frameCases) {
    await t.test(row.name, async (st) => {
      const unit = await startUnit(st);
      const client = await openClient(st);
      const input = { source: 'idn', fixture: 'laser', pps: row.pps, points: row.points };
      const packets = encodeIdn(input, { channelId: 0, timestampUs: 100_000, configure: true });
      assert.ok(Array.isArray(packets) && packets.length > 0);
      if (row.multiPacket) {
        assert.ok(packets.length > 1, 'expected frame to split across multiple packets');
      }
      for (const packet of packets) {
        assert.ok(packet.byteLength <= 1458, `packet exceeded IDN limit: ${packet.byteLength}`);
        await client.send(packet, unit.port);
      }
      const decoded = await unit.nextFrame(0);
      assert.equal(decoded.fixture, 'laser');
      assert.ok(typeof decoded.source === 'string' && decoded.source.length > 0);
      assert.equal(unit.rinfos[0].address, '127.0.0.1');
      assert.ok(
        Math.abs(decoded.pps - row.pps) <= row.pps * 0.02,
        `expected pps near ${row.pps}, got ${decoded.pps}`,
      );
      assert.equal(decoded.points.length, row.points.length);
      for (let i = 0; i < row.points.length; i += 5) {
        assert.ok(Math.abs(decoded.points[i] - row.points[i]) <= 5e-4, `point ${i / 5} x`);
        assert.ok(Math.abs(decoded.points[i + 1] - row.points[i + 1]) <= 5e-4, `point ${i / 5} y`);
        const blank =
          row.points[i + 2] === 0 && row.points[i + 3] === 0 && row.points[i + 4] === 0;
        if (blank) {
          assert.deepEqual(
            [decoded.points[i + 2], decoded.points[i + 3], decoded.points[i + 4]],
            [0, 0, 0],
            `point ${i / 5} blanking`,
          );
        } else {
          for (let c = 2; c < 5; c++) {
            assert.ok(
              Math.abs(decoded.points[i + c] - row.points[i + c]) <= 0.005,
              `point ${i / 5} channel ${c}`,
            );
          }
        }
      }
    });
  }
});

const acknowledgeCases = [
  { name: 'a valid channel message', resultCode: 0, malformed: false },
  { name: 'a malformed channel message', resultCode: null, malformed: true },
];

test('acknowledge requests return the protocol result', async (t) => {
  for (const [index, row] of acknowledgeCases.entries()) {
    await t.test(row.name, async (st) => {
      const unit = await startUnit(st);
      const client = await openClient(st);
      const sequence = 80 + index;
      const [validPacket] = encodeIdn(
        { source: 'idn', fixture: 'laser', pps: 20000, points: [0.1, -0.2, 1, 0, 0] },
        { sequence },
      );
      let packet = Buffer.from(validPacket);
      packet[0] = IDN_CMD.RT_CNLMSG_ACKREQ;
      if (row.malformed) {
        packet = packet.subarray(0, packet.length - 1);
        packet.writeUInt16BE(packet.length - 4, 4);
      }

      const response = await client.exchange(packet, unit.port);
      assert.equal(response[0], IDN_CMD.RT_ACKNOWLEDGE);
      assert.equal(response.readUInt16BE(2), sequence);
      if (row.resultCode === 0) {
        assert.equal(response[5], row.resultCode);
        assert.equal((await unit.nextFrame(0)).points.length, 5);
      } else {
        assert.notEqual(response[5], 0);
        assert.equal(unit.frames.length, 0);
        const scan = await client.exchange(
          helloPacket(IDN_CMD.SCAN_REQUEST, sequence + 10),
          unit.port,
        );
        assert.equal(scan[6] & 0x10, 0);
      }
    });
  }
});

const blankFrameCases = [
  { name: 'an IDN-Stream empty frame', close: false },
  { name: 'an IDN channel close', close: true },
];

test('empty frames and channel closes blank the laser', async (t) => {
  for (const [index, row] of blankFrameCases.entries()) {
    await t.test(row.name, async (st) => {
      const unit = await startUnit(st);
      const client = await openClient(st);
      let blankIndex = 0;

      if (row.close) {
        const [openPacket] = encodeIdn(
          { source: 'idn', fixture: 'laser', pps: 20000, points: [0, 0, 1, 0, 0] },
          { sequence: index },
        );
        await client.send(openPacket, unit.port);
        await unit.nextFrame(0);
        blankIndex = 1;
      }

      const packets = row.close
        ? encodeIdnClose({ sequence: 20 + index })
        : encodeIdn(
            { source: 'idn', fixture: 'laser', pps: 20000, points: [] },
            { sequence: 20 + index },
          );
      assert.ok(packets.length > 0);
      for (const packet of packets) await client.send(packet, unit.port);

      const blank = await unit.nextFrame(blankIndex);
      assert.equal(blank.fixture, 'laser');
      assert.equal(blank.pps, 20000);
      assert.deepEqual(blank.points, []);
      await delay(20);
      assert.equal(unit.frames.length, blankIndex + 1);
      const scan = await client.exchange(helloPacket(IDN_CMD.SCAN_REQUEST, 30 + index), unit.port);
      assert.equal(scan[6] & 0x10, row.close ? 0x00 : 0x10);
    });
  }
});

test('malformed packets produce no frame and no throw', async (t) => {
  const sample = { source: 'idn', fixture: 'laser', pps: 20000, points: [0.1, -0.2, 1, 0, 0] };
  const [validPacket] = encodeIdn(sample, { channelId: 0, timestampUs: 10_000, configure: true });
  const malformedCases = [
    { name: 'empty packet', packet: Buffer.alloc(0) },
    { name: 'short header', packet: Buffer.from([0x40, 0x00]) },
    { name: 'wrong command', packet: Buffer.from([0xfe, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00]) },
    { name: 'truncated channel header', packet: Buffer.from([0x40, 0x00, 0x00, 0x01, 0x00, 0x08]) },
    { name: 'truncated chunk header', packet: validPacket.subarray(0, 10) },
    { name: 'truncated sample chunk', packet: validPacket.subarray(0, validPacket.byteLength - 3) },
  ];
  const unit = await startUnit(t);
  const client = await openClient(t);
  for (const [index, row] of malformedCases.entries()) {
    await t.test(row.name, async () => {
      await client.send(row.packet, unit.port);
      // A scan round-trip proves the unit processed the bad packet and stayed alive.
      const scan = await client.exchange(helloPacket(0x10, 100 + index), unit.port);
      assert.equal(scan[0], 0x11);
      assert.equal(unit.frames.length, 0);
    });
  }
  const [canary] = encodeIdn(sample, { channelId: 0, timestampUs: 50_000, configure: true });
  await client.send(canary, unit.port);
  const decoded = await unit.nextFrame(0);
  assert.equal(unit.frames.length, 1);
  assert.equal(decoded.points.length, 5);
});

const sceneSafetyCases = LASER_SCENES.map((scene) => ({ scene }));

test('every example scene fits the scanner budget and stays above crowd head height', async (t) => {
  const tanHalf = Math.tan(Math.PI / 6);
  const cos12 = Math.cos((12 * Math.PI) / 180);
  const sin12 = Math.sin((12 * Math.PI) / 180);
  const times = [0, 0.9, 2.5, 4.7];

  for (const row of sceneSafetyCases) {
    await t.test(row.scene, () => {
      for (const seconds of times) {
        const frame = laserScene(row.scene, seconds);
        assert.deepEqual(frame, laserScene(row.scene, seconds));
        assert.equal(frame.points.length % 5, 0);
        const pointCount = frame.points.length / 5;
        assert.ok(pointCount >= 2 && pointCount <= 666, `${row.scene} points: ${pointCount}`);
        assert.deepEqual(frame.points.slice(2, 5), [0, 0, 0], `${row.scene} first point blanked`);

        let litCount = 0;
        for (let i = 0; i < frame.points.length; i += 5) {
          if (frame.points[i + 2] + frame.points[i + 3] + frame.points[i + 4] === 0) continue;
          litCount++;
          const lx = frame.points[i] * tanHalf;
          const ly = frame.points[i + 1] * tanHalf;
          let dx = lx;
          let dy = ly * cos12 - sin12;
          let dz = ly * sin12 + cos12;
          const len = Math.hypot(dx, dy, dz);
          dx /= len;
          dy /= len;
          dz /= len;
          assert.ok(dz > 0, `${row.scene} aims toward audience`);
          const yAtCrowdBack = 2.45 + (3.9 - -3.95) * (dy / dz);
          assert.ok(yAtCrowdBack >= 2.0, `${row.scene} Y=${yAtCrowdBack.toFixed(3)} at crowd back`);
          let tRoom = 99;
          if (dx > 1e-7) tRoom = Math.min(tRoom, 2.5 / dx);
          if (dx < -1e-7) tRoom = Math.min(tRoom, -2.5 / dx);
          if (dy > 1e-7) tRoom = Math.min(tRoom, (2.6 - 2.45) / dy);
          if (dy < -1e-7) tRoom = Math.min(tRoom, -2.45 / dy);
          if (dz > 1e-7) tRoom = Math.min(tRoom, (6.0 - -3.95) / dz);
          assert.ok(tRoom >= 2.5, `${row.scene} ray length ${tRoom.toFixed(2)} m`);
        }
        assert.ok(litCount > 0, `${row.scene} draws lit points`);
      }
    });
  }
});
