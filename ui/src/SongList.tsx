import { createMemo, createSignal, Index, onCleanup, onMount, Show } from "solid-js";
import { Decks } from "./Decks";
import type { Engine } from "./engine";
import type { Reply } from "./engine-api";
import { Button, Field, Item, List, Note, Row, Stack, View } from "./kit/index";
import { OpenSong } from "./OpenSong";
import { PhaseStrip } from "./Phases";
import { NOT_SAVED } from "./PhaseEdit";
import { correctedSong, notSaved, openSongOf, type Song } from "./picture";
import { songLength } from "./song-time";
import type { Transport } from "./transport";

/** Why the engine did not add the whole folder: a text, or `undefined` when it did. */
function folderError(reply: Reply | undefined): string | undefined {
  if (reply === "Accepted") return undefined;
  if (reply === undefined) return "The engine disconnected before answering.";
  if (typeof reply === "object" && "AddFolderFailed" in reply) return "The engine could not read the folder or a file. It added the songs that it could read.";
  return "The engine did not add the folder. Try again.";
}

/** Why the engine did not open the song: a text, or `undefined` when it did. */
export function openError(reply: Reply | undefined): string | undefined {
  if (reply === "Accepted") return undefined;
  return reply === undefined ? "The engine disconnected before answering." : "The engine did not open the song. Try again.";
}

/**
 * The Song list: one item for each song, with its title, its length and the strip of its phases (SONG-DATA), in the order that the desk got them. A press on a song
 * opens it (SONG-OPEN): the part Open song in the side of the view shows it (`OpenSong.tsx`). A press on Add folder opens the field for the folder on the engine.
 * Enter adds each audio file of that folder, except a file that has the same audio as a song of the list. A browser has no dialog for a folder on the engine.
 * A press on New recording adds a song with no file and opens it (SONG-CUES).
 * A drop of audio files on the window adds them in the same way, while the list `shows` (A 166). A browser gives no file path for a drop, so the shell
 * gives the page the event `bossylights-drop` with the paths in `detail.paths`. The list takes the event: it stops it.
 * A song with corrections that are not saved says Not saved after its title (PHASE-SAVE). Else a song with a low grid confidence says Check the beat grid (PHASE-GRID).
 * The decks of VirtualDJ are below the songs, in one scroll with them (VDJ-DECKS).
 */
export function SongList(props: { engine: Engine; transport: Transport; shows: () => boolean }) {
  /** Whether the field for the folder is open. */
  const [folder, setFolder] = createSignal(false);
  const [reason, setReason] = createSignal("");
  const songs = () => props.engine.picture()?.songs ?? [];
  // A memo, so that a frame does not look for the corrections of each song.
  const corrected = createMemo(() => props.engine.picture()?.song_phases);
  /** What the operator must still do with the song: only the first thing shows. */
  const markOf = (song: Song) => (notSaved(corrected(), song) ? [NOT_SAVED] : song.check_grid ? ["Check the beat grid"] : []);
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
  async function record() {
    const failed = openError(await props.engine.newRecording());
    setReason(failed ? "The engine did not open a new recording. Try again." : "");
  }
  const drop = (event: Event) => {
    if (!props.shows()) return;
    event.preventDefault();
    void add((event as CustomEvent<{ paths: string[] }>).detail.paths);
  };
  onMount(() => window.addEventListener("bossylights-drop", drop));
  onCleanup(() => window.removeEventListener("bossylights-drop", drop));
  return (
    <View name="Song list" refused={reason()} side={<OpenSong engine={props.engine} transport={props.transport} song={openSongOf(props.engine.picture())} say={setReason} />}>
      <Row>
        <Button label="Add folder" onPress={() => setFolder(true)} />
        <Button label="New recording" onPress={() => void record()} />
      </Row>
      <Show when={folder()}>
        <Stack opens>
          <Field kind="text" label="Folder on the engine" value="" saves="enter" onText={(path) => void add([path]).then((added) => setFolder(!added))} />
          <Note>Type the full path of a folder, then press Enter.</Note>
        </Stack>
      </Show>
      <List label="Songs" empty="No songs. Add songs with Add folder.">
        {/* Index and not For: new data of a song keeps its item, so a press that is down on it still opens it. */}
        <Index each={songs()}>
          {(song, place) => (
            <li>
              <Item
                kind="row"
                title={song().path === null ? song().title : `${song().title} ${songLength(song().length)}`}
                marks={markOf(song()).map((label) => ({ kind: "pill", fill: "outline", label, folds: true }))}
                onPress={() => void open(place)}
              />
              <Stack tall>
                <PhaseStrip data={correctedSong(corrected(), song()).data} />
              </Stack>
            </li>
          )}
        </Index>
      </List>
      <Decks engine={props.engine} say={setReason} />
    </View>
  );
}
