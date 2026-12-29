// A song: its bars, its phases, its cues, and what plays at each time. Only calculations: data in, data out. Each time is in seconds from the start of the song.
import SONGS from "./songs.json";

export { SONGS };
export const LABELS = ["Intro", "Buildup", "Drop", "Breakdown", "Outro"], WHOLE = "Whole song";
const same = (a, b) => Math.abs(a - b) < 0.02, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const barLong = (song) => song.period * 4;
/** The start of a bar. Bar 1 is the first full bar. */
export const timeOf = (song, bar) => song.first + (bar - 1) * barLong(song);
export const barOf = (song, t) => (t - song.first) / barLong(song) + 1;
/** The nearest bar, or with `beats` 1 the nearest beat. */
export const snap = (song, t, beats = 4) => { const one = song.period * beats; return clamp(song.first + Math.round((t - song.first) / one) * one, 0, song.length); };
export const clockOf = (t, fine) => { const all = fine ? Math.floor(t * 10 + 0.01) / 10 : Math.floor(t + 0.01), rest = all % 60; return `${Math.floor(all / 60)}:${fine ? rest.toFixed(1).padStart(4, "0") : `${rest}`.padStart(2, "0")}`; };
/** The bar and the beat: 41.1. Before bar 1 it is 0.x. */
export const placeOf = (song, t) => { const beat = Math.floor((t - song.first) / song.period + 0.1); return `${Math.floor(beat / 4) + 1}.${(((beat % 4) + 4) % 4) + 1}`; };
/** A length in bars, in words. */
export const barsOf = (song, seconds) => { const n = Math.round((seconds / barLong(song)) * 4) / 4; return `${n} ${n === 1 ? "bar" : "bars"}`; };
/** The time of a text: "41", "41.3" or "1:16". */
export function readPlace(song, text) {
  const clock = text.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/), bar = text.match(/^(\d+)(?:\.([1-4]))?$/), t = clock ? Number(clock[1]) * 60 + Number(clock[2]) : bar ? timeOf(song, Number(bar[1])) + (Number(bar[2] ?? 1) - 1) * song.period : null;
  return t !== null && t > -0.01 && t < song.length ? Math.max(0, t) : null;
}

// ---- phases: a list of [start, label]
/** The phases with their end and their name: Drop 2 is the second Drop. */
export const phasesOf = (song, list = song.phases) => list.map(([from, label], i) => { const of = list.filter(([, l]) => l === label).length, n = list.slice(0, i + 1).filter(([, l]) => l === label).length; return { i, label, name: of > 1 ? `${label} ${n}` : label, from, to: list[i + 1]?.[0] ?? song.length }; });
export const phaseAt = (phases, t) => phases.findLast((p) => p.from <= t + 0.01) ?? phases[0];
/** Where the start of phase `i` goes for a hand at `t`: on a bar, and each phase keeps 1 bar. */
export const borderAt = (song, list, i, t) => { const low = Math.ceil(barOf(song, list[i - 1][0]) + 0.98), high = Math.floor(barOf(song, list[i + 1]?.[0] ?? song.length) - 0.98); return timeOf(song, clamp(Math.round(barOf(song, t)), low, high)); };
export const withBorder = (list, i, t) => list.map((p, n) => (n === i ? [t, p[1]] : p));
export const withLabel = (list, i, label) => list.map((p, n) => (n === i ? [p[0], label] : p));
/** A phase ends at `t` and a new one with the same label starts. */
export function split(song, list, t) { const at = snap(song, t), i = list.findLastIndex(([from]) => from <= at + 0.02), next = list[i + 1]?.[0] ?? song.length; if (same(list[i][0], at) || next - at < barLong(song) * 0.9) return { why: "A phase already starts here" }; return { i: i + 1, list: [...list.slice(0, i + 1), [at, list[i][1]], ...list.slice(i + 1)] }; }
/** The phase before takes its time. For the first phase, it is the next one. */
export const without = (list, i) => (i ? list.filter((_, n) => n !== i) : list.slice(1).map((p, n) => (n ? p : [0, p[1]])));

