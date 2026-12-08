import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyModifiers,
  pairToWord,
  selectOffer,
  splitWord,
} from "../src/engine/channel.js";
import {
  advanceSchedule,
  intervalUnits,
  intervalMs,
  nextWakeAt,
  unitsToMs,
  wake,
} from "../src/engine/scheduler.js";

const modifiers = [
  {
    name: "Master reaches the dark point",
    dark: 0,
    value: 255,
    levels: [0],
    jump: false,
    expected: 0,
  },
  {
    name: "Master scales a byte",
    dark: 0,
    value: 200,
    levels: [128],
    jump: false,
    expected: 100,
  },
  {
    name: "All modifiers are multiplied before one rounding",
    dark: 20,
    value: 220,
    levels: [128, 255],
    jump: false,
    expected: 120,
  },
  {
    name: "A jump channel stays full at a nonzero level",
    dark: 7,
    value: 231,
    levels: [254],
    jump: true,
    expected: 231,
  },
  {
    name: "A jump channel reaches its value at full",
    dark: 7,
    value: 231,
    levels: [255],
    jump: true,
    expected: 231,
  },
];

for (const row of modifiers) {
  test(`modifier: ${row.name}`, () => {
    assert.equal(
      applyModifiers(row.value, row.dark, row.levels, row.jump),
      row.expected,
    );
  });
}

test("a coarse/fine pair stays one word until it is split last", () => {
  const word = pairToWord(0x12, 0x9a);
  assert.equal(word, 0x129a);
  assert.deepEqual(splitWord(applyModifiers(word, 0x0080, [128], false)), {
    coarse: 0x09,
    fine: 0x96,
  });
});

const offers = {
  manual: {
    source: "pad-amber",
    rank: "manual",
    startedAt: 4,
    value: 32,
  },
  show: {
    source: "show",
    rank: "show",
    startedAt: 9,
    value: 200,
  },
  autoNew: {
    source: "matrix",
    rank: "autopilot",
    startedAt: 12,
    value: 80,
  },
  autoHigh: {
    source: "script",
    rank: "autopilot",
    startedAt: 11,
    value: 240,
  },
};

test("Manual wins a channel before newer lower ranks", () => {
  assert.equal(
    selectOffer([offers.autoNew, offers.show, offers.manual], "latest").source,
    "pad-amber",
  );
});

test("latest breaks an equal-rank tie", () => {
  assert.equal(
    selectOffer([offers.autoHigh, offers.autoNew], "latest").source,
    "matrix",
  );
});

test("highest breaks an equal-rank tie when the channel says highest", () => {
  assert.equal(
    selectOffer([offers.autoNew, offers.autoHigh], "highest").source,
    "script",
  );
  assert.equal(
    selectOffer([offers.autoNew, offers.autoHigh], "highest", 255).source,
    "matrix",
  );
});

test("a gap offers nothing and the next lower source can show through", () => {
  assert.equal(
    selectOffer(
      [{ ...offers.manual, value: null }, offers.show],
      "latest",
    ).source,
    "show",
  );
});

test("next wake is the earliest active output time", () => {
  const outputs = [
    { id: "dmx", enabled: true, nextAtMs: 22.7272727 },
    { id: "ddp", enabled: true, nextAtMs: 16.6666667 },
    { id: "sacn", enabled: false, nextAtMs: 1 },
  ];
  assert.equal(nextWakeAt(outputs), 16.6666667);
  assert.equal(
    nextWakeAt(outputs.map((output) => ({ ...output, enabled: false }))),
    Number.POSITIVE_INFINITY,
  );
});

test("wake is one deterministic tick at a shared due time", () => {
  const outputs = [
    { id: "dmx", enabled: true, nextAtMs: 16.6666667 },
    { id: "ddp", enabled: true, nextAtMs: 16.6666667 },
  ];
  assert.deepEqual(wake(outputs), {
    timeMs: 16.6666667,
    outputIds: ["dmx", "ddp"],
  });
});

test("only output adapters that are due advance to their next rate slot", () => {
  const now = 1_000;
  const scheduled = advanceSchedule(
    [
      { id: "dmx", enabled: true, rate: 44, nextAtMs: now },
      { id: "ddp", enabled: true, rate: 60, nextAtMs: now + 1 },
      { id: "sacn", enabled: false, rate: 44, nextAtMs: now },
    ],
    now,
  );

  assert.equal(scheduled[0].nextAtMs, now + intervalMs(44));
  assert.equal(scheduled[1].nextAtMs, now + 1);
  assert.equal(scheduled[2].nextAtMs, now);
});

test("the logical 1,320-unit clock exactly represents output rates", () => {
  assert.equal(intervalUnits(60), 22);
  assert.equal(intervalUnits(44), 30);
  assert.equal(intervalUnits(30), 44);
  assert.equal(unitsToMs(22), 1000 / 60);
});
