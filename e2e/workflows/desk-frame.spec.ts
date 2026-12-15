import { expect, GARAGE, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { query, send, sent } from "../api";
import { barOf, LAYOUTS, showLayout, type Layout } from "../layout";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;

/** The views of the desk. A region has its name, and the output list and the show file controls have their own controls. */
const VIEWS = {
  Execute: (page: Page) => page.getByRole("region", { name: "Execute", exact: true }),
  Masters: (page: Page) => page.getByRole("region", { name: "Masters", exact: true }),
  Running: (page: Page) => page.getByRole("region", { name: "Running", exact: true }),
  Programmer: (page: Page) => page.getByRole("region", { name: "Programmer", exact: true }),
  Patch: (page: Page) => page.getByRole("region", { name: "Patch", exact: true }),
  Outputs: (page: Page) => page.getByTestId("outputs"),
  "Show file": (page: Page) => page.getByRole("region", { name: "Show file", exact: true }),
};
type View = keyof typeof VIEWS;

/** The views that each layout shows, and the views of the other layouts that it does not show (A 67). */
const SHOWS: Record<Layout, { shown: View[]; hidden: View[] }> = {
  Show: { shown: ["Execute", "Masters", "Running"], hidden: ["Programmer", "Patch", "Outputs", "Show file"] },
  Programmer: { shown: ["Programmer"], hidden: ["Execute", "Masters", "Running", "Patch", "Outputs", "Show file"] },
  Patch: { shown: ["Patch"], hidden: ["Execute", "Masters", "Running", "Programmer", "Outputs", "Show file"] },
  Outputs: { shown: ["Outputs", "Show file"], hidden: ["Execute", "Masters", "Running", "Programmer", "Patch"] },
  Stage: { shown: ["Execute", "Running"], hidden: ["Masters", "Programmer", "Patch", "Outputs", "Show file"] },
};

/** The debug mode of the output (Q50): the dimmer channels of the Mover, 1/21, and the number of channels of universe 1 that are not 0. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, spot: bytes[SPOT - 1], wash: bytes[WASH - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** What `levels` gives for the Mover at the intensity `mover`: the colour macro stays at 5, and each other channel that is not 0 adds to `lit`. */
const levelsOf = (mover: number) => ({ first: 1, full: true, spot: mover, wash: mover, at21: 5, lit: mover === 0 ? 1 : 3 });

/** Does the page scroll? The desk is a frame in the window, so it does not. */
const scrolls = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight || document.documentElement.scrollWidth > window.innerWidth);

