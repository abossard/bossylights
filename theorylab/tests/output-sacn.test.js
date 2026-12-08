import assert from "node:assert/strict";
import { test } from "node:test";
import {
  nextSacnSequence,
  packetizeSacn,
  readSacnPacket,
  sacnTerminationRounds,
} from "../src/outputs/sacn.js";

const CID = "12345678-1234-4234-8234-123456789abc";

test("sACN data uses E1.31 root, framing and DMP headers", () => {
  const [packet] = packetizeSacn([17, 91, 35], {
    firstUniverse: 1,
    sequences: [0],
    cid: CID,
    sourceName: "Bossylights 1",
  });
  const decoded = readSacnPacket(packet);

  assert.equal(packet.length, 129);
  assert.deepEqual(Array.from(packet.slice(0, 4)), [0x00, 0x10, 0x00, 0x00]);
  assert.equal(packet[16] << 8 | packet[17], 0x7071);
  assert.deepEqual(Array.from(packet.slice(18, 22)), [0, 0, 0, 4]);
  assert.equal(packet[38] << 8 | packet[39], 0x705b);
  assert.deepEqual(Array.from(packet.slice(40, 44)), [0, 0, 0, 2]);
  assert.equal(packet[108], 100);
  assert.equal(packet[111], 0);
  assert.equal(packet[112], 0);
  assert.equal(packet[113] << 8 | packet[114], 1);
  assert.equal(packet[115] << 8 | packet[116], 0x700e);
  assert.equal(packet[117], 0x02);
  assert.equal(packet[118], 0xa1);
  assert.equal(packet[123] << 8 | packet[124], 4);
  assert.equal(packet[125], 0);
  assert.deepEqual(Array.from(packet.slice(126)), [17, 91, 35]);
  assert.deepEqual(
    Array.from(decoded.cid),
    [0x12, 0x34, 0x56, 0x78, 0x12, 0x34, 0x42, 0x34, 0x82, 0x34, 0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc],
  );
  assert.equal(decoded.sourceName, "Bossylights 1");
  assert.equal(decoded.sequence, 0);
});

test("sACN cuts 513 bytes into universes with independent sequences", () => {
  const packets = packetizeSacn(new Uint8Array(513).fill(4), {
    firstUniverse: 8,
    sequences: [0, 254],
  });
  const first = readSacnPacket(packets[0]);
  const last = readSacnPacket(packets[1]);

  assert.deepEqual(
    packets.map((packet) => packet.length),
    [638, 127],
  );
  assert.equal(first.universe, 8);
  assert.equal(first.sequence, 0);
  assert.equal(first.length, 512);
  assert.equal(last.universe, 9);
  assert.equal(last.sequence, 254);
  assert.equal(last.length, 1);
  assert.equal(nextSacnSequence(0), 1);
  assert.equal(nextSacnSequence(255), 0);
});

test("sACN sends three terminated, start-code-only rounds for each universe", () => {
  const packets = sacnTerminationRounds([1, 4], {
    sequences: [10, 20],
    cid: CID,
  });
  const decoded = packets.map(readSacnPacket);

  assert.equal(packets.length, 6);
  assert.deepEqual(
    decoded.map(({ universe }) => universe),
    [1, 4, 1, 4, 1, 4],
  );
  assert.deepEqual(
    decoded.map(({ sequence }) => sequence),
    [10, 20, 11, 21, 12, 22],
  );
  assert.ok(decoded.every(({ terminated }) => terminated));
  assert.ok(decoded.every(({ length }) => length === 0));
  assert.ok(packets.every((packet) => packet.length === 126));
});
