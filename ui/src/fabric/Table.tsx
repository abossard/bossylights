import { createMemo, createSignal, For, type JSX } from "solid-js";
import { useFabric } from "./store";
import type { Holdable } from "./things";

/** A column. With `by`, a press on its title sorts the rows by it. */
export interface Column<T> {
  name: string;
  wide?: string;
  by?: (row: T) => string | number;
  /** Where the table is narrow, it hides the column: number 1 first. */
  hides?: 1 | 2;
  cell: (row: T) => JSX.Element;
}
interface TableProps<T> {
  label: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  /** The column that sorts the rows at first. Without it they keep their order. */
  sorted?: string;
  /** The rows are things of this kind: the operator can select them. */
  selects?: Holdable;
  /** What it says with no row. */
  none: string;
}

const compared = (a: string | number, b: string | number) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" }));

/** Things in rows. While a field in it is open, no row changes its place. */
export function Table<T extends { id: number }>(props: TableProps<T>) {
  const { hold, holdTwice, offer, reach, selected } = useFabric();
  let table: HTMLTableElement | undefined;
  const [sort, setSort] = createSignal({ name: props.sorted, down: false });
  const [isTyping, setTyping] = createSignal(false);
  const shown = createMemo<readonly T[]>((was) => {
    const { rows } = props;
    if (isTyping()) return [...was.filter((row) => rows.includes(row)), ...rows.filter((row) => !was.includes(row))];
    const { name, down } = sort();
    const by = props.columns.find((column) => column.name === name)?.by;
    if (!by) return rows;
    const sorted = [...rows].sort((a, b) => compared(by(a), by(b)));
    return down ? sorted.reverse() : sorted;
  }, []);
  const kind = props.selects;
  const row = () => (kind ? shown().map(({ id }) => ({ kind, id })) : []);
  if (kind) offer({ kind, element: () => table, row });
  const chosen = createMemo(() => new Set(kind && selected(kind).map(({ id }) => id)));
  const press = (id: number, event: PointerEvent) => {
    // A press in a control of the row is for this control.
    if (kind && !(event.target as Element).closest("input, button, [role='listbox']")) hold({ kind, id }, event, { row: row() });
  };
  return (
    <table class="f-table" aria-label={props.label} ref={(element) => { table = element; }} onFocusIn={(event) => { if (event.target.matches("input")) setTyping(true); }} onFocusOut={() => queueMicrotask(() => setTyping(table!.querySelector("input:focus") !== null))}>
      <colgroup><For each={props.columns}>{({ wide, hides }) => <col data-hides={hides} style={{ width: wide }} />}</For></colgroup>
      <thead>
        <tr>
          <For each={props.columns}>
            {({ name, by, hides }) => {
              const isSorted = () => sort().name === name;
              return (
                <th data-hides={hides} aria-sort={by && isSorted() ? (sort().down ? "descending" : "ascending") : undefined}>
                  {by ? <button type="button" onClick={() => setSort((was) => ({ name, down: was.name === name && !was.down }))}>{name}</button> : name}
                </th>
              );
            }}
          </For>
        </tr>
      </thead>
      <tbody>
        <For each={shown()} fallback={<tr role="presentation"><td role="presentation" colspan={props.columns.length}>{props.none}</td></tr>}>
          {(each) => (
            <tr aria-selected={kind && chosen().has(each.id)} tabindex={kind && -1} onFocus={() => kind && reach({ kind, id: each.id })} onPointerDown={(event) => press(each.id, event)} onDblClick={() => kind && holdTwice({ kind, id: each.id })}>
              <For each={props.columns}>{({ cell, hides }) => <td data-hides={hides}>{cell(each)}</td>}</For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}
