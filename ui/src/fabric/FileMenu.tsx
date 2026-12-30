import { Show } from "solid-js";
import { Button } from "../kit/index";
import { listen } from "./drag";
import { useInside } from "./store";

/** The button File at the top, and its dialog. */
export function FileMenu() {
  const { failed, file: { isOpen, setOpen }, importing } = useInside();
  let box: HTMLDivElement | undefined;
  let input: HTMLInputElement | undefined;
  listen("pointerdown", ({ target }) => { if (!(target instanceof Node && box!.contains(target))) setOpen(false); });
  const read = async () => {
    setOpen(false);
    const [chosen] = input!.files ?? [];
    // The same file can come again.
    input!.value = "";
    if (chosen) importing.open(await chosen.text());
  };
  return (
    <div class="f-file" ref={(element) => { box = element; }}>
      <Button label="File" onPress={() => setOpen(!isOpen())} />
      <Show when={isOpen()}>
        <div class="f-over" role="dialog" aria-label="File">
          <Button label="Import a patch from a CSV file…" onPress={() => input!.click()} />
        </div>
      </Show>
      <input type="file" accept=".csv,.tsv,.txt,text/csv" hidden ref={(element) => { input = element; }} onChange={() => { read().catch(failed); }} />
    </div>
  );
}
