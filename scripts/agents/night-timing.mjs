function summarize(rows) {
  const passes = rows.filter(({ status }) => status === "pass");
  const samples = passes.flatMap(({ timing }) => timing?.latencyMs != null ? [timing] : [])
    .sort((a, b) => a.latencyMs - b.latencyMs);
  const percentile = (p) => samples[Math.ceil(samples.length * p) - 1]?.latencyMs ?? null;
  const oldFrames = {};
  for (const sample of samples) oldFrames[sample.oldFrames] = (oldFrames[sample.oldFrames] ?? 0) + 1;
  return {
    count: samples.length, ambiguous: passes.filter((row) => row.timingAmbiguous).length,
    p50: percentile(0.5), p95: percentile(0.95), max: percentile(1), oldFrames,
  };
}

/** Keep mouse and touch distributions separate, even when one width yielded no timed samples. */
export function timingByWidth(rows, widths) {
  return Object.fromEntries(widths.map((width) => [width, summarize(rows.filter((row) => row.width === width))]));
}
