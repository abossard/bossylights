// Parts of this file come from engine/src/huematrix.cpp of the QLC+ fork of the owner, https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4
// Copyright (c) QLC+ contributors. Licensed under the Apache License, Version 2.0.
// The reference of the crate fx-2d. This script shares no code with the crate. It copies
// the loops of the QLC+ fork line by line and runs them on full maps, as the fork does.
// Each function gives the file and
// the lines that it copies.
//
// Run: node oracle/transforms.mjs   (in the folder of the crate)
// It writes reference/transforms.json.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// engine/src/huematrix.h:325-331
const MirrorFlip = 0, MirrorMax = 1, MirrorAverage = 2, MirrorAdditive = 3;
const BLENDS = { Flip: MirrorFlip, Max: MirrorMax, Average: MirrorAverage, Add: MirrorAdditive };
// engine/src/huematrix.h:380-394
const BeatEffectMirror = 1, BeatEffectColorInvert = 2, BeatEffectBlackout = 3, BeatEffectWhiteout = 4;
const EFFECTS = { Mirror: BeatEffectMirror, Invert: BeatEffectColorInvert, Blackout: BeatEffectBlackout, Whiteout: BeatEffectWhiteout };
const BeatSelAllOnDownbeat = 0, BeatSelWalk = 1, BeatSelRandom = 2;
const SELECTIONS = { Downbeat: BeatSelAllOnDownbeat, Walk: BeatSelWalk, Random: BeatSelRandom };
const BeatOrientRows = 0, BeatOrientColumns = 1;
const ALONG = { Rows: BeatOrientRows, Columns: BeatOrientColumns };

const qMax = (a, b) => (a > b ? a : b);
const qMin = (a, b) => (a < b ? a : b);
const idiv = (a, b) => Math.trunc(a / b);

// engine/src/huematrix.cpp:1614-1635
function blendPixels(a, b, blend) {
  const ar = (a >>> 16) & 0xff, ag = (a >>> 8) & 0xff, ab = a & 0xff;
  const br = (b >>> 16) & 0xff, bg = (b >>> 8) & 0xff, bb = b & 0xff;
  let r, g, bl;
  switch (blend) {
    case MirrorMax:
      r = qMax(ar, br); g = qMax(ag, bg); bl = qMax(ab, bb);
      break;
    case MirrorAverage:
      r = idiv(ar + br, 2); g = idiv(ag + bg, 2); bl = idiv(ab + bb, 2);
      break;
    case MirrorAdditive:
      r = qMin(255, ar + br); g = qMin(255, ag + bg); bl = qMin(255, ab + bb);
      break;
    default: // MirrorFlip: the caller handles this case
      return a;
  }
  return ((r << 16) | (g << 8) | bl) >>> 0;
}

