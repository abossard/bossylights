import { expect, GARAGE, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { resolve } from "node:path";
import { query, send, sent } from "../api";
import { refuseInOrder } from "../commands";
import type { Command, StoredLayout } from "../../ui/src/engine-api.ts";
import { againOf, APP_WINDOW, ATTRIBUTES, BAR_WINDOWS, barOf, cellOf, checkLayout, DRAWING, expectDeskEdge, expectGreen, expectOptionsEdge, expectRedButton, expectStill, LAYOUTS, programmerOf, putInRegion, putTapTempo, selectFixture, showAttribute, showLayout, showMasters, SMALL_WINDOW, tempoOf, toolsOf, useLayout, type Edge, type Layout } from "../layout";
import { DESK_LAYOUTS, faultOf, grid, hide, place } from "../../theorylab/src/round3/layouts.js";
import { afterEngine, afterFile, afterTransitions, fitted, settled } from "../settled";
import type { Network } from "../ddp";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;

/** The views of the desk. A region has its name, and the output list and the show file controls have their own controls. */
const VIEWS = {
  Execute: (page: Page) => page.getByRole("region", { name: "Execute", exact: true }),
  Masters: (page: Page) => page.getByRole("region", { name: "Masters", exact: true }),
  /** Your rig live, in rows by group (VISUALIZER-LIVE). */
  Visualizer: (page: Page) => page.getByRole("region", { name: "Visualizer", exact: true }),
  Running: (page: Page) => page.getByRole("region", { name: "Running", exact: true }),
  Programmer: (page: Page) => page.getByRole("region", { name: "Programmer", exact: true }),
  Patch: (page: Page) => page.getByRole("region", { name: "Patch", exact: true }),
  Outputs: (page: Page) => page.getByTestId("outputs"),
  "Show file": (page: Page) => page.getByRole("region", { name: "Show file", exact: true }),
  Why: (page: Page) => page.getByRole("region", { name: "Why", exact: true }),
  Attribute: (page: Page) => page.getByRole("region", { name: "Attribute", exact: true }),
  "Fixture selection": (page: Page) => page.getByRole("region", { name: "Fixture selection", exact: true }),
};
type View = keyof typeof VIEWS;

/** The views that each layout shows, and the views of the other layouts that it does not show (A 67). */
const SHOWS: Record<Layout, { shown: View[]; hidden: View[] }> = {
  Show: { shown: ["Execute", "Visualizer", "Running"], hidden: ["Programmer", "Patch", "Outputs", "Show file", "Why", "Attribute", "Fixture selection", "Masters"] },
  Programmer: { shown: ["Programmer", "Attribute", "Fixture selection"], hidden: ["Execute", "Visualizer", "Masters", "Running", "Patch", "Outputs", "Show file", "Why"] },
  Patch: { shown: ["Patch", "Why"], hidden: ["Execute", "Visualizer", "Masters", "Running", "Programmer", "Outputs", "Show file", "Attribute", "Fixture selection"] },
  Outputs: { shown: ["Outputs", "Show file"], hidden: ["Execute", "Visualizer", "Masters", "Running", "Programmer", "Patch", "Why", "Attribute", "Fixture selection"] },
  Stage: { shown: ["Visualizer", "Execute", "Running"], hidden: ["Masters", "Programmer", "Patch", "Outputs", "Show file", "Why", "Attribute", "Fixture selection"] },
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
/** The grid of a layout: its columns and its rows. A check takes it as the last argument, and has the first grid when it gets none (LAYOUT-GRID). */
type Grid = { columns: number; rows: number };
const FIRST_GRID: Grid = { columns: COLUMNS, rows: ROWS };

/** The views that a layout holds. A region of a view is its column, its row, its columns and its rows, counted from 1, as a control on a page of Execute (A 33, A 67, A 78). */
type DataView = "Execute" | "Masters" | "Running" | "Programmer" | "Patch" | "Outputs" | "Show file" | "Why" | "Attribute" | "Fixture selection" | "Visualizer";
/** The region of a view. The Visualizer draws in 2D, and in 3D when its region says so (VISUALIZER-LIVE). */
type Region = [column: number, row: number, columns: number, rows: number, draws?: "3D"];
type Regions = Partial<Record<DataView, Region>>;
const DATA_VIEWS: DataView[] = ["Execute", "Masters", "Running", "Programmer", "Patch", "Outputs", "Show file", "Why", "Attribute", "Fixture selection", "Visualizer"];

/** The regions of the five layouts of the desk (owner, 2026-12-14). The regions of each layout cover the 12 columns and the 8 rows. Show file is a view of its own: Outputs has 5 rows and Show file has the 3 rows below it (SHOW-FILE-PANE). Why is a view of its own: Patch has 8 columns and Why has the 4 columns right of it (WHY-PANE). Programmer has 3 views: the Programmer, Attribute at its right and the Fixture selection below them (PROGRAMMER-LAYOUT). */
const REGIONS: Record<Layout, Regions> = {
  Show: { Execute: [1, 1, 9, 8], Visualizer: [10, 1, 3, 3], Running: [10, 4, 3, 5] },
  Programmer: { Programmer: [1, 1, 10, 6], Attribute: [11, 1, 2, 6], "Fixture selection": [1, 7, 12, 2] },
  Patch: { Patch: [1, 1, 8, 8], Why: [9, 1, 4, 8] },
  Outputs: { Outputs: [1, 1, 12, 5], "Show file": [1, 6, 12, 3] },
  Stage: { Visualizer: [1, 1, 9, 4, "3D"], Execute: [1, 5, 9, 4], Running: [10, 1, 3, 8] },
};

/** The element of a view on the screen: the region with the name of the view. */
const PARTS: Record<DataView, (page: Page) => Locator[]> = {
  Execute: (page) => [VIEWS.Execute(page)],
  Masters: (page) => [VIEWS.Masters(page)],
  Visualizer: (page) => [VIEWS.Visualizer(page)],
  Running: (page) => [VIEWS.Running(page)],
  Programmer: (page) => [VIEWS.Programmer(page)],
  Patch: (page) => [VIEWS.Patch(page)],
  Outputs: (page) => [page.getByRole("region", { name: "Outputs", exact: true })],
  "Show file": (page) => [VIEWS["Show file"](page)],
  Why: (page) => [VIEWS.Why(page)],
  Attribute: (page) => [VIEWS.Attribute(page)],
  "Fixture selection": (page) => [VIEWS["Fixture selection"](page)],
};

/** The edges of a view on the screen: the edges of all its parts. */
async function viewRect(page: Page, view: DataView): Promise<Rect> {
  const rects = await Promise.all(PARTS[view](page).map(rectOf));
  return { left: Math.min(...rects.map((at) => at.left)), top: Math.min(...rects.map((at) => at.top)), right: Math.max(...rects.map((at) => at.right)), bottom: Math.max(...rects.map((at) => at.bottom)) };
}

/** The fixed region at the right edge of the desk. It shows the options of the tool that is on, and it does not show with no tool on (OPTIONS-EDGE, A 70). */
const edgeOf = (page: Page) => page.getByTestId("options-edge");

/** The grid of a layout on the screen: the window above the bar, and left of the region at the right edge while it shows (A 66, A 69, A 70). A cell is its width divided by the columns of the layout and its height divided by the rows. */
async function gridOf(page: Page, size: Grid = FIRST_GRID) {
  const edge = edgeOf(page);
  const width = (await edge.isVisible()) ? (await rectOf(edge)).left : await page.evaluate(() => window.innerWidth);
  const height = (await rectOf(barOf(page))).top;
  return { width, height, cell: { width: width / size.columns, height: height / size.rows } };
}

/**
 * The view head (VIEW-HEAD, A 107): the tokens of the tab Round 3 of the Lab, `theorylab/src/round3/RoundThree.jsx` and `theorylab/src/concepts/concepts.css`.
 * A view in a region of 2 rows or more shows its name in a head at the top of its pane: a heading with the name of the view, in a bar of 30 px over the whole width of the pane. The bar has the ground --s1, and the name has the colour --mute in the display font at weight 800.
 * The pane is a flat panel in the ground --bg, with no shadow and no round corner, in a room that is darker. A view in a strip of 1 row shows no head.
 * The reads do not wait: a head that is not there fails at once.
 */
type Colour = [number, number, number];
const HEAD_HEIGHT = 30;
const PANEL: Colour = [28, 26, 23];
const HEAD_GROUND: Colour = [38, 35, 31];
const HEAD_NAME: Colour = [196, 187, 173];
const brightness = ([red, green, blue]: Colour) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;

/** The panes on the screen: each with its box, its ground and its head, the bar of the heading with the name of the view. The room is the ground behind the grid of the layout. */
const readHeads = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    /** The colour as red, green, blue and alpha: the canvas reads each syntax that the page uses. */
    const rgbaOf = (colour: string): [number, number, number, number] => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      const [red, green, blue, alpha] = canvas.getImageData(0, 0, 1, 1).data;
      return [red, green, blue, alpha];
    };
    const groundOf = (element: Element) => rgbaOf(getComputedStyle(element).backgroundColor);
    /** The colour behind an element: its layers of background from the first layer with no alpha up to the element, over the white of the page. */
    const roomOf = (element: Element | null): Colour => {
      const layers: Array<[number, number, number, number]> = [];
      for (let up = element; up; up = up.parentElement) {
        const layer = groundOf(up);
        if (layer[3] > 0) layers.push(layer);
        if (layer[3] === 255) break;
      }
      let colour: Colour = [255, 255, 255];
      for (const [red, green, blue, alpha] of layers.reverse()) colour = [red, green, blue].map((part, at) => Math.round((part * alpha) / 255 + colour[at] * (1 - alpha / 255))) as Colour;
      return colour;
    };
    const boxOf = (element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return { left, top, width, height };
    };
    const flatOf = (element: Element) => {
      const { boxShadow, borderRadius } = getComputedStyle(element);
      return [boxShadow, borderRadius];
    };
    const panes = [...document.querySelectorAll<HTMLElement>("[data-view]")]
      .filter((pane) => pane.checkVisibility())
      .map((pane) => {
        const view = pane.getAttribute("data-view") ?? "";
        const name = [...pane.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, [role="heading"]')].find((heading) => heading.checkVisibility() && (heading.textContent ?? "").trim() === view);
        /** The head is the nearest part around the name that has a ground of its own. */
        let bar: HTMLElement | null = name ?? null;
        while (bar && bar !== pane && groundOf(bar)[3] === 0) bar = bar.parentElement;
        const head =
          name && bar
            ? { box: boxOf(bar), ground: groundOf(bar), flat: flatOf(bar), ownGround: bar !== pane, colour: rgbaOf(getComputedStyle(name).color), family: getComputedStyle(name).fontFamily, weight: getComputedStyle(name).fontWeight }
            : null;
        return { view, box: boxOf(pane), ground: groundOf(pane), flat: flatOf(pane), head };
      });
    return { room: roomOf(document.querySelector('[data-testid="layout"]')), panes };
  });

/** Each view of `regions` is a flat panel in a darker room. A view with 2 rows or more shows its name in a head in a bar of 30 px at the top, and a view with 1 row, a strip, shows no head. */
async function expectHeads(page: Page, regions: Regions, where: string) {
  const { room, panes } = await readHeads(page);
  for (const [view, [, , , rows]] of Object.entries(regions) as Array<[DataView, Region]>) {
    const read = panes.find((each) => each.view === view);
    expect(read, `${view} has a pane on the screen in ${where}`).toBeDefined();
    const { box, ground, flat, head } = read!;
    const heads = await page.locator(`[data-view="${view}"]`).getByRole("heading", { name: view, exact: true }).count();
    if (rows === 1) expect(heads, `${view} has 1 row in ${where}: a strip shows no head`).toBe(0);
    else {
      expect(heads, `${view} shows its name in a head in ${where}`).toBe(1);
      expect(head?.ownGround, `the head of ${view} has a ground of its own in ${where}`).toBe(true);
      const bar = head!;
      expect(Math.abs(bar.box.top - box.top), `the head of ${view} is at the top of its pane in ${where}`).toBeLessThanOrEqual(1);
      expect(Math.abs(bar.box.left - box.left), `the head of ${view} starts at the left edge of its pane in ${where}`).toBeLessThanOrEqual(1);
      expect(Math.abs(bar.box.width - box.width), `the head of ${view} has the width of its pane in ${where}`).toBeLessThanOrEqual(1);
      expect(Math.abs(bar.box.height - HEAD_HEIGHT), `the head of ${view} is ${HEAD_HEIGHT} px high in ${where}`).toBeLessThanOrEqual(0.5);
      expect(bar.ground, `the head of ${view} has the ground ${HEAD_GROUND} in ${where}`).toEqual([...HEAD_GROUND, 255]);
      expect(bar.flat, `the head of ${view} has no shadow and no round corner in ${where}`).toEqual(["none", "0px"]);
      expect(bar.colour, `the name in the head of ${view} has the colour ${HEAD_NAME} in ${where}`).toEqual([...HEAD_NAME, 255]);
      expect(bar.family, `the name in the head of ${view} is in the display font in ${where}`).toContain("Big Shoulders Display");
      expect(bar.weight, `the name in the head of ${view} has weight 800 in ${where}`).toBe("800");
    }
    expect(ground, `the pane of ${view} is a flat panel in the ground ${PANEL} in ${where}`).toEqual([...PANEL, 255]);
    expect(flat, `the pane of ${view} has no shadow and no round corner in ${where}`).toEqual(["none", "0px"]);
    expect(brightness(room), `the room behind the panels is darker than the panel of ${view} in ${where}`).toBeLessThan(brightness(PANEL));
  }
}

/**
 * The layout that shows is as the operator needs it (ARRANGE-READ). This is a check of readability and not of pixels (owner, 2026-12-15).
 * The shared check reads the layout: no view covers another view, the bar or the region at the right edge, and each control can be reached and each text shows in full, also in the region at the right edge.
 * Each view of `regions` is in its region of the grid `size`. While the region at the right edge shows (A 70), the grid ends at its left edge, so the grid is narrower than the window and each view is in its region of that narrower grid.
 * The region is at the right edge of the window and starts at the top of the desk. The page does not scroll. Running is a view of its own: its button Release all stays inside it.
 */
async function expectShown(page: Page, regions: Regions, where: string, size: Grid = FIRST_GRID) {
  await checkLayout(page, where);
  await expectHeads(page, regions, where);
  if (await edgeOf(page).isVisible()) {
    const at = await rectOf(edgeOf(page));
    const full = await page.evaluate(() => window.innerWidth);
    const grid = await gridOf(page, size);
    expect(grid.width, `the grid is narrower than the window in ${where}`).toBeLessThan(full);
    expect(full - at.right, `the region is at the right edge of the window in ${where}`).toBeLessThanOrEqual(grid.cell.width / 2);
    expect(at.top, `the region starts at the top of the desk in ${where}`).toBeLessThanOrEqual(grid.cell.height / 2);
  }
  expect(await scrolls(page), `the page does not scroll in ${where}`).toBe(false);
  await expectRegions(page, regions, where, size);
  if ("Running" in regions) {
    const running = await rectOf(VIEWS.Running(page));
    const release = await rectOf(VIEWS.Running(page).getByRole("button", { name: "Release all", exact: true }));
    expect(release.top >= running.top && release.bottom <= running.bottom, `Release all is inside Running in ${where}`).toBe(true);
  }
}

/**
 * Each view of `regions` is in its region on the screen: each edge is less than half a cell from its grid line, so the line is the nearest one.
 * The height of the views Outputs and Show file comes from their content, so their bottom edge has no check. No view covers another view.
 */
async function expectRegions(page: Page, regions: Regions, where: string, size: Grid = FIRST_GRID) {
  const grid = await gridOf(page, size);
  const placed: Array<[string, Rect]> = [];
  for (const [view, [column, row, columns, rows]] of Object.entries(regions) as Array<[DataView, Region]>) {
    const at = await viewRect(page, view);
    placed.push([view, at]);
    const lines = { left: (column - 1) * grid.cell.width, right: (column - 1 + columns) * grid.cell.width, top: (row - 1) * grid.cell.height, bottom: (row - 1 + rows) * grid.cell.height };
    for (const edge of ["left", "right", "top", "bottom"] as const) {
      if ((view === "Outputs" || view === "Show file") && edge === "bottom") continue;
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

/** A stored layout in the show file: its grid, and its views with the region of each (A 78). */
type Entry = { name: string; columns: number; rows: number; regions: Array<{ view: DataView; at: Region; draws?: "3D" }> };

const regionsOf = (regions: Regions) => Object.entries(regions).map(([view, [column, row, columns, rows, draws]]): Entry["regions"][number] => ({ view: view as DataView, at: [column, row, columns, rows], ...(draws && { draws }) }));
const regionsIn = (entry: Entry): Regions => Object.fromEntries(entry.regions.map(({ view, at, draws }) => [view, draws ? [...at, draws] : at]));
/** The regions as sorted lines, for a comparison that does not depend on their order. */
const linesOf = (regions: Entry["regions"]) => regions.map(({ view, at, draws }) => [view, at.join(","), draws ?? []].flat().join(" ")).sort();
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

/** The layout buttons of the desk in the bar, in order: the five layouts above, then Song (SONG-ADD-FOLDER). The tests arrange the five. Song has no region in them. */
const BAR = [...LAYOUTS, "Song", "Engine"] as const;

/** The stored layouts of the operator in the show file `file`: the entries that are not a layout of the desk. The show file may also keep a layout of the desk that the operator stored in place (STORE-AGAIN, A 86). */
const ownIn = (file: string) => entriesIn(file).filter((entry) => !(BAR as readonly string[]).includes(entry.name));

/** The first number that "+" gives to a new layout: the layouts of the desk have the numbers before it (A 87). */
const FIRST_NUMBER = BAR.length + 1;
/** The name that "+" gives next: the smallest whole number from `FIRST_NUMBER` that no layout button has as its name (A 87). */
function nextNumber(names: string[]): string {
  let number = FIRST_NUMBER;
  while (names.includes(String(number))) number += 1;
  return String(number);
}

/** "Store layout" is in the line under the bar, and "+" is in the bar after the layout buttons (STORE-AGAIN). */
const storeOf = (page: Page) => toolsOf(page).getByRole("button", { name: "Store layout", exact: true });
const plusOf = (page: Page) => barOf(page).getByRole("button", { name: "+", exact: true });
/** The layout buttons in the group "Layouts": each has `aria-pressed`, so a button "+" in the group is not one of them. */
const layoutButtonsOf = (page: Page) => barOf(page).getByRole("group", { name: "Layouts", exact: true }).locator("button[aria-pressed]");
/** The mark of a change that is not stored: it is in the lit layout button and has no text, so the name of the button stays (A 86). */
const changedOf = (page: Page) => barOf(page).getByTestId("layout-changed");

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
// The bar holds Blackout, the layout buttons Show, Programmer, Patch, Outputs and Stage, Release and the Grand Master. It is on the screen in each layout.
// ARRANGE-SIZE (owner, 2026-12-14): the line under the bar holds the tools of the layout, Arrange and Lock. Lock moved there from the bar.
// The desk starts in Show. A press on a layout button shows its layout and no other view (A 67): the view of another layout is not on the page.
// A press on a layout button changes no value. The selection and the intensity of the programmer, and the debug mode of the output, stay when the operator comes back (A 67).
// SHOW-FILE-PANE (owner, 2026-12-14; desk layout round 3): Show file is a view of its own. The layout Outputs has Outputs at 1, 1, 12, 5 and Show file at 1, 6, 12, 3, and no other layout shows Show file.
// The operator sets the Mover to full in Programmer. Then the operator operates the Grand Master, Blackout and Release in the bar, each from another layout.
// Release in the bar removes the values of the selection from the programmer, in each layout (A 68).
// OPTIONS-SIDE (owner, 2026-12-11; A 70): in Show, Running and the options of a cue stack are in one fixed region at the right of Execute. The options never open on the grid.
// The operator records two cue stacks of the Mover, at 50% and at full, and shows Show. Running is at the right of the grid. "Cue stack options" and the button of Cue stack 1 open its options in the same region.
// Running and the options are on the screen together. The options work there: High for Cue stack 1 gives the Mover 128, and Stop in Running gives the Mover 255. (OPTIONS-EDGE replaces the place of the region: the grid gets narrower.)
// OPTIONS-EDGE (owner, 2026-12-14; replaces the side region of A 70): one fixed region at the right edge of the desk shows the options of the tool that is on, in each layout. With no tool on, no region shows.
// "Cue stack options" shows the region at once, and the grid of the layout gets narrower: each view keeps its region of the narrower grid, and no view or Running button is covered. The region is at the right edge in each layout and for each cue stack, and it covers no view and not the bar.
// ARRANGE-READ (owner, 2026-12-15): the test checks the intent of each layout and not pixels. It calls the shared check of the layout that shows after each change of the layout: a press on a layout button, "+", Store layout, a stored layout, and the options at the right edge.
// The operator changes the priority level of Cue stack 1 in the region from Programmer, Patch, Outputs, Stage and Show, and the output has the exact value of the Mover each time. Move has no options: no region shows.
// The stored layout "Only Execute" has Execute and no Running. The options of a cue stack work there, in the region: Running is a view of its own.
// STORE-LAYOUT (owner, 2026-12-11; A 72), STORE-AGAIN (owner, 2026-12-14; A 86 to A 89 replace A 72): the button "+" in the bar and the button "Store layout" in the line under the bar are on the screen in each layout, and the field "Layout name" is gone.
// The operator sets the Mover to full, then adds a layout from Programmer, from Stage and from Show with "+". Each new layout button has the next free number as its name, comes after the last layout button, shows the views that its layout had and no other view, and is the lit button. No press changes a value.
// A press on "Store layout" stores the layout that shows in its place: it adds no button, and that layout keeps its views.
// The show file keeps each stored layout. A new engine opens a copy of it, and the page has no browser storage: the buttons come back in their order, and the operator works the Mover from them.
// LAYOUT-DATA (owner, 2026-12-14; A 67, A 78): a layout is data, with 12 columns, 8 rows and one region for each view. The desk draws each layout from it: the regions of the five layouts are on the screen, with the Visualizer in Show and no view Masters in a layout of the desk.
// A layout that the operator adds keeps the regions of the layout that showed, also for Show. The show file keeps them as data, and a copy of it gives the same regions on the screen. A press on a layout button changes no value.
test("the bar holds Blackout, the layout buttons, Release and the Grand Master, and the line under it holds Arrange and Lock, in each layout, and a press on a layout button shows its layout only; one fixed region at the right edge shows the options of the tool that is on, in each layout, and the grid gets narrower with no view covered, and with no tool on no region shows; Running is a view of its own, and the options work in a layout with no Running; + adds a layout button that shows the stored views, Store layout stores the layout that shows in its place, and the show file keeps them; each layout has its regions on the grid of 12 columns and 8 rows, and a stored layout keeps them in the show file", { tag: ["@UI-BASE", "@DESK-BAR", "@OPTIONS-SIDE", "@OPTIONS-EDGE", "@STORE-LAYOUT", "@LAYOUT-DATA", "@ARRANGE-SIZE", "@STORE-AGAIN", "@STACK-LABEL-FIT", "@ARRANGE-READ", "@SHOW-FILE-PANE", "@WHY-PANE", "@VIEW-HEAD", "@PROGRAMMER-LAYOUT"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  test.slow();
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

    await expect(VIEWS.Execute(page)).toBeVisible();
    expect(await VIEWS.Visualizer(page).count(), "the desk has the Visualizer").toBe(1);

    // The bar holds the controls. The desk starts in Show.
    const bar = barOf(page);
    await expect(bar).toBeVisible();
    // ARRANGE-SIZE: the line under the bar holds Arrange and Lock, and the bar holds no Lock.
    const tools = toolsOf(page);
    expect(await tools.count(), "the line under the bar holds the tools of the layout").toBe(1);
    expect(await bar.getByRole("button", { name: "Lock", exact: true }).count(), "Lock is not in the bar").toBe(0);
    const controls = [blackout(bar), ...LAYOUTS.map((layout) => bar.getByRole("button", { name: layout, exact: true })), tools.getByRole("button", { name: "Arrange", exact: true }), tools.getByRole("button", { name: "Lock", exact: true }), bar.getByRole("button", { name: "Release", exact: true }), grandMaster(bar)];
    for (const control of controls) await expect(control).toHaveCount(1);

    // A layout shows its views and hides the views of the other layouts. The bar stays on the screen with all its controls, and the page does not scroll.
    const expectLayout = async (layout: Layout) => {
      for (const other of LAYOUTS) await expect(bar.getByRole("button", { name: other, exact: true }), `${other} is pressed in ${layout}`).toHaveAttribute("aria-pressed", String(other === layout));
      for (const view of SHOWS[layout].shown) await expect(VIEWS[view](page), `${view} shows in ${layout}`).toBeVisible();
      for (const view of SHOWS[layout].hidden) await expect(VIEWS[view](page), `${view} is not on the page in ${layout}`).toBeHidden();
      for (const control of controls) await expect(control, `the bar is on the screen in ${layout}`).toBeInViewport();
      expect(await scrolls(page), `the page does not scroll in ${layout}`).toBe(false);
      expect(await edgeOf(page).isVisible(), `with no tool on, no region shows at the right edge in ${layout}`).toBe(false);
      await expectShown(page, REGIONS[layout], layout);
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
    await afterEngine(() => levels(ENGINE)).toEqual(levelsOf(0));

    // Programmer: select the Mover, then set its intensity to full. The output has 255 on its two dimmer channels.
    await showLayout(page, "Programmer");
    const programmer = programmerOf(page);
    await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await afterEngine(() => levels(ENGINE)).toEqual(levelsOf(255));

    // A press on a layout button changes no value, and the state stays: after Show and back, the Mover is selected and its intensity shows 100%.
    await showLayout(page, "Show");
    await afterEngine(() => levels(ENGINE)).toEqual(levelsOf(255));
    await showLayout(page, "Programmer");
    await expect(programmer.getByRole("button", { name: "Mover", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    // The debug mode stays on after the operator leaves Outputs and comes back: the view of the output shows the same values.
    await showLayout(page, "Outputs");
    await expect(debug).toHaveCount(1);
    for (const address of [SPOT, WASH]) await expect(debug.locator(`[data-channel="1/${address}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/21"]`)).toHaveAttribute("data-value", "5");

    // UI-BASE: each press on a layout button and on an attribute reads each text of what shows. So the operator goes through each attribute of the Programmer and the layout Song, and the output keeps its values.
    await showLayout(page, "Programmer");
    for (const attribute of [...ATTRIBUTES.slice(1), ATTRIBUTES[0]]) await showAttribute(page, attribute);
    const song = bar.getByRole("button", { name: "Song", exact: true });
    await song.click();
    await expect(song).toHaveAttribute("aria-pressed", "true");
    await checkLayout(page, "the layout Song");
    await afterEngine(() => levels(ENGINE)).toEqual(levelsOf(255));

    // The controls of the bar work in each layout, and the output has the exact value after each press.
    for (const { layout, control, act, mover, why } of BAR_ROWS) {
      await showLayout(page, layout);
      await act(bar);
      await afterEngine(() => levels(ENGINE), { message: `${control} in ${layout}: ${why}` }).toEqual(levelsOf(mover));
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
      await afterEngine(() => levels(ENGINE), { message: `The Mover at ${percent}% in the programmer` }).toEqual(levelsOf(level));
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(mover).toHaveAttribute("aria-pressed", "false");
      await showLayout(page, "Show");
      await expect(stackButton(name), `${name} starts`).toHaveAttribute("aria-pressed", "true");
      await afterEngine(() => levels(ENGINE), { message: `${name} plays the Mover at ${percent}%` }).toEqual(levelsOf(level));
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
    // The width of Execute with no tool on: it gets narrower while the region at the right edge shows.
    const executeBefore = await rectOf(execute);
    await expectAtRight(running, "Running");

    // OPTIONS-EDGE: with no tool on, no region shows and the grid has the width of the window (the layout loop above checked it too). "Cue stack options" shows the region at the right edge at once, with no options in it before the operator picks a cue stack.
    // The grid gets narrower: Execute is narrower, and the regions of the layout stay on the lines of the narrower grid. The press does not start or stop a cue stack.
    expect(await edgeOf(page).isVisible(), "With no tool on, no region shows at the right edge").toBe(false);
    await toggle(optionsButton, true);
    await expectShown(page, REGIONS.Show, "Show with Cue stack options on");
    await expect(optionsOf("Cue stack 1"), "No cue stack is picked: the region has no options").toHaveCount(0);
    expect((await rectOf(execute)).right, "Execute is narrower while Cue stack options is on").toBeLessThan(executeBefore.right);

    // The button of Cue stack 1 (A 27): its options open in the region at the right edge, beside Running and not over it. The press does not start or stop a cue stack: the Mover stays at full.
    await stackButton("Cue stack 1").click();
    const options = optionsOf("Cue stack 1");
    await expect(options).toBeVisible();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");
    await afterEngine(() => levels(ENGINE)).toEqual(levelsOf(255));
    await expectAtRight(options, "The options of Cue stack 1");
    await expectAtRight(running, "Running with the options open");
    const optionsAt = await rectOf(options);
    const edgeAt = await rectOf(edgeOf(page));
    expect(optionsAt.left >= edgeAt.left && optionsAt.right <= edgeAt.right, "The options are in the region at the right edge").toBe(true);
    expect(apart(optionsAt, await rectOf(running)), "The options do not cover Running").toBe(true);
    expect(apart(optionsAt, await rectOf(grid)), "The options do not open on the grid").toBe(true);
    await expectShown(page, REGIONS.Show, "Show with the options of Cue stack 1");
    // Running is a view of its own: it is in its rows, and it ends at the grid, at the left of the region.
    expect((await rectOf(running)).right, "Running ends at the grid, left of the region").toBeLessThanOrEqual(edgeAt.left);

    // The options work in the region. Cue stack 1 on the level High has control of the Mover at 50%: the output has 128 and not 255.
    const high = options.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: "High", exact: true });
    await high.click();
    await expect(high).toHaveAttribute("aria-checked", "true");
    await afterEngine(() => levels(ENGINE), { message: "High: Cue stack 1 has control of the Mover" }).toEqual(levelsOf(128));

    // The tool stays on in each layout, and so does the region, with the options of Cue stack 1. No layout has a view under it, also a layout with no Running.
    // The operator sets the level of Cue stack 1 in the region of each layout, and the output has the exact value of the Mover: Normal gives the Mover at full, High gives it at 50%.
    for (const { layout, level, value } of EDGE_ROWS) {
      await showLayout(page, layout);
      await expectShown(page, REGIONS[layout], `${layout} with the options of Cue stack 1`);
      const here = optionsOf("Cue stack 1");
      await expect(here, `The options of Cue stack 1 show in ${layout}`).toBeVisible();
      const radio = here.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: level, exact: true });
      await radio.click();
      await expect(radio).toHaveAttribute("aria-checked", "true");
      await afterEngine(() => levels(ENGINE), { message: `${level} for Cue stack 1 in ${layout} gives the Mover ${value}` }).toEqual(levelsOf(value));
    }
    // A press on a layout button changes no value, and Show has the region as before: the level High stays.
    await showLayout(page, "Show");
    await expectShown(page, REGIONS.Show, "Show again with the options of Cue stack 1");
    await expect(options).toBeVisible();
    await expect(high).toHaveAttribute("aria-checked", "true");
    await afterEngine(() => levels(ENGINE), { message: "Show again: Cue stack 1 on High keeps the Mover at 128" }).toEqual(levelsOf(128));

    // Stop in Running works while the options are open. Cue stack 1 stops, and Cue stack 2 on the level Normal has the Mover at full again.
    await itemOf("Cue stack 1").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => levels(ENGINE), { message: "Stop in Running: Cue stack 2 keeps the Mover" }).toEqual(levelsOf(255));
    await expectAtRight(running, "Running after a stop");

    // The options of another cue stack open in the same region, and do not start or stop the cue stack.
    await stackButton("Cue stack 2").click();
    const second = optionsOf("Cue stack 2");
    await expect(second).toBeVisible();
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");
    await expectAtRight(second, "The options of Cue stack 2");
    const secondAt = await rectOf(second);
    expect(apart(secondAt, await rectOf(grid)), "The options of Cue stack 2 do not open on the grid").toBe(true);
    const secondEdge = await rectOf(edgeOf(page));
    expect(secondAt.left >= secondEdge.left && secondAt.right <= secondEdge.right, "The options of Cue stack 2 are in the region at the right edge").toBe(true);
    await expectShown(page, REGIONS.Show, "Show with the options of Cue stack 2");
    await afterEngine(() => levels(ENGINE)).toEqual(levelsOf(255));

    // "Cue stack options" again closes the options and the region, and the grid has the width of the window again. Stop in Running stops Cue stack 2: the Mover is at rest.
    await toggle(optionsButton, false);
    await expect(second).toHaveCount(0);
    expect(await edgeOf(page).isVisible(), "With no tool on, no region shows at the right edge").toBe(false);
    await expectShown(page, REGIONS.Show, "Show after the options close");
    // Move has no options: with Move on, no region shows. Cue stack options and Move are not on together, so the press on Move closes the region.
    const moveButton = execute.getByRole("button", { name: "Move", exact: true });
    await toggle(moveButton, true);
    expect(await edgeOf(page).isVisible(), "Move has no options: no region shows").toBe(false);
    await expectShown(page, REGIONS.Show, "Show with Move on");
    await toggle(optionsButton, true);
    await expectShown(page, REGIONS.Show, "Show with Cue stack options on again");
    await expect(moveButton).toHaveAttribute("aria-pressed", "false");
    await toggle(moveButton, true);
    await expect(optionsButton).toHaveAttribute("aria-pressed", "false");
    expect(await edgeOf(page).isVisible(), "The press on Move closes the region of Cue stack options").toBe(false);
    await expectShown(page, REGIONS.Show, "Show after the press on Move");
    await toggle(moveButton, false);
    await itemOf("Cue stack 2").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(0);
    await afterEngine(() => levels(ENGINE), { message: "Both cue stacks are stopped: the Mover is at rest" }).toEqual(levelsOf(0));

    // The view of the output in Outputs shows the same values: the Mover is released, so only the colour macro at 5 is lit.
    await showLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(1);
    await expect(debug.locator(`[data-channel="1/21"]`)).toHaveAttribute("data-value", "5");

    // STORE-LAYOUT, STORE-AGAIN: the button "+" in the bar, the button "Store layout" in the line under the bar, and the layout buttons that the operator adds. The field "Layout name" is gone.
    const plus = plusOf(page);
    const storeLayout = storeOf(page);
    expect(await page.getByLabel("Layout name", { exact: true }).count(), "the field Layout name is gone").toBe(0);
    expect(await plus.count(), "the bar has the button +").toBe(1);
    expect(await storeLayout.count(), "the line under the bar has the button Store layout").toBe(1);
    expect(await bar.getByRole("button", { name: "Store layout", exact: true }).count(), "the bar has no button Store layout").toBe(0);
    const stored: Array<{ name: string; views: Layout }> = [];
    const buttonOf = (name: string) => bar.getByRole("button", { name, exact: true });
    /** True when a layout button is after the layout button before it: at its right in the same row, or in a row below. */
    const follows = (at: Rect, before: Rect) => at.top >= before.bottom || (at.bottom > before.top && at.left >= before.right);
    /** Each layout button is one button on the screen, in this order: the five layouts of the desk, Song, Engine, then each stored layout in the order of storing. */
    const expectButtons = async () => {
      let before: Rect | undefined;
      for (const name of [...BAR, ...stored.map((each) => each.name)]) {
        await expect(buttonOf(name), `${name} is one layout button`).toHaveCount(1);
        await expect(buttonOf(name), `${name} is on the screen`).toBeInViewport();
        const at = await rectOf(buttonOf(name));
        if (before) expect(follows(at, before), `${name} is after the layout button before it`).toBe(true);
        before = at;
      }
    };
    /** The layout button `name` is the only one that is pressed. Its layout shows the views of `views` and no other view. */
    const expectStored = async (name: string, views: Layout) => {
      for (const other of [...BAR, ...stored.map((each) => each.name)]) await expect(buttonOf(other), `${other} is pressed in ${name}: ${other === name}`).toHaveAttribute("aria-pressed", String(other === name));
      for (const view of SHOWS[views].shown) await expect(VIEWS[view](page), `${view} shows in ${name}`).toBeVisible();
      for (const view of SHOWS[views].hidden) await expect(VIEWS[view](page), `${view} is not on the page in ${name}`).toBeHidden();
      for (const control of [...controls, plus, storeLayout]) await expect(control, `the bar is on the screen in ${name}`).toBeInViewport();
      expect(await scrolls(page), `the page does not scroll in ${name}`).toBe(false);
      await expectShown(page, REGIONS[views], name);
    };
    const showStored = async (name: string, views: Layout) => {
      await buttonOf(name).click();
      await expectStored(name, views);
    };
    /** Shows the layout `from` and presses "+": the new layout button has the next free number as its name (A 87). */
    const add = async (from: Layout) => {
      await showLayout(page, from);
      await expect(plus, `the button + is on the screen in ${from}`).toBeInViewport();
      await expect(storeLayout, `the button Store layout is on the screen in ${from}`).toBeInViewport();
      const name = nextNumber([...BAR, ...stored.map((each) => each.name)]);
      await plus.click();
      stored.push({ name, views: from });
      // The new button moves the other buttons of the bar, so no check reads their places before it shows.
      await expect(buttonOf(name), `the button + adds the layout button ${name}`).toHaveCount(1);
    };

    // The operator sets the Mover to full in Programmer. Then the operator adds a layout from the layout Programmer, from the layout Stage and from the layout Show with "+".
    // The new layout button is after the last layout button, and its layout shows. A press on "+" changes no value: the output keeps 255 on the two dimmer channels.
    await showLayout(page, "Programmer");
    if ((await mover.getAttribute("aria-pressed")) !== "true") await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await faderTo(intensity, 100);
    await afterEngine(() => levels(ENGINE), { message: "The Mover at full in the programmer" }).toEqual(levelsOf(255));
    for (const from of ["Programmer", "Stage", "Show"] as const) {
      await add(from);
      await expectButtons();
      await expectStored(stored.at(-1)!.name, from);
      await afterEngine(() => levels(ENGINE), { message: `+ from ${from} changes no value` }).toEqual(levelsOf(255));
    }
    const [programmerCopy, stageCopy] = stored.map((each) => each.name);

    // Store layout stores the layout that shows in its place: it adds no button, and that layout keeps its views. Patch shows Patch, and the first added layout shows what Programmer shows.
    for (const { name, views } of [{ name: "Patch", views: "Patch" }, { name: programmerCopy, views: "Programmer" }] as Array<{ name: string; views: Layout }>) {
      await showStored(name, views);
      await storeLayout.click();
      await expectButtons();
      await expectStored(name, views);
      await afterEngine(() => levels(ENGINE), { message: `Store layout in ${name} changes no value` }).toEqual(levelsOf(255));
    }

    // A press on a stored layout button shows its views and no other view, from another layout. It changes no value.
    for (const from of ["Patch", "Outputs"] as const) {
      for (const { name, views } of stored) {
        await showLayout(page, from);
        await showStored(name, views);
        await afterEngine(() => levels(ENGINE), { message: `${name} after ${from} changes no value` }).toEqual(levelsOf(255));
      }
    }

    // The first added layout shows Programmer with the selection and the intensity that it had, and the debug mode of the output stays on.
    await showStored(programmerCopy, "Programmer");
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    // VIEW-HEAD: after Store layout, a press in a view with a head gives the same output. The fader of the intensity in Programmer sets the Mover to 50%: 128. Then it sets it to full again.
    await faderTo(intensity, 50);
    await afterEngine(() => levels(ENGINE), { message: "Store layout, then the intensity of the Mover at 50% in the head view Programmer" }).toEqual(levelsOf(128));
    await faderTo(intensity, 100);
    await afterEngine(() => levels(ENGINE), { message: "Store layout, then the intensity of the Mover at 100% in the head view Programmer" }).toEqual(levelsOf(255));
    await showLayout(page, "Outputs");
    await expect(debug).toHaveCount(1);
    for (const address of [SPOT, WASH]) await expect(debug.locator(`[data-channel="1/${address}"]`)).toHaveAttribute("data-value", "255");

    // The engine saves each stored layout into the show file. A new engine opens a copy of that file, and the page has no browser storage: the desk gets the layouts from the show file.
    await afterFile(show, () => ownIn(show).map((entry) => entry.name), { message: "The show file keeps each stored layout" }).toEqual(stored.map((each) => each.name));
    // Each stored layout is data in the show file: 12 columns, 8 rows, and the regions of the layout that showed when the operator added it (A 78).
    await afterFile(show, () => ownIn(show).map(dataIn), { message: "The show file keeps the regions of each stored layout" }).toEqual(stored.map(({ name, views }) => dataOf(name, REGIONS[views])));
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
    // VIEW-HEAD: when the show opens again, a press in a view with a head gives the same output. In Show, the button of Cue stack 1 in Execute starts it: the Mover is at 128. Stop in Running stops it: the Mover is at rest.
    await showLayout(page, "Show");
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await afterEngine(() => levels(AGAIN), { message: "The show is open again, then the button of Cue stack 1 in the head view Execute" }).toEqual(levelsOf(128));
    await itemOf("Cue stack 1").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(0);
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => levels(AGAIN), { message: "The show is open again, then Stop in the head view Running" }).toEqual(levelsOf(0));
    await showLayout(page, "Outputs");
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(debug).toHaveCount(1);
    await afterEngine(() => levels(AGAIN), { message: "The new engine has the Mover at rest" }).toEqual(levelsOf(0));

    // The stored layouts work after the restart. The first added layout shows Programmer: the operator selects the Mover and sets its intensity to full. The output has 255 on its two dimmer channels.
    await showStored(programmerCopy, "Programmer");
    await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await faderTo(intensity, 100);
    await afterEngine(() => levels(AGAIN), { message: `The Mover at full from the stored layout ${programmerCopy}` }).toEqual(levelsOf(255));

    // The second added layout shows Execute and Running and keeps the value. Release in the bar removes it: the Mover is at rest.
    await showStored(stageCopy, "Stage");
    await afterEngine(() => levels(AGAIN), { message: `${stageCopy} changes no value` }).toEqual(levelsOf(255));
    await bar.getByRole("button", { name: "Release", exact: true }).click();
    await afterEngine(() => levels(AGAIN), { message: `Release in ${stageCopy} removes the intensity of the Mover` }).toEqual(levelsOf(0));

    // OPTIONS-EDGE: "Only Execute" shows Execute on the whole grid and no Running. With no tool on, no region shows. The operator starts Cue stack 1 and Cue stack 2 with their buttons.
    await buttonOf(ONLY_EXECUTE_NAME).click();
    await expect(buttonOf(ONLY_EXECUTE_NAME)).toHaveAttribute("aria-pressed", "true");
    await expect(VIEWS.Execute(page)).toBeVisible();
    for (const view of DATA_VIEWS.filter((each) => each !== "Execute")) for (const part of PARTS[view](page)) await expect(part, `${view} is not on the page in ${ONLY_EXECUTE_NAME}`).toBeHidden();
    expect(await edgeOf(page).isVisible(), `With no tool on, no region shows at the right edge in ${ONLY_EXECUTE_NAME}`).toBe(false);
    await expectShown(page, ONLY_EXECUTE, ONLY_EXECUTE_NAME);
    await stackButton("Cue stack 1").click();
    await stackButton("Cue stack 2").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");

    // "Cue stack options" shows the region at the right edge as in the other layouts, and the grid is narrower. The button of Cue stack 1 opens its options there, and does not stop the cue stack.
    await toggle(optionsButton, true);
    await expectShown(page, ONLY_EXECUTE, `${ONLY_EXECUTE_NAME} with Cue stack options on`);
    await stackButton("Cue stack 1").click();
    const onlyOptions = optionsOf("Cue stack 1");
    await expect(onlyOptions, `The options of Cue stack 1 show in ${ONLY_EXECUTE_NAME}, with no Running`).toBeVisible();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    const onlyAt = await rectOf(onlyOptions);
    const onlyEdge = await rectOf(edgeOf(page));
    expect(onlyAt.left >= onlyEdge.left && onlyAt.right <= onlyEdge.right, `The options are in the region at the right edge in ${ONLY_EXECUTE_NAME}`).toBe(true);
    await expectShown(page, ONLY_EXECUTE, `${ONLY_EXECUTE_NAME} with the options of Cue stack 1`);

    // The options work there: Normal gives the Mover at full, High gives it at 50%.
    for (const { level, value } of [{ level: "Normal", value: 255 }, { level: "High", value: 128 }]) {
      const radio = onlyOptions.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: level, exact: true });
      await radio.click();
      await expect(radio).toHaveAttribute("aria-checked", "true");
      await afterEngine(() => levels(AGAIN), { message: `${level} for Cue stack 1 in ${ONLY_EXECUTE_NAME} gives the Mover ${value}` }).toEqual(levelsOf(value));
    }

    // "Cue stack options" again closes the region, and Execute has the whole grid again.
    await toggle(optionsButton, false);
    await expect(onlyOptions).toHaveCount(0);
    expect(await edgeOf(page).isVisible(), `With no tool on, no region shows at the right edge in ${ONLY_EXECUTE_NAME}`).toBe(false);
    await expectShown(page, ONLY_EXECUTE, `${ONLY_EXECUTE_NAME} after the options close`);
  } finally {
    udp.close();
  }
});

/** The names of the layouts that the engine keeps, in the order of storing. */
const layoutsOf = async (engine: string) => (await query(engine)).layouts.map((layout) => layout.name);

/** The names of the stored layouts of the operator that the engine keeps, in the order of storing. A layout of the desk that the operator stored in place is not one of them (A 87). */
const ownOf = async (engine: string) => (await layoutsOf(engine)).filter((name) => !(BAR as readonly string[]).includes(name));

/** The 16 layouts that the operator adds with "+". Each one is a copy of the layout `from`, and the layouts of the desk are each the source of at least 3 of them. Their names are numbers (A 87). */
const OWN = Array.from({ length: 16 }, (_, at) => ({ name: String(FIRST_NUMBER + at), from: LAYOUTS[at % LAYOUTS.length] }));
const OWN_NAMES = OWN.map((own) => own.name);
/** The stored layout whose views are the views of Stage: the Visualizer, Execute with the cue stacks, and Running. */
const OWN_PLAYS = OWN.find((own) => own.from === "Stage")!.name;

// LAYOUT-BUILT-IN (owner, 2026-12-13; A 76), STORE-AGAIN (owner, 2026-12-14; A 86 to A 89 replace A 76): Store layout in the line under the bar stores the layout that shows in its place. On a layout of the desk it adds no layout button and no stored layout.
// The operator adds 16 layouts of their own with "+" from the five layouts of the desk, and the 17th gets the refusal. The show file keeps the 16 in their order.
// A new engine that opens a copy of the file has the same layouts, in the same order, and the same DMX output: Cue stack 1 plays the Mover at full from a stored layout.
// A show file that holds 12 of the 16 layouts opens with them: the five buttons of the desk keep their views, and the 4 places that are left are free.
// LAYOUT-DATA (owner, 2026-12-14; A 78): each layout button shows the regions of its layout, also after the show file opens again. The command Store layout holds the grid and the regions, and a list of views in the show file still opens.
test("Store layout on a layout of the desk adds no layout; the operator adds 16 layouts with +, and a new engine that opens the show file has the same layouts and the same DMX output; a show file with 12 of them opens, and the 4 free places work", { tag: ["@LAYOUT-BUILT-IN", "@LAYOUT-DATA", "@STORE-AGAIN", "@ARRANGE-READ", "@BAR-ROW", "@SHOW-FILE-PANE", "@WHY-PANE", "@VIEW-HEAD"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

    const bar = barOf(page);
    const plus = plusOf(page);
    const storeLayout = storeOf(page);
    const layoutButtons = layoutButtonsOf(page);
    const pressedButtons = bar.getByRole("group", { name: "Layouts", exact: true }).locator('button[aria-pressed="true"]');
    const buttonOf = (name: string) => bar.getByRole("button", { name, exact: true });
    const MOST = "The desk has at most 16 stored layouts.";
    expect(await plus.count(), "the bar has the button +").toBe(1);
    expect(await storeLayout.count(), "the line under the bar has the button Store layout").toBe(1);

    /** Shows the layout `from` and presses "+": the new layout button has the number `name`, and its layout shows (A 87). */
    const add = async (from: Layout, name: string) => {
      await showLayout(page, from);
      await plus.click();
      await expect(pressedButtons, `+ adds the layout ${name} and shows it`).toHaveText([name]);
      await expectShown(page, REGIONS[from], `the new layout ${name}, added from ${from}`);
    };
    /** The bar has one button for each of the five layouts of the desk, Song and Engine, then one for each name of `own`, in this order and no other. All of them are on the screen, and the page does not scroll. */
    const expectButtons = async (own: string[]) => {
      await expect(layoutButtons, "the layout buttons").toHaveText([...BAR, ...own]);
      for (const name of [...BAR, ...own]) await expect(buttonOf(name), `${name} is on the screen`).toBeInViewport();
      expect(await scrolls(page), "the page does not scroll").toBe(false);
    };
    /** A press on the layout button `name` shows the views of the layout `views` and no other view, and only that button is pressed. */
    const showStored = async (name: string, views: Layout) => {
      await buttonOf(name).click();
      await expect(pressedButtons, `${name} is the pressed button`).toHaveText([name]);
      for (const view of SHOWS[views].shown) await expect(VIEWS[view](page), `${view} shows in ${name}`).toBeVisible();
      for (const view of SHOWS[views].hidden) await expect(VIEWS[view](page), `${view} is not on the page in ${name}`).toBeHidden();
      await expectShown(page, REGIONS[views], name);
    };
    /** The debug mode of the output: the Mover is at rest, then the operator plays Cue stack 1 from the stored layout `OWN_PLAYS`, and the output has 255 on its two dimmer channels. */
    const expectPlaysFromStored = async (engine: string) => {
      await showLayout(page, "Outputs");
      const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
      await line.getByRole("button", { name: "Debug" }).click();
      await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
      await afterEngine(() => levels(engine), { message: "The new engine has the Mover at rest" }).toEqual(levelsOf(0));
      await showStored(OWN_PLAYS, "Stage");
      const cueStack = VIEWS.Execute(page).getByRole("grid").getByRole("button", { name: /^Cue stack 1\b/ });
      await cueStack.click();
      await expect(cueStack).toHaveAttribute("aria-pressed", "true");
      await afterEngine(() => levels(engine), { message: `Cue stack 1 from ${OWN_PLAYS} plays the Mover at full` }).toEqual(levelsOf(255));
    };

    // The operator records the Mover at full as Cue stack 1. It plays: the output has 255 on its two dimmer channels.
    await showLayout(page, "Outputs");
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    await showLayout(page, "Programmer");
    const programmer = programmerOf(page);
    await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
    await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await showLayout(page, "Show");
    await expect(VIEWS.Execute(page).getByRole("grid").getByRole("button", { name: /^Cue stack 1\b/ })).toHaveAttribute("aria-pressed", "true");
    await afterEngine(() => levels(ENGINE), { message: "Cue stack 1 plays the Mover at full" }).toEqual(levelsOf(255));

    // Store layout on a layout of the desk stores that layout in its place. It adds no button and no stored layout, and each button shows its own views.
    for (const layout of LAYOUTS) {
      await showLayout(page, layout);
      await storeLayout.click();
      expect(await ownOf(ENGINE), `Store layout in ${layout} adds no layout`).toEqual([]);
    }
    await expectButtons([]);
    for (const layout of LAYOUTS) await showStored(layout, layout);
    await afterEngine(() => levels(ENGINE), { message: "Store layout changes no value" }).toEqual(levelsOf(255));

    // The operator adds 16 layouts with "+". Each one is a new button after the last button, and it changes no value.
    const own: string[] = [];
    for (const { name, from } of OWN) {
      await add(from, name);
      own.push(name);
      await expect(layoutButtons, `${name} is the last layout button`).toHaveText([...BAR, ...own]);
    }
    await expectButtons(OWN_NAMES);
    expect(await ownOf(ENGINE), "the engine keeps the 16 layouts in the order of storing").toEqual(OWN_NAMES);
    await afterEngine(() => levels(ENGINE), { message: "+ changes no value" }).toEqual(levelsOf(255));

    // The 17th layout gets the refusal and no button.
    await showLayout(page, "Show");
    await plus.click();
    await expectRefusal(page, MOST, "the 17th layout");
    await expectButtons(OWN_NAMES);
    expect(await ownOf(ENGINE), "the 17th layout is not stored").toEqual(OWN_NAMES);

    // The show file keeps the 16 layouts in their order.
    await afterFile(show, () => ownIn(show).map((entry) => entry.name), { message: "The show file keeps the 16 layouts" }).toEqual(OWN_NAMES);
    await afterEngine(async () => (await query(ENGINE)).show, { message: "The engine has saved the show file" }).toBe("Kept");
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
    expect(await ownOf(AGAIN), "the new engine has the same layouts in the same order").toEqual(OWN_NAMES);
    await expectButtons(OWN_NAMES);
    for (const { name, from } of OWN) await showStored(name, from);
    await expectPlaysFromStored(AGAIN);

    // A show file that holds 12 of the 16 layouts. The new engine opens it, and it has the 12 layouts.
    const kept = OWN_NAMES.slice(0, 12);
    const file = JSON.parse(readFileSync(saved, "utf8"));
    file.layouts = file.layouts.filter((layout: { name: string }) => kept.includes(layout.name));
    expect(file.layouts, "the show file of the test holds the 12 layouts").toHaveLength(12);
    const named = testInfo.outputPath("twelve-layouts.bossylights");
    writeFileSync(named, JSON.stringify(file));
    const OPENED = await openShow(named);
    await page.goto(`/?engine=ws://${OPENED}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect((await query(OPENED)).show, "the show file with 12 layouts opens").toBe("Kept");
    expect(await ownOf(OPENED), "the new engine has the 12 layouts").toEqual(kept);
    await expectButtons(kept);
    // The five buttons of the desk keep their own views, and the 12 layouts of the operator keep theirs.
    for (const layout of LAYOUTS) await showStored(layout, layout);
    for (const { name, from } of OWN.slice(0, 12)) await showStored(name, from);
    await expectPlaysFromStored(OPENED);

    // The 4 places that are left are free: the operator adds 4 more layouts with "+", and the 17th layout gets the refusal.
    for (const { name, from } of OWN.slice(12)) {
      await add(from, name);
      await expect(layoutButtons, `${name} is the last layout button`).toHaveText([...BAR, ...OWN_NAMES.slice(0, OWN_NAMES.indexOf(name) + 1)]);
    }
    expect(await ownOf(OPENED), "the engine keeps the 16 layouts").toEqual(OWN_NAMES);
    await showLayout(page, "Show");
    await plus.click();
    await expectRefusal(page, MOST, "the 17th layout");
    await expectButtons(OWN_NAMES);
    await afterEngine(() => levels(OPENED), { message: "+ changes no value" }).toEqual(levelsOf(255));
  } finally {
    udp.close();
  }
});

/** A stored layout that is not one of the five layouts of the desk: Masters is a strip of 2 rows above Execute and Running. */
const STRIP: Regions = { Masters: [1, 1, 12, 2], Execute: [1, 3, 8, 6], Running: [9, 3, 4, 6] };

/**
 * The lists of views of old show files: a stored layout with `views` and no regions. Playback is the old name of Masters. `shows` is what each list shows.
 * `regions` are the fixed default regions (A 79): the views side by side in the order Execute, Masters, Running, Programmer, Patch, Outputs, whatever the order in `views`. Each view has all 8 rows and an equal share of the 12 columns.
 */
const OLD_LISTS: Array<{ name: string; views: string[]; shows: DataView[]; regions: Regions }> = [
  { name: "Old show", views: ["Execute", "Playback", "Running"], shows: ["Execute", "Masters", "Running"], regions: { Execute: [1, 1, 4, 8], Masters: [5, 1, 4, 8], Running: [9, 1, 4, 8] } },
  { name: "Old pair", views: ["Programmer", "Masters"], shows: ["Programmer", "Masters"], regions: { Masters: [1, 1, 6, 8], Programmer: [7, 1, 6, 8] } },
  { name: "Old two", views: ["Programmer", "Patch"], shows: ["Programmer", "Patch"], regions: { Programmer: [1, 1, 6, 8], Patch: [7, 1, 6, 8] } },
  { name: "Old lone", views: ["Running"], shows: ["Running"], regions: { Running: [1, 1, 12, 8] } },
];

/** The grid of a stored layout has 6 to 16 columns and 4 to 12 rows. A layout at each limit opens and is stored. */
const FITTING_LAYOUTS: Entry[] = [
  { name: "Smallest", columns: 6, rows: 4, regions: regionsOf({ Execute: [1, 1, 6, 4] }) },
  { name: "Largest", columns: 16, rows: 12, regions: regionsOf({ Execute: [1, 1, 16, 12] }) },
  { name: "Drawn", columns: COLUMNS, rows: ROWS, regions: regionsOf({ Execute: [1, 1, 9, 8], Visualizer: [10, 1, 3, 8, "3D"] }) },
];

/**
 * A stored layout that the engine refuses, with the reason. The 3 broken layouts have a good grid. The layouts of a size outside the limits have regions that fit their grid, or no region at all: the grid alone is the fault.
 * 255 is the most that a number of the grid holds.
 */
const REFUSED_LAYOUTS: Array<{ why: string; layout: Entry }> = [
  { why: "a view 2 times", layout: { name: "Twice", columns: COLUMNS, rows: ROWS, regions: [{ view: "Execute", at: [1, 1, 6, 8] }, { view: "Execute", at: [7, 1, 6, 8] }] } },
  { why: "2 regions on one cell", layout: { name: "Shared", columns: COLUMNS, rows: ROWS, regions: regionsOf({ Execute: [1, 1, 6, 8], Masters: [6, 1, 7, 8] }) } },
  { why: "a region past column 12", layout: { name: "Past", columns: COLUMNS, rows: ROWS, regions: regionsOf({ Execute: [10, 1, 4, 8] }) } },
  { why: "3D on a view that is not the Visualizer", layout: { name: "Flat view", columns: COLUMNS, rows: ROWS, regions: [{ view: "Execute", at: [1, 1, 12, 8], draws: "3D" }] } },
  { why: "5 columns", layout: { name: "Narrow", columns: 5, rows: 8, regions: regionsOf({ Execute: [1, 1, 5, 8] }) } },
  { why: "17 columns", layout: { name: "Wide", columns: 17, rows: 8, regions: regionsOf({ Execute: [1, 1, 12, 8] }) } },
  { why: "3 rows", layout: { name: "Flat", columns: 12, rows: 3, regions: regionsOf({ Execute: [1, 1, 12, 3] }) } },
  { why: "13 rows", layout: { name: "Tall", columns: 12, rows: 13, regions: regionsOf({ Execute: [1, 1, 12, 8] }) } },
  { why: "13 rows and no region", layout: { name: "Bare", columns: 12, rows: 13, regions: [] } },
  { why: "255 columns, 255 rows and no region", layout: { name: "Huge", columns: 255, rows: 255, regions: [] } },
];

/**
 * LAB-PLACE-GUARD (A 102): in the Lab, `place` of `theorylab/src/round3/layouts.js` shows a view at a free cell. A cell outside the grid gets the refusal "The cell is outside the desk."
 * `layout` is the layout of the call. The 4 cells outside the grid are on each side of Show: left, right, above and below. The right cell is the cell of the stale pick: the operator picks column 13 with 13 columns, then steps back to 12 columns.
 */
const LAB_SHOW = DESK_LAYOUTS.find(({ name }) => name === "Show")!;
const LAB_OUTSIDE = "The cell is outside the desk.";
const LAB_OUTSIDE_CELLS: Array<{ side: string; layout: ReturnType<typeof grid>; cell: [number, number] }> = [
  { side: "left of the grid", layout: LAB_SHOW, cell: [0, 1] },
  { side: "right of the grid, after the grid has 13 columns and then 12", layout: grid(grid(LAB_SHOW, 0, 1), 0, -1), cell: [LAB_SHOW.columns + 1, 1] },
  { side: "above the grid", layout: LAB_SHOW, cell: [1, 0] },
  { side: "below the grid", layout: LAB_SHOW, cell: [1, LAB_SHOW.rows + 1] },
];
/** A cell inside the grid: Masters takes the free region there. In the second row the grid has 13 columns, and the cell is in the last column. */
const LAB_INSIDE_CELLS: Array<{ where: string; layout: ReturnType<typeof grid>; cell: [number, number]; at: number[] }> = [
  { where: "the free cell of Running, after Hide view of Running", layout: hide(LAB_SHOW, "running"), cell: [10, 4], at: [10, 4, 3, 5] },
  { where: "the last column of a grid with 13 columns", layout: grid(LAB_SHOW, 0, 1), cell: [LAB_SHOW.columns + 1, 1], at: [LAB_SHOW.columns + 1, 1, 1, LAB_SHOW.rows] },
];

// LAYOUT-DATA (owner, 2026-12-14; A 67, A 78): the desk draws each layout from its data: 12 columns, 8 rows and one region for each view. The show file holds the layout Strip as data, with regions that no layout of the desk has,
// and 4 stored layouts with a list of views and no regions. The show file opens. Strip shows its views in its regions, and each list shows its views, each in its fixed default region (Execute 1, 1, 4, 8, Masters 5, 1, 4, 8, Running 9, 1, 4, 8 for the list with 3 views). Playback in a list is the view Masters.
// The operator sets the Mover to full. A press on each layout button changes no value. "+" adds a layout from the layout that shows, with its regions: a copy of Strip has the regions of Strip, and a copy of a list has the regions that its list showed (STORE-AGAIN).
// The show file keeps them as data: 12 columns, 8 rows, and the regions with the name Masters. A new engine opens a copy of the file, and each layout button shows the same regions as before.
// LAYOUT-SIZE-GUARD (owner, 2026-12-15; A 79): a layout of 6 to 16 columns and 4 to 12 rows opens and is stored. Each layout with a grid outside these limits is refused, also a layout with no regions, and so is each of the 3 broken layouts (a view 2 times, 2 regions on one cell, a region past column 12).
// A show file with one of them is left alone, and the file on disk stays as it is. Store layout refuses the same layouts. The layouts and the DMX output of the Mover stay as they were.
// LAB-PLACE-GUARD (A 102): the test calls `place` of the Lab, `theorylab/src/round3/layouts.js`, for a cell on each side outside the grid and for cells inside it. The Mover stays at full.
test("the desk draws a stored layout from its regions in the show file, a show file with a list of views opens and each view gets its default regions, + adds a layout with the regions of the layout that shows, and the engine refuses a layout with a grid outside 6 to 16 columns and 4 to 12 rows or with a broken region", { tag: ["@LAYOUT-DATA", "@STORE-AGAIN", "@ARRANGE-READ", "@BAR-ROW", "@LAYOUT-SIZE-GUARD", "@LAB-PLACE-GUARD", "@SHOW-FILE-PANE", "@WHY-PANE"] }, async ({ page, openShow }, testInfo) => {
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
    const plus = plusOf(page);
    const layoutButtons = layoutButtonsOf(page);
    const pressedButtons = bar.getByRole("group", { name: "Layouts", exact: true }).locator('button[aria-pressed="true"]');
    const buttonOf = (name: string) => bar.getByRole("button", { name, exact: true });
    const fileNames = ["Strip", ...OLD_LISTS.map((old) => old.name)];
    await expect(layoutButtons, "the layout buttons: the five layouts of the desk, Song, Engine, then each layout of the show file in its order").toHaveText([...BAR, ...fileNames]);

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
      await checkLayout(page, name);
      await afterEngine(() => levels(engine), { message: `${name} changes no value` }).toEqual(levelsOf(255));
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
      const programmer = programmerOf(page);
      await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
      await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
      await afterEngine(() => levels(engine), { message: "The Mover at full in the programmer" }).toEqual(levelsOf(255));
    };

    // The debug mode of the output is on. The Mover is at full.
    await debugOn();
    await moverToFull(OPENED);

    // Strip shows its regions from the show file, and each list shows its views. The layouts of the desk keep their own regions.
    await press("Strip", ["Masters", "Execute", "Running"], OPENED);
    await expectRegions(page, STRIP, "Strip");
    for (const { name, shows, regions } of OLD_LISTS) {
      await press(name, shows, OPENED);
      await expectRegions(page, regions, name);
    }
    for (const layout of LAYOUTS) {
      await press(layout, Object.keys(REGIONS[layout]) as DataView[], OPENED);
      await expectRegions(page, REGIONS[layout], layout);
    }

    // "+" from Strip and from "Old show". Each new layout button has the next free number as its name, comes after the last one, and shows. No press changes a value.
    const copies = [String(FIRST_NUMBER), String(FIRST_NUMBER + 1)];
    expect(await plus.count(), "the bar has the button +").toBe(1);
    const addFrom = async (from: string, name: string) => {
      await buttonOf(from).click();
      await plus.click();
      await expect(pressedButtons, `+ adds the layout ${name} and shows it`).toHaveText([name]);
      await checkLayout(page, `the new layout ${name}, added from ${from}`);
    };
    await addFrom("Strip", copies[0]);
    await addFrom("Old show", copies[1]);
    await expect(layoutButtons, "each stored layout is a new button after the last one").toHaveText([...BAR, ...fileNames, ...copies]);
    await afterEngine(() => levels(OPENED), { message: "+ changes no value" }).toEqual(levelsOf(255));

    // The show file keeps each copy as data. The copy of Strip has the regions of Strip. The copy of "Old show" has 3 regions in the 12 columns and 8 rows, with the name Masters, and they cover no other region.
    await afterFile(written, () => ownIn(written).map((entry) => entry.name), { message: "The show file keeps each layout in the order of storing" }).toEqual([...fileNames, ...copies]);
    const entryOf = (name: string) => ownIn(written).find((entry) => entry.name === name)!;
    expect(dataIn(entryOf("Strip")), "the show file keeps the layout Strip as it was").toEqual(dataOf("Strip", STRIP));
    expect(dataIn(entryOf(copies[0])), "+ stores the regions of Strip").toEqual(dataOf(copies[0], STRIP));
    const oldCopy = entryOf(copies[1]);
    expect(dataIn(oldCopy), "+ stores the grid and the default regions of Old show, and Masters has its new name").toEqual(dataOf(copies[1], OLD_LISTS[0].regions));

    // The copies show the stored regions, and "Old show" shows the same regions as its copy. A press changes no value.
    await press(copies[0], ["Masters", "Execute", "Running"], OPENED);
    await expectRegions(page, STRIP, "the copy of Strip");
    await press("Old show", OLD_LISTS[0].shows, OPENED);
    await expectRegions(page, regionsIn(oldCopy), "Old show, with the regions of its copy");
    await press(copies[1], OLD_LISTS[0].shows, OPENED);
    await expectRegions(page, regionsIn(oldCopy), "the copy of Old show");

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
    await expect(layoutButtons, "the layout buttons come back in their order").toHaveText([...BAR, ...fileNames, ...copies]);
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
    await expectRegions(page, regionsIn(oldCopy), "the copy of Old show after the show file opens again");
    // Each list gets its default regions again.
    for (const { name, shows, regions } of OLD_LISTS) {
      await press(name, shows, AGAIN);
      await expectRegions(page, regions, `${name} after the show file opens again`);
    }

    // The grid of a stored layout has 6 to 16 columns and 4 to 12 rows. The Mover is still at full in the programmer, and the output has its values before each step and after it.
    const rig = JSON.parse(readFileSync(GARAGE, "utf8"));
    const layoutNamesOf = async (engine: string) => (await query(engine)).layouts.map((layout) => layout.name);
    const moverAtFull = async (where: string) => expect(await levels(AGAIN), `the output of the Mover is unchanged ${where}`).toEqual(levelsOf(255));
    /** A new engine opens a show file with the layout `layout` and nothing else that the file did not have. The show file is on disk in the test folder. */
    const openWith = (layout: Entry) => {
      const file = testInfo.outputPath(`${layout.name}.bossylights`);
      writeFileSync(file, JSON.stringify({ ...rig, layouts: [layout] }));
      return { file, text: readFileSync(file, "utf8") };
    };
    const kept = FITTING_LAYOUTS.map(({ name }) => name);
    const layoutsBefore = await layoutNamesOf(AGAIN);
    await moverAtFull("before the layouts of the limits");

    // A layout at each limit opens as it is, and Store layout accepts it.
    for (const layout of FITTING_LAYOUTS) {
      const { file } = openWith(layout);
      const picture = await query(await openShow(file));
      expect(picture.show, `the show file with the layout ${layout.name} (${layout.columns} columns, ${layout.rows} rows) opens`).toBe("Kept");
      expect(picture.layouts, `the engine keeps the layout ${layout.name}`).toEqual([layout]);
      expect(await send(AGAIN, { StoreLayout: layout as StoredLayout }), `Store layout accepts the layout ${layout.name}`).toBe("Accepted");
      await moverAtFull(`after Store layout of ${layout.name}`);
    }
    expect(await layoutNamesOf(AGAIN), "the engine keeps the layouts of the limits after the layouts that it had").toEqual([...layoutsBefore, ...kept]);

    // Each other layout is refused: a show file with it is left alone, and Store layout refuses it.
    for (const { why, layout } of REFUSED_LAYOUTS) {
      const { file, text } = openWith(layout);
      const BAD = await openShow(file);
      const picture = await query(BAD);
      expect(picture.show, `the show file with ${why} is left alone`).toMatchObject({ LeftAlone: { why: { Broken: { line: expect.any(Number), column: expect.any(Number) } } } });
      expect([picture.layouts, picture.patch], `the show file with ${why} gives no layout and no fixture`).toEqual([[], []]);
      expect(readFileSync(file, "utf8"), `the show file with ${why} stays as it is on disk`).toBe(text);

      expect(await send(AGAIN, { StoreLayout: layout as StoredLayout }), `Store layout refuses ${why}`).toEqual({ Refused: { reason: "NotACommand" } });
      expect(await layoutNamesOf(AGAIN), `Store layout of ${why} changes no layout`).toEqual([...layoutsBefore, ...kept]);
      await moverAtFull(`after Store layout of ${why}`);

      // The operator sees the refusal in Outputs, in the Show file.
      await page.goto(`/?engine=ws://${BAD}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      await showLayout(page, "Outputs");
      await expect(VIEWS["Show file"](page).getByRole("status"), `the Show file view tells that the show file with ${why} has an error`).toHaveText(/^The show file has an error at line \d+, column \d+\. Changes are unsaved\.$/);
    }

    // The desk that holds the Mover shows the same layout buttons, and the layouts of the limits show in their regions of their grids.
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await expect(layoutButtons, "the layout buttons are the same, with the layouts of the limits after them").toHaveText([...BAR, ...fileNames, ...copies, ...kept]);
    for (const layout of FITTING_LAYOUTS) {
      await press(layout.name, Object.keys(regionsIn(layout)) as DataView[], AGAIN);
      await expectRegions(page, regionsIn(layout), `the layout ${layout.name}`, layout);
    }
    // VISUALIZER-LIVE: each layout keeps 2D or 3D of its Visualizer, and a layout that "+" adds has the choice of the layout that shows.
    await plusOf(page).click();
    await expect(layoutButtons).toHaveCount(BAR.length + fileNames.length + copies.length + kept.length + 1);
    expect((await query(AGAIN)).layouts.at(-1)!.regions, "the new layout has the Visualizer in 3D").toEqual(FITTING_LAYOUTS.at(-1)!.regions);

    // LAB-PLACE-GUARD: in the Lab, `place` refuses a cell outside the grid with a text, on each side, and it keeps the layout as it was. A cell inside the grid gives a layout that holds Masters in the free region there.
    for (const { side, layout, cell } of LAB_OUTSIDE_CELLS) {
      const before = JSON.parse(JSON.stringify(layout));
      expect(faultOf(layout), `the layout for the cell ${side} is a good layout`).toBe("");
      expect(place(layout, "masters", cell[0], cell[1]), `place refuses the cell at column ${cell[0]}, row ${cell[1]}, ${side}`).toBe(LAB_OUTSIDE);
      expect(layout, `the refusal of the cell ${side} leaves the layout as it was`).toEqual(before);
    }
    for (const { where, layout, cell, at } of LAB_INSIDE_CELLS) {
      const before = JSON.parse(JSON.stringify(layout));
      const placed = place(layout, "masters", cell[0], cell[1]);
      expect(placed, `place shows Masters at column ${cell[0]}, row ${cell[1]}: ${where}`).toEqual({ ...before, regions: [...before.regions, { view: "masters", at }] });
      expect(faultOf(placed), `the layout after place at ${where} is a good layout`).toBe("");
      expect(layout, `place at ${where} leaves the layout that it got as it was`).toEqual(before);
    }
    await moverAtFull("after the calls of place in the Lab");
  } finally {
    udp.close();
  }
});

/** The tools of the layout in the line under the bar, and the cover that Arrange puts on a view. A cover has the name of its view (A 81). */
const arrangeOf = (page: Page) => toolsOf(page).getByRole("button", { name: "Arrange", exact: true });
const lockOf = (page: Page) => toolsOf(page).getByRole("button", { name: "Lock", exact: true });
const coverOf = (page: Page, view: DataView) => page.getByRole("button", { name: `Arrange: ${view}`, exact: true });
const coversOf = (page: Page) => page.getByRole("button", { name: /^Arrange: / });

/** The Layout options show in the region at the right edge. */
const layoutOptionsOf = (page: Page) => edgeOf(page).getByText("Layout options", { exact: true }).or(edgeOf(page).getByLabel("Layout options", { exact: true })).first();

/** "Columns" and "Rows" of the selected view: one control for each step of 1 cell, named for the view (A 81). */
type Axis = "columns" | "rows";
type Step = "More" | "Fewer";
const stepOf = (page: Page, step: Step, axis: Axis, view: DataView) => edgeOf(page).getByRole("button", { name: `${step} ${axis} of ${view}`, exact: true });

const LAYOUT_LOCKED = "The layout is locked.";
const noRoom = (view: DataView, axis: Axis) => `No room: ${view} has 1 ${axis === "rows" ? "row" : "column"}. Hide it or move it first.`;

/** The refusal `text` shows on the page, and the operator can see it. */
async function expectRefusal(page: Page, text: string, where: string) {
  const refusal = page.getByRole("alert").filter({ hasText: text }).first();
  await expect(refusal, `the desk refuses ${where} with "${text}"`).toBeVisible();
  await expect(refusal, `the refusal of ${where} is on the screen`).toBeInViewport();
}

/** A press with the pointer at the middle of `target`, as the operator makes it: the control that is on top of `target` takes the press. */
async function pressAt(page: Page, target: Locator) {
  const at = await rectOf(target);
  await page.mouse.click((at.left + at.right) / 2, (at.top + at.bottom) / 2);
}

/** A tap on the pad of a MIDI controller for the cue stack `name`: a press and a release at once. It goes to the engine and not through the page. */
async function tapPad(engine: string, name: string) {
  const look = (await query(engine)).cues.find((each) => each.name === name)?.stack;
  if (look === undefined) throw new Error(`the show has no ${name}`);
  await send(engine, { PressButton: { stack: look } });
  await send(engine, { ReleaseButton: { stack: look } });
}

/** Each view of `views` has one cover, and no other view has one. A cover is on the whole view. */
async function expectCovers(page: Page, views: DataView[], where: string) {
  expect(await coversOf(page).count(), `each view that shows has one cover and no other cover shows in ${where}`).toBe(views.length);
  for (const view of views) {
    const cover = await rectOf(coverOf(page, view));
    const at = await viewRect(page, view);
    expect(cover.left <= at.left + 1 && cover.top <= at.top + 1 && cover.right >= at.right - 1 && cover.bottom >= at.bottom - 1, `the cover of ${view} is on the whole view in ${where}`).toBe(true);
  }
}

/**
 * The cover of each view of `regions` shows the name of its view and the size of its region, for example "9 by 8": columns, then rows (ARRANGE-COVER, owner, 2026-12-14).
 * Each text shows in full inside the cover, each word is on one line, and no text lies on another, with the cover selected or not, also in a region of 1 column or 1 row. The reads do not wait.
 */
async function expectCoverTexts(page: Page, regions: Regions, where: string) {
  for (const [view, [, , columns, rows]] of Object.entries(regions) as Array<[DataView, Region]>) {
    const size = `${columns} by ${rows}`;
    expect(await coverOf(page, view).count(), `${view} has one cover in ${where}`).toBe(1);
    const { words, problems } = await coverOf(page, view).evaluate((cover: HTMLElement) => {
      type Box = { left: number; top: number; right: number; bottom: number };
      const words: string[] = [];
      const problems: string[] = [];
      const placed: Array<{ text: string; box: Box; slack: number }> = [];
      /** The box inside the border of `element`: the part that its text can use. */
      const innerOf = (element: Element): Box => {
        const at = element.getBoundingClientRect();
        return { left: at.left + element.clientLeft, top: at.top + element.clientTop, right: at.left + element.clientLeft + element.clientWidth, bottom: at.top + element.clientTop + element.clientHeight };
      };
      if (cover.scrollWidth > cover.clientWidth + 1 || cover.scrollHeight > cover.clientHeight + 1) problems.push("the cover scrolls");
      const range = document.createRange();
      const texts = document.createTreeWalker(cover, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
        const element = node.parentElement;
        if (!text || !element || !element.checkVisibility({ visibilityProperty: true })) continue;
        words.push(text);
        range.selectNodeContents(node);
        const lines = [...range.getClientRects()].filter((line) => line.width > 0 && line.height > 0);
        if (lines.length === 0) {
          problems.push(`"${text}" has no box`);
          continue;
        }
        const box: Box = { left: Math.min(...lines.map((line) => line.left)), top: Math.min(...lines.map((line) => line.top)), right: Math.max(...lines.map((line) => line.right)), bottom: Math.max(...lines.map((line) => line.bottom)) };
        const slack = Math.max(1, 0.1 * parseFloat(getComputedStyle(element).fontSize));
        placed.push({ text, box, slack });
        for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (new Set([...range.getClientRects()].map((line) => line.top)).size > 1) problems.push(`"${word[0]}" breaks inside the word`);
        }
        // The text is inside the cover, and inside each part around it that clips: a text that ends with an ellipsis is cut.
        for (let clip: Element | null = element; clip; clip = clip.parentElement) {
          const style = getComputedStyle(clip);
          const clips = clip === cover || (style.display !== "inline" && style.display !== "contents" && (style.overflowX !== "visible" || style.overflowY !== "visible"));
          const room = innerOf(clip);
          if (clips && (box.left < room.left - slack || box.right > room.right + slack || box.top < room.top - slack || box.bottom > room.bottom + slack)) problems.push(`"${text}" is not in full inside ${clip === cover ? "the cover" : `${clip.tagName.toLowerCase()}.${clip.classList[0] ?? ""}`}`);
          if (clip === cover) break;
        }
      }
      for (const [at, a] of placed.entries()) {
        for (const b of placed.slice(at + 1)) {
          const slack = Math.max(a.slack, b.slack);
          const wide = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
          const high = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
          if (wide > slack && high > slack) problems.push(`"${a.text}" lies on "${b.text}"`);
        }
      }
      return { words, problems };
    });
    const shown = words.join(" ");
    expect([shown.includes(view), shown.includes(size), shown.replace(view, "").replace(size, "").trim()], `the cover of ${view} shows the name of its view and the size of its region, "${size}", and no other text in ${where}: it shows "${shown}"`).toEqual([true, true, ""]);
    expect(problems, `each text of the cover of ${view} shows in full inside the cover, and no text lies on another, in ${where}`).toEqual([]);
  }
}

/** The cover of `view` is pressed, and no other cover is: the view is selected. */
async function expectSelected(page: Page, view: DataView | undefined, views: DataView[], where: string) {
  for (const each of views) await expect(coverOf(page, each), `${each} is ${each === view ? "" : "not "}selected ${where}`).toHaveAttribute("aria-pressed", String(each === view));
}

/**
 * A region with 1 row shows its view as a strip: each text and control that shows is whole and inside the region, the region does not scroll,
 * and the strip keeps at least one control. The Visualizer has no control: its strip keeps at least one whole picture of a fixture (VISUALIZER-LIVE).
 * This is a check of readability and not of pixels (owner, 2026-12-15).
 */
async function expectStrip(page: Page, view: DataView, where: string) {
  const [region] = PARTS[view](page);
  const { problems, controls, pictures } = await region.evaluate((root: HTMLElement, box: Rect) => {
    const problems: string[] = [];
    let controls = 0;
    let pictures = 0;
    const name = (element: Element) => `${element.tagName.toLowerCase()} "${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 30)}"`;
    if (root.scrollHeight > root.clientHeight + 1 || root.scrollWidth > root.clientWidth + 1) problems.push("the region scrolls");
    for (const element of root.querySelectorAll<HTMLElement>("*")) {
      if (!element.checkVisibility() || element.closest("[aria-label^='Arrange: ']")) continue;
      const at = element.getBoundingClientRect();
      if (at.width <= 1 || at.height <= 1) continue;
      if (element.matches("[role=img][data-fixture]") && at.left >= box.left && at.right <= box.right && at.top >= box.top && at.bottom <= box.bottom) pictures += 1;
      const control = element.matches("button, input, select, textarea, [role=slider], [role=radio], [role=tab]");
      const text = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
      if (!control && !text) continue;
      if (control) controls += 1;
      if (at.left < box.left - 1 || at.right > box.right + 1 || at.top < box.top - 1 || at.bottom > box.bottom + 1) problems.push(`${name(element)} is outside the region`);
      if (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1) problems.push(`${name(element)} is cut off`);
    }
    return { problems, controls, pictures };
  }, await rectOf(region));
  expect(problems, `${view} shows as a strip in ${where}: each text and control shows in full inside its row`).toEqual([]);
  if (view === "Visualizer") expect(pictures, `Visualizer keeps a whole picture of a fixture in its strip in ${where}`).toBeGreaterThan(0);
  else expect(controls, `${view} keeps a control in its strip in ${where}`).toBeGreaterThan(0);
}

/** The Mover at the output in the tests of Arrange: Cue stack 2 plays it at 50%, and Cue stack 1 plays it at full when it runs. */
const HALF = 128;
const FULL = 255;

/**
 * One change of the size of a view with Arrange on: the operator presses the cover of `view`, then `step` of `axis` `times` times.
 * `regions` are all the regions after it: the rules are the functions of `theorylab/src/round3/layouts.js`. A refusal changes no region.
 * `minimum` is a press on a control of a view that has 1 column or 1 row: nothing changes, and the press may or may not show a text.
 */
type Size = { view: DataView; step: Step; axis: Axis; times: number; regions: Regions; why: string; refusal?: string; minimum?: true; grid?: Grid };

/** From Show, with Cue stack 2 at the output: the first rows have Visualizer and Running at the right edge of the desk, and no view has 1 row at first. */
const SIZES_SHOW: Size[] = [
  { view: "Visualizer", step: "Fewer", axis: "rows", times: 2, regions: { Execute: [1, 1, 9, 8], Visualizer: [10, 1, 3, 1], Running: [10, 4, 3, 5] }, why: "Visualizer gets smaller and leaves free cells below it. A region with 1 row shows a strip." },
  { view: "Visualizer", step: "More", axis: "rows", times: 2, regions: REGIONS.Show, why: "Visualizer grows down into the free cells. No other view gives a row." },
  { view: "Execute", step: "More", axis: "columns", times: 1, regions: { Execute: [1, 1, 10, 8], Visualizer: [11, 1, 2, 3], Running: [11, 4, 2, 5] }, why: "Execute grows to the right. Visualizer and Running are at that side, and each gives 1 column." },
  { view: "Execute", step: "Fewer", axis: "columns", times: 1, regions: { Execute: [1, 1, 9, 8], Visualizer: [11, 1, 2, 3], Running: [11, 4, 2, 5] }, why: "Execute gets smaller and leaves column 10 free. Visualizer and Running stay." },
  { view: "Running", step: "More", axis: "columns", times: 1, regions: { Execute: [1, 1, 9, 8], Visualizer: [11, 1, 2, 3], Running: [10, 4, 3, 5] }, why: "Running is at the right edge of the desk. It grows to the left, into the free column." },
  { view: "Running", step: "More", axis: "columns", times: 1, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 3], Running: [9, 4, 4, 5] }, why: "Running grows to the left again. Execute is at that side and gives 1 column." },
  { view: "Running", step: "Fewer", axis: "columns", times: 1, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 3], Running: [10, 4, 3, 5] }, why: "Running stays at the right edge when it gets smaller, and the free column is at its left." },
  { view: "Running", step: "More", axis: "columns", times: 1, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 3], Running: [9, 4, 4, 5] }, why: "Running grows into the free column again. Execute keeps its columns." },
  { view: "Running", step: "More", axis: "rows", times: 1, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 2], Running: [9, 3, 4, 6] }, why: "Running is at the bottom edge of the desk. It grows up, and Visualizer at that side gives 1 row." },
  { view: "Running", step: "Fewer", axis: "rows", times: 1, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 2], Running: [9, 4, 4, 5] }, why: "Running stays at the bottom edge when it gets smaller, and the free row is above it." },
  { view: "Visualizer", step: "More", axis: "rows", times: 1, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 3], Running: [9, 4, 4, 5] }, why: "Visualizer grows down into the free row. Running does not change." },
];

/** The same Arrange after the lock: Visualizer grows down, and Running at that side gives 1 row each time, until Running has 1 row. */
const SIZES_STRIP: Size[] = [
  { view: "Visualizer", step: "More", axis: "rows", times: 3, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 7], Running: [9, 8, 4, 1] }, why: "Visualizer grows down, and Running gives 1 row each time. Running has 1 row and shows a strip." },
  { view: "Visualizer", step: "More", axis: "rows", times: 1, regions: { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 7], Running: [9, 8, 4, 1] }, why: "Running has 1 row, so Visualizer cannot grow down.", refusal: noRoom("Running", "rows") },
  { view: "Execute", step: "Fewer", axis: "rows", times: 7, regions: { Execute: [1, 1, 8, 1], Visualizer: [11, 1, 2, 7], Running: [9, 8, 4, 1] }, why: "Execute gets smaller to 1 row and shows a strip. The free rows stay free." },
  { view: "Execute", step: "Fewer", axis: "rows", times: 1, regions: { Execute: [1, 1, 8, 1], Visualizer: [11, 1, 2, 7], Running: [9, 8, 4, 1] }, why: "A view has 1 row at least.", minimum: true },
  { view: "Execute", step: "More", axis: "columns", times: 3, regions: { Execute: [1, 1, 11, 1], Visualizer: [12, 1, 1, 7], Running: [9, 8, 4, 1] }, why: "Execute grows to the right through 2 free columns, then Visualizer gives its second column. Running is in another row." },
  { view: "Execute", step: "More", axis: "columns", times: 1, regions: { Execute: [1, 1, 11, 1], Visualizer: [12, 1, 1, 7], Running: [9, 8, 4, 1] }, why: "Visualizer has 1 column, so Execute cannot grow to the right.", refusal: noRoom("Visualizer", "columns") },
  { view: "Visualizer", step: "Fewer", axis: "columns", times: 1, regions: { Execute: [1, 1, 11, 1], Visualizer: [12, 1, 1, 7], Running: [9, 8, 4, 1] }, why: "A view has 1 column at least.", minimum: true },
];

/** The grid of 12 rows, the most that a layout has (LAYOUT-GRID): in a window of 720 px a row is 39 px high. A row is a literal here, because `g` is below. */
const TWELVE_ROWS: Grid = { columns: COLUMNS, rows: 12 };

/**
 * From Show with 12 rows and no change of a region: Running gets the column that Execute gives, so its strip has room for 2 cue stacks and Release all. Then each view gets a region of 1 row and shows a strip.
 * The free rows stay free (REGION-FIT).
 */
const SIZES_TWELVE: Size[] = [
  { view: "Execute", step: "Fewer", axis: "columns", times: 1, grid: TWELVE_ROWS, regions: { Execute: [1, 1, 8, 8], Masters: [10, 1, 3, 3], Running: [10, 4, 3, 5] }, why: "Execute gets smaller and leaves column 9 free." },
  { view: "Running", step: "More", axis: "columns", times: 1, grid: TWELVE_ROWS, regions: { Execute: [1, 1, 8, 8], Masters: [10, 1, 3, 3], Running: [9, 4, 4, 5] }, why: "Running grows to the left, into the free column." },
  { view: "Masters", step: "Fewer", axis: "rows", times: 2, grid: TWELVE_ROWS, regions: { Execute: [1, 1, 8, 8], Masters: [10, 1, 3, 1], Running: [9, 4, 4, 5] }, why: "Masters gets smaller to 1 row of the 12 rows. A region with 1 row shows a strip." },
  { view: "Running", step: "Fewer", axis: "rows", times: 4, grid: TWELVE_ROWS, regions: { Execute: [1, 1, 8, 8], Masters: [10, 1, 3, 1], Running: [9, 4, 4, 1] }, why: "Running is not at the bottom edge of the 12 rows, so it keeps its first row and shows a strip." },
  { view: "Execute", step: "Fewer", axis: "rows", times: 7, grid: TWELVE_ROWS, regions: { Execute: [1, 1, 8, 1], Masters: [10, 1, 3, 1], Running: [9, 4, 4, 1] }, why: "Execute gets smaller to 1 row and shows a strip." },
];

/** The steps that the desk refuses while Lock is on. Each one works with Lock off: Visualizer has free cells and Running at the side. */
const LOCKED_STEPS: Array<{ step: Step; axis: Axis }> = [
  { step: "More", axis: "rows" },
  { step: "Fewer", axis: "rows" },
  { step: "More", axis: "columns" },
  { step: "Fewer", axis: "columns" },
];

/** The tools of Execute. Arrange and one of them are not on at the same time. */
const EXECUTE_TOOLS = ["Move", "Cue stack options", "Remove", "Used by"] as const;
/** The edge of the desk while the tool is on (TOOL-EDGE, A 108): paper, and red for Remove. */
const TOOL_EDGE: Record<(typeof EXECUTE_TOOLS)[number], Edge> = { Move: "paper", "Cue stack options": "paper", Remove: "red", "Used by": "paper" };

// ARRANGE-SIZE (owner, 2026-12-14; desk layout round 3; the rules are the functions of `theorylab/src/round3/layouts.js`): the line under the bar holds the tools of the layout, Arrange and Lock.
// While Arrange is on, a cover on each view takes the press: a press selects the view and starts no cue stack, each view stays live, and the output continues. Arrange and a tool of Execute are not on at the same time.
// The Layout options show in the region at the right edge, with "Columns" and "Rows" of the selected view, 1 cell for each press. A view grows to the right or down, and at that edge of the desk to the left or up.
// The view at that side gives 1 column or 1 row. When that view has only 1, the desk refuses. A view that gets smaller leaves free cells, and a view has 1 column and 1 row at least. A region with 1 row shows a strip.
// While Lock is on, the desk refuses Arrange and each change of the layout with "The layout is locked."
// The operator records Cue stack 1 (the Mover at full) and Cue stack 2 (the Mover at 50%), and stops Cue stack 1: the output has 128 on the two dimmer channels of the Mover, and Cue stack 1 starts with 255.
// REGION-FIT (owner, 2026-12-15): each view fits the region that the operator gives it. The shared check reads it: the show file part of Outputs stays in a region of 3 columns with "Save as…" in it, the group master fader of Masters shows in full in a region of 3 rows,
// and a strip of 1 row on a grid of 12 rows shows its controls in full. The operator uses the group master and the strips, and the output follows with exact values.
// TOOL-EDGE (owner, 2026-12-14; desk layout round 3; A 108): the edge of the desk shows the tool that is on. It is paper for Arrange, Move, Cue stack options and Used by, and red for Remove and Blackout. Blackout, latched with a tap or held with Space, is red over each tool, and the tool stays on under it.
// The region at the right edge has a paper edge of 3 px at its left side. Remove is a red button. A press on a tool and on Blackout gives the same output as before: Blackout sets the Mover to 0 and the tool changes no value. Lock refuses Arrange: the edge stays with no colour.
test("Arrange and Lock are in the line under the bar; with Arrange on, a cover on each view takes the press and the output continues; the Layout options change the size of the selected view by 1 cell for each press, with the neighbour giving its cell, the refusals, the free cells and the strip; Lock refuses Arrange and each change of the layout; each view fits the region that the operator gives it: Outputs in 3 columns with Save as…, the group master of Visualizer in 3 rows of 12, and a strip of 1 row of 12 in Execute, Visualizer and Running", { tag: ["@ARRANGE-SIZE", "@ARRANGE-READ", "@REGION-FIT", "@SHOW-FILE-PANE", "@VIEW-HEAD", "@ARRANGE-COVER", "@TOOL-EDGE"] }, async ({ page, engine: ENGINE }) => {
  test.slow();
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

    // The line under the bar holds Arrange and Lock, and the bar holds no Lock. The line is on the screen, and the page does not scroll.
    const bar = barOf(page);
    const tools = toolsOf(page);
    expect(await tools.count(), "the line under the bar holds the tools of the layout").toBe(1);
    for (const name of ["Arrange", "Lock"]) expect(await tools.getByRole("button", { name, exact: true }).count(), `${name} is in the line under the bar`).toBe(1);
    expect(await bar.getByRole("button", { name: "Lock", exact: true }).count(), "Lock is not in the bar").toBe(0);
    await expect(tools).toBeInViewport();
    expect((await rectOf(tools)).top, "the line is under the bar").toBeGreaterThanOrEqual((await rectOf(bar)).bottom - 1);
    expect(await scrolls(page), "the page does not scroll with the line under the bar").toBe(false);
    await expect(arrangeOf(page)).toHaveAttribute("aria-pressed", "false");
    await expect(lockOf(page)).toHaveAttribute("aria-pressed", "false");
    expect(await edgeOf(page).isVisible(), "with no tool on, no region shows at the right edge").toBe(false);
    expect(await coversOf(page).count(), "with Arrange off, no view has a cover").toBe(0);
    await expectDeskEdge(page, "none", "with no tool on");

    // The debug mode of the output shows the DMX values: the Mover is at rest.
    await showLayout(page, "Outputs");
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    await afterEngine(() => levels(ENGINE)).toEqual(levelsOf(0));

    // The operator records Cue stack 1 with the Mover at full and Cue stack 2 with the Mover at 50%, and stops Cue stack 1. Cue stack 2 plays: the Mover is at 128.
    const programmer = programmerOf(page);
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    const execute = VIEWS.Execute(page);
    const running = VIEWS.Running(page);
    const stackButton = (name: string) => execute.getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });
    const itemOf = (name: string) => running.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    // Masters holds a group master of the group Movers, so its strip has a fader to show.
    await showLayout(page, "Programmer");
    await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await programmer.getByLabel("Group name", { exact: true }).fill("Movers");
    await programmer.getByRole("button", { name: "Store group", exact: true }).click();
    await showMasters(page);
    const masters = VIEWS.Masters(page);
    await masters.getByRole("radio", { name: "Movers", exact: true }).click();
    await masters.getByRole("button", { name: "Add group master", exact: true }).click();
    await expect(masters.getByRole("slider", { name: "Group master of Movers", exact: true })).toHaveCount(1);
    for (const { percent, level, name } of [{ percent: 100, level: FULL, name: "Cue stack 1" }, { percent: 50, level: HALF, name: "Cue stack 2" }]) {
      await showLayout(page, "Programmer");
      if ((await mover.getAttribute("aria-pressed")) !== "true") await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      await faderTo(intensity, percent);
      await afterEngine(() => levels(ENGINE), { message: `The Mover at ${percent}% in the programmer` }).toEqual(levelsOf(level));
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(mover).toHaveAttribute("aria-pressed", "false");
      await showLayout(page, "Show");
      await expect(stackButton(name), `${name} starts`).toHaveAttribute("aria-pressed", "true");
    }
    await afterEngine(() => levels(ENGINE), { message: "Both cue stacks play: the higher intensity has control" }).toEqual(levelsOf(FULL));
    await itemOf("Cue stack 1").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    const output = (why: string) => afterEngine(() => levels(ENGINE), { message: why });
    await output("Cue stack 2 plays the Mover at 50%").toEqual(levelsOf(HALF));
    await expectShown(page, REGIONS.Show, "Show before Arrange");

    // TOOL-EDGE: Blackout is red over the tool that is on (`edge` is the edge of the tool). A tap on Blackout latches it, and Space holds it. The Mover is at 0 while Blackout is on, and the tool stays on and gets its edge back.
    const overTool = async (edge: Edge, tool: string) => {
      await blackout(bar).click();
      await expect(blackout(bar)).toHaveAccessibleName("Blackout on");
      await expectDeskEdge(page, "red", `with Blackout on over ${tool}`);
      await output(`Blackout over ${tool} sets the Mover to 0`).toEqual(levelsOf(0));
      await blackout(bar).click();
      await expect(blackout(bar)).toHaveAccessibleName("Blackout");
      await expectDeskEdge(page, edge, `after a second tap on Blackout over ${tool}`);
      await output(`The second tap on Blackout gives the Mover its 50% again over ${tool}`).toEqual(levelsOf(HALF));
      await page.keyboard.down("Space");
      await expect(blackout(bar)).toHaveAccessibleName(/^Blackout on/);
      await expectDeskEdge(page, "red", `while Space holds Blackout over ${tool}`);
      await output(`Space holds the Mover at 0 over ${tool}`).toEqual(levelsOf(0));
      await page.keyboard.up("Space");
      await expect(blackout(bar)).toHaveAccessibleName("Blackout");
      await expectDeskEdge(page, edge, `after Space lets Blackout go over ${tool}`);
      await output(`Space lets go: the Mover is at 50% again over ${tool}`).toEqual(levelsOf(HALF));
    };
    await overTool("none", "no tool");

    // Lock before Arrange: the desk refuses Arrange. Arrange stays off, no region shows, and no view has a cover. The output stays.
    await toggle(lockOf(page), true);
    await arrangeOf(page).click();
    await expectRefusal(page, LAYOUT_LOCKED, "Arrange while Lock is on");
    await expect(arrangeOf(page)).toHaveAttribute("aria-pressed", "false");
    expect(await edgeOf(page).isVisible(), "the refused Arrange shows no region").toBe(false);
    expect(await coversOf(page).count(), "the refused Arrange puts no cover on a view").toBe(0);
    await expectDeskEdge(page, "none", "after the refusal of Arrange while Lock is on");
    await output("A refused Arrange changes no value").toEqual(levelsOf(HALF));
    await toggle(lockOf(page), false);

    // Arrange and a tool of Execute are not on at the same time. A press on Arrange turns the tool off, also a tool that shows no options. Arrange off closes the region.
    // TOOL-EDGE: the edge of the desk shows the tool that is on. Remove is a red button. A press on a tool changes no value, and Blackout goes over the tool.
    for (const name of EXECUTE_TOOLS) {
      const tool = execute.getByRole("button", { name, exact: true });
      if (name === "Remove") await expectRedButton(tool, "Remove is red while it is off");
      await toggle(tool, true);
      await expectDeskEdge(page, TOOL_EDGE[name], `while ${name} is on`);
      if (name === "Remove") await expectRedButton(tool, "Remove is red while it is on");
      if (name === "Cue stack options") await expectOptionsEdge(page, "while Cue stack options are on");
      await output(`${name} changes no value`).toEqual(levelsOf(HALF));
      await overTool(TOOL_EDGE[name], name);
      await toggle(arrangeOf(page), true);
      await expect(tool, `${name} is off when Arrange is on`).toHaveAttribute("aria-pressed", "false");
      await expect(layoutOptionsOf(page), `Arrange shows the Layout options in the region, not the options of ${name}`).toBeVisible();
      await expectShown(page, REGIONS.Show, `Show with Arrange on after ${name}`);
      await expectDeskEdge(page, "paper", `while Arrange is on after ${name}`);
      await expectOptionsEdge(page, `while Arrange is on after ${name}`);
      await overTool("paper", `Arrange after ${name}`);
      await toggle(arrangeOf(page), false);
      await expect(tool, `${name} stays off when Arrange is off`).toHaveAttribute("aria-pressed", "false");
      expect(await edgeOf(page).isVisible(), `Arrange off closes the region after ${name}`).toBe(false);
      await expectShown(page, REGIONS.Show, `Show with Arrange off after ${name}`);
      await expectDeskEdge(page, "none", `after Arrange is off following ${name}`);
    }

    // Arrange on: the Layout options show in the region at the right edge, the region of the options of a cue stack. The refusal of Lock is gone.
    await toggle(arrangeOf(page), true);
    await expect(page.getByRole("alert").filter({ hasText: LAYOUT_LOCKED }), "the refusal goes with the next press that works").toHaveCount(0);
    await expect(layoutOptionsOf(page)).toBeVisible();
    const views: DataView[] = ["Execute", "Visualizer", "Running"];
    await expectShown(page, REGIONS.Show, "Show with Arrange on");
    await expectCovers(page, views, "Show");
    await expectCoverTexts(page, REGIONS.Show, "Show with Arrange on and no view selected");
    await output("Arrange changes no value").toEqual(levelsOf(HALF));

    // A cover on each view takes the press: a press on the button of Cue stack 1 in Execute starts no cue stack, and a press on Stop or Release all in Running stops nothing.
    // Each press selects its view. Only the controls of the selected view are in the Layout options.
    await pressAt(page, stackButton("Cue stack 1"));
    await expectSelected(page, "Execute", views, "after the press on the button of Cue stack 1");
    await expectCoverTexts(page, REGIONS.Show, "Show with Execute selected");
    await expect(stackButton("Cue stack 1"), "the press under the cover starts no cue stack").toHaveAttribute("aria-pressed", "false");
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await output("The press under the cover starts no cue stack").toEqual(levelsOf(HALF));
    for (const word of ["Columns", "Rows"]) await expect(edgeOf(page).getByText(word, { exact: true }).or(edgeOf(page).getByLabel(word, { exact: true })).first(), `the Layout options show ${word}`).toBeVisible();
    expect(await stepOf(page, "More", "columns", "Execute").count(), "the Layout options have the steps of the selected view").toBe(1);
    expect(await stepOf(page, "More", "columns", "Running").count(), "the Layout options have no step of another view").toBe(0);
    await pressAt(page, itemOf("Cue stack 2").getByRole("button", { name: "Stop", exact: true }));
    await expectSelected(page, "Running", views, "after the press on Stop");
    await expect(running.getByRole("listitem"), "the press on Stop under the cover stops no cue stack").toHaveCount(1);
    await pressAt(page, running.getByRole("button", { name: "Release all", exact: true }));
    await expect(running.getByRole("listitem"), "the press on Release all under the cover stops no cue stack").toHaveCount(1);
    await output("The presses on Running under the cover change no value").toEqual(levelsOf(HALF));
    for (const name of ["Move", "Cue stack options"]) {
      await pressAt(page, execute.getByRole("button", { name, exact: true }));
      await expect(execute.getByRole("button", { name, exact: true }), `the press on ${name} under the cover turns no tool on`).toHaveAttribute("aria-pressed", "false");
    }
    await expectSelected(page, "Execute", views, "after the press on a tool of Execute");
    await expect(arrangeOf(page)).toHaveAttribute("aria-pressed", "true");
    await expect(layoutOptionsOf(page), "the Layout options stay in the region").toBeVisible();

    // Each view stays live and the output continues. A tap on the pad of a MIDI controller starts Cue stack 1 under the covers: Running lists it, its button in Execute is on, and the Mover is at full.
    // A second tap stops it again.
    await tapPad(ENGINE, "Cue stack 1");
    await expect(running.getByRole("listitem"), "Running stays live under its cover").toHaveCount(2);
    await expect(stackButton("Cue stack 1"), "Execute stays live under its cover").toHaveAttribute("aria-pressed", "true");
    await output("Cue stack 1 plays the Mover at full under the covers").toEqual(levelsOf(FULL));
    await tapPad(ENGINE, "Cue stack 1");
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    await output("Cue stack 1 stops: Cue stack 2 plays the Mover at 50%").toEqual(levelsOf(HALF));

    const select = async (view: DataView) => {
      if ((await coverOf(page, view).getAttribute("aria-pressed")) !== "true") await coverOf(page, view).click();
    };
    /**
     * Each row presses the cover of its view, then the control of the Layout options that many times. Then each view is in the regions of the row, the shared check reads the layout,
     * each view has a cover, and the output has the same values. A region with 1 row shows a strip. A refusal shows its text and changes no region.
     */
    const size = async ({ view, step, axis, times, regions, why, refusal, minimum, grid }: Size) => {
      const where = `${view} ${step} ${axis} ${times} times: ${why}`;
      await select(view);
      await expectSelected(page, view, Object.keys(regions) as DataView[], where);
      for (let press = 0; press < times; press += 1) await stepOf(page, step, axis, view).click({ force: minimum });
      if (refusal) await expectRefusal(page, refusal, where);
      else if (!minimum) await expect(page.getByRole("alert").filter({ hasText: "No room" }), `no refusal shows after a change that works: ${where}`).toHaveCount(0);
      await expectShown(page, regions, where, grid);
      await expectCovers(page, Object.keys(regions) as DataView[], where);
      await expectCoverTexts(page, regions, where);
      for (const [each, [, , , rows]] of Object.entries(regions) as Array<[DataView, Region]>) if (rows === 1) await expectStrip(page, each, where);
      await output(`The output continues: ${where}`).toEqual(levelsOf(HALF));
    };
    for (const row of SIZES_SHOW) await size(row);
    const arranged = SIZES_SHOW.at(-1)!.regions;

    // Lock while Arrange is on: the covers stay and the view stays selected. The desk refuses each step of Columns and Rows, and no region changes.
    await select("Visualizer");
    await toggle(lockOf(page), true);
    await expect(arrangeOf(page), "Lock does not turn Arrange off").toHaveAttribute("aria-pressed", "true");
    await select("Visualizer");
    for (const { step, axis } of LOCKED_STEPS) {
      await stepOf(page, step, axis, "Visualizer").click();
      await expectRefusal(page, LAYOUT_LOCKED, `${step} ${axis} of Visualizer while Lock is on`);
      await expectShown(page, arranged, `${step} ${axis} of Visualizer while Lock is on`);
      await output(`A refused step changes no value: ${step} ${axis}`).toEqual(levelsOf(HALF));
    }
    // Lock off: the same step works. Visualizer grows down into the free row, and Running gives 1 row.
    await toggle(lockOf(page), false);
    await select("Visualizer");
    await stepOf(page, "More", "rows", "Visualizer").click();
    await expectShown(page, { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 4], Running: [9, 5, 4, 4] }, "More rows of Visualizer with Lock off");

    // Arrange off: the covers go, the region closes, and the layout keeps the sizes. The views take the press again: the button of Cue stack 1 starts it and stops it.
    await toggle(arrangeOf(page), false);
    expect(await coversOf(page).count(), "Arrange off takes the covers away").toBe(0);
    expect(await edgeOf(page).isVisible(), "Arrange off closes the region").toBe(false);
    await expectShown(page, { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 4], Running: [9, 5, 4, 4] }, "Show after Arrange, with the sizes that the operator set");
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await output("With Arrange off, the button of Cue stack 1 starts it").toEqual(levelsOf(FULL));
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    await output("With Arrange off, the button of Cue stack 1 stops it").toEqual(levelsOf(HALF));
    // The region of the options of a cue stack has the place of the Layout options.
    const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
    await toggle(optionsButton, true);
    await expectShown(page, { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 4], Running: [9, 5, 4, 4] }, "Show with Cue stack options on after Arrange");
    await toggle(optionsButton, false);

    // Arrange on again with Lock off: the strip rows. Running gets 1 row, so Visualizer cannot grow down. Each view with 1 row is a strip, also Execute.
    await toggle(arrangeOf(page), true);
    await expectShown(page, { Execute: [1, 1, 8, 8], Visualizer: [11, 1, 2, 4], Running: [9, 5, 4, 4] }, "Show with Arrange on again");
    for (const row of SIZES_STRIP) await size(row);
    await toggle(arrangeOf(page), false);
    expect(await coversOf(page).count(), "Arrange off takes the covers away").toBe(0);
    await expectShown(page, SIZES_STRIP.at(-1)!.regions, "Show after the last change of Arrange");
    await output("The output is the same after Arrange").toEqual(levelsOf(HALF));

    // REGION-FIT (owner, 2026-12-15): each view fits the region that the operator gives it, and the shared check reads it. A press on a layout button shows the layout as the show file holds it, so the changes of Show go.
    const arranging = async (on: boolean) => {
      if ((await arrangeOf(page).getAttribute("aria-pressed")) !== String(on)) await toggle(arrangeOf(page), on);
    };

    // Outputs and Show file in regions of 3 columns: Show file stays in its region, with "Save as…" in it, with Arrange on (the region at the right edge makes the grid narrower) and with Arrange off.
    const NARROW: Regions = { Outputs: [1, 1, 3, 5], "Show file": [1, 6, 3, 3] };
    const expectSaveAs = async (where: string) => {
      const line = (await gridOf(page)).cell.width * 3;
      const saveAs = await rectOf(VIEWS["Show file"](page).getByRole("button", { name: "Save as…", exact: true }));
      expect(saveAs.right, `Save as… is left of the right edge of the region of Show file, at ${line.toFixed(0)} px, in ${where}`).toBeLessThanOrEqual(line + 1);
    };
    await showLayout(page, "Outputs");
    await arranging(true);
    for (const view of ["Outputs", "Show file"] as const) {
      expect(await coverOf(page, view).count(), `${view} has a cover with Arrange on`).toBe(1);
      await select(view);
      for (let press = 0; press < 9; press += 1) await stepOf(page, "Fewer", "columns", view).click();
    }
    await expectShown(page, NARROW, "Outputs and Show file in 3 columns with Arrange on");
    await expectSaveAs("Outputs and Show file in 3 columns with Arrange on");
    await arranging(false);
    await expectShown(page, NARROW, "Outputs and Show file in 3 columns with Arrange off");
    await expectSaveAs("Outputs and Show file in 3 columns with Arrange off");
    await output("The output continues with Outputs and Show file in 3 columns").toEqual(levelsOf(HALF));

    // UI-BASE: Programmer has the longest word of all names of a view. With 1 column its cover shows the word with no break, in this window and in a larger one.
    await showLayout(page, "Programmer");
    await arranging(true);
    await select("Programmer");
    for (let press = 0; press < 9; press += 1) await stepOf(page, "Fewer", "columns", "Programmer").click();
    const small = page.viewportSize()!;
    for (const window of [{ width: 1600, height: 900 }, small]) {
      await page.setViewportSize(window);
      await expectCoverTexts(page, { ...REGIONS.Programmer, Programmer: [1, 1, 1, 6] }, `Programmer with 1 column in a window ${window.width} px wide`);
    }
    await arranging(false);
    await output("The output continues with Programmer in 1 column").toEqual(levelsOf(HALF));

    // Show with 12 rows and Masters in the region of the Visualizer: Masters has 3 rows of 39 px. The group master of Movers shows in full in it, and the operator drags it down to its end with the pointer: the Mover goes dark, and the keyboard gives it back.
    await showLayout(page, "Show");
    await arranging(true);
    await expectShown(page, REGIONS.Show, "Show with its first regions again");
    for (let press = 0; press < 4; press += 1) await gridStepOf(page, "More", "rows").click();
    await expectShown(page, REGIONS.Show, "Show with 12 rows", TWELVE_ROWS);
    await arranging(false);
    await expectShown(page, REGIONS.Show, "Show with 12 rows and Arrange off", TWELVE_ROWS);
    await putInRegion(page, "Visualizer", "Masters");
    const master = VIEWS.Masters(page).getByRole("slider", { name: "Group master of Movers", exact: true });
    const track = await rectOf(master);
    const across = (track.left + track.right) / 2;
    await page.mouse.move(across, (track.top + track.bottom) / 2);
    await page.mouse.down();
    await page.mouse.move(across, track.bottom + 300, { steps: 4 });
    await page.mouse.up();
    await expect(master, "a drag with the pointer moves the group master of Movers to its end").toHaveAttribute("aria-valuenow", "0");
    await output("The group master of Movers at 0% in a region of 3 rows: the Mover is at rest").toEqual(levelsOf(0));
    await master.focus();
    await master.press("End");
    await expect(master).toHaveAttribute("aria-valuenow", "100");
    await output("The group master of Movers at 100% again").toEqual(levelsOf(HALF));

    // Each view gets a region of 1 row of the 12 rows and shows a strip: each control and each text shows in full. The operator uses each strip with the pointer or the keyboard, and the output follows.
    await arranging(true);
    for (const row of SIZES_TWELVE) await size(row);
    await arranging(false);
    const strips = SIZES_TWELVE.at(-1)!.regions;
    await expectShown(page, strips, "Show with 3 strips and Arrange off", TWELVE_ROWS);
    for (const strip of ["Execute", "Masters", "Running"] as const) await expectStrip(page, strip, "Show with 3 strips and Arrange off");
    await pressAt(page, stackButton("Cue stack 1"));
    await expect(stackButton("Cue stack 1"), "a press in the strip of Execute starts Cue stack 1").toHaveAttribute("aria-pressed", "true");
    await output("Cue stack 1 plays the Mover at full from its button in the strip").toEqual(levelsOf(FULL));
    await master.focus();
    await master.press("End");
    for (let at = 100; at > 50; at -= 10) await master.press("PageDown");
    await expect(master, "the group master of Movers in the strip of Masters").toHaveAttribute("aria-valuenow", "50");
    await output("The group master of Movers at 50% scales the Mover").toEqual(levelsOf(HALF));
    await pressAt(page, running.getByRole("button", { name: "Release all", exact: true }));
    await output("Release all in the strip of Running stops each cue stack: the Mover is at rest").toEqual(levelsOf(0));
  } finally {
    udp.close();
  }
});

/** A cell of the grid: its column and its row, counted from 1. */
type Cell = [column: number, row: number];

/** One change of the layout with Arrange on, as the operator makes it (A 83). */
type Change =
  | { hide: DataView }
  | { show: DataView; at: Cell }
  | { put: DataView; inRegionOf: DataView }
  | { move: DataView; to: Cell };

/** A change, and either the regions after it or the refusal of the desk. A refusal changes no region. */
type Arranged = { change: Change; why: string } & ({ regions: Regions } | { refusal: string });

const COVERS_ANOTHER = "The view covers another view.";
const PAST_EDGE = "The view goes past the edge of the desk.";
const REFUSALS = [LAYOUT_LOCKED, COVERS_ANOTHER, PAST_EDGE];

const hideOf = (page: Page) => edgeOf(page).getByRole("button", { name: "Hide view", exact: true });
/** A text of the Layout options, by its words. */
const textOf = (page: Page, words: string) => edgeOf(page).getByText(words, { exact: true }).or(edgeOf(page).getByLabel(words, { exact: true })).first();
/** The button of a view in a list of the Layout options: "View in this region", or the views that do not show. */
const viewButton = (page: Page, view: DataView) => edgeOf(page).getByRole("button", { name: view, exact: true });

/** A press with the pointer at the middle of the free cell `cell`. The grid starts at the top left of the window. */
async function pressCell(page: Page, [column, row]: Cell, size: Grid = FIRST_GRID) {
  const grid = await gridOf(page, size);
  await page.mouse.click((column - 0.5) * grid.cell.width, (row - 0.5) * grid.cell.height);
}

/** The list "View in this region" has a button for each of the 6 views. */
async function expectViewList(page: Page, where: string) {
  expect(await textOf(page, "View in this region").count(), `the Layout options have the list "View in this region" ${where}`).toBe(1);
  for (const view of DATA_VIEWS) expect(await viewButton(page, view).count(), `the list "View in this region" has a button for ${view} ${where}`).toBe(1);
}

/** The list "Views that do not show" has a button for each view of `hidden`, and no button for another view. */
async function expectHiddenList(page: Page, hidden: DataView[], where: string) {
  expect(await textOf(page, "Views that do not show").count(), `the Layout options have the list "Views that do not show" ${where}`).toBe(1);
  for (const view of DATA_VIEWS) expect(await viewButton(page, view).count(), `the list "Views that do not show" has ${hidden.includes(view) ? "a" : "no"} button for ${view} ${where}`).toBe(hidden.includes(view) ? 1 : 0);
}

/** A view that does not show has no part on the screen. */
async function expectHidden(page: Page, view: DataView, where: string) {
  for (const part of PARTS[view](page)) expect(await part.isVisible(), `${view} is not on the screen in ${where}`).toBe(false);
}

const HIDE_AND_SHOW: Arranged[] = [
  { change: { hide: "Visualizer" }, regions: { Execute: [1, 1, 9, 8], Running: [10, 4, 3, 5] }, why: "Hide view takes Visualizer out of the layout. Execute and Running stay in their regions." },
  { change: { show: "Visualizer", at: [10, 1] }, regions: REGIONS.Show, why: "The free region at column 10, row 1 has 3 columns and 3 rows. Visualizer fills it." },
  { change: { put: "Running", inRegionOf: "Visualizer" }, regions: { Execute: [1, 1, 9, 8], Visualizer: [10, 4, 3, 5], Running: [10, 1, 3, 3] }, why: "Visualizer and Running show, so they change places and each keeps the size of the other region." },
  { change: { hide: "Visualizer" }, regions: { Execute: [1, 1, 9, 8], Running: [10, 1, 3, 3] }, why: "Hide view takes Visualizer out again. Its region is free." },
  { change: { show: "Visualizer", at: [11, 6] }, regions: { Execute: [1, 1, 9, 8], Running: [10, 1, 3, 3], Visualizer: [11, 6, 2, 3] }, why: "A press on a cell inside the free region: the region goes from this cell to the right edge and down to the bottom." },
  { change: { show: "Patch", at: [10, 4] }, regions: { Execute: [1, 1, 9, 8], Running: [10, 1, 3, 3], Visualizer: [11, 6, 2, 3], Patch: [10, 4, 3, 2] }, why: "The free cells are not a rectangle. The free region goes right first, then down: 3 columns and 2 rows. Column 10 below stays free." },
];

/** The 4 changes that the desk refuses while Lock is on. Each one works with Lock off. The first one has no view selected; the others select Visualizer first. */
const LOCKED_CHANGES: Array<{ what: string; select?: DataView; act: (page: Page) => Promise<void> }> = [
  {
    what: "a press on a view that does not show, after a press on a free cell",
    act: async (page) => {
      await pressCell(page, [10, 7]);
      expect(await viewButton(page, "Programmer").count(), "the list of the views that do not show shows while Lock is on").toBe(1);
      await viewButton(page, "Programmer").click();
    },
  },
  {
    what: "Hide view",
    select: "Visualizer",
    act: async (page) => {
      expect(await hideOf(page).count(), "Hide view is in the Layout options").toBe(1);
      await hideOf(page).click();
    },
  },
  {
    what: "a press on Running in the list View in this region",
    select: "Visualizer",
    act: async (page) => {
      expect(await viewButton(page, "Running").count(), "the list View in this region has a button for Running").toBe(1);
      await viewButton(page, "Running").click();
    },
  },
  { what: "a press on a free cell with Visualizer selected", select: "Visualizer", act: (page) => pressCell(page, [10, 6]) },
];

const MOVES_AND_REFUSALS: Arranged[] = [
  { change: { move: "Patch", to: [10, 6] }, refusal: COVERS_ANOTHER, why: "The first cell of Patch goes to a free cell, but its 3 columns cover Visualizer." },
  { change: { move: "Visualizer", to: [10, 8] }, refusal: PAST_EDGE, why: "Visualizer has 3 rows. From row 8 it goes past the bottom of the desk." },
  { change: { move: "Visualizer", to: [10, 6] }, regions: { Execute: [1, 1, 9, 8], Running: [10, 1, 3, 3], Visualizer: [10, 6, 2, 3], Patch: [10, 4, 3, 2] }, why: "Visualizer moves 1 column to the left. Its new region has cells of its old region, and no other view is there." },
  { change: { move: "Visualizer", to: [12, 6] }, refusal: PAST_EDGE, why: "Visualizer has 2 columns. From column 12 it goes past the right edge of the desk." },
];

const EXECUTE_OUT: Arranged = { change: { put: "Programmer", inRegionOf: "Execute" }, regions: { Programmer: [1, 1, 9, 8], Running: [10, 1, 3, 3], Visualizer: [10, 6, 2, 3], Patch: [10, 4, 3, 2] }, why: "Programmer does not show, so it takes the region of Execute. Execute does not show then." };
const EXECUTE_BACK: Arranged = { change: { put: "Execute", inRegionOf: "Programmer" }, regions: { Execute: [1, 1, 9, 8], Running: [10, 1, 3, 3], Visualizer: [10, 6, 2, 3], Patch: [10, 4, 3, 2] }, why: "Execute does not show, so it takes the region of Programmer back." };

const RUNNING_OUT_AND_BACK: Arranged[] = [
  { change: { hide: "Running" }, regions: { Execute: [1, 1, 9, 8], Visualizer: [10, 6, 2, 3], Patch: [10, 4, 3, 2] }, why: "Hide view takes Running out of the layout. The cue stack that plays goes on." },
  { change: { show: "Running", at: [10, 1] }, regions: { Execute: [1, 1, 9, 8], Running: [10, 1, 3, 3], Visualizer: [10, 6, 2, 3], Patch: [10, 4, 3, 2] }, why: "The free region at column 10, row 1 has 3 columns and 3 rows. Running fills it." },
];

/** In the layout Programmer: the operator hides the three views, so no view shows. Then Outputs, then Programmer take the whole grid. */
const PROGRAMMER_ROWS: Arranged[] = [
  { change: { hide: "Programmer" }, regions: { Attribute: [11, 1, 2, 6], "Fixture selection": [1, 7, 12, 2] }, why: "Hide view takes Programmer out of the layout. Attribute and Fixture selection stay in their regions." },
  { change: { hide: "Attribute" }, regions: { "Fixture selection": [1, 7, 12, 2] }, why: "Hide view takes Attribute out of the layout. Fixture selection stays in its region." },
  { change: { hide: "Fixture selection" }, regions: {}, why: "Hide view takes the last view out of the layout. No view shows." },
  { change: { show: "Outputs", at: [1, 1] }, regions: { Outputs: [1, 1, 12, 8] }, why: "The whole grid is free. The free region from column 1, row 1 is the whole grid." },
  { change: { put: "Programmer", inRegionOf: "Outputs" }, regions: { Programmer: [1, 1, 12, 8] }, why: "Programmer does not show, so it takes the region of Outputs." },
];

/**
 * In the layout Outputs: Show file is a view of its own (SHOW-FILE-PANE). The operator hides it, shows it in the free region, moves it, and puts it in the region of Outputs and back.
 * Outputs has 5 rows and the 3 rows below it are free while Show file does not show. A move that goes past the edge is refused.
 */
const OUTPUTS_ROWS: Arranged[] = [
  { change: { hide: "Show file" }, regions: { Outputs: [1, 1, 12, 5] }, why: "Hide view takes Show file out of the layout. Outputs stays in its region." },
  { change: { show: "Show file", at: [7, 6] }, regions: { Outputs: [1, 1, 12, 5], "Show file": [7, 6, 6, 3] }, why: "The free region from column 7, row 6 goes right to column 12 and down to row 8: 6 columns and 3 rows. Show file fills it." },
  { change: { move: "Show file", to: [1, 6] }, regions: { Outputs: [1, 1, 12, 5], "Show file": [1, 6, 6, 3] }, why: "Show file moves to the free cells at the left. Its new region has no cell of Outputs." },
  { change: { move: "Show file", to: [10, 6] }, refusal: PAST_EDGE, why: "Show file has 6 columns. From column 10 it goes past the right edge of the desk." },
  { change: { put: "Show file", inRegionOf: "Outputs" }, regions: { Outputs: [1, 6, 6, 3], "Show file": [1, 1, 12, 5] }, why: "Outputs and Show file show, so they change places and each keeps the size of the other region." },
  { change: { put: "Outputs", inRegionOf: "Show file" }, regions: { Outputs: [1, 1, 12, 5], "Show file": [1, 6, 6, 3] }, why: "The 2 views change places again." },
];

/** The path that the operator types in "Save as…" of Show file and does not save. */
const TYPED_PATH = "/tmp/never-saved.bossylights";

/**
 * In the layout Patch: Why is a view of its own (WHY-PANE). The operator hides it, shows it in the free region, moves it, and puts it in the region of Patch and back.
 * Patch has 8 columns and the 4 columns at its right are free while Why does not show. A move that goes past the edge is refused.
 */
const PATCH_ROWS: Arranged[] = [
  { change: { hide: "Why" }, regions: { Patch: [1, 1, 8, 8] }, why: "Hide view takes Why out of the layout. Patch stays in its region." },
  { change: { show: "Why", at: [9, 4] }, regions: { Patch: [1, 1, 8, 8], Why: [9, 4, 4, 5] }, why: "The free region from column 9, row 4 goes right to column 12 and down to row 8: 4 columns and 5 rows. Why fills it." },
  { change: { move: "Why", to: [9, 1] }, regions: { Patch: [1, 1, 8, 8], Why: [9, 1, 4, 5] }, why: "Why moves to the free cells above. Its new region has no cell of Patch." },
  { change: { move: "Why", to: [10, 6] }, refusal: PAST_EDGE, why: "Why has 4 columns. From column 10 it goes past the right edge of the desk." },
  { change: { hide: "Why" }, regions: { Patch: [1, 1, 8, 8] }, why: "Hide view takes Why out again." },
  { change: { put: "Why", inRegionOf: "Patch" }, regions: { Why: [1, 1, 8, 8] }, why: "Why does not show, so it takes the region of Patch. Patch does not show then." },
  { change: { put: "Patch", inRegionOf: "Why" }, regions: { Patch: [1, 1, 8, 8] }, why: "Patch does not show, so it takes the region of Why back. Why does not show then." },
  { change: { show: "Why", at: [9, 1] }, regions: REGIONS.Patch, why: "The free region from column 9, row 1 is the 4 columns and the 8 rows at the right of Patch: the first region of Why." },
];

/** The text of Why while no channel is selected (A 28). */
const NO_CHANNEL = "Select a channel on the universe grid.";
/** The cell of a channel on the universe grid of Patch. A press on it selects the channel (A 28). */
const channelOf = (page: Page, channel: string) => VIEWS.Patch(page).getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: channel, exact: true });
/** The lines of Why for 1/14, the dimmer of the Wash of the Mover: the cue stack that has control at the output, and the button that plays it (A 28). */
const WHY_CUE_STACK_2 = { Channel: "1/14", Fixture: "Mover", Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 2", Cue: "Cue 1" };
const WHY_CUE_STACK_1 = { Channel: "1/14", Fixture: "Mover", Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" };

/** Each line of Why has its text: the element with the label of the line has the text of the line (A 28). */
async function expectWhy(page: Page, lines: Record<string, string>, where: string) {
  for (const [label, text] of Object.entries(lines)) await expect(VIEWS.Why(page).getByLabel(label, { exact: true }), `Why shows ${label} ${where}`).toHaveText(text);
}

// ARRANGE-VIEWS (owner, 2026-12-14; desk layout round 3; the rules are the functions of `theorylab/src/round3/layouts.js`; the names of the controls are A 83).
// "Hide view" in the Layout options takes the selected view out of the layout that shows. The view keeps its state, and a cue stack that plays keeps its output.
// A press on a free cell with no view selected lists the views that do not show, and a press on one shows it in the free region at that cell: from the cell to the right, then down.
// The list "View in this region" puts another view in the region of the selected view, and 2 views that show change places. A press on a free cell moves the selected view there.
// The desk refuses with "The view covers another view." and "The view goes past the edge of the desk." While Lock is on, the desk refuses each of these changes with "The layout is locked."
// The operator records Cue stack 1 (the Mover at full) and Cue stack 2 (the Mover at 50%), and stops Cue stack 1. The output has 128 on the two dimmer channels of the Mover, with Debug on in Outputs.
// In Show with Arrange on, the operator hides, shows, swaps and moves views. After each change the regions on the screen, the covers and the output have the exact values. Programmer and Outputs keep their state while they do not show.
// SHOW-FILE-PANE (owner, 2026-12-14; desk layout round 3): Show file is a view of its own, in the lists of the Layout options. In Outputs the operator types a path in "Save as…", then Show file does not show, shows again, moves, and changes places with Outputs. It keeps the path while it does not show.
// WHY-PANE (owner, 2026-12-14; desk layout round 3): Why is a view of its own, in the lists of the Layout options. The layout Patch has Patch at 1, 1, 8, 8 and Why at 9, 1, 4, 8, and Patch has no button Why.
// The operator presses 1/14 of the Mover on the universe grid: Why names Cue stack 2 on the button in column 2, row 1. Then Why does not show, shows again, moves, and changes places with Patch. It keeps its channel while it does not show.
test("with Arrange on, Hide view takes the selected view out of the layout and the view keeps its state; a press on a free cell lists the views that do not show and shows one in the free region; View in this region puts a view in the region of the selected view; a press on a free cell moves the selected view; the desk refuses a view that covers another view or goes past the edge, and Lock refuses each change; the output continues", { tag: ["@ARRANGE-VIEWS", "@ARRANGE-READ", "@SHOW-FILE-PANE", "@WHY-PANE", "@VIEW-HEAD", "@ARRANGE-COVER", "@PROGRAMMER-LAYOUT"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const output = (why: string) => afterEngine(() => levels(ENGINE), { message: why });

    // Debug mode of the output on: the DMX values show the Mover at rest.
    await showLayout(page, "Outputs");
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    await output("The Mover is at rest").toEqual(levelsOf(0));

    // The operator records Cue stack 1 with the Mover at full and Cue stack 2 with the Mover at 50%, and stops Cue stack 1. Cue stack 2 plays: the Mover is at 128.
    const programmer = programmerOf(page);
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    const execute = VIEWS.Execute(page);
    const running = VIEWS.Running(page);
    const stackButton = (name: string) => execute.getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });
    const itemOf = (name: string) => running.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    for (const { percent, level, name } of [{ percent: 100, level: FULL, name: "Cue stack 1" }, { percent: 50, level: HALF, name: "Cue stack 2" }]) {
      await showLayout(page, "Programmer");
      if ((await mover.getAttribute("aria-pressed")) !== "true") await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      await faderTo(intensity, percent);
      await afterEngine(() => levels(ENGINE), { message: `The Mover at ${percent}% in the programmer` }).toEqual(levelsOf(level));
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(mover).toHaveAttribute("aria-pressed", "false");
      await showLayout(page, "Show");
      await expect(stackButton(name), `${name} starts`).toHaveAttribute("aria-pressed", "true");
    }
    await itemOf("Cue stack 1").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await output("Cue stack 2 plays the Mover at 50%").toEqual(levelsOf(HALF));

    // Arrange on in Show. The region at the right edge shows the Layout options, and the shared check reads the layout after each step.
    await toggle(arrangeOf(page), true);
    let current: Regions = REGIONS.Show;
    await expectShown(page, current, "Show with Arrange on");
    /** The level of the Mover that the cue stacks that play give. */
    let playing = HALF;

    const select = async (view: DataView) => {
      if ((await coverOf(page, view).getAttribute("aria-pressed")) !== "true") await coverOf(page, view).click();
    };
    /** No view is selected. A press on the cover of the selected view keeps it selected, so the operator turns Arrange off and on. */
    const deselect = async () => {
      if ((await page.locator('button[aria-label^="Arrange: "][aria-pressed="true"]').count()) === 0) return;
      await toggle(arrangeOf(page), false);
      await toggle(arrangeOf(page), true);
    };
    /** The regions, the covers, the views that do not show, and the output are as they must be after a change, or after a refusal. */
    const expectLayout = async (regions: Regions, where: string) => {
      await expectShown(page, regions, where);
      await expectCovers(page, Object.keys(regions) as DataView[], where);
      await expectCoverTexts(page, regions, where);
      for (const view of DATA_VIEWS) if (!(view in regions)) await expectHidden(page, view, where);
      await output(`The output continues: ${where}`).toEqual(levelsOf(playing));
    };
    const arrange = async ({ change, why, ...result }: Arranged) => {
      const where = `${JSON.stringify(change)}: ${why}`;
      const shown = Object.keys(current) as DataView[];
      if ("hide" in change) {
        await select(change.hide);
        await expectSelected(page, change.hide, shown, where);
        expect(await hideOf(page).count(), `Hide view is in the Layout options of the selected view: ${where}`).toBe(1);
        await expectViewList(page, where);
        await hideOf(page).click();
      } else if ("show" in change) {
        await deselect();
        await expectSelected(page, undefined, shown, where);
        expect(await hideOf(page).count(), `with no view selected, the Layout options have no Hide view: ${where}`).toBe(0);
        expect(await textOf(page, "View in this region").count(), `with no view selected, the Layout options have no list View in this region: ${where}`).toBe(0);
        await pressCell(page, change.at);
        await expectHiddenList(page, DATA_VIEWS.filter((view) => !shown.includes(view)), where);
        await viewButton(page, change.show).click();
      } else if ("put" in change) {
        await select(change.inRegionOf);
        await expectViewList(page, where);
        await viewButton(page, change.put).click();
      } else {
        await select(change.move);
        await expectSelected(page, change.move, shown, where);
        await pressCell(page, change.to);
      }
      if ("refusal" in result) {
        await expectRefusal(page, result.refusal, where);
        for (const other of REFUSALS.filter((text) => text !== result.refusal)) await expect(page.getByRole("alert").filter({ hasText: other }), `the refusal "${other}" is not on the screen: ${where}`).toHaveCount(0);
      } else {
        for (const text of REFUSALS) await expect(page.getByRole("alert").filter({ hasText: text }), `no refusal shows after a change that works: ${where}`).toHaveCount(0);
        current = result.regions;
      }
      await expectLayout(current, where);
    };

    // Hide view, the free cell, the free region, and View in this region. Cue stack 2 plays all the time: the output does not change.
    for (const row of HIDE_AND_SHOW) await arrange(row);
    // Running keeps its list of the cue stacks that play, also while it does not show.
    await expect(itemOf("Cue stack 2"), "Running shows the cue stack that plays").toHaveCount(1);

    // Lock while Arrange is on: the list of the views that do not show shows, and each change is refused with the same text. No region changes, and no view shows or hides.
    await deselect();
    await toggle(lockOf(page), true);
    await expect(arrangeOf(page), "Lock does not turn Arrange off").toHaveAttribute("aria-pressed", "true");
    for (const { what, select: view, act } of LOCKED_CHANGES) {
      if (view) await select(view);
      await act(page);
      await expectRefusal(page, LAYOUT_LOCKED, `${what} while Lock is on`);
      await expectLayout(current, `${what} while Lock is on`);
    }
    await toggle(lockOf(page), false);

    // Lock off: the same changes work, and a refusal of the desk shows its own text. A move into a free region that has cells of the old region of the view works.
    for (const row of MOVES_AND_REFUSALS) await arrange(row);

    // Execute does not show and a cue stack plays: a tap on the pad of a MIDI controller starts Cue stack 1. Running lists it, and the Mover is at full.
    await arrange(EXECUTE_OUT);
    await tapPad(ENGINE, "Cue stack 1");
    await expect(running.getByRole("listitem"), "Running stays live while Execute does not show").toHaveCount(2);
    playing = FULL;
    await output("Cue stack 1 plays the Mover at full while Execute does not show").toEqual(levelsOf(FULL));
    // Execute shows again: its buttons are live and show the cue stacks that play.
    await arrange(EXECUTE_BACK);
    await expect(stackButton("Cue stack 1"), "Execute shows Cue stack 1 as it plays").toHaveAttribute("aria-pressed", "true");
    await expect(stackButton("Cue stack 2"), "Execute shows Cue stack 2 as it plays").toHaveAttribute("aria-pressed", "true");
    await tapPad(ENGINE, "Cue stack 1");
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    playing = HALF;
    await output("Cue stack 1 stops: Cue stack 2 plays the Mover at 50%").toEqual(levelsOf(HALF));

    // Running does not show and shows again: it lists the cue stack that plays.
    await arrange(RUNNING_OUT_AND_BACK[0]);
    await arrange(RUNNING_OUT_AND_BACK[1]);
    await expect(itemOf("Cue stack 2"), "Running shows the cue stack that plays after it shows again").toHaveCount(1);

    // Arrange off: the covers go, and the layout keeps the regions. The button of Cue stack 1 in Execute starts it and stops it.
    await toggle(arrangeOf(page), false);
    expect(await coversOf(page).count(), "Arrange off takes the covers away").toBe(0);
    await expectShown(page, current, "Show after Arrange off");
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await output("With Arrange off, the button of Cue stack 1 starts it").toEqual(levelsOf(FULL));
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    await output("With Arrange off, the button of Cue stack 1 stops it").toEqual(levelsOf(HALF));

    // The state of a view that does not show. In the layout Programmer, the operator types a group name and does not store it. Then no view shows, Outputs shows, and Programmer comes back.
    await showLayout(page, "Programmer");
    const groupName = programmer.getByLabel("Group name", { exact: true });
    await groupName.fill("Gig movers");
    await toggle(arrangeOf(page), true);
    current = REGIONS.Programmer;
    await expectShown(page, current, "Programmer with Arrange on");
    for (const row of PROGRAMMER_ROWS.slice(0, 4)) await arrange(row);
    await expect(line.getByTestId(`debug-${OUTPUT}`), "Outputs keeps Debug on while it does not show").toHaveCount(1);
    await arrange(PROGRAMMER_ROWS[4]);
    await expect(groupName, "Programmer keeps the group name that the operator typed while it does not show").toHaveValue("Gig movers");
    await toggle(arrangeOf(page), false);
    await expectShown(page, current, "Programmer after Arrange off");
    await output("The output is the same after Arrange").toEqual(levelsOf(HALF));

    // SHOW-FILE-PANE: in Outputs, Show file has the 3 rows below Outputs. The operator opens "Save as…" and types a path, and does not save it.
    await showLayout(page, "Outputs");
    current = REGIONS.Outputs;
    await expectShown(page, current, "Outputs with Show file in its region");
    const showFile = VIEWS["Show file"](page);
    await showFile.getByRole("button", { name: "Save as…", exact: true }).click();
    const typed = showFile.getByRole("textbox", { name: "New file on the engine" });
    await typed.fill(TYPED_PATH);
    await expect(typed).toHaveValue(TYPED_PATH);
    await toggle(arrangeOf(page), true);
    await expectShown(page, current, "Outputs with Arrange on");
    await expectCovers(page, Object.keys(current) as DataView[], "Outputs with Arrange on");
    await expectCoverTexts(page, current, "Outputs with Arrange on");
    for (const row of OUTPUTS_ROWS) await arrange(row);
    await expect(typed, "Show file keeps the path that the operator typed while it does not show").toHaveValue(TYPED_PATH);
    await expect(line.getByTestId(`debug-${OUTPUT}`), "Outputs keeps Debug on while Show file moves").toHaveCount(1);
    await toggle(arrangeOf(page), false);
    await expectShown(page, current, "Outputs after Arrange off");
    await expect(typed, "Show file keeps the path after Arrange off").toHaveValue(TYPED_PATH);
    await output("The output is the same after Arrange in Outputs").toEqual(levelsOf(HALF));

    // WHY-PANE: in Patch, Why has the 4 columns right of Patch and asks for a channel. The Patch has no button Why. A press on 1/14 of the Mover gives the lines of Why: Cue stack 2 on the button in column 2, row 1.
    await showLayout(page, "Patch");
    current = REGIONS.Patch;
    await expectShown(page, current, "Patch with Why in its region");
    expect(await VIEWS.Patch(page).getByRole("button", { name: "Why", exact: true }).count(), "Patch has no button Why: Why is a view of its own").toBe(0);
    await expect(VIEWS.Why(page), "Why asks for a channel before the first press").toContainText(NO_CHANNEL);
    await channelOf(page, "1/14").click();
    await expect(channelOf(page, "1/14")).toHaveAttribute("aria-selected", "true");
    await expectWhy(page, WHY_CUE_STACK_2, "after a press on 1/14 in Patch");
    await output("A press on a channel of Patch changes no value").toEqual(levelsOf(HALF));
    await toggle(arrangeOf(page), true);
    await expectShown(page, current, "Patch with Arrange on");
    await expectCovers(page, ["Patch", "Why"], "Patch with Arrange on");
    await expectCoverTexts(page, current, "Patch with Arrange on");
    for (const row of PATCH_ROWS) await arrange(row);
    await toggle(arrangeOf(page), false);
    await expectShown(page, current, "Patch after Arrange off");
    await expect(channelOf(page, "1/14"), "Patch keeps the selected channel while Why does not show").toHaveAttribute("aria-selected", "true");
    await expectWhy(page, WHY_CUE_STACK_2, "after Why did not show and shows again: it keeps its channel");
    await output("The output is the same after Arrange in Patch").toEqual(levelsOf(HALF));
  } finally {
    udp.close();
  }
});

const GRID_COLUMNS = "A layout has 6 to 16 columns.";
const GRID_ROWS = "A layout has 4 to 12 rows.";
const LAST_COLUMN = "A view is in the last column. Move it or hide it first.";
const LAST_ROW = "A view is in the last row. Move it or hide it first.";
const GRID_REFUSALS = [LAYOUT_LOCKED, GRID_COLUMNS, GRID_ROWS, LAST_COLUMN, LAST_ROW];

/** "Columns" and "Rows" of the layout that shows: one control for each step of 1 cell, named for the layout (A 85). */
const gridStepOf = (page: Page, step: Step, axis: Axis) => edgeOf(page).getByRole("button", { name: `${step} ${axis} of the layout`, exact: true });

/** The cells that no view of `regions` covers in the grid `size` are the free cells on the screen, and no other cell is. A new column or row has free cells only. */
async function expectFree(page: Page, size: Grid, regions: Regions, where: string) {
  const free: string[] = [];
  for (let row = 1; row <= size.rows; row += 1) {
    for (let column = 1; column <= size.columns; column += 1) {
      if (!Object.values(regions).some((at) => covers(at, [column, row, 1, 1]))) free.push(`Free cell at column ${column}, row ${row}`);
    }
  }
  const shown = await page.locator('button[aria-label^="Free cell at column"]').evaluateAll((cells) => cells.map((cell) => cell.getAttribute("aria-label") ?? ""));
  expect(shown.sort(), `the free cells are the cells that no view covers, in ${size.columns} columns and ${size.rows} rows in ${where}`).toEqual(free.sort());
}

/**
 * One press of the operator with Arrange on, and the layout after it. `of` is "the layout" for a step of the grid, or a view for a step of its size: the operator presses its cover first.
 * A step of the layout may have `select`: a view that is selected while the operator presses it. `move` and `hide` are the changes that free the last column or row.
 * `regions` and `grid` are all the layout after the press: the rules are the functions of `theorylab/src/round3/layouts.js`. A refusal changes nothing.
 */
type GridRow = { grid: Grid; regions: Regions; why: string; refusal?: string } & (
  | { of: "the layout" | DataView; step: Step; axis: Axis; times: number; select?: DataView }
  | { move: DataView; to: Cell }
  | { hide: DataView }
);

const g = (columns: number, rows: number): Grid => ({ columns, rows });
const MOVED: Regions = { Execute: [1, 1, 6, 8], Visualizer: [7, 1, 3, 3], Running: [7, 4, 3, 5] };
const EXECUTE_LEFT: Regions = { Execute: [1, 1, 6, 8] };
const EXECUTE_SMALL: Regions = { Execute: [1, 1, 6, 4] };

/** From Show with Arrange on and no view selected. A new column or row is free: the 3 views keep their regions. */
const GRID_FIRST: GridRow[] = [
  { of: "the layout", step: "More", axis: "columns", times: 2, grid: g(14, 8), regions: REGIONS.Show, why: "2 new columns at the right are free." },
  { of: "the layout", step: "More", axis: "rows", times: 2, grid: g(14, 10), regions: REGIONS.Show, why: "2 new rows at the bottom are free." },
];

/** The same steps with Lock off, 1 press each. Each one works at 14 columns and 10 rows, so the refusal of Lock before was the refusal of Lock and not of a limit. */
const GRID_EACH: GridRow[] = [
  { of: "the layout", step: "More", axis: "columns", times: 1, grid: g(15, 10), regions: REGIONS.Show, why: "More columns works with Lock off." },
  { of: "the layout", step: "Fewer", axis: "columns", times: 1, grid: g(14, 10), regions: REGIONS.Show, why: "Fewer columns works: column 15 is free." },
  { of: "the layout", step: "More", axis: "rows", times: 1, grid: g(14, 11), regions: REGIONS.Show, why: "More rows works with Lock off." },
  { of: "the layout", step: "Fewer", axis: "rows", times: 1, grid: g(14, 10), regions: REGIONS.Show, why: "Fewer rows works: row 11 is free." },
];

/** Up to the limits, with Visualizer selected: the options show the steps of the view and the steps of the layout, and the refusal is on the screen. */
const GRID_UP: GridRow[] = [
  { of: "the layout", select: "Visualizer", step: "More", axis: "columns", times: 2, grid: g(16, 10), regions: REGIONS.Show, why: "16 columns is the most." },
  { of: "the layout", select: "Visualizer", step: "More", axis: "columns", times: 1, grid: g(16, 10), regions: REGIONS.Show, refusal: GRID_COLUMNS, why: "A layout has 16 columns at most." },
  { of: "the layout", select: "Visualizer", step: "More", axis: "rows", times: 2, grid: g(16, 12), regions: REGIONS.Show, why: "12 rows is the most." },
  { of: "the layout", select: "Visualizer", step: "More", axis: "rows", times: 1, grid: g(16, 12), regions: REGIONS.Show, refusal: GRID_ROWS, why: "A layout has 12 rows at most." },
];

/** Back down: the free rows and columns go. A step that cuts a view is refused with its own text, and the view stays. */
const GRID_DOWN: GridRow[] = [
  { of: "the layout", step: "Fewer", axis: "rows", times: 4, grid: g(16, 8), regions: REGIONS.Show, why: "Rows 9 to 12 are free, so they go." },
  { of: "the layout", step: "Fewer", axis: "rows", times: 1, grid: g(16, 8), regions: REGIONS.Show, refusal: LAST_ROW, why: "Running is in row 8: a step to 7 rows cuts it." },
  { of: "the layout", step: "Fewer", axis: "columns", times: 4, grid: g(12, 8), regions: REGIONS.Show, why: "Columns 13 to 16 are free, so they go." },
  { of: "the layout", step: "Fewer", axis: "columns", times: 1, grid: g(12, 8), regions: REGIONS.Show, refusal: LAST_COLUMN, why: "Visualizer and Running are in column 12: a step to 11 columns cuts them." },
];

/**
 * A view in the last column stays there when it gets smaller (the rule of the Lab), so the operator makes room: Execute gets smaller, then Visualizer and Running move to the free cells at its right.
 * Then the last columns are free, and the step that was refused works.
 */
const GRID_MAKE_ROOM: GridRow[] = [
  { of: "Execute", step: "Fewer", axis: "columns", times: 3, grid: g(12, 8), regions: { Execute: [1, 1, 6, 8], Visualizer: [10, 1, 3, 3], Running: [10, 4, 3, 5] }, why: "Execute gets smaller and leaves columns 7 to 9 free." },
  { move: "Visualizer", to: [7, 1], grid: g(12, 8), regions: { Execute: [1, 1, 6, 8], Visualizer: [7, 1, 3, 3], Running: [10, 4, 3, 5] }, why: "Visualizer moves to the free cells." },
  { move: "Running", to: [7, 4], grid: g(12, 8), regions: MOVED, why: "Running moves to the free cells. Columns 10 to 12 are free." },
  { of: "the layout", step: "Fewer", axis: "columns", times: 3, grid: g(9, 8), regions: MOVED, why: "The step works now: no view is in columns 10 to 12." },
  { of: "the layout", step: "Fewer", axis: "columns", times: 1, grid: g(9, 8), regions: MOVED, refusal: LAST_COLUMN, why: "Visualizer and Running are in column 9." },
];

/** Hide view takes the views out. Then the limits show: a layout has 6 columns and 4 rows at least, and a view in the last column or row does not change that refusal. */
const GRID_LEAST: GridRow[] = [
  { hide: "Visualizer", grid: g(9, 8), regions: { Execute: [1, 1, 6, 8], Running: [7, 4, 3, 5] }, why: "Hide view takes Visualizer out." },
  { hide: "Running", grid: g(9, 8), regions: EXECUTE_LEFT, why: "Hide view takes Running out." },
  { of: "the layout", step: "Fewer", axis: "columns", times: 3, grid: g(6, 8), regions: EXECUTE_LEFT, why: "6 columns is the least. Execute is in column 6." },
  { of: "the layout", step: "Fewer", axis: "columns", times: 1, grid: g(6, 8), regions: EXECUTE_LEFT, refusal: GRID_COLUMNS, why: "The limit has priority: Execute is in column 6, and the refusal is not the one of the last column." },
  { of: "Execute", step: "Fewer", axis: "rows", times: 4, grid: g(6, 8), regions: EXECUTE_SMALL, why: "Execute gets smaller to 4 rows." },
  { of: "the layout", step: "Fewer", axis: "rows", times: 4, grid: g(6, 4), regions: EXECUTE_SMALL, why: "4 rows is the least. Execute is in row 4." },
  { of: "the layout", step: "Fewer", axis: "rows", times: 1, grid: g(6, 4), regions: EXECUTE_SMALL, refusal: GRID_ROWS, why: "The limit has priority: Execute is in row 4, and the refusal is not the one of the last row." },
];

// LAYOUT-GRID (owner, 2026-12-14; desk layout round 3; the rules are the functions of `theorylab/src/round3/layouts.js`; the names of the controls are A 85).
// The Layout options have "Columns" and "Rows" of the layout that shows, 1 for each press: 6 to 16 columns and 4 to 12 rows. They show with no view selected and with a view selected.
// A new column or row is free. The desk refuses a step past a limit with "A layout has 6 to 16 columns." or "A layout has 4 to 12 rows.", and a step that cuts a view with "A view is in the last column. Move it or hide it first." or "A view is in the last row. Move it or hide it first."
// The limit has priority over the cut. While Lock is on, the desk refuses each step with "The layout is locked."
// The operator records Cue stack 1 (the Mover at full) and Cue stack 2 (the Mover at 50%), and stops Cue stack 1: the output has 128 on the two dimmer channels of the Mover, with Debug on in Outputs.
// In Show with Arrange on, the operator steps the grid up to 16 columns and 12 rows, back down, and to 6 columns and 4 rows. After each press the regions on the screen, the free cells, the covers and the output have the exact values.
// "+" adds a layout with the grid that shows (STORE-AGAIN): a new engine that opens a copy of the show file draws the stored layout on its grid, and a press on Execute there gives the Mover.
// SHOW-FILE-PANE (owner, 2026-12-14; desk layout round 3): in Outputs the operator makes Show file 6 columns narrower, moves it to the free cells at the right, and presses Store layout.
// The show file keeps the regions of Outputs, with the name Show file (A 103). A new engine that opens a copy of it shows the same regions in Outputs, and the Mover has the same DMX values.
// WHY-PANE (owner, 2026-12-14; desk layout round 3): the operator presses 1/14 of the Mover in Patch. In Stage, with Arrange on, Why takes the region of Running, and Store layout stores Stage in its place.
// Why in Stage is live: Cue stack 1 starts and Why names it, the Mover is at full; it stops and Why names Cue stack 2 again. A new engine that opens a copy of the show file shows Stage with Why in the same region, and Why asks for a channel again.
// A press on 1/14 in Patch gives the same lines in Stage, and the Mover has the same DMX values as in the first engine.
test("with Arrange on, the Layout options step the columns and rows of the layout that shows by 1 cell for each press, with free new columns and rows, the limits of 6 to 16 columns and 4 to 12 rows, the refusal of a step that cuts a view, and Lock; the output continues, and + keeps the grid in the show file", { tag: ["@LAYOUT-GRID", "@STORE-AGAIN", "@ARRANGE-READ", "@LAST-COLUMN-TEXT", "@SHOW-FILE-PANE", "@WHY-PANE", "@VIEW-HEAD", "@ARRANGE-COVER"] }, async ({ page, openShow }, testInfo) => {
  test.slow();
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    const written = testInfo.outputPath("grid.bossylights");
    copyFileSync(GARAGE, written);
    const ENGINE = await openShow(written);
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const output = (why: string, engine = ENGINE) => afterEngine(() => levels(engine), { message: why });

    // Debug mode of the output on: the DMX values show the Mover at rest.
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    const debugOn = async () => {
      await showLayout(page, "Outputs");
      await line.getByRole("button", { name: "Debug" }).click();
      await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    };
    await debugOn();
    await output("The Mover is at rest").toEqual(levelsOf(0));

    // The operator records Cue stack 1 with the Mover at full and Cue stack 2 with the Mover at 50%, and stops Cue stack 1. Cue stack 2 plays: the Mover is at 128.
    const programmer = programmerOf(page);
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    const execute = VIEWS.Execute(page);
    const running = VIEWS.Running(page);
    const stackButton = (name: string) => execute.getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });
    const itemOf = (name: string) => running.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
    for (const { percent, level, name } of [{ percent: 100, level: FULL, name: "Cue stack 1" }, { percent: 50, level: HALF, name: "Cue stack 2" }]) {
      await showLayout(page, "Programmer");
      if ((await mover.getAttribute("aria-pressed")) !== "true") await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      await faderTo(intensity, percent);
      await afterEngine(() => levels(ENGINE), { message: `The Mover at ${percent}% in the programmer` }).toEqual(levelsOf(level));
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(mover).toHaveAttribute("aria-pressed", "false");
      await showLayout(page, "Show");
      await expect(stackButton(name), `${name} starts`).toHaveAttribute("aria-pressed", "true");
    }
    await itemOf("Cue stack 1").getByRole("button", { name: "Stop", exact: true }).click();
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await output("Cue stack 2 plays the Mover at 50%").toEqual(levelsOf(HALF));

    // Arrange on in Show with no view selected: the Layout options have "Columns" and "Rows" of the layout, and the 4 steps. They have no step of a view.
    await toggle(arrangeOf(page), true);
    let size = g(COLUMNS, ROWS);
    let current: Regions = REGIONS.Show;
    await expectShown(page, current, "Show with Arrange on");
    await expectSelected(page, undefined, ["Execute", "Visualizer", "Running"], "after Arrange on");
    for (const word of ["Columns", "Rows"]) {
      expect(await textOf(page, word).count(), `the Layout options have ${word} of the layout with no view selected`).toBe(1);
      expect(await textOf(page, word).isVisible(), `the Layout options show ${word} of the layout with no view selected`).toBe(true);
    }
    for (const axis of ["columns", "rows"] as const) {
      for (const step of ["More", "Fewer"] as const) expect(await gridStepOf(page, step, axis).count(), `the Layout options have "${step} ${axis} of the layout" with no view selected`).toBe(1);
      expect(await stepOf(page, "More", axis, "Execute").count(), `the Layout options have no step of a view with no view selected`).toBe(0);
    }
    await expectFree(page, size, current, "Show with Arrange on");

    const select = async (view: DataView) => {
      if ((await coverOf(page, view).getAttribute("aria-pressed")) !== "true") await coverOf(page, view).click();
    };
    /** The regions, the free cells, the covers, the views that do not show, and the output are as they must be after a press, or after a refusal. */
    const expectLayout = async (regions: Regions, grid: Grid, where: string) => {
      await expectShown(page, regions, where, grid);
      await expectCovers(page, Object.keys(regions) as DataView[], where);
      await expectCoverTexts(page, regions, where);
      for (const view of DATA_VIEWS) if (!(view in regions)) await expectHidden(page, view, where);
      await expectFree(page, grid, regions, where);
      await output(`The output continues: ${where}`).toEqual(levelsOf(HALF));
    };
    const press = async (row: GridRow) => {
      const where = `${"of" in row ? `${row.step} ${row.axis} of ${row.of} ${row.times} times` : "move" in row ? `${row.move} to ${row.to}` : `Hide view of ${row.hide}`}: ${row.why}`;
      if ("hide" in row) {
        await select(row.hide);
        await hideOf(page).click();
      } else if ("move" in row) {
        await select(row.move);
        await pressCell(page, row.to, size);
      } else {
        if (row.of !== "the layout") await select(row.of);
        else if (row.select) await select(row.select);
        const button = row.of === "the layout" ? gridStepOf(page, row.step, row.axis) : stepOf(page, row.step, row.axis, row.of);
        if (row.of === "the layout" && row.select) expect(await stepOf(page, "More", row.axis, row.select).count(), `the Layout options have the steps of the selected view and the steps of the layout: ${where}`).toBe(1);
        for (let each = 0; each < row.times; each += 1) await button.click();
      }
      if (row.refusal) {
        await expectRefusal(page, row.refusal, where);
        for (const other of GRID_REFUSALS.filter((text) => text !== row.refusal)) await expect(page.getByRole("alert").filter({ hasText: other }), `the refusal "${other}" is not on the screen: ${where}`).toHaveCount(0);
      } else {
        for (const text of GRID_REFUSALS) await expect(page.getByRole("alert").filter({ hasText: text }), `no refusal shows after a press that works: ${where}`).toHaveCount(0);
        current = row.regions;
        size = row.grid;
      }
      await expectLayout(current, size, where);
    };

    // 2 columns and 2 rows more: the new cells are free, and no view changes its region.
    for (const row of GRID_FIRST) await press(row);

    // Lock while Arrange is on: each step of the layout is refused, and the grid and the free cells stay.
    await toggle(lockOf(page), true);
    await expect(arrangeOf(page), "Lock does not turn Arrange off").toHaveAttribute("aria-pressed", "true");
    for (const { step, axis } of LOCKED_STEPS) {
      await gridStepOf(page, step, axis).click();
      await expectRefusal(page, LAYOUT_LOCKED, `${step} ${axis} of the layout while Lock is on`);
      await expectLayout(current, size, `${step} ${axis} of the layout while Lock is on`);
    }
    await toggle(lockOf(page), false);
    for (const row of GRID_EACH) await press(row);

    // The limits at 16 columns and 12 rows, with a view selected.
    for (const row of GRID_UP) await press(row);

    // Each view stays live on the large grid: a tap on the pad of a MIDI controller starts Cue stack 1. Running lists it, its button in Execute is on, and the Mover is at full.
    await tapPad(ENGINE, "Cue stack 1");
    await expect(running.getByRole("listitem"), "Running stays live on the large grid").toHaveCount(2);
    await expect(stackButton("Cue stack 1"), "Execute stays live on the large grid").toHaveAttribute("aria-pressed", "true");
    await output("Cue stack 1 plays the Mover at full on the large grid").toEqual(levelsOf(FULL));
    await tapPad(ENGINE, "Cue stack 1");
    await expect(running.getByRole("listitem")).toHaveCount(1);
    await output("Cue stack 1 stops: Cue stack 2 plays the Mover at 50%").toEqual(levelsOf(HALF));

    // Down again, the refusals of a step that cuts a view, the views that make room, Hide view, and the least grid of 6 columns and 4 rows.
    for (const row of [...GRID_DOWN, ...GRID_MAKE_ROOM, ...GRID_LEAST]) await press(row);

    // Arrange off: the covers go, and the layout keeps the grid. Execute fills the 6 columns and 4 rows. A press on the button of Cue stack 1 starts it and stops it.
    await toggle(arrangeOf(page), false);
    expect(await coversOf(page).count(), "Arrange off takes the covers away").toBe(0);
    await expectShown(page, EXECUTE_SMALL, "Show with the grid that the operator set", g(6, 4));
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await output("With Arrange off, the button of Cue stack 1 starts it").toEqual(levelsOf(FULL));
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "false");
    await output("With Arrange off, the button of Cue stack 1 stops it").toEqual(levelsOf(HALF));

    // "+" adds a layout with the grid that shows: it has the next free number as its name. The show file keeps 6 columns, 4 rows and the region of Execute. A press on Show shows the layout as the show file holds it: its own grid.
    const small = String(FIRST_NUMBER);
    const buttonOf = (name: string) => barOf(page).getByRole("button", { name, exact: true });
    expect(await plusOf(page).count(), "the bar has the button +").toBe(1);
    await plusOf(page).click();
    await expectShown(page, EXECUTE_SMALL, `${small} after +`, g(6, 4));
    await afterFile(written, () => ownIn(written).map((entry) => entry.name), { message: "The show file keeps the stored layout" }).toEqual([small]);
    expect(dataIn(ownIn(written)[0]), "the show file keeps the grid and the region").toEqual({ name: small, columns: 6, rows: 4, regions: linesOf(regionsOf(EXECUTE_SMALL)) });
    await showLayout(page, "Show");
    await expectShown(page, REGIONS.Show, "Show after the stored layout");
    await buttonOf(small).click();
    await expectShown(page, EXECUTE_SMALL, small, g(6, 4));
    await output("+ and a press on a layout button change no value").toEqual(levelsOf(HALF));

    // SHOW-FILE-PANE: Outputs has Show file in the 3 rows below Outputs. With Arrange on, Show file gets 6 columns less and moves to the free cells at the right. Store layout stores Outputs in its place.
    await showLayout(page, "Outputs");
    await expectShown(page, REGIONS.Outputs, "Outputs before Arrange");
    await toggle(arrangeOf(page), true);
    expect(await coverOf(page, "Show file").count(), "Show file has a cover with Arrange on").toBe(1);
    await select("Show file");
    for (let press = 0; press < 6; press += 1) await stepOf(page, "Fewer", "columns", "Show file").click();
    await expectShown(page, OUTPUTS_NARROW, "Outputs with Show file in 6 columns");
    await pressCell(page, [7, 6]);
    await expectShown(page, OUTPUTS_MOVED, "Outputs with Show file moved to column 7");
    await expectCovers(page, ["Outputs", "Show file"], "Outputs with Show file moved");
    await expectCoverTexts(page, OUTPUTS_MOVED, "Outputs with Show file moved");
    await output("Arrange in Outputs changes no value").toEqual(levelsOf(HALF));
    await storeOf(page).click();
    await toggle(arrangeOf(page), false);
    await expectShown(page, OUTPUTS_MOVED, "Outputs after Store layout");
    await afterFile(written, () => entriesIn(written).filter((entry) => entry.name === "Outputs").map(dataIn), { message: "The show file keeps the regions of Outputs, with the name Show file" }).toEqual([dataOf("Outputs", OUTPUTS_MOVED)]);
    await afterFile(written, () => ownIn(written).map((entry) => entry.name), { message: "Store layout in Outputs adds no stored layout of the operator" }).toEqual([small]);
    await showLayout(page, "Programmer");
    await showLayout(page, "Outputs");
    await expectShown(page, OUTPUTS_MOVED, "Outputs as the show file holds it");
    await output("Store layout in Outputs changes no value").toEqual(levelsOf(HALF));

    // WHY-PANE: a press on 1/14 of the Mover in Patch gives the lines of Why there. With Arrange on in Stage, Why takes the region of Running and Running does not show. Store layout stores Stage in its place.
    await showLayout(page, "Patch");
    await expectShown(page, REGIONS.Patch, "Patch with Why in its region");
    await expect(VIEWS.Why(page), "Why asks for a channel before the first press").toContainText(NO_CHANNEL);
    await channelOf(page, "1/14").click();
    await expectWhy(page, WHY_CUE_STACK_2, "in Patch after a press on 1/14");
    await output("A press on a channel of Patch changes no value").toEqual(levelsOf(HALF));
    await showLayout(page, "Stage");
    await expectShown(page, REGIONS.Stage, "Stage before Arrange");
    await toggle(arrangeOf(page), true);
    await select("Running");
    await viewButton(page, "Why").click();
    await expectShown(page, STAGE_WHY, "Stage with Why in the region of Running");
    await expectCovers(page, Object.keys(STAGE_WHY) as DataView[], "Stage with Why in the region of Running");
    await expectCoverTexts(page, STAGE_WHY, "Stage with Why in the region of Running");
    await expectWhy(page, WHY_CUE_STACK_2, "in Stage: the channel that the press in Patch selected");
    await output("Arrange in Stage changes no value").toEqual(levelsOf(HALF));
    await storeOf(page).click();
    await toggle(arrangeOf(page), false);
    await expectShown(page, STAGE_WHY, "Stage after Store layout");
    await afterFile(written, () => entriesIn(written).filter((entry) => entry.name === "Stage").map(dataIn), { message: "The show file keeps the regions of Stage, with the name Why" }).toEqual([dataOf("Stage", STAGE_WHY)]);
    await afterFile(written, () => ownIn(written).map((entry) => entry.name), { message: "Store layout in Stage adds no stored layout of the operator" }).toEqual([small]);
    await showLayout(page, "Programmer");
    await showLayout(page, "Stage");
    await expectShown(page, STAGE_WHY, "Stage as the show file holds it");
    await expectWhy(page, WHY_CUE_STACK_2, "in Stage as the show file holds it");
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1"), "Execute in Stage starts Cue stack 1").toHaveAttribute("aria-pressed", "true");
    await output("Cue stack 1 plays the Mover at full").toEqual(levelsOf(FULL));
    await expectWhy(page, WHY_CUE_STACK_1, "in Stage while Cue stack 1 plays: Why follows the output");
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1"), "Execute in Stage stops Cue stack 1").toHaveAttribute("aria-pressed", "false");
    await output("Cue stack 2 plays the Mover at 50% again").toEqual(levelsOf(HALF));
    await expectWhy(page, WHY_CUE_STACK_2, "in Stage after Cue stack 1 stops: Why follows the output");

    // A new engine opens a copy of the show file, and the page has no browser storage. The layout button comes back with its grid, and a press on Execute there gives the Mover.
    const copy = testInfo.outputPath("grid-again.bossylights");
    copyFileSync(written, copy);
    const AGAIN = await openShow(copy);
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect((await query(AGAIN)).show, "the copy of the show file opens").toBe("Kept");
    await expect(layoutButtonsOf(page), "the layout buttons come back in their order").toHaveText([...BAR, small]);
    await debugOn();
    await output("The Mover is at rest in the new engine", AGAIN).toEqual(levelsOf(0));
    await buttonOf(small).click();
    await expectShown(page, EXECUTE_SMALL, `${small} after the show file opens again`, g(6, 4));
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await output("Execute in the stored grid starts Cue stack 1: the Mover is at full", AGAIN).toEqual(levelsOf(FULL));
    await stackButton("Cue stack 1").click();
    await output("Execute in the stored grid stops Cue stack 1: the Mover is at rest", AGAIN).toEqual(levelsOf(0));
    await showLayout(page, "Show");
    await expectShown(page, REGIONS.Show, "Show after the show file opens again");

    // SHOW-FILE-PANE: Outputs shows Outputs and Show file in the stored regions, and the Mover has the same DMX values as in the first engine: Cue stack 2 plays it at 50%.
    await showLayout(page, "Outputs");
    await expectShown(page, OUTPUTS_MOVED, "Outputs after the show file opens again");
    await output("The Mover is at rest in Outputs of the new engine", AGAIN).toEqual(levelsOf(0));
    // ARRANGE-COVER: the covers of the stored regions show the same names and sizes in the new engine, and Arrange changes no value.
    await toggle(arrangeOf(page), true);
    await expectCovers(page, Object.keys(OUTPUTS_MOVED) as DataView[], "Outputs after the show file opens again");
    await expectCoverTexts(page, OUTPUTS_MOVED, "Outputs after the show file opens again");
    await output("Arrange in Outputs of the new engine changes no value", AGAIN).toEqual(levelsOf(0));
    await toggle(arrangeOf(page), false);
    await showLayout(page, "Show");
    await stackButton("Cue stack 2").click();
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");
    await output("Cue stack 2 plays the Mover at 50% in the new engine, as in the first engine", AGAIN).toEqual(levelsOf(HALF));

    // WHY-PANE: Stage shows Execute and Why in the stored regions. Why asks for a channel in the new engine. A press on 1/14 in Patch gives the same lines in Stage, and the Mover has the same DMX values as in the first engine.
    await showLayout(page, "Stage");
    await expectShown(page, STAGE_WHY, "Stage after the show file opens again");
    await toggle(arrangeOf(page), true);
    await expectCovers(page, Object.keys(STAGE_WHY) as DataView[], "Stage after the show file opens again");
    await expectCoverTexts(page, STAGE_WHY, "Stage after the show file opens again");
    await output("Arrange in Stage of the new engine changes no value: Cue stack 2 plays the Mover at 50%", AGAIN).toEqual(levelsOf(HALF));
    await toggle(arrangeOf(page), false);
    await expect(VIEWS.Why(page), "Why asks for a channel in the new engine").toContainText(NO_CHANNEL);
    await showLayout(page, "Patch");
    await expectShown(page, REGIONS.Patch, "Patch after the show file opens again");
    await channelOf(page, "1/14").click();
    await expectWhy(page, WHY_CUE_STACK_2, "in Patch of the new engine");
    await showLayout(page, "Stage");
    await expectWhy(page, WHY_CUE_STACK_2, "in Stage of the new engine");
    await output("Why in Stage of the new engine: Cue stack 2 plays the Mover at 50%, as in the first engine", AGAIN).toEqual(levelsOf(HALF));
    await stackButton("Cue stack 1").click();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await output("Cue stack 1 plays the Mover at full in the new engine", AGAIN).toEqual(levelsOf(FULL));
    await expectWhy(page, WHY_CUE_STACK_1, "in Stage of the new engine while Cue stack 1 plays");
  } finally {
    udp.close();
  }
});

/** Outputs after "Fewer columns of Show file" 6 times: Show file is at the left edge of the desk, so it stays there and column 7 to 12 are free. */
const OUTPUTS_NARROW: Regions = { Outputs: [1, 1, 12, 5], "Show file": [1, 6, 6, 3] };
/** OUTPUTS_NARROW after a press on the free cell at column 7, row 6: Show file moves there. */
const OUTPUTS_MOVED: Regions = { Outputs: [1, 1, 12, 5], "Show file": [7, 6, 6, 3] };
/** Stage after "View in this region" of Running with Why: Why does not show, so it takes the region of Running, and Running does not show then. */
const STAGE_WHY: Regions = { Visualizer: [1, 1, 9, 4, "3D"], Execute: [1, 5, 9, 4], Why: [10, 1, 3, 8] };

/** The regions that the test of STORE-AGAIN gives to the layouts: the first press of the operator on a control of the Layout options (the rules are `sizeView` of `ui/src/layouts.ts`). */
const SHOW_STRIP: Regions = SIZES_SHOW[0].regions;
/** SHOW_STRIP after "Fewer columns of Execute": Execute gives up 1 column, and the free column stays free. */
const SHOW_NARROW: Regions = { Execute: [1, 1, 8, 8], Visualizer: [10, 1, 3, 1], Running: [10, 4, 3, 5] };
/** SHOW_NARROW after "Fewer columns of Running": Running is at the right edge of the desk, so it stays there. */
const SHOW_RUNNING: Regions = { Execute: [1, 1, 8, 8], Visualizer: [10, 1, 3, 1], Running: [11, 4, 2, 5] };
/** Stage after "Fewer columns of Execute". */
const STAGE_NARROW: Regions = { ...REGIONS.Stage, Execute: [1, 5, 8, 4] };

const MOST_STORED = "The desk has at most 16 stored layouts.";
/** A name that is wide: with it the 23 layout buttons are wider than the window, so 1 line is too short for them. */
const LONG_NAME = "A layout of the operator with a long name";

/**
 * The layout buttons are one button for each name of `names`, in the group "Layouts" and in this order, each one whole and on the screen, and no one covers another one.
 * The button "+" is after the last layout button, and it covers no layout button. With `lines`, the buttons are on that many lines: a button is on a new line when it is lower than half its height under the line before.
 * Each control of the bar and of the line under it is on the screen, and the page does not scroll. This is a check of readability and not of pixels (owner, 2026-12-15).
 */
async function expectBar(page: Page, names: string[], lines: number | undefined, where: string) {
  const buttons = layoutButtonsOf(page);
  await expect(buttons, `the layout buttons in ${where} are in the group Layouts, one for each layout, in this order`).toHaveText(names);
  const group = await rectOf(barOf(page).getByRole("group", { name: "Layouts", exact: true }));
  const view = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const shown = await buttons.evaluateAll((all) => all.map((button) => { const at = button.getBoundingClientRect(); return { left: at.left, top: at.top, right: at.right, bottom: at.bottom, cut: button.scrollWidth > button.clientWidth + 1 }; }));
  expect(shown.filter((at) => at.cut).length, `each text of a layout button shows in full in ${where}`).toBe(0);
  for (const at of shown) {
    expect(at.left >= 0 && at.top >= 0 && at.right <= view.width && at.bottom <= view.height, `each layout button is inside the window in ${where}`).toBe(true);
    expect(at.left >= group.left - 1 && at.top >= group.top - 1 && at.right <= group.right + 1 && at.bottom <= group.bottom + 1, `each layout button is inside the group Layouts in ${where}`).toBe(true);
  }
  const plusAt = await rectOf(plusOf(page));
  expectApart([...shown.map((at, index) => [names[index], at] as [string, Rect]), ["+", plusAt] as [string, Rect]], `the layout buttons and the button + in ${where}`);
  let counted = 0;
  let line = Number.NEGATIVE_INFINITY;
  for (const at of shown) {
    if (at.top > line + (at.bottom - at.top) / 2) {
      counted += 1;
      line = at.top;
    }
  }
  expect(counted, `the layout buttons are on 2 lines at most in ${where}`).toBeLessThanOrEqual(2);
  if (lines !== undefined) expect(counted, `the layout buttons are on ${lines} line${lines === 1 ? "" : "s"} in ${where}`).toBe(lines);
  const last = await buttons.last().elementHandle();
  expect(await plusOf(page).evaluate((plus, before) => Boolean(before!.compareDocumentPosition(plus) & Node.DOCUMENT_POSITION_FOLLOWING), last), `the button + is after the last layout button in ${where}`).toBe(true);
  const bar = barOf(page);
  for (const control of [blackout(bar), bar.getByRole("button", { name: "Release", exact: true }), grandMaster(bar), arrangeOf(page), lockOf(page), storeOf(page), plusOf(page)]) await expect(control, `the controls of the bar and of the line under it are on the screen in ${where}`).toBeInViewport();
  expect(await scrolls(page), `the page does not scroll in ${where}`).toBe(false);
}

const EDGE_SIDES = ["borderTopStyle", "borderRightStyle", "borderBottomStyle", "borderLeftStyle"] as const;
/** The fill of the lit layout button: paper. The mark of a change that is not stored is pink (`--layer-manual`). Each is red, green, blue and alpha. */
const PAPER_FILL = [244, 239, 230, 255];
const PINK_MARK = [239, 62, 123, 255];

/** The background of `element` as red, green, blue and alpha: the canvas reads each syntax that the page uses. */
const fillOf = (element: Locator) =>
  element.evaluate((node) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    canvas.fillStyle = getComputedStyle(node).backgroundColor;
    canvas.fillRect(0, 0, 1, 1);
    return Array.from(canvas.getImageData(0, 0, 1, 1).data);
  });

/**
 * LAYOUT-BUTTON-EDGE (owner, 2026-12-14; desk layout round 3): a stored layout that does not show has a dashed edge on each of its 4 sides. Each other layout button has a solid edge: the lit one, and each layout of the desk, also one that the operator stored in place.
 * A layout button is never off. The mark of a change that is not stored is pink on the lit layout button, and the lit layout button has the paper fill. The colours change with a transition, so the check waits for the end of each transition.
 * `names` are the layout buttons in their order, `lit` is the lit one.
 */
async function expectEdges(page: Page, names: string[], lit: string, changed: boolean, where: string) {
  const dashedOf = (name: string) => !(BAR as readonly string[]).includes(name) && name !== lit;
  const expected = names.map((name) => ({ edges: Array<string>(EDGE_SIDES.length).fill(dashedOf(name) ? "dashed" : "solid"), off: false }));
  await afterTransitions(
    page,
    () =>
      layoutButtonsOf(page).evaluateAll(
        (all, sides) => all.map((button) => ({ edges: sides.map((side) => getComputedStyle(button)[side]), off: button.matches(':disabled, [aria-disabled="true"]') })),
        [...EDGE_SIDES],
      ),
    { message: `a stored layout that does not show has a dashed edge on 4 sides, each other layout button has a solid edge, and no layout button is off in ${where}` },
  ).toEqual(expected);
  if (!changed) return;
  const button = barOf(page).getByRole("button", { name: lit, exact: true });
  await afterTransitions(page, () => fillOf(button), { message: `the lit layout button ${lit} has the paper fill in ${where}` }).toEqual(PAPER_FILL);
  await afterTransitions(page, () => fillOf(button.getByTestId("layout-changed")), { message: `the mark of a change that is not stored is pink on the lit layout button ${lit} in ${where}` }).toEqual(PINK_MARK);
}

/** The controls of the Layout options for the layout that shows (STORE-AGAIN, A 88). */
const renameOf = (page: Page) => edgeOf(page).getByLabel("Rename", { exact: true });
const resetOf = (page: Page) => edgeOf(page).getByRole("button", { name: "Reset layout", exact: true });
const removeOf = (page: Page) => edgeOf(page).getByRole("button", { name: "Remove layout", exact: true });
const armedOf = (page: Page, name: string) => edgeOf(page).getByRole("button", { name: `Press again to remove ${name}`, exact: true });
/** The button "Remove layout", before and after its first press. */
const removeAnyOf = (page: Page) => edgeOf(page).getByRole("button", { name: /^(Remove layout|Press again to remove )/ });

// STORE-AGAIN (owner, 2026-12-14; desk layout round 3; store, new, rename and reset, owner, 2026-12-14; A 86 to A 89, they replace A 72 and A 76).
// "Store layout" in the line under the bar stores the layout that shows in its place, for a layout of the desk and for a stored layout. The field "Layout name" is gone.
// "+" in the bar adds a layout from the layout that shows, with the next free number as its name, and shows it. The lit layout button has a mark while its layout has a change that is not stored.
// A press on a layout button shows the layout as the show file holds it. "Rename", "Reset layout" and "Remove layout" are in the Layout options: Rename and Remove layout are off for a layout of the desk, Reset layout is off for a stored layout.
// The layout buttons are in the group "Layouts", in 2 lines when 1 line is too short. While Lock is on, the desk refuses each of these changes with "The layout is locked."
// LAYOUT-BUTTON-EDGE (owner, 2026-12-14): in each step a stored layout that does not show has a dashed edge, each other layout button has a solid edge, and the mark of a change that is not stored is pink on the lit paper button, also after the show file opens again.
// The operator sets the Mover to full in Programmer: it stays at 255 in each step, and the output has the exact value after each press. A new engine that opens a copy of the show file has the same layouts, and the same DMX output.
// STORED-GREEN (owner, 2026-12-14; A 111): Green shows what the desk stored. In Show file, "Autosave on" is green, before and after the show file opens again. A press on Store layout that the desk accepts shows the green words "Stored the layout NAME." in the line under the bar: with Arrange on and off, with and with no change, for a layout of the desk and for a stored layout. A press that the desk refuses shows no green, and the next press on a layout button or the next change of the layout takes the words away.
test("Store layout stores the layout that shows in its place; + adds a layout with the next free number; the lit layout button has a mark while its layout has a change that is not stored; Rename, Reset layout and Remove layout work in the Layout options and are off where they cannot work; the layout buttons wrap to 2 lines; Lock refuses each change; the show file keeps them", { tag: ["@STORE-AGAIN", "@ARRANGE-READ", "@BAR-ROW", "@VIEW-HEAD", "@LAYOUT-BUTTON-EDGE", "@ARRANGE-COVER", "@TOOL-EDGE", "@STORED-GREEN"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  test.slow();
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    let engine = ENGINE;
    let file = show;
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

    // The field "Layout name" is gone. "Store layout" is in the line under the bar and not in the bar, and "+" is in the bar.
    const bar = barOf(page);
    const plus = plusOf(page);
    const storeLayout = storeOf(page);
    expect(await page.getByLabel("Layout name", { exact: true }).count(), "the field Layout name is gone").toBe(0);
    expect(await storeLayout.count(), "the line under the bar has the button Store layout").toBe(1);
    expect(await bar.getByRole("button", { name: "Store layout", exact: true }).count(), "the bar has no button Store layout").toBe(0);
    expect(await plus.count(), "the bar has the button +").toBe(1);

    const buttonOf = (name: string) => bar.getByRole("button", { name, exact: true });
    const pressLayout = async (name: string) => {
      await buttonOf(name).click();
      await expect(buttonOf(name), `${name} is the lit layout button`).toHaveAttribute("aria-pressed", "true");
    };
    const arrange = async (on: boolean) => {
      if ((await arrangeOf(page).getAttribute("aria-pressed")) !== String(on)) await toggle(arrangeOf(page), on);
    };
    const select = async (view: DataView) => {
      await arrange(true);
      if ((await coverOf(page, view).getAttribute("aria-pressed")) !== "true") await coverOf(page, view).click();
    };
    /** The operator presses the cover of `view`, then the control of the Layout options `times` times. */
    const change = async (view: DataView, step: Step, axis: Axis, times: number) => {
      await select(view);
      for (let press = 0; press < times; press += 1) await stepOf(page, step, axis, view).click();
    };

    // The layouts of the operator, in the order of their buttons, and the regions that each layout of the desk has now.
    const own: Array<{ name: string; regions: Regions }> = [];
    const names = () => [...BAR, ...own.map((each) => each.name)];
    const desk: Record<Layout, Regions> = { ...REGIONS };
    const dataOfOwn = () => own.map(({ name, regions }) => dataOf(name, regions));
    /** The level of the Mover that the output must have: full while the programmer holds it, 0 in a new engine. */
    let mover = 255;
    const output = (why: string) => afterEngine(() => levels(engine), { message: why }).toEqual(levelsOf(mover));
    /** STORED-GREEN: a press on Store layout that the desk accepts shows the green words "Stored the layout NAME." in the line under the bar. */
    const expectStored = async (name: string, where: string) => {
      await expect(toolsOf(page).getByText(`Stored the layout ${name}.`, { exact: true }), `Store layout says that it stored ${name} in the line under the bar: ${where}`).toBeVisible();
      await expectGreen(toolsOf(page), true, `the line under the bar after Store layout: ${where}`);
    };
    /** STORED-GREEN: the line under the bar has no confirmation of Store layout and no green pixel. */
    const expectNotStored = async (where: string) => {
      await expect(toolsOf(page).getByText(/^Stored the layout /), `the line under the bar has no confirmation of Store layout: ${where}`).toHaveCount(0);
      await expectGreen(toolsOf(page), false, `the line under the bar: ${where}`);
    };
    /**
     * The desk after a step: the layout button `lit` is the only lit one and its layout shows `regions`, and the layout buttons are those of `names()`.
     * The mark of a change that is not stored is on `lit` when `changed`, and on no layout button else. The mark has no text, so each button keeps its name.
     * The shared check reads the layout, with the region at the right edge while Arrange is on. The output continues.
     */
    const expectDesk = async (lit: string, regions: Regions, changed: boolean, where: string, lines?: number) => {
      await expectBar(page, names(), lines, where);
      for (const name of names()) await expect(buttonOf(name), `${name} is ${name === lit ? "" : "not "}the lit layout button in ${where}`).toHaveAttribute("aria-pressed", String(name === lit));
      await expect(changedOf(page), `the mark of a change that is not stored is ${changed ? "on the lit layout button" : "on no layout button"} in ${where}`).toHaveCount(changed ? 1 : 0);
      if (changed) await expect(buttonOf(lit).getByTestId("layout-changed"), `the mark is on ${lit} and shows in ${where}`).toBeVisible();
      await expectEdges(page, names(), lit, changed, where);
      await expectShown(page, regions, where);
      await output(`The output continues in ${where}`);
    };
    /** The engine and the show file keep the layouts of the operator in `own`, in their order. */
    const expectKept = async (where: string) => {
      expect(await ownOf(engine), `the engine keeps the layouts of the operator in order: ${where}`).toEqual(own.map((each) => each.name));
      await afterFile(file, () => ownIn(file).map(dataIn), { message: `the show file keeps the layouts of the operator in order: ${where}` }).toEqual(dataOfOwn());
    };

    // The debug mode of the output is on. The operator selects the Mover in Programmer and sets its intensity to full: the output has 255 on its two dimmer channels.
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    // STORED-GREEN: the Show file of the Outputs layout says "Autosave on" in green.
    const expectAutosave = async (where: string) => {
      await expect(VIEWS["Show file"](page).getByRole("status"), `the Show file says that autosave is on: ${where}`).toHaveText("Autosave on");
      await expectGreen(VIEWS["Show file"](page), true, `the Show file with "Autosave on": ${where}`);
    };
    const debugOn = async () => {
      await showLayout(page, "Outputs");
      await expectAutosave("the show file is open");
      await line.getByRole("button", { name: "Debug" }).click();
      await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    };
    const moverToFull = async () => {
      const programmer = programmerOf(page);
      await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
      await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
      mover = 255;
      await output("The Mover at full in the programmer");
    };
    await debugOn();
    mover = 0;
    await output("The Mover is at rest");
    await showLayout(page, "Programmer");
    await moverToFull();
    await showLayout(page, "Show");
    await expectDesk("Show", REGIONS.Show, false, "Show at the start", 1);
    await expectNotStored("Show at the start");

    // STORED-GREEN: Store layout works with Arrange off and with no change to store. It says so in green, and the output continues.
    await storeLayout.click();
    await expectStored("Show", "Arrange off, no change, Show");
    await expectDesk("Show", REGIONS.Show, false, "Show after Store layout with no change and Arrange off", 1);

    // A change of Show that is not stored: Visualizer has 1 row. The lit button of Show has the mark, and no other button has it.
    await arrange(true);
    await expectShown(page, REGIONS.Show, "Show with Arrange on");
    await change("Visualizer", "Fewer", "rows", 2);
    await expectDesk("Show", SHOW_STRIP, true, "Show with a change that is not stored");
    await arrange(false);
    await expectDesk("Show", SHOW_STRIP, true, "Show with a change that is not stored, Arrange off");

    // "+" adds a layout from the layout that shows, with its change. The new layout has the next free number as its name. It shows, and it has no mark: the show file holds it as it shows.
    const first = nextNumber(names());
    expect(first, "the first number is after the layouts of the desk").toBe(String(FIRST_NUMBER));
    await plus.click();
    own.push({ name: first, regions: SHOW_STRIP });
    await expectDesk(first, SHOW_STRIP, false, `${first}, added from Show with its change`, 1);
    await expectKept(`${first} added`);
    // The change of Show was not stored: a press on Show shows it as the show file holds it.
    await pressLayout("Show");
    await expectDesk("Show", REGIONS.Show, false, "Show after +: the change that was not stored is gone");
    // A stored layout that does not show keeps its dashed edge while the pointer is over its button.
    await buttonOf(first).hover();
    await expectEdges(page, names(), "Show", false, `the pointer over ${first}`);

    // Store layout stores the layout of the desk in its place: no new button, no new stored layout, and no value changes. A press on another layout and back shows the stored regions.
    await change("Visualizer", "Fewer", "rows", 2);
    await expectDesk("Show", SHOW_STRIP, true, "Show with a change that is not stored, before Store layout");
    await storeLayout.click();
    await expectStored("Show", "Arrange on, with a change, Show");
    desk.Show = SHOW_STRIP;
    await expectDesk("Show", SHOW_STRIP, false, "Show after Store layout: stored in its place");
    await expectKept("Store layout in Show adds no layout of the operator");
    // STORED-GREEN: the next press on a layout button takes the green words away.
    await pressLayout("Programmer");
    await expectNotStored("after a press on a layout button");
    await pressLayout("Show");
    await expectDesk("Show", SHOW_STRIP, false, "Show as the show file holds it");

    // The mark follows the stored layout. The default regions of Show differ from the stored regions, so they have the mark. The stored regions that the operator gives back have none.
    // A press on the lit layout button shows the layout as the show file holds it, so the change goes.
    await change("Visualizer", "More", "rows", 2);
    await expectDesk("Show", REGIONS.Show, true, "Show with the default regions, that differ from the stored regions");
    await change("Visualizer", "Fewer", "rows", 2);
    await expectDesk("Show", SHOW_STRIP, false, "Show with the stored regions again: no mark");
    await change("Visualizer", "More", "rows", 2);
    await expectDesk("Show", REGIONS.Show, true, "Show with a change that is not stored, again");
    await pressLayout("Show");
    await expectDesk("Show", SHOW_STRIP, false, "a press on the lit layout button: the change is gone");

    // Reset layout gives Show its default regions again, and stores them: the mark is not on, and a press on another layout and back shows the default regions.
    await arrange(true);
    expect(await resetOf(page).count(), "the Layout options have the button Reset layout").toBe(1);
    await expect(resetOf(page), "Reset layout works for a layout of the desk").not.toHaveAttribute("aria-disabled", "true");
    await resetOf(page).click();
    desk.Show = REGIONS.Show;
    await expectDesk("Show", REGIONS.Show, false, "Show after Reset layout: its default regions");
    await pressLayout("Programmer");
    await pressLayout("Show");
    await expectDesk("Show", REGIONS.Show, false, "Show as the show file holds it after Reset layout");

    // Reset layout is off for a stored layout: a press on it changes nothing.
    await pressLayout(first);
    await arrange(true);
    await expect(resetOf(page), `Reset layout is off for ${first}`).toHaveAttribute("aria-disabled", "true");
    await resetOf(page).click({ force: true });
    await expectDesk(first, SHOW_STRIP, false, `${first} after a press on Reset layout that is off`);

    // The operator stores a change of Stage in its place: it stays in the show file with its regions, as the stored layout of a desk. This layout keeps it until the end of the test.
    await pressLayout("Stage");
    await change("Execute", "Fewer", "columns", 1);
    await expectDesk("Stage", STAGE_NARROW, true, "Stage with a change that is not stored");
    await storeLayout.click();
    await expectStored("Stage", "Arrange on, with a change, Stage");
    desk.Stage = STAGE_NARROW;
    await expectDesk("Stage", STAGE_NARROW, false, "Stage after Store layout");
    await expectKept("Store layout in Stage adds no layout of the operator");
    // STORED-GREEN: the next change of the layout takes the green words away. The press on Show drops the change that is not stored.
    await change("Execute", "More", "columns", 1);
    await expectNotStored("after a change of Stage");
    await output("The output continues after a change of Stage");

    // Rename is off for a layout of the desk: Show keeps its name when the operator types a name.
    await pressLayout("Show");
    await arrange(true);
    expect(await renameOf(page).count(), "the Layout options have the field Rename").toBe(1);
    await expect(renameOf(page), "Rename is off for Show").toHaveAttribute("aria-disabled", "true");
    await renameOf(page).focus();
    await page.keyboard.type("Other");
    await page.keyboard.press("Enter");
    expect(await buttonOf("Other").count(), "Show has no new name").toBe(0);
    await expectDesk("Show", REGIONS.Show, false, "Show after a name in the field Rename that is off");

    // Rename changes the name of the stored layout that shows. The layout keeps its place in the bar, its regions and its show file entry.
    await pressLayout(first);
    await arrange(true);
    await expect(renameOf(page), `Rename works for ${first}`).not.toHaveAttribute("aria-disabled", "true");
    await renameOf(page).fill("Gig");
    await renameOf(page).press("Enter");
    own[0].name = "Gig";
    await expectDesk("Gig", SHOW_STRIP, false, `${first} renamed to Gig`);
    await expectKept("Rename");
    expect(await buttonOf(first).count(), `${first} has no button after Rename`).toBe(0);

    // The number is free again: "+" gives it to the next new layout, a copy of Gig. A name that another layout button has, also the name of a layout of the desk, is refused: the layout keeps its name.
    const again = nextNumber(names());
    expect(again, "Rename gave up the first number").toBe(first);
    await plus.click();
    own.push({ name: again, regions: SHOW_STRIP });
    await expectDesk(again, SHOW_STRIP, false, `${again}, added from Gig`);
    for (const refused of ["Gig", "Show"]) {
      await arrange(true);
      await renameOf(page).fill(refused);
      await renameOf(page).press("Enter");
      await expectDesk(again, SHOW_STRIP, false, `${again} keeps its name when Rename gets "${refused}"`);
    }
    await expectKept("Rename with a name that is refused");

    // Store layout stores a stored layout in its place: it keeps its place in the bar and in the show file.
    await pressLayout("Gig");
    await change("Execute", "Fewer", "columns", 1);
    await expectDesk("Gig", SHOW_NARROW, true, "Gig with a change that is not stored");
    await storeLayout.click();
    await expectStored("Gig", "Arrange on, with a change, a stored layout");
    own[0].regions = SHOW_NARROW;
    await expectDesk("Gig", SHOW_NARROW, false, "Gig after Store layout: stored in its place");
    await expectKept("Store layout in Gig");
    await pressLayout("Show");
    await pressLayout("Gig");
    await expectDesk("Gig", SHOW_NARROW, false, "Gig as the show file holds it");

    // Lock: the desk refuses Store layout, +, Rename and Remove layout in a stored layout with a change that is not stored, and Reset layout in a layout of the desk. It changes nothing.
    await change("Running", "Fewer", "columns", 1);
    await expectDesk("Gig", SHOW_RUNNING, true, "Gig with a change that is not stored, before Lock");
    await toggle(lockOf(page), true);
    await expect(arrangeOf(page), "Lock does not turn Arrange off").toHaveAttribute("aria-pressed", "true");
    const LOCKED: Array<{ what: string; act: () => Promise<void> }> = [
      { what: "Store layout", act: () => storeLayout.click() },
      { what: "+", act: () => plus.click() },
      {
        what: "Rename",
        act: async () => {
          await renameOf(page).fill("Locked name");
          await renameOf(page).press("Enter");
        },
      },
      {
        what: "Remove layout",
        act: async () => {
          await removeAnyOf(page).click();
          await removeAnyOf(page).click();
        },
      },
    ];
    for (const { what, act } of LOCKED) {
      await act();
      await expectRefusal(page, LAYOUT_LOCKED, `${what} while Lock is on`);
      await expectNotStored(`${what} while Lock is on: the desk refuses it`);
      await expectDesk("Gig", SHOW_RUNNING, true, `${what} while Lock is on`);
      await expectKept(`${what} while Lock is on`);
    }
    await toggle(lockOf(page), false);
    await pressLayout("Stage");
    await arrange(true);
    await toggle(lockOf(page), true);
    await resetOf(page).click();
    await expectRefusal(page, LAYOUT_LOCKED, "Reset layout while Lock is on");
    await expectDesk("Stage", STAGE_NARROW, false, "Reset layout while Lock is on");
    await toggle(lockOf(page), false);
    await pressLayout("Gig");
    await expectDesk("Gig", SHOW_NARROW, false, "Gig after a press on its button: the change that was not stored is gone");

    // The operator adds 14 more layouts with "+", each from another layout of the desk: Stage has its stored change, Show has its default regions. The stored layout of a desk does not use one of the 16 places.
    for (let at = 0; at < 14; at += 1) {
      const from = LAYOUTS[at % LAYOUTS.length];
      await pressLayout(from);
      const name = nextNumber(names());
      await plus.click();
      own.push({ name, regions: desk[from] });
      await expectDesk(name, desk[from], false, `${name}, added from ${from}`);
    }
    expect(own.length, "the operator has 16 stored layouts").toBe(16);
    // The last layout gets a long name with Rename. Its layout button is wider, so the 23 layout buttons are wider than the window: they are on 2 lines.
    await arrange(true);
    await renameOf(page).fill(LONG_NAME);
    await renameOf(page).press("Enter");
    own.at(-1)!.name = LONG_NAME;
    await expectDesk(LONG_NAME, own.at(-1)!.regions, false, "the layout with a long name", 2);
    // The 17th layout gets the refusal and no button.
    await arrange(false);
    // STORED-GREEN: Store layout with Arrange off, with no change and with a long name says so in green. The words wrap: each control of the line stays on the screen.
    await storeLayout.click();
    await expectStored(LONG_NAME, "Arrange off, no change, a long name");
    await expectDesk(own.at(-1)!.name, own.at(-1)!.regions, false, "16 stored layouts", 2);
    await pressLayout("Show");
    await plus.click();
    await expectRefusal(page, MOST_STORED, "the 17th layout");
    await expectNotStored("the 17th layout is refused");
    await expectDesk("Show", REGIONS.Show, false, "the 17th layout is refused", 2);
    await expectKept("16 stored layouts");
    await pressLayout("Stage");
    await expectDesk("Stage", STAGE_NARROW, false, "Stage keeps its stored change with 16 stored layouts", 2);

    // Remove layout removes the stored layout that shows at the second press, and then Show shows. The first press removes nothing and says "Press again to remove", with the name.
    const goneAt = 2;
    const gone = own[goneAt].name;
    expect(gone, "the first of the 14 layouts has the number after the number of the second layout").toBe(String(FIRST_NUMBER + 1));
    await pressLayout(gone);
    await arrange(true);
    // TOOL-EDGE (A 108): Arrange is on, so the edge of the desk is paper and the region has its paper edge. Remove layout is a red button, before and after its first press, and it does not turn Arrange off.
    await expectDeskEdge(page, "paper", `while Arrange is on in ${gone}`);
    await expectOptionsEdge(page, `while Arrange is on in ${gone}`);
    expect(await removeOf(page).count(), "the Layout options have the button Remove layout").toBe(1);
    await expect(removeOf(page), `Remove layout works for ${gone}`).not.toHaveAttribute("aria-disabled", "true");
    await expectRedButton(removeOf(page), `Remove layout in ${gone}`);
    await removeOf(page).click();
    await expect(armedOf(page, gone), `the first press on Remove layout asks to press again to remove ${gone}`).toBeVisible();
    await expectRedButton(armedOf(page, gone), `Remove layout after its first press in ${gone}`);
    await expectDesk(gone, own[goneAt].regions, false, `${gone} after the first press on Remove layout`, 2);
    await expectKept("the first press on Remove layout");
    // A press on another place takes the first press back, as at each button that asks again (UI-PARTS), so the next press asks again.
    for (const step of ["More", "Fewer"]) await edgeOf(page).getByRole("button", { name: `${step} rows of the layout`, exact: true }).click();
    await expect(removeOf(page), `a press on another place takes the first press on Remove layout of ${gone} back`).toBeVisible();
    await removeOf(page).click();
    await armedOf(page, gone).click();
    own.splice(goneAt, 1);
    await expectDesk("Show", REGIONS.Show, false, `Show shows after the second press on Remove layout removes ${gone}`, 2);
    expect(await buttonOf(gone).count(), `${gone} has no button after Remove layout`).toBe(0);
    await expectKept(`Remove layout of ${gone}`);
    await expect(arrangeOf(page), "Remove layout leaves Arrange on").toHaveAttribute("aria-pressed", "true");
    await expectDeskEdge(page, "paper", "while Arrange is on after Remove layout");

    // Remove layout is off for a layout of the desk: 2 presses change nothing.
    for (const layout of ["Show", "Stage"] as const) {
      await pressLayout(layout);
      await arrange(true);
      await expect(removeOf(page), `Remove layout is off for ${layout}`).toHaveAttribute("aria-disabled", "true");
      await removeAnyOf(page).click({ force: true });
      await removeAnyOf(page).click({ force: true });
      await expectDesk(layout, desk[layout], false, `${layout} after 2 presses on Remove layout that is off`, 2);
    }

    // The removed layout freed its place and its number: "+" adds the layout again with the same number, and the 17th layout gets the refusal.
    await pressLayout("Show");
    const back = nextNumber(names());
    expect(back, "the number of the removed layout is free").toBe(gone);
    await plus.click();
    own.push({ name: back, regions: REGIONS.Show });
    await expectDesk(back, REGIONS.Show, false, `${back} added after Remove layout`, 2);
    await expectKept("the free place after Remove layout");

    // The show file keeps the layouts of the operator in their order, and the stored changes of the layouts of the desk. A new engine opens a copy of it, and the page has no browser storage.
    await afterEngine(async () => (await query(engine)).show, { message: "The engine has saved the show file" }).toBe("Kept");
    await showLayout(page, "Outputs");
    // The cover of Arrange lies over the view, so the exact green of the Show file shows with Arrange off.
    await arrange(false);
    await expectAutosave("after the stored layouts, before the show file opens again");
    const copy = testInfo.outputPath("store-again.bossylights");
    copyFileSync(file, copy);
    engine = await openShow(copy);
    file = copy;
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect((await query(engine)).show).toBe("Kept");
    await debugOn();
    await expectNotStored("the show file opens again");
    mover = 0;
    await output("The new engine has the Mover at rest");
    expect(await ownOf(engine), "the new engine has the same layouts in the same order").toEqual(own.map((each) => each.name));

    // Each layout shows its regions: Show has its default regions again (Reset layout was stored), Stage has its stored change, and each layout of the operator has its regions. No layout has the mark.
    // ARRANGE-COVER: with Arrange on, the cover of each view shows its name and the size of its stored region, and Arrange changes no value.
    const expectStoredCovers = async (regions: Regions, where: string) => {
      await arrange(true);
      await expectCovers(page, Object.keys(regions) as DataView[], where);
      await expectCoverTexts(page, regions, where);
      await output(`Arrange changes no value in ${where}`);
      await arrange(false);
    };
    await pressLayout("Show");
    await expectDesk("Show", REGIONS.Show, false, "Show after the show file opens again", 2);
    await expectStoredCovers(REGIONS.Show, "Show after the show file opens again");
    await pressLayout("Stage");
    await expectDesk("Stage", STAGE_NARROW, false, "Stage after the show file opens again", 2);
    await expectStoredCovers(STAGE_NARROW, "Stage after the show file opens again");
    for (const { name, regions } of own) {
      await pressLayout(name);
      await expectDesk(name, regions, false, `${name} after the show file opens again`, 2);
      await expectStoredCovers(regions, `${name} after the show file opens again`);
    }

    // A layout of the operator works after the restart: the one that shows Programmer lets the operator select the Mover and set its intensity to full. The output has 255 on its two dimmer channels.
    const withProgrammer = own.find((each) => "Programmer" in each.regions)!;
    await pressLayout(withProgrammer.name);
    await moverToFull();
    await expectDesk(withProgrammer.name, withProgrammer.regions, false, `${withProgrammer.name} with the Mover at full`, 2);

    // BAR-ROW: with 23 layouts and a long layout name, Blackout, the Grand Master and Release work in the bar in each layout of the desk, and the output has the exact value after each press.
    expect(names().length, "the desk has 23 layouts").toBe(23);
    expect(names(), "one of the layouts has the long name").toContain(LONG_NAME);
    for (const { layout, control, act, mover: level, why } of BAR_ROWS) {
      await showLayout(page, layout);
      await act(bar);
      mover = level;
      await output(`${control} in ${layout} with 23 layouts and a long layout name: ${why}`);
    }
  } finally {
    udp.close();
  }
});

// STATE-DESIGN (owner, 2026-12-26): when another window removes or renames the layout that shows, Show shows, as after Remove layout here, and it stays when a layout gets the old name again. A layout with a change that is not stored stays.
test("Another window renames or removes the layout that shows: the layout Show shows with its lit button, on the screen and on the controller. It stays when a new layout gets the old name. This is also so for a layout that this window made with +, renamed or stored. A change that is not stored stays, and Store layout stores it again", { tag: ["@STATE-DESIGN"] }, async ({ page, engine }) => {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  /** Another client sends `command`: it is no press in this window. */
  const other = async (command: Command) => expect(await send(engine, command), JSON.stringify(command)).toBe("Accepted");
  const buttonOf = (name: string) => barOf(page).getByRole("button", { name, exact: true });
  const own: Regions = { Execute: [1, 1, COLUMNS, ROWS] };
  const store = () => other({ StoreLayout: { name: "8", columns: COLUMNS, rows: ROWS, regions: [{ view: "Execute", at: [1, 1, COLUMNS, ROWS] }] } });
  /** The layout `name` shows `regions`, its button is the only lit one, and the controller mirrors it. */
  const shows = async (name: string, regions: Regions, where: string) => {
    await expect(barOf(page).getByRole("group", { name: "Layouts", exact: true }).locator('[aria-pressed="true"]'), where).toHaveText([name]);
    await expectShown(page, regions, where);
    await afterEngine(async () => (await query(engine)).controller.layout, { message: `the controller mirrors the layout: ${where}` }).toBe(name);
  };
  /** The operator shows the layout 8 that another window stored. */
  const press = async () => {
    await store();
    await buttonOf("8").click();
    await shows("8", own, "a press on the button of a stored layout");
  };
  // The layout goes also when this window made it with "+" or gave it its name, and no press on its button came after that.
  for (const [by, makes, goes, comes] of [
    ["removes", press, { RemoveLayout: { name: "8" } }, store],
    ["renames", press, { RenameLayout: { from: "8", to: "Club" } }, () => other({ RenameLayout: { from: "Club", to: "8" } })],
    [
      "removes, after + in this window,",
      async () => {
        await other({ RemoveLayout: { name: "8" } });
        await buttonOf("Stage").click();
        await plusOf(page).click();
        await shows("8", REGIONS.Stage, "+ adds a layout");
      },
      { RemoveLayout: { name: "8" } },
      store,
    ],
    [
      "removes, after Rename in this window,",
      async () => {
        await press();
        await toggle(arrangeOf(page), true);
        await renameOf(page).fill("Gig");
        await renameOf(page).press("Enter");
        await toggle(arrangeOf(page), false);
        await shows("Gig", own, "Rename gives the layout a name");
      },
      { RemoveLayout: { name: "Gig" } },
      () => other({ StoreLayout: { name: "Gig", columns: COLUMNS, rows: ROWS, regions: [{ view: "Execute", at: [1, 1, COLUMNS, ROWS] }] } }),
    ],
  ] as const) {
    await makes();
    await other(goes);
    await shows("Show", REGIONS.Show, `another window ${by} the layout that shows`);
    await comes();
    await shows("Show", REGIONS.Show, `a layout has the name again after another window ${by} it`);
  }

  // A layout with a change that is not stored: the layout stays on the screen, and Store layout gives it its place again.
  await press();
  await toggle(arrangeOf(page), true);
  await coverOf(page, "Execute").click();
  await stepOf(page, "Fewer", "rows", "Execute").click();
  await toggle(arrangeOf(page), false);
  const changed: Regions = { Execute: [1, 1, COLUMNS, ROWS - 1] };
  await expectShown(page, changed, "a change that is not stored");
  await other({ RemoveLayout: { name: "8" } });
  await expectShown(page, changed, "the change stays when another window removes the layout");
  await storeOf(page).click();
  await shows("8", changed, "Store layout stores the change under its name");
  // The change is stored, so it is no change any more: the layout goes.
  await other({ RemoveLayout: { name: "8" } });
  await shows("Show", REGIONS.Show, "another window removes the layout after Store layout in this window");
});

// STORED-GREEN (owner, 2026-12-14; A 111): the Show file view says "Autosave on" in green, and only then. A trouble keeps its red words, and a desk with no connection to the engine does not know the state: no green and no red.
const BROKEN_SHOW = "The show file has an error at line 1, column 2. Changes are unsaved.";

/** The window reaches the engine through a pipe. `cut()` ends each connection and takes no new one, as a lost network does. */
async function pipeTo(engine: string) {
  const [host, port] = engine.split(":");
  const ends = new Set<Socket>();
  let cut = false;
  const server = createServer((window) => {
    if (cut) return window.destroy();
    const upstream = connect(Number(port), host);
    for (const end of [window, upstream]) {
      ends.add(end);
      end.on("error", () => end.destroy());
      end.on("close", () => ends.delete(end));
    }
    window.pipe(upstream);
    upstream.pipe(window);
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const lose = () => {
    cut = true;
    ends.forEach((end) => end.destroy());
  };
  return { address: `127.0.0.1:${(server.address() as AddressInfo).port}`, cut: lose, close: async () => { lose(); await new Promise((closed) => server.close(closed)); } };
}

/** One state of the Show file: the engine that the page opens, and the steps. A step has an action of the operator or of the world, then the words of the Show file and their colour, and the line at the bottom and the title of the window (SHOW-NAME). */
type ShowFileScene = { address: string; close: () => Promise<void>; steps: Array<{ act?: () => Promise<void>; text: string; colour: "green" | "red" | "none"; line: string; title: string }> };
type ShowFileWorld = { page: Page; engine: string; show: string; openShow: (show: string) => Promise<string>; outputPath: (name: string) => string };

const SHOW_FILE_STATES: Array<{ state: string; scene: (world: ShowFileWorld) => Promise<ShowFileScene> }> = [
  {
    // The engine cannot write the show file: the operator presses Store layout, and the Show file says that changes are unsaved. The operator then frees the file and presses Retry save.
    state: "changes that are unsaved, then Autosave on after Retry save",
    scene: async ({ page, engine, show }) => {
      const blocked = `${show}.saving`;
      return {
        address: engine,
        close: async () => rmSync(blocked, { recursive: true, force: true }),
        steps: [
          { text: "Autosave on", colour: "green", line: "garage, saved", title: "garage - Bossylights" },
          { act: async () => { mkdirSync(blocked); await storeOf(page).click(); }, text: "Changes are unsaved.", colour: "red", line: "garage, changes are unsaved", title: "garage - Bossylights" },
          { act: async () => { rmdirSync(blocked); await VIEWS["Show file"](page).getByRole("button", { name: "Retry save" }).click(); }, text: "Autosave on", colour: "green", line: "garage, saved", title: "garage - Bossylights" },
        ],
      };
    },
  },
  {
    state: "the error of a show file that is left alone",
    scene: async ({ openShow, outputPath }) => {
      const broken = outputPath("broken.bossylights");
      writeFileSync(broken, "{}");
      return { address: await openShow(broken), close: async () => {}, steps: [{ text: BROKEN_SHOW, colour: "red", line: "No show file, changes are unsaved", title: "Bossylights" }] };
    },
  },
  {
    state: "Save status unknown when the connection to the engine is lost",
    scene: async ({ page, engine }) => {
      const pipe = await pipeTo(engine);
      return {
        address: pipe.address,
        close: pipe.close,
        steps: [
          { text: "Autosave on", colour: "green", line: "garage, saved", title: "garage - Bossylights" },
          { act: async () => { pipe.cut(); await expect(page.getByTestId("status")).toHaveText("disconnected"); }, text: "Save status unknown", colour: "none", line: "garage", title: "garage - Bossylights" },
        ],
      };
    },
  },
];

for (const { state, scene } of SHOW_FILE_STATES) {
  test(`the Show file shows ${state}: only Autosave on is green`, { tag: ["@STORED-GREEN", "@DESK-STATUS", "@SHOW-NAME"] }, async ({ page, engine, show, openShow }, testInfo) => {
    const { address, steps, close } = await scene({ page, engine, show, openShow, outputPath: (name) => testInfo.outputPath(name) });
    try {
      await page.goto(`/?engine=ws://${address}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      await showLayout(page, "Outputs");
      const file = VIEWS["Show file"](page);
      for (const { act, text, colour, line, title } of steps) {
        await act?.();
        await expect(file.getByRole("status"), `the Show file says "${text}"`).toHaveText(text);
        await expectGreen(file, colour === "green", `the Show file with "${text}"`, colour === "green" ? undefined : colour === "red");
        const name = page.getByTestId("show-name");
        await expect(name).toHaveText(line);
        await expectGreen(name, false, `the line at the bottom with "${line}"`, colour === "red");
        await expect(page).toHaveTitle(title);
      }
    } finally {
      await close();
    }
  });
}

/** "Undo" is a button in the line under the bar. While no change can be taken back it is off, and it says "No change to undo" (LAYOUT-UNDO, A 91, A 92). */
const undoOf = (page: Page) => toolsOf(page).getByRole("button", { name: "Undo", exact: true });
const NO_CHANGE = "No change to undo";
/** The desk keeps the last 50 changes of the layouts while it is open. */
const MOST_UNDO = 50;

/**
 * Undo is in the line under the bar and not in the bar. It is on, or it is off with the text "No change to undo" and the same words as its description.
 * Each control of the line under the bar shows in full on the screen, and no one covers another one, in both states. This is a check of readability and not of pixels (owner, 2026-12-15).
 */
async function expectUndo(page: Page, on: boolean, where: string) {
  const undo = undoOf(page);
  expect(await undo.count(), `Undo is in the line under the bar in ${where}`).toBe(1);
  expect(await barOf(page).getByRole("button", { name: "Undo", exact: true }).count(), `Undo is not in the bar in ${where}`).toBe(0);
  const says = toolsOf(page).getByText(NO_CHANGE, { exact: true });
  if (on) {
    await expect(undo, `Undo is on in ${where}`).not.toHaveAttribute("aria-disabled", "true");
    await expect(says, `Undo does not say "${NO_CHANGE}" while it is on in ${where}`).toHaveCount(0);
  } else {
    await expect(undo, `Undo is off in ${where}`).toHaveAttribute("aria-disabled", "true");
    await expect(undo, `Undo says why it is off in ${where}`).toHaveAccessibleDescription(NO_CHANGE);
    await expect(says, `Undo shows "${NO_CHANGE}" in ${where}`).toBeVisible();
  }
  const names = ["Arrange", "Store layout", "Lock", "Undo"];
  const controls = [arrangeOf(page), storeOf(page), lockOf(page), undo];
  for (const [at, control] of controls.entries()) await expect(control, `${names[at]} is on the screen in ${where}`).toBeInViewport();
  expectApart(await Promise.all(controls.map(async (control, at): Promise<[string, Rect]> => [names[at], await rectOf(control)])), `the line under the bar in ${where}`);
  expect(await undo.evaluate((element) => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1), `the text of Undo shows in full in ${where}`).toBe(true);
  expect(await scrolls(page), `the page does not scroll in ${where}`).toBe(false);
}

/** One press of the operator with Arrange on: the cover of a view first, when the press needs a selected view (A 83, A 85). */
type UndoPress =
  | { size: DataView; step: Step; axis: Axis }
  | { grid: Step; axis: Axis }
  | { hide: DataView }
  | { show: DataView; at: Cell }
  | { put: DataView; inRegionOf: DataView }
  | { move: DataView; to: Cell };

/** A press, and the layout after it: its grid and its regions, or the refusal of the desk, or nothing when the press changes nothing. A refusal and a press that changes nothing are no change for Undo. */
type UndoRow = { press: UndoPress; why: string } & ({ grid: Grid; regions: Regions } | { refusal: string } | { nothing: true });

const FIRST_REGIONS: Regions = REGIONS.Show;
/** Visualizer with 2 rows: the first press of "Fewer rows of Visualizer" in Show. */
const VISUALIZER_TWO: Regions = { Execute: [1, 1, 9, 8], Visualizer: [10, 1, 3, 2], Running: [10, 4, 3, 5] };
/** Execute with 8 columns in Show, the other views as they are. */
const EXECUTE_EIGHT: Regions = { Execute: [1, 1, 8, 8], Visualizer: [10, 1, 3, 3], Running: [10, 4, 3, 5] };
/** Programmer with 5 rows in the layout Programmer, the other views as they are. */
const PROGRAMMER_FIVE: Regions = { ...REGIONS.Programmer, Programmer: [1, 1, 10, 5] };

const VISUALIZER_FEWER: UndoRow = { press: { size: "Visualizer", step: "Fewer", axis: "rows" }, grid: FIRST_GRID, regions: VISUALIZER_TWO, why: "Visualizer has 1 row less." };
const EXECUTE_FEWER: UndoRow = { press: { size: "Execute", step: "Fewer", axis: "columns" }, grid: FIRST_GRID, regions: EXECUTE_EIGHT, why: "Execute has 1 column less." };
const PROGRAMMER_FEWER: UndoRow = { press: { size: "Programmer", step: "Fewer", axis: "rows" }, grid: FIRST_GRID, regions: PROGRAMMER_FIVE, why: "Programmer has 1 row less." };
const MORE_COLUMNS: UndoRow = { press: { grid: "More", axis: "columns" }, grid: g(13, 8), regions: FIRST_REGIONS, why: "A new column at the right is free." };
const FEWER_COLUMNS: UndoRow = { press: { grid: "Fewer", axis: "columns" }, grid: FIRST_GRID, regions: FIRST_REGIONS, why: "The new column goes. The layout is the layout that the show file holds again." };

/** From Show with Arrange on: each kind of step of Arrange, 10 changes, with a refusal and a press that changes nothing between them. The rules are the functions of `ui/src/layouts.ts`. */
const UNDO_ROWS: UndoRow[] = [
  VISUALIZER_FEWER,
  { press: { size: "Visualizer", step: "Fewer", axis: "rows" }, grid: FIRST_GRID, regions: SHOW_STRIP, why: "Visualizer has 1 row." },
  { press: { put: "Visualizer", inRegionOf: "Visualizer" }, nothing: true, why: "The button of the selected view in View in this region changes nothing." },
  { press: { move: "Visualizer", to: [11, 3] }, refusal: PAST_EDGE, why: "Visualizer has 3 columns. From column 11 it goes past the right edge of the desk." },
  { press: { size: "Execute", step: "Fewer", axis: "columns" }, grid: FIRST_GRID, regions: SHOW_NARROW, why: "Execute has 1 column less. Column 9 is free." },
  { press: { grid: "More", axis: "columns" }, grid: g(13, 8), regions: SHOW_NARROW, why: "A new column at the right is free." },
  { press: { grid: "Fewer", axis: "columns" }, grid: FIRST_GRID, regions: SHOW_NARROW, why: "The new column goes." },
  { press: { hide: "Visualizer" }, grid: FIRST_GRID, regions: { Execute: [1, 1, 8, 8], Running: [10, 4, 3, 5] }, why: "Hide view takes Visualizer out." },
  { press: { show: "Visualizer", at: [10, 1] }, grid: FIRST_GRID, regions: { Execute: [1, 1, 8, 8], Visualizer: [10, 1, 3, 3], Running: [10, 4, 3, 5] }, why: "The free region at column 10, row 1 has 3 columns and 3 rows." },
  { press: { put: "Running", inRegionOf: "Visualizer" }, grid: FIRST_GRID, regions: { Execute: [1, 1, 8, 8], Visualizer: [10, 4, 3, 5], Running: [10, 1, 3, 3] }, why: "Visualizer and Running change places." },
  { press: { move: "Running", to: [9, 1] }, grid: FIRST_GRID, regions: { Execute: [1, 1, 8, 8], Visualizer: [10, 4, 3, 5], Running: [9, 1, 3, 3] }, why: "Running moves 1 column to the left, into the free column 9." },
  { press: { grid: "More", axis: "rows" }, grid: g(12, 9), regions: { Execute: [1, 1, 8, 8], Visualizer: [10, 4, 3, 5], Running: [9, 1, 3, 3] }, why: "A new row at the bottom is free." },
  { press: { move: "Visualizer", to: [12, 1] }, refusal: PAST_EDGE, why: "Visualizer has 3 columns. From column 12 it goes past the right edge of the desk." },
];

/** 16 steps of the grid that go up to 16 columns and 12 rows and back: 4 more columns, 4 more rows, 4 fewer rows, 4 fewer columns. Each grid of the 16 is different from the grid before it, and no view is in a last column or row that goes. */
type GridStep = { step: Step; axis: Axis };
const times = (count: number, step: GridStep): GridStep[] => Array.from({ length: count }, () => step);
const GRID_ROUND: GridStep[] = [...times(4, { step: "More", axis: "columns" }), ...times(4, { step: "More", axis: "rows" }), ...times(4, { step: "Fewer", axis: "rows" }), ...times(4, { step: "Fewer", axis: "columns" })];

/** The grid of Show after `count` steps of `GRID_ROUND`, from the first grid. */
function gridAfter(count: number): Grid {
  let at = FIRST_GRID;
  for (let each = 0; each < count; each += 1) {
    const { step, axis } = GRID_ROUND[each % GRID_ROUND.length];
    at = { ...at, [axis]: at[axis] + (step === "More" ? 1 : -1) };
  }
  return at;
}

// LAYOUT-UNDO (owner, 2026-12-14; desk layout round 3; A 91, A 92): "Undo" in the line under the bar takes back the last change of the layout that shows: a step of Arrange, and a press on a layout button that removed a change that was not stored.
// With no change it is off with "No change to undo". The desk keeps the last 50 changes while it is open. Undo does not bring a removed layout back. Lock refuses Undo with "The layout is locked."
// The operator sets the Mover to full in Programmer: it stays at 255 in each step, and the output has the exact value after each press.
// In Show with Arrange on, the operator makes 10 changes: each kind of step of Arrange. A refusal and a press that changes nothing are no change. Then Undo takes the changes back one after the other, with Arrange on and with Arrange off.
// A press on a layout button removes a change that was not stored: Undo gives it back and the layout that had it shows again. A press on a layout button that removes no change is no change.
// The engine keeps the changes, so they are there when the page opens again (UNDO). Undo has one list for the layouts and the rest of the show: a new group between 2 changes of a layout goes in its order. Reset layout keeps the changes, and Rename gives them the new name. After 51 changes the desk keeps the last 50. A layout that the operator removes has no change in Undo, also not after "+" gives its number to a new layout.
test("Undo in the line under the bar takes back the last change of the layout that shows, with Arrange on and off, and gives back a change that a press on a layout button removed; with no change it is off and says No change to undo; a refusal and a press that changes nothing are no change; the desk keeps the last 50 changes while it is open; Undo does not bring a removed layout back; Lock refuses Undo; the output continues", { tag: ["@LAYOUT-UNDO", "@ARRANGE-READ", "@VIEW-HEAD", "@LAYOUT-BUTTON-EDGE", "@PROGRAMMER-LAYOUT", "@UNDO"] }, async ({ page, openShow }, testInfo) => {
  test.slow();
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    // The show file holds the output, because a new output is a change that Undo takes back (UNDO).
    const rig = JSON.parse(readFileSync(GARAGE, "utf8"));
    rig.outputs = [{ id: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, rate: "60", universes: { first: 1, count: 1 } }];
    const written = testInfo.outputPath("undo.bossylights");
    writeFileSync(written, JSON.stringify(rig));
    const ENGINE = await openShow(written);
    const address = `/?engine=ws://${ENGINE}/api`;
    await page.goto(address);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const output = (why: string) => afterEngine(() => levels(ENGINE), { message: why }).toEqual(levelsOf(FULL));

    // The model of the desk: the layout that shows, the layouts as the show file holds them, the layouts of the operator, and the changes that Undo can take back, the last one at the end.
    type Desk = { lit: string; grid: Grid; regions: Regions };
    const same = (a: Desk, b: Desk) => JSON.stringify([a.lit, a.grid, Object.entries(a.regions).sort()]) === JSON.stringify([b.lit, b.grid, Object.entries(b.regions).sort()]);
    const kept: Record<string, Desk> = Object.fromEntries(LAYOUTS.map((name) => [name, { lit: name, grid: FIRST_GRID, regions: REGIONS[name] }]));
    const own: string[] = [];
    const names = () => [...BAR, ...own];
    let now: Desk = kept.Show;
    let history: Desk[] = [];
    const push = (before: Desk) => {
      history = [...history, before].slice(-MOST_UNDO);
    };

    const buttonOf = (name: string) => barOf(page).getByRole("button", { name, exact: true });
    const arranging = async () => (await arrangeOf(page).getAttribute("aria-pressed")) === "true";
    const arrange = async (on: boolean) => {
      if ((await arranging()) !== on) await toggle(arrangeOf(page), on);
    };
    const select = async (view: DataView) => {
      await arrange(true);
      if ((await coverOf(page, view).getAttribute("aria-pressed")) !== "true") await coverOf(page, view).click();
    };
    /** No view is selected. A press on the cover of the selected view keeps it selected, so the operator turns Arrange off and on. */
    const deselect = async () => {
      await arrange(true);
      if ((await page.locator('button[aria-label^="Arrange: "][aria-pressed="true"]').count()) === 0) return;
      await toggle(arrangeOf(page), false);
      await toggle(arrangeOf(page), true);
    };
    const expectNoRefusal = async (where: string) => {
      for (const text of REFUSALS) await expect(page.getByRole("alert").filter({ hasText: text }), `the refusal "${text}" is not on the screen: ${where}`).toHaveCount(0);
    };

    /**
     * The desk is as the model says: the layout buttons, the lit layout button and the mark of a change that is not stored, the regions on the screen with the free cells and the covers while Arrange is on, Undo (on while the model has a change), and the output.
     */
    const expectDesk = async (where: string) => {
      const changed = !same(now, kept[now.lit]);
      await expect(layoutButtonsOf(page), `the layout buttons are ${names().join(", ")} in ${where}`).toHaveText(names());
      for (const name of names()) await expect(buttonOf(name), `${name} is ${name === now.lit ? "" : "not "}the lit layout button in ${where}`).toHaveAttribute("aria-pressed", String(name === now.lit));
      await expect(changedOf(page), `the mark of a change that is not stored is ${changed ? "on the lit layout button" : "on no layout button"} in ${where}`).toHaveCount(changed ? 1 : 0);
      if (changed) await expect(buttonOf(now.lit).getByTestId("layout-changed"), `the mark is on ${now.lit} and shows in ${where}`).toBeVisible();
      await expectEdges(page, names(), now.lit, changed, where);
      await expectShown(page, now.regions, where, now.grid);
      if (await edgeOf(page).isVisible()) {
        await expectFree(page, now.grid, now.regions, where);
        await expectCovers(page, Object.keys(now.regions) as DataView[], where);
      } else {
        expect(await coversOf(page).count(), `with Arrange off, no view has a cover in ${where}`).toBe(0);
      }
      await expectUndo(page, history.length > 0, where);
      await output(`The output continues in ${where}`);
    };

    /** The operator makes the press of `row`. A change goes into the model and Undo has it. A refusal and a press that changes nothing leave the model as it is. */
    const apply = async (row: UndoRow) => {
      const where = `${JSON.stringify(row.press)}: ${row.why}`;
      const action = row.press;
      if ("size" in action) {
        await select(action.size);
        await stepOf(page, action.step, action.axis, action.size).click();
      } else if ("grid" in action) {
        await arrange(true);
        await gridStepOf(page, action.grid, action.axis).click();
      } else if ("hide" in action) {
        await select(action.hide);
        await hideOf(page).click();
      } else if ("show" in action) {
        await deselect();
        await pressCell(page, action.at, now.grid);
        await viewButton(page, action.show).click();
      } else if ("put" in action) {
        await select(action.inRegionOf);
        await viewButton(page, action.put).click();
      } else {
        await select(action.move);
        await pressCell(page, action.to, now.grid);
      }
      if ("refusal" in row) {
        await expectRefusal(page, row.refusal, where);
      } else {
        if ("regions" in row) {
          push(now);
          now = { lit: now.lit, grid: row.grid, regions: row.regions };
        }
        await expectNoRefusal(where);
      }
      await expectDesk(where);
    };

    /**
     * A press on Undo takes back the last change, the layout that had it shows again, and nothing is selected, no free cell is picked and no refusal shows, as after a press on a layout button (A 92).
     * The engine keeps the changes, so the layout shows with its answer.
     * `light` checks the free cells and Undo only: it is for the long rounds.
     */
    const undo = async (where: string, light = false) => {
      expect(history.length, `the test has a change to take back: ${where}`).toBeGreaterThan(0);
      await undoOf(page).click();
      await settled(page);
      now = history[history.length - 1];
      history = history.slice(0, -1);
      if (light) {
        await expectFree(page, now.grid, now.regions, where);
        await expectUndo(page, history.length > 0, where);
      } else {
        await expectDesk(where);
      }
      await expectNoRefusal(where);
      if (await arranging()) await expectSelected(page, undefined, Object.keys(now.regions) as DataView[], where);
      await expect(page.locator('button[aria-label^="Free cell at column"][aria-pressed="true"]'), `no free cell is picked: ${where}`).toHaveCount(0);
    };

    /** A press on a layout button. It removes the change that the layout that shows has and that is not stored, and then Undo has that change. With no such change nothing goes into Undo. */
    const recall = async (name: string, where: string) => {
      if (!same(now, kept[now.lit])) push(now);
      now = kept[name];
      await buttonOf(name).click();
      await expect(buttonOf(name), `${name} is the lit layout button`).toHaveAttribute("aria-pressed", "true");
      await expectDesk(where);
    };

    /** "+" adds a layout from the layout that shows, which has no change that is not stored, with the next free number, and shows it. It is no change for Undo. */
    const add = async (where: string) => {
      expect(same(now, kept[now.lit]), `the test adds a layout from a layout with no change: ${where}`).toBe(true);
      const name = nextNumber(names());
      await plusOf(page).click();
      own.push(name);
      kept[name] = { lit: name, grid: now.grid, regions: now.regions };
      now = kept[name];
      await expectDesk(where);
      return name;
    };

    /** The second press on Remove layout takes the stored layout that shows out, and then Show shows. The changes of the removed layout are not in Undo any more. */
    const remove = async (name: string, where: string) => {
      await arrange(true);
      await removeOf(page).click();
      await expect(armedOf(page, name), `the first press on Remove layout asks to press again to remove ${name}`).toBeVisible();
      await armedOf(page, name).click();
      own.splice(own.indexOf(name), 1);
      delete kept[name];
      history = history.filter((entry) => entry.lit !== name);
      now = kept.Show;
      await expectDesk(where);
    };

    // The debug mode of the output is on. The operator selects the Mover in Programmer and sets its intensity to full: the output has 255 on its two dimmer channels.
    await showLayout(page, "Outputs");
    const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
    await showLayout(page, "Programmer");
    const programmer = programmerOf(page);
    await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
    await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
    await output("The Mover at full in the programmer");
    await showLayout(page, "Show");

    // The start: no change, so Undo is off and says why. The presses on the layout buttons above removed no change, so they are no change. A press on Undo that is off changes nothing.
    await expectDesk("Show at the start");
    await undoOf(page).click({ force: true });
    await expectDesk("Show after a press on Undo that is off");

    // Each kind of step of Arrange is one change. A refusal and a press that changes nothing are no change: the model has no entry for them, so the rounds of Undo below show a wrong entry.
    await arrange(true);
    await expectDesk("Show with Arrange on");
    for (const row of UNDO_ROWS) await apply(row);
    expect(history.length, "the table has 10 changes").toBe(10);

    // Undo takes the changes back one after the other. The first press also removes the selected view and the refusal. Arrange on, then off, then on again: Undo works in each.
    for (let press = 1; press <= 3; press += 1) await undo(`Undo ${press}, Arrange on`);
    await arrange(false);
    await expectDesk("Show with Arrange off, before the next Undo");
    for (let press = 4; press <= 7; press += 1) await undo(`Undo ${press}, Arrange off`);
    await arrange(true);
    for (let press = 8; press <= 10; press += 1) await undo(`Undo ${press}, Arrange on`);
    await expectDesk("Show with no change after the last Undo");
    await undoOf(page).click({ force: true });
    await expectDesk("Show after a press on Undo that is off, again");

    // A press on a layout button that removes no change is no change. A press on the lit layout button, and a press on another one and back, leave Undo off.
    await recall("Show", "a press on the lit layout button with no change");
    await recall("Programmer", "a press on Programmer with no change in Show");
    await recall("Show", "a press on Show with no change in Programmer");

    // A press on another layout button removes the change of Show that is not stored. Undo gives it back: Show is the lit layout button again, with its change and its mark.
    await apply(VISUALIZER_FEWER);
    await recall("Programmer", "a press on Programmer removes the change of Show");
    await undo("Undo gives back the change of Show that a press on Programmer removed");
    await undo("Undo takes back the change of Show");
    await expectDesk("Show with no change after both Undo");

    // The same for a press on the lit layout button, with Arrange off. The change comes back, and Show stays lit.
    await apply(EXECUTE_FEWER);
    await arrange(false);
    await recall("Show", "a press on the lit layout button removes the change of Show");
    await undo("Undo gives back the change that a press on the lit layout button removed, Arrange off");
    await undo("Undo takes back the change of Show, Arrange off");

    // The changes of 2 layouts: Show, then Programmer. Undo goes back through both, and the layout that shows changes with it.
    await apply(VISUALIZER_FEWER);
    await recall("Programmer", "a press on Programmer removes the change of Show, before a change of Programmer");
    await apply(PROGRAMMER_FEWER);
    await undo("Undo takes back the change of Programmer: Programmer has its regions");
    await undo("Undo gives back the change of Show: Show shows again");
    await undo("Undo takes back the change of Show, after Programmer");
    await expectDesk("Show with no change after the changes of 2 layouts");

    // UNDO: one list for the layouts and the rest of the show. The operator changes Programmer, stores the Mover as the group Front and changes Programmer again. Undo takes the 3 changes back, the last one first.
    const front = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: "Front", exact: true });
    await recall("Programmer", "a press on Programmer with no change, before the new group");
    await apply(PROGRAMMER_FEWER);
    await arrange(false);
    await programmer.getByLabel("Group name", { exact: true }).fill("Front");
    await programmer.getByRole("button", { name: "Store group", exact: true }).click();
    await expect(front).toHaveCount(1);
    push(now);
    await expectDesk("Programmer with a change, after the new group");
    await apply({ press: { grid: "More", axis: "columns" }, grid: g(13, 8), regions: PROGRAMMER_FIVE, why: "A new column at the right is free." });
    await arrange(false);
    await undo("Undo takes back the last change of Programmer, and the group stays");
    await expect(front, "the group stays while Undo takes back a layout").toHaveCount(1);
    await undo("Undo takes back the group, and the layout stays");
    await expect(front, "Undo takes the group back").toHaveCount(0);
    await undo("Undo takes back the first change of Programmer");
    await recall("Show", "a press on Show with no change, after the group");

    // A change that the operator gives back is no change: the layout is the layout that the show file holds, so a press on its layout button removes nothing.
    await apply(MORE_COLUMNS);
    await apply(FEWER_COLUMNS);
    await recall("Show", "a press on the lit layout button when the change was given back");
    await undo("Undo takes back the second step");
    await undo("Undo takes back the first step");
    await expectDesk("Show with no change after the steps that were given back");

    // Reset layout gives Show its default regions and keeps the changes in Undo.
    await apply(VISUALIZER_FEWER);
    await apply(UNDO_ROWS[1]);
    await resetOf(page).click();
    now = kept.Show;
    await expectDesk("Show after Reset layout");
    await undo("Undo after Reset layout shows the layout after the first change");
    await undo("Undo after Reset layout takes back the first change");

    // Lock: the desk refuses Undo with the text of Lock, takes no change back, and keeps the change for later. With Lock off, Undo takes it back.
    await apply(VISUALIZER_FEWER);
    await toggle(lockOf(page), true);
    await undoOf(page).click();
    await expectRefusal(page, LAYOUT_LOCKED, "Undo while Lock is on");
    await expectDesk("Show after Undo while Lock is on: the change stays");
    await toggle(lockOf(page), false);
    await undo("Undo takes the change back with Lock off");

    // Undo does not bring a removed layout back. The operator adds a layout from Programmer, changes it and removes it: its change is not in Undo, and Undo is off.
    await recall("Programmer", "a press on Programmer with no change");
    const first = await add("a new layout from Programmer");
    expect(first, "the first layout of the operator has the first number").toBe(String(FIRST_NUMBER));
    await apply(PROGRAMMER_FEWER);
    await expectDesk(`${first} with a change that is not stored`);
    await remove(first, `${first} removed with a change that is not stored`);
    await undoOf(page).click({ force: true });
    await expectDesk(`Show after Remove layout of ${first}: Undo does not bring it back`);

    // The same with a change of Show before it: Show has a change, a press on Programmer removes it, then the operator adds, changes and removes a layout.
    // Undo gives back the change of Show and takes it back. It does not show the removed layout, and the number that "+" gives next starts with no change.
    await arrange(true);
    await apply(VISUALIZER_FEWER);
    await recall("Programmer", "a press on Programmer removes the change of Show, before the new layout");
    const second = await add("a new layout from Programmer, after the change of Show");
    expect(second, "the number of the removed layout is free").toBe(first);
    await apply(PROGRAMMER_FEWER);
    await remove(second, `${second} removed after its change`);
    await undo("Undo gives back the change of Show, and not the removed layout");
    await undo("Undo takes back the change of Show, and not the removed layout");
    await expectDesk("Show with no change to undo after the removed layout");
    const third = await add("a new layout with the number of the removed layout");
    expect(third, "the new layout has the number of the removed layout").toBe(first);
    await expectDesk(`${third} has no change to undo, also when it has the number of the removed layout`);

    // Rename gives the changes of a layout its new name: Undo then shows the layout as it was before its change, with the new name.
    const GIG = "Gig";
    await apply(VISUALIZER_FEWER);
    await renameOf(page).fill(GIG);
    await renameOf(page).press("Enter");
    own.splice(own.indexOf(third), 1, GIG);
    kept[GIG] = { ...kept[third], lit: GIG };
    delete kept[third];
    history = history.map((entry) => (entry.lit === third ? { ...entry, lit: GIG } : entry));
    now = { ...now, lit: GIG };
    await expectDesk(`${GIG} after Rename, with its change`);
    await undo(`Undo takes back the change of ${GIG}`);

    // The page opens again: Show shows as the show file holds it, and the engine still has the 2 changes. Undo shows the layout after the first change, and then the layout before it.
    await recall("Show", "a press on Show with no change, before the page opens again");
    await apply(VISUALIZER_FEWER);
    await apply(UNDO_ROWS[1]);
    await page.goto(address);
    await expect(page.getByTestId("status")).toHaveText("connected");
    now = kept.Show;
    await expectDesk("Show after the page opens again");
    await undo("Undo after the page opens again shows the layout after the first change");
    await undo("Undo after the page opens again takes back the first change");

    // The desk keeps the last 50 changes: 51 steps of the grid, and 50 presses on Undo. The 50th press shows the layout after the first change, then Undo is off.
    await arrange(true);
    for (let count = 1; count <= MOST_UNDO + 1; count += 1) {
      const { step, axis } = GRID_ROUND[(count - 1) % GRID_ROUND.length];
      await gridStepOf(page, step, axis).click();
      push(now);
      now = { lit: "Show", grid: gridAfter(count), regions: REGIONS.Show };
      await expectFree(page, now.grid, now.regions, `change ${count} of the round`);
      // The shared check reads the layout at each corner of the round: 16 columns and 8 rows, 16 columns and 12 rows, and back.
      if (count % 4 === 0) await checkLayout(page, `change ${count} of the round`);
    }
    await expectDesk("Show after 51 changes");
    expect(history.length, `Undo keeps ${MOST_UNDO} changes`).toBe(MOST_UNDO);
    for (let press = 1; press < MOST_UNDO; press += 1) await undo(`Undo ${press} of ${MOST_UNDO}`, true);
    await undo(`Undo ${MOST_UNDO} of ${MOST_UNDO}`);
    expect(now.grid, "the last Undo shows the layout after the first change").toEqual(gridAfter(1));
    await undoOf(page).click({ force: true });
    await expectDesk("the layout after the first change, with no more change to undo");
  } finally {
    udp.close();
  }
});

// LAYOUT-READ: `showLayout` and `useLayout` read the layout that shows, also when it shows already, so each workflow test checks each layout that it uses.
// A row makes one fault in the page, or none, and presses a layout button. The press must fail with a fault, and it must pass with no fault.
// A text that ends with an ellipsis on purpose and a hidden text are no fault. A view that scrolls is no fault: the operator reaches each control in it with a scroll.

/** A text that is longer than its place. */
const LONG_TEXT = "A name that is longer than its place";
const CUT: Record<string, string> = { display: "inline-block", width: "24px", overflow: "hidden", whiteSpace: "nowrap" };

const blackoutOf = (page: Page) => blackout(barOf(page));
const layoutGroupOf = (page: Page) => barOf(page).getByRole("group", { name: "Layouts", exact: true });
const releaseOf = (page: Page) => barOf(page).getByRole("button", { name: "Release", exact: true });
const releaseAllOf = (page: Page) => VIEWS.Running(page).getByRole("button", { name: "Release all", exact: true });

/** Puts an element with no text on `control`: it takes each press on the control, as a view or a frame that lies on it would. */
const putOver = (control: (page: Page) => Locator) => (page: Page) =>
  control(page).evaluate((element) => {
    const at = element.getBoundingClientRect();
    const over = document.createElement("div");
    Object.assign(over.style, { position: "fixed", left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px`, zIndex: "1000" });
    document.body.append(over);
  });

/** Gives `control` the style `css`. */
const restyle = (control: (page: Page) => Locator, css: Record<string, string>) => (page: Page) => control(page).evaluate((element, css) => void Object.assign((element as HTMLElement).style, css), css);

/** Gives `place` the mark of a place where a press place may be lower than the target. */
const markCompact = (place: (page: Page) => Locator) => (page: Page) => place(page).evaluate((element) => element.setAttribute("data-compact", ""));

/** Gives the place of `view` in the layout the style `css`. */
const restyleView = (view: View, css: Record<string, string>) => (page: Page) => VIEWS[view](page).evaluate((element, css) => void Object.assign(((element.closest(".pane") ?? element) as HTMLElement).style, css), css);

/** Adds a text with the style `css` to `parent`. */
const addText = (parent: (page: Page) => Locator, css: Record<string, string>) => (page: Page) =>
  parent(page).evaluate((element, { css, words }) => {
    const text = document.createElement("span");
    text.textContent = words;
    Object.assign(text.style, css);
    element.append(text);
  }, { css, words: LONG_TEXT });

/** Adds a button, or a field, with the style `css` to the element that `to` gives: the body of Masters, where its controls are, or another one. With `wrap`, it is in a box with the style `wrap`. */
const addButton = (css: Record<string, string>, wrap?: Record<string, string>, tag: "button" | "input" = "button", to = (page: Page) => slotOf(page, "Masters", "body")) => (page: Page) =>
  to(page).evaluate((body, { css, wrap, tag }) => {
    const control = document.createElement(tag);
    if (control instanceof HTMLInputElement) control.value = "Probe";
    else control.textContent = "Probe";
    control.setAttribute("aria-label", "Probe");
    Object.assign(control.style, css);
    const parent = wrap ? document.createElement("div") : body;
    if (wrap) Object.assign((parent as HTMLElement).style, wrap);
    parent.append(control);
    if (wrap) body.append(parent);
  }, { css, wrap, tag });

/** Adds the button of a group master at 0% to the bar, in a line that scrolls and shows a part of it only. */
const addLowMaster = async (page: Page) => {
  await addButton({ width: "96px", height: "44px" }, { order: "-1", flex: "none", width: "48px", overflow: "auto" }, "button", barOf)(page);
  await buttonIn(barOf(page), "Probe").evaluate((button) => button.setAttribute("aria-label", "Probe 0%"));
};

/** Adds a fader to Masters, as the desk makes one: the box holds the track and its name. The track has the `height` in px, and keeps it when the view has less room. */
const addFader = (height: number) => (page: Page) =>
  VIEWS.Masters(page).evaluate((view, height) => {
    const fader = document.createElement("div");
    fader.className = "k-fader";
    const track = document.createElement("div");
    track.setAttribute("role", "slider");
    track.setAttribute("aria-label", "Probe fader");
    track.className = "k-fader-track";
    track.style.height = `${height}px`;
    track.style.flexShrink = "0";
    const name = document.createElement("span");
    name.textContent = "Probe fader";
    fader.append(track, name);
    view.append(fader);
  }, height);

/** Makes `view` a strip as the operator does: Arrange on, then a step of Fewer rows for each row but the last one. Arrange goes off, then it makes the fault. */
const inStrip = (fault: (page: Page) => Promise<void>, view: DataView = "Masters", steps = 2) => async (page: Page) => {
  await toggle(arrangeOf(page), true);
  await coverOf(page, view).click();
  for (let press = 0; press < steps; press += 1) await stepOf(page, "Fewer", "rows", view).click();
  await toggle(arrangeOf(page), false);
  await fault(page);
};

/** Puts `control` in a part of its own that scrolls and shows the first pixels of it only. */
const inScroll = (control: (page: Page) => Locator) => (page: Page) =>
  control(page).evaluate((element) => {
    const scroller = document.createElement("div");
    Object.assign(scroller.style, { height: "10px", overflow: "auto" });
    element.before(scroller);
    scroller.append(element);
  });

/** Turns Arrange on, then makes the fault: a cover is on each view, and the Layout options show in the region at the right edge (ARRANGE-READ). */
const whileArranging = (fault: (page: Page) => Promise<void>) => async (page: Page) => {
  await toggle(arrangeOf(page), true);
  await fault(page);
};

/** Turns Arrange on, so the region at the right edge has the Layout options in a view, and makes the fault. */
const inOptions = (fault: (page: Page) => Promise<void>) =>
  whileArranging(async (page) => {
    await expect(edgeOf(page).locator(".k-view"), "the Layout options are a view").toHaveCount(1);
    await fault(page);
  });

/** Adds a cell to Execute with the text `words` in the style `css`, on the ground `ground`. The cell can hold a fader beside the text, or the text can be the name of a button. */
const addCell = (words: string, css: Record<string, string>, ground: string, holds?: "fader" | "button") => (page: Page) =>
  VIEWS.Execute(page).evaluate((view, { words, css, ground, holds }) => {
    const cell = document.createElement("div");
    cell.setAttribute("role", "gridcell");
    Object.assign(cell.style, { width: "80px", background: ground });
    if (holds === "fader") {
      const slider = document.createElement("div");
      slider.setAttribute("role", "slider");
      cell.append(slider);
    }
    const text = document.createElement(holds === "button" ? "button" : "span");
    text.textContent = words;
    Object.assign(text.style, css);
    cell.append(text);
    view.append(cell);
  }, { words, css, ground, holds });

/** Adds to Masters a set of choices that a screen reader hears as "Probe", with the text `over` over it. */
const addChoices = (over: string) => (page: Page) =>
  VIEWS.Masters(page).evaluate((view, over) => {
    const text = document.createElement("span");
    text.textContent = over;
    const set = document.createElement("div");
    set.setAttribute("role", "radiogroup");
    set.setAttribute("aria-label", "Probe");
    set.textContent = "One";
    view.append(text, set);
  }, over);

/** The slot `slot` of a view that is built from the parts of the kit. */
const slotOf = (page: Page, view: DataView | "Phases" | "Timeline" | "Engine", slot: "head" | "tools" | "body" | "side" | "foot") => page.locator(`[data-view="${view}"] .k-view-${slot}`);

/** Makes `fault` in Running after Running is a canvas. The head, the refusal and the empty text of a canvas have the rules of each view. */
const inCanvas = (fault: (page: Page) => Promise<void>) => async (page: Page) => {
  await VIEWS.Running(page).evaluate((view) => view.setAttribute("data-canvas", ""));
  await fault(page);
};

/** Adds a sentence before the content of Running, as its empty text or as a refusal. */
const addNote = (css: Record<string, string>, role?: "alert") => (page: Page) =>
  slotOf(page, "Running", "body").evaluate((body, { css, role }) => {
    const note = document.createElement("p");
    note.className = "k-note";
    note.textContent = "Probe";
    if (role) note.setAttribute("role", role);
    Object.assign(note.style, css);
    body.prepend(note);
  }, { css, role });

/** A size that is no token: 1 px less than the smallest one. */
const NO_SIZE = "calc(var(--text-sm) - 1px)";
/** The paper and the ink of the desk. */
const PAPER = "#f4efe6";
const INK = "#1c1a17";

type ReadRow = {
  why: string;
  /** More tags of the test of the row. */
  tag?: string[];
  /** The layout that shows when the fault is made. */
  layout: Layout;
  /** The window of the operator, when it is not the window of each test. */
  window?: typeof SMALL_WINDOW;
  /** The fault, with no fault when it is not there. */
  fault?: (page: Page) => Promise<void>;
  /** The presses on layout buttons, in order, and the layout of each. A press passes, or its first press fails. */
  presses: Array<"showLayout" | "useLayout">;
  target: Layout;
  /** The text of the fault when the layout has a fault, so the press fails with it. False when the layout has no fault. */
  fails: RegExp | false;
};

const READ_ROWS: ReadRow[] = [
  // The layouts as the operator reaches them, with the Mover selected in Programmer and the debug mode of the output on.
  ...LAYOUTS.map((target): ReadRow => ({ why: `the layout ${target} as the desk shows it passes, and it passes again when it shows already`, layout: "Show", presses: ["showLayout", "useLayout"], target, fails: false })),
  { why: "a text that ends with an ellipsis on purpose is not a fault", layout: "Show", fault: addText(toolsOf, { ...CUT, textOverflow: "ellipsis" }), presses: ["useLayout"], target: "Show", fails: false },
  { why: "a hidden text is not a fault", layout: "Show", fault: addText(toolsOf, { ...CUT, visibility: "hidden" }), presses: ["useLayout"], target: "Show", fails: false },
  // Each view shows in its region, and no view covers another view or the bar.
  { why: "a view that is not in its region", layout: "Show", fault: restyleView("Execute", { transform: "translateY(-3000px)" }), presses: ["useLayout"], target: "Show", fails: /Execute is not in its region/ },
  { why: "a view that covers another view", layout: "Show", fault: restyleView("Masters", { height: "calc(100% + 120px)", zIndex: "10" }), presses: ["useLayout"], target: "Show", fails: /Masters covers/ },
  { why: "a view that covers the bar", layout: "Show", fault: restyleView("Execute", { position: "fixed", left: "0", bottom: "0", width: "50vw", height: "40vh", zIndex: "100" }), presses: ["useLayout"], target: "Show", fails: /Execute covers the bar/ },
  // Each control in the bar and the line under it is in the window and not covered.
  { why: "a control in the bar under a cover, when the layout shows already", layout: "Show", fault: putOver(blackoutOf), presses: ["useLayout"], target: "Show", fails: /Blackout in bar is covered by/ },
  { why: "a control in the bar under a cover, when a press shows the next layout", layout: "Show", fault: putOver(releaseOf), presses: ["showLayout"], target: "Patch", fails: /Release in bar is covered by/ },
  { why: "a control in the line under the bar under a cover", layout: "Show", fault: putOver(arrangeOf), presses: ["useLayout"], target: "Show", fails: /Arrange in tools is covered by/ },
  { why: "a control in the bar outside the window", layout: "Show", fault: restyle(releaseOf, { transform: "translateX(4000px)" }), presses: ["useLayout"], target: "Show", fails: /Release in bar is not in the window/ },
  // Each control in a view can be reached in its region with a scroll, with no overflow to the side.
  { why: "a control in a view under a cover", layout: "Show", fault: putOver(releaseAllOf), presses: ["useLayout"], target: "Show", fails: /Release all in Running is covered by/ },
  { why: "a control in a view that overflows to the side", layout: "Show", fault: addButton({ marginLeft: "3000px" }), presses: ["useLayout"], target: "Show", fails: /Masters overflows to the side/ },
  { why: "a control in a view that no scroll reaches", layout: "Show", fault: addButton({ marginTop: "200px" }, { height: "20px", overflow: "hidden" }), presses: ["useLayout"], target: "Show", fails: /Probe in Masters (is not reached with a scroll|is covered by)/ },
  // Each text shows in full.
  { why: "a text in the bar that is cut", layout: "Show", fault: addText(toolsOf, CUT), presses: ["useLayout"], target: "Show", fails: /is cut by/ },
  { why: "a text in a view that is cut", layout: "Show", fault: addText((page) => VIEWS.Running(page), CUT), presses: ["useLayout"], target: "Show", fails: /is cut by/ },
  // REGION-FIT: a fader in Masters and a strip of Masters show in full in the region of their view. A fader that fits and a strip that fits are no fault.
  { why: "a fader in Masters that is taller than its view", tag: ["@REGION-FIT"], layout: "Show", fault: addFader(400), presses: ["useLayout"], target: "Show", fails: /The fader\W+Probe fader\W+is not in full in Masters/ },
  { why: "a fader in Masters that fits its view", tag: ["@REGION-FIT"], layout: "Show", fault: addFader(30), presses: ["useLayout"], target: "Show", fails: false },
  { why: "a control in a strip of Masters that is taller than its row", tag: ["@REGION-FIT"], layout: "Show", fault: inStrip(addButton({ height: "200px" })), presses: ["useLayout"], target: "Show", fails: /Probe in Masters is not in full in its strip/ },
  { why: "a text in a strip of Masters that goes below its row", tag: ["@REGION-FIT"], layout: "Show", fault: inStrip(addText((page) => VIEWS.Masters(page), { display: "block", marginTop: "200px" })), presses: ["useLayout"], target: "Show", fails: /A name that is longer than its place in Masters is not in full in its strip/ },
  { why: "a strip of Masters with each control in its row", tag: ["@REGION-FIT"], layout: "Show", fault: inStrip(addButton({ height: "16px", minHeight: "0" })), presses: ["useLayout"], target: "Show", fails: false },
  // BAR-ROW: the bar keeps its parts in one row. It is as high as its tallest part, and the layout buttons are on 2 lines at most, so the bar takes little room from the views.
  { why: "a bar with the layout buttons in a row of their own: Blackout is above them, and Release and the Grand Master are below them", tag: ["@BAR-ROW"], layout: "Show", fault: restyle(layoutGroupOf, { flexBasis: "100%" }), presses: ["useLayout"], target: "Show", fails: /Blackout and Layouts in the bar are not in one row/ },
  { why: "a bar that is higher than its tallest part", tag: ["@BAR-ROW"], layout: "Show", fault: restyle(barOf, { minHeight: "50vh" }), presses: ["useLayout"], target: "Show", fails: /The bar is taller than its tallest part/ },
  { why: "layout buttons on more than 2 lines in the bar", tag: ["@BAR-ROW"], layout: "Show", fault: restyle(layoutGroupOf, { flex: "0 0 100px", maxHeight: "none" }), presses: ["useLayout"], target: "Show", fails: /The layout buttons in the bar are on \d+ lines: 2 lines at most/ },
  // UI-FRAME: a small window has a bar of 2 rows, with Blackout, Release and the Grand Master in one of them and the layout buttons in the other one. The layout buttons start at the left, and a scroll reaches the ones that find no room.
  { why: "a bar of 2 rows in a small window", tag: ["@UI-FRAME"], layout: "Show", window: SMALL_WINDOW, presses: ["showLayout", "useLayout"], target: "Patch", fails: false },
  { why: "Release under Blackout in a small window", tag: ["@UI-FRAME"], layout: "Show", window: SMALL_WINDOW, fault: restyle(releaseOf, { position: "relative", top: "100px" }), presses: ["useLayout"], target: "Show", fails: /Blackout and Release in the bar are not in one row/ },
  { why: "a bar with more height than its 2 rows in a small window", tag: ["@UI-FRAME"], layout: "Show", window: SMALL_WINDOW, fault: restyle(barOf, { minHeight: "60vh" }), presses: ["useLayout"], target: "Show", fails: /The bar is taller than its 2 rows/ },
  { why: "layout buttons on more than 2 lines in a small window", tag: ["@UI-FRAME"], layout: "Show", window: SMALL_WINDOW, fault: restyle(layoutGroupOf, { flex: "0 0 100px", flexWrap: "wrap", width: "100px", height: "auto", maxHeight: "none", overflow: "visible" }), presses: ["useLayout"], target: "Show", fails: /The layout buttons in the bar are on \d+ lines: 2 lines at most/ },
  { why: "Release needs a scroll", tag: ["@UI-FRAME"], layout: "Show", fault: inScroll(releaseOf), presses: ["useLayout"], target: "Show", fails: /Release in bar needs a scroll/ },
  { why: "the lit layout button needs a scroll", tag: ["@UI-FRAME"], layout: "Show", fault: inScroll((page) => buttonIn(barOf(page), "Show")), presses: ["useLayout"], target: "Show", fails: /Show in bar needs a scroll/ },
  { why: "a layout button that is not lit and needs a scroll is not a fault", tag: ["@UI-FRAME"], layout: "Show", fault: inScroll((page) => buttonIn(barOf(page), "Stage")), presses: ["useLayout"], target: "Show", fails: false },
  { why: "a group master below 100% out of view, and the bar does not say how many there are", tag: ["@UI-FRAME"], layout: "Show", fault: addLowMaster, presses: ["useLayout"], target: "Show", fails: /Probe 0% in bar is out of view, and the bar does not say 1 below 100%/ },
  { why: "layout buttons that do not start at the left", tag: ["@UI-FRAME"], layout: "Show", fault: restyle((page) => buttonIn(barOf(page), "Show"), { marginLeft: "40px" }), presses: ["useLayout"], target: "Show", fails: /The layout buttons in the bar do not start at the left/ },
  { why: "a low button in the line under the bar", tag: ["@UI-FRAME"], layout: "Show", fault: restyle(arrangeOf, { height: "30px", minHeight: "0" }), presses: ["useLayout"], target: "Show", fails: /Arrange is \d+px by 30px, and a press place is at least \d+px high and wide/ },
  { why: "a low button in the Layout options", tag: ["@UI-FRAME"], layout: "Show", fault: inOptions(restyle((page) => buttonIn(edgeOf(page), "Reset layout"), { height: "30px", minHeight: "0" })), presses: ["useLayout"], target: "Show", fails: /Reset layout is \d+px by 30px, and a press place is at least \d+px high and wide/ },
  { why: "a text under the frame of the tool that is on", tag: ["@UI-FRAME"], layout: "Show", fault: whileArranging(restyle((page) => page.getByTestId("status"), { position: "fixed", left: "0", bottom: "0" })), presses: ["useLayout"], target: "Show", fails: /The text \W+connected\W+is under the frame of the tool that is on/ },
  // STACK-LABEL-FIT: the name that the desk gives to a cue stack and the value of a fader in Execute show in full and can be read. A note that the operator types may end with an ellipsis.
  { why: "the name of a cue stack in Execute that ends with an ellipsis is cut", tag: ["@STACK-LABEL-FIT"], layout: "Show", fault: addCell("Cue stack 9", { ...CUT, textOverflow: "ellipsis" }, INK), presses: ["useLayout"], target: "Show", fails: /Cue stack 9\W+is cut by/ },
  { why: "a note in Execute that ends with an ellipsis on purpose is not a fault", tag: ["@STACK-LABEL-FIT"], layout: "Show", fault: addCell(LONG_TEXT, { ...CUT, textOverflow: "ellipsis" }, INK), presses: ["useLayout"], target: "Show", fails: false },
  { why: "the value of a fader in Execute in the colour of its ground cannot be read", tag: ["@STACK-LABEL-FIT"], layout: "Show", fault: addCell("50", { color: PAPER }, PAPER, "fader"), presses: ["useLayout"], target: "Show", fails: /50\W+in Execute has a contrast of 1\.00 to 1/ },
  { why: "the value of a fader in Execute in ink on paper can be read", tag: ["@STACK-LABEL-FIT"], layout: "Show", fault: addCell("50", { color: INK }, PAPER, "fader"), presses: ["useLayout"], target: "Show", fails: false },
  // STACK-COLOUR: the text on a button in Execute can be read on the colour of its cue stack.
  { why: "the name on a button in Execute in the colour of its ground cannot be read", tag: ["@EXECUTE-LOOK", "@STACK-COLOUR"], layout: "Show", fault: addCell("Red wash", { color: PAPER, background: PAPER }, INK, "button"), presses: ["useLayout"], target: "Show", fails: /Red wash\W+in Execute has a contrast of 1\.00 to 1/ },
  // UI-BASE: each text and each field value has a font and a size of the desk, each control has one box model and each field the height of a button, and each text on a control that is on can be read.
  { why: "a text in a font that is not a font of the desk", tag: ["@UI-BASE"], layout: "Show", fault: addText(toolsOf, { fontFamily: "Arial" }), presses: ["useLayout"], target: "Show", fails: /longer than its place\W+is in the font Arial/ },
  { why: "a text in a size that is not a size of the desk", tag: ["@UI-BASE"], layout: "Show", fault: addText(toolsOf, { fontSize: NO_SIZE }), presses: ["useLayout"], target: "Show", fails: /longer than its place\W+has a size of 12px/ },
  { why: "the value of a field in a font that is not a font of the desk", tag: ["@UI-BASE"], layout: "Show", fault: addButton({ fontFamily: "Arial" }, undefined, "input"), presses: ["useLayout"], target: "Show", fails: /Probe\W+is in the font Arial/ },
  { why: "a control whose border is not in its width and height", tag: ["@UI-BASE"], layout: "Show", fault: addButton({ boxSizing: "content-box" }), presses: ["useLayout"], target: "Show", fails: /Probe has another box model/ },
  { why: "a field that is higher than a button", tag: ["@UI-BASE"], layout: "Show", fault: addButton({ height: "calc(var(--target) + 4px)" }, undefined, "input"), presses: ["useLayout"], target: "Show", fails: /The field Probe is \d+px high/ },
  { why: "the name on a filled button in the colour of its ground cannot be read", tag: ["@UI-BASE"], layout: "Show", fault: addButton({ color: PAPER, background: PAPER }), presses: ["useLayout"], target: "Show", fails: /Probe\W+in Masters has a contrast of 1\.00 to 1/ },
  { why: "a text in a cell of Execute that is smaller than the texts of the desk (A 95)", tag: ["@UI-BASE", "@UI-EXECUTE"], layout: "Show", fault: addCell("50", { fontSize: NO_SIZE }, INK), presses: ["useLayout"], target: "Show", fails: false },
  { why: "a text in a cell of Execute under 10 px (A 95)", tag: ["@UI-BASE", "@UI-EXECUTE"], layout: "Show", fault: addCell("50", { fontSize: "9px" }, INK), presses: ["useLayout"], target: "Show", fails: /50\W+has a size of 9px/ },
  { why: "a text in a cell of Execute that is larger than a text that the operator reads, and is no size of the desk", tag: ["@UI-BASE", "@UI-EXECUTE"], layout: "Show", fault: addCell("50", { fontSize: "calc(var(--text-md) + 1px)" }, INK), presses: ["useLayout"], target: "Show", fails: /50\W+has a size of \d+px/ },
  { why: "a text in a cell of Execute has a font of the desk", tag: ["@UI-BASE"], layout: "Show", fault: addCell("50", { fontFamily: "Arial" }, INK), presses: ["useLayout"], target: "Show", fails: /50\W+is in the font Arial/ },
  // ARRANGE-READ: while Arrange is on, a cover on each view takes the press. The check presses the cover of each view, and not the controls under it. The region at the right edge and the free cells are read as the views are.
  { why: "with Arrange on, a control under the cover of its view is not a fault: the check presses the cover", tag: ["@ARRANGE-READ"], layout: "Show", fault: whileArranging(putOver(releaseAllOf)), presses: ["useLayout"], target: "Show", fails: false },
  { why: "with Arrange on, a cover that another element covers", tag: ["@ARRANGE-READ"], layout: "Show", fault: whileArranging(putOver((page) => coverOf(page, "Execute"))), presses: ["useLayout"], target: "Show", fails: /Arrange: Execute in Execute is covered by/ },
  { why: "with Arrange on, a control in the region at the right edge under a cover", tag: ["@ARRANGE-READ"], layout: "Show", fault: whileArranging(putOver((page) => gridStepOf(page, "More", "columns"))), presses: ["useLayout"], target: "Show", fails: /in the region at the right edge is covered by/ },
  { why: "with Arrange on, a view that covers the region at the right edge", tag: ["@ARRANGE-READ"], layout: "Show", fault: whileArranging(restyleView("Masters", { width: "calc(100% + 600px)", zIndex: "10" })), presses: ["useLayout"], target: "Show", fails: /Masters covers the region at the right edge/ },
  {
    why: "with Arrange on, a free cell under a cover",
    tag: ["@ARRANGE-READ"],
    layout: "Show",
    fault: whileArranging(async (page) => {
      await coverOf(page, "Execute").click();
      await stepOf(page, "Fewer", "columns", "Execute").click();
      await putOver((again) => again.getByRole("button", { name: "Free cell at column 9, row 1", exact: true }))(page);
    }),
    presses: ["useLayout"],
    target: "Show",
    fails: /Free cell at column 9, row 1 is covered by/,
  },
  // UI-PARTS: each view that is built from the parts of the kit has the same head and the same inset, and nothing in it goes past its side. A strip of it shows each control and its refusal in its row. A set of choices shows its name.
  { why: "a head that is higher than the other heads", tag: ["@UI-PARTS"], layout: "Show", fault: restyle((page) => slotOf(page, "Running", "head"), { height: "calc(2 * var(--head))" }), presses: ["useLayout"], target: "Show", fails: /The head of Running is \d+px high/ },
  { why: "a view with an inset of its own", tag: ["@UI-PARTS"], layout: "Show", fault: restyle((page) => slotOf(page, "Running", "body").locator("> *").first(), { marginLeft: "var(--sp-2)" }), presses: ["useLayout"], target: "Show", fails: /in Running has an inset of/ },
  { why: "a part in the body of a view that goes past its side", tag: ["@UI-PARTS"], layout: "Show", fault: addText((page) => slotOf(page, "Running", "body"), { display: "inline-block", width: "3000px" }), presses: ["useLayout"], target: "Show", fails: /Running overflows to the side/ },
  { why: "a control in a strip of Fixture selection that goes below its row", tag: ["@UI-PARTS"], layout: "Programmer", fault: inStrip(restyle((page) => VIEWS["Fixture selection"](page).getByRole("button", { name: "Mover", exact: true }), { position: "relative", top: "200px" }), "Fixture selection", 1), presses: ["useLayout"], target: "Programmer", fails: /Mover in Fixture selection is not in full in its strip/ },
  { why: "a refusal in a strip of Fixture selection that goes below its row", tag: ["@UI-PARTS"], layout: "Programmer", fault: inStrip(addText((page) => VIEWS["Fixture selection"](page), { position: "absolute", top: "200px" }), "Fixture selection", 1), presses: ["useLayout"], target: "Programmer", fails: /A name that is longer than its place in Fixture selection is not in full in its strip/ },
  { why: "a set of choices that shows no name", tag: ["@UI-PARTS"], layout: "Show", fault: addChoices("Another name"), presses: ["useLayout"], target: "Show", fails: /The choices \W+Probe\W+in Masters show no name/ },
  { why: "a set of choices with its name over it", tag: ["@UI-PARTS"], layout: "Show", fault: addChoices("Probe"), presses: ["useLayout"], target: "Show", fails: false },
  { why: "a canvas with a drawing that has no inset of the desk", tag: ["@UI-EXECUTE"], layout: "Show", fault: inCanvas(restyle((page) => slotOf(page, "Running", "body").locator("> *").first(), { marginLeft: "calc(3 * var(--sp-2))" })), presses: ["useLayout"], target: "Show", fails: false },
  { why: "a canvas with an empty text that has another inset", tag: ["@UI-EXECUTE"], layout: "Show", fault: inCanvas(addNote({ marginLeft: "calc(3 * var(--sp-2))" })), presses: ["useLayout"], target: "Show", fails: /Probe in Running has an inset of/ },
  { why: "a canvas with tools that have another inset", tag: ["@UI-EXECUTE"], layout: "Show", fault: inCanvas(restyle((page) => slotOf(page, "Running", "tools"), { paddingTop: "calc(3 * var(--sp-2))" })), presses: ["useLayout"], target: "Show", fails: /Release all in Running has an inset of/ },
  { why: "a canvas with a refusal that takes room in its body", tag: ["@UI-EXECUTE"], layout: "Show", fault: inCanvas(addNote({}, "alert")), presses: ["useLayout"], target: "Show", fails: /The refusal \W+Probe\W+ does not lie over the canvas Running/ },
  { why: "a canvas with a button that is lower than the buttons of the desk", tag: ["@UI-EXECUTE"], layout: "Show", fault: inCanvas(restyle(releaseAllOf, { minHeight: "0", height: "30px" })), presses: ["useLayout"], target: "Show", fails: /Release all in Running is \d+px by 30px/ },
  { why: "a canvas with a low button in a place with the mark data-compact", tag: ["@UI-EXECUTE"], layout: "Show", fault: inCanvas(async (page) => {
    await restyle(releaseAllOf, { minHeight: "0", height: "30px" })(page);
    await markCompact(releaseAllOf)(page);
  }), presses: ["useLayout"], target: "Show", fails: false },
  { why: "a view with a button that is lower than the buttons of the desk", tag: ["@UI-EXECUTE"], layout: "Show", fault: restyle(releaseAllOf, { minHeight: "0", height: "30px" }), presses: ["useLayout"], target: "Show", fails: /Release all in Running is \d+px by 30px/ },
  { why: "the region at the right edge with a button that is narrower than the buttons of the desk", tag: ["@UI-EXECUTE"], layout: "Show", fault: async (page) => {
    await toggle(buttonIn(VIEWS.Execute(page), "Page options"), true);
    await restyle((page) => buttonIn(edgeOf(page), "More columns of Page 1"), { minWidth: "0", width: "30px" })(page);
  }, presses: ["useLayout"], target: "Show", fails: /More columns of Page 1 in the region at the right edge is 30px by/ },
  { why: "a cell of Execute with the mark data-compact", tag: ["@UI-EXECUTE"], layout: "Show", fault: markCompact((page) => cellOf(page, 1, 1)), presses: ["useLayout"], target: "Show", fails: /The mark data-compact is on Column 1, row 1 in Execute/ },
  { why: "a button that has a cell of Execute for itself, with the mark data-compact", tag: ["@UI-EXECUTE"], layout: "Show", fault: async (page) => {
    const cell = await putTapTempo(page, 1, 1);
    await markCompact(() => buttonIn(cell, "Tap"))(page);
  }, presses: ["useLayout"], target: "Show", fails: /The mark data-compact is on Tap in Execute/ },
  { why: "a view with a body that lies over its tools", tag: ["@UI-EXECUTE"], layout: "Show", fault: restyle((page) => slotOf(page, "Running", "body"), { marginTop: "-60px" }), presses: ["useLayout"], target: "Show", fails: /The tools and the body of Running lie over each other/ },
  { why: "a line of a view that scrolls to the side and cuts the ring of the focus", tag: ["@UI-EXECUTE"], layout: "Show", fault: restyle((page) => releaseAllOf(page).locator(".."), { overflow: "auto hidden" }), presses: ["useLayout"], target: "Show", fails: /The ring of the focus on Release all in Running is cut/ },
  { why: "a view with a second head", tag: ["@UI-EXECUTE"], layout: "Show", fault: (page) => slotOf(page, "Running", "head").evaluate((head) => head.after(head.cloneNode(true))), presses: ["useLayout"], target: "Show", fails: /Running shows 2 heads/ },
  { why: "a part of a view with a class of its own", tag: ["@UI-PARTS"], layout: "Show", fault: (page) => slotOf(page, "Masters", "body").locator("> *").first().evaluate((part) => part.classList.add("probe")), presses: ["useLayout"], target: "Show", fails: /A part of Masters has the class probe of its own/ },
  // UI-PARTS: each content of the region at the right edge is a view: its head shows, and its body is the one part that scrolls.
  { why: "a control of the region at the right edge that is in no view", tag: ["@UI-PARTS"], layout: "Show", fault: inOptions(addButton({}, undefined, "button", (page) => edgeOf(page))), presses: ["useLayout"], target: "Show", fails: /Probe in the region at the right edge is in no view with a head/ },
  { why: "a head in the region at the right edge that goes away", tag: ["@UI-PARTS"], layout: "Show", fault: inOptions(restyle((page) => edgeOf(page).locator(".k-view-head"), { position: "relative", top: "-200px" })), presses: ["useLayout"], target: "Show", fails: /The head of Layout options does not show in the region at the right edge/ },
  { why: "a second part that scrolls in the region at the right edge", tag: ["@UI-PARTS"], layout: "Show", fault: inOptions(addButton({ marginTop: "200px" }, { height: "60px", overflow: "auto" }, "button", (page) => edgeOf(page).locator(".k-view-body"))), presses: ["useLayout"], target: "Show", fails: /Probe scrolls in the region at the right edge/ },
];

/** Each text in the display font of the desk that does not show in full: a value or a tab. A hidden text is not in the list, and a text that ends with an ellipsis on purpose is cut to its side only. */
const cutDisplay = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((element) => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const text = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
        if (!style.fontFamily.includes("Big Shoulders Display") || !text || style.visibility === "hidden" || box.width === 0 || box.height === 0) return false;
        // An ellipsis ends a text on purpose to its side. It never cuts the text at its top or its bottom.
        return element.scrollHeight > element.clientHeight + 1 || (style.textOverflow !== "ellipsis" && element.scrollWidth > element.clientWidth + 1);
      })
      .map((element) => `${element.textContent?.trim()} (${element.scrollWidth} by ${element.scrollHeight} in ${element.clientWidth} by ${element.clientHeight})`),
  );

for (const row of READ_ROWS) {
  test(`the check of the layout that shows: ${row.why}`, { tag: ["@LAYOUT-READ", ...(row.tag ?? [])] }, async ({ page, engine: ENGINE }) => {
    const udp = createSocket("udp4");
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const to = `127.0.0.1:${udp.address().port}`;
    try {
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
      const output = (why: string) => afterEngine(() => levels(ENGINE), { message: why }).toEqual(levelsOf(FULL));

      // The debug mode of the output is on. The operator selects the Mover in Programmer and sets its intensity to full: the output has 255 on its two dimmer channels.
      await showLayout(page, "Outputs");
      const line = VIEWS.Outputs(page).getByRole("listitem").filter({ hasText: `DDP to ${to}` });
      await line.getByRole("button", { name: "Debug" }).click();
      await expect(line.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
      await showLayout(page, "Programmer");
      const programmer = programmerOf(page);
      await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
      await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
      await output("The Mover at full in the programmer");

      // The fault is in the page. The press on the layout button reads the layout that shows.
      if (row.window) await page.setViewportSize(row.window);
      // The faults of Show are in Masters.
      if (row.layout === "Show") await showMasters(page);
      else await showLayout(page, row.layout);
      await row.fault?.(page);
      for (const press of row.presses) {
        const shown = press === "showLayout" ? showLayout(page, row.target) : useLayout(page, row.target);
        if (row.fails) {
          await expect(shown, `${press} fails: ${row.why}`).rejects.toThrow(row.fails);
          break;
        }
        await shown;
      }
      await output("The output continues");

      // With no fault, the texts in the display font show in full in the layout, and Outputs has a region of its own.
      if (!row.fails) {
        expect.soft(await cutDisplay(page), `each value and each tab in the display font shows in full in ${row.target}`).toEqual([]);
        const outputs = page.getByRole("region", { name: "Outputs", exact: true });
        expect.soft(await outputs.isVisible(), `the region Outputs shows in ${row.target} only when the layout is Outputs`).toBe(row.target === "Outputs");
        if (row.target === "Outputs") expect.soft(await outputs.getByTestId("outputs").count(), "the list of outputs is in the region Outputs").toBe(1);
      }
    } finally {
      udp.close();
    }
  });
}

// UI-PARTS: the check `expectStill` finds a control that moves and a control that goes. A text that lies over the controls moves none of them.
test("the check that no control moves passes when a text lies over the controls of Masters, and fails when the text pushes them away and when Release all goes", { tag: ["@UI-PARTS"] }, async ({ page, engine: ENGINE }) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await showMasters(page);
  const master = VIEWS.Masters(page).locator("> *").first();
  /** Puts a text before the first part of Masters. */
  const addBefore = (css: Record<string, string>) => () =>
    master.evaluate((part, css) => {
      const text = document.createElement("div");
      text.textContent = "Probe";
      Object.assign(text.style, css);
      part.before(text);
    }, css);
  await expectStill(page, addBefore({ position: "absolute" }), "a text lies over Masters");
  await expect(expectStill(page, addBefore({ height: "20px", flexBasis: "100%" }), "a text pushes the controls of Masters away")).rejects.toThrow(/in Masters moved at 1728 wide.*in Masters moved at 640 wide/s);
  await expect(expectStill(page, () => releaseAllOf(page).evaluate((button) => button.remove()), "Release all goes")).rejects.toThrow(/Release all in Running is gone at 1728 wide.*Release all in Running is gone at 640 wide/s);
});

/** The refusal of a command that finds no place in the queue of the engine. */
const QUEUE_FULL = "The engine's command queue is full.";

/** Makes the next command of the page, or its next choice for the session log, get the refusal QueueFull. With `after` the page hears nothing from the engine until then. */
type RefuseNext = (after?: Promise<void>) => void;

/** Call the result before a press: the command with the refusal does not go to the engine. While `says.lost` is not 0, each answer `Engine` says that the engine lost this number of records. */
async function refusing(page: Page, engine: string, says = { lost: 0 }): Promise<RefuseNext> {
  let next = false;
  let heard = Promise.resolve();
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    refuseInOrder(client, client.connectToServer(), (request) => {
      if (!next || !["Send", "Program", "SessionLog"].some((each) => each in Object(request))) return;
      next = false;
      return "refuse";
    }, () => heard, (message) => {
      const reply = Object(JSON.parse(String(message)));
      return says.lost && "Engine" in reply ? JSON.stringify({ Engine: { ...reply.Engine, lost: says.lost } }) : message;
    });
  });
  return (after = Promise.resolve()) => {
    next = true;
    heard = after;
  };
}

/** `view` shows the sentence `words` in the colour `token` of the desk: `--mute` when the view has nothing to show, `--danger` for a refusal. */
async function expectSentence(view: Locator, words: string, token: "--mute" | "--danger", where: string) {
  const sentence = view.getByText(words, { exact: true });
  await expect(sentence, `"${words}" shows in ${where}`).toBeInViewport({ ratio: 1 });
  const [own, wanted] = await sentence.evaluate((element, token) => {
    const probe = document.createElement("i");
    probe.style.color = `var(${token})`;
    element.append(probe);
    const colours = [getComputedStyle(element).color, getComputedStyle(probe).color];
    probe.remove();
    return colours;
  }, token);
  expect(own, `"${words}" has the colour ${token} in ${where}`).toBe(wanted);
}

/** Groups of the garage rig with their fixtures. Fixture 1 is the Mover, which Cue stack 1 has at full. */
const GROUPS: Array<{ name: string; fixtures: number[] }> = [
  { name: "Matrix", fixtures: [6, 7, 8, 9] },
  { name: "Movers", fixtures: [1] },
  { name: "Washes and UV", fixtures: [3] },
  { name: "Ball and Strobe above the dance floor", fixtures: [4, 5] },
  { name: "All", fixtures: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
  { name: "Haze", fixtures: [2] },
];

/** The engine stores `groups`, and adds a group master for each of `masters`. */
async function addGroups(engine: string, groups: typeof GROUPS, masters: string[]) {
  for (const { name, fixtures } of groups) expect(await send(engine, { SetGroup: { name, members: fixtures.map((fixture) => ({ Fixture: { fixture } })) } })).toBe("Accepted");
  for (const group of masters) expect(await send(engine, { AddGroupMaster: { group } })).toBe("Accepted");
}

/** What the operator does in a view that is built from the parts of the kit. */
type PartsWork = {
  page: Page;
  view: Locator;
  engine: string;
  network: Network;
  /** The region of the view has 1 row. */
  strip: boolean;
  /** "Running in a region", or "Running in a strip". */
  where: string;
  /** Shows the layout with the view again, and reads it. */
  back: () => Promise<void>;
  /** The bytes of the output are the bytes of Cue stack 1, which plays, or they are not. */
  plays: (same: boolean, why: string) => Promise<void>;
  /** A press that the engine refuses: the refusal shows in the view, no control moves and the output stays. */
  refused: (press: () => Promise<void>, says: string) => Promise<void>;
  refuseNext: RefuseNext;
  /** What the next answers `Engine` say about lost records. */
  says: { lost: number };
};

type PartsRow = {
  view: DataView | "Song list" | "Phases" | "Timeline" | "Engine";
  /** The view is a canvas: its body has a drawing of its own, and the rest of its frame is the frame of each view. */
  canvas?: true;
  /** More tags of the test of the row. */
  tag?: string[];
  /** Another view at the right of it, where the operator selects fixtures. */
  beside?: DataView;
  /** The view under it. It is Execute when the row names no other one. */
  under?: DataView;
  /** Layouts of the desk that have the view. */
  layouts: Array<Layout | "Song" | "Engine">;
  /** The controls of the view that show in full with no scroll in each of these layouts in a window of 1280 x 720. */
  shows: (view: Locator) => Locator[];
  why: string;
  work: (desk: PartsWork) => Promise<void>;
};

const buttonIn = (view: Locator, name: string) => view.getByRole("button", { name, exact: true });

/** The songs of the test: 3 files of `.music/`, as `song-add-folder.spec.ts` takes them. The folder of the owner has more. */
const SONGS = [
  "CamelPhat, Elderbrook, ARTBAT - Cola (ARTBAT Extended Remix) 2025 [125 F Minor].mp3",
  "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3",
  "Ugo Banchi - Deep Control (Original Mix) 2025 [127 D Major].mp3",
];

/** What Phases and the Timeline say with no open song. */
const NO_SONG = "No song is open. Press a song of the Song list.";

/** The engine adds the song `file` to the Song list. */
async function addSong(engine: string, file: string) {
  const added = await fetch(`http://${engine}/test/add-folder`, { method: "POST", body: resolve(".music", file) });
  expect(added.ok, `the engine adds ${file}`).toBe(true);
}

/** The controls that a cell of Execute can hold, in row 1 from column 2 on. */
const CELL_CONTROLS: Array<Extract<Command, { PutControl: unknown }>["PutControl"]["control"]> = ["TapTempo", { XyPad: { group: "Movers" } }, { ColourPalettes: { group: "Movers" } }, { GroupMaster: { group: "Movers" } }, { Speed: { stack: 1 } }];

/** The name of Cue stack 1 with Cue timing, in its cell of Execute. */
const nameIn = (view: Locator) => view.getByRole("button", { name: /^Cue stack 1\b/ });

/** What is in the cells of 1 by 1, and the sides of its cell that it fills with no free room between, because each target stays as large as its cell permits (EXECUTE-LOOK). */
const CELL_PLACES: Array<{ what: string; places: (view: Locator) => Locator[]; fills: Array<"width" | "height"> }> = [
  { what: "the name of Cue stack 1", places: (view) => [nameIn(view)], fills: ["width"] },
  { what: "Go and Back", places: (view) => ["Go", "Back"].map((name) => buttonIn(view, name)), fills: ["width"] },
  { what: "the name of Cue stack 1 and Go", places: (view) => [nameIn(view), buttonIn(view, "Go")], fills: ["height"] },
  { what: "Tap", places: (view) => [buttonIn(view, "Tap")], fills: ["width", "height"] },
  { what: "the XY pad", places: (view) => [view.getByLabel(/^XY pad of Movers\b/)], fills: ["width", "height"] },
  { what: "a colour palette", places: (view) => [buttonIn(view, "Warm")], fills: ["width"] },
  { what: "the speeds and the name over them", places: (view) => [view.locator(".execute-speed-name"), ...["Half", "Normal", "Double"].map((name) => buttonIn(view, name))], fills: ["width", "height"] },
];

/**
 * The texts in the cells of `CELL_CONTROLS` and in the cell of Cue stack 1, with the letters of each one in a cell of 114 px or more. In a narrower cell a name is 13 px in the narrow letters (EXECUTE-NAMES).
 * Half, Normal and Double are no names: they keep their letters. The reading of the XY pad has its height of a line too.
 */
const CELL_TEXTS: Array<{ selector: string; text: string; wide: string; narrow?: string }> = [
  { selector: ".execute-button > .k-btn .k-label", text: "Cue stack 1", wide: "14px 100%" },
  { selector: ".execute-button > .k-btn .k-label", text: "Tap", wide: "14px 100%" },
  { selector: ".execute-master > .k-fader > .k-fader-label", text: "Group master of Movers", wide: "12px 100%" },
  { selector: ".execute-speed-name", text: "Cue stack 1", wide: "10px 100%" },
  { selector: ".execute-pad .k-xy-read", text: "XY pad of Movers", wide: "11px 100% 12px", narrow: "13px 62% 14px" },
  { selector: ".execute-palettes .k-label", text: "Warm", wide: "13px 100%" },
  { selector: ".execute-speeds .k-label", text: "Normal", wide: "10px 100%", narrow: "10px 100%" },
];

/** Each text of a cell of Execute has the letters of the width of its cell. */
async function expectCellTexts(view: Locator, where: string) {
  for (const { selector, text, wide, narrow = "13px 62%" } of CELL_TEXTS) {
    const each = view.locator(selector).filter({ hasText: text });
    await expect(each).toHaveCount(1);
    const { width, letters } = await each.evaluate((element, line) => {
      const { fontSize, fontStretch, lineHeight } = getComputedStyle(element);
      return { width: element.closest('[role="gridcell"]')!.getBoundingClientRect().width, letters: [fontSize, fontStretch, ...(line ? [lineHeight] : [])].join(" ") };
    }, selector.endsWith(".k-xy-read"));
    expect.soft(letters, `the letters of "${text}" in a cell of ${Math.round(width)} px ${where}`).toBe(width < 114 ? narrow : wide);
  }
}

/** The palette buttons of a cell: their heights, and how many of them show in full in the cell. */
const palettesIn = (view: Locator) =>
  view.locator(".execute-palettes").evaluate((box) => {
    const areas = [box.closest('[role="gridcell"]')!, box.querySelector('[role="group"]')!].map((each) => each.getBoundingClientRect());
    const buttons = [...box.querySelectorAll("button")].map((button) => button.getBoundingClientRect());
    return {
      heights: [...new Set(buttons.map(({ height }) => height))],
      shown: buttons.filter((button) => areas.every((area) => button.top >= area.top - 1 && button.bottom <= area.bottom + 1)).length,
    };
  });

/** The px of the side of `cell` that no one of `boxes` covers. */
function freeRoom(cell: Rect, boxes: Rect[], side: "width" | "height") {
  const [from, to] = side === "width" ? (["left", "right"] as const) : (["top", "bottom"] as const);
  let [free, end] = [0, cell[from]];
  for (const box of [...boxes].sort((a, b) => a[from] - b[from])) {
    free += Math.max(0, box[from] - end);
    end = Math.max(end, box[to]);
  }
  return free + Math.max(0, cell[to] - end);
}

/** The views that are built from the parts of the kit. */
const PARTS_ROWS: PartsRow[] = [
  {
    view: "Running",
    layouts: ["Show", "Song"],
    shows: (view) => [buttonIn(view, "Release all"), buttonIn(view, "Stop")],
    why: "a refused Stop shows over the list and Cue stack 1 plays on, then Stop ends it and the view says that no cue stack runs",
    async work({ page, view, where, back, plays, refused, refuseNext }) {
      const [stop, items] = [buttonIn(view, "Stop"), view.getByRole("listitem")];
      await expect(items, `Cue stack 1 plays: ${where}`).toHaveCount(1);
      refuseNext();
      await refused(() => stop.click(), QUEUE_FULL);
      await expect(items).toHaveCount(1);
      await stop.click();
      await plays(false, `Stop ends Cue stack 1: ${where}`);
      await expect(items).toHaveCount(0);
      await expectSentence(view, "No cue stack runs.", "--mute", where);
      await back();
      await toggle(VIEWS.Execute(page).getByRole("button", { name: /^Cue stack 1\b/ }), true);
      await expect(items).toHaveCount(1);
      await expect(view.getByText("No cue stack runs.")).toHaveCount(0);
    },
  },
  {
    view: "Why",
    layouts: ["Patch"],
    shows: () => [],
    why: "it says to select a channel, then it shows the lines of channel 1/6",
    async work({ page, view, where, back }) {
      await expectSentence(view, "Select a channel on the universe grid.", "--mute", where);
      await showLayout(page, "Patch");
      await VIEWS.Patch(page).getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: `1/${SPOT}`, exact: true }).click();
      await expect(view.getByLabel("Cue stack", { exact: true })).toHaveText("Cue stack 1");
      await back();
      for (const [label, text] of [["Channel", `1/${SPOT}`], ["Fixture", "Mover"], ["Cue stack", "Cue stack 1"]]) await expect(view.getByLabel(label, { exact: true }), `the line ${label} of ${where}`).toHaveText(text);
    },
  },
  {
    view: "Show file",
    layouts: ["Outputs"],
    shows: (view) => ["New…", "Open…", "Save as…"].map((name) => buttonIn(view, name)),
    why: "an empty path and a file that is not there are refused, a path keeps its space, and the refusal goes with Cancel",
    async work({ view, where, back, refused }) {
      await expect(view.getByRole("status")).toHaveText("Autosave on");
      await buttonIn(view, "Open…").click();
      const path = view.getByRole("textbox", { name: "Show file", exact: true });
      await refused(() => buttonIn(view, "Open").click(), "Type the path");
      // The operator corrects a path: the space at its end stays while the next word is not there.
      await path.pressSequentially("/no/such x");
      await path.press("Backspace");
      await path.pressSequentially("folder/Club.bossylights");
      await expect(path, `the path keeps its space: ${where}`).toHaveValue("/no/such folder/Club.bossylights");
      await refused(() => buttonIn(view, "Open").click(), "The desk could not read the show file.");
      await buttonIn(view, "Cancel").click();
      await expect(view.getByRole("alert"), `the refusal goes with Cancel: ${where}`).toHaveCount(0);
      await expect(buttonIn(view, "Open…")).toBeVisible();
      await back();
    },
  },
  {
    view: "Attribute",
    layouts: ["Programmer"],
    shows: (view) => ATTRIBUTES.map((name) => view.getByRole("tab", { name, exact: true })),
    why: "a press on Colour moves no attribute",
    async work({ page, view, where }) {
      const pick = async (name: string) => {
        const tab = view.getByRole("tab", { name, exact: true });
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
      };
      await expectStill(page, () => pick("Colour"), `a press on Colour: ${where}`);
      await pick("Intensity");
    },
  },
  {
    view: "Fixture selection",
    layouts: ["Programmer"],
    shows: (view) => [view.getByRole("searchbox", { name: "Search", exact: true }), ...["Mover", "Haze", "UV wash", "Ball", "Strobe", "LED Matrix line 1", "LED Matrix line 2"].map((name) => buttonIn(view, name))],
    why: "a search that finds nothing says so, a press on a fixture moves no control, and a refused palette shows over the fixtures and changes no DMX value, then the palette changes the colour of the Mover",
    async work({ page, view, engine, strip, where, back, plays, refused, refuseNext }) {
      const [search, mover, warm] = [view.getByRole("searchbox", { name: "Search", exact: true }), buttonIn(view, "Mover"), buttonIn(view, "Warm")];
      await search.fill("no such name");
      await expectSentence(view, "No name has this text.", "--mute", where);
      await back();
      await search.fill("");
      await expect(view.getByText("No name has this text.")).toHaveCount(0);
      await expectStill(page, () => selectFixture(mover), `a press on the Mover: ${where}`);
      await search.fill("Warm");
      refuseNext();
      await refused(() => warm.click(), QUEUE_FULL);
      await warm.click();
      await plays(false, `the palette Warm changes the Mover: ${where}`);
      await expect(view.getByRole("alert"), `the refusal goes with the next press: ${where}`).toHaveCount(0);
      await search.fill("");
      await releaseOf(page).click();
      if (!strip) return;
      await addGroups(engine, GROUPS, []);
      await showLayout(page, "Programmer");
      await toggle(learnOf(page), true);
      await expect(buttonIn(view, "All"), "the group All shows with no scroll in the layout Programmer while Learn is on").toBeInViewport({ ratio: 1 });
      await toggle(learnOf(page), false);
    },
  },
  {
    view: "Visualizer",
    layouts: ["Show"],
    shows: (view) => [view.getByRole("img", { name: "Mover", exact: true })],
    why: "each fixture shows, also in a low region, and the head has the frames per second and the frame time",
    async work({ view, engine, strip, where }) {
      if (strip) return;
      await expect(view.getByRole("img")).toHaveCount((await query(engine)).patch.length);
      await expect(view.locator(".k-view-head").getByText(DRAWING), `the reading in the head: ${where}`).toBeInViewport({ ratio: 1 });
    },
  },
  {
    view: "Masters",
    layouts: ["Show"],
    shows: (view) => [buttonIn(view, "Add group master")],
    why: "a refused Add group master and a refused fader show over the faders and change no DMX value, then the group master of Stage lowers the Mover, and Remove group master gives it back; with 6 group masters in the layout Show, a press at the right side of a fader moves this fader only",
    async work({ page, view, engine, strip, where, plays, refused, refuseNext }) {
      expect(await send(engine, { SetGroup: { name: "Stage", members: [{ Fixture: { fixture: 1 } }] } })).toBe("Accepted");
      const fader = view.getByRole("slider", { name: "Group master of Stage" });
      // A strip has the faders and no choice of a group (A 82).
      if (strip) expect(await send(engine, { AddGroupMaster: { group: "Stage" } })).toBe("Accepted");
      else {
        const [stage, add] = [view.getByRole("radio", { name: "Stage", exact: true }), buttonIn(view, "Add group master")];
        await stage.click();
        await expect(stage).toHaveAttribute("aria-checked", "true");
        refuseNext();
        await refused(() => add.click(), QUEUE_FULL);
        await expect(fader).toHaveCount(0);
        await add.click();
        await expect(view.getByRole("alert"), `the refusal goes with the next press: ${where}`).toHaveCount(0);
      }
      await expect(fader).toHaveAttribute("aria-valuenow", "100");
      refuseNext();
      await refused(() => fader.press("PageDown"), QUEUE_FULL);
      await expect(fader).toHaveAttribute("aria-valuenow", "100");
      await fader.press("PageDown");
      await plays(false, `the group master of Stage lowers the Mover: ${where}`);
      await expect(view.getByRole("alert"), `the refusal goes with the next press: ${where}`).toHaveCount(0);
      await fader.press("End");
      await plays(true, `the group master of Stage gives the Mover back: ${where}`);
      if (strip) return;
      await buttonIn(view, "Remove group master").click();
      await againOf(view, "Group master of Stage").click();
      await expect(fader).toHaveCount(0);

      // With 6 group masters in the layout Show no fader lies over the next one: a drag at the right side of a fader lowers its group only.
      await showMasters(page);
      await addGroups(engine, GROUPS, GROUPS.map(({ name }) => name));
      const faders = view.getByRole("slider");
      await expect(faders).toHaveCount(GROUPS.length);
      for (const { name, fixtures } of GROUPS) {
        const own = view.getByRole("slider", { name: `Group master of ${name}`, exact: true });
        await own.scrollIntoViewIfNeeded();
        const { x, y, width } = (await own.boundingBox())!;
        await page.mouse.move(x + width - 4, y + 8);
        await page.mouse.down();
        await page.mouse.move(x + width - 4, y + 28);
        await page.mouse.up();
        await expect(own, `a drag at the right side of the group master of ${name} moves it`).not.toHaveAttribute("aria-valuenow", "100");
        await expect(view.locator('[role="slider"][aria-valuenow="100"]'), `a drag at the right side of the group master of ${name} moves no other group master`).toHaveCount(GROUPS.length - 1);
        await plays(!fixtures.includes(1), `the group master of ${name} lowers its own fixtures only`);
        await own.press("End");
        await plays(true, `the group master of ${name} gives its fixtures back`);
      }
      for (const { name } of GROUPS) expect(await send(engine, { RemoveGroupMaster: { group: name } })).toBe("Accepted");
      await expect(faders).toHaveCount(0);
    },
  },
  {
    view: "Outputs",
    layouts: ["Outputs"],
    shows: (view) => [
      view.getByRole("radio", { name: "DDP", exact: true }),
      ...["IP address", "First universe", "Number of universes"].map((name) => view.getByRole("textbox", { name, exact: true })),
      ...["Add output", "Debug", "Remove output"].map((name) => buttonIn(view, name)),
    ],
    why: "a refused Add output and a refused Remove output show at one place over the view and change no DMX value, and Debug shows the DMX values and moves no control",
    async work({ page, view, engine, network, where, back, plays, refused, refuseNext }) {
      const { address } = await network.plug("Second");
      // The desk finds the device and offers it in Output. It comes before the places are read.
      await expect(view.getByRole("radio", { name: `DDP ${address}`, exact: true })).toHaveCount(1);
      expect(await send(engine, { SetOutput: { output: OUTPUT + 1, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 2, count: 1 }, rate: null } })).toBe("Accepted");
      // The line of the second output is under the line of the first one: what comes with the first line must not move it.
      const lines = page.getByTestId("outputs").getByRole("listitem");
      await expect(lines).toHaveCount(2);
      await view.getByRole("textbox", { name: "IP address", exact: true }).fill(address);
      await view.getByRole("textbox", { name: "First universe", exact: true }).fill("3");
      refuseNext();
      await refused(() => buttonIn(view, "Add output").click(), QUEUE_FULL);
      const place = await rectOf(view.getByRole("alert"));
      await expect(lines).toHaveCount(2);
      await buttonIn(lines.first(), "Remove output").click();
      await expect(view.getByRole("alert"), `the refusal goes with the next press: ${where}`).toHaveCount(0);
      refuseNext();
      await lines.first().getByRole("button", { name: /^Press again to remove / }).click();
      await expect(view.getByRole("alert"), `the refusal of Remove output: ${where}`).toHaveText(QUEUE_FULL);
      expect(await rectOf(view.getByRole("alert")), `each refusal of the view shows at one place: ${where}`).toEqual(place);
      await expect(lines).toHaveCount(2);
      await plays(true, `a refused Remove output changes no DMX value: ${where}`);
      const debug = buttonIn(lines.first(), "Debug");
      const spot = view.getByTestId(`debug-${OUTPUT}`).locator(`[data-channel="1/${SPOT}"]`);
      await expectStill(
        page,
        async () => {
          await toggle(debug, true);
          await expect(spot, `the DMX values of the output: ${where}`).toHaveAttribute("data-value", "255");
        },
        `a press on Debug: ${where}`,
      );
      await back();
      await plays(true, `Debug changes no DMX value: ${where}`);
      await toggle(debug, false);
      await expect(spot).toHaveCount(0);
    },
  },
  {
    view: "Song list",
    layouts: ["Song"],
    shows: (view) => [buttonIn(view, "Add folder")],
    why: "the 3 songs show with no scroll in the layout Song before a song is open, the opening of a song moves no control, Play, Pause, PERFORM and Jump show with no scroll in the layout Song, and one scroll reaches the songs and the decks",
    async work({ page, view, engine, strip, where, back, plays }) {
      for (const file of SONGS) await addSong(engine, file);
      // The name of the button of a song is its title and its length.
      const songs = view.getByRole("button", { name: / \d+:\d\d$/ });
      await expect(songs).toHaveCount(3);
      if (!strip) {
        await showLayout(page, "Song");
        for (const song of await songs.all()) await expect(song, "a song shows with no scroll in the layout Song before a song is open").toBeInViewport({ ratio: 1 });
        const [add, folder] = [buttonIn(view, "Add folder"), view.getByRole("textbox", { name: "Folder on the engine", exact: true })];
        await add.click();
        for (const control of [folder, add]) await expect(control, "Add folder and its field show with no scroll in the layout Song while the field is open").toBeInViewport({ ratio: 1 });
        await folder.fill(resolve(".music", SONGS[0]));
        await folder.press("Enter");
        await expect(folder).toHaveCount(0);
        await back();
      }
      const titles = (await query(engine)).songs.map((song) => (song as unknown as { title: string }).title);
      const open = page.getByLabel("Open song", { exact: true });
      for (const at of [0, 1]) {
        await expectStill(
          page,
          async () => {
            await songs.nth(at).click();
            await expect(open.getByText(titles[at], { exact: true })).toBeVisible();
          },
          `the opening of a song: ${where}`,
        );
        await back();
        await plays(true, `the opening of a song changes no DMX value: ${where}`);
      }
      await showLayout(page, "Song");
      for (const control of [...["Play", "Pause", "PERFORM"].map((name) => buttonIn(open, name)), open.getByRole("textbox", { name: "Jump", exact: true })]) {
        await expect(control, "a control of the open song shows with no scroll in the layout Song").toBeInViewport({ ratio: 1 });
      }
      const period = await view.getByRole("spinbutton", { name: "Report period", exact: true }).elementHandle();
      const one = await songs.first().evaluate((song, period) => {
        const scrollerOf = (element: Element) => {
          let part = element.parentElement;
          while (part && !/auto|scroll/.test(getComputedStyle(part).overflowY)) part = part.parentElement;
          return part;
        };
        return scrollerOf(song) === scrollerOf(period!);
      }, period);
      expect(one, "one scroll reaches the songs and the decks in the layout Song").toBe(true);
      await back();
    },
  },
  {
    view: "Patch",
    tag: ["@UI-EXECUTE"],
    layouts: ["Patch"],
    shows: (view) => [
      view.getByRole("searchbox", { name: "Fixture type", exact: true }),
      ...["Universe", "Address", "Name", "Quantity", "Columns", "Rows"].map((name) => view.getByRole("textbox", { name, exact: true })),
      ...["Add fixture", "Move fixture", "Fixture options", "Remove fixture", "Add pixel panel"].map((name) => buttonIn(view, name)),
      ...["RGB", "RGBW"].map((name) => view.getByRole("radio", { name, exact: true })),
      ...["1/192", "1/224"].map((name) => view.getByRole("gridcell", { name, exact: true })),
    ],
    why: "a search, a pick of a type and Fixture options show in the side and move no control, Add fixture comes after the types and the modes, a refused Add fixture changes no DMX value, and a lower Maximum intensity lowers the Mover",
    async work({ page, view, where, back, plays, refused, refuseNext }) {
      const side = slotOf(page, "Patch", "side");
      const search = side.getByRole("searchbox", { name: "Fixture type", exact: true });
      const [types, options] = [side.getByRole("listbox", { name: "Fixture types", exact: true }).getByRole("option"), side.getByRole("region", { name: "Options of Mover", exact: true })];
      const [modes, open] = [side.getByRole("radiogroup", { name: "Mode", exact: true }), buttonIn(view, "Fixture options")];
      await expectStill(
        page,
        async () => {
          await search.fill("Analogue Dimmer");
          await expect(types).toHaveCount(1);
        },
        `a search: ${where}`,
      );
      await back();
      await expectStill(
        page,
        async () => {
          await types.click();
          await expect(types).toHaveAttribute("aria-selected", "true");
          await expect(modes).toHaveCount(1);
        },
        `a pick of a type: ${where}`,
      );
      await back();
      await view.getByRole("textbox", { name: "Universe", exact: true }).fill("1");
      await view.getByRole("textbox", { name: "Address", exact: true }).fill("200");
      refuseNext();
      await refused(() => buttonIn(view, "Add fixture").click(), QUEUE_FULL);
      // A strip has no room for the universe grid, so the operator selects the Mover in the layout Patch.
      await showLayout(page, "Patch");
      await search.fill("Cameo");
      await expect(types).toHaveCount(3);
      for (const type of await types.all()) await expect(type, "a type that the search found shows with no scroll in the layout Patch").toBeInViewport({ ratio: 1 });
      await types.first().click();
      await expect(modes.getByRole("radio")).toHaveCount(7);
      for (const mode of await modes.getByRole("radio").all()) await expect(mode, "a mode of the picked type shows with no scroll in the layout Patch").toBeInViewport({ ratio: 1 });
      const add = buttonIn(side, "Add fixture");
      await expect(add, "Add fixture shows with no scroll beside the types and the modes in the layout Patch").toBeInViewport({ ratio: 1 });
      expect(await modes.evaluate((choice, button) => Boolean(choice.compareDocumentPosition(button!) & Node.DOCUMENT_POSITION_FOLLOWING), await add.elementHandle()), "Add fixture comes after the modes").toBe(true);
      const share = await view.evaluate((part) => part.querySelector('[role="grid"]')!.getBoundingClientRect().width / part.getBoundingClientRect().width);
      expect(share, "the universe grid has 3 quarters of the width of its view or more, so a channel can be read and pressed as before").toBeGreaterThan(0.75);
      await view.getByRole("gridcell", { name: `1/${SPOT}`, exact: true }).click();
      await toggle(open, true);
      await expect(options.getByRole("textbox", { name: "Name", exact: true }), "a press on Fixture options scrolls to the options, also under the types and the modes of a search").toBeInViewport({ ratio: 1 });
      await toggle(open, false);
      await back();
      await expectStill(
        page,
        async () => {
          await toggle(open, true);
          await expect(options).toBeVisible();
        },
        `a press on Fixture options: ${where}`,
      );
      await back();
      const exclude = buttonIn(options, "Exclude from Blackout");
      refuseNext();
      await refused(() => exclude.click(), QUEUE_FULL);
      await expect(exclude).toHaveAttribute("aria-pressed", "false");
      const most = options.getByRole("textbox", { name: "Maximum intensity", exact: true });
      for (const percent of [50, 100]) {
        await most.fill(String(percent));
        await most.press("Enter");
        await plays(percent === 100, `the Maximum intensity of the Mover is ${percent}: ${where}`);
      }
      await toggle(open, false);
      await expect(options).toHaveCount(0);
    },
  },
  {
    view: "Programmer",
    tag: ["@UI-EXECUTE"],
    beside: "Fixture selection",
    layouts: ["Programmer"],
    shows: (view) => [
      view.getByRole("slider", { name: "Intensity", exact: true }),
      ...["Group name", "Fade"].map((name) => view.getByRole("textbox", { name, exact: true })),
      ...["Store group", "Record", "Update", "Release"].map((name) => buttonIn(view, name)),
      ...["Changed attributes", "Touched fixtures", "Full output"].map((name) => view.getByRole("radio", { name, exact: true })),
    ],
    why: "a press on a fixture, on a group and on a cell of its grid moves no control, a refused Store group changes no DMX value, and a lower Intensity lowers the Mover until Release",
    async work({ page, view, engine, strip, where, back, plays, refused, refuseNext }) {
      // The Mover and the UV wash each have an intensity, so the fader stays when a press on a cell takes the Mover out of the selection.
      expect(await send(engine, { SetGroup: { name: "Stage", members: [{ Fixture: { fixture: 1 } }, { Fixture: { fixture: 3 } }] } })).toBe("Accepted");
      const fixtures = VIEWS["Fixture selection"](page);
      const [stage, grid, move] = [buttonIn(fixtures, "Stage"), view.getByRole("grid", { name: "Stage", exact: true }), buttonIn(view, "Move fixture")];
      await expect(stage).toBeVisible();
      await expectStill(page, () => selectFixture(buttonIn(fixtures, "Mover")), `a press on the Mover: ${where}`);
      await back();
      // A strip has no room for the 2D preview. A press on a fixture in it changes nothing.
      const drawn = view.getByRole("group", { name: "2D preview", exact: true }).getByRole("img", { name: /^UV wash\b/ });
      if (!strip) {
        await drawn.click();
        await expect(buttonIn(fixtures, "UV wash")).toHaveAttribute("aria-pressed", "false");
        await expect(buttonIn(fixtures, "Mover")).toHaveAttribute("aria-pressed", "true");
        await plays(true, `a press on a fixture of the 2D preview changes no DMX value: ${where}`);
      }
      await expectStill(page, () => view.getByRole("textbox", { name: "Group name", exact: true }).fill("Front"), `the name of a new group: ${where}`);
      refuseNext();
      await refused(() => buttonIn(view, "Store group").click(), QUEUE_FULL);
      await expect(buttonIn(fixtures, "Front")).toHaveCount(0);
      const intensity = view.getByRole("slider", { name: "Intensity", exact: true });
      await intensity.press("PageDown");
      await plays(false, `the Intensity of the programmer lowers the Mover: ${where}`);
      await buttonIn(view, "Release").click();
      await plays(true, `Release gives the Mover back to Cue stack 1: ${where}`);
      await expectStill(
        page,
        async () => {
          await stage.click();
          await expect(move).toBeVisible();
        },
        `a press on the group Stage: ${where}`,
      );
      await back();
      // A strip has no room for the grid of the group.
      if (strip) return expect(grid).toBeHidden();
      await expectStill(
        page,
        async () => {
          await grid.getByRole("gridcell", { name: "Column 1, row 1", exact: true }).click();
          await expect(move.getByText("Select a free cell", { exact: true }).filter({ visible: true })).toHaveCount(1);
        },
        `a press on a cell of the group Stage: ${where}`,
      );
    },
  },
  {
    view: "Execute",
    canvas: true,
    tag: ["@UI-EXECUTE", "@SMALL-REST", "@PAGE-TABS", "@EXECUTE-NAMES"],
    under: "Masters",
    layouts: ["Show", "Song"],
    shows: (view) => [...[1, 2].flatMap((row) => [1, 2, 3, 4, 5, 6, 7, 8].map((column) => view.getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true }))), buttonIn(view, "Move"), view.getByRole("tab", { name: "Page 1", exact: true })],
    why: "2 rows of cells, Move and the page show with no scroll in the layout Song too, and each tool in the layout Show, the press places in a cell fill it and Go is twice as wide as Back, Add page covers no page, the names in a cell narrower than 114 px are 13 px in the narrow letters, the palette buttons are 44 px only in a cell that then shows all of them, a press on Cue stack 1 ends it and starts it and moves no control, and a refused press shows over the cells",
    async work({ page, view, engine, strip, where, back, plays, refused, refuseNext }) {
      const tools = slotOf(page, "Execute", "tools");
      if (!strip) {
        await addGroups(engine, GROUPS, ["Movers"]);
        for (const [at, control] of CELL_CONTROLS.entries()) expect(await send(engine, { PutControl: { page: 1, cell: [at + 2, 1], control } })).toBe("Accepted");
        expect(await send(engine, { SetTiming: { stack: 1, timing: "Cue" } })).toBe("Accepted");
        const edge = await page.evaluate(() => 2 * parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rule")));
        for (const layout of ["Song", "Show"] as const) {
          await toggle(barOf(page).getByRole("button", { name: layout, exact: true }), true);
          for (const { what, places, fills } of CELL_PLACES) {
            const parts = places(view);
            for (const part of parts) await expect(part, what).toHaveCount(1);
            const cell = await rectOf(parts[0].locator('xpath=ancestor::*[@role="gridcell"]'));
            const boxes = await Promise.all(parts.map(rectOf));
            for (const side of fills) expect.soft(freeRoom(cell, boxes, side), `${what} fills the ${side} of its cell in the layout ${layout}, and only the edge of the cell is free`).toBeLessThanOrEqual(edge + 1);
          }
          // Go has two thirds of the room, so a small miss does not press Back (A 244). Back has room for its word.
          const [go, step] = await Promise.all(
            ["Go", "Back"].map((name) =>
              buttonIn(view, name).evaluate((button) => {
                const words = document.createRange();
                words.selectNodeContents(button);
                return { room: button.clientWidth, words: words.getBoundingClientRect().width };
              }),
            ),
          );
          expect.soft(go.room, `Go is twice as wide as Back in the layout ${layout}`).toBeGreaterThanOrEqual(2 * step.room - 1);
          for (const { room, words } of [go, step]) expect.soft(words, `the words of Go and Back show in full in the layout ${layout}`).toBeLessThanOrEqual(room + 1);
          const [palette, name] = [await rectOf(buttonIn(view, "Warm")), await rectOf(nameIn(view))];
          expect.soft(palette.bottom - palette.top, `a colour palette is as high as the name of a cue stack with Cue timing in the layout ${layout}`).toBeGreaterThanOrEqual(name.bottom - name.top - 1);
          const [track, tool] = [await rectOf(view.getByRole("slider", { name: "Group master of Movers", exact: true })), await rectOf(buttonIn(tools, "Move"))];
          expect.soft(track.right - track.left, `the track of a group master is as wide as a tool is high in the layout ${layout}`).toBeGreaterThanOrEqual(tool.bottom - tool.top);
        }
        await checkLayout(page, "Execute in the layout Show");
        for (const tool of [...["Move", "Cue stack options", "Page options", "Remove", "Used by"].map((name) => buttonIn(tools, name)), tempoOf(page)]) await expect(tool, "a tool of Execute shows with no scroll in the layout Show").toBeInViewport({ ratio: 1 });

        // With 9 pages the tabs do not fit in the line. Each page is reached, its tab shows in full, and Add page is after the tabs. It is the same when the region at the right edge makes Execute narrower.
        for (let pages = 2; pages <= 9; pages += 1) expect(await send(engine, "AddPage")).toBe("Accepted");
        expect(await send(engine, { SetPageName: { page: 2, name: "Breakdown and long intro" } })).toBe("Accepted");
        const [pages, add] = [tools.getByRole("tablist", { name: "Page", exact: true }), buttonIn(tools, "Add page")];
        await expect(pages.getByRole("tab")).toHaveCount(9);
        for (const options of [false, true]) {
          if (options) await toggle(buttonIn(tools, "Page options"), true);
          for (const name of ["Page 9", "Breakdown and long intro", "Page 1"]) {
            const tab = pages.getByRole("tab", { name, exact: true });
            await tab.click();
            await expect(tab).toHaveAttribute("aria-selected", "true");
            await expect(tab, `the tab of the page that shows is in the line, with the Page options ${options ? "open" : "closed"}`).toBeInViewport({ ratio: 1 });
            expect((await rectOf(pages)).right, `Add page covers no tab, with the Page options ${options ? "open" : "closed"}`).toBeLessThanOrEqual((await rectOf(add)).left);
          }
        }
        await toggle(buttonIn(tools, "Page options"), false);
        for (let last = 9; last >= 2; last -= 1) expect(await send(engine, { RemovePage: { page: last } })).toBe("Accepted");
        await expect(pages.getByRole("tab")).toHaveCount(1);

        const size = page.viewportSize()!;
        const inWindow = async (layout: "Song" | "Show", window: { width: number; height: number }) => {
          await page.setViewportSize(window);
          await toggle(barOf(page).getByRole("button", { name: layout, exact: true }), true);
          await fitted(page);
        };
        // The cells are 64 px wide in the layout Song, and 113 and 117 px in the layout Show: both sides of 114 px.
        for (const [layout, width, narrow] of [["Song", 1280, true], ["Show", 1232, true], ["Show", 1280, false]] as const) {
          await inWindow(layout, { width, height: 720 });
          const cell = await nameIn(view).locator('xpath=ancestor::*[@role="gridcell"]').boundingBox();
          expect(cell!.width < 114, `the cells are ${narrow ? "" : "not "}narrower than 114 px in the layout ${layout} at ${width} px`).toBe(narrow);
          await expectCellTexts(view, `in the layout ${layout} at ${width} px`);
          await expect.soft(checkLayout(page, `Execute in the layout ${layout} at ${width} px`)).resolves.toBeUndefined();
          // With Cue stack 1 on a fader, the name of the fader is a name too.
          expect(await send(engine, { SetPlayback: { stack: 1, playback: "Fader" } })).toBe("Accepted");
          const fader = view.locator(".execute-button > .k-fader > .k-fader-label").filter({ hasText: "Cue stack 1" });
          await expect(fader).toHaveCount(1);
          const letters = await fader.evaluate((label) => `${getComputedStyle(label).fontSize} ${getComputedStyle(label).fontStretch}`);
          expect.soft(letters, `the letters of the name of the fader of Cue stack 1 in the layout ${layout} at ${width} px`).toBe(narrow ? "13px 62%" : "11.2969px 100%");
          expect(await send(engine, { SetPlayback: { stack: 1, playback: "Button" } })).toBe("Accepted");
          await expect(fader).toHaveCount(0);
        }

        // With 4 colours, and then with 8, the buttons are 44 px high only in a cell that then shows each of them. A press gives the same DMX values with each height.
        const addColours = async (colours: ReadonlyArray<readonly [string, number, number, number]>) => {
          for (const [name, red, green, blue] of colours) expect(await send(engine, { SetColourPalette: { name, red, green, blue } })).toBe("Accepted");
          await expect(buttonIn(view, colours.at(-1)![0])).toHaveCount(1);
          await fitted(page);
        };
        const lit = async () => Object.fromEntries([...(await sent(engine, OUTPUT)).bytes].flatMap((value, at) => (value ? [[at + 1, value]] : [])));
        await addColours([["Cold", 0, 0, 65535], ["Red", 65535, 0, 0], ["Green", 0, 65535, 0]]);
        for (const [layout, window, high, least] of [["Song", { width: 1280, height: 720 }, 30, 2], ["Show", { width: 1728, height: 1080 }, 44, 4], ["Show", { width: 1280, height: 720 }, 30, 4]] as const) {
          const at = `in the layout ${layout} at ${window.width} px`;
          await inWindow(layout, window);
          const { heights, shown } = await palettesIn(view);
          expect.soft(heights, `the height of the palette buttons ${at}`).toEqual([high]);
          expect.soft(shown, `the palette buttons that show in full in the cell ${at}`).toBeGreaterThanOrEqual(least);
          await buttonIn(view, "Warm").click();
          await afterEngine(lit, { message: `a press on the palette Warm ${at}` }).toEqual({ 6: 255, 8: 36, 14: 255, 16: 255, 17: 128, 21: 5 });
          await releaseOf(page).click();
          await plays(true, `Release takes the colour back ${at}`);
        }
        await inWindow("Show", { width: 1728, height: 1080 });
        await addColours([["Amber", 65535, 49151, 0], ["Cyan", 0, 65535, 65535], ["Pink", 65535, 0, 65535], ["Lime", 32768, 65535, 0]]);
        const full = await palettesIn(view);
        expect.soft(full, "8 colours do not show in the cell with buttons of 44 px, so the buttons are 30 px high and each one shows").toEqual({ heights: [30], shown: 8 });
        await page.setViewportSize(size);
        await back();
        await plays(true, `the pages and the controls in the cells change no DMX value: ${where}`);
      }
      const stack = firstStack(page);
      for (const on of [false, true]) {
        await expectStill(page, () => toggle(stack, on), `a press on Cue stack 1: ${where}`);
        await plays(on, `a press on Cue stack 1 ${on ? "starts" : "ends"} it: ${where}`);
        await back();
      }
      refuseNext();
      await refused(() => stack.click(), QUEUE_FULL);
      await expect(stack).toHaveAttribute("aria-pressed", "true");
      if (strip) return;
      const place = await rectOf(view.getByRole("alert"));
      refuseNext();
      await refused(() => buttonIn(tools, "Add page").click(), QUEUE_FULL);
      expect(await rectOf(view.getByRole("alert")), `each refusal of the view shows at one place: ${where}`).toEqual(place);
      await expect(view.getByRole("tab")).toHaveCount(1);
    },
  },
  {
    view: "Phases",
    canvas: true,
    tag: ["@UI-EXECUTE"],
    layouts: ["Song"],
    shows: (view) => ["This song, Whole song", "Show file, Intro", "This song, Intro"].map((name) => buttonIn(view, name)),
    why: "it says that no song is open, a press on a cell shows its tools in the foot and moves no control, a press on Cue stack 1 in Execute gives it to the cell and Cue stack 1 plays on, and a refused Remove shows over the table",
    async work({ page, view, where, back, plays, refused, refuseNext }) {
      await expectSentence(view, NO_SONG, "--mute", where);
      const [cell, foot] = [buttonIn(view, "Show file, Drop"), slotOf(page, "Phases", "foot")];
      await expect(cell).toHaveText("No cue stack");
      await expectStill(
        page,
        async () => {
          await toggle(cell, true);
          await expect(foot.getByRole("status")).toHaveText("Show file, Drop. Press a cue stack in Execute.");
        },
        `a press on a cell: ${where}`,
      );
      await back();
      await firstStack(page).click();
      await expect(cell).toHaveText("Cue stack 1");
      await plays(true, `Cue stack 1 goes to the cell and plays on: ${where}`);
      const remove = buttonIn(foot, "Remove Cue stack 1");
      refuseNext();
      await refused(() => remove.click(), QUEUE_FULL);
      await expect(cell).toHaveText("Cue stack 1");
      await remove.click();
      await expect(cell).toHaveText("No cue stack");
      await toggle(cell, false);
    },
  },
  {
    view: "Timeline",
    canvas: true,
    tag: ["@UI-EXECUTE"],
    layouts: ["Song"],
    shows: () => [],
    why: "it says that no song is open, its rows show with no scroll in the layout Song, a press on the time moves the Playhead and no control, and a press that PERFORM refuses shows over the rows",
    async work({ page, view, engine, strip, where, back, plays, refused }) {
      const row = (name: string) => view.getByRole("group", { name, exact: true });
      const open = page.getByLabel("Open song", { exact: true });
      // The song stays open, so the strip has it from the start.
      if (!strip) {
        await expectSentence(view, NO_SONG, "--mute", where);
        await addSong(engine, SONGS[0]);
        await showLayout(page, "Song");
        await page.getByRole("region", { name: "Song list", exact: true }).getByRole("button", { name: / \d+:\d\d$/ }).click();
        for (const name of ["Whole song", "Time and Bar", "Phases", "Cues"]) await expect(row(name), `the row ${name} shows with no scroll in the layout Song`).toBeInViewport({ ratio: 1 });
        await expect(slotOf(page, "Timeline", "foot").getByRole("button", { name: /^(Whole song|Detail)\b/ }), "the tools of the Timeline are in its foot").toHaveCount(2);
        await back();
      }
      const playhead = async () => (await query(engine)).open_song.playhead;
      const before = await playhead();
      const pressAt = (x: number) => row("Time and Bar").click({ position: { x, y: 6 } });
      await expectStill(
        page,
        async () => {
          await pressAt(strip ? 400 : 200);
          await afterEngine(playhead, { message: `a press on the time moves the Playhead: ${where}` }).not.toBe(before);
        },
        `a press on the time: ${where}`,
      );
      const now = await playhead();
      await plays(true, `a press on the time changes no DMX value of Cue stack 1: ${where}`);
      const perform = async (on: boolean) => {
        await showLayout(page, "Song");
        await toggle(buttonIn(open, "PERFORM"), on);
        await back();
      };
      await perform(true);
      await refused(() => pressAt(600), "The Playhead follows VirtualDJ. Set PERFORM off to use Play, Pause and Jump.");
      expect(await playhead(), `a refused press does not move the Playhead: ${where}`).toBe(now);
      await perform(false);
    },
  },
  {
    view: "Engine",
    canvas: true,
    tag: ["@UI-EXECUTE", "@SMALL-REST", "@ENGINE-TITLE"],
    layouts: ["Engine"],
    shows: (view) => ["Signal", "Control", "Delay", "Timeline", "Rules", "Session log"].map((name) => buttonIn(view, name)),
    why: "the findings are in the side and the timeline is in the foot, a press on a part of the graph moves no control, the choice, the collector and its state of the Session log show with no scroll, a refused choice shows over the view, and the new line Records lost in the title moves no part",
    async work({ page, view, strip, where, back, plays, refused, refuseNext, says }) {
      /** The engine then says that it lost records: the title says it, and `parts` stay at their places. In a narrow window the state of the engine has a line of its own in the title, so a new line in it makes the title higher. */
      const recordsLost = async (parts: Locator[], at: string) => {
        const line = view.getByText(/^Records lost/);
        const size = page.viewportSize()!;
        for (const width of [size.width, SMALL_WINDOW.width]) {
          await page.setViewportSize({ width, height: size.height });
          await expect(line).toHaveCount(0);
          await fitted(page);
          const before = await Promise.all(parts.map(rectOf));
          says.lost = 12345;
          await expect(view.getByText("Records lost: 12345", { exact: true }), `the title says the lost records: ${at} at ${width} px`).toBeVisible();
          await fitted(page);
          expect.soft(await Promise.all(parts.map(rectOf)), `the line Records lost moves no part: ${at} at ${width} px`).toEqual(before);
          says.lost = 0;
          await expect(line).toHaveCount(0);
        }
        await page.setViewportSize(size);
        await fitted(page);
      };
      // A strip shows what the engine says and no more, as before.
      const heading = view.getByRole("heading", { level: 3 }).first();
      if (strip) {
        await expect(heading, `the engine says how it runs: ${where}`).toBeInViewport({ ratio: 1 });
        return recordsLost([heading, view.getByRole("list", { name: "Needs of the show", exact: true })], where);
      }
      const [side, foot] = [slotOf(page, "Engine", "side"), slotOf(page, "Engine", "foot")];
      await expect(side.getByRole("complementary", { name: "Findings", exact: true })).toHaveCount(1);
      await expect(buttonIn(foot, "Live"), "the timeline is in the foot").toHaveCount(1);
      const graph = view.getByRole("group", { name: "Graph", exact: true });
      const [mover, output] = [/^Mover\b/, /^DDP to\b/].map((name) => graph.getByRole("button", { name }));
      await expectStill(
        page,
        async () => {
          await mover.click();
          await expect(side.getByRole("region", { name: "Mover", exact: true })).toHaveCount(1);
        },
        `a press on the Mover in the graph: ${where}`,
      );
      await back();
      await plays(true, `a press on the Mover in the graph changes no DMX value: ${where}`);
      const log = foot.getByRole("group", { name: "Session log", exact: true });
      const collector = foot.getByRole("textbox", { name: "Collector", exact: true });
      const state = foot.locator("dt").filter({ hasText: /^Collector$/ }).locator("xpath=following-sibling::dd[1]");
      const parts = [mover, output, graph.getByRole("button", { name: /^Engine frame\b/ })];
      await recordsLost(parts, where);
      await showLayout(page, "Engine");
      await recordsLost(parts, "Engine in the layout Engine");
      const size = page.viewportSize()!;
      const places = () => Promise.all(parts.map(rectOf));
      const there = await places();
      // The page loads in a high window, so the parts have their places in the middle of a high picture.
      await page.setViewportSize({ ...size, height: 2 * size.height });
      await page.reload();
      await showLayout(page, "Engine");
      await expect(output, "the output shows in a high window").toBeInViewport({ ratio: 1 });
      await page.setViewportSize(size);
      for (const part of [mover, output]) await expect(part, "a part shows with no scroll after the window gets lower").toBeInViewport({ ratio: 1 });
      await fitted(page);
      expect(await places(), "the parts stand where they stood in a window of this height").toEqual(there);
      await toggle(buttonIn(foot, "Session log"), true);
      for (const part of [...["Off", "Metrics", "Metrics and traces"].map((name) => buttonIn(log, name)), collector, state]) await expect(part, "a part of the Session log shows with no scroll in the layout Engine").toBeInViewport({ ratio: 1 });
      await back();
      await toggle(buttonIn(foot, "Session log"), true);
      const picked = await log.locator('[aria-pressed="true"]').textContent();
      const other = log.locator('[aria-pressed="false"]').first();
      // The refusal comes after the operator went to another tab. The press in Execute shows that the page heard the engine again.
      let hear = () => {};
      refuseNext(new Promise((resolve) => (hear = resolve)));
      await other.click();
      await toggle(buttonIn(foot, "Timeline"), true);
      hear();
      for (const on of [false, true]) await toggle(firstStack(page), on);
      await expect(view.getByRole("alert"), `a refused choice of the Session log does not lie over the Timeline: ${where}`).toHaveCount(0);
      await toggle(buttonIn(foot, "Session log"), true);
      refuseNext();
      await refused(() => other.click(), "The engine cannot write a file in the folder of the session logs.");
      await expect(log.locator('[aria-pressed="true"]'), `a refused choice stays as it was: ${where}`).toHaveText(picked!);
    },
  },
];

/** The desk with an output, the palette Warm and Cue stack 1, which has the Mover at full and plays. `open` opens the page again, `plays` compares the bytes of the output with the bytes of Cue stack 1, and `refuseNext` makes the next command of the page get the refusal QueueFull. */
async function playMover(page: Page, engine: string, network: Network) {
  const says = { lost: 0 };
  const refuseNext = await refusing(page, engine, says);
  const open = async () => {
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
  };
  await open();
  const device = await network.plug("Strip");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
  expect(await send(engine, { SetColourPalette: { name: "Warm", red: 65535, green: 32768, blue: 0 } })).toBe("Accepted");

  // The operator records Cue stack 1 with the Mover at full. It plays: the output has 255 on the two dimmer channels of the Mover.
  await showLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const mover = buttonIn(programmer, "Mover");
  await selectFixture(mover);
  await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 100);
  await buttonIn(programmer, "Record").click();
  // The line of the new cue stack stays until the programmer holds a value. So the Mover gets one, and Release gives it back to Cue stack 1. After Release a press on the Mover selects it again, and the next press takes it out: no fixture is selected.
  const newStack = programmer.getByRole("group", { name: "New cue stack", exact: true });
  await expect(newStack).toBeVisible();
  await selectFixture(mover);
  await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 50);
  await afterEngine(() => levels(engine), { message: "the programmer holds the Mover" }).toEqual(levelsOf(HALF));
  await buttonIn(programmer, "Release").click();
  await expect(newStack).toHaveCount(0);
  await selectFixture(mover);
  await toggle(mover, false);
  await showLayout(page, "Show");
  await expect(VIEWS.Running(page).getByRole("listitem")).toHaveCount(1);
  await afterEngine(() => levels(engine), { message: "Cue stack 1 plays" }).toEqual(levelsOf(FULL));
  const bytes = async () => [...(await sent(engine, OUTPUT)).bytes];
  const playing = await bytes();
  const plays = async (same: boolean, message: string) => {
    const check = afterEngine(bytes, { message });
    await (same ? check : check.not).toEqual(playing);
  };
  return { open, plays, refuseNext, says };
}

// Each view has the same frame in a region: the head, the inset, the sentence when it has nothing to show, and the refusal over its content. With 1 row it is a strip: its controls and its refusal are in the row. `showLayout` and `back` read the layout, with the rules of UI-PARTS in `e2e/layout.ts`.
// The controls that show with no scroll in a window of 1280 x 720 stay so.
for (const { view: name, canvas, tag, beside, under = "Execute", layouts, shows, why, work } of PARTS_ROWS) {
  test(`the view ${name} is ${canvas ? "a canvas in the frame of the kit" : "built from the parts of the kit"}, in a region and in a strip: ${why}`, { tag: ["@UI-PARTS", ...(tag ?? [])] }, async ({ page, engine: ENGINE, network }) => {
    const { open, plays, refuseNext, says } = await playMover(page, ENGINE, network);
    const view = page.getByRole("region", { name, exact: true });
    for (const layout of layouts) {
      await (name === "Masters" ? showMasters(page) : showLayout(page, layout));
      for (const control of shows(view)) await expect(control, `a control of ${name} shows with no scroll in the layout ${layout}`).toBeInViewport({ ratio: 1 });
    }

    for (const [own, rows] of [["Region", 4], ["Low region", 2], ["Strip", 1]] as const) {
      const where = `${name} in a ${own.toLowerCase()}`;
      const top: StoredLayout["regions"] = beside ? [{ view: name, at: [1, 1, 8, rows] }, { view: beside, at: [9, 1, 4, rows] }] : [{ view: name, at: [1, 1, 12, rows] }];
      expect(await send(ENGINE, { StoreLayout: { name: own, columns: 12, rows: 8, regions: [...top, { view: under, at: [1, rows + 1, 12, 8 - rows] }] } })).toBe("Accepted");
      await open();
      const back = async () => {
        const button = barOf(page).getByRole("button", { name: own, exact: true });
        if ((await button.getAttribute("aria-pressed")) !== "true") await toggle(button, true);
        await checkLayout(page, where);
      };
      await back();
      await expect(page.locator(`[data-view="${name}"] > .k-view${canvas ? "[data-canvas]" : ""}`), `${where} is ${canvas ? "a canvas in the frame of the kit" : "built from the parts of the kit"}`).toHaveCount(1);
      // In a low region the slots of the view have other places, and `checkLayout` read them.
      if (rows === 2) continue;
      const refused = async (press: () => Promise<void>, says: string) => {
        await expectStill(
          page,
          async () => {
            await press();
            await expect(view.getByRole("alert"), `the refusal in ${where}`).toHaveText(says);
          },
          `a refused press: ${where}`,
        );
        await expectSentence(view, says, "--danger", where);
        await back();
        await plays(true, `a refused press changes no DMX value: ${where}`);
      };
      await work({ page, view, engine: ENGINE, network, strip: rows === 1, where, back, plays, refused, refuseNext, says });
      await back();
      await plays(true, `Cue stack 1 plays at the end: ${where}`);
    }
  });
}

/** A content of the region at the right edge. */
type OptionsRow = {
  /** The name in its head. */
  content: string;
  /** The presses that show it, and the press that closes it. */
  opens: (page: Page) => Locator[];
  closes: (page: Page) => Locator;
  /** The controls of it that show in full with no scroll in a window of 1280 x 720. */
  shows: (content: Locator) => Locator[];
  /** A list of choices in it: a press on it scrolls to the choices. */
  list?: RegExp;
  /** The controls that show with no scroll in a low window too. */
  stays?: (content: Locator) => Locator[];
  /** A press that the desk refuses, and what it says. The engine refuses the press when its queue is full. */
  refused?: { press: (content: Locator) => Promise<void>; says: string };
};

const executeTool = (name: string) => (page: Page) => buttonIn(VIEWS.Execute(page), name);
const freeCell = (page: Page) => cellOf(page, 2, 1);
const firstStack = (page: Page) => VIEWS.Execute(page).getByRole("button", { name: /^Cue stack 1\b/ });
const learnOf = (page: Page) => buttonIn(toolsOf(page), "Learn");
const radiosIn = (content: Locator, name: string) => content.getByRole("radiogroup", { name, exact: true });
const textIn = (content: Locator, name: string) => content.getByRole("textbox", { name, exact: true });

/** The groups of the show, and the groups with a group master: "Control in this cell" has a button for each one. */
/** The Mover and the Ball. Only a group with one of them has an XY pad, and the group of the UV wash has no colour palettes (RIG-VARIETY). */
const TURNS = [1, 4];
const OPTIONS_GROUPS = GROUPS.filter(({ name }) => name !== "Haze");
const GROUP_MASTERS = ["Matrix", "Movers", "All"];

/** The contents of the region at the right edge, one after the other in the layout Show. */
const OPTIONS_ROWS: OptionsRow[] = [
  {
    content: "Options of Page 1",
    opens: (page) => [executeTool("Page options")(page)],
    closes: executeTool("Page options"),
    shows: (content) => [textIn(content, "Name"), ...["Fewer columns", "More columns", "Fewer rows", "More rows"].map((step) => buttonIn(content, `${step} of Page 1`)), buttonIn(content, "Remove page")],
    refused: { press: (content) => buttonIn(content, "More columns of Page 1").click(), says: QUEUE_FULL },
  },
  {
    content: "Tempo",
    opens: (page) => [tempoOf(page)],
    closes: tempoOf,
    shows: (content) => [
      ...["Tempo", "Beat offset"].map((name) => content.getByRole("spinbutton", { name, exact: true })),
      ...["Tempo source", "BPM range"].map((name) => radiosIn(content, name)),
      ...["Tap", "Start on audio beats"].map((name) => buttonIn(content, name)),
      content.getByRole("combobox", { name: /^Audio input\b/ }),
    ],
    refused: { press: (content) => buttonIn(content, "Start on audio beats").click(), says: QUEUE_FULL },
  },
  {
    content: "Control in this cell",
    opens: (page) => [freeCell(page)],
    closes: freeCell,
    shows: (content) => ["Tap tempo", ...GROUP_MASTERS.map((name) => `Group master of ${name}`), ...OPTIONS_GROUPS.filter(({ fixtures }) => fixtures.some((fixture) => TURNS.includes(fixture))).map(({ name }) => `XY pad of ${name}`), ...OPTIONS_GROUPS.filter(({ name }) => name !== "Washes and UV").map(({ name }) => `Colour palettes of ${name}`)].map((name) => buttonIn(content, name)),
  },
  {
    content: "Used by Cue stack 1",
    opens: (page) => [executeTool("Used by")(page), firstStack(page)],
    closes: executeTool("Used by"),
    shows: () => [],
  },
  {
    content: "Options of a new cue stack",
    opens: (page) => [executeTool("Cue stack options")(page)],
    closes: executeTool("Cue stack options"),
    shows: (content) => [textIn(content, "Default Fade out")],
  },
  {
    content: "Options of Cue stack 1",
    opens: (page) => [executeTool("Cue stack options")(page), firstStack(page)],
    closes: executeTool("Cue stack options"),
    shows: (content) => [
      ...["Name", "Columns", "Rows"].map((name) => textIn(content, name)),
      ...["Priority level", "Press", "Held press", "Start", "Playback"].map((name) => radiosIn(content, name)),
      content.getByRole("combobox", { name: /^Colour\b/ }),
    ],
    list: /^Colour\b/,
    stays: (content) => [buttonIn(content, "Record Cue 2")],
    refused: { press: (content) => radiosIn(content, "Priority level").getByRole("radio", { name: "High", exact: true }).click(), says: QUEUE_FULL },
  },
  {
    content: "Layout options",
    opens: (page) => [arrangeOf(page)],
    closes: arrangeOf,
    shows: (content) => [
      ...["Fewer columns", "More columns", "Fewer rows", "More rows"].map((step) => buttonIn(content, `${step} of the layout`)),
      textIn(content, "Rename"),
      ...["Reset layout", "Remove layout"].map((name) => buttonIn(content, name)),
    ],
    refused: { press: (content) => buttonIn(content, "Fewer columns of the layout").click(), says: LAST_COLUMN },
  },
  { content: "Learn", opens: (page) => [learnOf(page)], closes: learnOf, shows: () => [] },
];

// Each content of the region at the right edge is a view: its head and its foot stay while its body scrolls, and a refused press moves no control. `checkLayout` checks that the body is the one part that scrolls. The output does not change.
test("each content of the region at the right edge has a head that stays and one part that scrolls, and a refused press in it moves no control and changes no DMX value", { tag: ["@UI-PARTS"] }, async ({ page, engine: ENGINE, network }) => {
  const { plays, refuseNext } = await playMover(page, ENGINE, network);
  await addGroups(ENGINE, OPTIONS_GROUPS, GROUP_MASTERS);
  const edge = edgeOf(page);
  const size = page.viewportSize()!;
  for (const { content: name, opens, closes, shows, list, stays, refused } of OPTIONS_ROWS) {
    await test.step(name, async () => {
      for (const press of opens(page)) await press.click();
      const content = edge.locator(".k-view").filter({ has: page.getByRole("heading", { name, exact: true }) });
      const head = content.getByRole("heading", { name, exact: true });
      await expect(head, `the head of ${name}`).toBeInViewport({ ratio: 1 });
      for (const control of shows(content)) await expect(control, `a control of ${name} shows with no scroll`).toBeInViewport({ ratio: 1 });
      await checkLayout(page, name);
      if (refused) {
        const says = page.getByRole("alert").filter({ hasText: refused.says });
        if (refused.says === QUEUE_FULL) refuseNext();
        await expectStill(
          page,
          async () => {
            await refused.press(content);
            await expect(says).toHaveCount(1);
          },
          `a refused press in ${name}`,
        );
        await expect(says, `the refusal of ${name}`).toBeInViewport({ ratio: 1 });
        await checkLayout(page, `${name} with a refusal`);
      }
      if (list) {
        const opener = content.getByRole("combobox", { name: list });
        await opener.click();
        await expect(content.getByRole("listbox"), `a press on a list of ${name} scrolls to its choices`).toBeInViewport({ ratio: 1 });
        await opener.press("Escape");
        await expect(content.getByRole("listbox")).toHaveCount(0);
      }

      // The operator scrolls to the last control in a low window: the head stays at its place.
      await page.setViewportSize({ width: size.width, height: 480 });
      const place = await rectOf(head);
      for (const control of stays?.(content) ?? []) await expect(control, `a control of ${name} shows with no scroll in a low window`).toBeInViewport({ ratio: 1 });
      const controls = content.locator(".k-view-body").locator("button, input");
      if ((await controls.count()) > 0) {
        await controls.last().scrollIntoViewIfNeeded();
        await expect(controls.last(), `the last control of ${name} after a scroll`).toBeInViewport({ ratio: 1 });
      }
      await expect(head, `the head of ${name} after a scroll`).toBeInViewport({ ratio: 1 });
      expect(await rectOf(head), `the head of ${name} stays while the body scrolls`).toEqual(place);
      await page.setViewportSize(size);
      await closes(page).click();
      await expect(edge, `${name} is closed`).toBeHidden();
      await expect(page.getByRole("alert"), `a refusal goes when ${name} closes`).toHaveCount(0);
    });
  }
  await plays(true, "the options changed no DMX value");
});

/** Why Release is off. */
const HOLDS_NOTHING = "The programmer holds no value";

// UI-FRAME: the bar and the frame of the desk keep their places in the window in which the app opens and in a small window. A control that comes, changes or is refused moves no other control.
test("Release gets a reason, a value and a refusal, and Space holds Blackout: no control of the desk moves at 1280 x 800 and in a small window, each press gives its DMX values, and a press at the old place of a layout button shows its layout", { tag: ["@UI-FRAME"] }, async ({ page, engine: ENGINE, network }) => {
  const { refuseNext } = await playMover(page, ENGINE, network);
  const windows = [APP_WINDOW, SMALL_WINDOW];
  const bar = barOf(page);
  const [release, refusal] = [releaseOf(page), bar.getByRole("alert")];
  const programmer = programmerOf(page);
  const mover = buttonIn(programmer, "Mover");

  // The bar and the region at the right edge have a name for a screen reader, and Blackout shows its key.
  await expect.soft(page.getByRole("region", { name: "Desk bar", exact: true }).and(bar), "the name of the bar").toHaveCount(1);
  await toggle(arrangeOf(page), true);
  await expect.soft(page.getByRole("region", { name: "Tool options", exact: true }).and(edgeOf(page)), "the name of the region at the right edge").toHaveCount(1);
  await toggle(arrangeOf(page), false);
  await expect.soft(blackoutOf(page).getByText("Key Space", { exact: true }), "Blackout shows its key").toBeVisible();

  await page.setViewportSize(APP_WINDOW);
  await showLayout(page, "Programmer");
  /** The middle of the layout button `layout` in each window. */
  const middles = async (layout: Layout) => {
    const found: Array<{ x: number; y: number }> = [];
    for (const window of windows) {
      await page.setViewportSize(window);
      const { left, top, right, bottom } = await rectOf(buttonIn(bar, layout));
      found.push({ x: (left + right) / 2, y: (top + bottom) / 2 });
    }
    await page.setViewportSize(APP_WINDOW);
    return found;
  };
  const old = await middles("Patch");
  await expect(release).toContainText(HOLDS_NOTHING);

  // Cue stack 1 plays the Mover at full. The programmer holds no value at the start, so Release says why it is off.
  const changes: Array<{ why: string; act: () => Promise<void>; level: number }> = [
    { why: "the operator selects the Mover, and Release is on", act: () => selectFixture(mover), level: FULL },
    { why: "the Mover gets the intensity 50% in the programmer, and Release is lit", act: () => faderTo(programmer.getByRole("slider", { name: "Intensity" }), 50), level: HALF },
    {
      why: "the engine refuses Release",
      async act() {
        refuseNext();
        await release.click();
        await expect(refusal).toHaveText(QUEUE_FULL);
      },
      level: HALF,
    },
    {
      why: "Release in the Programmer gives the Mover back to Cue stack 1, and the refusal in the bar goes",
      async act() {
        await buttonIn(programmer, "Release").click();
        await expect(refusal).toHaveCount(0);
      },
      level: FULL,
    },
    {
      why: "the Mover gets the intensity 50% again, and the old refusal does not come back",
      async act() {
        await selectFixture(mover);
        await faderTo(programmer.getByRole("slider", { name: "Intensity" }), 50);
        await expect(refusal).toHaveCount(0);
      },
      level: HALF,
    },
    { why: "a press on Release in the bar gives the Mover back to Cue stack 1", act: () => release.click(), level: FULL },
    {
      // After Release a press on a fixture starts a new selection, and the next press takes the fixture out of it.
      why: "no fixture is selected, and Release says again why it is off",
      async act() {
        await selectFixture(mover);
        await toggle(mover, false);
        await expect(release).toContainText(HOLDS_NOTHING);
      },
      level: FULL,
    },
    {
      why: "Space holds Blackout",
      async act() {
        await page.keyboard.down("Space");
        await expect(blackoutOf(page)).toHaveAccessibleName("Blackout on");
      },
      level: 0,
    },
    {
      why: "Space is up",
      async act() {
        await page.keyboard.up("Space");
        await expect(blackoutOf(page)).toHaveAccessibleName("Blackout");
      },
      level: FULL,
    },
    {
      why: "the engine refuses the Grand Master",
      async act() {
        refuseNext();
        await grandMaster(bar).press("PageDown");
        await expect(refusal).toHaveText(QUEUE_FULL);
      },
      level: FULL,
    },
  ];
  for (const { why, act, level } of changes) {
    await test.step(why, async () => {
      await expectStill(page, act, why, windows);
      await afterEngine(() => levels(ENGINE), { message: why }).toEqual(levelsOf(level));
      if ((await refusal.count()) > 0) await expectSentence(bar, QUEUE_FULL, "--danger", `the bar: ${why}`);
      await checkLayout(page, why);
    });
  }

  for (const [at, window] of windows.entries()) {
    await showLayout(page, "Programmer");
    await page.setViewportSize(window);
    await page.mouse.click(old[at].x, old[at].y);
    await expect(buttonIn(bar, "Patch"), `a press at the old place of Patch at ${window.width} x ${window.height}`).toHaveAttribute("aria-pressed", "true");
    await afterEngine(() => levels(ENGINE), { message: "a press on a layout button changes no DMX value" }).toEqual(levelsOf(FULL));
  }
});

// UI-FRAME: in a small window the bar has 2 rows, and the views have more than half of the window. Each control of the bar works there.
test("in a small window the views have more than half of the window in each layout, also with 10 layouts, and Blackout, Release, a layout button and a group master give their DMX values; with 23 layouts the lit layout button shows and a scroll reaches the others", { tag: ["@UI-FRAME"] }, async ({ page, engine: ENGINE, network }) => {
  const { open, refuseNext } = await playMover(page, ENGINE, network);
  const bar = barOf(page);
  const output = (level: number, why: string) => afterEngine(() => levels(ENGINE), { message: why }).toEqual(levelsOf(level));
  const expectRoom = async (where: string) => {
    const share = await page.getByTestId("layout").evaluate((views) => (views.clientWidth * views.clientHeight) / (window.innerWidth * window.innerHeight));
    expect.soft(share, `the part of the window that the views have: ${where}`).toBeGreaterThan(0.5);
  };

  // The programmer has the Mover at 50%, over Cue stack 1 at full.
  await showLayout(page, "Programmer");
  await selectFixture(buttonIn(programmerOf(page), "Mover"));
  await faderTo(programmerOf(page).getByRole("slider", { name: "Intensity" }), 50);
  await output(HALF, "the Mover at 50% in the programmer");

  await page.setViewportSize(SMALL_WINDOW);
  for (const layout of BAR) {
    // In the layout Song the view Running has 2 rows, which are lower than its head and one Stop in this window. So the test does not read the views there: the bar is the same as in the other layouts.
    if (layout === "Song") await toggle(buttonIn(bar, layout), true);
    else await showLayout(page, layout);
    await expectRoom(layout);
  }
  for (const name of OWN_NAMES.slice(0, 3)) {
    await plusOf(page).click();
    await expect(buttonIn(bar, name)).toHaveAttribute("aria-pressed", "true");
    await checkLayout(page, `the new layout ${name}`);
    await expectRoom(`the new layout ${name}`);
  }
  await output(HALF, "a press on a layout button changes no DMX value");

  await blackoutOf(page).click();
  await output(0, "Blackout");
  await blackoutOf(page).click();
  await output(HALF, "a second press ends Blackout");
  await releaseOf(page).click();
  await output(FULL, "Release gives the Mover back to Cue stack 1");

  // More layouts than the 2 lines have room for: a press on the last one scrolls to it. It stays in view when the window changes its size.
  for (const name of OWN_NAMES.slice(3)) expect(await send(ENGINE, { StoreLayout: { name, columns: COLUMNS, rows: ROWS, regions: [{ view: "Execute", at: [1, 1, 12, 8] }] } })).toBe("Accepted");
  await expect(layoutButtonsOf(page)).toHaveCount(BAR.length + OWN_NAMES.length);
  for (const name of [OWN_NAMES.at(-1)!, "Show"]) {
    await buttonIn(bar, name).click();
    await expect(buttonIn(bar, name)).toHaveAttribute("aria-pressed", "true");
    for (const window of [SMALL_WINDOW, ...BAR_WINDOWS]) {
      await page.setViewportSize(window);
      await fitted(page);
      await checkLayout(page, `23 layouts with ${name} lit at ${window.width} x ${window.height}`);
    }
  }
  await output(FULL, "a press on a layout button changes no DMX value");

  // Each group master below 100% has its button in the bar. It comes and moves no control, and a press on it sets the group master to 100%. The layout Patch has no Masters: 6 faders have no room in this window.
  await showLayout(page, "Patch");
  const names = GROUPS.map(({ name }) => name);
  await addGroups(ENGINE, GROUPS, names);
  const low = bar.getByRole("button", { name: /%$/ });
  const setLevel = async (groups: string[], level: number) => {
    for (const group of groups) expect(await send(ENGINE, { SetGroupMaster: { group, level } })).toBe("Accepted");
    await expect(low).toHaveCount(level < FULL ? groups.length : 0);
  };

  // The last group master is the only one below 100%: its button is in view with no scroll, in each window and after the page loads again.
  const last = names.at(-1)!;
  await expectStill(page, () => setLevel([last], 0), `${last} goes below 100%`, [APP_WINDOW, SMALL_WINDOW]);
  const expectLast = async (why: string) => {
    for (const window of BAR_WINDOWS) {
      await page.setViewportSize(window);
      await fitted(page);
      await expect(buttonIn(bar, `${last} 0%`), `${last} 0% shows with no scroll at ${window.width} x ${window.height}: ${why}`).toBeInViewport({ ratio: 0.99 });
    }
  };
  await expectLast("it goes below 100%");
  await open();
  await showLayout(page, "Patch");
  await expectLast("the page loads again");

  // The engine refuses a press on the button. Another control sets the group master to 100%: the button and the refusal go, and the refusal does not come back with the button.
  const refusal = bar.getByRole("alert");
  refuseNext();
  await buttonIn(bar, `${last} 0%`).click();
  await expect(refusal).toHaveText(QUEUE_FULL);
  await setLevel([last], FULL);
  await expect(refusal, "the refusal goes with the button of the group master").toHaveCount(0);
  await setLevel([last], 0);
  await expect(refusal, "the refusal does not come back with the button of the group master").toHaveCount(0);
  await setLevel([last], FULL);

  await expectStill(page, () => setLevel(names, 0), "each group master goes below 100%", [APP_WINDOW, SMALL_WINDOW]);
  await output(0, "the group masters of the Mover at 0%");
  for (const window of BAR_WINDOWS) {
    await page.setViewportSize(window);
    await fitted(page);
    await checkLayout(page, `each group master below 100% at ${window.width} x ${window.height}`);
    for (const name of BAR) await expect(buttonIn(bar, name), `the group masters leave ${name} its place with no scroll at ${window.width} x ${window.height}`).toBeInViewport({ ratio: 0.99 });
  }
  for (const name of names) await buttonIn(bar, `${name} 0%`).click();
  await expect(low).toHaveCount(0);
  await output(FULL, "each group master at 100% again");
});