// ---- cues: { id, stack, at, to, fade }
/** The cues after a border went from `was` to `now`. A cue that starts there goes with it, and keeps its length or its end on another border. A cue that ends there gets the new end. */
export function follow(song, cues, was, now, borders) {
  const least = song.period; return cues.map((c) => {
    if (same(c.at, was)) { const to = borders.some((b) => same(b, c.to)) ? c.to : Math.min(song.length, c.to + now - was); return to - now < least ? c : { ...c, at: now, to }; }
    return same(c.to, was) && now - c.at >= least ? { ...c, to: now } : c;
  });
}
/** The place of a new cue for a hand at `t`: from the nearest bar to the end of the phase there, or `most` bars. Or why it cannot be there. */
export function placeCue(song, phases, cues, stack, t, most = Infinity) {
  let at = snap(song, t); if (at > song.length - barLong(song)) at = snap(song, song.length - barLong(song) * 1.5); const to = Math.min(phaseAt(phases, at).to, at + most * barLong(song));
  return cues.some((c) => c.stack === stack && !c.off && c.at < to - 0.02 && at < c.to - 0.02) ? { at, to, why: "already plays here" } : { at, to };
}
/** The start of a phase that is no more than `far` seconds from `t`, or undefined. A hand near it means it. */
export const startNear = (phases, t, far) => phases.map((x) => x.from).filter((x) => Math.abs(x - t) <= far).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
/** A cue at another place, inside the song, and not shorter than 1 beat. `part`: the full cue, or its start or its end. */
export function movedCue(song, cue, part, by, beats = 4) {
  const least = song.period; if (part === "start") return { at: clamp(snap(song, cue.at + by, beats), 0, cue.to - least) }; if (part === "end") return { to: clamp(snap(song, cue.to + by, beats), cue.at + least, song.length) };
  const at = clamp(snap(song, cue.at + by, beats), 0, song.length - (cue.to - cue.at)); return { at, to: at + cue.to - cue.at };
}
/** Cues that play at the same time go on lines of their own: [[cue, line]] and the number of lines. */
export function lines(cues) { const ends = [], list = [...cues].sort((a, b) => a.at - b.at || a.id - b.id).map((c) => { let n = ends.findIndex((end) => end <= c.at + 0.02); if (n < 0) n = ends.length; ends[n] = c.to; return [c, n]; }); return { list, count: Math.max(1, ends.length) }; }

// ---- what plays
/** The cue stacks at `t`, the highest first: the cues, then those of the phase, then those of the whole song. `of` gives the cue stacks of a label. A cue with `off` stops what gave this light before it. */
export function playsAt(phases, of, cues, t) {
  const p = phaseAt(phases, t), row = (label, from, i) => [...of(label)].reverse().map((stack) => ({ key: `${label} ${i} ${stack}`, stack, from, fade: null }));
  const now = cues.filter((c) => c.at <= t + 0.005 && t < c.to - 0.005), offs = now.filter((c) => c.off), all = [...cues.filter((c) => !c.off && c.at <= t + 0.005 && t < c.to - 0.005).sort((a, b) => b.at - a.at || b.id - a.id).map((c) => ({ key: `cue ${c.id}`, stack: c.stack, from: c.at, fade: c.fade })), ...(p ? row(p.label, p.from, p.i) : []), ...row(WHOLE, 0, 0)];
  return all.filter((x, i) => all.findIndex((y) => y.stack === x.stack) === i && !offs.some((o) => o.stack === x.stack && x.from < o.at + 0.005));
}
/** Which cue of a cue stack plays this long after its start, and how long already, or null when it ended. `long` gives the seconds of a wait time. */
export function stepAt(stack, since, long) {
  const waits = stack.cues.map((c) => (c.time ? Math.max(0.05, long(stack, c.time)) : Infinity)), round = waits.reduce((a, b) => a + b, 0); if (stack.order === "One time" && since >= round) return null; let rest = Number.isFinite(round) ? since % round : since, cue = 0;
  while (rest >= waits[cue]) { rest -= waits[cue]; cue = (cue + 1) % waits.length; } return { cue, rest };
}

