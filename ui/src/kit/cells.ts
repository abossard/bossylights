// The cells of a table that he types in, and where Tab and Return go from them. A cell is an `InPlace` in a row. This file knows only the page.

/** A row with cells: of a table, or a part with the attribute `data-row`, for example a cue of the Cue stack. */
const ROW = "tr, [data-row]";
const CELL = ".k-in-place";
/** An `InPlace` hears it and opens. */
export const OPEN = "open";

const cellsIn = (row: Element) => [...row.querySelectorAll<HTMLElement>(CELL)];
const rowsAround = (row: Element) => [...row.parentElement!.children].filter((each) => each.matches(ROW));
const open = (cell: HTMLElement) => void cell.dispatchEvent(new CustomEvent(OPEN));
/** What selects a row: the row, or the option in it. */
const selectorOf = (row: Element) => (row.matches("[aria-selected]") ? row : row.querySelector("[aria-selected]")) as HTMLElement | null;

/** Selects a row that is not selected, as an arrow does. A selected row keeps the selection that it is in. */
function select(row: Element) {
  const selector = selectorOf(row);
  if (selector && selector.getAttribute("aria-selected") !== "true") selector.focus();
}

/** The times of a row, `data-times`: from a time, Tab goes to the next time and not to a name. */
const TIMES = "[data-times]";

/** Opens the cell that `pick` finds, in the first of `rows` that has one. A row can have its cells only when it is selected, so each one is selected before it is read. With no such cell, `from` is selected again. */
function openIn(from: Element, rows: readonly Element[], pick: (cells: HTMLElement[]) => HTMLElement | undefined) {
  for (const row of rows) {
    select(row);
    const cell = pick(cellsIn(row));
    if (cell) return open(cell);
  }
  if (rows.length > 0) selectorOf(from)?.focus();
}

/** Tab and Shift Tab from a cell: the next one of its row, else of the next row. False: `from` is in no cell of a row, or no row comes after it, and then the Tab of the desk goes on to the field or the part beside the table. */
export function nextCell(from: Element, by: 1 | -1): boolean {
  const cell = from.closest<HTMLElement>(CELL);
  const row = cell?.closest(ROW);
  if (!cell || !row) return false;
  const among = cell.closest(TIMES) ? (cells: HTMLElement[]) => cells.filter((each) => each.closest(TIMES)) : (cells: HTMLElement[]) => cells;
  const here = among(cellsIn(row));
  const beside = here[here.indexOf(cell) + by];
  if (beside) open(beside);
  else {
    const rows = rowsAround(row);
    const at = rows.indexOf(row);
    const rest = by > 0 ? rows.slice(at + 1) : rows.slice(0, at).reverse();
    if (rest.length === 0) return false;
    openIn(row, rest, (cells) => among(cells).at(by > 0 ? 0 : -1));
  }
  return true;
}

/** Where Return goes after the value of `cell` is taken: the same cell of the next row. The caller closes its field, then calls the answer. Undefined: there is no next row. */
export function cellBelow(cell: HTMLElement): (() => void) | undefined {
  const row = cell.closest(ROW);
  if (!row) return undefined;
  // The column of a table, else the place among the cells of the row.
  const column = (of: HTMLElement, cells: HTMLElement[]) => of.closest("td")?.cellIndex ?? cells.indexOf(of);
  const here = column(cell, cellsIn(row));
  const rows = rowsAround(row);
  // A row of a table can be without this cell, for example a Bump has no Fade in. A row that is no row of a table has its cells only when it is selected.
  const below = rows.slice(rows.indexOf(row) + 1).filter((each) => each.tagName !== "TR" || cellsIn(each).some((other, _, cells) => column(other, cells) === here));
  return below.length > 0 ? () => openIn(row, below, (cells) => cells.find((other) => column(other, cells) === here)) : undefined;
}

/** Return on a row of a table: the cell with its name, `data-names`, opens. False: the row has no such cell. */
export function openName(row: Element): boolean {
  const cell = row.querySelector<HTMLElement>(`[data-names] ${CELL}`);
  if (cell) open(cell);
  return cell !== null;
}
