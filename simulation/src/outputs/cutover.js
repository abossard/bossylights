export const CUTOVER_PHASE = Object.freeze({
  SERVING: "Serving",
  PREPARING: "Preparing",
  PUBLISHED: "Published",
  SWITCHED: "Switched",
  RETURNED: "Returned",
  STOPPED: "Stopped",
});

export function createCutover({ generation = 1, run = null } = {}) {
  return {
    phase: CUTOVER_PHASE.SERVING,
    visibleGeneration: generation,
    visibleRun: run ?? `run-${generation}`,
    pendingGeneration: null,
    pendingRun: null,
    switchApplied: false,
    oldReturned: false,
    accepted: false,
  };
}

export function transitionCutover(current, eventValue) {
  const event =
    typeof eventValue === "string" ? { type: eventValue } : eventValue;
  const type = String(event?.type ?? "").toUpperCase();
  const unchanged = (accepted = true, effects = []) => ({
    state: current,
    accepted,
    effects,
  });

  if (type === "STOP") {
    if (current.phase === CUTOVER_PHASE.STOPPED) {
      return unchanged(true);
    }
    return {
      state: { ...current, phase: CUTOVER_PHASE.STOPPED },
      accepted: true,
      effects: ["stop-lanes", "return-devices", "free-pending"],
    };
  }
  if (type === "PUBLISH" && current.phase === CUTOVER_PHASE.STOPPED) {
    return unchanged(false, ["free-pending", "open-stopping"]);
  }

  switch (`${current.phase}:${type}`) {
    case `${CUTOVER_PHASE.SERVING}:BEGIN`:
      return {
        state: {
          ...current,
          phase: CUTOVER_PHASE.PREPARING,
          pendingGeneration:
            event.generation ?? current.visibleGeneration + 1,
          pendingRun:
            event.pendingRun ?? event.run ?? null,
          switchApplied: false,
          oldReturned: false,
          accepted: false,
        },
        accepted: true,
        effects: ["open-new-off-tick"],
      };
    case `${CUTOVER_PHASE.PREPARING}:OPEN_FAILED`:
    case `${CUTOVER_PHASE.PREPARING}:ABANDON`:
      return {
        state: clearPending({ ...current, phase: CUTOVER_PHASE.SERVING }),
        accepted: true,
        effects: ["free-new-off-tick", "keep-visible-old"],
      };
    case `${CUTOVER_PHASE.PREPARING}:PUBLISH`:
      return {
        state: { ...current, phase: CUTOVER_PHASE.PUBLISHED },
        accepted: true,
        effects: ["fence-cutoff", "finish-old-held-frames"],
      };
    case `${CUTOVER_PHASE.PUBLISHED}:CUTOFF`:
      return {
        state: {
          ...current,
          phase: CUTOVER_PHASE.SWITCHED,
          switchApplied: true,
        },
        accepted: true,
        effects: ["send-due-frames-to-new-held"],
      };
    case `${CUTOVER_PHASE.PUBLISHED}:OLD_RETURNED`:
    case `${CUTOVER_PHASE.SWITCHED}:OLD_RETURNED`:
      return {
        state: {
          ...current,
          phase: CUTOVER_PHASE.RETURNED,
          oldReturned: true,
          accepted: true,
        },
        accepted: true,
        effects: [
          "return-reused-device",
          "release-new-lane",
          "answer-accepted",
        ],
      };
    case `${CUTOVER_PHASE.RETURNED}:CUTOFF`:
      return {
        state: {
          ...current,
          switchApplied: true,
        },
        accepted: true,
        effects: ["apply-switch"],
      };
    case `${CUTOVER_PHASE.RETURNED}:WAKE`:
    case `${CUTOVER_PHASE.RETURNED}:TICK`: {
      const effects = current.switchApplied
        ? []
        : ["apply-switch-before-collect"];
      return {
        state: clearPending({
          ...current,
          phase: CUTOVER_PHASE.SERVING,
          visibleGeneration:
            current.pendingGeneration ?? current.visibleGeneration,
          visibleRun: current.pendingRun ?? current.visibleRun,
        }),
        accepted: true,
        effects: [
          ...effects,
          "collect-old-results",
          "retire-old-lane",
          "show-new-run",
        ],
      };
    }
    case `${CUTOVER_PHASE.PREPARING}:BEGIN`:
    case `${CUTOVER_PHASE.PUBLISHED}:BEGIN`:
    case `${CUTOVER_PHASE.SWITCHED}:BEGIN`:
    case `${CUTOVER_PHASE.RETURNED}:BEGIN`:
      return unchanged(true, ["wait-for-current-cutover"]);
    case `${CUTOVER_PHASE.STOPPED}:PUBLISH`:
      return unchanged(false, ["free-pending", "open-stopping"]);
    default:
      return unchanged(true);
  }
}

