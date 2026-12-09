
import { IDN_CMD, IDN_SMOD, IDN_CHUNK, IDN_TAG, MAX_POINTS } from './idn.mjs';

const DEFAULT_PPS = 20000;
const DEFAULT_MAX_PAYLOAD = 1454;
const SAMPLE_BYTES = 7;

const STANDARD_DESCRIPTORS = [
  IDN_TAG.COORD_X,
  IDN_TAG.PRECISION,
  IDN_TAG.COORD_Y,
  IDN_TAG.PRECISION,
  IDN_TAG.COLOR_RED,
  IDN_TAG.COLOR_GREEN,
  IDN_TAG.COLOR_BLUE,
  IDN_TAG.NOP,
];

const ILDA_DEFAULT_PALETTE_RGB = [
  [255, 0, 0], [255, 16, 0], [255, 32, 0], [255, 48, 0],
  [255, 64, 0], [255, 80, 0], [255, 96, 0], [255, 112, 0],
  [255, 128, 0], [255, 144, 0], [255, 160, 0], [255, 176, 0],
  [255, 192, 0], [255, 208, 0], [255, 224, 0], [255, 240, 0],
  [255, 255, 0], [224, 255, 0], [192, 255, 0], [160, 255, 0],
  [128, 255, 0], [96, 255, 0], [64, 255, 0], [32, 255, 0],
  [0, 255, 0], [0, 255, 36], [0, 255, 73], [0, 255, 109],
  [0, 255, 146], [0, 255, 182], [0, 255, 219], [0, 255, 255],
  [0, 227, 255], [0, 198, 255], [0, 170, 255], [0, 142, 255],
  [0, 113, 255], [0, 85, 255], [0, 56, 255], [0, 28, 255],
  [0, 0, 255], [32, 0, 255], [64, 0, 255], [96, 0, 255],
  [128, 0, 255], [160, 0, 255], [192, 0, 255], [224, 0, 255],
  [255, 0, 255], [255, 32, 255], [255, 64, 255], [255, 96, 255],
  [255, 128, 255], [255, 160, 255], [255, 192, 255], [255, 224, 255],
  [255, 255, 255], [255, 224, 224], [255, 192, 192], [255, 160, 160],
  [255, 128, 128], [255, 96, 96], [255, 64, 64], [255, 32, 32],
];

const DEFAULT_PALETTE = ILDA_DEFAULT_PALETTE_RGB.map(([r, g, b]) => [r / 255, g / 255, b / 255]);

const RECORD_SIZES = new Map([
  [0, 8],
  [1, 6],
  [2, 3],
  [4, 10],
  [5, 8],
]);

function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof ArrayBuffer) return Buffer.from(input);
  if (ArrayBuffer.isView(input)) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  return null;
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return 0;
  return v < lo ? lo : v > hi ? hi : v;
}

function normCoord(s16) {
  return Math.max(-1, s16 / 32767);
}

export function parseIlda(buffer, { source = 'idn', fixture = 'laser', pps = DEFAULT_PPS } = {}) {
  const buf = toBuffer(buffer);
  if (!buf || buf.length < 32) return [];

  const frames = [];
  const palettes = new Map();
  let offset = 0;

  while (offset + 32 <= buf.length) {
    if (
      buf[offset] !== 0x49 ||
      buf[offset + 1] !== 0x4c ||
      buf[offset + 2] !== 0x44 ||
      buf[offset + 3] !== 0x41
    ) {
      break;
    }

    const format = buf[offset + 7];
    const recordSize = RECORD_SIZES.get(format);
    if (!recordSize) break;

    const recordCount = buf.readUInt16BE(offset + 24);
    const projector = buf[offset + 30];
    const dataStart = offset + 32;
    const dataBytes = recordCount * recordSize;
    if (dataStart + dataBytes > buf.length) break;

    if (format === 2) {
      const palette = new Array(recordCount);
      for (let i = 0; i < recordCount; i++) {
        const p = dataStart + i * 3;
        palette[i] = [buf[p] / 255, buf[p + 1] / 255, buf[p + 2] / 255];
      }
      palettes.set(projector, palette);
      offset = dataStart + dataBytes;
      continue;
    }

    if (recordCount === 0) break;

    const palette = palettes.get(projector) ?? DEFAULT_PALETTE;
    const points = [];
    const limit = Math.min(recordCount, MAX_POINTS);

    for (let i = 0; i < limit; i++) {
      const p = dataStart + i * recordSize;
      const x = normCoord(buf.readInt16BE(p));
      const y = normCoord(buf.readInt16BE(p + 2));

      let status;
      let r = 0;
      let g = 0;
      let b = 0;

      if (format === 0 || format === 1) {
        const statusOff = format === 0 ? 6 : 4;
        status = buf[p + statusOff];
        if ((status & 0x40) === 0) {
          const entry = palette[buf[p + statusOff + 1]];
          if (entry) {
            r = entry[0];
            g = entry[1];
            b = entry[2];
          }
        }
      } else {
        // ILDA true-color records store colour bytes in B, G, R order.
        const statusOff = format === 4 ? 6 : 4;
        status = buf[p + statusOff];
        if ((status & 0x40) === 0) {
          b = buf[p + statusOff + 1] / 255;
          g = buf[p + statusOff + 2] / 255;
          r = buf[p + statusOff + 3] / 255;
        }
      }

      points.push(x, y, r, g, b);
      if ((status & 0x80) !== 0) break;
    }

    frames.push({ source, fixture, pps, points });
    offset = dataStart + dataBytes;
  }

  return frames;
}