// ---- the part of the song that shows: [from, to]
export const slid = ([a, b], by, length) => { const to = clamp(by, -a, length - b); return [a + to, b + to]; };
/** `by` 2 shows a half of the time, and the time under the pointer stays there. 2 bars always show. */
export function zoomed(song, [a, b], by, at) { const wide = clamp((b - a) / by, barLong(song) * 2, song.length), from = clamp(at - ((at - a) / (b - a)) * wide, 0, song.length - wide); return [from, from + wide]; }
/** How many bars are between 2 numbers of the ruler. */
export const barStep = (song, wide, most) => [1, 2, 4, 8, 16, 32, 64].find((n) => wide / (barLong(song) * n) <= most) ?? 128;
const SIGNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", RATE = 20;
/** How loud the song is between 2 times, from 0 to 1: from the waveform, else from the energy of the bar. `null`: the analysis has no value here. */
export function loud(song, from, to) {
  if (song.wave) { let most = 0; for (let i = Math.floor(from * RATE); i <= Math.max(Math.floor(from * RATE), Math.ceil(to * RATE) - 1); i++) most = Math.max(most, SIGNS.indexOf(song.wave[i] ?? "A")); return most / 63; }
  const sign = song.energy[Math.floor(barOf(song, from) + 0.001) - 1]; return sign === undefined || sign === "." ? null : SIGNS.indexOf(sign) / 63;
}
/** The songs that have each word of the text in the title, the artist, the version or a label. */
export const found = (text, list) => { const words = text.toLowerCase().split(/\s+/).filter(Boolean); return list.filter((x) => words.every((w) => `${x.title} ${x.artist} ${x.version} ${Math.round(x.bpm)}`.toLowerCase().includes(w))); };

/** A song from the name of its file, "Artist - Title.mp3". The mockup reads only the name, so the tempo, the phases and the energy are simulated. */
export function songOf(file) {
  const [, a, b] = file.replace(/\.\w+$/, "").replace(/_/g, " ").match(/^(?:\d+[\s.-]+)?(?:(.+?)\s+-\s+)?(.+)$/) ?? [, "", file], seed = [...file].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7), bpm = 120 + (seed % 10), period = 60 / bpm, first = 0.2, form = [["Intro", 16 + 16 * (seed % 2), "k"], ["Buildup", 8, "r"], ["Drop", 32, "9"], ["Breakdown", 16 + 8 * (seed % 3), "e"], ["Buildup", 8, "s"], ["Drop", 32, "+"], ["Outro", 16, "j"]];
  let bar = 0; const phases = [], energy = form.map(([label, bars, sign]) => { phases.push([bar ? first + bar * period * 4 : 0, label]); bar += bars; return Array.from({ length: bars }, (_, i) => SIGNS[Math.max(4, Math.min(63, SIGNS.indexOf(sign) + (label === "Buildup" ? i * 2 : ((seed >> (i % 7)) % 5) - 2)))]).join(""); }).join("");
  return { id: `file/${file}`, title: b.trim(), artist: a?.trim() || "Unknown artist", version: "", bpm, period, first, length: first + bar * period * 4, phases, energy, simulated: true };
}

// ---- the light that a song has before he changes it
const IDEAS = { Intro: ["Blue", "Wave"], Buildup: ["Violet", "Chase"], Drop: ["Colour chase", "Circle", "Haze"], Breakdown: ["Cyan", "Line"], Outro: ["Blue", "Sparkle"] };
/** For each label the cue stacks of a filled page. */
export const ideasOf = (stacks) => Object.fromEntries(LABELS.map((l) => [l, IDEAS[l].map((name) => stacks.find((x) => x.name === name)?.id).filter(Boolean)]));
/** The songs of the example: cue stacks in each phase of all songs, and 3 cues in the first song. */
export function exampleOf(stacks) {
  const x = SONGS[0], all = phasesOf(x), bar = barLong(x), id = (name) => stacks.find((y) => y.name === name)?.id; let n = -1; const cue = (name, at, to, fade = 0) => ({ id: n--, stack: id(name), at, to, fade });
  return { all: ideasOf(stacks), by: { [x.id]: { cues: [cue("Sparkle", all[1].to - bar * 4, all[1].to), cue("Rainbow", all[2].from + bar * 16, all[2].to, 1), cue("White", all[4].to - bar * 2, all[4].to, 2)].filter((c) => c.stack) } } };
}
