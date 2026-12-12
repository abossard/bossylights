export const UDP_RECOVERY_PHASE = Object.freeze({
  RUNNING: "Running",
  PROVING: "Proving",
  REOPENING: "Reopening",
});

export const LANE_RECOVERY_PHASE = Object.freeze({
  HEALTHY: "Healthy",
  LOST: "Lost",
  MISSING: "Missing",
  STRANDED: "Stranded",
});

export function initialUdpRecovery(socketReady = true) {
  return socketReady
    ? { phase: UDP_RECOVERY_PHASE.RUNNING, cleanFrames: 0 }
    : { phase: UDP_RECOVERY_PHASE.REOPENING, cleanFrames: 0 };
}

export function transitionUdpRecovery(current, eventValue) {
  const event = String(eventValue?.type ?? eventValue).toUpperCase();
  const state = normalizeUdp(current);
  const result = (phase, outcome, askSocket = false, cleanFrames = 0) => ({
    state: { phase, cleanFrames },
    outcome,
    askSocket,
  });

  switch (`${state.phase}:${event}`) {
    case `${UDP_RECOVERY_PHASE.RUNNING}:SENT`:
      return result(UDP_RECOVERY_PHASE.RUNNING, "Accepted");
    case `${UDP_RECOVERY_PHASE.RUNNING}:BUSY`:
      return result(UDP_RECOVERY_PHASE.RUNNING, "Dropped");
    case `${UDP_RECOVERY_PHASE.RUNNING}:NOTTHERE`:
      return result(UDP_RECOVERY_PHASE.PROVING, "Failed");
    case `${UDP_RECOVERY_PHASE.RUNNING}:BROKEN`:
      return result(UDP_RECOVERY_PHASE.REOPENING, "Failed", true);
    case `${UDP_RECOVERY_PHASE.PROVING}:SENT`: {
      const cleanFrames = state.cleanFrames + 1;
      return result(
        cleanFrames >= 30
          ? UDP_RECOVERY_PHASE.RUNNING
          : UDP_RECOVERY_PHASE.PROVING,
        "Failed",
        false,
        cleanFrames >= 30 ? 0 : cleanFrames,
      );
    }
    case `${UDP_RECOVERY_PHASE.PROVING}:BUSY`:
      return result(
        UDP_RECOVERY_PHASE.PROVING,
        "Dropped",
        false,
        state.cleanFrames,
      );
    case `${UDP_RECOVERY_PHASE.PROVING}:NOTTHERE`:
      return result(UDP_RECOVERY_PHASE.PROVING, "Failed");
    case `${UDP_RECOVERY_PHASE.PROVING}:BROKEN`:
      return result(UDP_RECOVERY_PHASE.REOPENING, "Failed", true);
    case `${UDP_RECOVERY_PHASE.REOPENING}:SENT`:
    case `${UDP_RECOVERY_PHASE.REOPENING}:NOTTHERE`:
      return result(UDP_RECOVERY_PHASE.REOPENING, "Failed");
    case `${UDP_RECOVERY_PHASE.REOPENING}:BUSY`:
      return result(UDP_RECOVERY_PHASE.REOPENING, "Dropped");
    case `${UDP_RECOVERY_PHASE.REOPENING}:BROKEN`:
      return result(UDP_RECOVERY_PHASE.REOPENING, "Failed");
    case `${UDP_RECOVERY_PHASE.REOPENING}:NEWSOCKET`:
      return result(UDP_RECOVERY_PHASE.PROVING, "Failed");
    default:
      return { state, outcome: null, askSocket: false };
  }
}

export function initialLaneRecovery(phase = LANE_RECOVERY_PHASE.HEALTHY) {
  return { phase, watch: phase !== LANE_RECOVERY_PHASE.HEALTHY };
}

export function transitionLaneRecovery(current, eventValue) {
  const event = String(eventValue?.type ?? eventValue).toUpperCase();
  const phase = current.phase ?? LANE_RECOVERY_PHASE.HEALTHY;
  let next = phase;
  let reopen = false;

  switch (`${phase}:${event}`) {
    case `${LANE_RECOVERY_PHASE.HEALTHY}:SENDFAILED`:
      next = LANE_RECOVERY_PHASE.LOST;
      break;
    case `${LANE_RECOVERY_PHASE.LOST}:SENDACCEPTED`:
    case `${LANE_RECOVERY_PHASE.LOST}:REPLACED`:
    case `${LANE_RECOVERY_PHASE.STRANDED}:SENDACCEPTED`:
    case `${LANE_RECOVERY_PHASE.STRANDED}:REPLACED`:
      next = LANE_RECOVERY_PHASE.HEALTHY;
      break;
    case `${LANE_RECOVERY_PHASE.MISSING}:FILLED`:
      next = LANE_RECOVERY_PHASE.LOST;
      reopen = false;
      break;
    case `${LANE_RECOVERY_PHASE.LOST}:WORKERGONE`:
    case `${LANE_RECOVERY_PHASE.MISSING}:WORKERGONE`:
      next = LANE_RECOVERY_PHASE.STRANDED;
      break;
    default:
      break;
  }

  if (next === LANE_RECOVERY_PHASE.LOST || next === LANE_RECOVERY_PHASE.MISSING) {
    reopen = true;
  }
  return {
    state: {
      phase: next,
      watch:
        next !== LANE_RECOVERY_PHASE.HEALTHY || current.watch === true,
    },
    reopen,
  };
}

function normalizeUdp(state) {
  if (typeof state === "string") {
    if (state === UDP_RECOVERY_PHASE.PROVING) {
      return { phase: UDP_RECOVERY_PHASE.PROVING, cleanFrames: 0 };
    }
    if (state === UDP_RECOVERY_PHASE.REOPENING) {
      return { phase: UDP_RECOVERY_PHASE.REOPENING, cleanFrames: 0 };
    }
    return initialUdpRecovery(true);
  }
  return {
    phase: state.phase ?? UDP_RECOVERY_PHASE.RUNNING,
    cleanFrames: Number.isFinite(state.cleanFrames) ? state.cleanFrames : 0,
  };
}
