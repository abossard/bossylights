import { readU16LE, toBytes, writeU16LE } from "./common.js";

export const DMX_SLOTS = 512;
export const ENTTEC_LABEL_SEND_DMX = 0x06;

export function encodeDmxUsbPro(slots) {
  const route = toBytes(slots, "DMX slots");
  if (route.length > DMX_SLOTS) {
    throw new RangeError("USB DMX Pro carries at most 512 slots.");
  }

  const packet = new Uint8Array(518);
  packet[0] = 0x7e;
  packet[1] = ENTTEC_LABEL_SEND_DMX;
  writeU16LE(packet, 2, 513);
  packet[4] = 0;
  packet.set(route, 5);
  packet[517] = 0xe7;
  return packet;
}

export function packetizeDmxUsbPro(slots) {
  return [encodeDmxUsbPro(slots)];
}

export function readDmxUsbPro(packetValue) {
  const packet = toBytes(packetValue, "USB DMX Pro packet");
  if (
    packet.length !== 518 ||
    packet[0] !== 0x7e ||
    packet[1] !== ENTTEC_LABEL_SEND_DMX ||
    readU16LE(packet, 2) !== 513 ||
    packet[517] !== 0xe7
  ) {
    throw new RangeError("Packet is not a 512-slot ENTTEC label 6 message.");
  }
  return {
    packet,
    label: packet[1],
    length: 513,
    startCode: packet[4],
    slots: packet.slice(5, 517),
  };
}

export const encodeUsbDmx = encodeDmxUsbPro;
