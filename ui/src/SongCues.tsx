import type { SongCues } from "./picture";
import type { Placed } from "./time-scale";

/**
 * The cues of the show of a song on the Timeline of a song of `length` ms, in the order of their song time. A cue shows the look that it plays, with its name from `nameOf`, else its note.
 * A cue with no length and its own values holds until the next such cue or the end of the song, and a cue with no length that plays a look holds to the end of the song.
 */
export const cuePlaces = (cues: SongCues["cues"], length: number, nameOf: (look: number) => string): Placed[] =>
  cues.map((cue, at) => {
    const name = cue.look === null ? cue.note : nameOf(cue.look);
    const next = cue.look === null ? cues.slice(at + 1).find((each) => each.look === null && each.length === null) : undefined;
    return {
      key: `cue ${at}`,
      name: name ? `Cue ${at + 1}: ${name}` : `Cue ${at + 1}`,
      start: cue.time,
      end: cue.length === null ? (next?.time ?? length) : cue.time + cue.length,
      colour: "paper",
      facts: [
        ...(cue.phase ? [["Phase", `${cue.phase.label} ${cue.phase.number}`] as [string, string]] : []),
        ...(cue.pinned ? [["Pin", "On"] as [string, string]] : []),
      ],
    };
  });
