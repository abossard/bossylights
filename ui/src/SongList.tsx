import { createSignal, For, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Reply } from "./engine-api";
import { Button, Field, offWith } from "./kit/index";
import { ENGINE_GONE } from "./kit/situations";
import { Unread } from "./PlaybackControls";

/** Why the engine did not add the whole folder: a text, or `undefined` when it did. */
function folderError(reply: Reply | undefined): string | undefined {
  if (reply === "Accepted") return undefined;
  if (reply === undefined) return "The engine disconnected before answering.";
  if (typeof reply === "object" && "AddFolderFailed" in reply) return "The engine could not read the folder or one of its files. It added the songs that it could read.";
  return "The engine did not add the folder. Try again.";
}

/** The length of a song as `m:ss`, in whole seconds. `ms` is the length in ms. */
function songLength(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The Song list: one item for each song, with its title and its length, in the order that the desk got them. A press on Add folder opens the field for the folder on the engine.
 * Enter adds each audio file of that folder, except a file that has the same audio as a song of the list. A browser has no dialog for a folder on the engine.
 */
export function SongList(props: { engine: Engine }) {
  /** Whether the field for the folder is open. */
  const [folder, setFolder] = createSignal(false);
  const [reason, setReason] = createSignal("");
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  const songs = () => props.engine.picture()?.songs ?? [];
  async function add(path: string) {
    const error = folderError(await props.engine.addFolder(path));
    setReason(error ?? "");
    setFolder(error !== undefined);
  }
  return (
    <section aria-label="Song list" class="song-list">
      <Button label="Add folder" {...offWith(off())} onPress={() => setFolder(true)} />
      <Show when={folder()}>
        <Field kind="text" label="Folder on the engine" value="" saves="enter" {...offWith(off())} onText={(path) => void add(path)} />
        <small class="label">Type the full path of a folder, then press Enter.</small>
      </Show>
      <Show when={reason()}>{(why) => <p class="refusal" role="alert">{why()}</p>}</Show>
      <Unread engine={props.engine} place="Song list" />
      <ul class="song-titles">
        <For each={songs()}>{(song) => <li class="label">{song.title} {songLength(song.length)}</li>}</For>
      </ul>
    </section>
  );
}
