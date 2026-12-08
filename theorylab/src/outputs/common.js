export function toBytes(values, label = "bytes") {
  if (values == null || typeof values[Symbol.iterator] !== "function") {
    throw new TypeError(`${label} must be an iterable of bytes.`);
  }
  const source = Array.from(values);
  const bytes = new Uint8Array(source.length);
  source.forEach((value, index) => {
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      throw new RangeError(`${label}[${index}] must be an integer from 0 to 255.`);
    }
    bytes[index] = value;
  });
  return bytes;
}

export function writeU16BE(bytes, offset, value) {
  assertInteger(value, "16-bit value", 0, 0xffff);
  bytes[offset] = value >> 8;
  bytes[offset + 1] = value;
}

export function writeU16LE(bytes, offset, value) {
  assertInteger(value, "16-bit value", 0, 0xffff);
  bytes[offset] = value;
  bytes[offset + 1] = value >> 8;
}

export function writeU32BE(bytes, offset, value) {
  assertInteger(value, "32-bit value", 0, 0xffff_ffff);
  bytes[offset] = Math.floor(value / 0x100_0000);
  bytes[offset + 1] = Math.floor(value / 0x1_0000) & 0xff;
  bytes[offset + 2] = Math.floor(value / 0x100) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

export function readU16BE(bytes, offset) {
  return bytes[offset] * 0x100 + bytes[offset + 1];
}

export function readU16LE(bytes, offset) {
  return bytes[offset] + bytes[offset + 1] * 0x100;
}

export function readU32BE(bytes, offset) {
  return (
    bytes[offset] * 0x100_0000 +
    bytes[offset + 1] * 0x100_00 +
    bytes[offset + 2] * 0x100 +
    bytes[offset + 3]
  );
}

export function writeAscii(bytes, offset, length, text) {
  const encoded = new TextEncoder().encode(String(text));
  if (encoded.length > length) {
    throw new RangeError(`Text must fit in ${length} bytes.`);
  }
  bytes.set(encoded, offset);
}

export function readAscii(bytes, offset, length) {
  const field = bytes.slice(offset, offset + length);
  let end = field.length;
  while (end > 0 && field[end - 1] === 0) end -= 1;
  return new TextDecoder().decode(field.slice(0, end));
}

export function parseUuid(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") {
    const hex = value.replace(/[{}-]/g, "");
    if (!/^[0-9a-f]{32}$/i.test(hex)) {
      throw new TypeError("CID must be a UUID string or 16 bytes.");
    }
    return Uint8Array.from(
      hex.match(/.{2}/g),
      (part) => Number.parseInt(part, 16),
    );
  }
  const bytes = toBytes(value, "CID");
  if (bytes.length !== 16) throw new RangeError("CID must contain 16 bytes.");
  return bytes;
}

export function utf8Length(text) {
  return new TextEncoder().encode(String(text)).length;
}

function assertInteger(value, label, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(
      `${label} must be an integer from ${minimum} to ${maximum}.`,
    );
  }
}
