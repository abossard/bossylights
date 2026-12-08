import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateCurve,
  evaluatePlan,
  matrixPlan,
} from "../src/engine/source.js";

const linearCurve = {
  channel: 4,
  knots: [
    { atBeat: 0, value: 0, curve: "hold" },
    { atBeat: 1, value: 100, curve: "linear" },
    { atBeat: 3, value: 200, curve: "gap" },
  ],
  durationBeats: 4,
};

test("Hold knots remain at their value until the next knot", () => {
  assert.equal(evaluateCurve(linearCurve, 0.5), 0);
});

test("Linear knots interpolate to the next value", () => {
  assert.equal(evaluateCurve(linearCurve, 2), 150);
});

test("Gap knots return no offer so lower sources can show through", () => {
  assert.equal(evaluateCurve(linearCurve, 3.5), null);
});

test("a sequence loops on its beat grid", () => {
  assert.equal(evaluateCurve(linearCurve, 8), 0);
});

test("a step is a static channel plan", () => {
  assert.deepEqual(
    evaluatePlan(
      {
        kind: "step",
        values: [
          { channel: 2, value: 255 },
          { channel: 3, value: 128 },
        ],
      },
      { beat: 42 },
    ),
    [
      { channel: 2, value: 255 },
      { channel: 3, value: 128 },
    ],
  );
});

test("matrix chase maps one lit pixel to RGB bytes deterministically", () => {
  const plan = matrixPlan({
    width: 4,
    height: 1,
    startChannel: 100,
    pattern: "chase",
    beat: 2,
    speed: 1,
    color: [255, 80, 0],
  });
  assert.deepEqual(plan.slice(0, 9), [
    { channel: 100, value: 0 },
    { channel: 101, value: 0 },
    { channel: 102, value: 0 },
    { channel: 103, value: 0 },
    { channel: 104, value: 0 },
    { channel: 105, value: 0 },
    { channel: 106, value: 255 },
    { channel: 107, value: 80 },
    { channel: 108, value: 0 },
  ]);
});

test("a paired curve interpolates one 16-bit word before it splits", () => {
  assert.deepEqual(
    evaluatePlan(
      {
        kind: "sequence",
        curves: [
          {
            channels: [10, 11],
            word: true,
            durationBeats: 2,
            knots: [
              { atBeat: 0, value: 0x12ff, curve: "linear" },
              { atBeat: 2, value: 0x1301, curve: "hold" },
            ],
          },
        ],
      },
      { beat: 1 },
    ),
    [
      { channel: 10, value: 0x13 },
      { channel: 11, value: 0x00 },
    ],
  );
});
