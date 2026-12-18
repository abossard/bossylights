// Formulas in this file come from Q Light Controller Plus, engine/src/efx.cpp.
// Copyright (C) Heikki Junnila, Massimo Callegari.
// Licensed under the Apache License, Version 2.0.
// Source: the fork https://github.com/abossard/qlcplus, commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.

// The reference of the crate fx-move. It shares no code with the crate.
//
// It copies `EFX::calculatePoint` and `EFX::rotateAndScale` of the fork line by line, in
// double precision, and writes `reference/shapes.json`.
// Run: node oracle/shapes.mjs  (in the crate folder)
//
// The units of the crate, in the terms of the fork:
// - place = fraction(fraction(phase) - spread * head / heads): the part of the cycle.
// - iterator = place * 2 pi: the angle of the fork (efx.cpp:386 "map from 0..M_PI * 2").
// - w = width / 2, h = height / 2: the width of the fork is half of the path (efx.cpp:334).
// - XOffset = YOffset = 0: the crate gives an offset to the position below.
// - rotation = turn in degrees (efx.cpp:554).
// - fadeScale = 1: the crate has no fade in (efx.cpp:321).
// - direction: the crate has no direction. The rows of "backward" hold the fork backward
//   (efx.cpp:338-359) at the elapsed part `phase` of the cycle. The test gives the crate a
//   falling phase for them.

import { writeFileSync, mkdirSync } from "node:fs";

const M_PI = Math.PI;
const M_PI_2 = Math.PI / 2;
const cos = Math.cos;
const sin = Math.sin;
const pow = Math.pow;
// `round` of C: 0.5 goes away from 0. Math.round of JavaScript takes -0.5 to 0.
const round = (v) => Math.sign(v) * Math.round(Math.abs(v));

const SHAPES = ["Circle", "Eight", "Line", "Line2", "Diamond", "Square", "SquareChoppy", "SquareTrue", "Leaf"];

// efx.cpp:387-504, EFX::calculatePoint(float iterator, float *x, float *y)
function calculatePoint(algorithm, iterator, efx) {
  let x;
  let y;
  switch (algorithm) {
    case "Circle": // efx.cpp:392-395
      x = cos(iterator + M_PI_2);
      y = cos(iterator);
      break;
    case "Eight": // efx.cpp:397-400
      x = cos((iterator * 2) + M_PI_2);
      y = cos(iterator);
      break;
    case "Line": // efx.cpp:402-405
      x = cos(iterator);
      y = cos(iterator);
      break;
    case "Line2": // efx.cpp:407-410
      x = iterator / M_PI - 1;
      y = iterator / M_PI - 1;
      break;
    case "Diamond": // efx.cpp:412-415
      x = pow(cos(iterator - M_PI_2), 3);
      y = pow(cos(iterator), 3);
      break;
    case "Square": // efx.cpp:417-438
      if (iterator < M_PI / 2) {
        x = (iterator * 2 / M_PI) * 2 - 1;
        y = 1;
      } else if (M_PI / 2 <= iterator && iterator < M_PI) {
        x = 1;
        y = (1 - (iterator - M_PI / 2) * 2 / M_PI) * 2 - 1;
      } else if (M_PI <= iterator && iterator < M_PI * 3 / 2) {
        x = (1 - (iterator - M_PI) * 2 / M_PI) * 2 - 1;
        y = -1;
      } else { // M_PI * 3 / 2 <= iterator
        x = -1;
        y = ((iterator - M_PI * 3 / 2) * 2 / M_PI) * 2 - 1;
      }
      break;
    case "SquareChoppy": // efx.cpp:440-443
      x = round(cos(iterator));
      y = round(sin(iterator));
      break;
    case "SquareTrue": // efx.cpp:445-466
      if (iterator < M_PI / 2) {
        x = 1;
        y = 1;
      } else if (M_PI / 2 <= iterator && iterator < M_PI) {
        x = 1;
        y = -1;
      } else if (M_PI <= iterator && iterator < M_PI * 3 / 2) {
        x = -1;
        y = -1;
      } else { // M_PI * 3 / 2 <= iterator
        x = -1;
        y = 1;
      }
      break;
    case "Leaf": // efx.cpp:468-471
      x = pow(cos(iterator + M_PI_2), 5);
      y = cos(iterator);
      break;
    default:
      throw new Error(`no shape ${algorithm}`);
  }
  return rotateAndScale(x, y, efx); // efx.cpp:503
}

// efx.cpp:315-336, EFX::rotateAndScale(float *x, float *y), with fadeScale 1 (efx.cpp:321)
function rotateAndScale(xx, yy, efx) {
  const w = efx.width;
  const h = efx.height;
  const fadeScale = 1.0;
  return [
    efx.xOffset + xx * efx.cosR * (w * fadeScale) + yy * efx.sinR * (h * fadeScale),
    efx.yOffset + -xx * efx.sinR * (w * fadeScale) + yy * efx.cosR * (h * fadeScale),
  ];
}

