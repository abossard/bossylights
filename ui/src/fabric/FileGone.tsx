import { Show } from "solid-js";
import { Button } from "../kit/index";
import { useInside } from "./store";

/** The line under the bar while the show file is gone: 1 press opens the file selector. */
export function FileGone() {
  const { file, files } = useInside();
  return (
    <Show when={file.isGone()}>
      <section class="f-again" aria-label="Save the show again">
        <p role="alert">The show file is gone. Where do you want to save the show?</p>
        <Button local filled label="Save as…" onPress={() => files.press(files.saveAs())} />
        <Show when={files.note()}>{(note) => <p role="status">{note().says}</p>}</Show>
      </section>
    </Show>
  );
}
