import { createEffect, For, on, Show } from "solid-js";
import { Button, Notice } from "../kit/index";
import { OPEN_KEY } from "./files";
import { useInside } from "./store";

/** The line under the bar while the show file is gone, or after the desk did not open it. A desk with an empty show has nothing to save: the line names the file, and offers the recent shows and Open, over the start view. */
export function FileGone() {
  const { file, files, guide } = useInside();
  const { show, recent } = files.rows();
  const isAway = () => file.isGone() || file.notOpened() !== undefined;
  const isEmpty = () => isAway() && guide.isFresh();
  createEffect(on(isEmpty, (empty) => empty && guide.open()));
  const Gone = () => <div role="alert"><Show when={file.notOpened()} fallback={<Notice thing="Show file" wrong="gone" facts={[["File", `${file.name()}.bossylights`]]} />}>{(not) => <><Notice thing={not().file} wrong={not().wrong} /><p>{not().why}</p></>}</Show></div>;
  return (
    <Show when={isAway()}>
      <section class="f-again" aria-label={isEmpty() ? "Open another show" : "Save the show again"}>
        <Show when={isEmpty()} fallback={
          <>
            <Gone />
            <Button local filled label="Save as…" onPress={() => files.press(files.saveAs())} />
          </>
        }>
          <Gone />
          <For each={recent()}>{(row) => <Button local label={row.name} sub={row.sub} title={row.tip} onPress={() => files.press(row)} />}</For>
          <Button local filled label="Open…" onPress={() => files.press(show().find((row) => row.key === OPEN_KEY)!)} />
          <Show when={file.notOpened()}><Button local label="New…" onPress={() => files.press(show()[0]!)} /></Show>
        </Show>
        <Show when={files.note()}>{(note) => <p role="status">{note().says}</p>}</Show>
      </section>
    </Show>
  );
}
