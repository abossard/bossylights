// A layout: a grid with a place for each widget, and each rule for a change of it. Calculations only.

export type Area = readonly [column: number, row: number, columns: number, rows: number];
/** A widget in a layout. A layout can have a widget 2 times, so `key` tells them apart. `closed`: it is collapsed, and `at` is its place from before. */
export interface Placed {
  key: number;
  widget: string;
  at: Area;
  closed?: true;
}
/** What a layout is: the dock, one that takes the place of the layout `of` of the desk, or else an own layout of the operator. */
export interface Role {
  dock?: true;
  of?: string;
}
export interface Layout extends Role {
  columns: number;
  rows: number;
  /** The id of the page that its widget Page opens with. Without it, the page that is open stays. */
  page?: number | undefined;
  /** While the layout shows, a MIDI controller is the control surface of the programmer. Without it, its pads and faders play the page. The operator changes it in Edit screen. A new screen does not have it. */
  controller?: "programmer" | undefined;
  widgets: readonly Placed[];
}
/** The text of a stored screen. After a reset it has no widgets: the desk gives them. */
export type Stored = Layout | Role;

/** The smallest size of a widget: in the cells of a grid of 12 x 8, and in the dock in cells of 48 x 2. */
export type Least = (widget: string) => readonly [columns: number, rows: number];

/** The widget that stops a change: it cannot be smaller, or there is no room for it. `at` is where the operator looks. */
export interface Stop extends Placed {
  why: "small" | "full";
}
/** The layout after a change. With `stop` it is as near as possible to what the operator asked for, and the same layout when nothing is possible. */
export interface Result {
  layout: Layout;
  stop?: Stop;
}

/** How many columns and rows a layout can have. */
export const COLUMNS = [4, 96] as const;
export const ROWS = [4, 64] as const;
const DOCK_ROWS = [2, 2] as const;

const whole = (value: unknown, [least, most]: readonly [number, number]): value is number => typeof value === "number" && Number.isInteger(value) && value >= least && value <= most;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Whether an area is whole cells inside a grid. */
const isInside = (at: unknown, columns: number, rows: number): at is Area => {
  if (!Array.isArray(at) || at.length !== 4) return false;
  const [column, row, wide, high] = at as unknown[];
  return whole(column, [0, columns - 1]) && whole(row, [0, rows - 1]) && whole(wide, [1, columns - column]) && whole(high, [1, rows - row]);
};

/** What the text of a stored screen says, or nothing when it is no layout: a client can store each text. */
export function read(text: string): Stored | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(value)) return undefined;
  const { dock, layout, of, columns, rows, widgets, page, controller } = value;
  const role: Role | undefined = dock === 1 ? { dock: true } : layout !== 1 ? undefined : typeof of === "string" ? { of } : of === undefined ? {} : undefined;
  if (role === undefined) return undefined;
  if (widgets === undefined) return role.dock || role.of !== undefined ? role : undefined;
  if (!whole(columns, COLUMNS) || !whole(rows, role.dock ? DOCK_ROWS : ROWS) || !Array.isArray(widgets) || !(page === undefined || Number.isSafeInteger(page))) return undefined;
  // The dock has no side where a collapsed widget can wait.
  const isPlaced = (each: unknown): each is Placed =>
    isObject(each) && Number.isSafeInteger(each.key) && typeof each.widget === "string" && isInside(each.at, columns, rows) && (each.closed === undefined || (each.closed === true && !role.dock));
  if (!widgets.every(isPlaced) || new Set(widgets.map(({ key }) => key)).size < widgets.length) return undefined;
  return { ...role, columns, rows, widgets, ...(page !== undefined && { page: page as number }), ...(controller === "programmer" && { controller }) };
}

/** The text that `read` reads. */
export function write(stored: Stored): string {
  const role = stored.dock ? { dock: 1 } : { layout: 1, of: stored.of };
  if (!("widgets" in stored)) return JSON.stringify(role);
  const { columns, rows, widgets, page, controller } = stored;
  return JSON.stringify({ ...role, columns, rows, page, controller, widgets: widgets.map(({ key, widget, at, closed }) => ({ key, widget, at, closed })) });
}

