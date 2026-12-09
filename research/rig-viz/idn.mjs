
import dgram from 'node:dgram';
import { createHash } from 'node:crypto';

export const IDN_PORT = 7255;
export const MAX_POINTS = 4096;

export const IDN_CMD = Object.freeze({
  VOID: 0x00,
  PING_REQUEST: 0x08,
  PING_RESPONSE: 0x09,
  SCAN_REQUEST: 0x10,
  SCAN_RESPONSE: 0x11,
  SERVICEMAP_REQUEST: 0x12,
  SERVICEMAP_RESPONSE: 0x13,
  RT_CNLMSG: 0x40,
  RT_CNLMSG_ACKREQ: 0x41,
  RT_CNLMSG_CLOSE: 0x44,
  RT_CNLMSG_CLOSE_ACKREQ: 0x45,
  RT_CNLMSG_ABORT: 0x46,
  RT_ACKNOWLEDGE: 0x47,
});

export const IDN_SMOD = Object.freeze({
  VOID: 0x00,
  LPGRF_CONTINUOUS: 0x01,
  LPGRF_DISCRETE: 0x02,
});

export const IDN_CHUNK = Object.freeze({
  VOID: 0x00,
  LPGRF_WAVE: 0x01,
  LPGRF_FRAME: 0x02,
  LPGRF_FRAME_FIRST: 0x03,
  LPGRF_FRAME_SEQUEL: 0xc0,
});

export const IDN_TAG = Object.freeze({
  NOP: 0x0000,
  PRECISION: 0x4010,
  COORD_X: 0x4200,
  COORD_Y: 0x4210,
  COORD_Z: 0x4220,
  COLOR_RED: 0x527e,
  COLOR_GREEN: 0x5214,
  COLOR_BLUE: 0x51cc,
  INTENSITY: 0x5c10,
});

const IDN_PROTOCOL_VERSION = 0x01;
const IDN_STYPE_LAPRO = 0x80;
const IDN_SERVICE_ID = 1;
const IDN_SERVICE_NAME = 'Laser';
const CHNCFG_ROUTING = 0x01;
const CHNCFG_CLOSE = 0x02;
const MAX_CHANNELS = 256;
const MAX_REASSEMBLY_BYTES = 1024 * 1024;
const DEFAULT_LASER_PPS = 20000;

function makeUnitId(unitName) {
  const id = Buffer.alloc(16);
  const digest = createHash('sha256').update(String(unitName)).digest();
  id[0] = 0x07;
  id[1] = 0x01;
  id[2] = (digest[0] & 0xfe) | 0x02;
  for (let i = 1; i < 6; i++) id[2 + i] = digest[i];
  return id;
}

function makeFixedName(text) {
  const out = Buffer.alloc(20);
  out.write(String(text), 0, 20, 'utf8');
  return out;
}

function buildScanResponse(flags, sequence, unitId, hostNameBuf, status) {
  const res = Buffer.alloc(44);
  res[0] = IDN_CMD.SCAN_RESPONSE;
  res[1] = flags;
  res.writeUInt16BE(sequence, 2);
  res[4] = 40;
  res[5] = IDN_PROTOCOL_VERSION;
  res[6] = status;
  res[7] = 0;
  unitId.copy(res, 8);
  hostNameBuf.copy(res, 24);
  return res;
}

function buildServiceMapResponse(flags, sequence) {
  const res = Buffer.alloc(32);
  res[0] = IDN_CMD.SERVICEMAP_RESPONSE;
  res[1] = flags;
  res.writeUInt16BE(sequence, 2);
  res[4] = 4;
  res[5] = 24;
  res[6] = 0;
  res[7] = 1;
  res[8] = IDN_SERVICE_ID;
  res[9] = IDN_STYPE_LAPRO;
  res[10] = 0x01;
  res[11] = 0;
  makeFixedName(IDN_SERVICE_NAME).copy(res, 12);
  return res;
}

function buildAckResponse(flags, sequence, resultCode) {
  const res = Buffer.alloc(8);
  res[0] = IDN_CMD.RT_ACKNOWLEDGE;
  res[1] = flags;
  res.writeUInt16BE(sequence, 2);
  res[4] = 4;
  res[5] = resultCode;
  res.writeUInt16BE(0, 6);
  return res;
}

