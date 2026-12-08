import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCommand } from "../src/engine/commands.js";
import { createInitialState } from "../src/engine/defaults.js";

function state() {
  return {
    project: {
      looks: [{ id: "amber", plan: { kind: "step", values: [] } }],
    },
    performance: {
      timeMs: 1_000,
      beat: 2,
      nextId: 3,
      master: 255,
      live: false,
      blackout: { latched: false, holders: [] },
      identify: { active: false, channels: [] },
      plays: [],
      manualOffers: [],
      activeScripts: [],
      recording: { enabled: false, startedAtMs: 0, commands: [] },
      replay: { active: false, startedAtMs: 0, cursor: 0, commands: [] },
      commandLog: [],
    },
  };
}

test("StartLook accepts a known look and starts it on the requested rank", () => {
  const result = applyCommand(state(), {
    type: "StartLook",
    lookId: "amber",
    rank: "manual",
  });
  assert.equal(result.refused, null);
  assert.equal(result.state.performance.plays[0].lookId, "amber");
  assert.equal(result.state.performance.plays[0].rank, "manual");
  assert.equal(result.state.performance.plays[0].startedAt, 3);
  assert.equal(state().performance.plays.length, 0);
});

test("an invalid look command is refused without state change", () => {
  const before = state();
  const result = applyCommand(before, {
    type: "StartLook",
    lookId: "missing",
    rank: "manual",
  });
  assert.equal(result.refused, "Look missing does not exist.");
  assert.equal(result.state, before);
});

test("Stay keeps the sampled look until Release", () => {
  const withLook = state();
  withLook.performance.plays = [
    {
      id: "show",
      lookId: "amber",
      rank: "show",
      state: "playing",
      startedAt: 1,
      startedBeat: 0,
    },
  ];
  const result = applyCommand(withLook, {
    type: "StopLook",
    lookId: "amber",
    stay: true,
  });
  assert.equal(result.state.performance.plays[0].state, "kept");
  assert.equal(result.state.performance.plays[0].frozenBeat, 2);
});

test("a beat launch waits without contributing early", () => {
  const betweenBeats = state();
  betweenBeats.performance.beat = 2.25;
  const result = applyCommand(betweenBeats, {
    type: "StartLook",
    lookId: "amber",
    rank: "manual",
    launch: "beat",
  });
  assert.equal(result.state.performance.plays[0].state, "waiting");
  assert.equal(result.state.performance.plays[0].launchBeat, 3);
});

test("Release removes Manual plays and held channel offers", () => {
  const withOffers = state();
  withOffers.performance.plays = [
    { id: "manual", lookId: "amber", rank: "manual" },
    { id: "show", lookId: "amber", rank: "show" },
  ];
  withOffers.performance.manualOffers = [
    { channel: 1, value: 100, source: "fader" },
  ];
  const result = applyCommand(withOffers, { type: "Release" });
  assert.deepEqual(
    result.state.performance.plays.map((play) => play.rank),
    ["show"],
  );
  assert.deepEqual(result.state.performance.manualOffers, []);
});

test("Blackout hold is reference counted and Latch is separate", () => {
  let next = state();
  next = applyCommand(next, {
    type: "Blackout",
    on: true,
    holder: "space",
  }).state;
  next = applyCommand(next, {
    type: "Blackout",
    on: true,
    holder: "pointer",
  }).state;
  next = applyCommand(next, {
    type: "Blackout",
    on: false,
    holder: "space",
  }).state;
  assert.deepEqual(next.performance.blackout.holders, ["pointer"]);
  next = applyCommand(next, {
    type: "SetBlackoutLatch",
    on: true,
  }).state;
  assert.equal(next.performance.blackout.latched, true);
  assert.deepEqual(next.performance.blackout.holders, ["pointer"]);
});

test("recording captures performance commands but not recording controls", () => {
  let result = applyCommand(state(), { type: "StartRecording" });
  assert.equal(result.state.performance.recording.enabled, true);
  assert.equal(result.state.performance.recording.commands.length, 0);

  result = applyCommand(result.state, { type: "SetMaster", value: 64 });
  assert.deepEqual(result.state.performance.recording.commands[0].command, {
    type: "SetMaster",
    value: 64,
  });
  result = applyCommand(result.state, { type: "StopRecording" });
  assert.equal(result.state.performance.recording.commands.length, 1);
  assert.equal(result.state.performance.recording.enabled, false);
});

