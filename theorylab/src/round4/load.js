// How long the parts of this page take, measured while they run. Each part reports its own time, and nothing here changes what a part does.
const KEEP = 240, parts = new Map();
/** Runs `run` and keeps its time under this name. */
export function spend(name, run) {
  const from = performance.now(), got = run(), p = parts.get(name) ?? parts.set(name, { n: 0, long: new Float32Array(KEEP), at: new Float64Array(KEEP) }).get(name), i = p.n++ % KEEP; p.long[i] = performance.now() - from; p.at[i] = from; return got;
}
/** The part of the time, from 0 to 1, that all of them take. More than 0.75 is too slow: then pictures come late. */
export const burden = () => loadNow().reduce((t, x) => t + (x.median * x.runs) / 1000, 0);
/** The parts that ran in the last second: { name, median, most: the 95th percentile, worst, runs: in 1 second }. The times are in ms. */
export const loadNow = () => { const now = performance.now(); return [...parts].map(([name, p]) => { const n = Math.min(p.n, KEEP), all = [...p.long.slice(0, n)].sort((a, b) => a - b), at = (k) => all[Math.min(n - 1, Math.floor(n * k))]; return { name, median: at(0.5), most: at(0.95), worst: all[n - 1], runs: [...p.at.slice(0, n)].filter((t) => now - t < 1000).length }; }).filter((x) => x.runs); };
