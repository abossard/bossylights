export function beginRecording(startedAtMs) {
  return {
    enabled: true,
    startedAtMs,
    commands: [],
  };
}

export function recordCommand(recording, timeMs, command) {
  if (!recording.enabled) return recording;
  const entry = {
    atMs: Math.max(0, timeMs - recording.startedAtMs),
    timeMs,
    command,
  };
  return {
    ...recording,
    commands: [...recording.commands, entry],
  };
}

export function endRecording(recording) {
  return { ...recording, enabled: false };
}

export function startReplay(recording, startedAtMs) {
  return {
    active: recording.commands.length > 0,
    startedAtMs,
    cursor: 0,
    commands: recording.commands.map((entry) => ({
      ...entry,
      command: structuredClone(entry.command),
    })),
  };
}

export function replayCommandsDue(replay, timeMs) {
  if (!replay.active) return { replay, commands: [] };
  const commands = [];
  let cursor = replay.cursor;
  while (
    cursor < replay.commands.length &&
    replay.startedAtMs + replay.commands[cursor].atMs <= timeMs
  ) {
    commands.push(structuredClone(replay.commands[cursor].command));
    cursor += 1;
  }
  return {
    replay: {
      ...replay,
      cursor,
      active: cursor < replay.commands.length,
    },
    commands,
  };
}
