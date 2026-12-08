import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BEATS_PER_BAR,
  DEMO_BPM,
  DEMO_DURATION_MS,
  createDemoState,
  demoPosition,
  dispatchDemo,
  seekDemo,
} from "../src/engine/demo-show.js";
import {
  padCancelCommand,
  padPointerGestureMatches,
  padReleaseCommand,
  padStatus,
} from "../src/show/pad-logic.js";

const FIXTURES = [
  ["hero", 1, 1, 23],
  ["hazer", 1, 25, 2],
  ["thunder", 1, 27, 4],
  ["ball", 1, 31, 49],
  ["frost", 1, 81, 7],
  ["strip1", 2, 1, 320],
  ["strip2", 3, 1, 320],
  ["strip3", 4, 1, 320],
  ["strip4", 5, 1, 320],
];

function garagePatch() {
  const fixtures = FIXTURES.map(([source, universe, address, channelCount]) => ({
    id: source,
    source,
    universe,
    address,
    channelCount,
  }));
  const channels = fixtures.flatMap((fixture) =>
    Array.from({ length: fixture.channelCount }, (_, offset) => ({
      channel:
        (fixture.universe - 1) * 512 + fixture.address - 1 + offset,
      offset,
      source: fixture.source,
      fixture: fixture.source,
      name: `${fixture.source} ${offset}`,
      rest: 0,
      dark: 0,
      tie: "latest",
      jump: false,
      follows: ["master", "blackout"],
    })),
  );
  const at = (source, offset) => {
    const fixture = fixtures.find((candidate) => candidate.source === source);
    return (fixture.universe - 1) * 512 + fixture.address - 1 + offset;
  };
  return {
    room: { width: 5, length: 12, height: 2.6 },
    fixtures,
    channels,
    pairs: [
      {
        id: "hero-pan",
        name: "Hero pan",
        channels: [at("hero", 0), at("hero", 1)],
        rest: 0x8000,
        dark: 0,
        tie: "latest",
        jump: false,
        follows: ["master"],
      },
      {
        id: "hero-tilt",
        name: "Hero tilt",
        channels: [at("hero", 2), at("hero", 3)],
        rest: 0x8000,
        dark: 0,
        tie: "latest",
        jump: false,
        follows: ["master"],
      },
    ],
    channelCount: 2_560,
  };
}

function playById(state, id) {
  return state.performance.plays.find((play) => play.id === id);
}

test("the demo is one deterministic ten-minute 120 BPM show", () => {
  const state = createDemoState(garagePatch());
  assert.equal(DEMO_DURATION_MS, 600_000);
  assert.equal(DEMO_BPM, 120);
  assert.equal(BEATS_PER_BAR, 4);
  assert.deepEqual(demoPosition(0), { bar: 1, beat: 1 });
  assert.deepEqual(demoPosition(500), { bar: 1, beat: 2 });
  assert.deepEqual(demoPosition(1_999), { bar: 1, beat: 4 });
  assert.deepEqual(demoPosition(2_000), { bar: 2, beat: 1 });
  assert.deepEqual(demoPosition(599_999), { bar: 300, beat: 4 });
  assert.deepEqual(state.project.cues[0], {
    id: "demo-cue-doors",
    name: "Doors",
    atMs: 0,
    lookIds: ["demo-doors"],
  });
  assert.equal(state.project.cues[1].name, "Sodium");
  assert.equal(state.project.cues[1].atMs, 32_000);
  assert.equal(state.project.cues.at(-1).name, "Last Light");
  assert.deepEqual(
    state.project.cues.map((cue) => cue.atMs),
    state.project.cues.map((cue) => cue.atMs).toSorted((a, b) => a - b),
  );
});

