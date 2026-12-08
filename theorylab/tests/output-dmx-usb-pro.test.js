import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeDmxUsbPro,
  packetizeDmxUsbPro,
} from "../src/outputs/dmx-usb-pro.js";

test("USB DMX Pro sends an ENTTEC label 6 message with 512 slots", () => {
  const packet = encodeDmxUsbPro([17, 91, 35]);

  assert.equal(packet.length, 518);
  assert.deepEqual(Array.from(packet.slice(0, 5)), [0x7e, 0x06, 0x01, 0x02, 0]);
  assert.deepEqual(Array.from(packet.slice(5, 8)), [17, 91, 35]);
  assert.ok(packet.slice(8, 517).every((value) => value === 0));
  assert.equal(packet[517], 0xe7);
  assert.deepEqual(packetizeDmxUsbPro([17, 91, 35]), [packet]);
});

test("USB DMX Pro refuses more than one universe", () => {
  assert.throws(
    () => encodeDmxUsbPro(new Uint8Array(513)),
    /512/,
  );
});
