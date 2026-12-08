export function createTimeline(initialState, options = {}) {
  return {
    limit: Math.max(2, Math.floor(options.limit ?? 500)),
    cursor: 0,
    snapshots: [
      {
        label: options.label ?? "initial",
        state: structuredClone(initialState),
      },
    ],
    present: structuredClone(initialState),
  };
}

export function commitSnapshot(timeline, state, label = "command") {
  const snapshots = [
    ...timeline.snapshots.slice(0, timeline.cursor + 1),
    {
      label,
      state: structuredClone(state),
    },
  ];
  const limited = snapshots.slice(-timeline.limit);
  const next = structuredClone(state);
  return {
    ...timeline,
    snapshots: limited,
    cursor: limited.length - 1,
    present: next,
  };
}

export function travelTo(timeline, cursor) {
  const nextCursor = Math.max(
    0,
    Math.min(timeline.snapshots.length - 1, Math.floor(cursor)),
  );
  return {
    ...timeline,
    cursor: nextCursor,
    present: structuredClone(timeline.snapshots[nextCursor].state),
  };
}