test("Red Boost holds 192 over the dark start and Sodium, and release shows the cue again", () => {
  let state = createDemoState(garagePatch());
  assert.equal(state.frame.values[512], 0);

  state = seekDemo(state, 31_000);
  const started = dispatchDemo(state, {
    type: "StartLook",
    lookId: "red-boost",
    rank: "manual",
    flash: true,
    launch: "now",
  });
  assert.equal(started.refused, null);
  const play = started.state.performance.plays.find(
    (candidate) =>
      candidate.lookId === "red-boost" && candidate.rank === "manual",
  );
  assert.equal(started.state.frame.values[512], 192);

  const heldAtSodium = seekDemo(started.state, 34_000);
  assert.equal(heldAtSodium.performance.plays.length, 2);
  assert.equal(heldAtSodium.frame.values[512], 192);
  const sodium = seekDemo(createDemoState(garagePatch()), 34_000).frame.values[512];
  assert.ok(sodium > 0 && sodium < 192);

  const released = dispatchDemo(heldAtSodium, {
    type: "EndFlash",
    playId: play.id,
    lookId: "red-boost",
  });
  assert.equal(released.refused, null);
  assert.equal(released.state.frame.values[512], sodium);
});

test("queued launches phase at the requested beat and can be cancelled by id", () => {
  let state = seekDemo(createDemoState(garagePatch()), 250);
  const beforeQueue = structuredClone(state.frame.values);
  let result = dispatchDemo(state, {
    type: "StartLook",
    lookId: "mover-sweep",
    rank: "manual",
    flash: true,
    launch: "beat",
  });
  const queued = result.state.performance.plays.find(
    (play) => play.lookId === "mover-sweep" && play.rank === "manual",
  );
  assert.equal(queued.state, "waiting");
  assert.equal(queued.launchBeat, 1);
  assert.equal(queued.startedBeat, 1);
  assert.deepEqual(result.state.frame.values, beforeQueue);

  state = seekDemo(result.state, 500);
  assert.equal(playById(state, queued.id).state, "playing");

  result = dispatchDemo(state, {
    type: "EndFlash",
    playId: queued.id,
  });
  assert.equal(playById(result.state, queued.id), undefined);

  state = seekDemo(createDemoState(garagePatch()), 250);
  result = dispatchDemo(state, {
    type: "StartLook",
    lookId: "red-boost",
    rank: "manual",
    flash: true,
    launch: "bar",
  });
  const barQueued = result.state.performance.plays.find(
    (play) => play.lookId === "red-boost",
  );
  assert.equal(barQueued.state, "waiting");
  result = dispatchDemo(result.state, { type: "EndFlash", playId: barQueued.id });
  assert.equal(playById(result.state, barQueued.id), undefined);
  assert.equal(result.state.frame.values[512], state.frame.values[512]);
});

test("same-look overlays keep exact play ownership and their original rank", () => {
  let state = createDemoState(garagePatch());
  const first = dispatchDemo(state, {
    type: "StartLook",
    lookId: "mover-sweep",
    rank: "manual",
    flash: true,
  });
  const firstId = first.state.performance.plays
    .find((play) => play.rank === "manual").id;
  state = first.state;

  const second = dispatchDemo(state, {
    type: "StartLook",
    lookId: "mover-sweep",
    rank: "manual",
    flash: true,
  });
  const secondId = second.state.performance.plays.find(
    (play) =>
      play.rank === "manual" &&
      play.id !== firstId,
  ).id;
  const kept = dispatchDemo(second.state, {
    type: "KeepFlash",
    playId: firstId,
  });
  assert.equal(playById(kept.state, firstId).flash, false);
  assert.equal(playById(kept.state, firstId).rank, "manual");
  assert.equal(playById(kept.state, secondId).flash, true);
  assert.ok(
    kept.state.performance.plays.some(
      (play) =>
        play.lookId === "demo-doors" &&
        play.rank === "show" &&
        play.demoCue,
    ),
  );

  const stopped = dispatchDemo(kept.state, {
    type: "StopLook",
    playId: firstId,
    lookId: "mover-sweep",
  });
  assert.equal(playById(stopped.state, firstId), undefined);
  assert.equal(playById(stopped.state, secondId).rank, "manual");
  assert.equal(stopped.state.performance.plays.filter(
    (play) => play.lookId === "demo-doors" && play.rank === "show",
  ).length, 1);
});

