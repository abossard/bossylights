// Simulated music for the FX scripts: what the desk hears at a beat, in the form that the scripts read. No sound plays and nothing listens.
// Only calculations: the same track and the same beat always give the same values, so a picture can come again.

const part = (x) => x - Math.floor(x), turn = (x) => Math.sin(x * 2 * Math.PI), clamp = (x) => Math.max(0, Math.min(1, x)), mix = (a, b, k) => a + (b - a) * k;
/** What plays in each phase, from 0 to 1. `rise`: the roll of a buildup. */
const PLAYS = {
  Intro: { kick: 0.8, bass: 0.25, lead: 0.15, hats: 0.5, rise: 0 }, Buildup: { kick: 0.6, bass: 0.15, lead: 0.6, hats: 0.6, rise: 1 }, Drop: { kick: 1, bass: 1, lead: 0.8, hats: 1, rise: 0 },
  Breakdown: { kick: 0, bass: 0.2, lead: 0.9, hats: 0.15, rise: 0 }, Outro: { kick: 0.8, bass: 0.3, lead: 0.1, hats: 0.5, rise: 0 },
};
const BANDS = 24, BANKS = [["low", 350], ["mid", 2000], ["full", 15000]], centres = Object.fromEntries(BANKS.map(([name, high]) => [name, Object.freeze(Array.from({ length: BANDS }, (_, i) => Math.round(20 * (high / 20) ** (i / (BANDS - 1)))))]));
/** The notes of the bass and of the lead, in half tones, 1 for each eighth. */
const BASS = [0, 0, 12, 0, 3, 3, 15, 3, 5, 5, 17, 5, 3, 3, 10, 7], LEAD = [12, 15, 19, 24, 22, 19, 15, 19, 17, 20, 24, 27, 24, 20, 19, 15];

/** 1 beat of a track: what plays, how loud, and how far its phase is. Then all kicks and onsets before it, so that no reader loses one. */
function counted(beats) { let kick = 0, onset = 0; return beats.map((b) => { const kicks = b.loud > 0.2 ? (b.kick > 0 ? (b.rise && b.far > 0.5 ? (b.far > 0.75 ? 4 : 2) : 1) : 0) : 0, hits = b.loud > 0.05 ? Math.max(kicks, b.hats > 0.3 ? 2 : 1) : 0, x = { ...b, kicks: b.rise && b.far > 0.94 ? 0 : kicks, hits, kickBefore: kick, onsetBefore: onset }; kick += x.kicks; onset += hits; return x; }); }
/** Music with no end: 8 bars with a full beat, 4 bars of a breakdown and 4 bars of a buildup. */
export const LOOP = (() => { const beats = counted(Array.from({ length: 64 }, (_, i) => { const [label, from, long] = i < 32 ? ["Drop", 0, 32] : i < 48 ? ["Breakdown", 32, 16] : ["Buildup", 48, 16]; return { label, ...PLAYS[label], loud: 1, far: (i - from) / long }; })); return { beats, round: true }; })();
/** The music of a song. `phases`: [{ label, from, to }] in seconds, `loud(from, to)`: how loud the song is there, from 0 to 1, or null. */
export function trackOf(song, phases, loud) {
  const count = Math.ceil((song.length - song.first) / song.period);
  return { beats: counted(Array.from({ length: Math.max(1, count) }, (_, i) => { const at = song.first + i * song.period, p = phases.findLast((x) => x.from <= at + 0.01) ?? phases[0]; return { label: p?.label, ...(PLAYS[p?.label] ?? PLAYS.Drop), loud: loud(at, at + song.period) ?? 1, far: p ? clamp((at - p.from) / (p.to - p.from)) : 0 }; })), round: false };
}

let last = null;
/** What the desk hears: { time, beat, bpm, values } for `draw` of scripts.js. `beat` 0 is the first beat of the track, a multiple of 4 is a bar. `time` in seconds: the clock of the page, or none for the time of the beat. The same call again gives the same object, so all scripts of 1 picture share it. */
export function hear(track, beat, bpm, time = (beat * 60) / bpm) {
  if (last?.track === track && last.now.beat === beat && last.now.bpm === bpm && last.now.time === time) return last.now;
  last = { track, now: { time, beat, bpm, values: valuesAt(track, beat) } }; return last.now;
}
/** The desk with no music: the beat goes on, and the scripts get no sound. */
export const quiet = (beat, bpm, time = (beat * 60) / bpm) => ({ time, beat, bpm, values: null });

