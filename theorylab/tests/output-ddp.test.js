import assert from "node:assert/strict";
import { test } from "node:test";
import {
  nextDdpSequence,
  packetizeDdp,
  readDdpPacket,
} from "../src/outputs/ddp.js";

test("four joined WLED rows become one RGBW DDP packet with PUSH", () => {
  const rows = Uint8Array.from({ length: 1_280 }, (_, index) =>
    index === 0 || index === 320 || index === 640 || index === 960
      ? 255
      : index & 0xff,
  );
  const [packet] = packetizeDdp(rows, { color: "RGBW", sequence: 1 });
  const decoded = readDdpPacket(packet);

  assert.equal(packet.length, 1_290);
  assert.deepEqual(
    {
      flags: decoded.flags,
      sequence: decoded.sequence,
      dataType: decoded.dataType,
      id: decoded.id,
      offset: decoded.offset,
      length: decoded.length,
      push: decoded.push,
    },
    {
      flags: 0x41,
      sequence: 1,
      dataType: 0x1b,
      id: 1,
      offset: 0,
      length: 1_280,
      push: true,
    },
  );
  assert.deepEqual(decoded.data, rows);
});

test("DDP splits at 1440 data bytes with offsets and one frame sequence", () => {
  const payload = Uint8Array.from({ length: 1_500 }, (_, index) =>
    index & 0xff,
  );
  const packets = packetizeDdp(payload, { color: "RGB", sequence: 7 });
  const first = readDdpPacket(packets[0]);
  const last = readDdpPacket(packets[1]);

  assert.equal(packets.length, 2);
  assert.equal(first.flags, 0x40);
  assert.equal(first.offset, 0);
  assert.equal(first.length, 1_440);
  assert.equal(last.flags, 0x41);
  assert.equal(last.offset, 1_440);
  assert.equal(last.length, 60);
  assert.equal(first.sequence, 7);
  assert.equal(last.sequence, 7);
});

test("DDP validates whole pixels and wraps sequence 15 to 1", () => {
  assert.throws(
    () => packetizeDdp(new Uint8Array(2), { color: "RGB" }),
    /whole RGB pixel/,
  );
  assert.equal(nextDdpSequence(0), 1);
  assert.equal(nextDdpSequence(7), 8);
  assert.equal(nextDdpSequence(15), 1);
});