const keep = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));

/** The cells that a widget needs in a grid. */
function minimum(widget: string, { dock, columns, rows }: Layout, least: Least): [columns: number, rows: number] {
  const [wide, high] = least(widget);
  return dock ? [keep(Math.ceil((wide * columns) / 48), 1, columns), keep(high, 1, rows)] : [keep(Math.ceil((wide * columns) / 12), 1, columns), keep(Math.ceil((high * rows) / 8), 1, rows)];
}

const cross = (a: Area, b: Area): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const cellsOf = ({ at }: Placed) => at[2] * at[3];
const largestFirst = (a: Placed, b: Placed) => cellsOf(b) - cellsOf(a);
const allOf = ({ columns, rows }: Layout): Area => [0, 0, columns, rows];

/** The widgets that have cells of the grid. */
export const opened = ({ widgets }: Layout) => widgets.filter(({ closed }) => !closed);
/** The place of the largest widget and of what is below it. */
export const below = (layout: Layout): Area => {
  const [column, row, columns] = opened(layout).sort(largestFirst)[0]?.at ?? [0, 0, layout.columns, 0];
  return [column, row, columns, layout.rows - row];
};
/** The collapsed widgets at 1 side of the grid. */
export const closedAt = ({ widgets }: Layout, side: "left" | "right") => widgets.filter(({ closed, at }) => closed && (at[0] === 0 ? "left" : "right") === side);

const find = ({ widgets }: Layout, key: number) => widgets.find((each) => each.key === key)!;
const nextKey = ({ widgets }: Layout) => Math.max(0, ...widgets.map(({ key }) => key)) + 1;
/** The layout with the widgets `changed` in place of those with the same keys. A new one comes at the end. */
const put = (layout: Layout, changed: readonly Placed[]): Layout => ({
  ...layout,
  widgets: [...layout.widgets.map((each) => changed.find(({ key }) => key === each.key) ?? each), ...changed.filter(({ key }) => !layout.widgets.some((each) => each.key === key))],
});

/** The area `at`, not smaller than `need` and inside the grid. */
function inside([column, row, wide, high]: Area, need: readonly [number, number], { columns, rows }: Layout): Area {
  const size = [keep(wide, need[0], columns), keep(high, need[1], rows)] as const;
  return [keep(column, 0, columns - size[0]), keep(row, 0, rows - size[1]), ...size];
}

/** The free place in the area `within` that keeps the most cells of `old`, and then the nearest one. */
function room(within: Area, taken: readonly Area[], old: Area, need: readonly [number, number]): Area | undefined {
  /** Each free place that cannot be larger has the edges of other widgets. */
  const edges = (axis: 0 | 1) => {
    const [from, to] = [within[axis], within[axis] + within[axis + 2]!];
    return [...new Set([from, to, ...taken.flatMap((at) => [at[axis], at[axis] + at[axis + 2]!])])].filter((edge) => edge >= from && edge <= to);
  };
  const [columns, rows] = [edges(0), edges(1)];
  let [best, most]: [Area | undefined, number] = [undefined, -Infinity];
  for (const left of columns) for (const right of columns) {
    if (right - left < need[0]) continue;
    for (const top of rows) for (const bottom of rows) {
      if (bottom - top < need[1] || taken.some((each) => cross(each, [left, top, right - left, bottom - top]))) continue;
      const [wide, high] = [keep(old[2], need[0], right - left), keep(old[3], need[1], bottom - top)];
      const at: Area = [keep(old[0], left, right - wide), keep(old[1], top, bottom - high), wide, high];
      const score = wide * high * 1000 - Math.abs(at[0] - old[0]) - Math.abs(at[1] - old[1]);
      if (score > most) [best, most] = [at, score];
    }
  }
  return best;
}