/** Sets the fader to `percent`: from 100% down in steps of 10%. */
async function faderTo(fader: Locator, percent: number) {
  await fader.focus();
  await fader.press("End");
  for (let at = 100; at > percent; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** The edges of a view on the screen, in whole pixels. */
type Rect = { left: number; top: number; right: number; bottom: number };

async function rectOf(view: Locator): Promise<Rect> {
  const box = await view.boundingBox();
  if (!box) throw new Error("The view is not on the screen.");
  return { left: Math.round(box.x), top: Math.round(box.y), right: Math.round(box.x + box.width), bottom: Math.round(box.y + box.height) };
}

/** True when the two views have no area in common. */
const apart = (a: Rect, b: Rect) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

/** A layout has 12 columns and 8 rows at first (A 67). */
const COLUMNS = 12;
const ROWS = 8;

/** The views that a layout holds. A region of a view is its column, its row, its columns and its rows, counted from 1, as a control on a page of Execute (A 33, A 67, A 78). */
type DataView = "Execute" | "Masters" | "Running" | "Programmer" | "Patch" | "Outputs";
type Region = [column: number, row: number, columns: number, rows: number];
type Regions = Partial<Record<DataView, Region>>;
const DATA_VIEWS: DataView[] = ["Execute", "Masters", "Running", "Programmer", "Patch", "Outputs"];

/** The regions of the five layouts of the desk (owner, 2026-12-14). The regions of each layout cover the 12 columns and the 8 rows. */
const REGIONS: Record<Layout, Regions> = {
  Show: { Execute: [1, 1, 9, 8], Masters: [10, 1, 3, 3], Running: [10, 4, 3, 5] },
  Programmer: { Programmer: [1, 1, 12, 8] },
  Patch: { Patch: [1, 1, 12, 8] },
  Outputs: { Outputs: [1, 1, 12, 8] },
  Stage: { Execute: [1, 1, 9, 8], Running: [10, 1, 3, 8] },
};

/** The elements of a view on the screen. The view Outputs has no name of its own: its list of outputs and the controls of the show file are its parts. */
const PARTS: Record<DataView, (page: Page) => Locator[]> = {
  Execute: (page) => [VIEWS.Execute(page)],
  Masters: (page) => [VIEWS.Masters(page)],
  Running: (page) => [VIEWS.Running(page)],
  Programmer: (page) => [VIEWS.Programmer(page)],
  Patch: (page) => [VIEWS.Patch(page)],
  Outputs: (page) => [VIEWS.Outputs(page), VIEWS["Show file"](page)],
};

/** The edges of a view on the screen: the edges of all its parts. */
async function viewRect(page: Page, view: DataView): Promise<Rect> {
  const rects = await Promise.all(PARTS[view](page).map(rectOf));
  return { left: Math.min(...rects.map((at) => at.left)), top: Math.min(...rects.map((at) => at.top)), right: Math.max(...rects.map((at) => at.right)), bottom: Math.max(...rects.map((at) => at.bottom)) };
}

/** The fixed region at the right edge of the desk. It shows the options of the tool that is on, and it does not show with no tool on (OPTIONS-EDGE, A 70). */
const edgeOf = (page: Page) => page.getByTestId("options-edge");

/** The grid of a layout on the screen: the window above the bar, and left of the region at the right edge while it shows (A 66, A 69, A 70). A cell is a twelfth of its width and an eighth of its height. */
async function gridOf(page: Page) {
  const edge = edgeOf(page);
  const width = (await edge.isVisible()) ? (await rectOf(edge)).left : await page.evaluate(() => window.innerWidth);
  const height = (await rectOf(barOf(page))).top;
  return { width, height, cell: { width: width / COLUMNS, height: height / ROWS } };
}

/**
 * The region at the right edge shows in the layout whose views are `regions` (A 70). It is at the right edge of the window, from the top of the desk, and it covers neither the bar nor a view.
 * The grid of the layout ends at the region, so it is narrower than the window and each view is in its region of that narrower grid. The page does not scroll.
 * Running is a view of its own: its button Release all stays inside it. The bar puts its controls on more lines in a layout with more layout buttons, so the region ends at the top of the bar, and its height changes (owner, 2026-12-15).
 * `same` is the place of the region before: the region keeps its left edge, its right edge and its top in each layout and for each cue stack. Each option in the region fits its width and shows its text in full, so the operator can read it; the region scrolls up and down. Gives the place of the region.
 */
async function expectEdge(page: Page, regions: Regions, where: string, same?: Rect): Promise<Rect> {
  expect(await edgeOf(page).isVisible(), `the region at the right edge shows in ${where}`).toBe(true);
  const at = await rectOf(edgeOf(page));
  const full = await page.evaluate(() => window.innerWidth);
  const grid = await gridOf(page);
  expect(grid.width, `the grid is narrower than the window in ${where}`).toBeLessThan(full);
  expect(full - at.right, `the region is at the right edge of the window in ${where}`).toBeLessThanOrEqual(grid.cell.width / 2);
  expect(at.top, `the region starts at the top of the desk in ${where}`).toBeLessThanOrEqual(grid.cell.height / 2);
  const bar = await rectOf(barOf(page));
  expect(apart(at, bar), `the region does not cover the bar in ${where}`).toBe(true);
  expect(bar.top - at.bottom, `the region ends at the top of the bar in ${where}`).toBeLessThanOrEqual(1);
  if (same) expect({ left: at.left, right: at.right, top: at.top }, `the region keeps its left edge, its right edge and its top in ${where}`).toEqual({ left: same.left, right: same.right, top: same.top });
  const cut = await edgeOf(page).locator("button, input, select, textarea, [role=radio]").evaluateAll(
    (options, edge) => options.filter((element) => { const box = element.getBoundingClientRect(); return !(box.left >= edge.left && box.right <= edge.right && element.scrollWidth <= element.clientWidth + 1); }).map((element) => `${element.tagName} ${element.getAttribute("aria-label") ?? element.textContent}`),
    at,
  );
  expect(cut, `each option in the region shows in full in ${where}`).toEqual([]);
  for (const view of Object.keys(regions) as DataView[]) expect(apart(await viewRect(page, view), at), `the region does not cover ${view} in ${where}`).toBe(true);
  expect(await scrolls(page), `the page does not scroll with the region in ${where}`).toBe(false);
  await expectRegions(page, regions, where);
  if ("Running" in regions) {
    const running = await rectOf(VIEWS.Running(page));
    const release = await rectOf(VIEWS.Running(page).getByRole("button", { name: "Release all", exact: true }));
    expect(release.top >= running.top && release.bottom <= running.bottom, `Release all is inside Running in ${where}`).toBe(true);
  }
  return at;
}

/** Execute and its grid in the first layout: their edges on the screen, and the edges of one button. */
type Spot = { execute: Rect; grid: Rect; button: Rect };

/** `now` is the Execute of `before` with a narrower grid: it keeps its left edge, its top and its bottom, and its right edge is more to the left. Its grid and its button are not wider. */
function expectNarrower(now: Spot, before: Spot, why: string) {
  expect([now.execute.left, now.execute.top, now.execute.bottom], `Execute keeps its left edge, its top and its bottom ${why}`).toEqual([before.execute.left, before.execute.top, before.execute.bottom]);
  expect(now.execute.right, `Execute is narrower ${why}`).toBeLessThan(before.execute.right);
  expect(now.grid.right, `The grid of Execute is not wider ${why}`).toBeLessThanOrEqual(before.grid.right);
  expect(now.button.right, `The button of Cue stack 1 is not wider ${why}`).toBeLessThanOrEqual(before.button.right);
}

/**
 * Each view of `regions` is in its region on the screen: each edge is less than half a cell from its grid line, so the line is the nearest one.
 * The height of the view Outputs comes from its content, so its bottom edge has no check. No view covers another view.
 */
async function expectRegions(page: Page, regions: Regions, where: string) {
  const grid = await gridOf(page);
  const placed: Array<[string, Rect]> = [];
  for (const [view, [column, row, columns, rows]] of Object.entries(regions) as Array<[DataView, Region]>) {
    const at = await viewRect(page, view);
    placed.push([view, at]);
    const lines = { left: (column - 1) * grid.cell.width, right: (column - 1 + columns) * grid.cell.width, top: (row - 1) * grid.cell.height, bottom: (row - 1 + rows) * grid.cell.height };
    for (const edge of ["left", "right", "top", "bottom"] as const) {
      if (view === "Outputs" && edge === "bottom") continue;
      const half = (edge === "left" || edge === "right" ? grid.cell.width : grid.cell.height) / 2;
      expect(Math.abs(at[edge] - lines[edge]), `${view} has its ${edge} edge at ${lines[edge].toFixed(0)} px in ${where}: the region is column ${column}, row ${row}, ${columns} columns and ${rows} rows`).toBeLessThanOrEqual(half);
    }
  }
  expectApart(placed, where);
}

/** No view of `placed` covers another view. */
function expectApart(placed: Array<[string, Rect]>, where: string) {
  for (const [at, [view, rect]] of placed.entries()) for (const [other, otherRect] of placed.slice(at + 1)) expect(apart(rect, otherRect), `${view} does not cover ${other} in ${where}`).toBe(true);
}

/** Each view of `views` has a region of its own inside the grid, when the show file gives no region (A 78). The height of the view Outputs comes from its content. */
async function expectDefaultRegions(page: Page, views: DataView[], where: string) {
  const grid = await gridOf(page);
  const placed: Array<[string, Rect]> = [];
  for (const view of views) {
    const at = await viewRect(page, view);
    placed.push([view, at]);
    expect(at.right - at.left, `${view} has a width in ${where}`).toBeGreaterThan(0);
    expect(at.bottom - at.top, `${view} has a height in ${where}`).toBeGreaterThan(0);
    expect(at.left, `${view} is inside the grid in ${where}`).toBeGreaterThanOrEqual(-grid.cell.width / 2);
    expect(at.right, `${view} is inside the grid in ${where}`).toBeLessThanOrEqual(grid.width + grid.cell.width / 2);
    expect(at.top, `${view} is inside the grid in ${where}`).toBeGreaterThanOrEqual(-grid.cell.height / 2);
    if (view !== "Outputs") expect(at.bottom, `${view} is inside the grid in ${where}`).toBeLessThanOrEqual(grid.height + grid.cell.height / 2);
  }
  expectApart(placed, where);
}

/** A stored layout in the show file: its grid, and its views with the region of each (A 78). */
type Entry = { name: string; columns: number; rows: number; regions: Array<{ view: DataView; at: Region }> };

const regionsOf = (regions: Regions) => Object.entries(regions).map(([view, at]) => ({ view: view as DataView, at }));
const regionsIn = (entry: Entry): Regions => Object.fromEntries(entry.regions.map(({ view, at }) => [view, at]));
/** The regions as sorted lines, for a comparison that does not depend on their order. */
const linesOf = (regions: Entry["regions"]) => regions.map(({ view, at }) => `${view} ${at.join(",")}`).sort();
/** True when the region `a` has a cell of the region `b`. */
const covers = (a: Region, b: Region) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** The stored layouts in the show file `file`, in order. A file that the engine did not finish writing gives none. A layout with no regions has an empty list. */
function entriesIn(file: string): Entry[] {
  try {
    return ((JSON.parse(readFileSync(file, "utf8")).layouts ?? []) as Array<Partial<Entry> & { name: string }>).map((entry) => ({ name: entry.name, columns: entry.columns ?? 0, rows: entry.rows ?? 0, regions: entry.regions ?? [] }));
  } catch {
    return [];
  }
}

/** What the show file keeps of a layout that has the regions `regions`: the name, the grid and the regions. */
const dataOf = (name: string, regions: Regions) => ({ name, columns: COLUMNS, rows: ROWS, regions: linesOf(regionsOf(regions)) });
const dataIn = (entry: Entry) => ({ name: entry.name, columns: entry.columns, rows: entry.rows, regions: linesOf(entry.regions) });

/** One press or move on a control of the bar, and the output after it. The Mover is at full intensity in the programmer, and the Grand Master at 100% until a row changes it. */
type BarRow = { layout: Layout; control: string; act: (bar: Locator) => Promise<void>; mover: number; why: string };

const blackout = (bar: Locator) => bar.getByRole("button", { name: /^Blackout/ });
const grandMaster = (bar: Locator) => bar.getByRole("slider", { name: "Grand Master", exact: true });

/**
 * Each row shows a layout, then operates one control of the bar. The control works in each layout, and the output has the exact value.
 * The Grand Master at 50% gives the level 128: 255 × 128 / 255 = 128. Blackout sets the intensity to 0 and leaves the colour macro at 5.
 */
const BAR_ROWS: BarRow[] = [
  { layout: "Show", control: "Grand Master", act: (bar) => faderTo(grandMaster(bar), 50), mover: 128, why: "The Grand Master at 50% scales the Mover once." },
  {
    layout: "Patch",
    control: "Blackout",
    act: async (bar) => {
      await blackout(bar).click();
      await expect(blackout(bar)).toHaveAccessibleName("Blackout on");
    },
    mover: 0,
    why: "Blackout sets the intensity of the Mover to 0.",
  },
  {
    layout: "Outputs",
    control: "Blackout",
    act: async (bar) => {
      await blackout(bar).click();
      await expect(blackout(bar)).toHaveAccessibleName("Blackout");
    },
    mover: 128,
    why: "A second tap ends Blackout, and the Grand Master still scales the Mover.",
  },
  { layout: "Stage", control: "Grand Master", act: (bar) => faderTo(grandMaster(bar), 100), mover: 255, why: "The Grand Master at 100% does not scale." },
  {
    layout: "Show",
    control: "Release",
    act: (bar) => bar.getByRole("button", { name: "Release", exact: true }).click(),
    mover: 0,
    why: "Release removes the intensity of the selected Mover from the programmer. Its colour macro stays at 5.",
  },
];

/** The level of Cue stack 1 that the operator sets in the region at the right edge in `layout`, and the Mover at the output: Cue stack 1 plays the Mover at 50%, Cue stack 2 at full. High gives 128, Normal gives 255. The first row changes the level that Show had. */
const EDGE_ROWS: Array<{ layout: Layout; level: "Normal" | "High"; value: number }> = [
  { layout: "Programmer", level: "Normal", value: 255 },
  { layout: "Patch", level: "High", value: 128 },
  { layout: "Outputs", level: "Normal", value: 255 },
  { layout: "Stage", level: "High", value: 128 },
];

/** A stored layout with Execute on the whole grid and no Running: the options of a cue stack must work without the view Running. */
const ONLY_EXECUTE_NAME = "Only Execute";
const ONLY_EXECUTE: Regions = { Execute: [1, 1, 12, 8] };

// DESK-BAR (owner, 2026-12-11; desk layout round 2): the desk is a frame in the window, with a bar, and not one long column. The page does not scroll (A 66).
// The bar holds Blackout, the layout buttons Show, Programmer, Patch, Outputs and Stage, Lock, Release and the Grand Master. It is on the screen in each layout.
// The desk starts in Show. A press on a layout button shows its layout and no other view (A 67): the view of another layout is not on the page.
// A press on a layout button changes no value. The selection and the intensity of the programmer, and the debug mode of the output, stay when the operator comes back (A 67).
// The operator sets the Mover to full in Programmer. Then the operator operates the Grand Master, Blackout and Release in the bar, each from another layout.
// Release in the bar removes the values of the selection from the programmer, in each layout (A 68).
// OPTIONS-SIDE (owner, 2026-12-11; A 70): in Show, Running and the options of a cue stack are in one fixed region at the right of Execute. The options never open on the grid.
// The operator records two cue stacks of the Mover, at 50% and at full, and shows Show. Running is at the right of the grid. "Cue stack options" and the button of Cue stack 1 open its options in the same region.
// Running and the options are on the screen together. The options work there: High for Cue stack 1 gives the Mover 128, and Stop in Running gives the Mover 255. (OPTIONS-EDGE replaces the place of the region: the grid gets narrower.)
// OPTIONS-EDGE (owner, 2026-12-14; replaces the side region of A 70): one fixed region at the right edge of the desk shows the options of the tool that is on, in each layout. With no tool on, no region shows.
// "Cue stack options" shows the region at once, and the grid of the layout gets narrower: each view keeps its region of the narrower grid, and no view or Running button is covered. The region keeps its left edge, its right edge and its top in each layout and for each cue stack, and its bottom is the top of the bar.
// The operator changes the priority level of Cue stack 1 in the region from Programmer, Patch, Outputs, Stage and Show, and the output has the exact value of the Mover each time. Move has no options: no region shows.
// The stored layout "Only Execute" has Execute and no Running. The options of a cue stack work there, in the region: Running is a view of its own.
// STORE-LAYOUT (owner, 2026-12-11; A 72): the field "Layout name" and the button "Store layout" are on the screen in each layout. The operator sets the Mover to full, then stores the layout Programmer as "Gig programmer" and the layout Stage as "Gig stage".
// Each new layout button comes after the last layout button and shows the views that its layout had, and no other view. No press changes a value. The name of a layout button that exists adds no button, and that layout keeps its views.
// The show file keeps each stored layout. A new engine opens a copy of it, and the page has no browser storage: the buttons come back in their order, and the operator works the Mover from them.
// LAYOUT-DATA (owner, 2026-12-14; A 67, A 78): a layout is data, with 12 columns, 8 rows and one region for each view. The desk draws each layout from it: the regions of the five layouts are on the screen, with the view Masters in Show.
// Store layout stores the regions of the layout that shows, also for Show. The show file keeps them as data, and a copy of it gives the same regions on the screen. A press on a layout button changes no value.
test("the bar holds Blackout, the layout buttons, Lock, Release and the Grand Master in each layout, and a press on a layout button shows its layout only; one fixed region at the right edge shows the options of the tool that is on, in each layout, and the grid gets narrower with no view covered, and with no tool on no region shows; Running is a view of its own, and the options work in a layout with no Running; Store layout adds a layout button that shows the stored views, and the show file keeps it; each layout has its regions on the grid of 12 columns and 8 rows, and a stored layout keeps them in the show file", { tag: ["@DESK-BAR", "@OPTIONS-SIDE", "@OPTIONS-EDGE", "@STORE-LAYOUT", "@LAYOUT-DATA"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

    // The view with the group masters is Masters (GLOSSARY.md).
    await expect(VIEWS.Execute(page)).toBeVisible();
    expect(await VIEWS.Masters(page).count(), "the desk has the view Masters").toBe(1);

    // The bar holds the controls. The desk starts in Show.
    const bar = barOf(page);
    await expect(bar).toBeVisible();
    const controls = [blackout(bar), ...LAYOUTS.map((layout) => bar.getByRole("button", { name: layout, exact: true })), bar.getByRole("button", { name: "Lock", exact: true }), bar.getByRole("button", { name: "Release", exact: true }), grandMaster(bar)];
    for (const control of controls) await expect(control).toHaveCount(1);

    // A layout shows its views and hides the views of the other layouts. The bar stays on the screen with all its controls, and the page does not scroll.
    const expectLayout = async (layout: Layout) => {
      for (const other of LAYOUTS) await expect(bar.getByRole("button", { name: other, exact: true }), `${other} is pressed in ${layout}`).toHaveAttribute("aria-pressed", String(other === layout));
      for (const view of SHOWS[layout].shown) await expect(VIEWS[view](page), `${view} shows in ${layout}`).toBeVisible();
      for (const view of SHOWS[layout].hidden) await expect(VIEWS[view](page), `${view} is not on the page in ${layout}`).toBeHidden();
      for (const control of controls) await expect(control, `the bar is on the screen in ${layout}`).toBeInViewport();
      expect(await scrolls(page), `the page does not scroll in ${layout}`).toBe(false);
      expect(await edgeOf(page).isVisible(), `with no tool on, no region shows at the right edge in ${layout}`).toBe(false);
      await expectRegions(page, REGIONS[layout], layout);
    };
    await expectLayout("Show");
    for (const layout of [...LAYOUTS.slice(1), "Show" as const]) {
      await showLayout(page, layout);
      await expectLayout(layout);
    }

    // Outputs: the debug mode of the output. The output is at rest: the colour macro of the Mover at 5.
    await showLayout(page, "Outputs");
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.getByTestId(`debug-${OUTPUT}`);
    await expect(debug).toHaveCount(1);
    await expect.poll(() => levels(ENGINE)).toEqual(levelsOf(0));

    // Programmer: select the Mover, then set its intensity to full. The output has 255 on its two dimmer channels.
    await showLayout(page, "Programmer");
    const programmer = VIEWS.Programmer(page);
    await programmer.getByRole("button", { name: "Mover", exact: true }).click();
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await expect.poll(() => levels(ENGINE)).toEqual(levelsOf(255));

    // A press on a layout button changes no value, and the state stays: after Show and back, the Mover is selected and its intensity shows 100%.
    await showLayout(page, "Show");
    await expect.poll(() => levels(ENGINE)).toEqual(levelsOf(255));
    await showLayout(page, "Programmer");
    await expect(programmer.getByRole("button", { name: "Mover", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    // The debug mode stays on after the operator leaves Outputs and comes back: the view of the output shows the same values.
    await showLayout(page, "Outputs");
    await expect(debug).toHaveCount(1);
    for (const address of [SPOT, WASH]) await expect(debug.locator(`[data-channel="1/${address}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/21"]`)).toHaveAttribute("data-value", "5");

    // The controls of the bar work in each layout, and the output has the exact value after each press.
    for (const { layout, control, act, mover, why } of BAR_ROWS) {
      await showLayout(page, layout);
      await act(bar);
      await expect.poll(() => levels(ENGINE), { message: `${control} in ${layout}: ${why}` }).toEqual(levelsOf(mover));
    }

    // OPTIONS-SIDE: the operator records two cue stacks of the Mover in Programmer. Cue stack 1 holds 50% and Cue stack 2 holds full. Both start on the level Normal: the higher intensity has control.
    const execute = VIEWS.Execute(page);
    const grid = execute.getByRole("grid");
    const running = VIEWS.Running(page);
    const stackButton = (name: string) => grid.getByRole("button", { name: new RegExp(`^${name}\\b`) });
    const optionsOf = (name: string) => page.getByRole("region", { name: `Options of ${name}`, exact: true });
    const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
    const itemOf = (name: string) => running.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    const recordMover = async (percent: number, level: number, name: string) => {
      await showLayout(page, "Programmer");
      if ((await mover.getAttribute("aria-pressed")) !== "true") await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      await faderTo(intensity, percent);
      await expect.poll(() => levels(ENGINE), { message: `The Mover at ${percent}% in the programmer` }).toEqual(levelsOf(level));
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(mover).toHaveAttribute("aria-pressed", "false");
      await showLayout(page, "Show");
      await expect(stackButton(name), `${name} starts`).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => levels(ENGINE), { message: `${name} plays the Mover at ${percent}%` }).toEqual(levelsOf(level));
    };
    await recordMover(50, 128, "Cue stack 1");
    await recordMover(100, 255, "Cue stack 2");
    await expect(running.getByRole("listitem")).toHaveCount(2);

    // A view of the region is at the right of Execute and on the screen, and the page does not scroll. Its edges stay in the window.
    const expectAtRight = async (view: Locator, name: string) => {
      const at = await rectOf(view);
      expect(at.left, `${name} is at the right of Execute`).toBeGreaterThanOrEqual((await rectOf(execute)).right);
      expect(at.right, `${name} is inside the window`).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
      await expect(view, `${name} is on the screen`).toBeInViewport();
      expect(await scrolls(page), `the page does not scroll with ${name}`).toBe(false);
    };
    // The grid with its cells and its buttons: its place and its size.
    const gridNow = async () => ({ execute: await rectOf(execute), grid: await rectOf(grid), button: await rectOf(stackButton("Cue stack 1")) });
    const gridBefore = await gridNow();
    await expectAtRight(running, "Running");
    const runningBefore = await rectOf(running);

    // OPTIONS-EDGE: with no tool on, no region shows and the grid has the width of the window (the layout loop above checked it too). "Cue stack options" shows the region at the right edge at once, with no options in it before the operator picks a cue stack.
    // The grid gets narrower: Execute keeps its left edge, its top and its bottom, and the regions of the layout stay on the lines of the narrower grid. The press does not start or stop a cue stack.
    expect(await edgeOf(page).isVisible(), "With no tool on, no region shows at the right edge").toBe(false);
    await toggle(optionsButton, true);
    const edgeAt = await expectEdge(page, REGIONS.Show, "Show with Cue stack options on");
    await expect(optionsOf("Cue stack 1"), "No cue stack is picked: the region has no options").toHaveCount(0);
    const gridTool = await gridNow();
    expectNarrower(gridTool, gridBefore, "while Cue stack options is on");

    // The button of Cue stack 1 (A 27): its options open in the region at the right edge, beside Running and not over it. The press does not start or stop a cue stack: the Mover stays at full.
    await stackButton("Cue stack 1").click();
    const options = optionsOf("Cue stack 1");
    await expect(options).toBeVisible();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => levels(ENGINE)).toEqual(levelsOf(255));
    await expectAtRight(options, "The options of Cue stack 1");
    await expectAtRight(running, "Running with the options open");
    const optionsAt = await rectOf(options);
    expect(optionsAt.left >= edgeAt.left && optionsAt.right <= edgeAt.right, "The options are in the region at the right edge").toBe(true);
    expect(apart(optionsAt, await rectOf(running)), "The options do not cover Running").toBe(true);
    expect(apart(optionsAt, await rectOf(grid)), "The options do not open on the grid").toBe(true);
    await expectEdge(page, REGIONS.Show, "Show with the options of Cue stack 1", edgeAt);
    expect(await gridNow(), "The grid keeps its place and its size when the operator picks a cue stack").toEqual(gridTool);
    // Running is a view of its own: it keeps its rows and its height, and it ends at the grid, at the left of the region.
    const runningOpen = await rectOf(running);
    expect([runningOpen.top, runningOpen.bottom], "Running keeps its rows when the options open").toEqual([runningBefore.top, runningBefore.bottom]);
    expect(runningOpen.right, "Running ends at the grid, left of the region").toBeLessThanOrEqual(edgeAt.left);

    // The options work in the region. Cue stack 1 on the level High has control of the Mover at 50%: the output has 128 and not 255.
    const high = options.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: "High", exact: true });
    await high.click();
    await expect(high).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => levels(ENGINE), { message: "High: Cue stack 1 has control of the Mover" }).toEqual(levelsOf(128));

    // The tool stays on in each layout, and so does the region: the same left edge, right edge and top, and the options of Cue stack 1. No layout has a view under it, also a layout with no Running.
    // The operator sets the level of Cue stack 1 in the region of each layout, and the output has the exact value of the Mover: Normal gives the Mover at full, High gives it at 50%.
    for (const { layout, level, value } of EDGE_ROWS) {
      await showLayout(page, layout);
      await expectEdge(page, REGIONS[layout], `${layout} with the options of Cue stack 1`, edgeAt);
      const here = optionsOf("Cue stack 1");
      await expect(here, `The options of Cue stack 1 show in ${layout}`).toBeVisible();
      const radio = here.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: level, exact: true });
      await radio.click();
      await expect(radio).toHaveAttribute("aria-checked", "true");
      await expect.poll(() => levels(ENGINE), { message: `${level} for Cue stack 1 in ${layout} gives the Mover ${value}` }).toEqual(levelsOf(value));
    }
    // A press on a layout button changes no value, and Show has the region as before: the level High stays.
    await showLayout(page, "Show");
    await expectEdge(page, REGIONS.Show, "Show again with the options of Cue stack 1", edgeAt);
    await expect(options).toBeVisible();
    await expect(high).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => levels(ENGINE), { message: "Show again: Cue stack 1 on High keeps the Mover at 128" }).toEqual(levelsOf(128));

    // Stop in Running works while the options are open. Cue stack 1 stops, and Cue stack 2 on the level Normal has the Mover at full again.
    await itemOf("Cue stack 1").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => levels(ENGINE), { message: "Stop in Running: Cue stack 2 keeps the Mover" }).toEqual(levelsOf(255));
    await expectAtRight(running, "Running after a stop");

    // The options of another cue stack open in the same region, with the same left and right edge, and do not start or stop the cue stack.
    await stackButton("Cue stack 2").click();
    const second = optionsOf("Cue stack 2");
    await expect(second).toBeVisible();
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");
    await expectAtRight(second, "The options of Cue stack 2");
    const secondAt = await rectOf(second);
    expect([secondAt.left, secondAt.right], "The options of each cue stack have the same column").toEqual([optionsAt.left, optionsAt.right]);
    expect(apart(secondAt, await rectOf(grid)), "The options of Cue stack 2 do not open on the grid").toBe(true);
    expect(secondAt.left >= edgeAt.left && secondAt.right <= edgeAt.right, "The options of Cue stack 2 are in the region at the right edge").toBe(true);
    await expectEdge(page, REGIONS.Show, "Show with the options of Cue stack 2", edgeAt);
    expect(await gridNow(), "The grid keeps its place and its size for the options of Cue stack 2").toEqual(gridTool);
    await expect.poll(() => levels(ENGINE)).toEqual(levelsOf(255));

    // "Cue stack options" again closes the options and the region, and the grid has its first place and size. Stop in Running stops Cue stack 2: the Mover is at rest.
    await toggle(optionsButton, false);
    await expect(second).toHaveCount(0);
    expect(await edgeOf(page).isVisible(), "With no tool on, no region shows at the right edge").toBe(false);
    expect(await gridNow(), "The grid keeps its place and its size when the options close").toEqual(gridBefore);
    await expectRegions(page, REGIONS.Show, "Show after the options close");
    // Move has no options: with Move on, no region shows. Cue stack options and Move are not on together, so the press on Move closes the region.
    const moveButton = execute.getByRole("button", { name: "Move", exact: true });
    await toggle(moveButton, true);
    expect(await edgeOf(page).isVisible(), "Move has no options: no region shows").toBe(false);
    expect(await gridNow(), "The grid keeps its place and its size with Move on").toEqual(gridBefore);
    await toggle(optionsButton, true);
    await expectEdge(page, REGIONS.Show, "Show with Cue stack options on again", edgeAt);
    await expect(moveButton).toHaveAttribute("aria-pressed", "false");
    await toggle(moveButton, true);
    await expect(optionsButton).toHaveAttribute("aria-pressed", "false");
    expect(await edgeOf(page).isVisible(), "The press on Move closes the region of Cue stack options").toBe(false);
    expect(await gridNow(), "The grid keeps its place and its size after the press on Move").toEqual(gridBefore);
    await toggle(moveButton, false);
    await itemOf("Cue stack 2").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(0);
    await expect.poll(() => levels(ENGINE), { message: "Both cue stacks are stopped: the Mover is at rest" }).toEqual(levelsOf(0));

    // The view of the output in Outputs shows the same values: the Mover is released, so only the colour macro at 5 is lit.
    await showLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(1);
    await expect(debug.locator(`[data-channel="1/21"]`)).toHaveAttribute("data-value", "5");

    // STORE-LAYOUT: the field "Layout name", the button "Store layout" and the layout buttons that the operator stores.
    const layoutName = page.getByLabel("Layout name", { exact: true });
    const storeLayout = page.getByRole("button", { name: "Store layout", exact: true });
    const stored: Array<{ name: string; views: Layout }> = [];
    const buttonOf = (name: string) => bar.getByRole("button", { name, exact: true });
    /** True when a layout button is after the layout button before it: at its right in the same row, or in a row below. */
    const follows = (at: Rect, before: Rect) => at.top >= before.bottom || (at.bottom > before.top && at.left >= before.right);
    /** Each layout button is one button on the screen, in this order: the five layouts of the desk, then each stored layout in the order of storing. */
    const expectButtons = async () => {
      let before: Rect | undefined;
      for (const name of [...LAYOUTS, ...stored.map((each) => each.name)]) {
        await expect(buttonOf(name), `${name} is one layout button`).toHaveCount(1);
        await expect(buttonOf(name), `${name} is on the screen`).toBeInViewport();
        const at = await rectOf(buttonOf(name));
        if (before) expect(follows(at, before), `${name} is after the layout button before it`).toBe(true);
        before = at;
      }
    };
    /** The layout button `name` is the only one that is pressed. Its layout shows the views of `views` and no other view. */
    const expectStored = async (name: string, views: Layout) => {
      for (const other of [...LAYOUTS, ...stored.map((each) => each.name)]) await expect(buttonOf(other), `${other} is pressed in ${name}: ${other === name}`).toHaveAttribute("aria-pressed", String(other === name));
      for (const view of SHOWS[views].shown) await expect(VIEWS[view](page), `${view} shows in ${name}`).toBeVisible();
      for (const view of SHOWS[views].hidden) await expect(VIEWS[view](page), `${view} is not on the page in ${name}`).toBeHidden();
      for (const control of [...controls, layoutName, storeLayout]) await expect(control, `the bar is on the screen in ${name}`).toBeInViewport();
      expect(await scrolls(page), `the page does not scroll in ${name}`).toBe(false);
      await expectRegions(page, REGIONS[views], name);
    };
    const showStored = async (name: string, views: Layout) => {
      await buttonOf(name).click();
      await expectStored(name, views);
    };
    /** Shows the layout `from`, types `name` in the field and presses "Store layout". */
    const store = async (from: Layout, name: string) => {
      await showLayout(page, from);
      await expect(layoutName, `the field Layout name is on the screen in ${from}`).toBeInViewport();
      await expect(storeLayout, `the button Store layout is on the screen in ${from}`).toBeInViewport();
      await layoutName.fill(name);
      await storeLayout.click();
    };

    // The operator sets the Mover to full in Programmer. Then the operator stores the layout Programmer as "Gig programmer", the layout Stage as "Gig stage" and the layout Show as "Gig show".
    // The new layout button is after the last layout button. A press on "Store layout" changes no value: the output keeps 255 on the two dimmer channels.
    await showLayout(page, "Programmer");
    if ((await mover.getAttribute("aria-pressed")) !== "true") await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await faderTo(intensity, 100);
    await expect.poll(() => levels(ENGINE), { message: "The Mover at full in the programmer" }).toEqual(levelsOf(255));
    for (const { from, name } of [{ from: "Programmer", name: "Gig programmer" }, { from: "Stage", name: "Gig stage" }, { from: "Show", name: "Gig show" }] as const) {
      await store(from, name);
      stored.push({ name, views: from });
      await expectButtons();
      await expect.poll(() => levels(ENGINE), { message: `Store layout ${name} changes no value` }).toEqual(levelsOf(255));
    }

    // The name of a layout button that the bar has adds no button, and that layout keeps its views: Show shows Execute, Masters and Running, and Gig stage shows what Stage shows.
    for (const { from, name, views } of [{ from: "Patch", name: "Show", views: "Show" }, { from: "Programmer", name: "Gig stage", views: "Stage" }] as const) {
      await store(from, name);
      await expectButtons();
      await showStored(name, views);
    }

    // A press on a stored layout button shows its views and no other view, from another layout. It changes no value.
    for (const from of ["Patch", "Outputs"] as const) {
      for (const { name, views } of stored) {
        await showLayout(page, from);
        await showStored(name, views);
        await expect.poll(() => levels(ENGINE), { message: `${name} after ${from} changes no value` }).toEqual(levelsOf(255));
      }
    }

    // "Gig programmer" shows Programmer with the selection and the intensity that it had, and the debug mode of the output stays on.
    await showStored("Gig programmer", "Programmer");
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await showLayout(page, "Outputs");
    await expect(debug).toHaveCount(1);
    for (const address of [SPOT, WASH]) await expect(debug.locator(`[data-channel="1/${address}"]`)).toHaveAttribute("data-value", "255");

    // The engine saves each stored layout into the show file. A new engine opens a copy of that file, and the page has no browser storage: the desk gets the layouts from the show file.
    await expect.poll(() => readFileSync(show, "utf8").includes('"Gig programmer"') && readFileSync(show, "utf8").includes('"Gig stage"'), { message: "The show file keeps each stored layout" }).toBe(true);
    // Each stored layout is data in the show file: 12 columns, 8 rows, and the regions of the layout that showed when the operator stored it (A 78).
    await expect.poll(() => entriesIn(show).map(dataIn), { message: "The show file keeps the regions of each stored layout" }).toEqual(stored.map(({ name, views }) => dataOf(name, REGIONS[views])));
    const copy = testInfo.outputPath("layouts.bossylights");
    copyFileSync(show, copy);
    // The copy also holds one more stored layout, as data: "Only Execute" has Execute on the whole grid and no Running (OPTIONS-EDGE).
    const file = JSON.parse(readFileSync(copy, "utf8"));
    file.layouts.push({ name: ONLY_EXECUTE_NAME, columns: COLUMNS, rows: ROWS, regions: regionsOf(ONLY_EXECUTE) });
    writeFileSync(copy, JSON.stringify(file));
    const AGAIN = await openShow(copy);
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The desk starts in Show. The bar has the same layout buttons in the same order, and the programmer has no value: only the colour macro at 5 is lit.
    await expectLayout("Show");
    await expectButtons();
    // Each stored layout has its regions on the screen: the show file kept them.
    for (const { name, views } of stored) await showStored(name, views);
    await showLayout(page, "Outputs");
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(debug).toHaveCount(1);
    await expect.poll(() => levels(AGAIN), { message: "The new engine has the Mover at rest" }).toEqual(levelsOf(0));

    // The stored layouts work after the restart. "Gig programmer" shows Programmer: the operator selects the Mover and sets its intensity to full. The output has 255 on its two dimmer channels.
    await showStored("Gig programmer", "Programmer");
    await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await faderTo(intensity, 100);
    await expect.poll(() => levels(AGAIN), { message: "The Mover at full from the stored layout Gig programmer" }).toEqual(levelsOf(255));

    // "Gig stage" shows Execute and Running and keeps the value. Release in the bar removes it: the Mover is at rest.
    await showStored("Gig stage", "Stage");
    await expect.poll(() => levels(AGAIN), { message: "Gig stage changes no value" }).toEqual(levelsOf(255));
    await bar.getByRole("button", { name: "Release", exact: true }).click();
    await expect.poll(() => levels(AGAIN), { message: "Release in Gig stage removes the intensity of the Mover" }).toEqual(levelsOf(0));

    // OPTIONS-EDGE: "Only Execute" shows Execute on the whole grid and no Running. With no tool on, no region shows. The operator starts Cue stack 1 and Cue stack 2 with their buttons.
    await buttonOf(ONLY_EXECUTE_NAME).click();
    await expect(buttonOf(ONLY_EXECUTE_NAME)).toHaveAttribute("aria-pressed", "true");
    await expect(VIEWS.Execute(page)).toBeVisible();
    for (const view of DATA_VIEWS.filter((each) => each !== "Execute")) for (const part of PARTS[view](page)) await expect(part, `${view} is not on the page in ${ONLY_EXECUTE_NAME}`).toBeHidden();
    expect(await edgeOf(page).isVisible(), `With no tool on, no region shows at the right edge in ${ONLY_EXECUTE_NAME}`).toBe(false);
    await expectRegions(page, ONLY_EXECUTE, ONLY_EXECUTE_NAME);
    await stackButton("Cue stack 1").click();
    await stackButton("Cue stack 2").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");

    // "Cue stack options" shows the region with the same left edge, right edge and top as in the other layouts, and the grid is narrower. The button of Cue stack 1 opens its options there, and does not stop the cue stack.
    await toggle(optionsButton, true);
    await expectEdge(page, ONLY_EXECUTE, `${ONLY_EXECUTE_NAME} with Cue stack options on`, edgeAt);
    await stackButton("Cue stack 1").click();
    const onlyOptions = optionsOf("Cue stack 1");
    await expect(onlyOptions, `The options of Cue stack 1 show in ${ONLY_EXECUTE_NAME}, with no Running`).toBeVisible();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    const onlyAt = await rectOf(onlyOptions);
    expect(onlyAt.left >= edgeAt.left && onlyAt.right <= edgeAt.right, `The options are in the region at the right edge in ${ONLY_EXECUTE_NAME}`).toBe(true);
    await expectEdge(page, ONLY_EXECUTE, `${ONLY_EXECUTE_NAME} with the options of Cue stack 1`, edgeAt);

    // The options work there: Normal gives the Mover at full, High gives it at 50%.
    for (const { level, value } of [{ level: "Normal", value: 255 }, { level: "High", value: 128 }]) {
      const radio = onlyOptions.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: level, exact: true });
      await radio.click();
      await expect(radio).toHaveAttribute("aria-checked", "true");
      await expect.poll(() => levels(AGAIN), { message: `${level} for Cue stack 1 in ${ONLY_EXECUTE_NAME} gives the Mover ${value}` }).toEqual(levelsOf(value));
    }

    // "Cue stack options" again closes the region, and Execute has the whole grid again.
    await toggle(optionsButton, false);
    await expect(onlyOptions).toHaveCount(0);
    expect(await edgeOf(page).isVisible(), `With no tool on, no region shows at the right edge in ${ONLY_EXECUTE_NAME}`).toBe(false);
    await expectRegions(page, ONLY_EXECUTE, `${ONLY_EXECUTE_NAME} after the options close`);
  } finally {
    udp.close();
  }
});

