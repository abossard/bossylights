import assert from "node:assert/strict";
import { test } from "node:test";
import { dragged, keyStep, lampOf, level, neighbour, nextOpen, saidOnce, stopOf, scaled, placeIn, unbroken, wheelAt, wheelColour, wheelSpot, wheeled, wheelUp } from "./kit/common.ts";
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

// [what, the reasons given, what is said under the control]
const reasons = [
  ["none", [undefined, undefined], []],
  ["one", [undefined, "1 beat is the least"], ["1 beat is the least"]],
  ["the same twice", ["Engine not connected", "Engine not connected"], ["Engine not connected"]],
  ["an empty one", ["", undefined], []],
  ["two different", ["1 beat is the least", "32 beats is the most"], ["1 beat is the least", "32 beats is the most"]],
];
for (const [what, given, said] of reasons) test(`saidOnce: ${what}`, () => assert.deepEqual(saidOnce(given), said));

const OPTIONS = ["half", "normal", "double"];
// [selected, key, the option it moves to]
const moves = [
  ["half", "ArrowRight", "normal"],
  ["double", "ArrowRight", "half"],
  ["half", "ArrowLeft", "double"],
  ["normal", "ArrowDown", "double"],
  ["normal", "ArrowUp", "half"],
  ["normal", "Enter", undefined],
  ["gone", "ArrowRight", "normal"],
];
for (const [selected, key, expected] of moves) test(`neighbour: ${key} from ${selected}`, () => assert.equal(neighbour(OPTIONS, selected, key), expected));
test("neighbour: no options, no move", () => assert.equal(neighbour([], "x", "ArrowRight"), undefined));

const NAMES = ["Console", "Songs", "Looks", "Patch"];
// [what, open, picked, the one option with the Tab stop] (#432: an off group keeps one stop and says why)
const stops = [
  ["the picked one is open", ["Console", "Songs", "Looks"], "Songs", "Songs"],
  ["the picked one is off: the first open one", ["Looks", "Patch"], "Songs", "Looks"],
  ["nothing is open: the picked one", [], "Songs", "Songs"],
  ["nothing is open and nothing of these is picked: the first", [], "Gone", "Console"],
];
for (const [what, open, picked, expected] of stops) test(`stopOf: ${what}`, () => assert.equal(stopOf(NAMES, open, picked), expected));
test("stopOf: no options, no stop", () => assert.equal(stopOf([], [], "x"), undefined));

// [what, open, from, key, the open option it moves to]
const steps = [
  ["from an open one", ["Console", "Songs", "Looks", "Patch"], "Songs", "ArrowRight", "Looks"],
  ["over an off one", ["Console", "Looks", "Patch"], "Console", "ArrowRight", "Looks"],
  ["from an off one, forward", ["Console", "Looks"], "Songs", "ArrowRight", "Looks"],
  ["from an off one, back", ["Console", "Looks"], "Songs", "ArrowLeft", "Console"],
  ["around the end", ["Console", "Songs"], "Patch", "ArrowDown", "Console"],
  ["around the start", ["Looks"], "Console", "ArrowUp", "Looks"],
  ["the only open one stays", ["Songs"], "Songs", "ArrowRight", "Songs"],
  ["nothing open", [], "Songs", "ArrowRight", undefined],
  ["no arrow", ["Console", "Songs"], "Console", "Enter", undefined],
  ["from none of these", ["Songs", "Looks"], "Gone", "ArrowRight", "Songs"],
];
for (const [what, open, from, key, expected] of steps) test(`nextOpen: ${what}`, () => assert.equal(nextOpen(NAMES, open, from, key), expected));

test("unbroken: a hyphen that does not break", () => assert.equal(unbroken("Chase L-R"), "Chase L‑R"));

// [toggle state, the lamp's shape, the word under the name, what a screen reader hears after the name]
const lamps = [
  ["off", "dashed", "", "Off"],
  ["ready", "outline", "Ready", "Ready, starts with LIVE"],
  ["on", "solid", "On", "On"],
];
for (const [state, fill, word, says] of lamps) {
  test(`lampOf: ${state}`, () => {
    assert.deepEqual(lampOf(state), { fill, word, says });
    assert.ok(says.startsWith(word), "the name starts with the word it shows");
  });
  test(`lampOf: a caller cannot change the next ${state} lamp`, () => {
    assert.equal(Reflect.set(lampOf(state), "fill", "changed"), false);
    assert.equal(lampOf(state).fill, fill);
  });
}

// [from, event, to, what it means]
const outcomes = [
  ["idle", "down", "armed", "none"],
  ["armed", "up", "idle", "press"],
  ["armed", "move", "dragging", "move"],
  ["armed", "cancel", "idle", "cancel"],
  ["dragging", "move", "dragging", "move"],
  ["dragging", "up", "idle", "drop"],
  ["dragging", "cancel", "idle", "cancel"],
  ["idle", "up", "idle", "none"],
  ["idle", "cancel", "idle", "none"],
];
for (const [from, event, to, expected] of outcomes) test(`drag: ${event} in ${from}`, () => assert.equal(dragOutcome(from, to, event), expected));

// A text field, as in docs/design/ui-states.md and Field's own comment: Enter saves, Escape puts the old value back,
// an empty or unchanged text keeps the old value, a refused text says why, leaving refuses or marks unsaved.
// [state, event, state after, effect]
const SAME = { is: "same" };
const NO = { is: "refused", reason: "Too long" };
const FITS = { is: "fits", text: "Wash" };
const fieldStates = [{ is: "clean" }, { is: "refused", reason: "Taken" }, { is: "unsaved" }];
const fieldCases = [
  [{ is: "typed" }, { is: "clean" }, { is: "none" }],
  [{ is: "enter", text: SAME }, { is: "clean" }, { is: "putBack" }],
  [{ is: "enter", text: NO }, NO, { is: "none" }],
  [{ is: "enter", text: FITS }, { is: "clean" }, { is: "send", text: "Wash" }],
  [{ is: "escape" }, { is: "clean" }, { is: "putBack" }],
  [{ is: "leave", text: SAME, saves: true }, { is: "clean" }, { is: "putBack" }],
  [{ is: "leave", text: NO, saves: true }, NO, { is: "putBack" }],
  [{ is: "leave", text: FITS, saves: true }, { is: "clean" }, { is: "send", text: "Wash" }],
  [{ is: "leave", text: SAME, saves: false }, { is: "clean" }, { is: "putBack" }],
  [{ is: "leave", text: NO, saves: false }, NO, { is: "putBack" }],
  [{ is: "leave", text: FITS, saves: false }, { is: "unsaved" }, { is: "none" }],
];
for (const state of fieldStates) {
  for (const [event, after, effect] of fieldCases) {
    test(`field ${JSON.stringify(state)} + ${JSON.stringify(event)}`, () => assert.deepEqual(fieldStep(state, event), [after, effect]));
  }
}

// [typed, old value, refuses, judged]
const refuseLong = (text) => (text.length > 4 ? "Too long" : undefined);
const judgements = [
  ["", "Wash", refuseLong, SAME],
  ["  Wash ", "Wash", refuseLong, SAME],
  ["Beam", "Wash", refuseLong, { is: "fits", text: "Beam" }],
  [" Beam ", "Wash", undefined, { is: "fits", text: "Beam" }],
  ["Spotlight", "Wash", refuseLong, NO],
];
for (const [typed, value, refuse, expected] of judgements) {
  test(`judge ${JSON.stringify(typed)} over ${value}`, () => assert.deepEqual(judge(typed, value, refuse), expected));
}
