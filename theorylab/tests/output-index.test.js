import assert from "node:assert/strict";
import { test } from "node:test";
import { outputFrame, outputPackets } from "../src/outputs/index.js";
import { readDdpPacket } from "../src/outputs/ddp.js";
import { readDmxUsbPro } from "../src/outputs/dmx-usb-pro.js";

test("the output facade gathers one route before packetising it", () => {
  const values = { 0: 1, 512: 2, 1_024: 3, 1_536: 4 };
  const output = {
    id: "rows",
    kind: "ddp",
    color: "RGBW",
    route: [
      { start: 0, length: 320 },
      { start: 512, length: 320 },
      { start: 1_024, length: 320 },
      { start: 1_536, length: 320 },
    ],
  };
  const frame = outputFrame(values, output, { sequence: 0 });
  const packet = readDdpPacket(frame.packets[0]);

  assert.equal(frame.data.length, 1_280);
  assert.deepEqual(
    [frame.data[0], frame.data[320], frame.data[640], frame.data[960]],
    [1, 2, 3, 4],
  );
  assert.equal(packet.sequence, 1);
  assert.equal(packet.length, 1_280);
});

test("USB output is one gathered span and pads to 512 slots", () => {
  const output = {
    id: "usb",
    kind: "usb-dmx",
    route: { start: 1, length: 3 },
  };
  const [packet] = outputPackets([10, 17, 91, 35], output);
  const decoded = readDmxUsbPro(packet);

  assert.deepEqual(Array.from(decoded.slots.slice(0, 3)), [17, 91, 35]);
  assert.ok(decoded.slots.slice(3).every((value) => value === 0));
  assert.throws(
    () =>
      outputPackets([1, 2], {
        ...output,
        route: [
          { start: 0, length: 1 },
          { start: 1, length: 1 },
        ],
      }),
    /exactly one route span/,
  );
});
