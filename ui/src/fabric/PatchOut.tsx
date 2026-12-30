// The patch as a table that goes out: to a file, or to paper.
import { createSignal, For, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { Row } from "./files";
import { rowsOut, textOfCells, TITLES_OUT } from "./sheet";
import { useInside } from "./store";
import { createWaiting, rowsOf } from "./waiting";

/** Asks where the file goes, and writes it. The app gives this function to its page. The answer is false after Cancel. */
type Save = (name: string, text: string) => Promise<boolean>;
const saveNow = () => (window as Window & { __BOSSYLIGHTS_SAVE_TABLE__?: Save }).__BOSSYLIGHTS_SAVE_TABLE__;
/** A browser puts the file into the folder for downloads. */
const download: Save = async (name, text) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
  return true;
};

/** What is on the paper. `was`: the settings that the real fixture still has. */
interface Paper {
  show: string;
  time: string;
  rows: readonly { cells: readonly string[]; was: string }[];
}

export function createPatchOut() {
  const { all, file, files, part, say } = useInside();
  const { of: waiting } = part(createWaiting);
  const [paper, setPaper] = createSignal<Paper>();
  const rows = () => rowsOut(all("Fixture"), all("Group"));
  const off = () => (all("Fixture").length === 0 ? "The show has no fixtures" : undefined);

  const save = async () => {
    files.setOpen(false);
    const [name, table] = [`${file.name()}, patch.csv`, rows()];
    const isSaved = await (saveNow() ?? download)(name, textOfCells([TITLES_OUT, ...table.map(({ cells }) => cells)]));
    if (isSaved) say(`${name}: ${table.length} ${table.length === 1 ? "fixture" : "fixtures"}`);
  };
  const print = () => {
    files.setOpen(false);
    const wasOf = (id: number) => { const change = waiting(id); return change ? rowsOf(change).map(({ was }) => was).join(", ") : ""; };
    setPaper({ show: file.name(), time: new Date().toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" }), rows: rows().map(({ id, cells }) => ({ cells, was: wasOf(id) })) });
    window.print();
  };
  return { paper, rows: (): Row[] => [{ name: "Export the patch as a CSV file…", off: off(), does: save }, { name: "Print the patch…", off: off(), does: print }] };
}

/** The table on the paper. The screen never shows it, and it stays until the next print, because the app prints after `print` ended. */
export function Printed(props: { paper: Paper | undefined }) {
  /** The column Was is after the address. */
  const withWas = (cells: readonly string[], was: string) => [...cells.slice(0, 3), was, ...cells.slice(3)];
  return (
    <Show when={props.paper}>
      {(paper) => (
        <Portal>
          <section class="f-paper" aria-label="Printed patch">
            <h1>{paper().show}</h1>
            <p>{paper().time}</p>
            <table>
              <thead><tr><For each={withWas(TITLES_OUT, "Was")}>{(title) => <th>{title}</th>}</For></tr></thead>
              <tbody><For each={paper().rows}>{({ cells, was }) => <tr><For each={withWas(cells, was)}>{(cell) => <td>{cell}</td>}</For></tr>}</For></tbody>
            </table>
          </section>
        </Portal>
      )}
    </Show>
  );
}
