import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advanceOutputSchedule,
  outputWake,
} from "../src/outputs/schedule.js";
import {
  CUTOVER_PHASE,
  createCutover,
  createHeldLane,
  transitionCutover,
  transitionHeldLane,
  cutoverLaneForWake,
  HELD_PHASE,
} from "../src/outputs/cutover.js";
import {
  initialLaneRecovery,
  LANE_RECOVERY_PHASE,
  UDP_RECOVERY_PHASE,
  initialUdpRecovery,
  transitionLaneRecovery,
  transitionUdpRecovery,
} from "../src/outputs/recovery.js";

test("schedule picks 60 Hz after a shared zero wake, before 44 Hz", () => {
  const outputs = [
    { id: "dmx", enabled: true, rate: 44, nextAtUnits: 0 },
    { id: "ddp", enabled: true, rate: 60, nextAtUnits: 0 },
  ];
  assert.deepEqual(outputWake(outputs), {
    timeUnits: 0,
    outputIds: ["dmx", "ddp"],
  });

  const advanced = advanceOutputSchedule(outputs, 0);
  assert.deepEqual(advanced.map(({ nextAtUnits }) => nextAtUnits), [30, 22]);
  assert.deepEqual(outputWake(advanced), {
    timeUnits: 22,
    outputIds: ["ddp"],
  });
});

test("output cutover keeps the old visible run through Returned", () => {
  let step = createCutover({ generation: 3, run: "old-route" });
  assert.equal(step.phase, CUTOVER_PHASE.SERVING);
  assert.equal(cutoverLaneForWake(step), "old");

  step = transitionCutover(step, {
    type: "BEGIN",
    pendingRun: "new-route",
    generation: 4,
  }).state;
  assert.equal(step.phase, CUTOVER_PHASE.PREPARING);
  assert.equal(cutoverLaneForWake(step), "old");

  step = transitionCutover(step, "PUBLISH").state;
  step = transitionCutover(step, "CUTOFF").state;
  assert.equal(step.phase, CUTOVER_PHASE.SWITCHED);
  assert.equal(step.visibleRun, "old-route");
  assert.equal(cutoverLaneForWake(step), "new-held");

  step = transitionCutover(step, "OLD_RETURNED").state;
  assert.equal(step.phase, CUTOVER_PHASE.RETURNED);
  assert.equal(step.visibleRun, "old-route");
  assert.equal(cutoverLaneForWake(step), "new");

  step = transitionCutover(step, "WAKE").state;
  assert.equal(step.phase, CUTOVER_PHASE.SERVING);
  assert.equal(step.visibleRun, "new-route");
  assert.equal(step.visibleGeneration, 4);
});

test("failed prepare leaves the old cutover lane unchanged", () => {
  const serving = createCutover({ generation: 7, run: "old" });
  const opening = transitionCutover(serving, {
    type: "BEGIN",
    pendingRun: "new",
    generation: 8,
  }).state;
  const refused = transitionCutover(opening, "OPEN_FAILED").state;

  assert.equal(refused.phase, CUTOVER_PHASE.SERVING);
  assert.equal(refused.visibleRun, "old");
  assert.equal(refused.visibleGeneration, 7);
  assert.equal(refused.pendingRun, null);
});

test("a stopped cutover ignores a publish and does not repeat stop effects", () => {
  const stopped = transitionCutover(
    createCutover({ run: "old" }),
    "STOP",
  );
  const repeated = transitionCutover(stopped.state, "STOP");
  const published = transitionCutover(stopped.state, "PUBLISH");

  assert.deepEqual(repeated.effects, []);
  assert.equal(published.accepted, false);
  assert.deepEqual(published.effects, ["free-pending", "open-stopping"]);
});

test("the held new lane seals and returns only its newest frame", () => {
  let held = createHeldLane();
  held = transitionHeldLane(held, "WRITE", Uint8Array.of(1)).state;
  held = transitionHeldLane(held, "WRITE", Uint8Array.of(2)).state;
  held = transitionHeldLane(held, "SEAL").state;

  const race = transitionHeldLane(held, "WRITE", Uint8Array.of(3));
  assert.equal(race.accepted, false);
  assert.deepEqual(race.queued, Uint8Array.of(3));

  const taken = transitionHeldLane(held, "TAKE");
  assert.equal(taken.state.phase, HELD_PHASE.TAKEN);
  assert.deepEqual(taken.frame, Uint8Array.of(2));
});

const recoveryRows = [
  ["Running", "Sent", "Running", "Accepted", false],
  ["Running", "Busy", "Running", "Dropped", false],
  ["Running", "NotThere", "Proving", "Failed", false],
  ["Running", "Broken", "Reopening", "Failed", true],
  ["Proving", "Busy", "Proving", "Dropped", false],
  ["Proving", "NotThere", "Proving", "Failed", false],
  ["Reopening", "NewSocket", "Proving", "Failed", false],
];

for (const [from, event, phase, outcome, asksSocket] of recoveryRows) {
  test(`UDP recovery ${from} + ${event}`, () => {
    const start =
      from === "Running"
        ? initialUdpRecovery(true)
        : { phase: UDP_RECOVERY_PHASE[from.toUpperCase()], cleanFrames: 12 };
    const result = transitionUdpRecovery(start, event);
    assert.equal(result.state.phase, phase);
    assert.equal(result.outcome, outcome);
    assert.equal(result.askSocket, asksSocket);
  });
}

test("thirty clean frames prove a reopened UDP output", () => {
  let result = {
    state: { phase: UDP_RECOVERY_PHASE.PROVING, cleanFrames: 0 },
  };
  for (let frame = 0; frame < 30; frame += 1) {
    result = transitionUdpRecovery(result.state, "Sent");
    assert.equal(result.outcome, "Failed");
  }
  assert.equal(result.state.phase, UDP_RECOVERY_PHASE.RUNNING);
  assert.equal(result.state.cleanFrames, 0);
});

const laneRows = [
  ["Healthy", "SendFailed", "Lost", true],
  ["Lost", "SendAccepted", "Healthy", false],
  ["Lost", "Replaced", "Healthy", false],
  ["Missing", "Filled", "Lost", true],
  ["Lost", "WorkerGone", "Stranded", false],
  ["Missing", "WorkerGone", "Stranded", false],
];

for (const [from, event, phase, reopen] of laneRows) {
  test(`lane recovery ${from} + ${event}`, () => {
    const result = transitionLaneRecovery(
      initialLaneRecovery(LANE_RECOVERY_PHASE[from.toUpperCase()]),
      event,
    );
    assert.equal(result.state.phase, phase);
    assert.equal(result.reopen, reopen);
  });
}
