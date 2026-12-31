import { createEffect, createMemo, createSignal, on, Show, untrack } from "solid-js";
import { Note } from "./kit/index";

/**
 * The sound of the song that plays (SONG-PLAY-AUDIO): the file at `address`. The sound is the clock of the player of the desk. This page sets its place and its speed only after an
 * action of the operator: it plays from `place`, in ms, when `plays` comes, when `placed` grows and when the file changes. Nothing else moves it. While it plays, `report` gives the
 * engine its place, and the Playhead follows. When the browser cannot play the file, the reason shows.
 */
export function Sound(props: { address: string | undefined; place: number; placed: number; plays: boolean; speed: number; report: (at: number) => void }) {
  let audio!: HTMLAudioElement;
  const [failed, setFailed] = createSignal(false);
  /** The browser loads the file again each time that `src` is set, also to the same address. */
  const address = createMemo(() => props.address);
  const plays = createMemo(() => props.plays);
  const placed = createMemo(() => props.placed);
  const speed = createMemo(() => props.speed);

  /** Plays from the Playhead. Before the browser has read the start of the file, `loadedmetadata` comes here again. */
  function start() {
    if (!untrack(plays) || audio.readyState === audio.HAVE_NOTHING) return;
    const place = untrack(() => props.place) / 1000;
    // Past the end of the file there is no sound, and `play` would start it again.
    if (place >= audio.duration) return audio.pause();
    audio.currentTime = place;
    audio.play().catch((error: Error) => error.name === "AbortError" || setFailed(true));
  }

  function report() {
    if (props.plays && !audio.paused && !audio.seeking) props.report(Math.round(audio.currentTime * 1000));
  }

  // A file that loads takes the default speed.
  createEffect(() => (audio.playbackRate = audio.defaultPlaybackRate = speed()));
  createEffect(on([address, placed, plays], () => {
    if (!plays()) return audio.pause();
    // After a failure, the operator tries again with Play: the file can be back.
    if (audio.error !== null) audio.load();
    start();
  }));

  return (
    <>
      <audio ref={(element) => (audio = element)} src={address()} preload="auto" onLoadedMetadata={start} onPlaying={report} onTimeUpdate={report} onEmptied={() => setFailed(false)} onError={() => setFailed(true)} />
      <Show when={props.plays && failed()}>
        <Note colour="danger" role="alert">The desk cannot play the file of the song.</Note>
      </Show>
    </>
  );
}
