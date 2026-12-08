import assert from "node:assert/strict";
import { test } from "node:test";
import { useSimulationStore } from "../src/state/store.js";

test("global Zustand state moves backward and forward through exact ticks", () => {
  const store = useSimulationStore.getState();
  store.reset();
  useSimulationStore.getState().stepForward();
  const atOne = useSimulationStore.getState().timeline.present.performance.tick;
  useSimulationStore.getState().stepBack();
  assert.equal(
    useSimulationStore.getState().timeline.present.performance.tick,
    0,
  );
  useSimulationStore.getState().stepForward();
  assert.equal(
    useSimulationStore.getState().timeline.present.performance.tick,
    atOne,
  );
});

test("a command after time travel branches global history", () => {
  const store = useSimulationStore.getState();
  store.reset();
  useSimulationStore.getState().stepForward();
  useSimulationStore.getState().stepForward();
  useSimulationStore.getState().stepBack();
  const futureTick =
    useSimulationStore.getState().timeline.snapshots.at(-1).state.performance.tick;
  useSimulationStore.getState().dispatch({
    type: "SetMaster",
    value: 128,
  });
  assert.equal(
    useSimulationStore.getState().timeline.snapshots.at(-1).state.performance.tick,
    1,
  );
  assert.equal(futureTick, 2);
});

test("a broken imported state is refused without replacing the lab", () => {
  useSimulationStore.getState().reset();
  const tick =
    useSimulationStore.getState().timeline.present.performance.tick;
  useSimulationStore
    .getState()
    .importState(JSON.stringify({ project: {}, performance: {} }));
  assert.equal(
    useSimulationStore.getState().timeline.present.performance.tick,
    tick,
  );
  assert.equal(
    useSimulationStore.getState().notice.kind,
    "refused",
  );
});
