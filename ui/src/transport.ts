// The transport of this page: Play and Pause, and whether this page has the sound of the open song (SONG-PLAY-AUDIO).
import { createEffect, createMemo, createSignal } from "solid-js";
import type { Engine } from "./engine";
import type { Reply } from "./engine-api";

/** The key line while PERFORM is on (SONG-PERFORM): why Play, Pause and Jump move nothing. */
const PERFORM_ON = "The Playhead follows VirtualDJ. Set PERFORM off to use Play, Pause and Jump.";

/** Why the engine did not take a press on Play, Pause or PERFORM, or a time for Jump: a text, or `undefined` when it did. */
export function transportError(reply: Reply | undefined, name: "Play" | "Pause" | "Jump" | "PERFORM"): string | undefined {
  if (reply === "Accepted") return undefined;
  if (typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "Perform") return PERFORM_ON;
  return reply === undefined ? "The engine disconnected before answering." : `The engine did not take ${name}. Try again.`;
}

/** One for each page: only the page whose press on Play started the Playhead sounds, so 2 pages do not play the song twice. */
export function createTransport(engine: Engine) {
  /** Whether a press on Play in this page started the Playhead. */
  const [played, setPlayed] = createSignal(false);
  /** Whether Play runs the Playhead, and not a deck of VirtualDJ. */
  const playRuns = createMemo(() => {
    const song = engine.picture()?.open_song;
    return song !== undefined && song.runs && !song.perform;
  });
  createEffect(() => {
    if (!playRuns()) setPlayed(false);
  });
  return {
    /** Whether this page has the sound now. */
    sounds: () => played() && playRuns() && engine.ready(),
    /** Presses Play or Pause, and gives why the engine did not take it, as `transportError` does. */
    press: async (name: "Play" | "Pause"): Promise<string | undefined> => {
      const ran = playRuns();
      const reply = await (name === "Play" ? engine.playSong() : engine.pauseSong());
      // Play while the Playhead runs starts nothing: the page that sounds stays the one that sounds.
      if (reply === "Accepted") setPlayed(name === "Play" && (played() || !ran));
      return transportError(reply, name);
    },
  };
}

export type Transport = ReturnType<typeof createTransport>;
