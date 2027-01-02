// Edit layout, and each change that the mouse makes to a layout or to the dock. The rules of the grid are in `grid.ts`, and `layouts.ts` stores the result.
import { batch, createEffect, createMemo, createSignal, on, untrack } from "solid-js";
import { WORDS } from "../refusals";
import { createDrag, listen, type Guard } from "./drag";
import { add, borders, bring, collapse, expand, move, moveBorder, narrowed, narrowName, regrid, remove, resize, write, type Border, type Layout, type Result, type Stop } from "./grid";
import type { LayoutRow, Layouts } from "./layouts";
import type { Tables } from "./tables";

export type Where = "layout" | "dock";
/**
 * | state | event                                          | next                            |
 * |-------|------------------------------------------------|---------------------------------|
 * | show  | the button +                                   | menu                            |
 * | menu  | the button +, Escape, a layout, or a reset     | show                            |
 * | menu  | a new layout                                   | edit                            |
 * | show  | Edit layout                                    | edit                            |
 * | edit  | + Add widget                                   | add                             |
 * | add   | + Add widget, Close, Escape                    | edit                            |
 * | edit  | Escape, or another layout shows                | show                            |
 * | each  | Done, or a fault                               | show                            |
 *
 * `menu` is the list of the layouts, or the widget `widget` that a button of the dock opens, and `at` the place of its button in the window, from 0 to 1. `add` is Edit layout with the list of the widgets.
 */
type Mode = { is: "show" } | { is: "menu"; at: number; widget?: string | undefined } | { is: "edit" } | { is: "add" };
type Cell = readonly [column: number, row: number];

/** Where the mouse is on a grid, in cells. The middle of a gap is on a line of the grid. */
function cellAt(element: Element, { columns, rows }: Layout, { clientX, clientY }: MouseEvent): Cell {
  const { left, top, width, height } = element.getBoundingClientRect();
  const gap = Number.parseFloat(getComputedStyle(element).columnGap);
  return [((clientX - left + gap / 2) * columns) / (width + gap), ((clientY - top + gap / 2) * rows) / (height + gap)];
}
const floor = ([column, row]: Cell): Cell => [Math.floor(column), Math.floor(row)];

