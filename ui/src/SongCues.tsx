import type { SongCues } from "./picture";
import type { Placed } from "./time-scale";

/** The cues of the show of a song on the Timeline, in the order of their song time. Each one holds until the next cue or the end of the song of `length` ms. */
export const cuePlaces = (cues: SongCues["cues"], length: number): Placed[] =>
  cues.map((cue, at) => ({ key: `cue ${at}`, name: cue.note ? `Cue ${at + 1}: ${cue.note}` : `Cue ${at + 1}`, start: cue.time, end: cues[at + 1]?.time ?? length, colour: "paper", facts: [] }));
