import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateCurve, evaluatePlan } from "../src/engine/source.js";

const linearCurve = {
  channel: 4,
  knots: [
    { atBeat: 0, value: 0, curve: "hold" },
    { atBeat: 1, value: 100, curve: "linear" },
    { atBeat: 3, value: 200, curve: "gap" },
  ],
  durationBeats: 4,
};

test("Gap knots return no offer so lower sources can show through", () => {
  assert.equal(evaluateCurve(linearCurve, 3.5), null);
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