function encodeSamples(rawPoints, pointCount) {
  const buf = Buffer.allocUnsafe(pointCount * SAMPLE_BYTES);
  for (let i = 0; i < pointCount; i++) {
    const src = i * 5;
    const dst = i * SAMPLE_BYTES;
    buf.writeInt16BE(Math.round(clamp(rawPoints[src], -1, 1) * 32767), dst);
    buf.writeInt16BE(Math.round(clamp(rawPoints[src + 1], -1, 1) * 32767), dst + 2);
    buf[dst + 4] = Math.round(clamp(rawPoints[src + 2], 0, 1) * 255);
    buf[dst + 5] = Math.round(clamp(rawPoints[src + 3], 0, 1) * 255);
    buf[dst + 6] = Math.round(clamp(rawPoints[src + 4], 0, 1) * 255);
  }
  return buf;
}

function buildPacket({
  clientGroup,
  sequence,
  channelId,
  chunkType,
  flagBit,
  timestampUs,
  configure,
  serviceId,
  serviceMode,
  durationUs,
  payload,
  descriptors = STANDARD_DESCRIPTORS,
  configFlags = 0x01,
}) {
  const configSize = configure ? 4 + descriptors.length * 2 : 0;
  const chunkHeaderSize = durationUs !== null ? 4 : 0;
  const totalSize = 8 + configSize + chunkHeaderSize + payload.length;
  const pkt = Buffer.allocUnsafe(4 + totalSize);

  pkt[0] = IDN_CMD.RT_CNLMSG;
  pkt[1] = clientGroup & 0x0f;
  pkt.writeUInt16BE(sequence & 0xffff, 2);

  pkt.writeUInt16BE(totalSize, 4);
  const contentId =
    0x8000 | (flagBit ? 0x4000 : 0) | ((channelId & 0x3f) << 8) | (chunkType & 0xff);
  pkt.writeUInt16BE(contentId, 6);
  pkt.writeUInt32BE(timestampUs >>> 0, 8);

  let offset = 12;
  if (configure) {
    pkt[offset] = descriptors.length / 2;
    pkt[offset + 1] = configFlags;
    pkt[offset + 2] = serviceId & 0xff;
    pkt[offset + 3] = serviceMode & 0xff;
    offset += 4;
    for (const tag of descriptors) {
      pkt.writeUInt16BE(tag, offset);
      offset += 2;
    }
  }

  if (durationUs !== null) {
    pkt.writeUInt32BE(durationUs & 0x00ffffff, offset);
    offset += 4;
  }

  payload.copy(pkt, offset);
  return pkt;
}

