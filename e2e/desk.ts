// The new window of the desk, as an operator finds its parts: each one by its role and its name.
import { expect, type Locator, type Page } from "@playwright/test";
import { query, request } from "./api";
import { DRAWN_MS, isRed, pictureOf } from "./draws-3d";
import { pixelsAt } from "./layout";
import { fitted, settled } from "./settled";

/** The page of the new window, `ui/desk.html`. It loads `src/desk.tsx`. */
const DESK = "/desk.html";

/** The windows that the new window has room for. The first one is the window of the tests. */
export const WINDOWS = [
  { width: 1440, height: 860 },
  { width: 1728, height: 1000 },
  { width: 1280, height: 800 },
];

/** A place in the window, in whole pixels. */
export type Spot = { x: number; y: number };

/** Opens the new window on `engine` with the layout `layout`. The dev server answers the address of a page that it does not have with `index.html`, the old window: so the check of the script comes first. */
export async function openDesk(page: Page, engine: string, layout = "Patch") {
  await page.setViewportSize(WINDOWS[0]);
  const answer = await page.goto(`${DESK}?engine=ws://${engine}/api`);
  expect(await answer!.text(), `${DESK} is the page of the new window`).toContain("/src/desk.tsx");
  await expect(page.getByTestId("status")).toHaveText("connected");
  await showLayout(page, layout);
}

