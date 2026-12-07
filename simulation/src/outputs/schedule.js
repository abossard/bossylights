export const TIME_UNITS_PER_SECOND = 1_320;

export function intervalUnits(rate) {
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new RangeError("Output rate must be positive.");
  }
  const units = TIME_UNITS_PER_SECOND / rate;
  if (!Number.isInteger(units)) {
    throw new RangeError(
      `Rate ${rate} cannot be represented by the 1,320-unit lab clock.`,
    );
  }
  return units;
}

export function outputWake(outputs) {
  const active = outputs.filter(scheduled);
  const timeUnits = active.reduce(
    (next, output) => Math.min(next, nextAt(output)),
    Number.POSITIVE_INFINITY,
  );
  return {
    timeUnits,
    outputIds: active
      .filter((output) => nextAt(output) === timeUnits)
      .map((output) => output.id),
  };
}

export function advanceOutputSchedule(outputs, timeUnits) {
  return outputs.map((output) => {
    if (!scheduled(output) || nextAt(output) !== timeUnits) return output;
    const next = timeUnits + intervalUnits(output.rate);
    return {
      ...output,
      nextAtUnits: next,
      nextAtMs: unitsToMs(next),
    };
  });
}

export function unitsToMs(units) {
  return (units / TIME_UNITS_PER_SECOND) * 1_000;
}

export function msToUnits(milliseconds) {
  return Math.round((milliseconds / 1_000) * TIME_UNITS_PER_SECOND);
}

export const nextOutputWake = outputWake;
export const wakeUnits = outputWake;

function scheduled(output) {
  if (output.enabled === false) return false;
  return !["stopped", "not-found", "missing", "offline"].includes(output.status);
}

function nextAt(output) {
  if (Number.isFinite(output.nextAtUnits)) return output.nextAtUnits;
  if (Number.isFinite(output.nextAtMs)) return msToUnits(output.nextAtMs);
  return 0;
}
