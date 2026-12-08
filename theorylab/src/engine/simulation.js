import { beatAt } from "./clock.js";
import { applyCommand } from "./commands.js";
import { computeFrame } from "./frame.js";
import { replayCommandsDue } from "./recording.js";
import { gatherRoute, outputPackets } from "../outputs/index.js";
import {
  intervalUnits,
  TIME_UNITS_PER_SECOND,
  unitsToMs,
  wakeUnits,
} from "./scheduler.js";

export function stepSimulation(state) {
  const schedules = state.project.outputs.map((output) => {
    const runtime = state.performance.outputStates.find(
      (candidate) => candidate.id === output.id,
    );
    return {
      ...output,
      enabled:
        output.enabled &&
        runtime?.status === "running" &&
        runtime?.cutover?.phase !== "Stopped",
      nextAtUnits:
        runtime?.nextAtUnits ??
        Math.round(
          ((runtime?.nextAtMs ?? state.performance.timeMs) *
            TIME_UNITS_PER_SECOND) /
            1000,
        ),
    };
  });
  const at = wakeUnits(schedules);
  const timeUnits = Number.isFinite(at.timeUnits)
    ? at.timeUnits
    : (state.performance.timeUnits ?? 0) + intervalUnits(60);
  const timeMs = unitsToMs(timeUnits);

  let working = {
    ...state,
    performance: {
      ...state.performance,
      tick: state.performance.tick + 1,
      timeUnits,
      timeMs,
      beat: clockBeat(state.performance, timeUnits),
    },
  };

  working = runDueReplay(working);
  working = runDueScripts(working);
  const frame = computeFrame(working);
  const dueIds = new Set(at.outputIds);
  const sentOutputs = state.project.outputs
    .filter((output) => dueIds.has(output.id))
    .map((output) => {
      const runtime = state.performance.outputStates.find(
        (candidate) => candidate.id === output.id,
      );
      const packets = outputPackets(frame, output, runtime);
      return {
        id: output.id,
        kind: output.kind,
        timeUnits,
        timeMs,
        route: output.route,
        values: routeValues(frame.values, output.route),
        packets: packets.map((packet) => Array.from(packet)),
      };
    });

  const outputStates = state.performance.outputStates.map((runtime) => {
    const output = state.project.outputs.find(
      (candidate) => candidate.id === runtime.id,
    );
    if (!output || !dueIds.has(runtime.id)) return runtime;
    const sent = sentOutputs.find((candidate) => candidate.id === runtime.id);
    const sequences = protocolSequences(output.kind, sent?.packets ?? []);
    const sequence = sequences.at(-1) ?? runtime.sequence;
    return {
      ...runtime,
      nextAtUnits: timeUnits + intervalUnits(output.rate),
      nextAtMs: unitsToMs(timeUnits + intervalUnits(output.rate)),
      sent: runtime.sent + 1,
      sequence,
      sequences: sequences.length > 0 ? sequences : runtime.sequences,
      lastPacket: sent?.packets?.[0] ?? runtime.lastPacket,
      lastPackets: sent?.packets ?? runtime.lastPackets ?? [],
    };
  });

  return {
    ...working,
    frame,
    performance: {
      ...working.performance,
      outputStates,
    },
    trace: {
      tick: working.performance.tick,
      timeMs,
      beat: working.performance.beat,
      sentOutputs,
    },
  };
}

function routeValues(values, route) {
  return Array.from(gatherRoute(values, route));
}

function runDueReplay(state) {
  const due = replayCommandsDue(
    state.performance.replay,
    state.performance.timeMs,
  );
  let next = {
    ...state,
    performance: {
      ...state.performance,
      replay: due.replay,
    },
  };
  for (const command of due.commands) {
    const ranked = [
      "StartLook",
      "StopLook",
      "EndFlash",
      "KeepFlash",
      "Release",
      "HoldChannel",
      "ReleaseChannel",
    ].includes(command.type);
    const replayed = {
      ...command,
      ...(ranked ? { rank: "show" } : {}),
      ...(command.type === "HoldChannel" || command.type === "ReleaseChannel"
        ? { rank: "show", source: "recorded-show" }
        : {}),
    };
    const result = applyCommand(next, replayed, { record: false });
    if (!result.refused) next = result.state;
  }
  return next;
}

function runDueScripts(state) {
  let next = state;
  const active = [];
  for (const play of state.performance.activeScripts) {
    const script = state.project.scripts.find(
      (candidate) => candidate.id === play.scriptId,
    );
    if (!script) continue;
    let cursor = play.cursor;
    while (
      cursor < script.events.length &&
      state.performance.beat - play.startedBeat >= script.events[cursor].atBeat
    ) {
      const result = applyCommand(next, script.events[cursor].command);
      if (!result.refused) next = result.state;
      cursor += 1;
    }
    if (cursor < script.events.length) {
      active.push({ ...play, cursor });
    } else if (script.loop !== false && Number.isFinite(script.lengthBeats)) {
      active.push({
        ...play,
        startedBeat:
          play.startedBeat + script.lengthBeats,
        cursor: 0,
      });
    }
  }
  return {
    ...next,
    performance: {
      ...next.performance,
      plays: next.performance.plays.map((play) =>
        play.state === "waiting" &&
        next.performance.beat >= (play.launchBeat ?? play.startedBeat)
          ? { ...play, state: "playing" }
          : play,
      ),
      activeScripts: active,
    },
  };
}

function protocolSequences(kind, packets) {
  if (kind === "ddp") {
    return packets.length > 0 ? [packets[0][1]] : [];
  }
  if (kind === "artnet" || kind === "art-net") {
    return packets.map((packet) => packet[12]);
  }
  if (kind === "sacn" || kind === "e1.31") {
    return packets.map((packet) => packet[111]);
  }
  return [];
}

function clockBeat(performance, timeUnits) {
  if (["internal", "tap"].includes(performance.clockFeed)) {
    return beatAt(
      unitsToMs(timeUnits + (performance.timecodeOffsetUnits ?? 0)),
      performance.bpm,
    );
  }
  const reading = performance.clockFeeds?.find(
    (feed) => feed.id === performance.clockFeed,
  );
  if (!reading || reading.state === "stopped") {
    return performance.beat;
  }
  const elapsed = Math.max(0, timeUnits - (reading.atUnits ?? 0));
  const pace = reading.state === "slowing" ? 0.5 : 1;
  return (
    reading.beat +
    ((elapsed / TIME_UNITS_PER_SECOND) * reading.bpm * pace) / 60
  );
}
