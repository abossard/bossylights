// The cells of a page: pure functions. A page is { name, columns, rows, cells }, and `cells` has for the number of its first cell each button or control. A `size` of [columns, rows] makes it larger.
// The numbers go from the left to the right, row by row. So a page of 8 x 8 has the numbers of the pads of the controller.
import * as grid from "./grid.js";
export const sizeOf = (page) => [page.columns ?? 8, page.rows ?? 8];
export const LIMITS = [4, 12];
/** The smallest size, and the size that a new one gets. */
const SIZES = { fader: [[1, 1], [1, 3]], master: [[1, 1], [1, 3]], position: [[2, 2], [2, 2]], tempo: [[1, 1], [1, 1]], go: [[1, 1], [2, 1]], speed: [[2, 1], [2, 1]] };
export const kindOf = (cell) => cell?.control ?? (cell?.press === "Fader" ? "fader" : "button");
export const least = (cell) => SIZES[kindOf(cell)]?.[0] ?? [1, 1];
export const usual = (cell) => cell.size ?? SIZES[kindOf(cell)]?.[1] ?? [1, 1];
/** The place of a cell with something in it: [column, row, columns, rows]. */
export const rectOf = (page, n) => { const [columns] = sizeOf(page); return [n % columns, Math.floor(n / columns), ...(page.cells[n]?.size ?? [1, 1])]; };
/** The number of the button that covers cell `n`, or undefined when the cell is free. */
export const coverOf = (page, n) => { const [columns] = sizeOf(page), x = n % columns, y = Math.floor(n / columns), hit = Object.keys(page.cells).find((k) => { const [c, r, w, h] = rectOf(page, Number(k)); return x >= c && x < c + w && y >= r && y < r + h; }); return hit === undefined ? undefined : Number(hit); };
/** The free cells. */
export const freeOf = (page) => { const [columns, rows] = sizeOf(page), taken = new Set(); for (const k of Object.keys(page.cells)) { const [c, r, w, h] = rectOf(page, Number(k)); for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) taken.add(y * columns + x); } return Array.from({ length: columns * rows }, (_, n) => n).filter((n) => !taken.has(n)); };

// The rules for making room are those of the widgets. Here each button keeps its size, so its minimum is its size.
const layoutOf = (page, columns = sizeOf(page)[0], rows = sizeOf(page)[1]) => ({ columns, rows, widgets: Object.keys(page.cells).map((n) => ({ widget: n, at: rectOf(page, Number(n)) })) });
const own = (widget, layout) => grid.find(layout, widget)?.at.slice(2) ?? [1, 1];
/** The cells of a layout, with their new numbers. `to(n)`: the new number of an old one. */
function cellsOf(page, layout) {
  const cells = {}, moves = {}; for (const { widget, at: [c, r, w, h] } of layout.widgets) { const n = r * layout.columns + c, { size, ...cell } = page.cells[widget]; cells[n] = { ...cell, ...(w * h > 1 ? { size: [w, h] } : {}) }; moves[widget] = n; }
  return { cells, to: (n) => moves[n] };
}
const put = (page, n, at) => { const got = grid.place(layoutOf(page), String(n), at, (widget, layout) => (widget === String(n) ? [1, 1] : own(widget, layout))); return got.layout ? cellsOf(page, got.layout) : { why: "There is not enough space on the page" }; };
/** A button gets a new size, and the others make room. */
export function resize(page, n, [w, h]) {
  const [columns, rows] = sizeOf(page), [c, r] = rectOf(page, n), need = least(page.cells[n]); if (w < need[0] || h < need[1]) return { why: `It needs ${need.join(" x ")} cells or more` };
  return c + w > columns || r + h > rows ? { why: "The page ends here" } : put(page, n, [c, r, w, h]);
}
/** A button goes to another cell. 2 of the same size change places, else the others make room. */
export function move(page, from, to) {
  const [columns, rows] = sizeOf(page), [, , w, h] = rectOf(page, from), over = coverOf(page, to), other = over !== undefined && over !== from && rectOf(page, over);
  if (other && other[2] === w && other[3] === h) { const cells = { ...page.cells, [from]: page.cells[over], [over]: page.cells[from] }; return { cells, to: (n) => (n === from ? over : n === over ? from : n) }; }
  return put(page, from, [Math.min(to % columns, columns - w), Math.min(Math.floor(to / columns), rows - h), w, h]);
}
/** The size that `cell` can have in the free cells from `n` on: its usual one, else a smaller one, or null. */
export function fitAt(page, n, cell) {
  const layout = layoutOf(page), [columns] = sizeOf(page), [w, h] = usual(cell), min = least(cell), at = (x, y) => [n % columns, Math.floor(n / columns), x, y];
  for (let y = h; y >= min[1]; y--) for (let x = w; x >= min[0]; x--) if (grid.fits(layout, at(x, y))) return [x, y]; return null;
}
/** The first cell where `cell` fits, in its usual size when there is such a place. `from`: the search starts there. */
export function nextFor(page, cell, from = 0) { const all = freeOf(page), free = [...all.filter((n) => n >= from), ...all.filter((n) => n < from)], full = usual(cell).join(); return free.find((n) => fitAt(page, n, cell)?.join() === full) ?? free.find((n) => fitAt(page, n, cell)); }
/** Another number of columns and rows. Each button keeps its cell, and those outside go to the nearest free cells. `moved`: how many. */
export function regrid(page, columns, rows) {
  const all = layoutOf(page, columns, rows).widgets, inside = ({ at: [c, r, w, h] }) => c + w <= columns && r + h <= rows; let layout = { columns, rows, widgets: all.filter(inside) }; const out = all.filter((x) => !inside(x)).sort((a, b) => b.at[2] * b.at[3] - a.at[2] * a.at[3]);
  for (const { widget, at: [c, r, w, h] } of out) {
    let best = null; for (let y = 0; y + h <= rows; y++) for (let x = 0; x + w <= columns; x++) { const far = Math.abs(x - c) + Math.abs(y - r); if ((!best || far < best[0]) && grid.fits(layout, [x, y, w, h])) best = [far, [x, y, w, h]]; }
    if (!best) return { why: `The buttons need more than ${columns} x ${rows} cells` }; layout = { ...layout, widgets: [...layout.widgets, { widget, at: best[1] }] };
  }
  return { ...cellsOf(page, layout), columns, rows, moved: out.length };
}
