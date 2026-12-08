import assert from "node:assert/strict";
import { test } from "node:test";
import {
  commitSnapshot,
  createTimeline,
  travelTo,
} from "../src/engine/history.js";

test("time travel points to an exact immutable snapshot", () => {
  const initial = { tick: 0, value: 4 };
  let timeline = createTimeline(initial, { limit: 10 });
  timeline = commitSnapshot(timeline, { tick: 1, value: 8 }, "tick 1");
  timeline = commitSnapshot(timeline, { tick: 2, value: 16 }, "tick 2");

  const past = travelTo(timeline, 0);
  assert.equal(past.present.value, 4);
  assert.equal(timeline.present.value, 16);
});

test("editing the past creates a new branch and drops the old future", () => {
  let timeline = createTimeline({ tick: 0, value: 1 });
  timeline = commitSnapshot(timeline, { tick: 1, value: 2 }, "tick 1");
  timeline = commitSnapshot(timeline, { tick: 2, value: 3 }, "tick 2");
  timeline = travelTo(timeline, 1);
  timeline = commitSnapshot(timeline, { tick: 1, value: 20 }, "change");

  assert.deepEqual(
    timeline.snapshots.map((snapshot) => snapshot.state.value),
    [1, 2, 20],
  );
  assert.equal(timeline.cursor, 2);
});

test("history limit keeps the current state available", () => {
  let timeline = createTimeline({ tick: 0 }, { limit: 3 });
  timeline = commitSnapshot(timeline, { tick: 1 }, "one");
  timeline = commitSnapshot(timeline, { tick: 2 }, "two");
  timeline = commitSnapshot(timeline, { tick: 3 }, "three");
  assert.deepEqual(
    timeline.snapshots.map((snapshot) => snapshot.state.tick),
    [1, 2, 3],
  );
  assert.equal(timeline.cursor, 2);
});
