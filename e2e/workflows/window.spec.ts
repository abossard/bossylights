import type { Locator, Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { query, request, send } from "../api";
import { type Lit, litAt } from "../delta";
import { type Area, type Cells, cellsOf, drag, expectWhole, layoutsOf, lineOf, middleOf, openDesk, actionOf, type Spot, spotOf, widgetOf, WINDOWS, showLayout } from "../desk";
import { expect, GARAGE, test } from "../engine";
import { pixelsAt } from "../layout";
import { afterEngine, fitted, settled } from "../settled";

const OUTPUT = 12;
/** The Mover of the garage rig. */
const MOVER = 1;

// By hand from the show file: the Mover is at 1/1 with 23 channels. Its dimmers are the channels 6 and 14, so 1/6 and 1/14. Its Color macro is the channel 21, so 1/21:
// it rests in the middle of its range "No function", 0 to 10, and this is 5. It is no intensity, so the Grand Master and Blackout do not change it. Each other channel of universe 1 rests at 0.
const REST: Lit = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
/** Dark with an intensity of the Mover in the programmer, after Blackout: its white stays. */
const DARK: Lit = { ...REST, "1/19": 255 };
const FULL: Lit = { "1/1": 128, "1/3": 128, "1/6": 255, "1/14": 255, "1/19": 255, "1/21": 5, "1/31": 128, "1/33": 96 };
/** The Grand Master at 50%: its level is round(50 × 255 / 100) = 128, and 255 × 128 / 255 = 128. */
const HALF: Lit = { "1/1": 128, "1/3": 128, "1/6": 128, "1/14": 128, "1/19": 255, "1/21": 5, "1/31": 128, "1/33": 96 };

/** The widgets of the dock that comes with the desk in this slice. The operator cannot remove the first 3. */
const DOCK = ["Blackout", "Grand Master", "Release", "State of the rig"];
/** What Release says at a press while it is off. */
const NOTHING_HELD = "Set a value";
/** What a widget shows after a fault in it, and its button. */
const STOPPED = "Widget stopped";
const AGAIN = "Reload the widget";
/** The colour `--danger` of the line around the window. */
const RED = [255, 74, 61];

/**
 * What another client stored as the screen "Dock". `dock`: the desk shows its own dock in place of a text that it cannot read. A dock that it can read and that has no widgets
 * shows only the 3 widgets that the operator cannot remove. The desk never changes a stored text.
 */
const STORED: Array<{ data: string; own: boolean; why: string }> = [
  { data: '{"dock":1,"widgets":5}', own: true, why: "a dock whose widgets are no list" },
  { data: '{"dock":1,"columns":48,"rows":2,"widgets":[]}', own: false, why: "a dock with no widgets" },
  { data: "{", own: true, why: "a text that is no JSON" },
];

/** The colours in the middle of the 4 edges of the window, 1 pixel inside. */
function edgesOf(page: Page) {
  const { width, height } = page.viewportSize()!;
  return pixelsAt(page, [[width / 2, 1], [width - 2, height / 2], [width / 2, height - 2], [1, height / 2]]);
}

/** The place of each widget of the dock. */
const placesOf = (page: Page) => Promise.all(DOCK.map((name) => widgetOf(page, name).boundingBox()));

// The dock of the new window. Each widget is a region with its name, and each control has its name alone as its accessible name:
// - region "Blackout" with the button "Blackout" (`aria-pressed`);
// - region "Grand Master" with the slider "Grand Master" (`aria-valuenow` in percent). The slider is as wide as the way from 0 to 100, and the number shows in the widget;
// - region "Release" with the button "Release". While the programmer holds no value it is off (`aria-disabled`), and a press on it shows NOTHING_HELD at 1 place in the window. The words go at the latest when the programmer holds a value again;
// - region "State of the rig".
// While Blackout is on, a line in `--danger` is around the full window.
test("the dock of the new window: Blackout, the Grand Master and Release change the DMX values, also with a stored dock that the desk cannot read, and after a fault in the widget of the Grand Master", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  const moverToFull = async () => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const masterTo = async (level: number) => expect(await send(ENGINE, { SetMaster: { level } })).toBe("Accepted");

  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  const master = widgetOf(page, "Grand Master").getByRole("slider", { name: "Grand Master", exact: true });
  const release = widgetOf(page, "Release").getByRole("button", { name: "Release", exact: true });

  /** The operator drags the Grand Master to the left by half of its width: from 100 to 50. */
  async function dragMasterToHalf(why: string) {
    await expect(master).toHaveAttribute("aria-valuenow", "100");
    const from = await middleOf(master);
    await drag(page, from, { x: from.x - Math.round((await master.boundingBox())!.width / 2), y: from.y });
    await expect(master).toHaveAttribute("aria-valuenow", "50");
    await expect(widgetOf(page, "Grand Master")).toContainText("50");
    await expectOutput(HALF, why);
  }

  /** A press on Blackout and a second one: dark, with the red line around the window, and then `lit` again. */
  async function pressBlackoutTwice(press: () => Promise<void>, lit: Lit, why: string) {
    await expect(blackout).toHaveAttribute("aria-pressed", "false");
    expect(await edgesOf(page), `${why}: no line before Blackout`).not.toContainEqual(RED);
    await press();
    await expect(blackout).toHaveAttribute("aria-pressed", "true");
    await expectOutput(DARK, `${why}: Blackout`);
    expect(await edgesOf(page), `${why}: the red line is at each edge of the window`).toEqual([RED, RED, RED, RED]);
    await press();
    await expect(blackout).toHaveAttribute("aria-pressed", "false");
    await expectOutput(lit, `${why}: the light is back`);
    expect(await edgesOf(page), `${why}: no line after Blackout`).not.toContainEqual(RED);
  }

  /** A press on Release: the programmer holds no value any more. */
  async function pressRelease(why: string) {
    await expect(release).not.toHaveAttribute("aria-disabled", "true");
    await release.click();
    await expect(release).toHaveAttribute("aria-disabled", "true");
    await expectOutput(REST, `${why}: Release`);
  }

  /** The Grand Master, Blackout and Release, one after the other, from the Mover at full. */
  async function expectDockWorks(why: string) {
    await moverToFull();
    await masterTo(255);
    await expectOutput(FULL, `${why}: the Mover at full`);

    // A press with no movement changes nothing. A press by mistake must not make the stage dark.
    const { x, y } = await middleOf(master);
    await page.mouse.click(x, y);
    await expectOutput(FULL, `${why}: a press on the Grand Master`);
    await dragMasterToHalf(`${why}: the Grand Master at 50%`);
    await page.keyboard.press("Meta+z");
    await expectOutput(FULL, `${why}: 1 Undo takes the drag of the Grand Master back`);
    await page.keyboard.press("Meta+Shift+z");
    await expectOutput(HALF, `${why}: Redo of the Grand Master`);

    await pressBlackoutTwice(() => blackout.click(), HALF, `${why}, with the mouse`);
    await pressBlackoutTwice(() => page.keyboard.press("Meta+b"), HALF, `${why}, with Command B`);

    // The programmer holds a value until the press on Release, so nothing says before it that there is none.
    await expect(page.getByText(NOTHING_HELD)).toHaveCount(0);
    await pressRelease(why);
    const off = await middleOf(release);
    await page.mouse.click(off.x, off.y);
    await expect(page.getByText(NOTHING_HELD)).toBeVisible();
    await expectOutput(REST, `${why}: a press on Release while it is off`);
  }

  await openDesk(page, ENGINE);
  await expect(page.getByRole("alert")).toHaveCount(0);
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, DOCK);
    await page.screenshot({ path: `harness/out/b4/desk/dock-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]);
  await expectDockWorks("the dock that comes with the desk");

  // Another client stores a dock. The desk works with each text, and the text stays as it is in the show.
  const own = await placesOf(page);
  let screen: number | null = null;
  for (const { data, own: isOwn, why } of STORED) {
    const reply = await request(ENGINE, { PutScreen: { screen, name: "Dock", data } });
    expect(reply, why).toEqual({ Screen: { screen: expect.any(Number) } });
    screen = (reply as { Screen: { screen: number } }).Screen.screen;
    await settled(page);
    await expect(widgetOf(page, "State of the rig"), why).toHaveCount(isOwn ? 1 : 0);
    if (isOwn) expect(await placesOf(page), `${why}: each widget is at its place in the dock that comes with the desk`).toEqual(own);
    await expectDockWorks(why);
    await afterEngine(async () => (await query(ENGINE)).screens, `${why}: the stored text`).toEqual([{ id: screen, name: "Dock", data }]);
  }

  // The widget of the Grand Master has a fault at the next change of its level. Only this widget stops.
  await moverToFull();
  await expectOutput(HALF, "the Mover at full, with the Grand Master at 50%");
  await master.evaluate((slider) => {
    slider.setAttribute = () => {
      throw new Error("the slider of the Grand Master fails");
    };
  });
  await masterTo(255);
  await expect(widgetOf(page, "Grand Master").getByText(STOPPED, { exact: true })).toBeVisible();
  await expect(master).toHaveCount(0);
  await expectOutput(FULL, "the output works after the fault in the widget");
  await pressBlackoutTwice(() => blackout.click(), FULL, "after the fault in the widget");
  await pressRelease("after the fault in the widget");
  await widgetOf(page, "Grand Master").getByRole("button", { name: AGAIN, exact: true }).click();
  await expect(widgetOf(page, "Grand Master").getByText(STOPPED, { exact: true })).toHaveCount(0);
  await moverToFull();
  await expectOutput(FULL, "the Mover at full again");
  await dragMasterToHalf("the Grand Master works again");
});

/** A widget in a stored layout, without its `key`: the test only checks that each key is there 1 time. */
type Placed = { widget: string; at: Area; closed?: true };
/** The text of a stored screen, as the test compares it. `layout` or `dock` is the version of the form. `of` is the layout of the desk that it takes the place of: an own layout has none. */
type Kept = { layout?: 1; dock?: 1; of?: string; columns: number; rows: number; widgets: Placed[] };

/** The text of a layout or a dock after Reset: the desk gives the widgets. */
type Reset = { layout: 1; of: string } | { dock: 1 };

/** The name of each widget, by its word in the text of a stored screen. */
const NAME_OF: Record<string, string> = {
  library: "Fixture library",
  map: "DMX map",
  details: "Fixture details",
  actions: "Actions",
  blackout: "Blackout",
  layouts: "Screens",
  tap: "Tap tempo",
  undo: "Undo and Redo",
  state: "State of the rig",
  stop: "Stop all",
  release: "Release",
  master: "Grand Master",
};
/** The widgets of the dock with the widget Layouts. */
const FULL_DOCK = ["Actions", "Blackout", "Screens", "Tap tempo", "Undo and Redo", "State of the rig", "Stop all", "Release", "Grand Master"];

/** The layout Patch that comes with the desk, and the dock that comes with it. */
const PATCH: Kept = { layout: 1, of: "Patch", columns: 24, rows: 16, widgets: [{ widget: "library", at: [0, 0, 4, 16] }, { widget: "map", at: [4, 0, 16, 16] }, { widget: "details", at: [20, 0, 4, 16] }] };
const OWN_DOCK: Kept = {
  dock: 1,
  columns: 48,
  rows: 2,
  widgets: [
    { widget: "actions", at: [0, 0, 48, 1] },
    { widget: "blackout", at: [0, 1, 4, 1] },
    { widget: "layouts", at: [4, 1, 20, 1] },
    { widget: "tap", at: [24, 1, 3, 1] },
    { widget: "undo", at: [27, 1, 6, 1] },
    { widget: "state", at: [33, 1, 4, 1] },
    { widget: "stop", at: [37, 1, 3, 1] },
    { widget: "release", at: [40, 1, 3, 1] },
    { widget: "master", at: [43, 1, 5, 1] },
  ],
};

/** The layout Patch with its map at `map`. With another grid, `library` and `details` are the places of the 2 other widgets in it. With `null` the operator removed Fixture details. */
const patchWith = (map: Area, { library = [0, 0, 4, 16], details = [20, 0, 4, 16], ...grid }: { library?: Area; details?: Area | null; columns?: number; rows?: number } = {}): Kept =>
  ({ ...PATCH, ...grid, widgets: [{ widget: "library", at: library }, { widget: "map", at: map }, ...(details ? [{ widget: "details", at: details }] : [])] });

/** `kept` with a DMX map at each of `places`, and with no other widget. */
const mapsAt = (kept: Kept, ...places: Area[]): Kept => ({ ...kept, widgets: places.map((at) => ({ widget: "map", at })) });

/** What the window says when a widget would be smaller than its minimum. The DMX map needs 3 x 2 cells of a grid of 12 x 8, so 6 x 4 cells of 24 x 16. */
const TOO_SMALL = "DMX map: smallest size";

/**
 * How far an edge of a widget can be from the calculated place, in pixels. The browser puts each edge on a whole pixel, and the gap of the calculation is a whole number: 1 pixel for each.
 * A cell of the finest grid of the tests, 48 x 32 in a window with a width of 1440, is 30 x 22 pixels. So a widget that is wrong by 1 cell is always outside of it.
 */
const TOLERANCE = 2;

const byPlace = (a: { at: Area }, b: { at: Area }) => a.at[1] - b.at[1] || a.at[0] - b.at[0];

/** The new window with its grids, as the tests of Edit layout and of the own layouts use it. */
function deskOf(page: Page, engine: string) {
  const bar = widgetOf(page, "Edit screen");
  const list = widgetOf(page, "Add widget");
  const editButton = widgetOf(page, "Screens").getByRole("button", { name: "Edit screen", exact: true });
  const pressIn = (part: Locator, name: string) => part.getByRole("button", { name, exact: true }).click();
  /** The grid of the layout `name`, or of the dock. */
  const gridOf = (name: string) => page.getByRole("group", { name: name === "Dock" ? "Dock" : `Screen ${name}`, exact: true });

  /** The stored screens with their names, without the keys of the widgets. Each key is a whole number, and it is there 1 time in its screen. */
  async function stored() {
    return (await query(engine)).screens.map(({ name, data }) => {
      const { widgets, ...rest } = JSON.parse(data) as Omit<Kept, "widgets"> & { widgets?: Array<Placed & { key: number }> };
      if (widgets === undefined) return { name, ...rest };
      const keys = widgets.map(({ key }) => key);
      expect(keys.every(Number.isInteger) && new Set(keys).size === keys.length, `each widget in ${data} has a key of its own`).toBe(true);
      return { name, ...rest, widgets: widgets.map(({ key: _, ...placed }) => placed).sort(byPlace) };
    });
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  /** The show has exactly the screens `screens`, by their names. */
  const expectStored = (screens: Record<string, Kept | Reset>, why: string) =>
    afterEngine(async () => (await stored()).sort(byName), why).toEqual(
      Object.entries(screens).map(([name, screen]) => ({ name, ...screen, ...("widgets" in screen && { widgets: [...screen.widgets].sort(byPlace) }) })).sort(byName),
    );

  /** Each open widget of `kept` is at its cells in the grid `name`, and no other widget is there. It reads the page 1 time, after the engine answered. */
  async function expectShown(name: string, kept: Kept, why: string) {
    await expect(gridOf(name), why).toBeVisible();
    await settled(page);
    await fitted(page);
    const cells = await cellsOf(gridOf(name), kept.columns, kept.rows);
    const shown = await gridOf(name).getByRole("region").evaluateAll((widgets) =>
      widgets.map((widget) => {
        const { left, top, right, bottom } = widget.getBoundingClientRect();
        return { name: widget.getAttribute("aria-label"), box: { left, top, right, bottom } };
      }),
    );
    const places = kept.widgets.filter(({ closed }) => !closed).sort(byPlace).map(({ widget, at }) => ({ name: NAME_OF[widget] ?? widget, at }));
    const near = (box: ReturnType<Cells["boxOf"]>, at: Area) => Object.entries(cells.boxOf(at)).every(([edge, place]) => Math.abs(box[edge as keyof typeof box] - place) <= TOLERANCE);
    const found = shown.map(({ name: widget, box }) => ({ name: widget, at: places.find((place) => place.name === widget && near(box, place.at))?.at ?? box }));
    expect(found.sort((a, b) => places.findIndex(({ at }) => at === a.at) - places.findIndex(({ at }) => at === b.at)), `${why}: the widgets of ${name} are at their cells`).toEqual(places);
  }

  /** The DMX maps of the layout that shows, from the left to the right, and then from the top. */
  async function mapsOf() {
    const maps = await Promise.all((await widgetOf(page, "DMX map").all()).map(async (map) => ({ map, box: (await map.boundingBox())! })));
    return maps.sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y).map(({ map }) => map);
  }

  /** In Edit layout, a drag of the corner at the bottom right of the widget at `at`, to the middle of the cell `to`: this cell is then the last one of the widget. */
  async function dragCorner(name: string, { columns, rows }: Kept, at: Area, to: readonly [column: number, row: number], held?: () => Promise<void>) {
    const cells = await cellsOf(gridOf(name), columns, rows);
    const { right, bottom } = cells.boxOf(at);
    await drag(page, { x: Math.round(right) - CORNER, y: Math.round(bottom) - CORNER }, cells.middle(...to), held);
  }
  /** In Edit layout, a drag of a widget from the cell `from` to the cell `to`. It moves by the same number of cells. */
  async function dragWidget(name: string, { columns, rows }: Kept, from: readonly [column: number, row: number], to: readonly [column: number, row: number], held?: () => Promise<void>) {
    const cells = await cellsOf(gridOf(name), columns, rows);
    await drag(page, cells.middle(...from), cells.middle(...to), held);
  }
  /** Outside of Edit layout, a drag of a border between widgets. `places` gives its start and its end. */
  async function dragBorder(name: string, { columns, rows }: Kept, places: (cells: Cells) => [Spot, Spot], held?: () => Promise<void>) {
    await drag(page, ...places(await cellsOf(gridOf(name), columns, rows)), held);
  }
  return { bar, list, editButton, pressIn, gridOf, expectStored, expectShown, mapsOf, dragCorner, dragWidget, dragBorder };
}

/** How far inside of the corner of a widget the test takes the handle, in pixels. */
const CORNER = 6;

// Edit layout, in the layout Patch and in the dock. What the window must have:
// - group "Layout Patch" is the grid of the layout that shows, and group "Dock" is the grid of the dock. Each region in it is 1 widget of the grid, and its box is exactly its cells;
// - region "Layouts" in the dock (`layouts` in the text of the screen, at [4, 1, 20, 1], least 14 x 1) with the button "Edit layout";
// - region "Edit layout" is the bar of the mode. It is there only while the mode is on. It has the text "Edit layout: Patch" and the buttons "+ Add widget", "Coarse" (12 x 8), "Normal" (24 x 16),
//   "Fine" (48 x 32), "Undo" and "Done", and the text fields "Columns of the grid" and "Rows of the grid". The grid of now has `aria-pressed`. It also shows what the window says, for example TOO_SMALL.
//   The line with `data-testid="status"` stays on the page;
// - "+ Add widget" opens the region "Add widget" with 1 button for each widget, with the name of the widget alone, and the button "Close". The small pictures are `inert` and `aria-hidden`.
//   A press adds the widget. The list stays open, and a widget that is in the layout is not off. A drag gives the new widget its place: it has 2 times its minimum, and the pointer is in its middle.
//   The list is not there while he drags, and it is there again after it;
// - in the mode each widget is `inert` with a cover on top. A drag of the cover moves the widget, a drag of the corner at its bottom right changes its size. The button "Remove DMX map" is on the cover.
//   Blackout, the Grand Master and Release have none;
// - while he drags, the window shows the result, and the engine gets nothing. The end of the drag sends 1 `PutScreen`. A size below the minimum shows TOO_SMALL at the widget;
// - Undo of the bar takes back only the changes since the mode is on, else it is off. Of the keys only Escape, Command B and Command Z work in the mode.
test("Edit layout: change the size of the DMX map, move it, remove it, add it 2 times and move Blackout in the dock. Each step is in the show, a second window and the next start show the same layout, and no DMX value changes", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  const { bar, list, editButton, pressIn, gridOf, expectStored, expectShown, dragCorner, dragWidget } = deskOf(page, ENGINE);
  const undo = bar.getByRole("button", { name: "Undo", exact: true });
  const redo = bar.getByRole("button", { name: "Redo", exact: true });

  /** The screens of the show, as the last step left them. */
  let screens: Record<string, Kept> = {};
  /** After a step: the show has `kept` as the screen `name`, the window shows it, and no byte is other. */
  async function expectStep(name: "Patch" | "Dock", kept: Kept, why: string) {
    screens = { ...screens, [name]: kept };
    await expectUnchanged(why);
  }
  /** The show, the window and the output are as after the last step. */
  async function expectUnchanged(why: string) {
    await expectStored(screens, `${why}: the stored screens`);
    await expectShown("Patch", screens.Patch ?? PATCH, why);
    await expectShown("Dock", screens.Dock ?? OWN_DOCK, why);
    await expectOutput(FULL, why);
  }
  /** Nothing goes to the engine while he drags: the window shows `kept`, and the show stays as it is. */
  const expectTried = (kept: Kept, why: string) => async () => {
    await expectShown("Patch", kept, why);
    await expectStored(screens, `${why}: the stored screens`);
  };

  await openDesk(page, ENGINE);
  await expect(editButton).toBeVisible();
  await expectUnchanged("at the start");
  await editButton.click();
  await expect(bar).toContainText("Edit screen: Patch");
  await expect(bar.getByRole("button", { name: "Normal", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, ["Edit screen"]);
    await page.screenshot({ path: `harness/out/b4/desk/edit-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]!);

  // 1. Nothing plays by accident. He changed nothing since the mode is on, so Undo is off, and Command Z does not take back the output that the test set before. Command B works.
  await expect(undo).toHaveAttribute("aria-disabled", "true");
  for (const key of ["Meta+z", "Meta+Backspace"]) {
    await page.keyboard.press(key);
    await expectUnchanged(`${key} in Edit layout`);
  }
  const blackoutPlace = await middleOf(widgetOf(page, "Blackout"));
  await page.mouse.click(blackoutPlace.x, blackoutPlace.y);
  await expectUnchanged("a press on Blackout in Edit layout");
  await page.keyboard.press("Meta+b");
  await expectOutput(DARK, "Command B in Edit layout");
  await page.keyboard.press("Meta+b");
  await expectUnchanged("Command B again");

  // 2. The grid. The first change makes the screen, and the second one comes before the engine gave its id: the show has 1 screen, not 2. The widget keeps its place in the window.
  const fine = await bar.getByRole("button", { name: "Fine", exact: true }).elementHandle();
  await bar.getByRole("button", { name: "Coarse", exact: true }).evaluate((coarse: HTMLElement, next) => {
    coarse.click();
    (next as HTMLElement).click();
  }, fine);
  await expectStep("Patch", patchWith([8, 0, 32, 32], { columns: 48, rows: 32, library: [0, 0, 8, 32], details: [40, 0, 8, 32] }), "the grid 12 x 8 and at once 48 x 32");
  await undo.click();
  await expectStep("Patch", patchWith([2, 0, 8, 8], { columns: 12, rows: 8, library: [0, 0, 2, 8], details: [10, 0, 2, 8] }), "1 Undo: the grid 12 x 8");
  await redo.click();
  await expectStep("Patch", patchWith([8, 0, 32, 32], { columns: 48, rows: 32, library: [0, 0, 8, 32], details: [40, 0, 8, 32] }), "Redo: the grid 48 x 32 again");
  await expect(redo, "nothing more to redo").toHaveAttribute("aria-disabled", "true");
  await undo.click();
  await expectStep("Patch", patchWith([2, 0, 8, 8], { columns: 12, rows: 8, library: [0, 0, 2, 8], details: [10, 0, 2, 8] }), "Undo takes it back again");
  await undo.click();
  screens = {};
  await expectUnchanged("2 times Undo: the layout that comes with the desk");
  await expect(undo).toHaveAttribute("aria-disabled", "true");

  // Own numbers. Each edge goes to the nearest line of the new grid: 4 x 30 / 24 = 5, and 20 x 30 / 24 = 25.
  const type = async (field: string, text: string) => {
    await bar.getByRole("textbox", { name: field, exact: true }).fill(text);
    await page.keyboard.press("Enter");
  };
  await type("Columns of the grid", "30");
  await expectStep("Patch", patchWith([5, 0, 20, 16], { columns: 30, library: [0, 0, 5, 16], details: [25, 0, 5, 16] }), "a grid with 30 columns");
  await type("Rows of the grid", "20");
  await expectStep("Patch", patchWith([5, 0, 20, 20], { columns: 30, rows: 20, library: [0, 0, 5, 20], details: [25, 0, 5, 20] }), "and with 20 rows");
  await type("Columns of the grid", "3");
  await expect(bar).toContainText("Minimum: 4");
  await expectUnchanged("3 columns are too few");
  await type("Columns of the grid", "24");
  await type("Rows of the grid", "16");
  await expectStep("Patch", PATCH, "the grid 24 x 16 again");

  // 3. He removes Fixture details: the map covers its whole left side, so it takes the cells. He makes the map narrower, and the cells at the right are free.
  const wide = patchWith([4, 0, 20, 16], { details: null });
  await page.getByRole("button", { name: "Remove Fixture details", exact: true }).click();
  await expectStep("Patch", wide, "the removed details");
  await dragCorner("Patch", PATCH, [4, 0, 20, 16], [19, 15]);
  await expectStep("Patch", patchWith([4, 0, 16, 16], { details: null }), "the map with free cells at the right");

  // The corner. He makes the map wider, then again with Escape before the end.
  await dragCorner("Patch", PATCH, [4, 0, 16, 16], [23, 15], expectTried(wide, "the wider map while he drags"));
  await expectStep("Patch", wide, "the wider map");
  const small = patchWith([4, 0, 6, 4], { details: null });
  await dragCorner("Patch", PATCH, [4, 0, 20, 16], [9, 3], async () => {
    await expectTried(small, "the small map while he drags")();
    await page.keyboard.press("Escape");
    await expectTried(wide, "Escape in the drag")();
  });
  await expectUnchanged("after Escape in the drag");
  await expect(bar, "Escape ends the drag and not the mode").toBeVisible();

  // A drag from the wide map to a size below the minimum: the map stops at its minimum. Then again from the smallest map: the window says why at the map and in the bar, and the stored text stays.
  await dragCorner("Patch", PATCH, [4, 0, 20, 16], [5, 1]);
  await expect(bar).toContainText(TOO_SMALL);
  await expectStep("Patch", small, "the smallest map");
  await dragCorner("Patch", PATCH, [4, 0, 6, 4], [5, 1], async () => {
    const said = (await gridOf("Patch").getByText(TOO_SMALL, { exact: true }).boundingBox())!;
    const { left, top, right, bottom } = (await cellsOf(gridOf("Patch"), PATCH.columns, PATCH.rows)).boxOf([4, 0, 6, 4]);
    expect(said.x >= left && said.y >= top && said.x + said.width <= right && said.y + said.height <= bottom, "the words are at the map").toBe(true);
    await expectTried(small, "a size below the minimum while he drags")();
  });
  await expect(bar).toContainText(TOO_SMALL);
  await expect(gridOf("Patch").getByText(TOO_SMALL, { exact: true })).toHaveCount(0);
  await expectUnchanged("a size below the minimum");

  // 4. He removes the fixture library. The map covers only a part of its side, so it stays as it is. Then he removes the map, and brings it back with Undo. Then he drags a new one from the list to its place: 12 x 8 cells, with the pointer in its middle.
  const remove = page.getByRole("button", { name: "Remove DMX map", exact: true });
  await page.getByRole("button", { name: "Remove Fixture library", exact: true }).click();
  await expectStep("Patch", mapsAt(PATCH, [4, 0, 6, 4]), "the removed library");
  await remove.click();
  await expectStep("Patch", mapsAt(PATCH), "the removed map");
  await expect(gridOf("Patch")).toContainText("Empty screen");
  await undo.click();
  await expectStep("Patch", mapsAt(PATCH, [4, 0, 6, 4]), "Undo of Remove");
  await remove.click();
  await expectStep("Patch", mapsAt(PATCH), "the map removed again");
  await pressIn(bar, "+ Add widget");
  const item = list.getByRole("button", { name: "DMX map", exact: true });
  await expect(item.locator("[inert]"), "the small picture of the map").toHaveCount(1);
  await page.screenshot({ path: "harness/out/b4/desk/add-widget.png" });
  await drag(page, await middleOf(item), (await cellsOf(gridOf("Patch"), PATCH.columns, PATCH.rows)).middle(12, 8), expectTried(mapsAt(PATCH, [6, 4, 12, 8]), "the new map while he drags"));
  await expectStep("Patch", mapsAt(PATCH, [6, 4, 12, 8]), "the new map from the list");
  await undo.click();
  await expectStep("Patch", mapsAt(PATCH), "Undo of the new map");

  // A press in the list: the first map takes the largest free place, so all cells. The second one takes the right half of it. A widget can be in a layout 2 times.
  await item.click();
  await expect(list).toContainText("Added: DMX map");
  await expectStep("Patch", mapsAt(PATCH, [0, 0, 24, 16]), "the map added again");
  await item.click();
  const two = mapsAt(PATCH, [0, 0, 12, 16], [12, 0, 12, 16]);
  await expectStep("Patch", two, "a second map");
  await pressIn(list, "Close");
  await expect(list).toHaveCount(0);

  // 5. The engine refuses the change: the stored layout shows again, and the bar says why.
  expect(await send(ENGINE, { LockExecute: { on: true } })).toBe("Accepted");
  await remove.first().click();
  await expect(bar).toContainText("Screen: locked");
  await expectUnchanged("a change that the engine refused");
  expect(await send(ENGINE, { LockExecute: { on: false } })).toBe("Accepted");

  // 6. The dock. Blackout goes to column 22, and 2 widgets make room: the next free place of Undo and Redo is 1 column to the right, and the one of Tap tempo is where Blackout was.
  for (const name of ["Blackout", "Grand Master", "Release"]) await expect(page.getByRole("button", { name: `Remove ${name}`, exact: true }), `${name} stays in the dock`).toHaveCount(0);
  await pressIn(gridOf("Dock"), "Remove State of the rig");
  await expect(widgetOf(page, "State of the rig")).toHaveCount(0);
  await expectOutput(FULL, "the dock with no state of the rig");
  await undo.click();
  await expectUnchanged("Undo in the dock");
  // The dock is full, so Blackout goes to another place only after a widget made room.
  await pressIn(gridOf("Dock"), "Remove State of the rig");
  await expect(widgetOf(page, "State of the rig")).toHaveCount(0);
  await dragWidget("Dock", OWN_DOCK, [1, 1], [25, 1]);
  const dock: Kept = { ...OWN_DOCK, widgets: OWN_DOCK.widgets.filter(({ widget }) => widget !== "state").map((each) => (each.widget === "blackout" ? { ...each, at: [24, 1, 4, 1] } : each.widget === "undo" ? { ...each, at: [28, 1, 5, 1] } : each.widget === "stop" ? { ...each, at: [33, 1, 7, 1] } : each.widget === "tap" ? { ...each, at: [1, 1, 3, 1] } : each)) };
  await expectStep("Dock", dock, "Blackout at another place in the dock");

  // 7. Done: Blackout works at its new place, and the actions work.
  await pressIn(bar, "Done");
  await expect(bar).toHaveCount(0);
  await expectUnchanged("after Done");
  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  await blackout.click();
  await expectOutput(DARK, "Blackout at its new place");
  await blackout.click();
  await expectUnchanged("the second press on Blackout");
  await page.keyboard.press("m");
  await expect(lineOf(page)).toContainText("Move: Select a fixture");

  // 8. The next start of the window, and a second window: the same layout. A change in the first window comes to the second one: the left map goes to the right, and the other one makes room.
  // The engine can take back steps, but he changed nothing since the mode is on: so its Undo is off again. Escape ends the mode, as Done.
  await openDesk(page, ENGINE);
  await expectUnchanged("the next start of the window");
  const second = await page.context().newPage();
  await openDesk(second, ENGINE);
  const other = deskOf(second, ENGINE);
  await other.expectShown("Patch", two, "the second window");
  await other.expectShown("Dock", dock, "the second window");
  await editButton.click();
  await expect(undo).toHaveAttribute("aria-disabled", "true");
  await dragCorner("Patch", PATCH, [0, 0, 12, 16], [17, 15]);
  await expectStep("Patch", mapsAt(PATCH, [0, 0, 18, 16], [18, 0, 6, 16]), "the left map over a part of the right one");
  await dragWidget("Patch", PATCH, [20, 6], [2, 6]);
  const swapped = mapsAt(PATCH, [0, 0, 6, 16], [6, 0, 18, 16]);
  await expectStep("Patch", swapped, "the right map at the left");
  await other.expectShown("Patch", swapped, "the second window after the change");
  await expect(other.bar, "Edit layout is on in 1 window only").toHaveCount(0);
  await second.close();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);

  // The screen Show has no space for 25 columns. The field says why. A press on Normal then shows the grid of now in the field again.
  await page.keyboard.press("Meta+1");
  await editButton.click();
  const columns = bar.getByRole("textbox", { name: "Columns of the grid", exact: true });
  await columns.fill("25");
  await page.keyboard.press("Enter");
  await expect(bar).toContainText(": no space");
  await bar.getByRole("button", { name: "Normal", exact: true }).click();
  await expect(columns).toHaveValue("24");
  await pressIn(bar, "Done");
  await page.keyboard.press("Meta+3");

  // 9. Another client stores a layout with a widget that this desk does not have. Its cells stay empty with its name, and it stays in the text after a change.
  const idOf = async (name: string) => (await query(ENGINE)).screens.find((screen) => screen.name === name)!.id;
  const putKept = async (name: string, kept: Kept) => {
    const data = JSON.stringify({ ...kept, widgets: kept.widgets.map((each, at) => ({ key: at + 1, ...each })) });
    expect(await request(ENGINE, { PutScreen: { screen: await idOf(name), name, data } })).toHaveProperty("Screen");
  };
  const withClock = (at: Area): Kept => ({ ...PATCH, widgets: [{ widget: "map", at }, { widget: "clock", at: [12, 0, 6, 6] }] });
  await putKept("Patch", withClock([0, 0, 6, 4]));
  await expectStep("Patch", withClock([0, 0, 6, 4]), "a widget that the desk does not have");
  await expect(widgetOf(page, "clock")).toContainText("clock");
  await editButton.click();
  await dragWidget("Patch", PATCH, [2, 2], [2, 8]);
  await expectStep("Patch", withClock([0, 6, 6, 4]), "a change beside a widget that the desk does not have");
  await pressIn(bar, "Done");

  // 10. Each widget at its minimum: nothing is cut.
  const leastPatch = patchWith([0, 0, 6, 4], { library: [6, 0, 4, 6], details: [10, 0, 4, 6] });
  await putKept("Patch", leastPatch);
  const least: Kept = {
    ...OWN_DOCK,
    widgets: [
      { widget: "actions", at: [0, 0, 24, 1] },
      { widget: "blackout", at: [0, 1, 3, 1] },
      { widget: "layouts", at: [3, 1, 14, 1] },
      { widget: "undo", at: [17, 1, 4, 1] },
      { widget: "state", at: [21, 1, 3, 1] },
      { widget: "release", at: [24, 1, 2, 1] },
      { widget: "master", at: [26, 1, 3, 1] },
      { widget: "tap", at: [29, 1, 3, 1] },
      { widget: "stop", at: [32, 1, 3, 1] },
    ],
  };
  await putKept("Dock", least);
  screens = { Patch: leastPatch, Dock: least };
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectUnchanged(`each widget at its minimum in a window with a width of ${size.width}`);
    await page.screenshot({ path: `harness/out/b4/desk/least-${size.width}.png` });
    await expectWhole(page, ["Fixture library", "DMX map", "Fixture details", ...FULL_DOCK]);
  }
});

