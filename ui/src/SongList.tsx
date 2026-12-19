import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Reply } from "./engine-api";
import { Button, Field, Item, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";
import { Unread } from "./PlaybackControls";

/** Why the engine did not add the whole folder: a text, or `undefined` when it did. */
function folderError(reply: Reply | undefined): string | undefined {
  if (reply === "Accepted") return undefined;
  if (reply === undefined) return "The engine disconnected before answering.";
  if (typeof reply === "object" && "AddFolderFailed" in reply) return "The engine could not read the folder or a file. It added the songs that it could read.";
  return "The engine did not add the folder. Try again.";
}

/** Why the engine did not open the song: a text, or `undefined` when it did. */
function openError(reply: Reply | undefined): string | undefined {
  if (reply === "Accepted") return undefined;
  return reply === undefined ? "The engine disconnected before answering." : "The engine did not open the song. Try again.";
}

/** Why the engine did not take a press on Play or Pause: a text, or `undefined` when it did. */
function transportError(reply: Reply | undefined, name: "Play" | "Pause"): string | undefined {
  if (reply === "Accepted") return undefined;
  return reply === undefined ? "The engine disconnected before answering." : `The engine did not take ${name}. Try again.`;
}

/** The length of a song, or the place of the Playhead, as `m:ss`, in whole seconds. `ms` is the time in ms. */
function songLength(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The Song list: one item for each song, with its title and its length, in the order that the desk got them. A press on a song opens it (SONG-OPEN): the part Open song
 * above the list shows the open song with its title, its length and its Playhead. Play runs the Playhead on the time of the desk, and the show of the song plays
 * its cue at the Playhead. Play shows pressed while the Playhead runs. Pause holds the Playhead (SONG-PLAY-RUN). A press on Add folder opens the field for the folder on the engine.
 * Enter adds each audio file of that folder, except a file that has the same audio as a song of the list. A browser has no dialog for a folder on the engine.
 * A drop of audio files on the window adds them in the same way, while the list `shows` (A 166). A browser gives no file path for a drop, so the shell
 * gives the page the event `bossylights-drop` with the paths in `detail.paths`. The list takes the event: it stops it.
 */
export function SongList(props: { engine: Engine; shows: () => boolean }) {
  /** Whether the field for the folder is open. */
  const [folder, setFolder] = createSignal(false);
  const [reason, setReason] = createSignal("");
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const songs = () => props.engine.picture()?.songs ?? [];
  /** The open song, or `undefined` while no song is open. */
  const opened = () => {
    const place = props.engine.picture()?.open_song.song;
    return place === null || place === undefined ? undefined : songs()[place];
  };
  const playhead = () => props.engine.picture()?.open_song.playhead ?? 0;
  /** Whether the Playhead runs. */
  const runs = () => props.engine.picture()?.open_song.runs ?? false;
  /** Sends each path to the engine, one after the other, so the new songs keep the order of the paths. Whether the engine added them all. */
  async function add(paths: string[]): Promise<boolean> {
    let error: string | undefined;
    for (const path of paths) {
      const failed = folderError(await props.engine.addFolder(path));
      error ??= failed;
    }
    setReason(error ?? "");
    return error === undefined;
  }
  async function open(place: number) {
    setReason(openError(await props.engine.openSong(place)) ?? "");
  }
  async function transport(name: "Play" | "Pause") {
    const reply = await (name === "Play" ? props.engine.playSong() : props.engine.pauseSong());
    setReason(transportError(reply, name) ?? "");
  }
  const drop = (event: Event) => {
    if (!props.shows()) return;
    event.preventDefault();
    void add((event as CustomEvent<{ paths: string[] }>).detail.paths);
  };
  onMount(() => window.addEventListener("bossylights-drop", drop));
  onCleanup(() => window.removeEventListener("bossylights-drop", drop));
  return (
    <section aria-label="Song list" class="song-list">
      <Button label="Add folder" {...offWith(off())} onPress={() => setFolder(true)} />
      <Show when={folder()}>
        <Field kind="text" label="Folder on the engine" value="" saves="enter" {...offWith(off())} onText={(path) => void add([path]).then((added) => setFolder(!added))} />
        <small class="label">Type the full path of a folder, then press Enter.</small>
      </Show>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Unread engine={props.engine} place="Song list" />
      <section aria-label="Open song" class="open-song">
        <small class="label">Open song</small>
        <Show when={opened()} fallback={<small class="label">No song is open. Press a song of the Song list.</small>}>
          {(song) => (
            <>
              <strong>{song().title}</strong>
              <span>{songLength(song().length)}</span>
              <small class="label" aria-hidden="true">Playhead</small>
              <span role="timer" aria-label="Playhead">{songLength(playhead())}</span>
              <Button kind="toggle" label="Play" state={runs() ? "on" : "off"} {...offWith(off())} onPress={() => void transport("Play")} />
              <Button label="Pause" {...offWith(off())} onPress={() => void transport("Pause")} />
            </>
          )}
        </Show>
      </section>
      <ul class="song-titles">
        <For each={songs()}>
          {(song, place) => (
            <li>
              <Item kind="row" title={`${song.title} ${songLength(song.length)}`} {...offWith(off())} onPress={() => void open(place())} />
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
