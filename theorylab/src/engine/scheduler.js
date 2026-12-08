const EPSILON_MS = 0.000_001;
export const TIME_UNITS_PER_SECOND = 1_320;

export function nextWakeAt(outputs) {
  return outputs
    .filter((output) => output.enabled)
    .reduce(
      (next, output) => Math.min(next, output.nextAtMs),
      Number.POSITIVE_INFINITY,
    );
}

export function wake(outputs) {
  const timeMs = nextWakeAt(outputs);
  const outputIds = outputs
    .filter(
      (output) =>
        output.enabled &&
        Math.abs(output.nextAtMs - timeMs) <= EPSILON_MS,
    )
    .map((output) => output.id);
  return { timeMs, outputIds };
}

export function intervalMs(rate) {
  return 1000 / rate;
}

export function intervalUnits(rate) {
  const units = TIME_UNITS_PER_SECOND / rate;
  if (!Number.isInteger(units) || units < 1) {
    throw new RangeError(`Rate ${rate} is not represented by the lab clock.`);
  }
  return units;
}

export function nextWakeAtUnits(outputs) {
  return outputs
    .filter((output) => output.enabled)
    .reduce(
      (next, output) => Math.min(next, output.nextAtUnits),
      Number.POSITIVE_INFINITY,
    );
}

export function wakeUnits(outputs) {
  const timeUnits = nextWakeAtUnits(outputs);
  const outputIds = outputs
    .filter(
      (output) =>
        output.enabled && output.nextAtUnits === timeUnits,
    )
    .map((output) => output.id);
  return { timeUnits, outputIds };
}

export function unitsToMs(units) {
  return (units / TIME_UNITS_PER_SECOND) * 1000;
}

export function advanceSchedule(outputs, timeMs) {
  return outputs.map((output) => {
    if (
      !output.enabled ||
      Math.abs(output.nextAtMs - timeMs) > EPSILON_MS
    ) {
      return output;
    }
    return {
      ...output,
      nextAtMs: timeMs + intervalMs(output.rate),
    };
  });
}
