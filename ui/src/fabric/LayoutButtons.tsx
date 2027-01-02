import { createEffect, For, on, Show } from "solid-js";
import { Press } from "./Press";
import { createSongDesk } from "./song";
import { useInside } from "./store";

/** A button for each layout, the + that opens the list of the layouts, and Edit layout. While Record live is on, a red button before them says so on each screen, names the song that gets the recording, and opens Song with it. */
export function Layouts() {
  const { edit, layouts, part, works } = useInside();
  const song = part(createSongDesk);
  /** The name of the song that gets the recording now, or what Record live waits for, with the words of Song. */
  const into = () => song.says().song?.title ?? song.says().text;
  const openSong = () => {
    const [row, target] = [songScreen(), song.says().song];
    if (row) edit.show(row.key);
    if (target) song.openSong(target.place);
  };
  const songScreen = () => list().find(({ layout }) => layout.widgets.some(({ widget }) => widget === "timeline"));
  const { list, now } = layouts;
  let row: HTMLDivElement | undefined;
  let more: HTMLSpanElement | undefined;
  // The button of the layout that shows is in view, also when there is no room for all of them.
  createEffect(on([() => now().key, () => list().length], () => {
    const [box, button] = [row!.getBoundingClientRect(), row!.children[list().indexOf(now())]!.getBoundingClientRect()];
    row!.scrollLeft += Math.min(0, button.left - box.left) + Math.max(0, button.right - box.right);
    row!.scrollTop += Math.min(0, button.top - box.top) + Math.max(0, button.bottom - box.bottom);
  }));
  /** A longer name ends with an ellipsis, so 1 name does not hide the other layouts. */
  const letters = () => list().reduce((sum, { name }) => sum + Math.min(name.length, 12), "+Edit".length + (song.isRecording() ? "Record live ".length : 0));
  return (
    <div class="f-layouts" data-opens style={{ "--letters": letters(), "--count": list().length + (song.isRecording() ? 3 : 2) }}>
      <Show when={song.isRecording()}><span class="f-recording" data-waits={song.says().song ? undefined : ""}><Press label="● Record live" sub={into()} title={song.says().text} says="Record live is on: open Song" colour="danger" filled onPress={openSong} /></span></Show>
      <div ref={(element) => { row = element; }}>
        <For each={list()}>
          {({ key, name }, at) => <Press label={name} title={name} sub={at() < 9 ? `⌘${at() + 1}` : undefined} keyOff={at() < 9 && !works(`⌘${at() + 1}`)} on={now().key === key} onPress={() => edit.show(key)} />}
        </For>
      </div>
      <span ref={(element) => { more = element; }}><Press label="Screens" glyph="+" onPress={() => edit.toggleMenu(more!.getBoundingClientRect().left / document.body.clientWidth)} /></span>
      <Press label="Edit" says="Edit screen" sub="screen" onPress={edit.start} />
    </div>
  );
}