/** The names of the layouts that the engine keeps, in the order of storing. */
const layoutsOf = async (engine: string) => (await query(engine)).layouts.map((layout) => layout.name);

/** The names of the layouts in the show file `file`, in order. A file that the engine did not finish writing gives no name. */
function layoutsIn(file: string): string[] {
  try {
    return ((JSON.parse(readFileSync(file, "utf8")).layouts ?? []) as Array<{ name: string }>).map((layout) => layout.name);
  } catch {
    return [];
  }
}

/** The 16 layouts of the operator. Each one stores the views of the layout `from`, and the layouts of the desk are each the source of at least 3 of them. */
const OWN = Array.from({ length: 16 }, (_, at) => ({ name: `Own ${at + 1}`, from: LAYOUTS[at % LAYOUTS.length] }));
const OWN_NAMES = OWN.map((own) => own.name);
/** The stored layout whose views are the views of Stage: Execute with the cue stacks, and Running. */
const OWN_PLAYS = OWN.find((own) => own.from === "Stage")!.name;

/** The views that a show file can give to the name of a built-in layout. They are not the views of that layout. Playback is the old name of Masters: a list of views with it opens (A 78). */
const OTHER_VIEWS: Record<Layout, string[]> = { Show: ["Patch"], Programmer: ["Outputs"], Patch: ["Programmer"], Outputs: ["Execute"], Stage: ["Playback"] };