// IDN-Stream rev002: tags < 0x4000 carry no sample byte; tags >= 0x4000 consume 1 byte each.
function parseDescriptors(buf) {
  if (buf.length === 0 || (buf.length & 1) !== 0) return null;
  const fields = [];
  let byteOffset = 0;
  for (let i = 0; i < buf.length; i += 2) {
    const tag = buf.readUInt16BE(i);
    if (tag < 0x4000) continue;
    if (tag === IDN_TAG.PRECISION) {
      if (fields.length === 0) return null;
      const prev = fields[fields.length - 1];
      if (prev.bytes >= 4) return null;
      prev.bytes += 1;
      byteOffset += 1;
      continue;
    }
    let kind = 'skip';
    if (tag === IDN_TAG.COORD_X) kind = 'x';
    else if (tag === IDN_TAG.COORD_Y) kind = 'y';
    else if (tag >= 0x5000 && tag <= 0x53ff) {
      const wavelength = tag & 0x03ff;
      if (wavelength >= 590 && wavelength <= 780) kind = 'r';
      else if (wavelength >= 495 && wavelength < 590) kind = 'g';
      else if (wavelength >= 380 && wavelength < 495) kind = 'b';
    }
    fields.push({ kind, offset: byteOffset, bytes: 1 });
    byteOffset += 1;
  }
  if (byteOffset === 0) return null;
  let x = null;
  let y = null;
  let r = null;
  let g = null;
  let b = null;
  for (const field of fields) {
    if (field.kind === 'x') x = field;
    else if (field.kind === 'y') y = field;
    else if (field.kind === 'r') r = field;
    else if (field.kind === 'g') g = field;
    else if (field.kind === 'b') b = field;
  }
  if (!x || !y) return null;
  if (x.bytes > 2 || y.bytes > 2) return null;
  if ((r && r.bytes > 2) || (g && g.bytes > 2) || (b && b.bytes > 2)) return null;
  return { sampleSize: byteOffset, x, y, r, g, b };
}

function readSignedCoord(buf, base, field) {
  if (field.bytes === 2) return Math.max(-1, buf.readInt16BE(base + field.offset) / 32767);
  return Math.max(-1, buf.readInt8(base + field.offset) / 127);
}

function readColor(buf, base, field) {
  if (!field) return 0;
  if (field.bytes === 2) return buf.readUInt16BE(base + field.offset) / 65535;
  return buf[base + field.offset] / 255;
}

function decodeSamples(data, descriptor, durationUs, source, discrete = false) {
  const sampleCount = data.length / descriptor.sampleSize;
  const sampleIntervals = discrete ? (sampleCount > 1 ? sampleCount - 1 : 1) : sampleCount;
  const pps = (sampleIntervals * 1_000_000) / durationUs;
  const count = Math.min(sampleCount, MAX_POINTS);
  const points = new Array(count * 5);
  for (let i = 0; i < count; i++) {
    const base = i * descriptor.sampleSize;
    const out = i * 5;
    points[out] = readSignedCoord(data, base, descriptor.x);
    points[out + 1] = readSignedCoord(data, base, descriptor.y);
    points[out + 2] = readColor(data, base, descriptor.r);
    points[out + 3] = readColor(data, base, descriptor.g);
    points[out + 4] = readColor(data, base, descriptor.b);
  }
  return { source, fixture: 'laser', pps, points };
}

function blankFrame(source) {
  return { source, fixture: 'laser', pps: DEFAULT_LASER_PPS, points: [] };
}

function deleteClientChannels(channels, clientKey) {
  const prefix = `${clientKey}:`;
  let deleted = false;
  for (const key of channels.keys()) {
    if (!key.startsWith(prefix)) continue;
    channels.delete(key);
    deleted = true;
  }
  return deleted;
}

