import assert from "node:assert/strict";
import { test } from "node:test";
import { labStore } from "../src/state/store.js";

test("global Zustand state moves backward and forward through exact ticks", () => {
  const store = labStore.getState();
  store.reset();
  labStore.getState().stepForward();
  const atOne = labStore.getState().timeline.present.performance.tick;
  labStore.getState().stepBack();
  assert.equal(
    labStore.getState().timeline.present.performance.tick,
    0,
  );
  labStore.getState().stepForward();
  assert.equal(
    labStore.getState().timeline.present.performance.tick,
    atOne,
  );
});

test("a command after time travel branches global history", () => {
  const store = labStore.getState();
  store.reset();
  labStore.getState().stepForward();
  labStore.getState().stepForward();
  labStore.getState().stepBack();
  const futureTick =
    labStore.getState().timeline.snapshots.at(-1).state.performance.tick;
  labStore.getState().dispatch({
    type: "SetMaster",
    value: 128,
  });
  assert.equal(
    labStore.getState().timeline.snapshots.at(-1).state.performance.tick,
    1,
  );
  assert.equal(futureTick, 2);
});

test("a broken imported state is refused without replacing the lab", () => {
  labStore.getState().reset();
  const tick =
    labStore.getState().timeline.present.performance.tick;
  labStore
    .getState()
    .importState(JSON.stringify({ project: {}, performance: {} }));
  assert.equal(
    labStore.getState().timeline.present.performance.tick,
    tick,
  );
  assert.equal(
    labStore.getState().notice.kind,
    "refused",
  );
});
