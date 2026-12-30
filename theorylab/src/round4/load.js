// How long the parts of this page take, measured while they run. Each part reports its own time, and nothing here changes what a part does.
import { createSignal } from "solid-js";
export const FRAME = 1000 / 60;
const KEEP = 240, parts = new Map();
/** Runs `run` and keeps its time under this name. `script`: an FX script, that runs inside of another part. Each frame that passes while it draws 1 picture is a missed one. */
export function spend(name, run, script) {
  const from = performance.now(), got = run(), p = parts.get(name) ?? parts.set(name, { n: 0, long: new Float32Array(KEEP), at: new Float64Array(KEEP), script }).get(name), i = p.n++ % KEEP; p.long[i] = performance.now() - from; p.at[i] = from; return got;
}
/** The part of the time, from 0 to 1, that all of them take. More than TOO_SLOW is too slow: then pictures come late. */
export const burden = () => loadNow().reduce((t, x) => t + (x.script ? 0 : (x.median * x.runs) / 1000), 0), TOO_SLOW = 0.75;
/** The parts that ran in the last second: { name, script, median, most: the 95th percentile, worst, runs: in 1 second, missed: frames }, from the last 4 seconds. The times are in ms. */
export const loadNow = () => { const now = performance.now(); return [...parts].map(([name, p]) => { const all = [...p.long].filter((_, i) => p.at[i] && now - p.at[i] < 4000).sort((a, b) => a - b), at = (k) => all[Math.min(all.length - 1, Math.floor(all.length * k))]; return { name, script: p.script, median: at(0.5), most: at(0.95), worst: all.at(-1), runs: p.at.filter((t) => t && now - t < 1000).length, missed: all.reduce((t, x) => t + Math.floor(x / FRAME), 0) }; }).filter((x) => x.runs); };
/** What is too slow now, as { name, why, soft }. engine.js looks 1 time in each second. */
export const [slow, setSlow] = createSignal([], { equals: (a, b) => a.map((x) => x.name).join() === b.map((x) => x.name).join() });

let frames = 0, longest = 0;
/** A frame of this page: how long after the last one it came, in ms. */
export const framed = (long) => { frames++; longest = Math.max(longest, long); };
/** The frames since the last call, and the longest one. */
export const framesNow = () => { const got = [frames, longest]; frames = longest = 0; return got; };
