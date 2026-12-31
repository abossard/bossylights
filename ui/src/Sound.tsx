import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { Note } from "./kit/index";

/** From this distance to the Playhead, in s, the sound goes there in one step. */
const FAR = 0.25;
/** From this distance to the Playhead, in s, the sound plays faster or slower until it is at the Playhead, so that the operator hears no gap. */
const NEAR = 0.03;
/** How much faster or slower it plays then. The pitch stays. */
const PULL = 0.03;

/**
 * The sound of the open song (SONG-PLAY-AUDIO): the file at `address`. While `plays` is set, the operator hears it at the Playhead, else it holds there. The Playhead of the
 * engine, in ms, leads: the sound follows it and never moves it. At the end of the file the sound and the Playhead hold. When the browser cannot play the file, the
 * reason shows. `speed` is the speed of the player, 1 at first.
 */
export function Sound(props: { address: string | undefined; playhead: number; plays: boolean; speed?: number }) {
  let audio!: HTMLAudioElement;
  /** The place at which the sound holds, in s, or `undefined` while it plays. The browser rounds a place, so `currentTime` does not tell whether the sound is there. */
  let held: number | undefined;
  const [failed, setFailed] = createSignal(false);
  /** The browser loads the file again each time that `src` is set, also to the same address. */
  const address = createMemo(() => props.address);

  /** Takes the sound to the Playhead. A step takes a moment, and a second step in it starts the first one again: `seeked` comes here for the rest. */
  function follow() {
    // The effect must see both, also when the sound can do nothing now.
    const { plays, playhead, speed = 1 } = props;
    // The browser knows the length after it has read the start of the file.
    const end = audio.duration || Infinity;
    const place = Math.min(playhead / 1000, end);
    const sounds = plays && place < end;
    if (!sounds) audio.pause();
    if (audio.error !== null || audio.seeking) return;
    if (!sounds) {
      if (held !== place) audio.currentTime = held = place;
      return;
    }
    held = undefined;
    // In s of the time that passes, so that a faster player takes no more steps.
    const ahead = (audio.currentTime - place) / speed;
    if (Math.abs(ahead) > FAR) {
      audio.currentTime = place;
      audio.playbackRate = speed;
    } else if (Math.abs(ahead) > NEAR) audio.playbackRate = speed * (1 - Math.sign(ahead) * PULL);
    // It keeps the changed speed until it comes past the Playhead.
    else if (ahead * (audio.playbackRate - speed) >= 0) audio.playbackRate = speed;
    // At its end the browser plays a sound from the start again: there it waits for a step back.
    if (audio.paused && !audio.ended) audio.play().catch((error: Error) => error.name === "AbortError" || setFailed(true));
  }

  createEffect((before: boolean) => {
    // After a failure, Play loads the file again: it can be back.
    if (props.plays && !before && audio.error !== null) audio.load();
    follow();
    return props.plays;
  }, false);

  return (
    <>
      <audio ref={(element) => (audio = element)} src={address()} preload="auto" onLoadedMetadata={follow} onSeeked={follow} onEmptied={() => setFailed(false)} onError={() => setFailed(true)} />
      <Show when={props.plays && failed()}>
        <Note colour="danger" role="alert">The desk cannot play the file of the song.</Note>
      </Show>
    </>
  );
}
