// The reader of a recording of the real VirtualDJ over OS2L (VDJ-BEATS): `e2e/recordings/virtualdj-os2l.tsv`.
// Each line of the file has the time in ms since 1970, a tab, and the bytes that VirtualDJ sent at that time, as a JSON string. The bytes hold one JSON event on each line.
import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";

/** The recording of VirtualDJ in the repository: 164 beats, a change of track, and a change from 126 to 135.84 beats a minute. */
export const VIRTUALDJ_RECORDING = "e2e/recordings/virtualdj-os2l.tsv";

/**
 * The recordings of the real VirtualDJ with 2 loaded decks, in which deck 1 plays its song from 30 s (SONG-FOLLOW):
 * `play` goes on for 20 s, `tempo-change` has 5 changes of the pitch, and `beat-jump` has 5 jumps. `late-reports` has 2 breaks of the link, and all late reports come at the end of each break.
 * In `sync` deck 2 is the master, and the DJ presses Sync on deck 1 two times while it plays. At the second press VirtualDJ plays deck 1 at half speed for 0.5 s and does not change its pitch.
 * `eject` has an eject that sends an empty path, the same song again, and a last eject that sends no path (VDJ-DECKS).
 * `loop-in-out` has 2 loops of 1 bar, `reverse` plays 3 s back and then forward, and `scratch` has 2 times a touch of the jog wheel with movements.
 * In `same-song-2-decks` both decks play the same song, and deck 2 becomes the master deck. `lost-link` has 2 breaks of the link, with a new connection after each, and 1 jump.
 * In `crossfader` both decks play a song of their own, and the crossfader goes from 0 over 0.25, 0.5 and 0.75 to 1, and back to 0 (DECK-SHOWS).
 */
export type DeckRecording = "crossfader" | "play" | "tempo-change" | "sync" | "late-reports" | "beat-jump" | "eject" | "loop-in-out" | "reverse" | "scratch" | "same-song-2-decks" | "lost-link";
export const recordingOf = (name: DeckRecording) => `e2e/recordings/${name}.tsv`;

/**
 * One beat of the recording: the line of the file, the time in ms since 1970, and the fields of the beat: its tempo `bpm` in beats a minute, its place `pos` in the song,
 * and `change`, which VirtualDJ sets on the first beat after a change of track or of tempo.
 */
export type RecordedBeat = { line: number; time: number; bpm: number | null; pos: number; change: boolean };

/** One tempo of the song: the `get_bpm` value of the master deck (`masterdeck` on), at the line where the master deck or its value changes. */
export type RecordedTempo = { line: number; time: number; deck: string; bpm: number };

/** The beats and the tempos of the song in the recording `file`, in the order of the file. The tempos come from the `subscribed` events. */
export function readRecording(file = VIRTUALDJ_RECORDING): { beats: RecordedBeat[]; tempos: RecordedTempo[] } {
  const beats: RecordedBeat[] = [];
  const tempos: RecordedTempo[] = [];
  const bpmOf = new Map<string, number>();
  let master: string | undefined;
  for (const [index, row] of readFileSync(file, "utf8").trimEnd().split("\n").entries()) {
    const [stamp, bytes] = row.split("\t");
    const line = index + 1;
    const time = Number(stamp);
    for (const text of (JSON.parse(bytes) as string).trim().split("\n")) {
      const event = JSON.parse(text);
      if (event.evt === "beat") beats.push({ line, time, bpm: event.bpm ?? null, pos: event.pos, change: event.change === true });
      if (event.evt !== "subscribed") continue;
      const field = /^deck (\d+) (get_bpm|masterdeck)$/.exec(event.trigger);
      if (field === null) continue;
      const [, deck, name] = field;
      if (name === "get_bpm") bpmOf.set(deck, event.value);
      else if (event.value === "on") master = deck;
      else if (master === deck) master = undefined;
    }
    const tempo = master === undefined ? undefined : bpmOf.get(master);
    const last = tempos.at(-1);
    if (master !== undefined && tempo !== undefined && (master !== last?.deck || tempo !== last.bpm)) tempos.push({ line, time, deck: master, bpm: tempo });
  }
  return { beats, tempos };
}

/** One line of the recording: its number, the time in ms since 1970, and the bytes that VirtualDJ sent at that time, as text. */
export type RecordedBytes = { line: number; time: number; bytes: string };