function processChannelMessage(packet, cmd, clientKey, channels, source) {
  const sessionClose =
    cmd === IDN_CMD.RT_CNLMSG_CLOSE ||
    cmd === IDN_CMD.RT_CNLMSG_CLOSE_ACKREQ ||
    cmd === IDN_CMD.RT_CNLMSG_ABORT;
  if (packet.length === 4 && sessionClose) {
    const deleted = deleteClientChannels(channels, clientKey);
    return { frame: deleted ? blankFrame(source) : null, ackCode: 0x00 };
  }
  if (packet.length < 12) return { frame: null, ackCode: 0xfe };
  const totalSize = packet.readUInt16BE(4);
  if (totalSize < 8 || 4 + totalSize > packet.length) return { frame: null, ackCode: 0xfe };
  const msg = packet.subarray(4, 4 + totalSize);
  const contentId = msg.readUInt16BE(2);
  if ((contentId & 0x8000) === 0) return { frame: null, ackCode: 0xfe };

  const flagBit = (contentId & 0x4000) !== 0;
  const channelId = (contentId >> 8) & 0x3f;
  const chunkType = contentId & 0xff;
  const timestamp = msg.readUInt32BE(4);
  const key = `${clientKey}:${channelId}`;

  let offset = 8;
  let closeAfter = sessionClose;
  let channel = channels.get(key) ?? null;
  let channelNeedsCommit = false;

  if (chunkType !== IDN_CHUNK.LPGRF_FRAME_SEQUEL && flagBit) {
    if (offset + 4 > totalSize) return { frame: null, ackCode: 0xfe };
    const wordCount = msg[offset];
    const cfgFlags = msg[offset + 1];
    const serviceId = msg[offset + 2];
    const serviceMode = msg[offset + 3];
    offset += 4;
    const cfgBytes = wordCount * 4;
    if (offset + cfgBytes > totalSize) return { frame: null, ackCode: 0xfe };
    if (cfgFlags & CHNCFG_CLOSE) closeAfter = true;

    let nextMode = channel ? channel.serviceMode : null;
    if ((cfgFlags & CHNCFG_ROUTING) !== 0 || serviceMode !== IDN_SMOD.VOID) {
      if (serviceId !== 0 && serviceId !== IDN_SERVICE_ID) return { frame: null, ackCode: 0xfd };
      if (serviceMode !== IDN_SMOD.LPGRF_CONTINUOUS && serviceMode !== IDN_SMOD.LPGRF_DISCRETE) {
        return { frame: null, ackCode: 0xfd };
      }
      nextMode = serviceMode;
    }

    let nextDescriptor = channel ? channel.descriptor : null;
    if (wordCount > 0) {
      nextDescriptor = parseDescriptors(msg.subarray(offset, offset + cfgBytes));
      if (!nextDescriptor) return { frame: null, ackCode: 0xfe };
    }
    offset += cfgBytes;

    if (nextMode !== null && nextDescriptor !== null) {
      channel = { serviceMode: nextMode, descriptor: nextDescriptor, fragment: null };
      channelNeedsCommit = true;
    }
  }

  let frame = null;

  if (chunkType === IDN_CHUNK.VOID) {
    // Valid empty chunk (config-only or channel close).
  } else if (chunkType === IDN_CHUNK.LPGRF_WAVE) {
    if (!channel || channel.serviceMode !== IDN_SMOD.LPGRF_CONTINUOUS || offset + 4 > totalSize) {
      return { frame: null, ackCode: 0xfe };
    }
    const durationUs = msg.readUInt32BE(offset) & 0x00ffffff;
    offset += 4;
    const sampleData = msg.subarray(offset, totalSize);
    if (durationUs === 0 || sampleData.length === 0 || sampleData.length % channel.descriptor.sampleSize !== 0) {
      return { frame: null, ackCode: 0xfe };
    }
    frame = decodeSamples(sampleData, channel.descriptor, durationUs, source);
  } else if (chunkType === IDN_CHUNK.LPGRF_FRAME) {
    if (!channel || channel.serviceMode !== IDN_SMOD.LPGRF_DISCRETE || offset + 4 > totalSize) {
      return { frame: null, ackCode: 0xfe };
    }
    const durationUs = msg.readUInt32BE(offset) & 0x00ffffff;
    offset += 4;
    const sampleData = msg.subarray(offset, totalSize);
    if (sampleData.length === 0) {
      if (durationUs !== 0) return { frame: null, ackCode: 0xfe };
      channel.fragment = null;
      frame = blankFrame(source);
    } else if (durationUs === 0 || sampleData.length % channel.descriptor.sampleSize !== 0) {
      return { frame: null, ackCode: 0xfe };
    } else {
      channel.fragment = null;
      frame = decodeSamples(sampleData, channel.descriptor, durationUs, source, true);
    }
  } else if (chunkType === IDN_CHUNK.LPGRF_FRAME_FIRST) {
    if (!channel || channel.serviceMode !== IDN_SMOD.LPGRF_DISCRETE || offset + 4 > totalSize) {
      return { frame: null, ackCode: 0xfe };
    }
    const durationUs = msg.readUInt32BE(offset) & 0x00ffffff;
    offset += 4;
    const sampleData = msg.subarray(offset, totalSize);
    if (durationUs === 0 || sampleData.length === 0 || sampleData.length > MAX_REASSEMBLY_BYTES) {
      return { frame: null, ackCode: 0xfe };
    }
    channel.fragment = {
      timestamp,
      durationUs,
      chunks: [Buffer.from(sampleData)],
      totalBytes: sampleData.length,
    };
  } else if (chunkType === IDN_CHUNK.LPGRF_FRAME_SEQUEL) {
    if (!channel || !channel.fragment || channel.fragment.timestamp !== timestamp) {
      return { frame: null, ackCode: 0xfe };
    }
    const sampleData = msg.subarray(offset, totalSize);
    const nextBytes = channel.fragment.totalBytes + sampleData.length;
    if (sampleData.length === 0 || nextBytes > MAX_REASSEMBLY_BYTES) {
      channel.fragment = null;
      return { frame: null, ackCode: 0xfe };
    }
    channel.fragment.chunks.push(Buffer.from(sampleData));
    channel.fragment.totalBytes = nextBytes;
    if (flagBit) {
      const frag = channel.fragment;
      channel.fragment = null;
      const fullData = Buffer.concat(frag.chunks, frag.totalBytes);
      if (fullData.length === 0 || fullData.length % channel.descriptor.sampleSize !== 0) {
        return { frame: null, ackCode: 0xfe };
      }
      frame = decodeSamples(fullData, channel.descriptor, frag.durationUs, source, true);
    }
  } else {
    return { frame: null, ackCode: 0xfe };
  }

  if (closeAfter) {
    const deleted = sessionClose
      ? deleteClientChannels(channels, clientKey)
      : channels.delete(key);
    if (deleted) frame = blankFrame(source);
  } else if (channelNeedsCommit && channel) {
    if (!channels.has(key) && channels.size >= MAX_CHANNELS) {
      const oldest = channels.keys().next().value;
      channels.delete(oldest);
    }
    channels.set(key, channel);
  }
  return { frame, ackCode: 0x00 };
}