/** Shows the layout `name` with its button in the dock. */
export async function showLayout(page: Page, name: string) {
  const button = widgetOf(page, "Layouts").getByRole("button", { name, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** The names of the layouts in the order of their buttons. Command 1 to 9 shows a layout by its place here. */
export async function layoutsOf(page: Page): Promise<string[]> {
  return widgetOf(page, "Layouts").getByRole("button").evaluateAll((buttons) => buttons.filter((button) => button.hasAttribute("aria-pressed")).map((button) => button.getAttribute("aria-label")!));
}

/** The widget `name`, for example "DMX map": a region with its name, in the layout or in the dock. */
export const widgetOf = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** The line of actions: the widget Actions. It says what the actions work on, and why one does not work. */
export const lineOf = (page: Page) => widgetOf(page, "Actions");

/** The button of the action `name` in the line of actions, for example "Move". */
export const actionOf = (page: Page, name: string) => lineOf(page).getByRole("button", { name, exact: true });

/** The middle of `locator`. A press there with the mouse also reaches a control that is off. */
export async function middleOf(locator: Locator): Promise<Spot> {
  await locator.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await locator.boundingBox())!;
  return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
}

/** The middle of the channel `address` of `universe` in the DMX map, or in `map` when the layout has more than 1. The group "Universe 1" is the area of its 512 channels: 8 lines with 64 channels each. */
export async function spotOf(page: Page, universe: number, address: number, map = widgetOf(page, "DMX map")): Promise<Spot> {
  const area = map.getByRole("group", { name: `Universe ${universe}`, exact: true });
  await area.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await area.boundingBox())!;
  const [column, line] = [(address - 1) % 64, Math.floor((address - 1) / 64)];
  return { x: Math.round(x + ((column + 0.5) * width) / 64), y: Math.round(y + ((line + 0.5) * height) / 8) };
}

/** The place of a widget on a grid, in cells from 0. */
export type Area = readonly [column: number, row: number, columns: number, rows: number];

/** Where the cells of a grid are in the window. */
export interface Cells {
  /** The box of an area, in pixels. */
  boxOf(area: Area): { left: number; top: number; right: number; bottom: number };
  /** The middle of a cell. */
  middle(column: number, row: number): Spot;
  /** The place on the line before `column`, in the middle of the gap, at the height of the middle of `row`. */
  columnLine(column: number, row: number): Spot;
  /** The place on the line above `row`, in the middle of the gap, over the middle of `column`. */
  rowLine(row: number, column: number): Spot;
}

/** The space between 2 cells, in pixels: `--gap` of the new window, 0.375rem. */
const GAP = 6;

/** Calculates the cells of `grid` from its size, for a number of columns and rows. All cells have the same size, and a gap is between them. */
export async function cellsOf(grid: Locator, columns: number, rows: number): Promise<Cells> {
  const { x, y, width, height } = await grid.evaluate((element) => {
    const [box, style] = [element.getBoundingClientRect(), getComputedStyle(element)];
    const [left, top, right, bottom] = [style.paddingLeft, style.paddingTop, style.paddingRight, style.paddingBottom].map(parseFloat) as [number, number, number, number];
    return { x: box.x + left, y: box.y + top, width: box.width - left - right, height: box.height - top - bottom };
  });
  const [wide, high] = [(width + GAP) / columns, (height + GAP) / rows];
  const spot = (column: number, row: number, across: number, down: number): Spot => ({ x: Math.round(x + column * wide - across), y: Math.round(y + row * high - down) });
  return {
    boxOf: ([column, row, wideOf, highOf]) => ({ left: x + column * wide, top: y + row * high, right: x + (column + wideOf) * wide - GAP, bottom: y + (row + highOf) * high - GAP }),
    middle: (column, row) => spot(column + 0.5, row + 0.5, GAP / 2, GAP / 2),
    columnLine: (column, row) => spot(column, row + 0.5, GAP / 2, GAP / 2),
    rowLine: (row, column) => spot(column + 0.5, row, GAP / 2, GAP / 2),
  };
}

/** Drags with the mouse from `from` to `to`. `held` runs at `to`, before the button of the mouse comes up. */
export async function drag(page: Page, from: Spot, to: Spot, held: () => Promise<void> = async () => {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await held();
  await page.mouse.up();
}

/**
 * `control` has the frame: it takes the keys, and the line of the frame is around it. This is the control that Enter uses.
 * The browser gives `:focus-visible` to a control that got the keyboard with a key, and the new window draws the line for it.
 */
export async function expectFrame(control: Locator, why: string) {
  await expect(control, `the frame ${why}`).toBeFocused();
  await expect(control, `the line of the frame ${why}`).toHaveCSS("outline", /^rgb\(244, 239, 230\) solid 3px$/);
}

/** No control has the frame, for example after a press with the mouse. */
export const expectNoFrame = (page: Page, why: string) => expect(page.locator(":focus-visible"), `no frame ${why}`).toHaveCount(0);

/** A control in `part`, for example in a widget, has the frame. */
export const expectFrameIn = (part: Locator, why: string) => expect(part.locator(":focus-visible"), `the frame ${why}`).toHaveCount(1);

/**
 * Nothing of the widgets `names` is cut, also when a widget is there 2 times: each one is in the window, no part of it is wider than the widget, each control is in the box of its widget, and each word of a control is in the box of the control.
 * A fixture in the DMX map and a type in the fixture library can be below the edge of the widget, because these lists scroll, and the name can be cut.
 * The other controls of these lists, for example a maker, and the controls of Fixture details can be below the edge too, but their words are not cut.
 */
export async function expectWhole(page: Page, names: string[]) {
  await fitted(page);
  for (const name of names) {
    await expect(widgetOf(page, name), `${name} shows`).not.toHaveCount(0);
    const faults = await widgetOf(page, name).evaluateAll((widgets) => widgets.flatMap((widget) => {
      /** The room for the rounding of the browser, in pixels. */
      const ROUNDING = 0.5;
      const beside = (inner: DOMRect, outer: DOMRect) => inner.left < outer.left - ROUNDING || inner.right > outer.right + ROUNDING;
      const above = (inner: DOMRect, outer: DOMRect) => inner.top < outer.top - ROUNDING || inner.bottom > outer.bottom + ROUNDING;
      const nameOf = (element: Element) => element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName;
      const seen = (element: Element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const box = widget.getBoundingClientRect();
      /** Its part of the widget scrolls down, so he can bring it into view. */
      const scrolls = (control: Element) => {
        if (widget.getAttribute("aria-label") !== "Fixture details" && !control.closest('[role="listbox"], table, .f-choice')) return false;
        for (let around = control.parentElement!; around !== widget; around = around.parentElement!) if (/auto|scroll/.test(getComputedStyle(around).overflowY) && around.scrollHeight > around.clientHeight) return true;
        return false;
      };
      const faults: string[] = [];
      const desk = new DOMRect(0, 0, innerWidth, innerHeight);
      if (beside(box, desk) || above(box, desk)) faults.push("the widget is not in the window");
      for (const part of widget.querySelectorAll("*")) if (seen(part) && part.getBoundingClientRect().width > box.width + ROUNDING) faults.push(`${nameOf(part)} is wider than the widget`);
      for (const control of widget.querySelectorAll('button, input, select, textarea, a[href], [role="slider"], [role="option"]')) {
        if (!seen(control)) continue;
        const own = control.getBoundingClientRect();
        const listed = control.getAttribute("role") === "option";
        if (beside(own, box) || (!listed && !scrolls(control) && above(own, box))) faults.push(`${nameOf(control)} is not in the box of the widget`);
        if (listed) continue;
        const texts = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
        for (let text = texts.nextNode(); text; text = texts.nextNode()) {
          if (!text.textContent?.trim() || !seen(text.parentElement!)) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          const words = range.getBoundingClientRect();
          for (let around = text.parentElement!; ; around = around.parentElement!) {
            const cuts = around === control || getComputedStyle(around).overflowX !== "visible";
            if (cuts && beside(words, around.getBoundingClientRect())) faults.push(`the text "${text.textContent}" of ${nameOf(control)} is cut`);
            if (around === control) break;
          }
        }
      }
      return faults;
    }));
    expect(faults, `${name} is whole`).toEqual([]);
  }
}

/** Stores the own layout `name` with `widgets` on a grid of 24 x 16, as another client does. A layout with this name gets the new widgets. */
export async function storeLayout(engine: string, name: string, widgets: Array<{ widget: string; at: Area; closed?: true }>) {
  const screen = (await query(engine)).screens.find((each) => each.name === name)?.id ?? null;
  const data = JSON.stringify({ layout: 1, columns: 24, rows: 16, widgets: widgets.map((each, at) => ({ key: at + 1, ...each })) });
  expect(await request(engine, { PutScreen: { screen, name, data } }), `the layout ${name}`).toHaveProperty("Screen");
}

/** The picture of the light in the widget Rig. */
export const pictureIn = (rig: Locator) => rig.getByRole("img", { name: "Picture of the rig", exact: true });

/** Waits until the Rig shows the light of the last engine frame: it paints in the next frame of the page. */
async function painted(rig: Locator) {
  await settled(rig.page());
  await fitted(rig.page());
  await rig.page().clock.runFor(DRAWN_MS);
}

/** The fixtures in the widget Rig, or the one with `name`. Each one is an option over its body in the picture. */
export const fixturesIn = (rig: Locator, name?: string) => rig.getByRole("listbox", { name: "Fixtures", exact: true }).getByRole("option", name === undefined ? {} : { name, exact: true });

/** The word for a colour in the picture of the rig. A body with no light is dark grey. A colour with no word here gives its numbers. */
function wordOf(colour: readonly number[]): string {
  const [on, off] = [colour.map((part) => part > 200), colour.map((part) => part < 40)];
  if (colour.every((part) => part <= 60)) return "dark";
  if (on.every(Boolean)) return "white";
  const word = ["red", "green", "blue"].find((_, at) => on.every((is, part) => (part === at ? is : off[part])));
  return word ?? colour.join(",");
}

/**
 * The red, green and blue of each fixture of `names` in the Rig, as the operator sees it: the brightest point of a small square in the middle of its option, from one screenshot of the window.
 * The square has at most 6 x 6 pixels, and at most half of the option. `across` moves it: 0.25 is the middle of the left half.
 */
export async function coloursIn(rig: Locator, names: string[], across = 0.5): Promise<Record<string, readonly number[]>> {
  await painted(rig);
  const squares = await Promise.all(names.map(async (name) => {
    const { x, y, width, height } = (await fixturesIn(rig, name).boundingBox())!;
    const [wide, high] = [width, height].map((size) => Math.max(1, Math.min(6, Math.floor(size / 2)))) as [number, number];
    const [left, top] = [Math.round(x + width * across - wide / 2), Math.round(y + height / 2 - high / 2)];
    return Array.from({ length: wide * high }, (_, at): [number, number] => [left + (at % wide), top + Math.floor(at / wide)]);
  }));
  const pixels = await pixelsAt(rig.page(), squares.flat());
  return Object.fromEntries(names.map((name, at) => {
    const from = squares.slice(0, at).reduce((count, square) => count + square.length, 0);
    return [name, pixels.slice(from, from + squares[at]!.length).reduce((best, each) => (Math.max(...each) > Math.max(...best) ? each : best))];
  }));
}

/** The word for the colour of each fixture of `names` in the Rig (`coloursIn`). */
export const lightIn = async (rig: Locator, names: string[], across?: number): Promise<Record<string, string>> =>
  Object.fromEntries(Object.entries(await coloursIn(rig, names, across)).map(([name, colour]) => [name, wordOf(colour)]));

/** The middle of all red light in the picture of the Rig, from the left (0) to the right (1): the lamp, its beam and its spot. */
export async function middleOfRed(rig: Locator): Promise<number> {
  await painted(rig);
  /** The distance between 2 points, in pixels. */
  const step = 4;
  const points = await pictureOf(pictureIn(rig), step);
  const across = Math.floor((await pictureIn(rig).boundingBox())!.width / step);
  const red = points.flatMap((colour, at) => (isRed(colour) ? [(at % across) / across] : []));
  expect(red.length, "the picture has red light").toBeGreaterThan(0);
  return red.reduce((all, x) => all + x, 0) / red.length;
}

/** Counts each question of the page for the light of the output. Call it before the page opens. */
export function countLightQuestions(page: Page): () => number {
  let count = 0;
  page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => {
    if (String(payload) === '"Lights"') count += 1;
  }));
  return () => count;
}
