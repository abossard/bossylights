import { createEffect, For, on, Show } from "solid-js";
import { Press } from "./Press";
import { createSongDesk } from "./song";
import { useInside } from "./store";

/** A button for each layout, the + that opens the list of the layouts, and Edit layout. While Record live is on, a red button before them says so on each screen, and opens Song. */
export function Layouts() {
  const { edit, layouts, part, works } = useInside();
  const recording = () => part(createSongDesk).isRecording();
  const songScreen = () => list().find(({ layout }) => layout.widgets.some(({ widget }) => widget === "timeline"));
  const { list, now } = layouts;
  let row: HTMLDivElement | undefined;
  let more: HTMLSpanElement | undefined;
  // The button of the layout that shows is in view, also when there is no room for all of them.
  createEffect(on([() => now().key, () => list().length], () => {
    const [box, button] = [row!.getBoundingClientRect(), row!.children[list().indexOf(now())]!.getBoundingClientRect()];
    row!.scrollLeft += Math.min(0, button.left - box.left) + Math.max(0, button.right - box.right);
  }));
  /** A longer name ends with an ellipsis, so 1 name does not hide the other layouts. */
  const letters = () => list().reduce((sum, { name }) => sum + Math.min(name.length, 12), "+Edit".length + (recording() ? "Record".length : 0));
  return (
    <div class="f-layouts" data-opens style={{ "--letters": letters(), "--count": list().length + (recording() ? 3 : 2) }}>
      <Show when={recording()}><span class="f-recording"><Press label="● Record live" says="Record live is on: open Song" colour="danger" filled onPress={() => { const row = songScreen(); if (row) edit.show(row.key); }} /></span></Show>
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