export function createEdit(desk: { tables: Tables; layouts: Layouts; say: (text: string) => void; guarded: Guard; failed: (error: unknown) => void }) {
  const { tables, layouts } = desk;
  const { least } = layouts;
  const [mode, setMode] = createSignal<Mode>({ is: "show" });
  const editing = createMemo(() => mode().is === "edit" || mode().is === "add");
  /** What was stored before each change since the mode is on. Undo of the mode puts back only this, because the last change of the show can be of another client. */
  const [steps, setSteps] = createSignal<readonly { key: LayoutRow["key"]; stored: ReturnType<Layouts["stored"]> }[]>([]);
  /** What Undo of the mode took back, the next one at the end. A new change empties it. */
  const [undone, setUndone] = createSignal<ReturnType<typeof steps>>([]);
  const start = () => {
    setSteps([]);
    setUndone([]);
    setMode({ is: "edit" });
  };

  const rowOf = (where: Where) => (where === "dock" ? layouts.dock() : layouts.now());
  /** What a drag gives, while the mouse is down. */
  const [tried, setTried] = createSignal<{ where: Where; result: Result }>();
  const triedIn = (where: Where) => { const now = tried(); return now?.where === where ? now.result : undefined; };
  const narrow = window.matchMedia("(width < 64rem)");
  const [isNarrow, setNarrow] = createSignal(narrow.matches);
  narrow.addEventListener("change", () => setNarrow(narrow.matches));
  /** The widgets that the narrow window would collapse and that he expanded, until the window closes. */
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
  /** The stored layout as this window shows it. Edit screen shows the stored one. */
  const shownOf = createMemo(() => (isNarrow() && !editing() ? narrowed(rowOf("layout").layout, expanded()) : rowOf("layout").layout));
  const layoutOf = (where: Where) => triedIn(where)?.layout ?? (where === "layout" ? shownOf() : rowOf(where).layout);
  /** Keeps whether he expanded the widget `key`. It is true when the narrow window has a rule for it. */
  const keepExpanded = (key: number, isExpanded: boolean): boolean => {
    const { layout } = rowOf("layout");
    const name = narrowName(layout, layout.widgets.find((each) => each.key === key)!);
    if (name === undefined) return false;
    setExpanded((before) => new Set(isExpanded ? [...before, name] : [...before].filter((each) => each !== name)));
    return true;
  };

  const nameOf = (widget: string) => tables.widgets[widget]?.name ?? widget;
  const wordsOf = ({ why, widget }: Stop) => (why === "small" ? `${nameOf(widget)}: smallest size` : `${nameOf(widget)}: no space`);

  /** The end of a gesture: 1 change of the show, when the layout is another one. */
  const take = (where: Where, { layout, stop }: Result, quiet = false) => {
    const row = rowOf(where);
    if (stop) desk.say(wordsOf(stop));
    if (write(layout) === write(row.layout)) return;
    const step = { key: row.key, stored: layouts.stored(row.key) };
    if (!quiet) { setSteps((before) => [...before, step]); setUndone([]); }
    layouts.change(row.key, layout, quiet).then(({ why }) => why !== undefined && setSteps((before) => before.filter((each) => each !== step)), desk.failed);
  };

  const mouse = createDrag(desk.guarded);
  const grids: Partial<Record<Where, Element>> = {};
  /** The mouse goes down. `change` gives the layout for the cell where the mouse is. */
  const drag = (where: Where, change: (base: Layout, now: Cell, from: Cell) => Result) => desk.guarded((event: PointerEvent) => {
    const base = rowOf(where).layout;
    const from = cellAt(grids[where]!, base, event);
    mouse.start(event, {
      within: grids[where],
      onMove: (now) => setTried({ where, result: change(base, cellAt(grids[where]!, base, now), from) }),
      onDrop: () => batch(() => {
        take(where, tried()!.result);
        setTried(undefined);
      }),
      onCancel: () => setTried(undefined),
    });
  });
  // Another client, Undo or another layout: what he drags is no longer where he took it.
  createEffect(on(() => { const now = tried(); return now && write(rowOf(now.where).layout); }, (now, before) => { if (now !== undefined && before !== undefined && now !== before) mouse.cancel(); }));

  const end = () => {
    mouse.cancel();
    setMode({ is: "show" });
  };
  const show = (key: LayoutRow["key"]) => {
    setMode({ is: "show" });
    layouts.show(key);
  };
  const undo = () => {
    const last = steps().at(-1);
    if (!last) return desk.say(WORDS.NothingToUndo);
    setSteps((before) => before.slice(0, -1));
    setUndone((before) => [...before, { key: last.key, stored: layouts.stored(last.key) }]);
    layouts.putBack(last.key, last.stored, "Undo").catch(desk.failed);
  };
  const redo = () => {
    const next = undone().at(-1);
    if (!next) return desk.say(WORDS.NothingToRedo);
    setUndone((before) => before.slice(0, -1));
    setSteps((before) => [...before, { key: next.key, stored: layouts.stored(next.key) }]);
    layouts.putBack(next.key, next.stored, "Redo").catch(desk.failed);
  };
  // A press outside a menu closes it. A button that opens a menu has `data-opens`, and it opens and closes its menu itself.
  listen("pointerdown", ({ target }) => { if (mode().is === "menu" && !(target as Element).closest(".f-over, [data-opens]")) setMode({ is: "show" }); });
  return {
    mode, editing, canUndo: () => steps().length > 0, canRedo: () => undone().length > 0, start, end, layoutOf, nameOf,
    grid: (where: Where, element: Element) => { grids[where] = element; },
    /** The widget that stops the drag, with the reason. */
    stopIn: (where: Where) => { const stop = triedIn(where)?.stop; return stop && { at: stop.at, words: wordsOf(stop) }; },
    /** A drag is on: the list of the widgets covers the grid, so it goes until the drag ends. */
    dragging: mouse.isLifted,
    /** The page that the layout opens with, by its id. Without it, the open page stays. */
    opensWith: (page: number | undefined) => take("layout", { layout: { ...layouts.now().layout, page } }),
    /** What the pads and the faders of a MIDI controller do while the layout shows. */
    setPads: (controller: Layout["controller"]) => take("layout", { layout: { ...layouts.now().layout, controller } }),
    leave: () => { if (untrack(editing)) end(); },
    close: () => setMode((now) => (now.is === "add" ? { is: "edit" } : now.is === "menu" ? { is: "show" } : now)),
    toggleList: () => setMode((now) => ({ is: now.is === "add" ? "edit" : "add" })),
    /** Without `widget` it is the list of the layouts. */
    toggleMenu: (at: number, widget?: string) => setMode((now) => (now.is === "menu" && now.widget === widget ? { is: "show" } : { is: "menu", at, widget })),
    /** Whether the mode used a key. */
    press: (key: string): boolean => {
      const { is } = mode();
      if (key === "Esc" && tried()) mouse.cancel();
      else if (key === "Esc" && (is === "add" || is === "menu")) setMode({ is: is === "add" ? "edit" : "show" });
      else if (key === "Esc" && is === "edit") end();
      else if (key === "⌘Z" && editing()) undo();
      else if (key === "⇧⌘Z" && editing()) redo();
      else if (/^⌘[1-9]$/.test(key) && !editing()) {
        const row = layouts.list()[Number(key[1]) - 1];
        if (row) show(row.key);
      } else return false;
      return true;
    },
    undo, redo, show,
    /** Only a second one of a widget that stays can go. */
    canRemove: (where: Where, widget: string) => !tables.widgets[widget]?.stays || layoutOf(where).widgets.filter((each) => each.widget === widget).length > 1,
    move: (where: Where, key: number) => drag(where, (base, now, from) => {
      const [[column, row], [fromColumn, fromRow]] = [floor(now), floor(from)];
      return move(base, key, [column - fromColumn, row - fromRow], least);
    }),
    resize: (where: Where, key: number) => drag(where, (base, now) => resize(base, key, floor(now), least)),
    bring: (where: Where, widget: string) => drag(where, (base, now) => bring(base, widget, floor(now), least)),
    add: (where: Where, widget: string) => {
      const result = add(rowOf(where).layout, widget, least);
      take(where, result);
      if (!result.stop) desk.say(`Added: ${nameOf(widget)}`);
    },
    remove: (where: Where, key: number) => take(where, { layout: remove(rowOf(where).layout, key) }),
    regrid: (columns: number, rows: number) => take("layout", regrid(rowOf("layout").layout, columns, rows, least)),
    /** Why the screen cannot have this grid: a field then refuses the number, and shows the grid of now again. */
    whyNotGrid: (columns: number, rows: number) => { const { stop } = regrid(rowOf("layout").layout, columns, rows, least); return stop && wordsOf(stop); },
    // Outside of the mode.
    // A layout that a narrow window shows in another way has no borders to drag: they are not the ones of the stored layout.
    borders: () => (editing() || shownOf() !== rowOf("layout").layout ? [] : borders(layoutOf("layout"))),
    moveBorder: (border: Border) => drag("layout", (base, now) => moveBorder(base, border, Math.round(now[border.axis]), least)),
    /** To collapse or to expand a widget is no step of Undo. */
    collapse: (key: number) => { if (!keepExpanded(key, false) || !isNarrow()) take("layout", { layout: collapse(rowOf("layout").layout, key) }, true); },
    expand: (key: number) => {
      keepExpanded(key, true);
      if (rowOf("layout").layout.widgets.find((each) => each.key === key)?.closed) take("layout", expand(rowOf("layout").layout, key, least), true);
    },
    /** A new layout with the widgets of the one that shows, or with none, and its Edit layout. */
    make: (typed: string, isEmpty: boolean) => {
      const { layout } = rowOf("layout");
      layouts.make(layouts.nameFor(typed), { ...layout, ...(isEmpty && { widgets: [] }), controller: undefined }).then((made) => made && start(), desk.failed);
    },
  };
}
export type Edit = ReturnType<typeof createEdit>;