/** The bytes of each line of the recording in `file`, in the order of the file (VDJ-OS2L-LINK). */
export function readBytes(file = VIRTUALDJ_RECORDING): RecordedBytes[] {
  return readFileSync(file, "utf8")
    .trimEnd()
    .split("\n")
    .map((row, index) => {
      const [stamp, bytes] = row.split("\t");
      return { line: index + 1, time: Number(stamp), bytes: JSON.parse(bytes) as string };
    });
}

/**
 * The lines of a recording with the song files of the test (VDJ-DECKS): each `get_filepath` report of the deck N with a path gets `paths[N]`, so the desk opens no file
 * that the recording names. An empty path, as an eject sends it, stays.
 */
export const withPaths = (lines: RecordedBytes[], paths: Record<string, string>): RecordedBytes[] =>
  lines.map((line) => ({
    ...line,
    bytes: line.bytes.replace(/("trigger":"deck (\d+) get_filepath","value":)"(?:[^"\\]|\\.)+"/g, (_, field: string, deck: string) => {
      if (!(deck in paths)) throw new Error(`line ${line.line} has a path of deck ${deck}, and the test has no file for it`);
      return field + JSON.stringify(paths[deck]);
    }),
  }));

/** The times in ms since 1970 at which the link of VirtualDJ closed, from the commands of a recording (SONG-LINK-LOST). */
export const linkClosesOf = (name: "lost-link") =>
  readFileSync(`e2e/recordings/${name}.commands.tsv`, "utf8")
    .split("\n")
    .filter((row) => row.includes("\tlink: closed"))
    .map((row) => Number(row.split("\t")[0]));

/** A song time that a deck reports: the line of the recording, the time of the line, the song time in ms, and `started`: the deck plays at this line, or it played before. */
export type SongTime = { line: number; time: number; ms: number; started: boolean };

/** Each song time that the deck `deck` reports in `lines`, in their order (SONG-FOLLOW). One line can have more than one. */
export function songTimesOf(lines: RecordedBytes[], deck = 1): SongTime[] {
  const start = lines.findIndex(({ bytes }) => bytes.includes(`"trigger":"deck ${deck} play","value":"on"`));
  return lines.flatMap(({ line, time, bytes }, at) =>
    [...bytes.matchAll(new RegExp(`"trigger":"deck ${deck} get_time elapsed absolute","value":(\\d+)`, "g"))].map(([, ms]) => ({ line, time, ms: Number(ms), started: start !== -1 && at >= start })),
  );
}

/** Each value of the crossfader in `lines`, in their order, with the time of its line: 0 is the end of deck 1, and 1 is the end of deck 2 (DECK-SHOWS). */
export const crossfadersOf = (lines: RecordedBytes[]) =>
  lines.flatMap(({ time, bytes }) => [...bytes.matchAll(/"trigger":"crossfader","value":([\d.]+)/g)].map(([, value]) => ({ time, value: Number(value) })));

/** The bytes of the reports `values` of VirtualDJ, one `subscribed` message on each line: each trigger with its value, for example `{ "deck 1 play": "on" }` (VDJ-DECKS). */
export const reports = (values: Record<string, string | number>): string =>
  Object.entries(values)
    .map(([trigger, value]) => JSON.stringify({ evt: "subscribed", trigger, value }))
    .join("\n");

/**
 * Gives the engine the bytes `bytes` of an OS2L connection as VirtualDJ sends them (VDJ-OS2L-LINK): `POST /test/os2l?time=<ms>`, a debug route of virtual time, beside `POST /test/beats`.
 * The body is the bytes as UTF-8 text. `time` is the engine time in ms at which they arrive, with a fraction if it needs one. It is the stamp of each beat in them.
 * The first bytes are the start of the connection, and empty bytes are its end (VDJ-DECKS).
 * The route runs no engine frame. Before each engine frame, of an advance or of a command, the engine gives the bytes up to the engine time of that frame to the decoder of the crate `os2l`, in the order they came.
 */
export async function giveOs2l(engine: string, bytes: string, time: number) {
  const reply = await fetch(`http://${engine}/test/os2l?time=${time}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
  const answer = await reply.text();
  expect(reply.status, `the debug route takes the OS2L bytes at the engine time ${time}: ${answer}`).toBe(200);
}
