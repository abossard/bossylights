import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { Engine } from "./engine";
import type { Reply } from "./engine-api";
import type { Load } from "./picture";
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

/** The key line while PERFORM is on (SONG-PERFORM): why Play, Pause and Jump move nothing. */
const PERFORM_ON = "The Playhead follows VirtualDJ. Set PERFORM off to use Play, Pause and Jump.";

/** Why the engine did not take a press on Play, Pause or PERFORM, or a time for Jump: a text, or `undefined` when it did. */
function transportError(reply: Reply | undefined, name: "Play" | "Pause" | "Jump" | "PERFORM"): string | undefined {
  if (reply === "Accepted") return undefined;
  if (typeof reply === "object" && "Refused" in reply && reply.Refused.reason === "Perform") return PERFORM_ON;
  return reply === undefined ? "The engine disconnected before answering." : `The engine did not take ${name}. Try again.`;
}

/** Why a text is not a time for Jump, or `undefined` when it is `m:ss`: minutes, a colon, and seconds from 00 to 59. */
const timeFault = (text: string): string | undefined => (/^\d{1,4}:[0-5]\d$/.test(text) ? undefined : "Type a time as m:ss, for example 1:30.");

/** The time of a text that `timeFault` accepts, in ms. */
const timeOf = (text: string): number => {
  const [minutes, seconds] = text.split(":").map(Number);
  return (minutes * 60 + seconds) * 1000;
};

/** The length of a song, or the place of the Playhead, as `m:ss`, in whole seconds. `ms` is the time in ms. */
function songLength(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** A time of the Load in whole ns: the engine sends `{ secs, nanos }`. */
const nsOf = ({ secs, nanos }: { secs: number; nanos: number }): number => secs * 1_000_000_000 + nanos;

/** One part of the Load line: its name, then its Count, Median, 95th percentile and Worst (LOAD-SUMMARY, A 184). `undefined` for a part that has not run. */
function loadPart(name: string, report: Load["playhead"]): string | undefined {
  if (report === null) return undefined;
  return `${name}: Count ${report.count}, Median ${nsOf(report.median)} ns, 95th percentile ${nsOf(report.p95)} ns, Worst ${nsOf(report.worst)} ns`;
}

/** The Load line: each part that has run, the Playhead first, then the Audio hash. `undefined` while no part has run. */
function loadLine(load: Load): string | undefined {
  const parts = [loadPart("Playhead", load.playhead), loadPart("Audio hash", load.audio_hash)].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join("; ");
}

/** The beats in a bar of the beat grid. */
const BEATS_IN_BAR = 4;

/**
 * The bar and the beat of the beat grid `beats` at the Playhead `ms`, as `bar.beat`: the beat that began last, at or before `ms`. The first beat is bar 1, beat 1.
 * `beats` has the time of each beat in ms, in order. `undefined` while no beat has begun: a song with no beat grid, or a Playhead before its first beat.
 */
function barBeat(beats: readonly number[], ms: number): string | undefined {
  let begun = 0;
  for (let end = beats.length; begun < end; ) {
    const middle = (begun + end) >> 1;
    if (beats[middle] <= ms) begun = middle + 1;
    else end = middle;
  }
  if (begun === 0) return undefined;
  return `${Math.floor((begun - 1) / BEATS_IN_BAR) + 1}.${((begun - 1) % BEATS_IN_BAR) + 1}`;
}

/**
 * The Song list: one item for each song, with its title and its length, in the order that the desk got them. A press on a song opens it (SONG-OPEN): the part Open song
 * above the list shows the open song with its title, its length and its Playhead. Play runs the Playhead on the time of the desk, and the show of the song plays
 * its cue at the Playhead. Play shows pressed while the Playhead runs. Pause holds the Playhead (SONG-PLAY-RUN). Once a part has run, the part Open song shows the Load
 * that the engine reports: for the Playhead and the Audio hash, each with its Count, Median, 95th percentile and Worst (SONG-PLAYHEAD-LOAD, LOAD-SUMMARY).
 * A time that you type as m:ss in the field Jump and Enter move the Playhead there at once, forward or back, and it keeps its state (SONG-JUMP).
 * The switch PERFORM turns the follow of VirtualDJ on or off (SONG-PERFORM). While it is on, the part shows Waiting for the song, Play shows Automatic, and a press on Play, Pause or Jump
 * moves nothing: the engine refuses it, and the reason shows. A press on Add folder opens the field for the folder on the engine.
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
  /** The Bar . Beat of the open song at the Playhead, or `undefined` while the song has no beat grid. */
  const barBeatText = createMemo(() => {
    const song = opened();
    return song === undefined ? undefined : barBeat(song.beats, playhead());
  });
  /** Whether the Playhead runs. */
  const runs = () => props.engine.picture()?.open_song.runs ?? false;
  /** Whether PERFORM is on. */
  const perform = () => props.engine.picture()?.open_song.perform ?? false;
  /** The Load line that the engine reports, or `undefined` until a part has run. */
  const load = () => {
    const report = props.engine.picture()?.load;
    return report === undefined ? undefined : loadLine(report);
  };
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
  async function setPerform(on: boolean) {
    setReason(transportError(await props.engine.performSong(on), "PERFORM") ?? "");
  }
  /** A new object puts a new, empty field Jump in place of the old one: after a jump that the engine took, no typed text stays that the field would call not saved. */
  const [jumpField, setJumpField] = createSignal({});
  async function jump(text: string) {
    const error = transportError(await props.engine.jumpSong(timeOf(text)), "Jump");
    setReason(error ?? "");
    if (error === undefined) setJumpField({});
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
              <span class="playhead">
                <small class="label" aria-hidden="true">Playhead</small>
                <span role="timer" aria-label="Playhead">{songLength(playhead())}</span>
                <Show when={barBeatText()}>
                  {(text) => (
                    <>
                      <small class="label" aria-hidden="true">Bar . Beat</small>
                      <span role="timer" aria-label="Bar . Beat">{text()}</span>
                    </>
                  )}
                </Show>
                <Show when={load()}>
                  {(report) => (
                    <>
                      <small class="label" aria-hidden="true">Load</small>
                      <span role="group" aria-label="Load">{report()}</span>
                    </>
                  )}
                </Show>
              </span>
              <Button kind="toggle" label={perform() ? "Automatic" : "Play"} holds={["Play", "Automatic"]} state={runs() ? "on" : "off"} {...offWith(off())} onPress={() => void transport("Play")} />
              <Button label="Pause" {...offWith(off())} onPress={() => void transport("Pause")} />
              <Button kind="toggle" label="PERFORM" state={perform() ? "on" : "off"} {...offWith(off())} onPress={() => void setPerform(!perform())} />
              <Show when={perform()}>
                <small class="label">Waiting for the song</small>
              </Show>
              <Show when={jumpField()} keyed>
                {(_fresh) => <Field kind="text" label="Jump" value="" placeholder="0:00" saves="enter" refuse={timeFault} {...offWith(off())} onText={(text) => void jump(text)} />}
              </Show>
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