test("pad mode changes and unmount cleanup stop only their owned latched play", () => {
  const started = dispatchDemo(createDemoState(garagePatch()), {
    type: "StartLook",
    lookId: "red-boost",
    rank: "manual",
    flash: false,
  });
  const owned = started.state.performance.plays.find(
    (play) =>
      play.lookId === "red-boost" && play.rank === "manual",
  );
  const originalShowIds = started.state.performance.plays
    .filter((play) => play.rank === "show")
    .map((play) => play.id);

  const cleaned = dispatchDemo(
    started.state,
    padCancelCommand(owned),
  );
  assert.equal(playById(cleaned.state, owned.id), undefined);
  assert.deepEqual(
    cleaned.state.performance.plays
      .filter((play) => play.rank === "show")
      .map((play) => play.id),
    originalShowIds,
  );
  assert.equal(cleaned.state.frame.values[512], 0);
});

test("scrubbing and replaying reach the same frame and stable cue play ids", () => {
  let incrementally = createDemoState(garagePatch());
  for (const timeMs of [499, 1_999, 2_000, 10_000, 31_000, 224_000]) {
    incrementally = seekDemo(incrementally, timeMs);
  }
  const directly = seekDemo(createDemoState(garagePatch()), 224_000);
  assert.deepEqual(incrementally.frame.values, directly.frame.values);
  assert.deepEqual(
    incrementally.performance.plays.map((play) => play.id),
    directly.performance.plays.map((play) => play.id),
  );

  const afterEnd = seekDemo(incrementally, DEMO_DURATION_MS + 10_000);
  assert.equal(afterEnd.performance.timeMs, DEMO_DURATION_MS);
  assert.equal(afterEnd.performance.beat, 1_200);
  assert.deepEqual(afterEnd.performance.position, { bar: 300, beat: 4 });
  assert.equal(afterEnd.performance.ended, true);
});

test("Mover Sweep is editable through the existing sequence command", () => {
  const sweep = createDemoState(garagePatch()).project.looks.find(
    (look) => look.name === "Mover Sweep",
  );
  assert.equal(sweep.kind, "sequence");
  assert.equal(sweep.plan.kind, "sequence");

  const atPeak = dispatchDemo(seekDemo(createDemoState(garagePatch()), 10_000), {
    type: "StartLook",
    lookId: sweep.id,
    rank: "manual",
    flash: false,
  }).state;
  const result = dispatchDemo(atPeak, {
    type: "SetCurveKnot",
    lookId: sweep.id,
    curveIndex: 0,
    knotIndex: 0,
    knot: { value: 0xa1a2 },
  });
  assert.equal(result.refused, null);
  assert.deepEqual(
    [result.state.frame.values[0], result.state.frame.values[1]],
    [0xa1, 0xa2],
  );
});

test("Hybrid latches at 349 ms and releases at 350 ms without rank changes", () => {
  assert.deepEqual(padReleaseCommand("hybrid", 349, "play-7"), {
    type: "KeepFlash",
    playId: "play-7",
  });
  assert.deepEqual(padReleaseCommand("hybrid", 350, "play-7"), {
    type: "EndFlash",
    playId: "play-7",
  });
  assert.deepEqual(padReleaseCommand("flash", 1, "play-7"), {
    type: "EndFlash",
    playId: "play-7",
  });
  assert.equal(padReleaseCommand("toggle", 349, "play-7"), null);
  assert.deepEqual(
    padCancelCommand({ id: "play-7", rank: "manual", flash: true }),
    { type: "EndFlash", playId: "play-7" },
  );
  assert.deepEqual(
    padCancelCommand({ id: "play-7", rank: "manual", flash: false }),
    { type: "StopLook", playId: "play-7" },
  );
  assert.deepEqual(
    padCancelCommand({ id: "play-latched", rank: "manual", flash: false }),
    { type: "StopLook", playId: "play-latched" },
    "mode changes and unmounts stop only their previously owned latched play",
  );
  assert.equal(
    padPointerGestureMatches(
      { kind: "pointer", token: 4 },
      "pointer",
      4,
    ),
    true,
  );
  assert.equal(
    padPointerGestureMatches(
      { kind: "pointer", token: 4 },
      "pointer",
      9,
    ),
    false,
  );
  assert.equal(padStatus({ state: "waiting", flash: true }), "Queued");
  assert.equal(padStatus({ state: "playing", flash: true }), "Held");
  assert.equal(padStatus({ state: "playing", flash: false }), "Latched");
});

