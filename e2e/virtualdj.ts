// The reader of a recording of the real VirtualDJ over OS2L (VDJ-BEATS): `e2e/recordings/virtualdj-os2l.tsv`.
// Each line of the file has the time in ms since 1970, a tab, and the bytes that VirtualDJ sent at that time, as a JSON string. The bytes hold one JSON event on each line.
import { readFileSync } from "node:fs";

/** The recording of VirtualDJ in the repository: 164 beats, a change of track, and a change from 126 to 135.84 beats a minute. */
export const VIRTUALDJ_RECORDING = "e2e/recordings/virtualdj-os2l.tsv";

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