// engine/src/huematrix.cpp:1637-1735. The map is an array of rows. dstSize is [width, height].
function applyTransforms(map, dstSize, rotation, mirror, blend) {
  const dw = dstSize[0];
  const dh = dstSize[1];
  const sh = map.length;
  const sw = sh > 0 ? map[0].length : 0;

  // Step 1: rotation (1647-1683)
  const rotated = [];
  for (let y = 0; y < dh; y++) rotated.push(new Array(dw).fill(0));
  for (let dy = 0; dy < dh; dy++) {
    for (let dx = 0; dx < dw; dx++) {
      let sx, sy;
      switch (rotation) {
        case 0: sx = dx; sy = dy; break;
        case 1: sx = dy; sy = sh - 1 - dx; break;
        case 2: sx = dw - 1 - dx; sy = dh - 1 - dy; break;
        case 3: sx = sw - 1 - dy; sy = dx; break;
        default: sx = dx; sy = dy; break;
      }
      if (sy >= 0 && sy < sh && sx >= 0 && sx < map[sy].length) rotated[dy][dx] = map[sy][sx];
    }
  }

  // Step 2: mirror (1685-1732)
  if (mirror & 1) {
    if (blend === MirrorFlip) {
      for (let y = 0; y < dh; y++)
        for (let x = 0; x < idiv(dw, 2); x++) rotated[y][dw - 1 - x] = rotated[y][x];
    } else {
      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < idiv(dw, 2); x++) {
          const mx = dw - 1 - x;
          const merged = blendPixels(rotated[y][x], rotated[y][mx], blend);
          rotated[y][x] = merged;
          rotated[y][mx] = merged;
        }
      }
    }
  }
  if (mirror & 2) {
    if (blend === MirrorFlip) {
      for (let y = 0; y < idiv(dh, 2); y++)
        for (let x = 0; x < dw; x++) rotated[dh - 1 - y][x] = rotated[y][x];
    } else {
      for (let y = 0; y < idiv(dh, 2); y++) {
        const my = dh - 1 - y;
        for (let x = 0; x < dw; x++) {
          const merged = blendPixels(rotated[y][x], rotated[my][x], blend);
          rotated[y][x] = merged;
          rotated[my][x] = merged;
        }
      }
    }
  }
  return rotated;
}

// engine/src/huematrix.cpp:1820-1827
function segmentRange(segment, total, segmentsCount) {
  if (segmentsCount < 1) segmentsCount = 1;
  const base = idiv(total, segmentsCount);
  const remainder = total % segmentsCount;
  const start = segment * base + qMin(segment, remainder);
  const end = start + base + (segment < remainder ? 1 : 0);
  return [start, end];
}

// engine/src/huematrix.cpp:1829-1926. `beat` holds the members m_beatEffect,
// m_beatSelection, m_beatOrientation and m_randomSegment.
function applyBeatTransform(map, beat, currentBeat, beatsPerBar) {
  const rows = map.length;
  if (rows === 0) return;
  const cols = map[0].length;
  if (cols === 0) return;
  const total = beat.orientation === BeatOrientRows ? rows : cols;
  if (beatsPerBar < 1) beatsPerBar = 1;

  let affected;
  if (beat.selection === BeatSelAllOnDownbeat) {
    if (currentBeat !== beatsPerBar - 1) return;
    affected = [];
    for (let i = 0; i < beatsPerBar; i++) affected.push(i);
  } else if (beat.selection === BeatSelWalk) {
    affected = [currentBeat % beatsPerBar];
  } else {
    affected = [beat.randomSegment % beatsPerBar];
  }

  for (const seg of affected) {
    const [start, end] = segmentRange(seg, total, beatsPerBar);
    switch (beat.effect) {
      case BeatEffectMirror:
        if (beat.orientation === BeatOrientRows) {
          for (let y = start; y < end; y++) map[y].reverse();
        } else {
          for (let y = 0; y < rows; y++) {
            const part = map[y].slice(start, end).reverse(); // std::reverse(begin + start, begin + end)
            map[y].splice(start, end - start, ...part);
          }
        }
        break;
      case BeatEffectColorInvert:
        if (beat.orientation === BeatOrientRows) {
          for (let y = start; y < end; y++) for (let x = 0; x < cols; x++) map[y][x] = (map[y][x] ^ 0x00ffffff) >>> 0;
        } else {
          for (let y = 0; y < rows; y++) for (let x = start; x < end; x++) map[y][x] = (map[y][x] ^ 0x00ffffff) >>> 0;
        }
        break;
      case BeatEffectBlackout:
        if (beat.orientation === BeatOrientRows) {
          for (let y = start; y < end; y++) map[y].fill(0);
        } else {
          for (let y = 0; y < rows; y++) for (let x = start; x < end; x++) map[y][x] = 0;
        }
        break;
      case BeatEffectWhiteout:
        if (beat.orientation === BeatOrientRows) {
          for (let y = start; y < end; y++) map[y].fill(0x00ffffff);
        } else {
          for (let y = 0; y < rows; y++) for (let x = start; x < end; x++) map[y][x] = 0x00ffffff;
        }
        break;
      default:
        break;
    }
  }
}

