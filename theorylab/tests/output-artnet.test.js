import assert from "node:assert/strict";
import { test } from "node:test";
import {
  nextArtNetSequence,
  packetizeArtNet,
  readArtNetPacket,
} from "../src/outputs/artnet.js";

test("Art-Net sends ArtDmx with exact header and an even final length", () => {
  const payload = Uint8Array.from({ length: 513 }, (_, index) =>
    index & 0xff,
  );
  const packets = packetizeArtNet(payload, {
    firstPortAddress: 5,
    sequences: [0, 255],
  });
  const first = readArtNetPacket(packets[0]);
  const last = readArtNetPacket(packets[1]);

  assert.equal(packets.length, 2);
  assert.equal(first.packet.length, 530);
  assert.deepEqual(
    Array.from(first.packet.slice(0, 18)),
    [
      0x41, 0x72, 0x74, 0x2d, 0x4e, 0x65, 0x74, 0,
      0x00, 0x50, 0x00, 0x0e, 1, 0, 5, 0, 0x02, 0x00,
    ],
  );
  assert.equal(first.sequence, 1);
  assert.equal(first.portAddress, 5);
  assert.equal(first.length, 512);
  assert.equal(last.packet.length, 20);
  assert.equal(last.sequence, 255);
  assert.equal(last.portAddress, 6);
  assert.equal(last.length, 2);
  assert.deepEqual(Array.from(last.data), [0, 0]);
});

test("Art-Net sequence advances independently and skips zero", () => {
  assert.equal(nextArtNetSequence(0), 1);
  assert.equal(nextArtNetSequence(254), 255);
  assert.equal(nextArtNetSequence(255), 1);
});

test("Art-Net refuses reserved Port-Address zero and an overflowing route", () => {
  assert.throws(
    () => packetizeArtNet([1, 2], { firstPortAddress: 0 }),
    /Port-Address/,
  );
  assert.throws(
    () => packetizeArtNet(new Uint8Array(513), { firstPortAddress: 32_767 }),
    /Port-Address/,
  );
});
