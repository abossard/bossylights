// The transport of this page: Play and Pause, and whether this page has the sound of the song that plays (SONG-PLAY-AUDIO).
import { createEffect, createMemo, createSignal } from "solid-js";
import type { Engine } from "./engine";
import type { Reply } from "./engine-api";
import { refusalWords } from "./refusals";

/** Why the engine did not take a press on Play, Pause or PERFORM, or a time for Jump: a text, or `undefined` when it did. */
export function transportError(reply: Reply | undefined, name: "Play" | "Pause" | "Jump" | "PERFORM"): string | undefined {
  if (reply === "Accepted") return undefined;
  return reply === undefined ? "There is no connection to the engine." : refusalWords(reply) ?? `The engine did not accept ${name}. Try again.`;
}

/** Whether a deck of VirtualDJ has the song: PERFORM is on and does not wait for the first deck (SONG-PERFORM). */
export const deckHasSong = (song: { perform?: boolean; waits?: boolean }) => song.perform === true && !song.waits;

/** One for each page: only the page whose press on Play started the Playhead sounds, so 2 pages do not play the song twice. */
export function createTransport(engine: Engine) {
  /** Whether a press on Play in this page started the Playhead. */
  const [played, setPlayed] = createSignal(false);
  /** Whether Play runs the Playhead of the open song or of the song that plays beside it, and not a deck of VirtualDJ. */
  const playRuns = createMemo(() => {
    const song = engine.picture()?.open_song;
    return song !== undefined && (song.light ?? song).runs && !deckHasSong(song);
  });
  createEffect(() => {
    if (!playRuns()) setPlayed(false);
  });
  return {
    /** Whether this page has the sound now. */
    sounds: () => played() && playRuns(),
    /** Presses Play or Pause, and gives why the engine did not take it, as `transportError` does. */
    press: async (name: "Play" | "Pause"): Promise<string | undefined> => {
      const ran = playRuns();
      const reply = await (name === "Play" ? engine.playSong() : engine.pauseSong());
      // Play while the Playhead runs starts nothing: the page that sounds stays the one that sounds.
      if (reply === "Accepted") setPlayed(name === "Play" && (played() || !ran));
      // With no engine the picture stays as it was, and Pause still stops the sound of this page.
      else if (name === "Pause" && reply === undefined) setPlayed(false);
      return transportError(reply, name);
    },
  };
}