// LAYOUT-BUILT-IN (owner, 2026-12-13; A 76): the names of the built-in layouts, Show, Programmer, Patch, Outputs and Stage, are in the engine. The bar and the show file use them.
// Store layout with one of these names leaves the stored layouts unchanged: from the field "Layout name", and from another client of the engine, which gets the answer Accepted. It does not use one of the 16 places.
// The operator stores 16 layouts of their own from the five layouts of the desk, and the 17th gets the refusal. The show file keeps the 16 in their order and holds no built-in name.
// A new engine that opens a copy of the file has the same layouts, in the same order, and the same DMX output: Cue stack 1 plays the Mover at full from a stored layout.
// A show file that holds the names of the five built-in layouts, with other views, between the layouts of the operator, opens without them: the layouts are the same, the five buttons of the desk keep their views, and the places that are left are free.
// LAYOUT-DATA (owner, 2026-12-14; A 78): each layout button shows the regions of its layout, also after the show file opens again. The command Store layout holds the grid and the regions, and a list of views in the show file still opens.
test("a built-in layout name stores no layout, from the field and from another client; the operator stores 16 layouts, and a new engine that opens the show file has the same layouts and the same DMX output; a show file that holds built-in names opens without them", { tag: ["@LAYOUT-BUILT-IN", "@LAYOUT-DATA"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

    const bar = barOf(page);
    const layoutName = page.getByLabel("Layout name", { exact: true });
    const storeLayout = page.getByRole("button", { name: "Store layout", exact: true });
    const layoutButtons = bar.getByRole("group", { name: "Layouts", exact: true }).getByRole("button");
    const pressedButtons = bar.getByRole("group", { name: "Layouts", exact: true }).locator('button[aria-pressed="true"]');
    const buttonOf = (name: string) => bar.getByRole("button", { name, exact: true });
    const refusal = bar.getByRole("alert");

    /** Shows the layout `from`, types `name` in the field and presses "Store layout". */
    const store = async (from: Layout, name: string) => {
      await showLayout(page, from);
      await layoutName.fill(name);
      await storeLayout.click();
    };
    /** The bar has one button for each of the five layouts of the desk, then one for each name of `own`, in this order and no other. All of them are on the screen, and the page does not scroll. */
    const expectButtons = async (own: string[]) => {
      await expect(layoutButtons, "the layout buttons").toHaveText([...LAYOUTS, ...own]);
      for (const name of [...LAYOUTS, ...own]) await expect(buttonOf(name), `${name} is on the screen`).toBeInViewport();
      expect(await scrolls(page), "the page does not scroll").toBe(false);
    };
    /** A press on the layout button `name` shows the views of the layout `views` and no other view, and only that button is pressed. */
    const showStored = async (name: string, views: Layout) => {
      await buttonOf(name).click();
      await expect(pressedButtons, `${name} is the pressed button`).toHaveText([name]);
      for (const view of SHOWS[views].shown) await expect(VIEWS[view](page), `${view} shows in ${name}`).toBeVisible();
      for (const view of SHOWS[views].hidden) await expect(VIEWS[view](page), `${view} is not on the page in ${name}`).toBeHidden();
      await expectRegions(page, REGIONS[views], name);
    };
    /** Another client of the engine sends Store layout with each name of a built-in layout, with other views. Each answer is Accepted, and the stored layouts of `engine` are `own` still. */
    const expectBuiltInStoresNothing = async (engine: string, own: string[]) => {
      for (const name of LAYOUTS) {
        expect(await send(engine, { StoreLayout: { name, columns: COLUMNS, rows: ROWS, regions: regionsOf({ Patch: [1, 1, 12, 8] }) } }), `Store layout ${name} from another client`).toBe("Accepted");
        expect(await layoutsOf(engine), `Store layout ${name} from another client leaves the stored layouts`).toEqual(own);
      }
    };
    /** The debug mode of the output: the Mover is at rest, then the operator plays Cue stack 1 from the stored layout `OWN_PLAYS`, and the output has 255 on its two dimmer channels. */
    const expectPlaysFromStored = async (engine: string) => {
      await showLayout(page, "Outputs");
      const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
      await line.getByRole("button", { name: "Debug" }).click();
      await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
      await expect.poll(() => levels(engine), { message: "The new engine has the Mover at rest" }).toEqual(levelsOf(0));
      await showStored(OWN_PLAYS, "Stage");
      const cueStack = VIEWS.Execute(page).getByRole("grid").getByRole("button", { name: /^Cue stack 1\b/ });
      await cueStack.click();
      await expect(cueStack).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => levels(engine), { message: `Cue stack 1 from ${OWN_PLAYS} plays the Mover at full` }).toEqual(levelsOf(255));
    };

    // The operator records the Mover at full as Cue stack 1. It plays: the output has 255 on its two dimmer channels.
    await showLayout(page, "Outputs");
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    await showLayout(page, "Programmer");
    const programmer = VIEWS.Programmer(page);
    await programmer.getByRole("button", { name: "Mover", exact: true }).click();
    await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await showLayout(page, "Show");
    await expect(VIEWS.Execute(page).getByRole("grid").getByRole("button", { name: /^Cue stack 1\b/ })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => levels(ENGINE), { message: "Cue stack 1 plays the Mover at full" }).toEqual(levelsOf(255));

    // The name of a built-in layout in the field stores no layout. The five buttons stay, and each shows its own views.
    for (const [at, name] of LAYOUTS.entries()) {
      await store(LAYOUTS[(at + 1) % LAYOUTS.length], name);
      expect(await layoutsOf(ENGINE), `the field with ${name} stores no layout`).toEqual([]);
    }
    await expectButtons([]);
    // The same names from another client of the engine: Accepted, and nothing is stored.
    await expectBuiltInStoresNothing(ENGINE, []);
    for (const layout of LAYOUTS) await showStored(layout, layout);
    await expect.poll(() => levels(ENGINE), { message: "Store layout with a built-in name changes no value" }).toEqual(levelsOf(255));

    // The operator stores 16 layouts of their own. Each one is a new button after the last button, and it changes no value.
    const own: string[] = [];
    for (const { name, from } of OWN) {
      await store(from, name);
      own.push(name);
      await expect(layoutButtons, `${name} is the last layout button`).toHaveText([...LAYOUTS, ...own]);
    }
    await expectButtons(OWN_NAMES);
    expect(await layoutsOf(ENGINE), "the engine keeps the 16 layouts in the order of storing").toEqual(OWN_NAMES);
    await expect.poll(() => levels(ENGINE), { message: "Store layout changes no value" }).toEqual(levelsOf(255));

    // The 17th layout gets the refusal and no button. A built-in name is Accepted from another client, and the 16 layouts stay.
    await store("Show", "Own 17");
    await expect(refusal).toHaveText("The desk has at most 16 stored layouts.");
    await expectButtons(OWN_NAMES);
    expect(await layoutsOf(ENGINE), "the 17th layout is not stored").toEqual(OWN_NAMES);
    await expectBuiltInStoresNothing(ENGINE, OWN_NAMES);

    // The show file keeps the 16 layouts in their order and no name of a built-in layout.
    await expect.poll(() => layoutsIn(show), { message: "The show file keeps the 16 layouts and no built-in name" }).toEqual(OWN_NAMES);
    await expect.poll(async () => (await query(ENGINE)).show, { message: "The engine has saved the show file" }).toBe("Kept");
    const saved = testInfo.outputPath("own-layouts.bossylights");
    copyFileSync(show, saved);

    // A new engine opens a copy of the file, and the page has no browser storage. The layouts are the same, each one shows the views that it stored, and the output is the same.
    const AGAIN = await openShow(saved);
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect((await query(AGAIN)).show).toBe("Kept");
    expect(await layoutsOf(AGAIN), "the new engine has the same layouts in the same order").toEqual(OWN_NAMES);
    await expectButtons(OWN_NAMES);
    for (const { name, from } of OWN) await showStored(name, from);
    await expectPlaysFromStored(AGAIN);
    await expectBuiltInStoresNothing(AGAIN, OWN_NAMES);

    // A show file that holds the five built-in names, with other views, between 12 layouts of the operator. It has 17 entries. The new engine opens it, and it has the 12 layouts and no built-in name.
    const kept = OWN_NAMES.slice(0, 12);
    const file = JSON.parse(readFileSync(saved, "utf8"));
    const entry = (name: string) => file.layouts.find((layout: { name: string }) => layout.name === name);
    const [first, second, third, fourth] = [kept.slice(0, 4), kept.slice(4, 8), kept.slice(8, 10), kept.slice(10)];
    file.layouts = [
      { name: "Show", views: OTHER_VIEWS.Show },
      ...first.map(entry),
      { name: "Programmer", views: OTHER_VIEWS.Programmer },
      ...second.map(entry),
      { name: "Patch", views: OTHER_VIEWS.Patch },
      { name: "Outputs", views: OTHER_VIEWS.Outputs },
      ...third.map(entry),
      { name: "Stage", views: OTHER_VIEWS.Stage },
      ...fourth.map(entry),
    ];
    expect(file.layouts, "the show file of the test holds the 12 layouts and the 5 built-in names").toHaveLength(17);
    const named = testInfo.outputPath("built-in-names.bossylights");
    writeFileSync(named, JSON.stringify(file));
    const OPENED = await openShow(named);
    await page.goto(`/?engine=ws://${OPENED}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect((await query(OPENED)).show, "the show file with built-in names opens").toBe("Kept");
    expect(await layoutsOf(OPENED), "the new engine has the 12 layouts and no built-in name").toEqual(kept);
    await expectButtons(kept);
    // The five buttons of the desk keep their own views, and the 12 layouts of the operator keep theirs.
    for (const layout of LAYOUTS) await showStored(layout, layout);
    for (const { name, from } of OWN.slice(0, 12)) await showStored(name, from);
    await expectPlaysFromStored(OPENED);
    await expectBuiltInStoresNothing(OPENED, kept);

    // The 4 places that are left are free: the operator stores 4 more layouts, and the 17th layout gets the refusal.
    const more = OWN.slice(12);
    for (const { name, from } of more) {
      await store(from, name);
      await expect(layoutButtons, `${name} is the last layout button`).toHaveText([...LAYOUTS, ...OWN_NAMES.slice(0, OWN_NAMES.indexOf(name) + 1)]);
    }
    expect(await layoutsOf(OPENED), "the engine keeps the 16 layouts").toEqual(OWN_NAMES);
    await store("Show", "Own 17");
    await expect(refusal).toHaveText("The desk has at most 16 stored layouts.");
    await expectButtons(OWN_NAMES);
    await expect.poll(() => levels(OPENED), { message: "Store layout changes no value" }).toEqual(levelsOf(255));
  } finally {
    udp.close();
  }
});

/** A stored layout that is not one of the five layouts of the desk: Masters is a strip of 2 rows above Execute and Running. */
const STRIP: Regions = { Masters: [1, 1, 12, 2], Execute: [1, 3, 8, 6], Running: [9, 3, 4, 6] };

/** The lists of views of old show files: a stored layout with `views` and no regions. Playback is the old name of Masters. `shows` is what each list shows. */
const OLD_LISTS: Array<{ name: string; views: string[]; shows: DataView[] }> = [
  { name: "Old show", views: ["Execute", "Playback", "Running"], shows: ["Execute", "Masters", "Running"] },
  { name: "Old pair", views: ["Programmer", "Masters"], shows: ["Programmer", "Masters"] },
  { name: "Old two", views: ["Programmer", "Patch"], shows: ["Programmer", "Patch"] },
  { name: "Old lone", views: ["Running"], shows: ["Running"] },
];

// LAYOUT-DATA (owner, 2026-12-14; A 67, A 78): the desk draws each layout from its data: 12 columns, 8 rows and one region for each view. The show file holds the layout Strip as data, with regions that no layout of the desk has,
// and 4 stored layouts with a list of views and no regions. The show file opens. Strip shows its views in its regions, and each list shows its views, each in a region of its own that covers no other view. Playback in a list is the view Masters.
// The operator sets the Mover to full. A press on each layout button changes no value. Store layout stores the layout that shows with its regions: a copy of Strip has the regions of Strip, and a copy of a list has the regions that its list showed.
// The show file keeps them as data: 12 columns, 8 rows, and the regions with the name Masters. A new engine opens a copy of the file, and each layout button shows the same regions as before.
test("the desk draws a stored layout from its regions in the show file, a show file with a list of views opens and each view gets a region, and Store layout stores the regions of the layout that shows", { tag: ["@LAYOUT-DATA"] }, async ({ page, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    const garage = JSON.parse(readFileSync(GARAGE, "utf8"));
    garage.layouts = [{ name: "Strip", columns: COLUMNS, rows: ROWS, regions: regionsOf(STRIP) }, ...OLD_LISTS.map(({ name, views }) => ({ name, views }))];
    const written = testInfo.outputPath("regions.bossylights");
    writeFileSync(written, JSON.stringify(garage));
    const OPENED = await openShow(written);
    expect((await query(OPENED)).show, "the show file with a layout as data and lists of views opens").toBe("Kept");
    await page.goto(`/?engine=ws://${OPENED}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(OPENED, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

    const bar = barOf(page);
    const layoutName = page.getByLabel("Layout name", { exact: true });
    const storeLayout = page.getByRole("button", { name: "Store layout", exact: true });
    const layoutButtons = bar.getByRole("group", { name: "Layouts", exact: true }).getByRole("button");
    const pressedButtons = bar.getByRole("group", { name: "Layouts", exact: true }).locator('button[aria-pressed="true"]');
    const buttonOf = (name: string) => bar.getByRole("button", { name, exact: true });
    const fileNames = ["Strip", ...OLD_LISTS.map((old) => old.name)];
    await expect(layoutButtons, "the layout buttons: the five layouts of the desk, then each layout of the show file in its order").toHaveText([...LAYOUTS, ...fileNames]);

    /** A press on the layout button `name` shows the views `shows` and no other view. The page does not scroll, and the output has the Mover at full on `engine`: a press changes no value. */
    const press = async (name: string, shows: DataView[], engine: string) => {
      await buttonOf(name).click();
      await expect(pressedButtons, `${name} is the pressed button`).toHaveText([name]);
      for (const view of DATA_VIEWS) {
        for (const part of PARTS[view](page)) {
          if (shows.includes(view)) await expect(part, `${view} shows in ${name}`).toBeVisible();
          else await expect(part, `${view} is not on the page in ${name}`).toBeHidden();
        }
      }
      expect(await scrolls(page), `the page does not scroll in ${name}`).toBe(false);
      await expect.poll(() => levels(engine), { message: `${name} changes no value` }).toEqual(levelsOf(255));
    };
    /** The debug mode of the output is on in Outputs. */
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    const debugOn = async () => {
      await showLayout(page, "Outputs");
      await line.getByRole("button", { name: "Debug" }).click();
      await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    };
    /** The operator selects the Mover and sets its intensity to full in Programmer. The output has 255 on its two dimmer channels. */
    const moverToFull = async (engine: string) => {
      await showLayout(page, "Programmer");
      const programmer = VIEWS.Programmer(page);
      await programmer.getByRole("button", { name: "Mover", exact: true }).click();
      await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
      await expect.poll(() => levels(engine), { message: "The Mover at full in the programmer" }).toEqual(levelsOf(255));
    };

    // The debug mode of the output is on. The Mover is at full.
    await debugOn();
    await moverToFull(OPENED);

    // Strip shows its regions from the show file, and each list shows its views. The layouts of the desk keep their own regions.
    await press("Strip", ["Masters", "Execute", "Running"], OPENED);
    await expectRegions(page, STRIP, "Strip");
    const defaults: Record<string, Partial<Record<DataView, Rect>>> = {};
    for (const { name, shows } of OLD_LISTS) {
      await press(name, shows, OPENED);
      await expectDefaultRegions(page, shows, name);
      defaults[name] = Object.fromEntries(await Promise.all(shows.map(async (view) => [view, await viewRect(page, view)])));
    }
    for (const layout of LAYOUTS) {
      await press(layout, Object.keys(REGIONS[layout]) as DataView[], OPENED);
      await expectRegions(page, REGIONS[layout], layout);
    }

    // Store layout from Strip and from "Old show". Each new layout button comes after the last one, and no press changes a value.
    const store = async (from: string, name: string) => {
      await buttonOf(from).click();
      await layoutName.fill(name);
      await storeLayout.click();
    };
    const copies = ["Strip copy", "Old show copy"];
    await store("Strip", copies[0]);
    await store("Old show", copies[1]);
    await expect(layoutButtons, "each stored layout is a new button after the last one").toHaveText([...LAYOUTS, ...fileNames, ...copies]);
    await expect.poll(() => levels(OPENED), { message: "Store layout changes no value" }).toEqual(levelsOf(255));

    // The show file keeps each copy as data. The copy of Strip has the regions of Strip. The copy of "Old show" has 3 regions in the 12 columns and 8 rows, with the name Masters, and they cover no other region.
    await expect.poll(() => entriesIn(written).map((entry) => entry.name), { message: "The show file keeps each layout in the order of storing" }).toEqual([...fileNames, ...copies]);
    const entryOf = (name: string) => entriesIn(written).find((entry) => entry.name === name)!;
    expect(dataIn(entryOf("Strip")), "the show file keeps the layout Strip as it was").toEqual(dataOf("Strip", STRIP));
    expect(dataIn(entryOf(copies[0])), "Store layout stores the regions of Strip").toEqual(dataOf(copies[0], STRIP));
    const oldCopy = entryOf(copies[1]);
    expect([oldCopy.columns, oldCopy.rows], "Store layout stores the grid of the layout that shows").toEqual([COLUMNS, ROWS]);
    expect(oldCopy.regions.map(({ view }) => view).sort(), "the copy of Old show has a region for each of its views, and Masters has its new name").toEqual(["Execute", "Masters", "Running"]);
    for (const { view, at } of oldCopy.regions) {
      expect(at.every((number) => Number.isInteger(number) && number >= 1) && at[0] + at[2] - 1 <= COLUMNS && at[1] + at[3] - 1 <= ROWS, `${view} has a region inside the grid`).toBe(true);
    }
    for (const [at, a] of oldCopy.regions.entries()) for (const b of oldCopy.regions.slice(at + 1)) expect(covers(a.at, b.at), `the region of ${a.view} covers no cell of ${b.view}`).toBe(false);

    // The copies show the stored regions, and "Old show" shows the same regions as its copy. A press changes no value.
    await press("Strip copy", ["Masters", "Execute", "Running"], OPENED);
    await expectRegions(page, STRIP, "Strip copy");
    await press("Old show", OLD_LISTS[0].shows, OPENED);
    await expectRegions(page, regionsIn(oldCopy), "Old show, with the regions of its copy");
    await press("Old show copy", OLD_LISTS[0].shows, OPENED);
    await expectRegions(page, regionsIn(oldCopy), "Old show copy");

    // A new engine opens a copy of the show file, and the page has no browser storage. Each layout button comes back, and shows the regions that it had.
    const copy = testInfo.outputPath("regions-again.bossylights");
    copyFileSync(written, copy);
    const AGAIN = await openShow(copy);
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect((await query(AGAIN)).show, "the copy of the show file opens").toBe("Kept");
    await expect(layoutButtons, "the layout buttons come back in their order").toHaveText([...LAYOUTS, ...fileNames, ...copies]);
    await debugOn();
    await moverToFull(AGAIN);
    for (const layout of LAYOUTS) {
      await press(layout, Object.keys(REGIONS[layout]) as DataView[], AGAIN);
      await expectRegions(page, REGIONS[layout], `${layout} after the show file opens again`);
    }
    for (const name of ["Strip", copies[0]]) {
      await press(name, ["Masters", "Execute", "Running"], AGAIN);
      await expectRegions(page, STRIP, `${name} after the show file opens again`);
    }
    await press(copies[1], OLD_LISTS[0].shows, AGAIN);
    await expectRegions(page, regionsIn(oldCopy), "Old show copy after the show file opens again");
    // Each list gets the same default regions as before.
    for (const { name, shows } of OLD_LISTS) {
      await press(name, shows, AGAIN);
      for (const view of shows) expect(await viewRect(page, view), `${view} in ${name} has the same region after the show file opens again`).toEqual(defaults[name][view]);
    }
  } finally {
    udp.close();
  }
});
