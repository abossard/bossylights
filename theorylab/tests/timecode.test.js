import assert from "node:assert/strict";
import { test } from "node:test";
import {
  beatAt,
  frameTimecode,
  msFromTimecode,
  normalizeBpm,
  tempoFromTap,
} from "../src/engine/clock.js";
import {
  beginRecording,
  recordCommand,
  replayCommandsDue,
  startReplay,
} from "../src/engine/recording.js";

test("one BPM clock gives the same beat to every source", () => {
  assert.equal(beatAt(0, 120, 0), 0);
  assert.equal(beatAt(500, 120, 0), 1);
  assert.equal(beatAt(2_000, 120, 1.25), 5.25);
});

test("tap tempo ignores a bounce under 200 milliseconds", () => {
  assert.equal(tempoFromTap([0, 750]), 80);
  assert.equal(tempoFromTap([0, 100]), null);
});

test("BPM is constrained to a usable range", () => {
  assert.equal(normalizeBpm(0), 20);
  assert.equal(normalizeBpm(127.125), 127.125);
  assert.equal(normalizeBpm(999), 300);
});

test("timecode keeps hours, minutes, seconds and frames", () => {
  assert.equal(frameTimecode(0, 30), "00:00:00:00");
  assert.equal(frameTimecode(62_001, 30), "00:01:02:00");
  assert.equal(frameTimecode(3_725_999, 25), "01:02:05:24");
});

test("timecode input resolves to an exact millisecond position", () => {
  assert.equal(msFromTimecode("00:01:02:00", 30), 62_000);
  assert.equal(msFromTimecode("01:02:05:24", 25), 3_725_960);
  assert.equal(msFromTimecode("bad", 30), null);
});

test("recording stores commands at simulation time without changing them", () => {
  const recording = beginRecording(250);
  const command = { type: "SetMaster", value: 128 };
  const next = recordCommand(recording, 750, command);
  assert.deepEqual(next.commands, [
    { atMs: 500, timeMs: 750, command },
  ]);
  assert.deepEqual(recording.commands, []);
});

test("replay sends each recorded command once at the same offset", () => {
  let replay = startReplay(
    recordCommand(
      recordCommand(beginRecording(100), 350, { type: "SetMaster", value: 64 }),
      600,
      { type: "Blackout", on: true, holder: "show" },
    ),
    1_000,
  );
  assert.deepEqual(replayCommandsDue(replay, 1_249).commands, []);
  const first = replayCommandsDue(replay, 1_250);
  assert.deepEqual(first.commands, [{ type: "SetMaster", value: 64 }]);
  replay = first.replay;
  const second = replayCommandsDue(replay, 1_500);
  assert.deepEqual(second.commands, [
    { type: "Blackout", on: true, holder: "show" },
  ]);
  assert.equal(second.replay.cursor, 2);
});