/** Puts a widget at a place. Those below it go to a free place, and get smaller when they must. `stay`: they first try the rest of their own cells. */
function place(layout: Layout, { key, widget, at }: Placed, least: Least, stay = false): Result {
  const to = inside(at, minimum(widget, layout, least), layout);
  const others = opened(layout).filter((each) => each.key !== key);
  const below = others.filter((each) => cross(each.at, to)).sort(largestFirst);
  const free = others.filter((each) => !below.includes(each)).map((each) => each.at);
  const lay = (inOrder: readonly Placed[]): Result => {
    const moved: Placed[] = [{ key, widget, at: to }];
    for (const each of inOrder) {
      const need = minimum(each.widget, layout, least);
      const taken = [...free, ...moved.map((other) => other.at)];
      const place = (stay ? room(each.at, taken, each.at, need) : undefined) ?? room(allOf(layout), taken, each.at, need);
      if (!place) return { layout, stop: { ...each, at: to, why: "full" } };
      moved.push({ ...each, at: place });
    }
    return { layout: put(layout, moved) };
  };
  const result = lay(below);
  // The large ones can leave no room for a small one. Then the smallest one goes first.
  return result.stop ? lay([...below].reverse()) : result;
}

/** Moves a widget by a number of cells. */
export function move(layout: Layout, key: number, by: readonly [columns: number, rows: number], least: Least): Result {
  const placed = find(layout, key);
  const [column, row, wide, high] = placed.at;
  return place(layout, { ...placed, at: [column + by[0], row + by[1], wide, high] }, least);
}

/** Changes the size of a widget: the cell `to` is its last one. It stops at its minimum. */
export function resize(layout: Layout, key: number, to: readonly [column: number, row: number], least: Least): Result {
  const placed = find(layout, key);
  const [column, row] = placed.at;
  const need = minimum(placed.widget, layout, least);
  const [wide, high] = [Math.min(to[0] + 1, layout.columns) - column, Math.min(to[1] + 1, layout.rows) - row];
  const at: Area = [column, row, Math.max(wide, need[0]), Math.max(high, need[1])];
  const result = place(layout, { ...placed, at }, least);
  return result.stop || (wide >= need[0] && high >= need[1]) ? result : { ...result, stop: { ...placed, at, why: "small" } };
}

/** A widget from the list, with `cell` in its middle. One that the layout has moves there with its size. A new one has 2 times its minimum. */
export function bring(layout: Layout, widget: string, cell: readonly [column: number, row: number], least: Least): Result {
  const there = layout.widgets.find((each) => each.widget === widget);
  const need = minimum(widget, layout, least);
  const [wide, high] = there ? [there.at[2], there.at[3]] : [Math.min(2 * need[0], layout.columns), Math.min(2 * need[1], layout.rows)];
  return place(layout, { key: there?.key ?? nextKey(layout), widget, at: [cell[0] - (wide >> 1), cell[1] - (high >> 1), wide, high] }, least);
}

/** A new widget in the largest free place, or else in a half of the widget that is the most above its minimum. */
export function add(layout: Layout, widget: string, least: Least): Result {
  const need = minimum(widget, layout, least);
  const added = (at: Area): Placed => ({ key: nextKey(layout), widget, at });
  const free = room(allOf(layout), opened(layout).map(({ at }) => at), allOf(layout), need);
  if (free) return place(layout, added(free), least);
  const spare = (each: Placed) => cellsOf(each) / minimum(each.widget, layout, least).reduce((columns, rows) => columns * rows);
  for (const { at: [column, row, columns, rows] } of opened(layout).sort((a, b) => spare(b) - spare(a))) {
    if (columns < need[0] || rows < need[1]) continue;
    const [wide, high] = [Math.max(need[0], columns >> 1), Math.max(need[1], rows >> 1)];
    const halves: Area[] = [[column + columns - wide, row, wide, rows], [column, row + rows - high, columns, high]];
    for (const at of halves) {
      const result = place(layout, added(at), least);
      if (!result.stop) return result;
    }
  }
  return { layout, stop: { ...added(allOf(layout)), why: "full" } };
}

