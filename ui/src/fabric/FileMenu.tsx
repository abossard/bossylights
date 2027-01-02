import { createEffect, For, onCleanup, Show } from "solid-js";
import { Button, Confirm, Facts, InPlace } from "../kit/index";
import { nameFault } from "../refusals";
import { listen } from "./drag";
import { fileOf, SETTINGS_KEY, takeShow, type MenuEvent, type Row } from "./files";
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
      <div class="f-row" data-key={row.key} data-row={row.tip ?? row.name}>
        <Show when={"asks" in row && !row.off} fallback={<Press label={row.name} sub={row.key ?? row.sub} title={row.tip} off={row.off} by={NOTE} onPress={() => files.press(row)} />}>
          <Confirm alone label={row.name} sub={row.key ?? row.sub} title={row.tip} asks={row.asks === true} asked={row.asked} onPress={() => files.press(row)} />
        </Show>
      </div>
    )}</For>
  );
}

/** Quit, with the button that first stores an FX that is not stored. */
function Quit() {
  const { file, files, part } = useInside();
  const fx = part(createFx);
  return (
    <div data-quit>
      <Show when={fx.isUnstored()}>
        <div class="f-row"><Press label={`Save FX ${fx.name()}`} onPress={() => { files.setOpen(false); void fx.store(false); }} /></div>
      </Show>
      <Confirm colour="danger" label="Quit Bossylights" asked="Confirm Quit" asks={files.asksFirst(file.canRetry() || file.isGone() || fx.isUnstored())} onPress={() => void file.quit()} />
    </div>
  );
}

function Menu(props: { onImport: () => void; out: readonly Row[] }) {
  const { file, files, settings } = useInside();
  const { show, given, recent, copies } = files.rows();
  // Edit layout takes the place of the menu.
  onCleanup(() => { files.setOpen(false); files.give(undefined); });
  const says = () => (file.canRetry() ? undefined : file.trouble());
  return (
    <div class="f-over f-menu" role="dialog" aria-label="File">
      <div class="f-parts">
        <Show when={given()[0]?.tip}>{(path) => <div role="group" aria-label={fileOf(path())}><h3>{fileOf(path())}</h3><Rows each={given()} /></div>}</Show>
        <Rows each={show()} />
        <Show when={recent().length > 0}>
          <div role="group" aria-label="Recent shows"><h3>Recent shows</h3><Rows each={recent()} /></div>
        </Show>
        <Show when={copies().length > 0 || file.copyFailed()}>
          <div role="group" aria-label="Backups" class="f-copies">
            <h3>Backups</h3>
            <Facts of={[file.copyFailed() ? [["Backup", "not written"], ["Show file", "not changed"]] : [["Opens as", "new show"], [file.name() || "Show file", "no change"]]]} />
            <Rows each={copies()} />
          </div>
        </Show>
        <div><Rows each={[{ name: "Import a patch from a CSV file…", does: props.onImport }, ...props.out]} /></div>
        <div><Rows each={[{ name: "Settings…", key: SETTINGS_KEY, does: () => { settings.setOpen(true); } }]} /></div>
        <Quit />
      </div>
      <Show when={says() || files.note()}>
        <div class="f-notes">
          <Show when={says()}>{(text) => <p>{text()}</p>}</Show>
          <Show when={files.note()}>{(note) => <p id={NOTE} role={note().refused ? "alert" : "status"}>{note().says}</p>}</Show>
        </div>
      </Show>
    </div>
  );
}

/** The button File at the top, and its dialog. */
export function FileMenu() {
  const { failed, file, files: { give, isOpen, setOpen }, guide, importing, settings } = useInside();
  const out = createPatchOut();
  let box: HTMLDivElement | undefined;
  let input: HTMLInputElement | undefined;
  listen("pointerdown", ({ target }) => { if (!(target instanceof Node && box!.contains(target))) setOpen(false); });
  /** The menu bar of macOS sends its commands here, and each one is a press on its row: so it asks the same questions. With no engine, or in Edit layout, the page does not take the event. */
  const press = (event: Event, row: string) => {
    if (!file.ready()) return;
    event.preventDefault();
    pressRow(row);
  };
  const pressRow = (row: string) => {
    settings.setOpen(false);
    setOpen(true);
    const button = box!.querySelector<HTMLButtonElement>(`${row} button`);
    button?.click();
    button?.focus();
  };
  // With no page that takes Command Q, the app asks itself.
  const quit = (event: Event) => press(event, "[data-quit] [data-asks]");
  const menu = (event: Event) => {
    const { row } = (event as MenuEvent).detail;
    if (row !== "Guides") return press(event, `[data-row="${CSS.escape(row)}"]`);
    event.preventDefault();
    settings.setOpen(false);
    setOpen(false);
    guide.open();
  };
  const openGiven = async () => {
    const path = await takeShow()?.();
    if (!path) return;
    give(path);
    pressRow(`[data-row="${CSS.escape(path)}"]`);
  };
  /** A show file from the Finder. The app keeps it until the page takes it here: when the engine is ready, and after Edit layout. */
  const show = () => { if (file.ready()) openGiven().catch(failed); };
  createEffect(show);
  window.addEventListener("bossylights-quit", quit);
  window.addEventListener("bossylights-menu", menu);
  window.addEventListener("bossylights-show", show);
  onCleanup(() => { window.removeEventListener("bossylights-quit", quit); window.removeEventListener("bossylights-menu", menu); window.removeEventListener("bossylights-show", show); });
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
