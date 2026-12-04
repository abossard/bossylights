import assert from "node:assert/strict";
import { test } from "node:test";
import { timingByWidth } from "./night-timing.mjs";

const row = (width, latencyMs, oldFrames, extra) => ({ width, status: "pass", timing: { latencyMs, oldFrames }, ...extra });
const empty = { count: 0, ambiguous: 0, p50: null, p95: null, max: null, oldFrames: {} };

for (const [name, rows, expected] of [
  ["separate mouse and touch samples", [row(390, 70, 2), row(1280, 25, 0), row(390, 12, 0), row(390, 110, 2), row(1280, 15, 1)], {
    1280: { count: 2, ambiguous: 0, p50: 15, p95: 25, max: 25, oldFrames: { 0: 1, 1: 1 } },
    390: { count: 3, ambiguous: 0, p50: 70, p95: 110, max: 110, oldFrames: { 0: 1, 2: 2 } },
  }],
  ["keep both groups when there are no attempts", [], { 1280: empty, 390: empty }],
  ["separate ambiguous, unchanged, failed and skipped rows", [
    row(390, null, 2, { timingAmbiguous: true }), row(390, null, 0),
    row(1280, 8, 0, { status: "fail" }), { width: 1280, status: "no evidence" },
    row(1280, 7, 0),
  ], {
    1280: { count: 1, ambiguous: 0, p50: 7, p95: 7, max: 7, oldFrames: { 0: 1 } },
    390: { ...empty, ambiguous: 1 },
  }],
]) test(`timing by width: ${name}`, () => {
  assert.deepEqual(timingByWidth(rows, [1280, 390]), expected);
});