/** The widgets on 1 side of a free area take its cells when together they cover this side: those at its right, then left, below and above. */
function fill(layout: Layout, hole: Area): Layout {
  for (const [axis, after] of [[0, true], [0, false], [1, true], [1, false]] as const) {
    const across = axis === 0 ? 1 : 0;
    const side = opened(layout).filter(({ at }) =>
      (after ? at[axis] === hole[axis] + hole[axis + 2]! : at[axis] + at[axis + 2]! === hole[axis]) && at[across] >= hole[across] && at[across] + at[across + 2]! <= hole[across] + hole[across + 2]!);
    if (side.reduce((sum, { at }) => sum + at[across + 2]!, 0) !== hole[across + 2]) continue;
    return put(layout, side.map((each) => ({ ...each, at: span(each.at, axis, after ? hole[axis] : each.at[axis], each.at[axis + 2]! + hole[axis + 2]!) })));
  }
  return layout;
}
/** `at` with another start and another size on 1 axis: 0 for columns, 1 for rows. */
const span = ([column, row, wide, high]: Area, axis: 0 | 1, start: number, size: number): Area => (axis === 0 ? [start, row, size, high] : [column, start, wide, size]);

export function remove(layout: Layout, key: number): Layout {
  const { at, closed } = find(layout, key);
  const without = { ...layout, widgets: layout.widgets.filter((each) => each.key !== key) };
  return closed ? without : fill(without, at);
}

/** The side where a widget can collapse. One that is wider than half of the grid cannot. */
export const sideOf = ({ dock, columns }: Layout, { at: [column, , wide] }: Placed): "left" | "right" | undefined =>
  dock || wide * 2 > columns ? undefined : column === 0 ? "left" : column + wide === columns ? "right" : undefined;

export function collapse(layout: Layout, key: number): Layout {
  const placed = find(layout, key);
  return fill(put(layout, [{ ...placed, closed: true }]), placed.at);
}

/** In a narrow window the screen Song starts without these widgets at its side, so that the buttons of the page keep room for their names. */
const NARROW: Readonly<Record<string, readonly string[]>> = { Song: ["rig", "songCues"] };

/** The name under which the desk keeps that he expanded a widget of `NARROW`, or nothing for another widget. */
export const narrowName = ({ of }: Layout, { widget }: Placed): string | undefined => (of !== undefined && NARROW[of]?.includes(widget) ? `${of} ${widget}` : undefined);

/** `layout` as a narrow window shows it: the widgets of `NARROW` are collapsed, without those that he expanded. The stored layout stays. */
export const narrowed = (layout: Layout, expanded: ReadonlySet<string>): Layout =>
  layout.widgets.reduce((now, placed) => {
    const name = narrowName(layout, placed);
    return name !== undefined && !expanded.has(name) && !placed.closed && sideOf(now, find(now, placed.key)) ? collapse(now, placed.key) : now;
  }, layout);

/** A collapsed widget goes back to its place. A widget that then has no room collapses. */
export function expand(layout: Layout, key: number, least: Least): Result {
  const result = place(layout, find(layout, key), least, true);
  return result.stop ? expand(put(layout, [{ ...find(layout, result.stop.key), closed: true }]), key, least) : result;
}

/** A line between widgets, from one cell to another: a column (`axis` 0) or a row (1). Its widgets are `before` and `after` it. */
export interface Border {
  axis: 0 | 1;
  line: number;
  from: number;
  to: number;
  before: readonly number[];
  after: readonly number[];
}

/** All widgets that touch along a line are 1 border. */
export function borders(layout: Layout): Border[] {
  return ([0, 1] as const).flatMap((axis) => {
    const across = axis === 0 ? 1 : 0;
    return [...new Set(opened(layout).map(({ at }) => at[axis]))].flatMap((line) => {
      const found: Array<Border & { before: number[]; after: number[] }> = [];
      const beside = opened(layout).filter(({ at }) => at[axis] === line || at[axis] + at[axis + 2]! === line).sort((a, b) => a.at[across] - b.at[across]);
      for (const { key, at } of beside) {
        const [from, to] = [at[across], at[across] + at[across + 2]!];
        let border = found.at(-1);
        if (!border || from >= border.to) found.push((border = { axis, line, from, to, before: [], after: [] }));
        border.to = Math.max(border.to, to);
        border[at[axis] === line ? "after" : "before"].push(key);
      }
      return found.filter(({ before, after }) => before.length > 0 && after.length > 0);
    });
  });
}

