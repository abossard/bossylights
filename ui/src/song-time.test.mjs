import assert from "node:assert/strict";
import { test } from "node:test";
import { barAt, startBeat, timeAt } from "./song-time.ts";

/** The start of the bar `bar` as the engine has it: `bar_start` in song_facts.rs. */
const engineStart = ({ grid, bars, length }, bar) => (bar === 0 ? 0 : bar >= bars ? length : Math.round(Math.round((grid.bar_1_ms + bar * 4 * grid.period_ms) * 1e6) / 1e6));
const songOf = (length, bar_1_ms, period_ms, ...cuts) => {
  const song = { length, grid: { bar_1_ms, period_ms }, bars: Math.round((length - bar_1_ms) / (4 * period_ms)) };
  const lines = [0, ...cuts, song.bars];
  return { ...song, pieces: lines.slice(1).map((end_bar, at) => ({ start_bar: lines[at], end_bar, start: engineStart(song, lines[at]), end: engineStart(song, end_bar) })) };
};

// [song, its bars on its beat grid, in 1 piece or cut into pieces]
const songs = [
  ["Your Mind", songOf(305658, 117.279, 468.742)],
  ["Your Mind with phases", songOf(305658, 117.279, 468.742, 16, 48, 80, 145)],
  ["Your Mind with a corrected beat grid", songOf(305658, 1523.506, 468.742, 16, 48)],
  ["Dawn", songOf(267964, 121.542, 487.812, 32)],
  ["I Never Knew", songOf(299728, 28.345, 480)],
  ["Malfunktion, with bar 1 before the file", songOf(253152, -1.179, 468.753, 8)],
  ["The Pull", songOf(306050, 0.59, 461.542)],
  ["Two phases with no beat grid, and a longer bar at the end of each", { length: 31000, grid: undefined, bars: 7, pieces: [{ start_bar: 0, end_bar: 3, start: 0, end: 13500 }, { start_bar: 3, end_bar: 7, start: 13500, end: 31000 }], starts: [0, 4000, 8000, 13500, 17500, 21500, 25500] }],
];

for (const [name, song] of songs)
  test(`timeAt: a jump to a bar is in this bar: ${name}`, () => {
    for (let bar = 0; bar < song.bars; bar++) {
      const ms = timeAt(song, bar);
      assert.equal(ms, song.starts?.[bar] ?? engineStart(song, bar), `the start of bar ${bar + 1}`);
      assert.equal(barAt(song, ms), bar, `the bar at ${ms} ms`);
      if (song.grid && bar > 0) assert.equal(startBeat(song.grid, ms), `${bar + 1}.1`);
      assert.equal(Math.floor(barAt(song, Math.round(timeAt(song, bar + 0.5)))), bar, `the middle of bar ${bar + 1}`);
    }
  });