// efx.cpp:552-557, EFX::updateRotationCache()
function rotationCache(rotation) {
  const r = M_PI / 180 * rotation;
  return { cosR: cos(r), sinR: sin(r) };
}

const fraction = (v) => v - Math.floor(v);

// efx.cpp:338-359, EFX::calculateDirection(direction, iterator), for a direction other than the
// direction of the EFX: the fixture runs backward.
function calculateDirection(algorithm, iterator) {
  switch (algorithm) {
    case "Line": // efx.cpp:356-357
      return (iterator > M_PI) ? (iterator - M_PI) : (iterator + M_PI);
    default: // efx.cpp:345-355
      return (M_PI * 2.0) - iterator;
  }
}

// efx.cpp:304-313, EFX::calculatePoint(direction, startOffset, iterator, x, y), backward, with a
// start offset of 0. `phase` is the elapsed part of the cycle: iterator = phase * 2 pi
// (efxfixture.cpp:506-508).
function backwardRow(shapeIndex, phase, width, height, turn) {
  const algorithm = SHAPES[shapeIndex];
  let iterator = calculateDirection(algorithm, phase * 2 * M_PI); // efx.cpp:306
  iterator += 0; // efx.cpp:307: convertOffset(0)
  if (iterator >= M_PI * 2.0) iterator -= M_PI * 2.0; // efx.cpp:309-310
  const efx = { width: width / 2, height: height / 2, xOffset: 0, yOffset: 0, ...rotationCache(turn) };
  const [pan, tilt] = calculatePoint(algorithm, iterator, efx);
  return [shapeIndex, phase, 0, 1, width, height, turn, 0, pan, tilt];
}

// One row: the inputs of `Move::offset` and the offset of the fork.
function row(shapeIndex, phase, head, heads, width, height, turn, spread) {
  const place = fraction(fraction(phase) - spread * head / heads);
  const efx = { width: width / 2, height: height / 2, xOffset: 0, yOffset: 0, ...rotationCache(turn) };
  const [pan, tilt] = calculatePoint(SHAPES[shapeIndex], place * 2 * M_PI, efx);
  return [shapeIndex, phase, head, heads, width, height, turn, spread, pan, tilt];
}

// Each input is a value that f32 holds exactly, so the crate and this script read the same input.
const SETUPS = [
  // one head, no turn; the phases of one cycle
  { width: 100, height: 60, turn: 0, spread: 0, head: 0, heads: 1, phase: (k) => k / 256 },
  // the range of a pan of 540 degrees, a turn of 30, head 2 of 4; phases from -1.5 to 1.5
  { width: 540, height: 270, turn: 30, spread: 1, head: 2, heads: 4, phase: (k) => -1.5 + 3 * k / 256 },
  // a narrow, tall path, a negative turn, head 5 of 7
  { width: 20, height: 200, turn: -137.5, spread: 0.75, head: 5, heads: 7, phase: (k) => k / 256 + 1 / 1024 },
  // the width of the fork's test (2 x 127), a turn of 359, phases from 2 to 3
  { width: 254, height: 254, turn: 359, spread: 0.5, head: 1, heads: 3, phase: (k) => 2 + k / 256 },
];

const rows = [];
for (let s = 0; s < SHAPES.length; s++) {
  for (const setup of SETUPS) {
    for (let k = 0; k < 256; k++) {
      rows.push(row(s, setup.phase(k), setup.head, setup.heads, setup.width, setup.height, setup.turn, setup.spread));
    }
  }
}

// The fork backward, for each shape: one cycle, a turn of 30, the width of a pan of 540 degrees.
const backward = [];
for (let s = 0; s < SHAPES.length; s++) {
  for (let k = 0; k < 256; k++) backward.push(backwardRow(s, k / 256, 540, 270, 30));
}

const json = [
  "{",
  `  "source": "oracle/shapes.mjs: EFX::calculatePoint and EFX::rotateAndScale of qlcplus/engine/src/efx.cpp, in double precision",`,
  `  "shapes": ${JSON.stringify(SHAPES)},`,
  `  "columns": ["shape", "phase", "head", "heads", "width", "height", "turn", "spread", "pan", "tilt"],`,
  `  "rows": [`,
  rows.map((r) => `    ${JSON.stringify(r)}`).join(",\n"),
  "  ],",
  `  "backward": [`,
  backward.map((r) => `    ${JSON.stringify(r)}`).join(",\n"),
  "  ]",
  "}",
  "",
].join("\n");

const folder = new URL("../reference/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("shapes.json", folder), json);
console.log(`reference/shapes.json: ${rows.length} rows, ${backward.length} backward rows, ${json.length} bytes`);
