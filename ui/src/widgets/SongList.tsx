import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { hitOf } from "../fabric/search";
import { createSongDesk } from "../fabric/song";
import { useFabric } from "../fabric/store";
import type { SongRow } from "../fabric/today-song";
import { View } from "../fabric/View";
import { Button, Field, HiddenSelected } from "../kit/index";
import { songLength } from "../song-time";
import { PhaseTones } from "./PhaseTones";
import "./song.css";
import { counted } from "../counted.ts";
import { NO_SELECTOR } from "../fabric/song";


/** The songs of the show. A press opens one. Add songs opens the selector of macOS, and a drop from the Finder does the same. */
export function SongList() {
  const fabric = useFabric();
  const song = fabric.part(createSongDesk);
  const [text, setText] = createSignal("");
  const [isAdding, setAdding] = createSignal(false);
  let list: HTMLDivElement | undefined;
  const found = () => { const words = text().toLowerCase().split(/\s+/).filter(Boolean); const all = song.list().filter(({ title, artist }) => words.every((word) => `${title} ${artist}`.toLowerCase().includes(word))); return song.isLastFirst() ? all.sort((a, b) => (b.recorded ?? 0) - (a.recorded ?? 0)) : all; };
  const hit = createMemo(() => hitOf(text(), found(), ({ title }) => title)?.hash);
  const isOpen = ({ hash }: SongRow) => song.open()?.hash === hash;
  /** What the song has, in words. */
  const has = (row: SongRow) => [
    ...song.decksOf(row).map((deck) => `Deck ${deck}`),
    song.hasNoCues(row) ? "No cues" : "",
    row.take ?? "",
    row.cues > 0 ? counted(row.cues, "cue") : "",
    row.isRecording ? "Recording" : "",
  ].filter(Boolean).join(" · ");
  // The shell gives the paths of a drop: a browser has none.
  const drop = (event: Event) => {
    event.preventDefault();
    song.addPaths((event as CustomEvent<{ paths: string[] }>).detail.paths);
  };
  const dropInBrowser = (event: DragEvent) => {
    if (song.noSelector() === undefined || !event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    if (event.type === "drop") fabric.say(NO_SELECTOR);
  };
  onMount(() => { window.addEventListener("bossylights-drop", drop); for (const name of ["dragover", "drop"] as const) window.addEventListener(name, dropInBrowser); });
  onCleanup(() => { window.removeEventListener("bossylights-drop", drop); for (const name of ["dragover", "drop"] as const) window.removeEventListener(name, dropInBrowser); });
  createEffect(on(() => song.open()?.hash, () => list?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" })));
  const select = (folder: boolean) => () => { setAdding(false); song.select(folder); };
  return (
    <View name="Song list" reading={song.list().length > 0 ? String(found().length) : ""} tools={<Button kind="toggle" label="Add songs" state={isAdding() ? "on" : "off"} onPress={() => setAdding(!isAdding())} />}>
      <div class="w-songs">
        <div class="w-songs-top">
          <Show when={isAdding()}>
            <div class="w-song-add">
              <Show when={song.noSelector() === undefined} fallback={<p>{song.noSelector()}</p>}>
                <Button label="Select files…" onPress={select(false)} />
                <Button label="Select a folder…" onPress={select(true)} />
                <p>or drop from the Finder</p>
              </Show>
            </div>
          </Show>
          <div data-goal="search" onKeyDown={(event) => { const to = found().find(({ hash }) => hash === hit()); if (event.key === "Enter" && to) song.openSong(to.place); }}><Field kind="search" label="Search the songs" placeholder="Title or artist  ⌘K" value={text()} onText={setText} /></div>
          <HiddenSelected search={text()} selected={[song.open()?.hash].filter((hash) => hash !== undefined)} shows={(id) => found().some(({ hash }) => hash === id)} onClear={() => setText("")} />
          <Show when={song.isLastFirst() || song.list().some(({ recorded }) => recorded !== undefined)}><Button kind="toggle" label="Last recorded" state={song.isLastFirst() ? "on" : "off"} onPress={() => song.setLastFirst(!song.isLastFirst())} /></Show>
        </div>
        <div class="w-song-rows" role="group" aria-label="Songs" ref={(element) => { list = element; }}>
          <For each={found()} fallback={<p>{song.list().length === 0 ? song.noSelector() === undefined ? "No songs · or drop files" : "No songs · Add: in the app, on the engine computer" : `No results: ${text()}`}</p>}>
            {(row) => (
              <button type="button" class="w-song" aria-label={row.title} aria-pressed={isOpen(row)} data-hit={hit() === row.hash ? "" : undefined} data-deck={song.decksOf(row).length === 0 ? undefined : ""} title={[row.title, row.artist, row.isRecording ? "" : songLength(row.length)].filter(Boolean).join(", ")} onClick={() => song.openSong(row.place)} onDblClick={() => { if (!song.runs()) void song.play(); }}>
                <span><b>{song.isPlaying(row) ? "▶ " : ""}{row.title}</b><em>{row.bpm === undefined ? "" : Math.round(row.bpm)}</em></span>
                <span><small>{row.isRecording ? "" : row.artist || "Unknown artist"}</small><small class="w-song-has">{has(row)}</small></span>
                <PhaseTones phases={row.phases} />
              </button>
            )}
          </For>
        </div>
      </div>
    </View>
  );
}
