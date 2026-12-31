import { For, onCleanup, Show } from "solid-js";
import { Button, Confirm, InPlace } from "../kit/index";
import { nameFault } from "../refusals";
import { listen } from "./drag";
import { oldFileWords, SETTINGS_KEY, type Row } from "./files";
import { createPatchOut, Printed } from "./PatchOut";
import { Press } from "./Press";
import { useInside } from "./store";
import { createFx } from "./today-fx";

/** The id of the line in the menu that says why a row does nothing. */
const NOTE = "file-note";

function Rows(props: { each: readonly Row[] }) {
  const { files } = useInside();
  return (
    <For each={props.each}>{(row) => (
      <div class="f-row" data-key={row.key}>
        <Show when={"again" in row && !row.off} fallback={<Press label={row.name} sub={row.key ?? row.sub} title={row.tip} off={row.off} by={NOTE} onPress={() => files.press(row)} />}>
          <Confirm alone label={row.name} sub={row.key ?? row.sub} title={row.tip} again={row.again?.label} says={row.again?.says} onPress={() => files.press(row)} />
        </Show>
      </div>
    )}</For>
  );
}

/** Quit, with the FX that it loses and the button that stores this FX first. */
function Quit() {
  const { file, files, part } = useInside();
  const fx = part(createFx);
  const lost = () => (fx.isUnstored() ? `The FX ${fx.name()} is not stored` : undefined);
  return (
    <div data-quit>
      <Show when={lost()}>
        <p>{lost()}. It is lost when you quit.</p>
        <div class="f-row"><Press label={`Store ${fx.name()}`} onPress={() => void fx.store(false)} /></div>
      </Show>
      <Confirm colour="danger" label="Quit Bossylights" again="Click again to quit: all outputs go dark" says={[(file.canRetry() || file.isGone()) && "Unsaved changes are lost", lost(), ...files.loses()].filter(Boolean).join(". ") || undefined} onPress={() => void file.quit()} />
    </div>
  );
}

function Menu(props: { onImport: () => void; out: readonly Row[] }) {
  const { file, files, settings } = useInside();
  const { show, recent, copies } = files.rows();
  // Edit layout takes the place of the menu.
  onCleanup(() => files.setOpen(false));
  const says = () => [...files.says(), !file.canRetry() && file.trouble(), file.oldFile() && oldFileWords(file.oldFile()!)].filter((text) => text);
  return (
    <div class="f-over f-menu" role="dialog" aria-label="File">
      <Rows each={show()} />
      <Show when={recent().length > 0}>
        <div role="group" aria-label="Recent shows"><h3>Recent shows</h3><Rows each={recent()} /></div>
      </Show>
      <Show when={copies().length > 0 || file.copyFailed()}>
        <div role="group" aria-label="Backups" class="f-copies">
          <h3>Backups</h3>
          <p>{file.copyFailed() ? "Could not write a backup of the show. The show file is not affected." : `A backup opens as a new show. ${file.name()} stays as it is.`}</p>
          <Rows each={copies()} />
        </div>
      </Show>
      <div><Rows each={[{ name: "Import a patch from a CSV file…", does: props.onImport }, ...props.out]} /></div>
      <div><Rows each={[{ name: "Settings…", key: SETTINGS_KEY, does: () => settings.setOpen(true) }]} /></div>
      <Quit />
      <Show when={says().length > 0 || files.note()}>
        <div class="f-notes">
          <For each={says()}>{(text) => <p>{text}</p>}</For>
          <Show when={files.note()}>{(note) => <p id={NOTE} role={note().refused ? "alert" : "status"}>{note().says}</p>}</Show>
        </div>
      </Show>
    </div>
  );
}

/** The button File at the top, and its dialog. */
export function FileMenu() {
  const { failed, file, files: { isOpen, setOpen }, importing, settings } = useInside();
  const out = createPatchOut();
  let box: HTMLDivElement | undefined;
  let input: HTMLInputElement | undefined;
  listen("pointerdown", ({ target }) => { if (!(target instanceof Node && box!.contains(target))) setOpen(false); });
  // The app sends Command Q here: it is a press on Quit. With no engine, or in Edit layout, the app asks itself.
  const quit = (event: Event) => {
    if (!file.ready()) return;
    event.preventDefault();
    settings.setOpen(false);
    setOpen(true);
    const button = box!.querySelector<HTMLButtonElement>("[data-quit] [data-asks] button")!;
    button.click();
    button.focus();
  };
  window.addEventListener("bossylights-quit", quit);
  onCleanup(() => window.removeEventListener("bossylights-quit", quit));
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
      <Show when={isOpen()}><Menu onImport={() => input!.click()} out={out.rows()} /></Show>
      <Printed paper={out.paper()} />
      <input type="file" accept=".csv,.tsv,.txt,text/csv" hidden ref={(element) => { input = element; }} onChange={() => { read().catch(failed); }} />
    </div>
  );
}

/** The name of the show at the top, which 1 press changes, and whether the show is saved. */
export function ShowName() {
  const { file, say } = useInside();
  return (
    <div class="f-show" role="group" aria-label="Show">
      <Show when={file.name()} fallback={file.trouble() && "No show file"}><InPlace press clears label="Name of the show" value={file.name()} refuse={nameFault} onText={file.rename} onRefused={say} /></Show>
      <span role="status" aria-label="Show file" data-unsaved={file.trouble() !== undefined}>{file.saved()}</span>
    </div>
  );
}
