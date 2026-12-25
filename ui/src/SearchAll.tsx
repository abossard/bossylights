import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { Engine } from "./engine";
import { Field, Item, Note, offWith, type StatusProps } from "./kit/index";
import { neighbour } from "./kit/common";
import { ENGINE_GONE } from "./kit/situations";
import { correctedSong, type Song } from "./picture";
import { PhaseStrip } from "./Phases";
import { openError } from "./SongList";
import { gridOf } from "./song-time";

/** The double-click time of macOS with no change by the user, in ms. */
const DOUBLE_PRESS_MS = 500;

/** The last press of Shift with no other key or pointer press after it, and whether it came soon after one before it. */
type Shift = { at: number; second: boolean } | undefined;

function shiftDown(was: Shift, event: KeyboardEvent): Shift {
  if (event.key !== "Shift" || event.ctrlKey || event.altKey || event.metaKey) return undefined;
  if (event.repeat) return was;
  const at = event.timeStamp;
  return { at, second: was !== undefined && at - was.at <= DOUBLE_PRESS_MS };
}

/** Whether each word is in the title. Capital letters do not count. */
function titleHas(title: string, words: string[]): boolean {
  const lower = title.toLowerCase();
  return words.every((word) => lower.includes(word));
}

function marksOf(song: Song): StatusProps[] {
  const grid = gridOf(song);
  return grid === undefined ? [] : [{ kind: "value", name: "Tempo", label: String(Math.round(60_000 / grid.period_ms)) }];
}

/**
 * Search all: Shift 2 times opens a box over the screen, in each view. The box opens at the release of the second Shift, because a key can still follow the
 * press. `show` shows the layout Song.
 */
export function SearchAll(props: { engine: Engine; show: () => void }) {
  const [open, setOpen] = createSignal(false);
  /** What had the focus before the box opened. */
  let before: Element | null = null;
  let box: HTMLDivElement | undefined;
  let shift: Shift;

  const keydown = (event: KeyboardEvent) => { shift = open() ? undefined : shiftDown(shift, event); };
  const keyup = (event: KeyboardEvent) => {
    if (event.key !== "Shift" || !shift?.second) return;
    shift = undefined;
    before = document.activeElement;
    setOpen(true);
  };
  // A press outside closes the box and goes on to what it hits.
  const pointer = (event: PointerEvent) => {
    shift = undefined;
    if (open() && !box?.contains(event.target as Node)) setOpen(false);
  };
  const blur = (event: FocusEvent) => { if (event.target === window) shift = undefined; };
  const listeners = [["keydown", keydown], ["keyup", keyup], ["pointerdown", pointer], ["blur", blur]] as [string, EventListener][];
  onMount(() => { for (const [type, listener] of listeners) window.addEventListener(type, listener, true); });
  onCleanup(() => { for (const [type, listener] of listeners) window.removeEventListener(type, listener, true); });

  const leave = () => {
    setOpen(false);
    (before as HTMLElement | null)?.focus();
  };

  return (
    <Show when={open()}>
      <Box engine={props.engine} ref={(element) => { box = element; }} leave={leave} opened={() => { setOpen(false); props.show(); }} />
    </Show>
  );
}

/** The open box. `leave` closes it and gives the focus back; `opened` closes it after the engine opened a song. */
function Box(props: { engine: Engine; ref: (element: HTMLDivElement) => void; leave: () => void; opened: () => void }) {
  const [text, setText] = createSignal("");
  const [picked, setPicked] = createSignal<number>();
  const [reason, setReason] = createSignal("");
  let box!: HTMLDivElement;
  const off = () => (props.engine.ready() ? undefined : ENGINE_GONE);
  // Memos, because each engine frame gives a new picture: with no other change, the rows and the place of the list stay.
  const songs = createMemo(() => props.engine.picture()?.songs ?? []);
  const corrected = createMemo(() => props.engine.picture()?.song_phases);
  const words = () => text().toLowerCase().split(/\s+/).filter(Boolean);
  /** The places of the songs that have each word, in the order of the Song list. No word gives no song. */
  const found = createMemo(() => (words().length === 0 ? [] : songs().flatMap((song, place) => (titleHas(song.title, words()) ? [place] : []))));
  const selected = createMemo(() => {
    const place = picked();
    return place !== undefined && found().includes(place) ? place : found()[0];
  });

  async function open(place: number) {
    setReason("");
    const reply = await props.engine.openSong(place);
    if (!box.isConnected) return; // The operator closed the box: a late reply keeps the view.
    const error = openError(reply);
    if (error === undefined) props.opened();
    else setReason(error);
  }

  const key = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setPicked(neighbour(found(), selected(), event.key));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const place = selected();
      if (!event.repeat && place !== undefined && off() === undefined) void open(place);
    } else if (event.key === "Escape") {
      event.preventDefault(); // Chromium clears a search field.
      props.leave();
    } else if (event.key === "Tab") props.leave();
  };

  onMount(() => box.querySelector("input")?.focus());
  // A press in the box keeps the focus in the field, so the box keeps the keys.
  const press = (event: MouseEvent) => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); };
  createEffect(() => {
    text();
    selected();
    box.querySelector('li:has([aria-current="true"])')?.scrollIntoView({ block: "nearest" });
  });

  return (
    <div class="search-all" role="dialog" aria-label="Search all" ref={(element) => { box = element; props.ref(element); }} onKeyDown={key} onMouseDown={press}>
      <Field kind="search" label="Search all" value="" onText={(value) => { setText(value); setPicked(undefined); }} />
      <Show when={words().length === 0}>
        <p class="k-sub">Type a part of a song title.</p>
      </Show>
      <Show when={words().length > 0 && found().length === 0}>
        <p class="k-sub">No song has these words in its title.</p>
      </Show>
      <Show when={found().length > 0}>
        <ul class="song-titles" aria-label="Songs">
          <For each={found()}>
            {(place) => (
              <li>
                <Item kind="row" title={songs()[place]?.title ?? ""} standing={place === selected() ? "picked" : "plain"} marks={songs()[place] && marksOf(songs()[place])} {...offWith(off())} onPress={() => void open(place)} />
                <Show when={songs()[place]}>{(song) => <PhaseStrip data={correctedSong(corrected(), song()).data} />}</Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={reason()}>
        <Note colour="danger" role="alert">{reason()}</Note>
      </Show>
    </div>
  );
}