// engine/src/huematrix.cpp:1587-1593: the script draws at the group size, with the axes
// swapped for rotation 1 and 3.
function effectiveAlgorithmSize(group, rotation) {
  return rotation === 1 || rotation === 3 ? [group[1], group[0]] : [group[0], group[1]];
}

// A frame with a different colour in each cell. 37, 91 and 53 are odd, so the red byte
// alone is different for each of the first 256 cells. The bytes cover the full range, so
// the additive blend saturates on some cells.
function frame(width, height) {
  const map = [];
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      row.push((((i * 37 + 11) & 0xff) << 16) | (((i * 91 + 140) & 0xff) << 8) | ((i * 53 + 200) & 0xff));
    }
    map.push(row);
  }
  return map;
}

// The order of the fork, engine/src/huematrix.cpp:980-991: draw, transforms, beat transform.
// The fork calls applyTransforms only when rotation or mirror is set (985).
function render(group, rotation, mirror, blend, beat, currentBeat) {
  const size = effectiveAlgorithmSize(group, rotation);
  const drawn = frame(size[0], size[1]);
  let map = drawn.map((row) => row.slice());
  if (rotation || mirror) map = applyTransforms(map, group, rotation, mirror, blend);
  if (beat) applyBeatTransform(map, beat, currentBeat, 4);
  return { frame: { columns: size[0], rows: size[1], cells: drawn.flat() }, out: map.flat() };
}

const cases = [];
const add = (group, rotation, mirror, blend, beat, currentBeat) => {
  const { frame, out } = render(group, rotation, mirror, BLENDS[blend], beat && {
    effect: EFFECTS[beat.effect], selection: SELECTIONS[beat.selection],
    orientation: ALONG[beat.along], randomSegment: beat.part ?? 0,
  }, currentBeat);
  cases.push({ group, turn: rotation, mirror, blend, beat: beat ? { ...beat, beatInBar: currentBeat } : null, frame, out });
};

// Each turn with each mirror and each blend, on grids with odd and even counts, 1 row,
// 1 column, square and not square.
const SIZES = [[9, 5], [4, 6], [3, 3], [2, 2], [1, 7], [7, 1], [1, 1]];
for (const group of SIZES)
  for (let rotation = 0; rotation < 4; rotation++) {
    add(group, rotation, 0, "Flip", null, 0);
    for (let mirror = 1; mirror < 4; mirror++)
      for (const blend of Object.keys(BLENDS)) add(group, rotation, mirror, blend, null, 0);
  }

// Each effect with each selection and each orientation at each beat of the bar. For Random
// the part is an input: each part at each beat.
const BEAT_SIZES = [[9, 5], [4, 6], [3, 2], [1, 7], [7, 1]];
const beats = (group, rotation, mirror, blend) => {
  for (const effect of Object.keys(EFFECTS))
    for (const selection of Object.keys(SELECTIONS))
      for (const along of Object.keys(ALONG))
        for (let currentBeat = 0; currentBeat < 4; currentBeat++) {
          const parts = selection === "Random" ? [0, 1, 2, 3] : [null];
          for (const part of parts) {
            const beat = part === null ? { effect, selection, along } : { effect, selection, along, part };
            add(group, rotation, mirror, blend, beat, currentBeat);
          }
        }
};
for (const group of BEAT_SIZES) beats(group, 0, 0, "Flip");
// The beat transform on the result of a turn and a mirror.
beats([9, 5], 1, 3, "Average");
beats([4, 6], 3, 1, "Add");

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, "..", "reference", "transforms.json");
const text = `{"cases":[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]}\n`;
writeFileSync(file, text);
console.log(`${cases.length} cases, ${text.length} bytes: ${file}`);
