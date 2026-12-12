import assert from "node:assert/strict";
import { test } from "node:test";
import { selectOffer } from "../src/engine/channel.js";
import { advanceSchedule, intervalMs, nextWakeAt, wake } from "../src/engine/scheduler.js";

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

