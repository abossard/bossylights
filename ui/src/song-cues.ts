// The cues of a song by hand (SONG-CUES): their places on the Timeline, and where the hand takes one and puts it. Only calculations.
import type { Command, Reply } from "./engine-api";

export type Cues = Extract<Reply, { Picture: unknown }>["Picture"]["song_cues"][number]["cues"];
/** An edit of the cues of the open song. A cue has its number in the list of the song. */
export type SongCueEdit = Extract<Command, { EditSongCues: unknown }>["EditSongCues"]["edit"];
/** The time of a cue, in ms from the start of the song. */
type Time = { start: number; end: number };
/** Where the hand puts the cue `cue`, in ms from the start of the song. */
export type CuePlace = Time & { cue: number };
/** What the hand takes hold of: the full cue, or one of its ends. */
type Part = "all" | "start" | "end";

export const cueKey = (cue: number): string => `cue ${cue}`;

/**
 * The cues of the show of a song on the Timeline of a song of `length` ms, in the order of their song time. A cue shows the cue stack that it plays, with its name from `nameOf`, else its note.
 * A cue with no length and its own values holds until the next such cue or the end of the song, and a cue with no length that plays a cue stack holds to the end of the song.
 */
export const cuePlaces = (cues: Cues, length: number, nameOf: (stack: number) => string) =>
  cues.map((cue, at) => {
    const name = cue.stack === null ? cue.note : nameOf(cue.stack);
    const next = cue.stack === null ? cues.slice(at + 1).find((each) => each.stack === null && each.length === null) : undefined;
    return {
      key: cueKey(cue.cue),
      name: name ? `Cue ${at + 1}: ${name}` : `Cue ${at + 1}`,
      start: cue.time,
      end: cue.length === null ? (next?.time ?? length) : cue.time + cue.length,
      colour: "paper" as const,
      facts: [
        ...(cue.phase ? [["Phase", `${cue.phase.label} ${cue.phase.number}`] as [string, string]] : []),
        ...(cue.pinned ? [["Pin", "On"] as [string, string]] : []),
      ],
    };
  });

/** `cues` with the cue that the hand puts at `held`, in the order of their song time. The engine says to which phase it goes, so until then it has none. */
export const withHeld = (cues: Cues, held: CuePlace | undefined): Cues =>
  held ? cues.map((each) => (each.cue === held.cue ? { ...each, time: held.start, length: held.end - held.start, phase: null } : each)).sort((a, b) => a.time - b.time) : cues;

/** How far from an end of a cue the hand can be, in px. */
const REACH = 8;

/** What is at `x`, `y` in a row that is `height` px high and has the cues `places`, each on its line of the `count` lines `lines`. `xOf` gives the place of a time: the number of the cue in `places`, and the part of it. */
export function cueGrip(places: Time[], lines: number[], count: number, xOf: (ms: number) => number, { x, y, height }: { x: number; y: number; height: number }): { at: number; part: Part } | undefined {
  const line = Math.min(count - 1, Math.max(0, Math.floor((y * count) / height)));
  const at = places.findIndex(({ start, end }, place) => lines[place] === line && xOf(start) <= x && x < xOf(end));
  if (at < 0) return undefined;
  const [from, to] = [xOf(places[at].start), xOf(places[at].end)];
  const reach = Math.min(REACH, (to - from) / 4);
  return { at, part: x - from < reach ? "start" : to - x < reach ? "end" : "all" };
}

/** The place of a cue after its part `part` went `by` ms from the place `was`, in a song of `length` ms. `snap` gives the time that the part goes to, and the cue keeps `least` ms. The full cue keeps its length. */
export function cueMoved(was: Time, part: Part, by: number, { snap, least }: { snap: (ms: number) => number; least: number }, length: number): Time {
  if (part === "end") return { start: was.start, end: Math.max(was.start + least, snap(was.end + by)) };
  const last = part === "all" ? length - least : was.end - least;
  const start = Math.round(Math.max(0, Math.min(last, snap(was.start + by))));
  return { start, end: part === "all" ? start + was.end - was.start : was.end };
}

/**
 * The selected thing `key` after the cues `before` became `now`: the last new cue when a press of this window made it (`made`), else the same thing. When the cues got other numbers, no cue stays selected.
 */
export function cueAfter(key: string | undefined, before: Cues, now: Cues, made: boolean): string | undefined {
  if (made && now.length > before.length) return cueKey(Math.max(...now.map(({ cue }) => cue)));
  const isCue = before.some((each) => cueKey(each.cue) === key);
  const same = now.length === before.length || before.every((was) => now.some((each) => each.cue === was.cue && each.time === was.time && each.stack === was.stack));
  return isCue && !same ? undefined : key;
}