/** Moves a border to the line `to`, or as near as its widgets can go. */
export function moveBorder(layout: Layout, { axis, line, before, after }: Border, to: number, least: Least): Result {
  let now = layout;
  for (let step = 1; step <= Math.abs(to - line); step++) {
    const at = line + step * Math.sign(to - line);
    const moved = [
      ...before.map((key) => find(now, key)).map((each) => ({ ...each, at: span(each.at, axis, each.at[axis], at - each.at[axis]) })),
      ...after.map((key) => find(now, key)).map((each) => ({ ...each, at: span(each.at, axis, at, each.at[axis] + each.at[axis + 2]! - at) })),
    ];
    const small = moved.find((each) => each.at[axis + 2]! < minimum(each.widget, now, least)[axis]);
    if (small) return { layout: now, stop: { ...find(now, small.key), why: "small" } };
    const next = put(now, moved);
    const full = moved.find((each) => opened(next).some((other) => other.key !== each.key && cross(other.at, each.at)));
    if (full) return { layout: now, stop: { ...find(now, full.key), why: "full" } };
    now = next;
  }
  return { layout: now };
}

/** Another number of columns and rows. Each edge goes to the nearest line, so widgets that touch still touch. One that is then below its minimum gets it, and the others make room. */
export function regrid(layout: Layout, columns: number, rows: number, least: Least): Result {
  const near = (at: Area): Area => {
    const line = (from: number, was: number, now: number) => Math.round((from * now) / was);
    const [left, right] = [at[0], at[0] + at[2]].map((column) => line(column, layout.columns, columns)) as [number, number];
    const [top, bottom] = [at[1], at[1] + at[3]].map((row) => line(row, layout.rows, rows)) as [number, number];
    return [left, top, right - left, bottom - top];
  };
  const sized = { ...layout, columns, rows };
  let now: Layout = { ...sized, widgets: layout.widgets.map((each) => ({ ...each, at: each.closed ? inside(near(each.at), minimum(each.widget, sized, least), sized) : near(each.at) })) };
  for (const { key } of opened(now)) {
    const placed = find(now, key);
    const [wide, high] = minimum(placed.widget, now, least);
    if (placed.at[2] >= wide && placed.at[3] >= high) continue;
    const { layout: next, stop } = place(now, placed, least);
    if (stop) return { layout, stop };
    now = next;
  }
  return { layout: now };
}

/**
 * A stored layout as the desk shows it: no widget covers another one, and none is smaller than it needs. A widget with such a place goes to a free one. With none it is collapsed, and in the dock it does not show.
 * `stays` are the widgets of the dock that the operator cannot remove. They get their places first, so they always show.
 */
export function settled(stored: Layout, stays: readonly Placed[], least: Least): Layout {
  const isStay = ({ widget }: Placed) => stays.some((each) => each.widget === widget);
  const missing = stays.filter(({ widget }) => !stored.widgets.some((each) => each.widget === widget)).map((each, at) => ({ ...each, key: nextKey(stored) + at }));
  const widgets: Placed[] = [];
  for (const each of [...stored.widgets.filter(isStay), ...missing, ...stored.widgets.filter((other) => !isStay(other))]) {
    if (each.closed) {
      widgets.push(each);
      continue;
    }
    const need = minimum(each.widget, stored, least);
    const taken = opened({ ...stored, widgets }).map(({ at }) => at);
    const fits = isInside(each.at, stored.columns, stored.rows) && each.at[2] >= need[0] && each.at[3] >= need[1] && !taken.some((other) => cross(other, each.at));
    const at = fits ? each.at : room(allOf(stored), taken, each.at, need);
    if (at) widgets.push({ ...each, at });
    else if (!stored.dock) widgets.push({ ...each, closed: true });
  }
  return { ...stored, widgets };
}
