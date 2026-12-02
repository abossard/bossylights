import assert from "node:assert/strict";
import { test } from "node:test";
import { dragged, keyStep, lampOf, level, neighbour, scaled, placeIn, unbroken, wheelAt, wheelColour, wheelSpot, wheeled, wheelUp } from "./kit/common.ts";
import { dragOutcome } from "./kit/dragging.ts";
import { fieldStep, judge } from "./kit/editing.ts";

// [value, the level it becomes]
const levels = [[-5, 0], [0, 0], [49.5, 50], [100, 100], [140, 100]];
for (const [value, expected] of levels) test(`level: ${value} is ${expected}`, () => assert.equal(level(value), expected));

// [value, the top of the range, the value it becomes]. A DMX channel holds 0 to 255 (DMX512), a level 0 to 100.
const ranges = [[-1, 255, 0], [0, 255, 0], [127.6, 255, 128], [255, 255, 255], [300, 255, 255], [140, 100, 100]];
for (const [value, most, expected] of ranges) test(`scaled: ${value} of 0 to ${most} is ${expected}`, () => assert.equal(scaled(value, most), expected));

const BOX = { left: 100, top: 50, width: 200, height: 100 };
// [what, x, y, across, up]
const places = [
  ["the bottom left corner", 100, 150, 0, 0],
  ["the top right corner", 300, 50, 100, 100],
  ["the middle", 200, 100, 50, 50],
  ["outside, left and below", 0, 400, 0, 0],
  ["outside, right and above", 900, -40, 100, 100],
];
for (const [what, x, y, across, up] of places) test(`placeIn: ${what}`, () => assert.deepEqual(placeIn(BOX, x, y), { across, up }));

const ROUND = { left: 100, top: 100, width: 200, height: 200 };
// [what, x, y, around, out]
const turns = [
  ["the top of the rim", 200, 100, 0, 100],
  ["the right of the rim", 300, 200, 25, 100],
  ["the bottom of the rim", 200, 300, 50, 100],
  ["the left of the rim", 100, 200, 75, 100],
  ["the middle", 200, 200, 0, 0],
  ["half way out to the right", 250, 200, 25, 50],
  ["outside the wheel, below", 200, 900, 50, 100],
  ["just left of the top: the hue does not jump to 100", 199, 100, 0, 100],
];
for (const [what, x, y, around, out] of turns) test(`wheelAt: ${what}`, () => assert.deepEqual(wheelAt(ROUND, x, y), { around, out }));
test("wheelAt: a wheel with no size is at 0", () => assert.deepEqual(wheelAt({ left: 0, top: 0, width: 0, height: 0 }, 5, 5), { around: 0, out: 0 }));

// [around, out, left, top, colour]
const spots = [
  [0, 100, 50, 0, "hsl(0 100% 50%)"],
  [25, 100, 100, 50, "hsl(90 100% 50%)"],
  [50, 50, 50, 75, "hsl(180 100% 75%)"],
  [75, 0, 50, 50, "hsl(270 100% 100%)"],
];
for (const [around, out, left, top, colour] of spots) {
  test(`a place on the wheel: ${around} around, ${out} out`, () => {
    assert.deepEqual(wheelSpot(around, out), { left, top });
    assert.equal(wheelColour(around, out), colour);
  });
}

test("placeIn: a box with no size is at 0", () => assert.deepEqual(placeIn({ left: 0, top: 0, width: 0, height: 0 }, 5, 5), { across: 0, up: 0 }));

// [key, shift, step]
const keys = [
  ["ArrowUp", false, 1],
  ["ArrowRight", false, 1],
  ["ArrowDown", false, -1],
  ["ArrowLeft", true, -10],
  ["ArrowUp", true, 10],
  ["PageUp", false, 10],
  ["PageDown", false, -10],
  ["Home", false, "start"],
  ["End", false, "end"],
  ["a", false, undefined],
];
for (const [key, shift, expected] of keys) test(`keyStep: ${key}${shift ? " with Shift" : ""}`, () => assert.equal(keyStep(key, shift), expected));

// #435 [what, value at down, px moved (down is +), travel, most, the value]
const drags = [
  ["half the travel up from 20", 20, -77, 154, 100, 70],
  ["past the top", 90, -400, 154, 100, 100],
  ["past the bottom", 10, 400, 154, 100, 0],
  ["not moved", 37, 0, 154, 100, 37],
  ["a byte fader, 1 px up", 0, -1, 154, 255, 2],
  ["a byte fader, half the travel down from the top", 255, 77, 154, 255, 128],
  ["no travel", 37, -50, 0, 100, 37],
];
for (const [what, start, dy, travel, most, value] of drags) test(`dragged: ${what}`, () => assert.equal(dragged(start, dy, travel, most), value));

// #435 [what, deltaY, deltaMode, inverted, px towards more]
const wheels = [
  ["a notch away", -100, 0, false, 100],
  ["a notch towards you", 100, 0, false, -100],
  ["three lines away", -3, 1, false, 100],
  ["a page away", -1, 2, false, 100],
  ["natural scrolling, fingers up", 100, 0, true, 100],
  ["nothing", 0, 0, false, 0],
];
for (const [what, deltaY, mode, inverted, up] of wheels) test(`wheelUp: ${what}`, () => assert.equal(Math.round(wheelUp(deltaY, mode, inverted)), up));

// #435 hand-worked: [rest, each event as [px, ms since the last one], steps in all, rest after]
const quick = (px) => [px, 16];
const wheelSums = [
  ["a notch after a pause", 0, [[100, 1000]], 1, 0],
  ["a notch back after a pause", 0, [[-100, 1000]], -1, 0],
  ["a slow notch on macOS", 0, [[4, 1000]], 1, 0],
  ["a two-finger scroll of ten 4 px", 0, [[4, 1000], ...Array.from({ length: 9 }, () => quick(4))], 1, 36],
  ["a quick notch after one", 0, [[100, 1000], quick(100)], 2, 0],
  ["the rest and more", 40, [quick(60)], 1, 0],
  ["back the other way", 40, [quick(-30)], 0, -30],
  ["a long scroll", 90, [quick(250)], 3, 40],
];
for (const [what, rest, events, steps, after] of wheelSums) {
  test(`wheeled: ${what}`, () => {
    const end = events.reduce((sum, [up, paused]) => {
      const next = wheeled(sum.rest, up, paused);
      return { steps: sum.steps + next.steps, rest: next.rest };
    }, { steps: 0, rest });
    assert.deepEqual(end, { steps, rest: after });
  });
}
