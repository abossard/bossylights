import {
  readU16BE,
  readU32BE,
  toBytes,
  writeU16BE,
  writeU32BE,
} from "./common.js";

export const DDP_PORT = 4_048;
export const DDP_MAX_DATA = 1_440;
export const DDP_VERSION = 0x40;

export function packetizeDdp(
  values,
  { color = "RGB", colour, sequence = 0, baseOffset = 0 } = {},
) {
  const data = toBytes(values, "DDP data");
  const pixel = pixelFormat(colour ?? color);
  if (data.length % pixel.bytes > 0) {
    throw new RangeError(
      `DDP route must contain a whole ${pixel.name} pixel.`,
    );
  }
  if (data.length === 0) return [];
  const sentSequence =
    sequence === 0 ? 1 : requireDdpSequence(sequence, "DDP sequence");

  if (
    !Number.isInteger(baseOffset) ||
    baseOffset < 0 ||
    baseOffset > 0xffff_ffff
  ) {
    throw new RangeError("DDP base offset must be a 32-bit integer.");
  }

  const packets = [];
  for (let offset = 0; offset < data.length; offset += DDP_MAX_DATA) {
    const length = Math.min(DDP_MAX_DATA, data.length - offset);
    const packetOffset = baseOffset + offset;
    if (packetOffset + length > 0x1_0000_0000) {
      throw new RangeError("DDP packet offset must fit in 32 bits.");
    }
    const last = offset + length === data.length;
    const packet = new Uint8Array(10 + length);
    packet[0] = DDP_VERSION | (last ? 0x01 : 0);
    packet[1] = sentSequence;
    packet[2] = pixel.dataType;
    packet[3] = 1;
    writeU32BE(packet, 4, packetOffset);
    writeU16BE(packet, 8, length);
    packet.set(data.subarray(offset, offset + length), 10);
    packets.push(packet);
  }
  return packets;
}

export function nextDdpSequence(sequence) {
  requireDdpSequence(sequence, "DDP sequence", true);
  return (sequence % 15) + 1;
}

export function readDdpPacket(packetValue) {
  const packet = toBytes(packetValue, "DDP packet");
  if (packet.length < 10) throw new RangeError("DDP packet is too short.");
  const length = readU16BE(packet, 8);
  if (packet.length !== 10 + length) {
    throw new RangeError("DDP packet length does not match its payload.");
  }
  return {
    packet,
    flags: packet[0],
    version: packet[0] & 0xc0,
    push: (packet[0] & 0x01) === 1,
    sequence: packet[1],
    dataType: packet[2],
    id: packet[3],
    offset: readU32BE(packet, 4),
    length,
    data: packet.slice(10),
  };
}

export const encodeDdp = packetizeDdp;

function pixelFormat(color) {
  const normalized = String(color).toUpperCase();
  if (normalized === "RGB") return { name: "RGB", bytes: 3, dataType: 0x0b };
  if (normalized === "RGBW") return { name: "RGBW", bytes: 4, dataType: 0x1b };
  throw new RangeError("DDP color must be RGB or RGBW.");
}

function requireDdpSequence(sequence, label, allowZero = false) {
  const minimum = allowZero ? 0 : 1;
  if (!Number.isInteger(sequence) || sequence < minimum || sequence > 15) {
    throw new RangeError(`${label} must be from ${minimum} to 15.`);
  }
  return sequence;
}
