const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

export function normalizeBpm(value) {
  const bpm = Number(value);
  if (!Number.isFinite(bpm)) return 120;
  return Math.max(20, Math.min(300, bpm));
}

export function beatAt(timeMs, bpm, beatAtZero = 0) {
  return beatAtZero + (timeMs / MINUTE_MS) * normalizeBpm(bpm);
}

export function frameTimecode(timeMs, framesPerSecond = 30) {
  const fps = positiveInteger(framesPerSecond, 30);
  const totalFrames = Math.floor(Math.max(0, timeMs) * fps / SECOND_MS);
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  return [hours, minutes, seconds, frames].map(padTimecodePart).join(":");
}

export function msFromTimecode(value, framesPerSecond = 30) {
  const match =
    /^(\d{2}):([0-5]\d):([0-5]\d):(\d{2})$/.exec(String(value));
  if (!match) return null;
  const fps = positiveInteger(framesPerSecond, 30);
  const [, hours, minutes, seconds, frames] = match.map(Number);
  if (frames >= fps) return null;
  return (
    hours * HOUR_MS +
    minutes * MINUTE_MS +
    seconds * SECOND_MS +
    (frames / fps) * SECOND_MS
  );
}

export function tempoFromTap(timesMs) {
  if (timesMs.length < 2) return null;
  const intervals = timesMs
    .slice(1)
    .map((time, index) => time - timesMs[index])
    .filter((time) => time >= 200 && time <= 3_000)
    .sort((a, b) => a - b);
  if (intervals.length === 0) return null;
  const middle = Math.floor(intervals.length / 2);
  const interval =
    intervals.length % 2 === 0
      ? (intervals[middle - 1] + intervals[middle]) / 2
      : intervals[middle];
  return normalizeBpm(MINUTE_MS / interval);
}

function positiveInteger(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function padTimecodePart(value) {
  return String(value).padStart(2, "0");
}
