// A layout: a grid with a place for each widget. Calculations only.

export type Area = readonly [column: number, row: number, columns: number, rows: number];
/** A widget in a layout. A layout can have a widget 2 times, so `key` tells them apart. */
export interface Placed {
  key: number;
  widget: string;
  at: Area;
}
/** `of` is the name of the layout of the desk that this one takes the place of. The dock has none. */
export interface Layout {
  of?: string;
  columns: number;
  rows: number;
  widgets: readonly Placed[];
}

const whole = (value: unknown, least: number, most: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= least && value <= most;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Whether an area is whole cells inside a grid. */
const isInside = (at: unknown, columns: number, rows: number): at is Area => {
  if (!Array.isArray(at) || at.length !== 4) return false;
  const [column, row, wide, high] = at as unknown[];
  return whole(column, 0, columns - 1) && whole(row, 0, rows - 1) && whole(wide, 1, columns - column) && whole(high, 1, rows - row);
};

/** The layout in the text of a stored screen, or nothing when the text is no layout: a client can store each text. */
export function read(text: string): Layout | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(value)) return undefined;
  const { dock, layout, of, columns, rows, widgets } = value;
  const kind = dock === 1 ? {} : layout === 1 && typeof of === "string" ? { of } : undefined;
  if (kind === undefined || !whole(columns, 4, 96) || !whole(rows, dock === 1 ? 2 : 4, dock === 1 ? 2 : 64) || !Array.isArray(widgets)) return undefined;
  const isPlaced = (each: unknown): each is Placed => isObject(each) && Number.isSafeInteger(each.key) && typeof each.widget === "string" && isInside(each.at, columns, rows);
  if (!widgets.every(isPlaced) || new Set(widgets.map(({ key }) => key)).size < widgets.length) return undefined;
  return { ...kind, columns, rows, widgets };
}

/** The cells that a widget needs in a grid. `least` counts the cells of a grid of 12 x 8, and in the dock those of 48 x 2. */
export const minimum = ([wide, high]: readonly [number, number], { of, columns, rows }: Layout): [number, number] =>
  of === undefined ? [Math.ceil((wide * columns) / 48), high] : [Math.ceil((wide * columns) / 12), Math.ceil((high * rows) / 8)];

const cross = (a: Area, b: Area): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** The first free place with the size `[wide, high]`, from the last row up. */
function free({ columns, rows }: Layout, taken: readonly Area[], [wide, high]: [number, number]): Area | undefined {
  for (let row = rows - high; row >= 0; row--) {
    for (let column = 0; column + wide <= columns; column++) {
      const at: Area = [column, row, wide, high];
      if (!taken.some((each) => cross(each, at))) return at;
    }
  }
  return undefined;
}

/**
 * A stored layout as the desk shows it: no widget covers another one, and none is smaller than it needs. A widget with such a place goes to a free one, or does not show when there is none.
 * `stays` are the widgets of the layout of the desk that the operator cannot remove. They get their places first, so they always show.
 */
export function settled(stored: Layout, stays: readonly Placed[], leastOf: (widget: string) => readonly [number, number]): Layout {
  const isStay = ({ widget }: Placed) => stays.some((each) => each.widget === widget);
  const last = Math.max(0, ...stored.widgets.map(({ key }) => key));
  const missing = stays.filter(({ widget }) => !stored.widgets.some((each) => each.widget === widget)).map((each, at) => ({ ...each, key: last + 1 + at }));
  const widgets: Placed[] = [];
  for (const each of [...stored.widgets.filter(isStay), ...missing, ...stored.widgets.filter((other) => !isStay(other))]) {
    const need = minimum(leastOf(each.widget), stored);
    const taken = widgets.map(({ at }) => at);
    const fits = isInside(each.at, stored.columns, stored.rows) && each.at[2] >= need[0] && each.at[3] >= need[1] && !taken.some((other) => cross(other, each.at));
    const at = fits ? each.at : free(stored, taken, need);
    if (at !== undefined) widgets.push({ ...each, at });
  }
  return { ...stored, widgets };
}