function parseServiceMapResponse(message) {
  if (
    message.length < 8 ||
    message[0] !== IDN_CMD.SERVICEMAP_RESPONSE ||
    message[4] < 4 ||
    message[5] < 24
  ) {
    return [];
  }
  const structSize = message[4];
  const entrySize = message[5];
  const relayCount = message[6];
  const serviceCount = message[7];
  const entriesStart = 4 + structSize + relayCount * entrySize;
  if (entriesStart + serviceCount * entrySize > message.length) return [];
  const services = [];
  for (let i = 0; i < serviceCount; i++) {
    const offset = entriesStart + i * entrySize;
    const serviceType = message[offset + 1];
    if (serviceType !== IDN_STYPE_LAPRO) continue;
    services.push({
      serviceId: message[offset],
      serviceType,
      flags: message[offset + 2],
      name: message
        .subarray(offset + 4, offset + Math.min(entrySize, 24))
        .toString('utf8')
        .replace(/\0.*$/, ''),
    });
  }
  return services;
}

function helloPacket(command, sequence) {
  const packet = Buffer.alloc(4);
  packet[0] = command;
  packet.writeUInt16BE(sequence & 0xffff, 2);
  return packet;
}

function sendDatagram(socket, packet, port, host) {
  return new Promise((resolve, reject) => {
    socket.send(packet, port, host, (error) => (error ? reject(error) : resolve()));
  });
}

function waitMilliseconds(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, milliseconds)));
}

