import assert from "node:assert/strict";
import { test } from "node:test";
import { stepSimulation } from "../src/engine/simulation.js";
import { createInitialState } from "../src/engine/defaults.js";
import { applyCommand } from "../src/engine/commands.js";

function state() {
  return {
    project: {
      channels: [
        {
          channel: 0,
          rest: 0,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: ["master"],
          pair: null,
        },
      ],
      pairs: [],
      looks: [
        {
          id: "wash",
          plan: {
            kind: "step",
            values: [{ channel: 0, value: 200 }],
          },
        },
      ],
      scripts: [],
      outputs: [
        {
          id: "dmx",
          kind: "usb-dmx",
          rate: 44,
          enabled: true,
          route: { start: 0, length: 512 },
        },
        {
          id: "ddp",
          kind: "ddp",
          rate: 60,
          enabled: true,
          route: { start: 0, length: 3 },
        },
      ],
    },
    performance: {
      tick: 0,
      timeMs: 0,
      beat: 0,
      bpm: 120,
      clockFeed: "internal",
      timecodeOffsetMs: 0,
      master: 255,
      blackout: { latched: false, holders: [] },
      identify: { active: false, channels: [] },
      modifiers: [],
      plays: [
        {
          id: "wash-play",
          lookId: "wash",
          rank: "manual",
          startedAt: 1,
          startedBeat: 0,
        },
      ],
      manualOffers: [],
      activeScripts: [],
      recording: { enabled: false, startedAtMs: 0, commands: [] },
      replay: { active: false, startedAtMs: 0, cursor: 0, commands: [] },
      commandLog: [],
      nextId: 2,
      outputStates: [
        { id: "dmx", nextAtMs: 0, sent: 0, sequence: 0, status: "running" },
        { id: "ddp", nextAtMs: 0, sent: 0, sequence: 0, status: "running" },
      ],
    },
  };
}

test("tick zero wakes every output due at the same time", () => {
  const next = stepSimulation(state());
  assert.equal(next.performance.tick, 1);
  assert.equal(next.performance.timeMs, 0);
  assert.equal(next.frame.values[0], 200);
  assert.deepEqual(
    next.trace.sentOutputs.map((output) => output.id).sort(),
    ["ddp", "dmx"],
  );
  assert.equal(
    next.performance.outputStates.find((output) => output.id === "ddp")
      .sent,
    1,
  );
});

test("the next tick is the next exact adapter wake, not a shared frame rate", () => {
  const first = stepSimulation(state());
  const second = stepSimulation(first);
  assert.equal(second.performance.timeMs, 1_000 / 60);
  assert.equal(second.trace.sentOutputs.length, 1);
  assert.equal(second.trace.sentOutputs[0].id, "ddp");
});

test("the same prior state produces the same next frame", () => {
  const initial = state();
  assert.deepEqual(stepSimulation(initial), stepSimulation(initial));
  assert.equal(initial.performance.tick, 0);
});

test("the tick keeps protocol packets with the global snapshot", () => {
  const first = stepSimulation(createInitialState());
  const dmx = first.trace.sentOutputs.find((output) => output.id === "dmx-usb");
  const ddp = first.trace.sentOutputs.find(
    (output) => output.id === "ddp-matrix",
  );
  const sacn = first.trace.sentOutputs.find(
    (output) => output.id === "sacn-stage",
  );

  assert.equal(dmx.packets[0].length, 518);
  assert.equal(ddp.packets[0].length, 106);
  assert.equal(ddp.packets[0][1], 1);
  assert.equal(sacn.packets[0].length, 638);
  assert.equal(sacn.packets[0][111], 0);

  let next = first;
  while (
    !next.trace.sentOutputs.some(
      (output) => output.id === "sacn-stage" && output.packets[0][111] === 1,
    )
  ) {
    next = stepSimulation(next);
  }
  assert.equal(
    next.performance.outputStates.find(
      (output) => output.id === "sacn-stage",
    ).sequence,
    1,
  );
});

test("an injected 93.75 BPM time feed drives one beat exactly", () => {
  let external = createInitialState();
  external = applyCommand(external, {
    type: "SetClockFeed",
    feed: "audio",
  }).state;
  external = applyCommand(external, {
    type: "SetFeedReading",
    feed: "audio",
    state: "locked",
    confidence: 100,
    bpm: 93.75,
    beat: 0,
  }).state;

  let next = external;
  while ((next.performance.timeUnits ?? 0) < 1_320) {
    next = stepSimulation(next);
  }
  assert.equal(next.performance.timeUnits, 1_320);
  assert.equal(next.performance.beat, 1.5625);
});

test("recording replays on Show while a later Manual hold wins and Release reveals it", () => {
  let show = applyCommand(createInitialState(), {
    type: "StartRecording",
  }).state;
  show = applyCommand(show, {
    type: "StartLook",
    lookId: "amber-wash",
    rank: "manual",
  }).state;
  show = applyCommand(show, { type: "StopRecording" }).state;
  show = applyCommand(show, { type: "Release" }).state;
  show = applyCommand(show, { type: "ReplayRecording" }).state;
  show = stepSimulation(show);
  assert.equal(
    show.performance.plays.find((play) => play.lookId === "amber-wash")
      .rank,
    "show",
  );
  assert.equal(show.frame.values[0], 204);

  show = applyCommand(show, {
    type: "HoldChannel",
    source: "hand",
    channel: 0,
    value: 17,
  }).state;
  show = stepSimulation(show);
  assert.equal(show.frame.values[0], 17);

  show = applyCommand(show, {
    type: "ReleaseChannel",
    source: "hand",
    channel: 0,
  }).state;
  show = stepSimulation(show);
  assert.equal(show.frame.values[0], 204);
});
