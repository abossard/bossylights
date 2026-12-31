// The cues of a song by hand (SONG-CUES): their places on the Timeline, and where the hand takes one and puts it. Only calculations.
import type { Command } from "./engine-api";

/** An edit of the cues of the open song. A cue has its number in the list of the song. */
export type SongCueEdit = Extract<Command, { EditSongCues: unknown }>["EditSongCues"]["edit"];
/** The time of a cue, in ms from the start of the song. */
type Time = { start: number; end: number };
/** What the hand takes hold of: the full cue, or one of its ends. */
type Part = "all" | "start" | "end";

/** The place of a cue after its part `part` went `by` ms from the place `was`, in a song of `length` ms. `snap` gives the time that the part goes to, and the cue keeps `least` ms. The full cue keeps its length. */
export function cueMoved(was: Time, part: Part, by: number, { snap, least }: { snap: (ms: number) => number; least: number }, length: number): Time {
  if (part === "end") return { start: was.start, end: Math.max(was.start + least, snap(was.end + by)) };
  const last = part === "all" ? length - least : was.end - least;
  const start = Math.round(Math.max(0, Math.min(last, snap(was.start + by))));
  return { start, end: part === "all" ? start + was.end - was.start : was.end };
}
