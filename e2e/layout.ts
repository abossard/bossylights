// The bar and the layouts of the desk (DESK-BAR, A 66, A 67).
// The bar holds Blackout, the layout buttons, Release and the Grand Master. The line under the bar holds Arrange and Lock (ARRANGE-SIZE). A layout button shows its layout and has `aria-pressed`.
import { expect, type Locator, type Page } from "@playwright/test";

/** The layouts of the desk, in the order of their buttons in the bar. */
export const LAYOUTS = ["Show", "Programmer", "Patch", "Outputs", "Stage"] as const;
export type Layout = (typeof LAYOUTS)[number];

/** The bar of the desk. */
export const barOf = (page: Page) => page.getByTestId("bar");

/** The line under the bar: it holds the tools of the layout, Arrange and Lock (ARRANGE-SIZE). */
export const toolsOf = (page: Page) => page.getByTestId("tools");

/** Presses the layout button `layout` in the bar. Its layout shows, and the button is pressed. */
export async function showLayout(page: Page, layout: Layout) {
  const button = barOf(page).getByRole("button", { name: layout, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/**
 * For the tests of other items: shows `layout` when the desk shows another layout. A desk with no bar has no layouts, and each view is on the page.
 * Call it before the first use of a view of `layout`, and again after a view of another layout.
 */
export async function useLayout(page: Page, layout: Layout) {
  if ((await barOf(page).count()) === 0) return;
  const button = barOf(page).getByRole("button", { name: layout, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await showLayout(page, layout);
}

/**
 * For the tests of other items: runs `check` with `layout` shown, then shows the layout that the desk showed before, so the next step finds the views that it found before.
 * A desk with no bar has no layouts: it runs `check` only.
 */
export async function inLayout(page: Page, layout: Layout, check: () => Promise<void>) {
  if ((await barOf(page).count()) === 0) return check();
  let before = layout;
  for (const each of LAYOUTS) if ((await barOf(page).getByRole("button", { name: each, exact: true }).getAttribute("aria-pressed")) === "true") before = each;
  await useLayout(page, layout);
  await check();
  await useLayout(page, before);
}

/** Where Blackout, Release and the Grand Master are: the bar, or the whole page on a desk with no bar. */
export async function barControls(page: Page): Promise<Locator> {
  return (await barOf(page).count()) === 0 ? page.locator("body") : barOf(page);
}