export function cutoverLaneForWake(state) {
  switch (state.phase) {
    case CUTOVER_PHASE.SERVING:
    case CUTOVER_PHASE.PREPARING:
      return "old";
    case CUTOVER_PHASE.PUBLISHED:
      return "old";
    case CUTOVER_PHASE.SWITCHED:
      return "new-held";
    case CUTOVER_PHASE.RETURNED:
      return "new";
    case CUTOVER_PHASE.STOPPED:
      return "none";
    default:
      return "old";
  }
}

export const HELD_PHASE = Object.freeze({
  EMPTY: "Empty",
  PUBLISHED: "Published",
  SEALED: "Sealed",
  SEALED_EMPTY: "SealedEmpty",
  TAKEN: "Taken",
});

export function createHeldLane() {
  return {
    phase: HELD_PHASE.EMPTY,
    buffers: [null, null],
    newest: null,
  };
}

export function transitionHeldLane(current, eventValue, frame = null) {
  const event =
    typeof eventValue === "string" ? { type: eventValue, frame } : eventValue;
  const type = String(event?.type ?? "").toUpperCase();
  const heldFrame = event.frame === undefined ? frame : event.frame;

  if (type === "WRITE") {
    if (
      current.phase === HELD_PHASE.SEALED ||
      current.phase === HELD_PHASE.SEALED_EMPTY ||
      current.phase === HELD_PHASE.TAKEN
    ) {
      return { state: current, queued: cloneFrame(heldFrame), accepted: false };
    }
    const next =
      current.newest === null || current.phase === HELD_PHASE.EMPTY
        ? 0
        : 1 - current.newest;
    const buffers = current.buffers.slice();
    buffers[next] = cloneFrame(heldFrame);
    return {
      state: {
        phase: HELD_PHASE.PUBLISHED,
        buffers,
        newest: next,
      },
      queued: null,
      accepted: true,
    };
  }
  if (type === "SEAL") {
    if (current.phase === HELD_PHASE.EMPTY) {
      return {
        state: { ...current, phase: HELD_PHASE.SEALED_EMPTY },
        frame: null,
      };
    }
    if (current.phase === HELD_PHASE.PUBLISHED) {
      return {
        state: { ...current, phase: HELD_PHASE.SEALED },
        frame: null,
      };
    }
    return { state: current, frame: null };
  }
  if (type === "TAKE") {
    if (current.phase === HELD_PHASE.SEALED && current.newest !== null) {
      return {
        state: { ...current, phase: HELD_PHASE.TAKEN },
        frame: cloneFrame(current.buffers[current.newest]),
      };
    }
    if (current.phase === HELD_PHASE.SEALED_EMPTY) {
      return { state: { ...current, phase: HELD_PHASE.TAKEN }, frame: null };
    }
    return { state: current, frame: null };
  }
  if (type === "STOP") {
    return {
      state: { phase: HELD_PHASE.EMPTY, buffers: [null, null], newest: null },
      frame: null,
    };
  }
  return { state: current, frame: null };
}

function clearPending(state) {
  return {
    ...state,
    pendingGeneration: null,
    pendingRun: null,
    switchApplied: false,
    oldReturned: false,
    accepted: false,
  };
}

function cloneFrame(frame) {
  return frame == null
    ? null
    : frame instanceof Uint8Array
      ? frame.slice()
      : Array.from(frame);
}
