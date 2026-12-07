import {
  parseUuid,
  readAscii,
  readU16BE,
  toBytes,
  utf8Length,
  writeAscii,
  writeU16BE,
  writeU32BE,
} from "./common.js";

export const SACN_PORT = 5_568;
export const SACN_DISCOVERY_UNIVERSE = 64_214;
export const SACN_UNIVERSE_SLOTS = 512;
export const DEFAULT_SACN_PRIORITY = 100;

const NIL_CID = Uint8Array.from({ length: 16 }, () => 0);
const PACKET_ID = Uint8Array.from([
  0x41,
  0x53,
  0x43,
  0x2d,
  0x45,
  0x31,
  0x2e,
  0x31,
  0x37,
  0x00,
  0x00,
  0x00,
]);

export function packetizeSacn(
  values,
  {
    firstUniverse = 1,
    universe,
    sequence = 0,
    sequences,
    ...options
  } = {},
) {
  const data = toBytes(values, "sACN data");
  if (data.length === 0) return [];
  const first = universe ?? firstUniverse;
  validateUniverse(first);
  const packets = [];

  for (
    let offset = 0, index = 0;
    offset < data.length;
    offset += SACN_UNIVERSE_SLOTS, index += 1
  ) {
    const packetUniverse = first + index;
    validateUniverse(packetUniverse);
    const payload = data.subarray(
      offset,
      Math.min(offset + SACN_UNIVERSE_SLOTS, data.length),
    );
    packets.push(
      encodeSacnPacket(payload, {
        ...options,
        universe: packetUniverse,
        sequence: sequenceAt(sequences, index, packetUniverse, sequence),
      }),
    );
  }
  return packets;
}

export function encodeSacnPacket(
  values = [],
  {
    universe = 1,
    sequence = 0,
    cid,
    sourceName = "Bossylights",
    priority = DEFAULT_SACN_PRIORITY,
    syncAddress = 0,
    preview = false,
    forceSync = false,
    terminated = false,
  } = {},
) {
  const slots = toBytes(values, "sACN slots");
  if (slots.length > SACN_UNIVERSE_SLOTS) {
    throw new RangeError("sACN carries at most 512 slots per universe.");
  }
  validateUniverse(universe);
  validateByte(sequence, "sACN sequence");
  if (!Number.isInteger(priority) || priority < 0 || priority > 200) {
    throw new RangeError("sACN priority must be from 0 to 200.");
  }
  if (utf8Length(sourceName) > 63) {
    throw new RangeError("sACN source name must fit with a terminating zero.");
  }
  if (
    !Number.isInteger(syncAddress) ||
    syncAddress < 0 ||
    syncAddress > 0xffff
  ) {
    throw new RangeError("sACN sync address must be from 0 to 65,535.");
  }

  const packet = new Uint8Array(126 + slots.length);
  writeU16BE(packet, 0, 0x0010);
  writeU16BE(packet, 2, 0x0000);
  packet.set(PACKET_ID, 4);
  writeU16BE(packet, 16, 0x7000 | (110 + slots.length));
  writeU32BE(packet, 18, 0x0000_0004);
  packet.set(parseUuid(cid) ?? NIL_CID, 22);
  writeU16BE(packet, 38, 0x7000 | (88 + slots.length));
  writeU32BE(packet, 40, 0x0000_0002);
  writeAscii(packet, 44, 64, sourceName);
  packet[108] = priority;
  writeU16BE(packet, 109, syncAddress);
  packet[111] = sequence;
  packet[112] =
    (preview ? 0x80 : 0) |
    (terminated ? 0x40 : 0) |
    (forceSync ? 0x20 : 0);
  writeU16BE(packet, 113, universe);
  writeU16BE(packet, 115, 0x7000 | (11 + slots.length));
  packet[117] = 0x02;
  packet[118] = 0xa1;
  writeU16BE(packet, 119, 0);
  writeU16BE(packet, 121, 1);
  writeU16BE(packet, 123, slots.length + 1);
  packet[125] = 0;
  packet.set(slots, 126);
  return packet;
}

export function sacnTerminationRounds(
  universes,
  {
    rounds = 3,
    sequences,
    sequence = 0,
    ...options
  } = {},
) {
  const listed = Array.from(universes, (value) => {
    validateUniverse(value);
    return value;
  });
  if (!Number.isInteger(rounds) || rounds < 0 || rounds > 3) {
    throw new RangeError("sACN termination sends from zero to three rounds.");
  }

  const packets = [];
  for (let round = 0; round < rounds; round += 1) {
    listed.forEach((currentUniverse, index) => {
      const firstSequence = sequenceAt(
        sequences,
        index,
        currentUniverse,
        sequence,
      );
      let sentSequence = firstSequence;
      for (let step = 0; step < round; step += 1) {
        sentSequence = nextSacnSequence(sentSequence);
      }
      packets.push(
        encodeSacnPacket([], {
          ...options,
          universe: currentUniverse,
          sequence: sentSequence,
          terminated: true,
        }),
      );
    });
  }
  return packets;
}

export function nextSacnSequence(sequence) {
  validateByte(sequence, "sACN sequence");
  return (sequence + 1) & 0xff;
}

export function readSacnPacket(packetValue) {
  const packet = toBytes(packetValue, "sACN packet");
  if (packet.length < 126) throw new RangeError("sACN packet is too short.");
  const valueCount = readU16BE(packet, 123);
  if (valueCount < 1 || packet.length !== 125 + valueCount) {
    throw new RangeError("sACN packet length does not match its values.");
  }
  return {
    packet,
    rootLength: readU16BE(packet, 16) & 0x0fff,
    rootVector: packet.slice(18, 22),
    cid: packet.slice(22, 38),
    framingLength: readU16BE(packet, 38) & 0x0fff,
    framingVector: packet.slice(40, 44),
    sourceName: readAscii(packet, 44, 64),
    priority: packet[108],
    syncAddress: readU16BE(packet, 109),
    sequence: packet[111],
    options: packet[112],
    preview: (packet[112] & 0x80) !== 0,
    terminated: (packet[112] & 0x40) !== 0,
    universe: readU16BE(packet, 113),
    dmpLength: readU16BE(packet, 115) & 0x0fff,
    dmpVector: packet[117],
    startCode: packet[125],
    length: valueCount - 1,
    data: packet.slice(126),
  };
}

export const encodeSacn = packetizeSacn;

function validateUniverse(value) {
  if (!Number.isInteger(value) || value < 1 || value > 63_999) {
    throw new RangeError("sACN universe must be from 1 to 63,999.");
  }
}

function validateByte(value, label) {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`${label} must be from 0 to 255.`);
  }
}

function sequenceAt(source, index, universe, fallback) {
  if (Array.isArray(source) || ArrayBuffer.isView(source)) {
    return source[index] ?? fallback;
  }
  if (source instanceof Map) {
    return source.get(universe) ?? source.get(index) ?? fallback;
  }
  if (source && typeof source === "object") {
    return source[universe] ?? source[index] ?? fallback;
  }
  return source ?? fallback;
}
