// The new window of the desk, as an operator finds its parts: each one by its role and its name.
import { expect, type Locator, type Page } from "@playwright/test";
import { fitted } from "./settled";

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

/** Opens the new window on `engine`. The dev server answers the address of a page that it does not have with `index.html`, the old window: so the check of the script comes first. */
export async function openDesk(page: Page, engine: string) {
  await page.setViewportSize(WINDOWS[0]);
  const answer = await page.goto(`${DESK}?engine=ws://${engine}/api`);
  expect(await answer!.text(), `${DESK} is the page of the new window`).toContain("/src/desk.tsx");
  await expect(page.getByTestId("status")).toHaveText("connected");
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

/** The middle of the channel `address` of `universe` in the DMX map. The group "Universe 1" is the area of its 512 channels: 8 lines with 64 channels each. */
export async function spotOf(page: Page, universe: number, address: number): Promise<Spot> {
  const area = widgetOf(page, "DMX map").getByRole("group", { name: `Universe ${universe}`, exact: true });
  await area.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await area.boundingBox())!;
  const [column, line] = [(address - 1) % 64, Math.floor((address - 1) / 64)];
  return { x: Math.round(x + ((column + 0.5) * width) / 64), y: Math.round(y + ((line + 0.5) * height) / 8) };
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
 * Nothing of the widgets `names` is cut: each widget is in the window, no part of it is wider than the widget, each control is in the box of its widget, and each word of a control is in the box of the control.
 * A fixture in the DMX map can be below the edge of the widget, because the map scrolls, and its name can be cut, because its block is as wide as its channels.
 */
export async function expectWhole(page: Page, names: string[]) {
  await fitted(page);
  for (const name of names) {
    const faults = await widgetOf(page, name).evaluate((widget) => {
      /** The room for the rounding of the browser, in pixels. */
      const ROUNDING = 0.5;
      const beside = (inner: DOMRect, outer: DOMRect) => inner.left < outer.left - ROUNDING || inner.right > outer.right + ROUNDING;
      const above = (inner: DOMRect, outer: DOMRect) => inner.top < outer.top - ROUNDING || inner.bottom > outer.bottom + ROUNDING;
      const nameOf = (element: Element) => element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName;
      const seen = (element: Element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const box = widget.getBoundingClientRect();
      const faults: string[] = [];
      const desk = new DOMRect(0, 0, innerWidth, innerHeight);
      if (beside(box, desk) || above(box, desk)) faults.push("the widget is not in the window");
      for (const part of widget.querySelectorAll("*")) if (seen(part) && part.getBoundingClientRect().width > box.width + ROUNDING) faults.push(`${nameOf(part)} is wider than the widget`);
      for (const control of widget.querySelectorAll('button, input, select, textarea, a[href], [role="slider"], [role="option"]')) {
        if (!seen(control)) continue;
        const own = control.getBoundingClientRect();
        const fixture = control.getAttribute("role") === "option";
        if (beside(own, box) || (!fixture && above(own, box))) faults.push(`${nameOf(control)} is not in the box of the widget`);
        if (fixture) continue;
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
    });
    expect(faults, `${name} is whole`).toEqual([]);
  }
}