function valuesAt({ beats, round }, beat) {
  const n = Math.floor(beat), size = beats.length, at = round ? ((n % size) + size) % size : n, b = beats[Math.max(0, Math.min(size - 1, at))], all = beats[size - 1], loops = round ? Math.max(0, Math.floor(n / size)) : 0, ends = !round && (n < 0 || n >= size), t = beat - n, loud = ends ? 0 : b.loud;
  // A hit is loud at its start and falls: a kick 1 or more times in each beat, a hat between 2 beats, a clap on beats 2 and 4.
  const kicks = ends ? 0 : b.kicks, step = kicks ? part(t * kicks) : 1, kick = kicks ? b.kick * loud * Math.exp(-step * (kicks > 1 ? 3 : 5)) : 0, hits = ends ? 0 : b.hits, since = hits ? part(t * hits) / hits : 1, hat = b.hats * loud * Math.exp(-part(t * 2 + 0.5) * 4) * (0.6 + 0.4 * part(n * 0.618)), clap = b.hats * loud * (n % 2 ? Math.exp(-t * 7) : 0), rise = b.rise * loud * clamp(b.far + t / 32);
  const eighth = Math.floor(beat * 2), note = 55 * 2 ** (BASS[((eighth % 16) + 16) % 16] / 12), tone = 220 * 2 ** (LEAD[((Math.floor(eighth * 1.5) % 16) + 16) % 16] / 12), held = Math.exp(-part(beat * 2) * 1.5), bass = b.bass * loud * (0.35 + 0.65 * held) * (1 - 0.6 * kick), lead = b.lead * loud * (0.45 + 0.55 * held), now = { kick, bass, lead, clap, hat, rise };
  // The mean of the last beats. What is above it is new.
  const mean = { kick: kicks ? b.kick * loud * 0.2 : 0, bass: b.bass * loud * 0.6, lead: b.lead * loud * 0.7, clap: b.hats * loud * 0.07, hat: b.hats * loud * 0.2, rise: rise * 0.9 };
  // How loud 1 frequency is: the kick near 50 Hz, the note of the bass, the lead with 2 tones over it, the clap, the hats, and the noise of a buildup that goes up.
  const near = (hz, at2, wide) => Math.exp(-((Math.log2(hz / at2) / wide) ** 2)), power = (hz, slow, e) => 1.15 * e.kick * near(hz, 52, 0.9) + e.bass * (near(hz, note, 0.45) + 0.5 * near(hz, note * 2, 0.4)) + e.lead * (0.9 * near(hz, tone, 0.4) + 0.6 * near(hz, tone * 2, 0.35) + 0.4 * near(hz, tone * 3, 0.35)) + 0.7 * e.clap * near(hz, 1800, 1) + 0.85 * e.hat * near(hz, 9000, 0.8) + 0.8 * e.rise * near(hz, 300 * 2 ** (b.far * 5), 1.2) + 0.12 * loud * (1 + turn(slow));
  const banks = {}; for (const [k, [name, high]] of BANKS.entries()) { const slow = (i) => beat / (5 + (i % 7)) + i * 0.37 + k, processed = centres[name].map((hz, i) => Math.min(1.2, power(hz, slow(i), now))), novelty = processed.map((v, i) => Math.max(0, v - power(centres[name][i], slow(i), mean))); banks[name] = { count: BANDS, centersHz: centres[name], minHz: 20, maxHz: high, processed, novelty }; }
  const low = clamp(kick), under = clamp(mix(bass, kick, 0.5) + 0.05 * loud), mid = clamp(0.8 * lead + 0.5 * clap + 0.4 * rise), top = clamp(0.8 * hat + 0.4 * clap + 0.6 * rise + 0.1 * lead), powers = { beat: low, bass: under, low: (low + under) / 2, mid, high: top }, rms = loud * (0.05 + 0.3 * Math.max(kick, 0.7 * bass, 0.6 * lead, 0.6 * rise)), db = 20 * Math.log10(Math.max(1e-5, rms));
  const done = (count) => (count ? Math.min(count, Math.floor(t * count) + 1) : 0);
  return {
    gateOpen: loud > 0.03, onsetLevel: hits && since < 0.12 ? 0.9 * Math.max(0.4, loud) : 0, powers, raw: { beat: low * 0.8, bass: under * 0.8, low: powers.low * 0.8, mid: mid * 0.8, high: top * 0.8 }, banks,
    volume: { rawRms: rms, rmsDb: db, peakDb: db + 3, normalized: clamp(1 + db / 100) }, pitch: { hz: lead > 0.1 ? tone : bass > 0.1 ? note : 0, confidence: 0.75 },
    events: { onset: loops * (all.onsetBefore + all.hits) + b.onsetBefore + (n >= size && !round ? b.hits : done(hits)), kick: loops * (all.kickBefore + all.kicks) + b.kickBefore + (n >= size && !round ? b.kicks : done(kicks)) },
  };
}
