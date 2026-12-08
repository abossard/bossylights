import { toBytes } from "./common.js";

export const CHANNEL_COUNT = 1_024 * 512;
export const MAX_ROUTE_SPANS = 1_024;
export const MAX_ROUTE_CHANNELS = 65_536;

export function normalizeRoute(route) {
  const spans = Array.isArray(route)
    ? route
    : Array.isArray(route?.spans)
      ? route.spans
      : route == null
        ? []
        : [route];

  if (spans.length > MAX_ROUTE_SPANS) {
    throw new RangeError(`A route may have at most 1,024 spans.`);
  }

  const normalized = spans.map(normalizeSpan);
  const total = normalized.reduce((sum, span) => sum + span.length, 0);
  if (total > MAX_ROUTE_CHANNELS) {
    throw new RangeError(`A route may carry at most 65,536 channels.`);
  }
  return normalized;
}

export function routeLength(route) {
  return normalizeRoute(route).reduce((sum, span) => sum + span.length, 0);
}

export function gatherRoute(values, route) {
  const spans = normalizeRoute(route);
  const length = spans.reduce((sum, span) => sum + span.length, 0);
  const gathered = new Uint8Array(length);
  let cursor = 0;
  const source =
    values != null &&
    typeof values === "object" &&
    !Array.isArray(values) &&
    !ArrayBuffer.isView(values) &&
    Object.hasOwn(values, "values")
      ? values.values
      : values;

  for (const span of spans) {
    for (let offset = 0; offset < span.length; offset += 1) {
      gathered[cursor] = readChannel(source, span.start + offset);
      cursor += 1;
    }
  }
  return gathered;
}

export const assembleRoute = gatherRoute;
export const gather = gatherRoute;

function normalizeSpan(span) {
  if (span == null || typeof span !== "object") {
    throw new TypeError("Each route span must be an object.");
  }

  let start = span.start ?? span.at;
  let length = span.length ?? span.len ?? span.count;
  if (start === undefined && span.universe !== undefined) {
    const universe = integer(span.universe, "universe", 1, 1_024);
    const address = integer(span.address ?? 1, "address", 1, 512);
    start = (universe - 1) * 512 + (address - 1);
  }
  start = integer(start, "route start", 0, CHANNEL_COUNT - 1);
  length = integer(length, "route length", 0, MAX_ROUTE_CHANNELS);
  if (start + length > CHANNEL_COUNT) {
    throw new RangeError("Route span extends past channel 524,287.");
  }
  return { start, length };
}

function readChannel(values, channel) {
  let value;
  if (values instanceof Map) {
    value = values.get(channel);
  } else {
    value = values?.[channel];
  }
  if (value === undefined || value === null) return 0;
  return toBytes([value], `channel ${channel}`)[0];
}

function integer(value, label, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(
      `${label} must be an integer from ${numberText(minimum)} to ${numberText(maximum)}.`,
    );
  }
  return value;
}

function numberText(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