test("an external feed reading can lock, slow and stop the selected clock", () => {
  let next = state();
  next.performance.timeUnits = 0;
  next.performance.clockFeeds = [];
  next = applyCommand(next, { type: "SetClockFeed", feed: "audio" }).state;
  next = applyCommand(next, {
    type: "SetFeedReading",
    feed: "audio",
    state: "locked",
    confidence: 100,
    bpm: 93.75,
    beat: 12,
  }).state;
  assert.equal(next.performance.clockConnected, true);
  assert.equal(next.performance.clockFeeds[0].bpm, 93.75);
  assert.equal(next.performance.clockFeeds[0].beat, 12);
});

test("the project accepts sixteen output slots and refuses a seventeenth", () => {
  let next = createInitialState();
  while (next.project.outputs.length < 16) {
    const result = applyCommand(next, {
      type: "AddOutput",
      kind: "sacn",
    });
    assert.equal(result.refused, null);
    next = result.state;
  }
  const refused = applyCommand(next, {
    type: "AddOutput",
    kind: "sacn",
  });
  assert.equal(refused.refused, "No output slot remains.");
  assert.equal(refused.state, next);
});

test("an output cutover cannot become visible before its final tick", () => {
  let next = createInitialState();
  const outputId = "ddp-matrix";
  for (const type of ["BEGIN", "PUBLISH", "OLD_RETURNED"]) {
    const result = applyCommand(next, {
      type: "SetOutputCutover",
      outputId,
      event: { type, generation: 2, pendingRun: "ddp-run-2" },
    });
    assert.equal(result.refused, null);
    next = result.state;
  }
  let runtime = next.performance.outputStates.find(
    (output) => output.id === outputId,
  );
  assert.equal(runtime.cutover.phase, "Returned");
  assert.equal(runtime.cutover.visibleGeneration, 1);
  next = applyCommand(next, {
    type: "SetOutputCutover",
    outputId,
    event: { type: "TICK" },
  }).state;
  runtime = next.performance.outputStates.find(
    (output) => output.id === outputId,
  );
  assert.equal(runtime.cutover.phase, "Serving");
  assert.equal(runtime.cutover.visibleGeneration, 2);
});

test("an output accepts ordered route spans and refuses an out-of-space span", () => {
  const initial = createInitialState();
  const accepted = applyCommand(initial, {
    type: "SetOutputConfig",
    outputId: "ddp-matrix",
    config: {
      route: [
        { start: 256, length: 96 },
        { start: 768, length: 96 },
      ],
    },
  });
  assert.equal(accepted.refused, null);
  assert.deepEqual(
    accepted.state.project.outputs.find(
      (output) => output.id === "ddp-matrix",
    ).route,
    [
      { start: 256, length: 96 },
      { start: 768, length: 96 },
    ],
  );
  const refused = applyCommand(initial, {
    type: "SetOutputConfig",
    outputId: "ddp-matrix",
    config: {
      route: [{ start: 524_280, length: 9 }],
    },
  });
  assert.match(refused.refused, /past channel/);
  assert.equal(
    applyCommand(initial, {
      type: "SetOutputConfig",
      outputId: "ddp-matrix",
      config: { route: [{ start: 256, length: 97 }] },
    }).refused,
    "A DDP route must contain whole pixels.",
  );
});

test("a command with an invalid byte value is refused", () => {
  const before = state();
  const result = applyCommand(before, { type: "SetMaster", value: 256 });
  assert.equal(result.refused, "Master must be from 0 to 255.");
  assert.equal(result.state, before);
});

test("Identify refuses an unsafe motion or haze-only target", () => {
  const initial = createInitialState();
  const refused = applyCommand(initial, {
    type: "Identify",
    active: true,
    channels: [10, 18],
  });
  assert.equal(
    refused.refused,
    "Identify needs a safe brightness or colour channel.",
  );
});