export async function discoverIdnUnits({
  host = '255.255.255.255',
  port = IDN_PORT,
  timeoutMs = 400,
} = {}) {
  const socket = dgram.createSocket('udp4');
  const unitsByAddress = new Map();
  let bound = false;

  socket.on('message', (message, rinfo) => {
    if (
      message.length < 44 ||
      message[0] !== IDN_CMD.SCAN_RESPONSE ||
      message[4] < 40 ||
      4 + message[4] > message.length
    ) {
      return;
    }
    const key = `${rinfo.address}:${rinfo.port}`;
    const end = 4 + message[4];
    const unitId = message.subarray(8, 24).toString('hex');
    unitsByAddress.set(key, {
      unitId,
      hostName: message
        .subarray(24, Math.min(end, 44))
        .toString('utf8')
        .replace(/\0.*$/, ''),
      protocolVersion: message[5],
      status: message[6],
      address: rinfo.address,
      port: rinfo.port,
      services: [],
    });
  });

  try {
    await new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.bind(0, '0.0.0.0', () => {
        bound = true;
        socket.removeListener('error', reject);
        socket.on('error', () => {});
        resolve();
      });
    });
    if (host === '255.255.255.255') socket.setBroadcast(true);

    await sendDatagram(socket, helloPacket(IDN_CMD.SCAN_REQUEST, 0), port, host);
    await waitMilliseconds(timeoutMs);

    const serviceSequence = 1;
    const onServiceMap = (message, rinfo) => {
      const unit = unitsByAddress.get(`${rinfo.address}:${rinfo.port}`);
      if (!unit || message[0] !== IDN_CMD.SERVICEMAP_RESPONSE) return;
      unit.services = parseServiceMapResponse(message);
    };
    socket.on('message', onServiceMap);
    const serviceRequests = [...unitsByAddress.values()].map((unit) =>
      sendDatagram(
        socket,
        helloPacket(IDN_CMD.SERVICEMAP_REQUEST, serviceSequence),
        unit.port,
        unit.address,
      ).catch(() => {}),
    );
    await Promise.all(serviceRequests);
    await waitMilliseconds(timeoutMs);
  } finally {
    if (bound) {
      await new Promise((resolve) => socket.close(resolve));
    } else {
      try {
        socket.close();
      } catch {
        // The socket was never bound.
      }
    }
  }

  return [...unitsByAddress.values()];
}

export function createIdnUnit({
  port = IDN_PORT,
  host = '0.0.0.0',
  unitName = 'Laserabc A2',
  source = 'idn',
  onFrame,
} = {}) {
  const socket = dgram.createSocket('udp4');
  const unitId = makeUnitId(unitName);
  const hostNameBuf = makeFixedName(unitName);
  const channels = new Map();
  let closing = null;
  let bound = false;

  const reply = (buf, rinfo) => {
    if (closing) return;
    socket.send(buf, rinfo.port, rinfo.address, () => {});
  };

  socket.on('message', (msg, rinfo) => {
    if (msg.length < 4) return;
    const cmd = msg[0];
    const flags = msg[1];
    const sequence = msg.readUInt16BE(2);

    if (cmd === IDN_CMD.PING_REQUEST) {
      const res = Buffer.from(msg);
      res[0] = IDN_CMD.PING_RESPONSE;
      reply(res, rinfo);
      return;
    }
    if (cmd === IDN_CMD.SCAN_REQUEST) {
      const status = 0x01 | (channels.size > 0 ? 0x10 : 0x00);
      reply(buildScanResponse(flags, sequence, unitId, hostNameBuf, status), rinfo);
      return;
    }
    if (cmd === IDN_CMD.SERVICEMAP_REQUEST) {
      reply(buildServiceMapResponse(flags, sequence), rinfo);
      return;
    }
    if (
      cmd === IDN_CMD.RT_CNLMSG ||
      cmd === IDN_CMD.RT_CNLMSG_ACKREQ ||
      cmd === IDN_CMD.RT_CNLMSG_CLOSE ||
      cmd === IDN_CMD.RT_CNLMSG_CLOSE_ACKREQ ||
      cmd === IDN_CMD.RT_CNLMSG_ABORT
    ) {
      const clientKey = `${rinfo.address}:${flags & 0x0f}`;
      const { frame, ackCode } = processChannelMessage(msg, cmd, clientKey, channels, source);
      if (cmd === IDN_CMD.RT_CNLMSG_ACKREQ || cmd === IDN_CMD.RT_CNLMSG_CLOSE_ACKREQ) {
        reply(buildAckResponse(flags, sequence, ackCode), rinfo);
      }
      if (frame && typeof onFrame === 'function') onFrame(frame, rinfo);
    }
  });

  const api = {
    close() {
      if (closing) return closing;
      channels.clear();
      closing = new Promise((resolve) => {
        try {
          socket.close(() => resolve());
        } catch {
          resolve();
        }
      });
      return closing;
    },
    address() {
      return socket.address();
    },
  };

  const ready = new Promise((resolve, reject) => {
    const onError = (err) => {
      socket.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      bound = true;
      socket.removeListener('error', onError);
      socket.on('error', () => {});
      resolve(api);
    };
    socket.once('error', onError);
    socket.once('listening', onListening);
    socket.once('close', () => {
      if (!bound) resolve(api);
    });
    socket.bind(port, host);
  });

  return Object.assign(ready, api);
}