/**
 * The layout Patch of QLC+, made from an empty layout: a narrow widget at the left, a wide one in the middle and a narrow one at the right (OWNER.md, "Test of the idea").
 * Each of the 3 is a DMX map. The minimum of the DMX map is 3 of 12 columns, so the narrow ones have 3 and not 2.
 */
const FROM_EMPTY: Array<{ name: string; grid: string; empty: Kept; left: Area; middle: Area; right: Area }> = [
  { name: "Small club", grid: "Coarse", empty: { layout: 1, columns: 12, rows: 8, widgets: [] }, left: [0, 0, 3, 8], middle: [3, 0, 6, 8], right: [9, 0, 3, 8] },
  { name: "Large club", grid: "Normal", empty: { layout: 1, columns: 24, rows: 16, widgets: [] }, left: [0, 0, 6, 16], middle: [6, 0, 12, 16], right: [18, 0, 6, 16] },
];

/** The output after a drag of the Mover from 1/1 to 1/101: each of its channels is 100 higher. The channels from 1/88 on are free. */
const MOVED: Lit = { "1/31": 128, "1/33": 96, "1/101": 128, "1/103": 128, "1/106": 255, "1/114": 255, "1/119": 255, "1/121": 5 };

// Own layouts. More that the window must have:
// - region "Layouts" in the dock has 1 button for each layout with its name alone, and the one that shows has `aria-pressed`: first the layouts of the desk, then the own ones in the order of their screens.
//   Command 1 to 9 shows a layout by its place in this row. The button "Layouts" is the +: it opens and closes the menu;
// - the dialog "Layouts" is this menu. It has a group with the name of each layout, and the group "Dock". A layout of the desk has the button "Reset layout", and the dock "Reset the dock".
//   An own layout has the text field "Name of the layout" and the button "Remove". Under them are the text field "Name of the new layout" and the buttons "Copy Patch", with the name of the layout that shows,
//   and "Empty layout". Both make a new layout with the grid of the one that shows, close the menu, as Reset does, show the new layout and start Edit layout. With no name the new one is "Patch 2";
// - the stored text of an own layout has no `of`: its name is the name of the screen. Reset stores {"layout":1,"of":"Patch"} and {"dock":1}, with no widgets;
// - outside of Edit layout, a drag of the gap between 2 widgets moves this border by whole cells, for all widgets that touch along it. It stops at the first minimum, and the window says TOO_SMALL at the widget
//   while he drags, and in the line of actions after it;
// - a widget that touches the left or the right edge and is not wider than half of the grid has the button "Collapse DMX map". The widgets beside it take its cells. The button "Expand DMX map" is then in a strip
//   beside the grid, on the same side, and the grid is narrower by the strip. In the text the widget has `closed: true` and its old place. Both are `quiet`.
test("own layouts: from an empty layout to the layout of QLC+ on 12 x 8 and on 24 x 16 with the mouse, its borders and strips, and the menu for rename, copy, remove and reset. Only a drag of the Mover changes a DMX value", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  const { bar, list, editButton, pressIn, gridOf, expectStored, expectShown, mapsOf, dragCorner, dragWidget, dragBorder } = deskOf(page, ENGINE);

  const menu = page.getByRole("dialog", { name: "Screens", exact: true });
  const pressMenu = () => pressIn(widgetOf(page, "Screens"), "Screens");
  const rowOf = (name: string) => menu.getByRole("group", { name, exact: true });
  const layoutButton = (name: string) => widgetOf(page, "Screens").getByRole("button", { name, exact: true });
  const pressUndo = () => pressIn(widgetOf(page, "Undo and Redo"), "Undo");
  const collapse = (map: Locator) => map.getByRole("button", { name: "Collapse DMX map", exact: true });
  const expand = page.getByRole("button", { name: "Expand DMX map", exact: true });

  const screens: Record<string, Kept | Reset> = {};
  /** After a step: the show has `kept` as the screen `name`, the layout `name` shows, and no byte is other. */
  async function expectStep(name: string, kept: Kept, why: string, lit = FULL) {
    screens[name] = kept;
    await expectStored(screens, `${why}: the stored screens`);
    await expectShown(name, kept, why);
    await expectOutput(lit, why);
  }
  /** The layout `name` shows, and it is the only pressed one of `names`. */
  async function expectLayout(name: string, names: string[], why: string) {
    await expect(gridOf(name), why).toBeVisible();
    for (const each of names) await expect(layoutButton(each), `${why}: ${each}`).toHaveAttribute("aria-pressed", String(each === name));
    await expectOutput(FULL, why);
  }
  /** He drags the Mover in the middle map from 1/1 to 1/101. */
  async function dragMover(why: string) {
    const middle = (await mapsOf())[1]!;
    await drag(page, await spotOf(page, 1, 1, middle), await spotOf(page, 1, 101, middle));
    await expectOutput(MOVED, why);
  }

  await openDesk(page, ENGINE);
  await expect(widgetOf(page, "Screens").getByRole("button", { name: "Screens", exact: true })).toBeVisible();
  await expectLayout("Patch", ["Patch"], "at the start");

  // 1. The test of the owner, on 2 grids. A press in the list gives a widget the largest free place, and a drag of its corner makes it narrow.
  for (const { name, grid, empty, left, middle, right } of FROM_EMPTY) {
    await pressMenu();
    await menu.getByRole("textbox", { name: "Name of the new screen", exact: true }).fill(name);
    await pressIn(menu, "Empty screen");
    await expect(menu).toHaveCount(0);
    await expect(bar).toContainText(`Edit screen: ${name}`);
    await pressIn(bar, grid);
    await expectStep(name, empty, `${name}: the empty layout`);
    const { columns, rows } = empty;
    const add = async (at: Area[], why: string) => {
      await pressIn(bar, "+ Add widget");
      await pressIn(list, "DMX map");
      await pressIn(list, "Close");
      await expectStep(name, mapsAt(empty, ...at), `${name}: ${why}`);
    };
    await add([[0, 0, columns, rows]], "the first map");
    await dragCorner(name, empty, [0, 0, columns, rows], [left[2] - 1, rows - 1]);
    await expectStep(name, mapsAt(empty, left), `${name}: the first map is narrow`);
    await add([left, [left[2], 0, columns - left[2], rows]], "the second map");
    await dragCorner(name, empty, [left[2], 0, columns - left[2], rows], [right[0] - 1, rows - 1]);
    await expectStep(name, mapsAt(empty, left, middle), `${name}: the second map in the middle`);
    await add([left, middle, right], "the third map");
    await pressIn(bar, "Done");
    await expectStep(name, mapsAt(empty, left, middle, right), `${name}: after Done`);

    // The Mover follows a drag in this layout, and Undo brings it back.
    await dragMover(`${name}: the Mover at 1/101`);
    await expectStep(name, mapsAt(empty, left, middle, right), `${name}: the layout after the drag of the Mover`, MOVED);
    await pressUndo();
    await expectOutput(FULL, `${name}: Undo of the drag`);
  }

  // 2. Another layout, with a press and with Command 1 to 9. A Move that waits for a press ends with it.
  // The layouts of the desk come first, with those of the mockup at Command 1 to 7, and then the own ones.
  const names = await layoutsOf(page);
  expect(names.slice(0, 7)).toEqual(["Show", "Programmer", "Patch", "I/O", "Stage", "Song", "FX"]);
  expect(names.slice(-2)).toEqual(["Small club", "Large club"]);
  await expectLayout("Large club", names, "the new layout shows");
  await layoutButton("Small club").click();
  await expectLayout("Small club", names, "a press on a layout");
  for (const [at, name] of names.slice(0, 9).entries()) {
    await page.keyboard.press(`Meta+${at + 1}`);
    await expectLayout(name, names, `Command ${at + 1}`);
  }
  await layoutButton("Small club").click();
  await expectLayout("Small club", names, "back on the screen with 3 maps");
  const mover = await spotOf(page, 1, 1, (await mapsOf())[1]);
  await page.mouse.click(mover.x, mover.y);
  await page.keyboard.press("m");
  await expect(actionOf(page, "Move")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Meta+3");
  await expectLayout("Patch", names, "another layout while Move waits");
  await expect(actionOf(page, "Move")).not.toHaveAttribute("aria-pressed", "true");
  const free = await spotOf(page, 1, 101);
  await page.mouse.click(free.x, free.y);
  await expectOutput(FULL, "a press on 1/101 moves nothing");
  await layoutButton("Large club").click();
  await expectLayout("Large club", names, "a press on Large club");

  // 3. The borders of the large layout. The first one stops when the middle map has its minimum, 6 columns: it ends at 18, so the border stops at 12.
  const { name: large, empty: grid } = FROM_EMPTY[1]!;
  await dragBorder(large, grid, (cells) => [cells.columnLine(6, 7), cells.columnLine(8, 7)]);
  await expectStep(large, mapsAt(grid, [0, 0, 8, 16], [8, 0, 10, 16], [18, 0, 6, 16]), "the border 2 columns to the right");
  const stopped = mapsAt(grid, [0, 0, 12, 16], [12, 0, 6, 16], [18, 0, 6, 16]);
  await dragBorder(large, grid, (cells) => [cells.columnLine(8, 7), cells.columnLine(16, 7)], async () => {
    await expectShown(large, stopped, "the border at the minimum while he drags");
    await expect(gridOf(large).getByText(TOO_SMALL, { exact: true })).toBeVisible();
  });
  await expectStep(large, stopped, "the border at the minimum");
  await expect(lineOf(page)).toContainText(TOO_SMALL);
  await expect(gridOf(large).getByText(TOO_SMALL, { exact: true })).toHaveCount(0);
  for (const [at, why] of [[8, "1 Undo"], [6, "2 times Undo"]] as const) {
    await pressUndo();
    await expectStep(large, mapsAt(grid, [0, 0, at, 16], [at, 0, 18 - at, 16], [18, 0, 6, 16]), `${why} of the border: each drag is 1 step`);
  }

  // 2 maps at the right, one above the other. The border between them goes down, and the border beside them moves both.
  await editButton.click();
  await dragCorner(large, grid, [18, 0, 6, 16], [23, 7]);
  await pressIn(bar, "+ Add widget");
  await pressIn(list, "DMX map");
  await pressIn(list, "Close");
  await pressIn(bar, "Done");
  await expectStep(large, mapsAt(grid, [0, 0, 6, 16], [6, 0, 12, 16], [18, 0, 6, 8], [18, 8, 6, 8]), "a fourth map");
  await dragBorder(large, grid, (cells) => [cells.rowLine(8, 20), cells.rowLine(10, 20)]);
  await expectStep(large, mapsAt(grid, [0, 0, 6, 16], [6, 0, 12, 16], [18, 0, 6, 10], [18, 10, 6, 6]), "the border between rows");
  await dragBorder(large, grid, (cells) => [cells.columnLine(18, 3), cells.columnLine(16, 3)]);
  const four = mapsAt(grid, [0, 0, 6, 16], [6, 0, 10, 16], [16, 0, 8, 10], [16, 10, 8, 6]);
  await expectStep(large, four, "the border beside 2 maps");

  // 4. The strips. The middle map touches no side, so it cannot collapse. The step of Undo before the strip is the drag of the Mover: Undo takes it back, and the left map stays a strip.
  await dragMover("the Mover at 1/101 again");
  expect(await Promise.all((await mapsOf()).map((map) => collapse(map).count())), "the maps that can collapse").toEqual([1, 0, 1, 1]);
  await collapse((await mapsOf())[0]!).click();
  const leftClosed: Kept = { ...grid, widgets: [{ widget: "map", at: [0, 0, 6, 16], closed: true }, { widget: "map", at: [0, 0, 16, 16] }, ...four.widgets.slice(2)] };
  await expectStep(large, leftClosed, "the left map as a strip", MOVED);
  const sideOfStrip = async () => {
    const [strip, area] = [(await expand.boundingBox())!, (await gridOf(large).boundingBox())!];
    return strip.x + strip.width <= area.x ? "left" : strip.x >= area.x + area.width ? "right" : "over the grid";
  };
  expect(await sideOfStrip(), "the strip of the left map").toBe("left");
  await pressUndo();
  await expectStep(large, leftClosed, "Undo takes back the drag of the Mover, and not the strip");
  await expand.click();
  await expectStep(large, four, "the left map is at its old place again");
  await expect(expand).toHaveCount(0);

  await collapse((await mapsOf())[2]!).click();
  await expectStep(large, { ...grid, widgets: [...four.widgets.slice(0, 2), { widget: "map", at: [16, 0, 8, 10], closed: true }, { widget: "map", at: [16, 0, 8, 16] }] }, "the map at the top right as a strip");
  expect(await sideOfStrip(), "the strip of the map at the top right").toBe("right");
  await page.screenshot({ path: "harness/out/b4/desk/strip.png" });
  await expand.click();
  await expectStep(large, four, "each map at the right is at its old place again");

  // 5. The menu. A name that is there already is refused.
  await pressMenu();
  const nameField = rowOf("Small club").getByRole("textbox", { name: "Name of the screen", exact: true });
  await nameField.fill("Patch");
  await page.keyboard.press("Enter");
  await expect(menu).toContainText("Screen Patch: in use");
  await expectStored(screens, "a name that is there already");
  await nameField.fill("Attic");
  await page.keyboard.press("Enter");
  await expect(rowOf("Attic")).toBeVisible();
  screens.Attic = screens["Small club"]!;
  delete screens["Small club"];
  await expectStored(screens, "another name");
  await expectLayout(large, ["Patch", "Attic", large], "after the other name");
  await page.screenshot({ path: "harness/out/b4/desk/layouts-menu.png" });

  // A copy with no name. Remove takes it out of the show, and the first layout shows. Undo brings it back.
  await pressIn(menu, `Copy ${large}`);
  await expect(bar).toContainText(`Edit screen: ${large} 2`);
  await pressIn(bar, "Done");
  await expectStep(`${large} 2`, four, "the copy");
  const all = ["Show", "Patch", "Attic", large, `${large} 2`];
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, ["DMX map", ...FULL_DOCK]);
    await page.screenshot({ path: `harness/out/b4/desk/own-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]!);
  await pressMenu();
  await pressIn(rowOf(`${large} 2`), "Remove");
  await pressMenu();
  await expect(menu).toHaveCount(0);
  await expectLayout("Show", all.slice(0, 4), "after Remove");
  await expect(layoutButton(`${large} 2`)).toHaveCount(0);
  const { [`${large} 2`]: copy, ...rest } = screens;
  await expectStored(rest, "after Remove");
  await pressUndo();
  await expectStored({ ...rest, [`${large} 2`]: copy! }, "Undo of Remove");
  await expectLayout("Show", all, "Undo of Remove");
  await layoutButton("Patch").click();
  await expectLayout("Patch", all, "a press on Patch");

  // Reset of a layout of the desk and of the dock. The screens stay, because a pad can name them.
  await editButton.click();
  await dragCorner("Patch", PATCH, [4, 0, 16, 16], [13, 7]);
  await expectStep("Patch", patchWith([4, 0, 10, 8]), "a smaller map in Patch");
  await dragWidget("Dock", OWN_DOCK, [1, 1], [23, 1]);
  await expect(widgetOf(page, "Blackout"), "Blackout is in the dock").toHaveCount(1);
  await pressIn(bar, "Done");
  await pressMenu();
  await pressIn(rowOf("Patch"), "Reset screen");
  await expect(menu).toHaveCount(0);
  await pressMenu();
  await pressIn(rowOf("Dock"), "Reset the dock");
  await expect(menu).toHaveCount(0);
  await expectStored({ ...screens, Patch: { layout: 1, of: "Patch" }, Dock: { dock: 1 } }, "after Reset");
  await expectShown("Patch", PATCH, "after Reset layout");
  await expectShown("Dock", OWN_DOCK, "after Reset the dock");
  await expectOutput(FULL, "after Reset");

  // 6. The next start of the window: the own layout is there, and a drag of the Mover in it changes its bytes.
  await openDesk(page, ENGINE);
  await layoutButton("Attic").click();
  await expectLayout("Attic", all, "the next start of the window");
  await dragMover("the Mover at 1/101 at the end");
});

/** What Space and Stop all say at a press while no cue stack plays. */
const NO_STACK = { space: "Start or select a cue stack", stop: "Nothing plays" };
/** The Mover at 50%: 32768 of 65535 is the byte 128. */
const [CUE_1, CUE_2]: [Lit, Lit] = [FULL, HALF];
/** The Hold of each cue of the chase, in beats. */
const FOUR_BEATS = 4;

// The keys and the widgets of the dock that play. Space is Go, T is Tap and Command and period is Stop all, as in the mockup.
test("play from the dock of the new window: Space goes to the next cue of the cue stack that he started last, in a text field it types a space, Tap changes the time of a chase in beats, and Stop all ends each cue stack and each test", async ({ page, engine: ENGINE, network, clock }) => {
  const device = await network.plug("Strip");
  const accepted = async (command: Parameters<typeof send>[1]) => expect(await send(ENGINE, command)).toBe("Accepted");
  await accepted({ SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } });
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  const moverTo = async (intensity: number) => expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity } })).toHaveProperty("Grabbed");
  const stacksOf = async () => (await query(ENGINE)).cues.map(({ stack }) => stack);
  /** Records a cue stack with the Mover at 100% and at 50%. Its cues have no Fade in. */
  const recordStack = async () => {
    const before = await stacksOf();
    await moverTo(65535);
    await send(ENGINE, "Record");
    const stack = (await stacksOf()).find((each) => !before.includes(each))!;
    await moverTo(32768);
    await accepted({ RecordCue: { stack } });
    for (const cue of [1, 2]) await accepted({ SetFadeIn: { stack, cue, seconds: 0 } });
    return stack;
  };

  const steps = await recordStack();
  await accepted({ SetTiming: { stack: steps, timing: "Cue" } });
  const others = await recordStack();
  await accepted({ SetTiming: { stack: others, timing: "Cue" } });
  const chase = await recordStack();
  await accepted({ SetTiming: { stack: chase, timing: "Chase" } });
  await accepted({ SetTimeUnit: { stack: chase, unit: "Beats" } });
  for (const cue of [1, 2]) await accepted({ SetHold: { stack: chase, cue, seconds: FOUR_BEATS } });
  await send(ENGINE, { Release: { target: null, fade: 0 } });
  for (const stack of [steps, others, chase]) await send(ENGINE, { StopStack: { stack } });
  await expectOutput(REST, "nothing plays");
  await openDesk(page, ENGINE);

  const stopAll = widgetOf(page, "Stop all").getByRole("button", { name: "Stop all", exact: true });
  const tap = widgetOf(page, "Tap tempo").getByRole("button", { name: "Tap", exact: true });
  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  const start = async (stack: number) => { expect(await send(ENGINE, { StartStack: { stack } })).toHaveProperty("Started"); await expect(stopAll).not.toHaveAttribute("aria-disabled", "true"); };

  // 1. With no cue stack, Space and Stop all say why they do nothing.
  await expect(stopAll).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Space");
  await expect(lineOf(page)).toContainText(NO_STACK.space);
  await page.keyboard.press("Meta+.");
  await expect(lineOf(page)).toContainText(NO_STACK.stop);
  await expectOutput(REST, "no cue stack plays");

  // 2. Space is Go, also while a button has the frame. After the last cue comes cue 1.
  await start(steps);
  await expectOutput(CUE_1, "cue 1");
  await page.keyboard.press("Space");
  await expectOutput(CUE_2, "Space: cue 2");
  await blackout.focus();
  await page.keyboard.press("Space");
  await expectOutput(CUE_1, "Space while Blackout has the frame: cue 1 again");
  // Go works on the cue stack that started last or had the last Go.
  const plays = async () => { const { controller: { go }, state: { plays: all } } = await query(ENGINE); return { go, cues: [steps, others].map((stack) => all.find((play) => play.stack === stack)?.rows[0]?.cue) }; };
  await start(chase);
  await start(others);
  await expect.poll(plays).toEqual({ go: others, cues: [1, 1] });
  await page.keyboard.press("Space");
  await expect.poll(plays, "Space: the cue stack that started last").toEqual({ go: others, cues: [1, 2] });
  await accepted({ Go: { stack: steps } });
  await expect.poll(plays, "Go on the first cue stack").toEqual({ go: steps, cues: [2, 2] });
  await page.keyboard.press("Space");
  await expect.poll(plays, "Space goes on with this one").toEqual({ go: steps, cues: [1, 2] });
  await accepted({ BackStack: { stack: others } });
  await expect.poll(plays, "Back does not change what Go works on").toEqual({ go: steps, cues: [1, 1] });
  for (const stack of [chase, others]) await accepted({ StopStack: { stack } });
  await expectOutput(CUE_1, "only the first cue stack plays, in cue 1");
  await expect(blackout).toHaveAttribute("aria-pressed", "false");

  // 3. In a text field, Space types a space.
  const search = widgetOf(page, "Fixture library").locator("[data-goal=search] input");
  await search.click();
  await page.keyboard.type("a b");
  await expect(search).toHaveValue("a b");
  await expectOutput(CUE_1, "a space in the search");
  await search.fill("");
  await page.keyboard.press("Escape");

  // 4. Stop all, with its key.
  await page.keyboard.press("Meta+.");
  await expectOutput(REST, "Stop all");

  // 5. Tap. After the same time from its start, the chase is in cue 2 at the tempo of now, and still in cue 1 at the slower tempo.
  const later = async () => { await start(chase); await expectOutput(CUE_1, "the chase starts with cue 1"); await clock.advance(3000); };
  const tempo = async () => (await query(ENGINE)).state.clock.bpm;
  await later();
  await expectOutput(CUE_2, "the chase at the first tempo");
  const before = await tempo();
  await expect(tap).toContainText(String(Math.round(before)));
  for (const press of [() => tap.click(), () => page.keyboard.press("t"), () => tap.click(), () => page.keyboard.press("t")]) {
    await press();
    await clock.advance(1500);
  }
  await expect.poll(tempo, "the taps are slower than the first tempo").toBeLessThan(before / 2);
  await expect(tap).toContainText(String(Math.round(await tempo())));
  await later();
  await expectOutput(CUE_1, "the chase at the slower tempo");

  // 6. Stop all ends 2 cue stacks and a test at 1 press. The values of the Programmer stay.
  await start(steps);
  await moverTo(32768);
  await accepted({ TestChannels: { output: OUTPUT, channels: [[1, 1]], value: 200 } });
  await stopAll.click();
  await expectOutput(CUE_2, "Stop all ends both cue stacks and the test, and the Programmer keeps the Mover at 50%");
  await expect(stopAll).toHaveAttribute("aria-disabled", "true");
  expect((await query(ENGINE)).state.plays).toEqual([]);
});

// What stays when something goes wrong beside the operator. More that the window must have:
// - the widget Layouts has the way to repair the dock, so it stays in the dock as Blackout does, also in a stored dock without it. A stored dock with no room for a widget that stays gives the dock that comes with the desk;
// - Undo in Edit layout puts back the layout from before the step, and changes nothing else of the show;
// - after a new start of the engine, the layout that he selected shows again;
// - when the engine does not answer, the window says it, and no control works;
// - each digit of a font is as wide as each other digit of it, at each weight and width, so a number does not move when it changes.
test("the desk stays whole: Layouts stays in the dock, Undo in Edit layout keeps the change of another client, the selected layout comes back with the engine, and an engine that does not answer is not connected", async ({ page, own, show }) => {
  const ENGINE = own.address;
  const { bar, editButton, pressIn, gridOf, expectStored, expectShown } = deskOf(page, ENGINE);
  const layoutButton = (name: string) => widgetOf(page, "Screens").getByRole("button", { name, exact: true });
  const alert = page.getByRole("alert").filter({ hasText: "Engine: not connected" });
  await openDesk(page, ENGINE);

  await test.step("the digits of each font have the same width", async () => {
    const unequal = await page.evaluate(async ({ weights, stretches }) => {
      await Promise.all([...document.fonts].map((face) => face.load()));
      const families = new Set(["var(--font-display)", "var(--font-ui)", ...[...document.fonts].map(({ family }) => `"${family}"`)]);
      const probe = document.body.appendChild(document.createElement("span"));
      probe.style.cssText = "position:absolute;white-space:nowrap";
      const found = [...families].flatMap((family) => weights.flatMap((weight) => stretches.flatMap((stretch) => {
        Object.assign(probe.style, { font: `${weight} 100px ${family}`, fontStretch: stretch });
        const widths = [..."0123456789"].map((digit) => { probe.textContent = digit.repeat(10); return probe.getBoundingClientRect().width; });
        return Math.max(...widths) - Math.min(...widths) < 0.5 ? [] : [`${family} at ${weight} and ${stretch}: ${Math.min(...widths)} to ${Math.max(...widths)} for 10 digits`];
      })));
      probe.remove();
      return found;
    }, { weights: [500, 700, 800], stretches: ["100%", "82%"] });
    expect(unequal).toEqual([]);
  });

  await test.step("Layouts stays in the dock", async () => {
    await editButton.click();
    await expect(page.getByRole("button", { name: "Remove Tap tempo", exact: true })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Remove Screens", exact: true })).toHaveCount(0);
  });

  await test.step("Undo in Edit layout", async () => {
    const undo = bar.getByRole("button", { name: "Undo", exact: true });
    const groups = async () => (await query(ENGINE)).groups.map(({ name }) => name);
    const coarse = patchWith([2, 0, 8, 8], { columns: 12, rows: 8, library: [0, 0, 2, 8], details: [10, 0, 2, 8] });
    await pressIn(bar, "Coarse");
    await expectStored({ Patch: coarse }, "the first step");
    await pressIn(bar, "Fine");
    await expectShown("Patch", patchWith([8, 0, 32, 32], { columns: 48, rows: 32, library: [0, 0, 8, 32], details: [40, 0, 8, 32] }), "the second step");
    expect(await send(ENGINE, { SetGroup: { name: "Front", members: [{ Fixture: { fixture: MOVER } }] } })).not.toHaveProperty("Refused");
    await undo.click();
    await expectStored({ Patch: coarse }, "Undo of the second step");
    await undo.click();
    await expectStored({}, "Undo of the first step");
    await expectShown("Patch", PATCH, "Undo of the first step");
    expect(await groups(), "the group of the other client").toEqual(["Front"]);
    await pressIn(bar, "Done");
  });

  await test.step("a stored dock", async () => {
    const put = async (screen: number | null, widgets: Placed[]) => {
      const data = JSON.stringify({ dock: 1, columns: 48, rows: 2, widgets: widgets.map((each, at) => ({ key: at + 1, ...each })) });
      const reply = await request(ENGINE, { PutScreen: { screen, name: "Dock", data } });
      expect(reply).toHaveProperty("Screen");
      return (await query(ENGINE)).screens.find(({ name }) => name === "Dock")!.id;
    };
    const dock = await put(null, [{ widget: "blackout", at: [0, 0, 4, 1] }]);
    await expect(widgetOf(page, "Tap tempo"), "a dock without Layouts").toHaveCount(0);
    for (const name of ["Blackout", "Grand Master", "Release", "Screens"]) await expect(widgetOf(page, name), `${name} in a dock without Layouts`).toHaveCount(1);
    await put(dock, [{ widget: "blackout", at: [0, 0, 48, 2] }]);
    await expectShown("Dock", OWN_DOCK, "a dock in which Blackout has all cells");
  });

  await test.step("a new start of the engine", async () => {
    // A show that he opened has a higher number than the show of an engine that starts.
    expect(await request(ENGINE, { OpenShow: { path: show } })).not.toHaveProperty("Refused");
    await afterEngine(async () => (await query(ENGINE)).show_id, "the opened show").toBe(1);
    await expect(layoutButton("Patch"), "the screen that he used last in this show").toHaveAttribute("aria-pressed", "true");
    await expect(gridOf("Patch")).toBeVisible();
    await own.end();
    await expect(alert).toBeVisible();
    await own.startAgain();
    await expect(alert).toHaveCount(0);
    expect((await query(ENGINE)).show_id, "the number of the show after the start").toBe(0);
    await expect(layoutButton("Patch")).toHaveAttribute("aria-pressed", "true");
  });

  await test.step("an engine that does not answer", async () => {
    const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
    await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
    process.kill(own.pid(), "SIGSTOP");
    try {
      await expect(alert).toBeVisible();
      await expect(blackout).toHaveAttribute("aria-disabled", "true");
    } finally {
      process.kill(own.pid(), "SIGCONT");
    }
    await expect(alert).toHaveCount(0);
    await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
    await blackout.click();
    await afterEngine(async () => (await query(ENGINE)).state.blackout, "a press when it answers again").toBe(true);
  });
});

// The engine answers the requests of a window in their order, so the answers behind a slow save are late too. The test holds these answers, as a slow disk does. The engine also works then, and the window asks it with "Alive".
test("a window tries again until the engine sends something, and while 1 answer is late it stays connected and its controls work. A cue has its name and its place also when the answer to Record is lost", async ({ page, engine: ENGINE }) => {
  const connections: Array<{ alive: number; isLost: boolean }> = [];
  /** The answers that the engine gave after the new name of the show. */
  const late: string[] = [];
  let isLate = false;
  let give = () => {};
  await page.routeWebSocket(/\/api$/, (window) => {
    const connection = { alive: 0, isLost: false };
    // The first connection opens, and nothing comes from the engine.
    if (connections.push(connection) === 1) return;
    const server = window.connectToServer();
    window.onMessage((message) => {
      if (String(message).includes("RenameShow")) isLate = true;
      server.send(message);
      // The engine gets Record, and the connection ends before the answer.
      if (/"Record(At)?"/.test(String(message))) { connection.isLost = true; void window.close(); }
    });
    server.onMessage((message) => {
      if (connection.isLost) return;
      const text = String(message);
      if (text === '"Alive"') connection.alive += 1;
      if (isLate && text !== '"Alive"' && !/^\{"(Changed|Light|Choices)"/.test(text)) late.push(text);
      else window.send(message);
    });
    give = () => { isLate = false; late.splice(0).forEach((text) => window.send(text)); };
  });
  const alert = page.getByRole("alert").filter({ hasText: "Engine: not connected" });
  const blackout = widgetOf(page, "Blackout").getByRole("button", { name: "Blackout", exact: true });
  const name = page.getByRole("group", { name: "Show", exact: true }).getByRole("button");
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(name, "the first picture of the engine").toHaveText("garage");
  await expect(alert).toHaveCount(0);
  expect(connections).toHaveLength(2);

  await name.click();
  await page.keyboard.type("Club night");
  await page.keyboard.press("Enter");
  await expect.poll(() => connections.length > 3 || connections[1]!.alive >= 3, "the engine told the window 3 times that it works").toBe(true);
  expect(connections, "the window keeps its connection, and the new name has a connection of its own").toHaveLength(3);
  await expect(alert).toHaveCount(0);
  await blackout.click();
  await expect(blackout).toHaveAttribute("aria-pressed", "true");
  expect((await query(ENGINE)).state.blackout, "Blackout works before the late answer").toBe(true);
  expect(late).not.toHaveLength(0);

  give();
  await expect(name).toHaveText("Club night");
  expect(connections).toHaveLength(3);

  expect(await send(ENGINE, { SetProperty: { target: { Fixture: { fixture: MOVER } }, value: { Intensity: 65535 } } })).not.toHaveProperty("Refused");
  await showLayout(page, "Show");
  const cells = widgetOf(page, "Page");
  await page.keyboard.press("Shift+S");
  await cells.getByRole("textbox", { name: "Name of the new cue", exact: true }).fill("Look 1");
  await cells.getByRole("option", { name: "Free cell, column 1, row 8", exact: true }).click();
  await expect.poll(() => connections.length, "the window connects again").toBe(4);
  await expect(cells.getByRole("option", { name: /^Look 1/ })).toHaveCount(1);
  await expect(cells.getByRole("option", { name: "Free cell, column 1, row 8", exact: true })).toHaveCount(0);
});

const FOUR = ["Mover", "Haze", "UV wash", "Strobe"];
const optionIn = (widget: Locator, name: string) => widget.getByRole("option", { name, exact: true });
const SEARCHED: Array<{ layout: string; widget: string; search: string; view?: string; names: string[]; thing: (widget: Locator, name: string) => Locator; text: string; first?: string; acts: Record<string, string> }> = [
  { layout: "Patch", widget: "DMX map", search: "Filter the rig", view: "List", names: FOUR, thing: (widget, name) => widget.getByRole("row").filter({ has: widget.page().getByRole("cell", { name, exact: true }) }), text: "ball", acts: { Rename: "4 fixtures", Remove: "4 fixtures" } },
  { layout: "Stage", widget: "Stage fixtures", search: "Search the stage fixtures", names: FOUR, thing: optionIn, text: "ball", first: "Add to the stage", acts: { "Remove from the stage": "4 fixtures" } },
  { layout: "Show", widget: "Library", search: "Search the Library", names: ["Cue stack 1"], thing: optionIn, text: "tap", acts: { Rename: "Cue stack 1", Remove: "Cue stack 1" } },
];

for (const { layout, widget: name, search, view, names, thing, text, first, acts } of SEARCHED) {
  test(`${name}: a search hides the selected things, 1 row says how many, a press on it shows them, and the actions name what they change`, async ({ page, engine: ENGINE }) => {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    await openDesk(page, ENGINE, layout);
    const widget = widgetOf(page, name);
    const field = widget.getByRole("searchbox", { name: search, exact: true });
    const row = widget.getByRole("button", { name: `${names.length} selected, hidden`, exact: true });
    const things = names.map((each) => thing(widget, each));
    if (view) await widget.getByRole("radio", { name: view, exact: true }).click();
    for (const [at, each] of things.entries()) {
      await each.click({ modifiers: at === 0 ? [] : ["Meta"], ...(view && { position: { x: 4, y: 4 } }) });
    }
    for (const each of things) await expect(each).toHaveAttribute("aria-selected", "true");
    if (first) await actionOf(page, first).click();
    await expect(row).toHaveCount(0);

    await field.fill(text);
    await expect(things[0]!).toHaveCount(0);
    await expect(row).toBeVisible();
    await row.click();
    await expect(field).toHaveValue("");
    for (const each of things) await expect(each).toHaveAttribute("aria-selected", "true");
    await expect(row).toHaveCount(0);
    for (const [action, what] of Object.entries(acts)) await expect.soft(actionOf(page, action), action).toContainText(what);
  });
}

/** Titles and artists as long as the songs of a DJ have them. */
const LONG_SONGS = [
  ["Take Over Control (feat. Eva Simons) [Matt Sassari Remix] (feat. Eva Simons)", "Afrojack, Eva Simons, Matt Sassari"],
  ["Your Mind (Massano & Doriann Remix)", "Adam Beyer, Bart Skils"],
];

/** Each text of a page button, of a song row and of the dock that is wider or higher than its box, lies over another one or has a word on 2 lines. A text that ends with "…" fits. */
const unfit = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".s-cell, .w-song, .f-dock > .f-widget")].flatMap((box) => {
  const found: string[] = [];
  const texts: { text: string; rects: DOMRect[] }[] = [];
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const isOver = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > a.height * 0.35;
  const isOut = (a: DOMRect, of: DOMRect) => a.left < of.left - 1.5 || a.right > of.right + 1.5 || a.top < of.top - 2 || a.bottom > of.bottom + 2;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const element = node.parentElement!;
    const text = node.data.trim();
    if (!text || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    let rects = [...range.getClientRects()].filter((rect) => rect.width > 2 && rect.height > 2);
    let hidden = false;
    for (let at: Element | null = element; at && at !== box.parentElement; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.clipPath !== "none") hidden = true;
      if (style.overflowX === "visible") continue;
      const edge = at.getBoundingClientRect();
      if (style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none") rects = rects.filter((rect) => rect.left < edge.right - 1 && rect.top < edge.bottom - 3).map((rect) => new DOMRect(rect.left, rect.top, Math.min(rect.right, edge.right) - rect.left, rect.height));
      else if (rects.some((rect) => isOut(rect, edge))) found.push(`cut: ${text}`);
    }
    if (hidden) continue;
    if (rects.some((rect) => isOut(rect, box.getBoundingClientRect()))) found.push(`outside: ${text}`);
    for (const word of node.data.matchAll(/[^\s\-–·/]+/g)) {
      const part = document.createRange();
      part.setStart(node, word.index);
      part.setEnd(node, word.index + word[0].length);
      if (new Set([...part.getClientRects()].filter((rect) => rect.width > 1).map((rect) => Math.round(rect.top))).size > 1) found.push(`broken: ${word[0]}`);
    }
    for (const other of texts) if (rects.some((rect) => other.rects.some((next) => isOver(rect, next)))) found.push(`over: ${other.text} | ${text}`);
    texts.push({ text, rects });
  }
  return found;
}));

test("in a window of half the width each text of a page button, of a song and of the dock fits its box, and the screen Song collapses the Rig until he expands it", async ({ page, openShow }, info) => {
  const show = JSON.parse(readFileSync(GARAGE, "utf8")) as { songs?: unknown[]; things: unknown[] };
  show.songs = LONG_SONGS.map(([title, artist], at) => ({ path: `/nonexistent/${at}.mp3`, hash: String(at + 1).repeat(64), title, artist, length: 267_964, grids: { virtualdj: { bar_1_ms: 121.5, period_ms: 487.8 } } }));
  const controls = ["TapTempo", { GroupMaster: { group: "Intimidator Spot 255 IRC" } }];
  show.things.push(...controls.map((control, at) => ({ id: 2 + at, is: { Cell: { page: 1, cell: [at + 1, 1], columns: 1, rows: 1, stack: null, control, press: "Hybrid", held: "AtOnce", playback: "Button", start: "Now" } } })));
  const file = info.outputPath("half.bossylights");
  writeFileSync(file, JSON.stringify(show));
  await openDesk(page, await openShow(file), "Song");
  const [rig, board] = [widgetOf(page, "Rig"), widgetOf(page, "Page")];
  await board.getByText("Page 1", { exact: true }).click();
  await actionOf(page, "Fill the page").click();
  await expect.poll(() => page.locator('.s-cell[data-kind="button"]').count()).toBeGreaterThanOrEqual(16);
  await expect(rig).toBeVisible();

  await page.setViewportSize({ width: 864, height: 1084 });
  await expect(rig, "the Rig in a narrow window").toHaveCount(0);
  await expect.poll(() => unfit(page), "texts that do not fit").toEqual([]);
  await page.getByRole("button", { name: "Expand Rig", exact: true }).click();
  await expect(rig).toBeVisible();
  await rig.getByRole("button", { name: "Collapse Rig", exact: true }).click();
  await expect(rig).toHaveCount(0);
});
