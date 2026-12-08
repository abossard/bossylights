import {
  readU16BE,
  toBytes,
  writeU16BE,
} from "./common.js";

export const ARTNET_PORT = 6_454;
export const ARTDMX_OPCODE = 0x5000;
export const ARTNET_PROTOCOL_VERSION = 14;
export const ARTNET_UNIVERSE_SLOTS = 512;

export function packetizeArtNet(
  values,
  {
    firstPortAddress,
    firstUniverse,
    portAddress,
    universe,
    sequence = 0,
    sequences,
  } = {},
) {
  const data = toBytes(values, "Art-Net data");
  const first = firstPortAddress ?? firstUniverse ?? portAddress ?? universe ?? 1;
  validatePortAddress(first);
  if (data.length === 0) return [];
  const packets = [];

  for (
    let dataOffset = 0, index = 0;
    dataOffset < data.length;
    dataOffset += ARTNET_UNIVERSE_SLOTS, index += 1
  ) {
    const address = first + index;
    validatePortAddress(address);
    const sourceLength = Math.min(
      ARTNET_UNIVERSE_SLOTS,
      data.length - dataOffset,
    );
    const wireLength =
      sourceLength === 512 || sourceLength % 2 === 0
        ? sourceLength
        : sourceLength + 1;
    const requestedSequence =
      sequences === undefined
        ? sequence
        : sequenceAt(sequences, index, address, 0);
    const packetSequence = sequenceToSend(requestedSequence);
    const packet = new Uint8Array(18 + wireLength);

    packet.set([0x41, 0x72, 0x74, 0x2d, 0x4e, 0x65, 0x74, 0], 0);
    packet[8] = 0x00;
    packet[9] = 0x50;
    writeU16BE(packet, 10, ARTNET_PROTOCOL_VERSION);
    packet[12] = packetSequence;
    packet[13] = 0;
    packet[14] = address & 0xff;
    packet[15] = (address >> 8) & 0x7f;
    writeU16BE(packet, 16, wireLength);
    packet.set(data.subarray(dataOffset, dataOffset + sourceLength), 18);
    packets.push(packet);
  }
  return packets;
}

export function nextArtNetSequence(sequence) {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 255) {
    throw new RangeError("Art-Net sequence must be from 0 to 255.");
  }
  return sequence === 0 || sequence === 255 ? 1 : sequence + 1;
}

export function readArtNetPacket(packetValue) {
  const packet = toBytes(packetValue, "Art-Net packet");
  if (packet.length < 18) throw new RangeError("Art-Net packet is too short.");
  const id = String.fromCharCode(...packet.slice(0, 7));
  if (id !== "Art-Net" || packet[7] !== 0) {
    throw new RangeError("Packet does not start with Art-Net.");
  }
  const opcode = packet[8] | (packet[9] << 8);
  const length = readU16BE(packet, 16);
  if (packet.length !== 18 + length) {
    throw new RangeError("Art-Net packet length does not match its payload.");
  }
  return {
    packet,
    opcode,
    protocolVersion: readU16BE(packet, 10),
    sequence: packet[12],
    physical: packet[13],
    portAddress: (packet[15] << 8) | packet[14],
    length,
    data: packet.slice(18),
  };
}

export const encodeArtNet = packetizeArtNet;

function validatePortAddress(value) {
  if (!Number.isInteger(value) || value < 1 || value > 32_767) {
    throw new RangeError("Art-Net Port-Address must be from 1 to 32,767.");
  }
}

function sequenceAt(source, index, address, fallback) {
  if (Array.isArray(source) || ArrayBuffer.isView(source)) {
    return source[index] ?? fallback;
  }
  if (source instanceof Map) {
    return source.get(address) ?? source.get(index) ?? fallback;
  }
  if (source && typeof source === "object") {
    return source[address] ?? source[index] ?? fallback;
  }
  return source ?? fallback;
}

function sequenceToSend(sequence) {
  if (!Number.isInteger(sequence) || sequence < 0 || sequence > 255) {
    throw new RangeError("Art-Net sequence must be from 0 to 255.");
  }
  return sequence || 1;
}