export function encodeIdn(
  frame,
  {
    channelId = 0,
    timestampUs = 0,
    configure = true,
    sequence = 0,
    clientGroup = 0,
    serviceId = 0,
    serviceMode = IDN_SMOD.LPGRF_DISCRETE,
    maxPayload = DEFAULT_MAX_PAYLOAD,
  } = {},
) {
  const rawPoints = frame?.points;
  if (!Array.isArray(rawPoints)) return [];
  if (rawPoints.length !== 0 && rawPoints.length < 5) return [];

  const pointCount = Math.min(Math.floor(rawPoints.length / 5), MAX_POINTS);
  if (pointCount === 0) {
    return [
      buildPacket({
        clientGroup,
        sequence,
        channelId,
        chunkType: IDN_CHUNK.LPGRF_FRAME,
        flagBit: configure,
        timestampUs,
        configure,
        serviceId,
        serviceMode: IDN_SMOD.LPGRF_DISCRETE,
        durationUs: 0,
        payload: Buffer.alloc(0),
      }),
    ];
  }
  const pps = Number.isFinite(frame.pps) && frame.pps > 0 ? frame.pps : DEFAULT_PPS;
  const sampleBuf = encodeSamples(rawPoints, pointCount);
  const sampleIntervals = pointCount > 1 ? pointCount - 1 : 1;
  const totalDurationUs = Math.max(
    1,
    Math.min(0x00ffffff, Math.floor((sampleIntervals * 1_000_000) / pps)),
  );

  const configSize = configure ? 4 + STANDARD_DESCRIPTORS.length * 2 : 0;
  const firstOverhead = 4 + 8 + configSize + 4;
  const sequelOverhead = 4 + 8;

  if (serviceMode === IDN_SMOD.LPGRF_CONTINUOUS) {
    const packets = [];
    let pos = 0;
    let seq = sequence;
    let ts = timestampUs >>> 0;
    let first = true;
    while (pos < sampleBuf.length) {
      const overhead = first ? firstOverhead : 4 + 8 + 4;
      const maxSamples = Math.max(1, Math.floor((maxPayload - overhead) / SAMPLE_BYTES));
      const sliceBytes = Math.min(sampleBuf.length - pos, maxSamples * SAMPLE_BYTES);
      const sliceCount = sliceBytes / SAMPLE_BYTES;
      const sliceDuration = Math.max(
        1,
        Math.min(0x00ffffff, Math.round((sliceCount * 1_000_000) / pps)),
      );
      packets.push(
        buildPacket({
          clientGroup,
          sequence: seq++,
          channelId,
          chunkType: IDN_CHUNK.LPGRF_WAVE,
          flagBit: first && configure,
          timestampUs: ts,
          configure: first && configure,
          serviceId,
          serviceMode,
          durationUs: sliceDuration,
          payload: sampleBuf.subarray(pos, pos + sliceBytes),
        }),
      );
      pos += sliceBytes;
      ts = (ts + sliceDuration) >>> 0;
      first = false;
    }
    return packets;
  }

  if (firstOverhead + sampleBuf.length <= maxPayload) {
    return [
      buildPacket({
        clientGroup,
        sequence,
        channelId,
        chunkType: IDN_CHUNK.LPGRF_FRAME,
        flagBit: configure,
        timestampUs,
        configure,
        serviceId,
        serviceMode,
        durationUs: totalDurationUs,
        payload: sampleBuf,
      }),
    ];
  }

  const packets = [];
  let seq = sequence;
  const firstSampleBytes = Math.max(
    SAMPLE_BYTES,
    Math.floor((maxPayload - firstOverhead) / SAMPLE_BYTES) * SAMPLE_BYTES,
  );
  packets.push(
    buildPacket({
      clientGroup,
      sequence: seq++,
      channelId,
      chunkType: IDN_CHUNK.LPGRF_FRAME_FIRST,
      flagBit: configure,
      timestampUs,
      configure,
      serviceId,
      serviceMode,
      durationUs: totalDurationUs,
      payload: sampleBuf.subarray(0, firstSampleBytes),
    }),
  );

  const sequelMaxBytes = Math.max(
    SAMPLE_BYTES,
    Math.floor((maxPayload - sequelOverhead) / SAMPLE_BYTES) * SAMPLE_BYTES,
  );
  let pos = firstSampleBytes;
  while (pos < sampleBuf.length) {
    const end = Math.min(sampleBuf.length, pos + sequelMaxBytes);
    const isLast = end >= sampleBuf.length;
    packets.push(
      buildPacket({
        clientGroup,
        sequence: seq++,
        channelId,
        chunkType: IDN_CHUNK.LPGRF_FRAME_SEQUEL,
        flagBit: isLast,
        timestampUs,
        configure: false,
        serviceId,
        serviceMode,
        durationUs: null,
        payload: sampleBuf.subarray(pos, end),
      }),
    );
    pos = end;
  }

  return packets;
}

export function encodeIdnClose({
  channelId = 0,
  timestampUs = 0,
  sequence = 0,
  clientGroup = 0,
} = {}) {
  const channelClosePacket = buildPacket({
    clientGroup,
    sequence,
    channelId,
    chunkType: IDN_CHUNK.VOID,
    flagBit: true,
    timestampUs,
    configure: true,
    serviceId: 0,
    serviceMode: IDN_SMOD.VOID,
    durationUs: null,
    payload: Buffer.alloc(0),
    descriptors: [],
    configFlags: 0x02,
  });
  const sessionClosePacket = Buffer.alloc(4);
  sessionClosePacket[0] = IDN_CMD.RT_CNLMSG_CLOSE;
  sessionClosePacket[1] = clientGroup & 0x0f;
  sessionClosePacket.writeUInt16BE((sequence + 1) & 0xffff, 2);
  return [channelClosePacket, sessionClosePacket];
}
