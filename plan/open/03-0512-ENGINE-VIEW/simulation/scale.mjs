// What does a projection cost with 100 fixtures and 1000 cues? Two ways over the same faults:
// "readings": the way of the simulation, each part has a value for each 0.1 s, and each question reads all of them.
// "records": a part writes only when it works, and a question reads only the records since the last question.
const SECONDS = 120, FRAME = 44;
function night({ fixtures, cues, running }) { // the records of one night: only what runs writes
  const parts = 14 + fixtures + cues, rec = [];
  for (let f = 0; f < SECONDS * FRAME; f++) {
    for (let p = 0; p < 14; p++) rec.push([f, p, (f * 7 + p) % 100 < 2 ? 40 : 1]); // engine, inputs, outputs
    for (let c = 0; c < running; c++) rec.push([f, 14 + fixtures + c, 1]);
    if (f % 11 === 0) rec.push([f, 14 + (f % fixtures), 1]); // a fixture writes when its control or its state changes
  }
  return { parts, rec };
}
function readings({ parts, rec }) {
  const slots = Array.from({ length: parts }, () => new Float32Array(SECONDS * 10).fill(NaN)); for (const [f, p, v] of rec) { const b = Math.floor(f / FRAME * 10); if (!(slots[p][b] >= v)) slots[p][b] = v; }
  return () => { let found = 0, read = 0; for (let rule = 0; rule < 3; rule++) for (const s of slots) { let run = 0; for (let b = 0; b < s.length; b++) { read++; if (s[b] > 4) run++; else { if (run > 1) found++; run = 0; } } } return { found, read }; };
}
function records({ parts, rec }) {
  const flat = new Float64Array(rec.length * 3); rec.forEach((r, i) => flat.set(r, i * 3));
  const run = new Uint32Array(parts), usual = new Float32Array(parts).fill(1); let at = 0, found = 0;
  return (upTo) => { let read = 0; for (; at < upTo; at++) { read++; const p = flat[at * 3 + 1], v = flat[at * 3 + 2]; if (v > 4 * usual[p]) run[p]++; else { if (run[p] > 1) found++; run[p] = 0; usual[p] += (v - usual[p]) * 0.01; } } return { found, read }; };
}
const time = (f, n = 15) => { const t = []; for (let i = 0; i < n; i++) { const s = performance.now(); f(i); t.push(performance.now() - s); } return t.sort((a, b) => a - b)[n >> 1]; };
for (const size of [{ fixtures: 6, cues: 5, running: 4 }, { fixtures: 100, cues: 1000, running: 4 }, { fixtures: 100, cues: 1000, running: 20 }, { fixtures: 1000, cues: 10000, running: 20 }]) {
  const n = night(size), a = readings(n), b = records(n), step = Math.floor(n.rec.length / (SECONDS * 4)); b(n.rec.length - 16 * step); let upTo = n.rec.length - 16 * step;
  const A = time(() => a()), B = time(() => b(upTo += step));
  console.log(`${size.fixtures} fixtures, ${size.cues} cues, ${size.running} run: ${Math.round(n.rec.length / SECONDS)} records each second | readings: ${a().read} values, ${A.toFixed(2)} ms | records: ${step} values, ${B.toFixed(3)} ms`);
}
