import { expect, test } from "../engine";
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
  Playback: (page: Page) => page.getByRole("region", { name: "Playback", exact: true }),
  Running: (page: Page) => page.getByRole("region", { name: "Running", exact: true }),
  Programmer: (page: Page) => page.getByRole("region", { name: "Programmer", exact: true }),
  Patch: (page: Page) => page.getByRole("region", { name: "Patch", exact: true }),
  Outputs: (page: Page) => page.getByTestId("outputs"),
  "Show file": (page: Page) => page.getByRole("region", { name: "Show file", exact: true }),
};
type View = keyof typeof VIEWS;

/** The views that each layout shows, and the views of the other layouts that it does not show (A 67). */
const SHOWS: Record<Layout, { shown: View[]; hidden: View[] }> = {
  Show: { shown: ["Execute", "Playback", "Running"], hidden: ["Programmer", "Patch", "Outputs", "Show file"] },
  Programmer: { shown: ["Programmer"], hidden: ["Execute", "Playback", "Running", "Patch", "Outputs", "Show file"] },
  Patch: { shown: ["Patch"], hidden: ["Execute", "Playback", "Running", "Programmer", "Outputs", "Show file"] },
  Outputs: { shown: ["Outputs", "Show file"], hidden: ["Execute", "Playback", "Running", "Programmer", "Patch"] },
  Stage: { shown: ["Execute", "Running"], hidden: ["Playback", "Programmer", "Patch", "Outputs", "Show file"] },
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

// DESK-BAR (owner, 2026-12-11; desk layout round 2): the desk is a frame in the window, with a bar, and not one long column. The page does not scroll (A 66).
// The bar holds Blackout, the layout buttons Show, Programmer, Patch, Outputs and Stage, Lock, Release and the Grand Master. It is on the screen in each layout.
// The desk starts in Show. A press on a layout button shows its layout and no other view (A 67): the view of another layout is not on the page.
// A press on a layout button changes no value. The selection and the intensity of the programmer, and the debug mode of the output, stay when the operator comes back (A 67).
// The operator sets the Mover to full in Programmer. Then the operator operates the Grand Master, Blackout and Release in the bar, each from another layout.
// Release in the bar removes the values of the selection from the programmer, in each layout (A 68).
// OPTIONS-SIDE (owner, 2026-12-11; A 70): in Show, Running and the options of a cue stack are in one fixed region at the right of Execute. The options never open on the grid.
// The operator records two cue stacks of the Mover, at 50% and at full, and shows Show. Running is at the right of the grid. "Cue stack options" and the button of Cue stack 1 open its options in the same region.
// The grid does not move or change its size, and Running and the options are on the screen together. The options work there: High for Cue stack 1 gives the Mover 128, and Stop in Running gives the Mover 255.
// STORE-LAYOUT (owner, 2026-12-11; A 72): the field "Layout name" and the button "Store layout" are on the screen in each layout. The operator sets the Mover to full, then stores the layout Programmer as "Gig programmer" and the layout Stage as "Gig stage".
// Each new layout button comes after the last layout button and shows the views that its layout had, and no other view. No press changes a value. The name of a layout button that exists adds no button, and that layout keeps its views.
// The show file keeps each stored layout. A new engine opens a copy of it, and the page has no browser storage: the buttons come back in their order, and the operator works the Mover from them.
test("the bar holds Blackout, the layout buttons, Lock, Release and the Grand Master in each layout, and a press on a layout button shows its layout only; in Show, Running and the Cue stack options are in one fixed region at the right of the grid, and the options never open on the grid; Store layout adds a layout button that shows the stored views, and the show file keeps it", { tag: ["@DESK-BAR", "@OPTIONS-SIDE", "@STORE-LAYOUT"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");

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

    // "Cue stack options", then the button of Cue stack 1 (A 27): the options open at the right of the grid, beside Running and not over it. The press does not start or stop a cue stack: the Mover stays at full.
    await toggle(optionsButton, true);
    await stackButton("Cue stack 1").click();
    const options = optionsOf("Cue stack 1");
    await expect(options).toBeVisible();
    await expect(stackButton("Cue stack 1")).toHaveAttribute("aria-pressed", "true");
    await expect(stackButton("Cue stack 2")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => levels(ENGINE)).toEqual(levelsOf(255));
    await expectAtRight(options, "The options of Cue stack 1");
    await expectAtRight(running, "Running with the options open");
    const optionsAt = await rectOf(options);
    expect(apart(optionsAt, await rectOf(running)), "The options do not cover Running").toBe(true);
    expect(apart(optionsAt, await rectOf(grid)), "The options do not open on the grid").toBe(true);
    expect(await gridNow(), "The grid keeps its place and its size when the options open").toEqual(gridBefore);
    const runningOpen = await rectOf(running);
    expect([runningOpen.left, runningOpen.right], "Running stays in its column when the options open").toEqual([runningBefore.left, runningBefore.right]);

    // The options work in the region. Cue stack 1 on the level High has control of the Mover at 50%: the output has 128 and not 255.
    const high = options.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: "High", exact: true });
    await high.click();
    await expect(high).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => levels(ENGINE), { message: "High: Cue stack 1 has control of the Mover" }).toEqual(levelsOf(128));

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
    expect(await gridNow(), "The grid keeps its place and its size for the options of Cue stack 2").toEqual(gridBefore);
    await expect.poll(() => levels(ENGINE)).toEqual(levelsOf(255));

    // "Cue stack options" again closes the options, and the grid has its first place and size. Stop in Running stops Cue stack 2: the Mover is at rest.
    await toggle(optionsButton, false);
    await expect(second).toHaveCount(0);
    expect(await gridNow(), "The grid keeps its place and its size when the options close").toEqual(gridBefore);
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

    // The operator sets the Mover to full in Programmer. Then the operator stores the layout Programmer as "Gig programmer" and the layout Stage as "Gig stage".
    // The new layout button is after the last layout button. A press on "Store layout" changes no value: the output keeps 255 on the two dimmer channels.
    await showLayout(page, "Programmer");
    if ((await mover.getAttribute("aria-pressed")) !== "true") await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await faderTo(intensity, 100);
    await expect.poll(() => levels(ENGINE), { message: "The Mover at full in the programmer" }).toEqual(levelsOf(255));
    for (const { from, name } of [{ from: "Programmer", name: "Gig programmer" }, { from: "Stage", name: "Gig stage" }] as const) {
      await store(from, name);
      stored.push({ name, views: from });
      await expectButtons();
      await expect.poll(() => levels(ENGINE), { message: `Store layout ${name} changes no value` }).toEqual(levelsOf(255));
    }

    // The name of a layout button that the bar has adds no button, and that layout keeps its views: Show shows Execute, Playback and Running, and Gig stage shows what Stage shows.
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
    const copy = testInfo.outputPath("layouts.bossylights");
    copyFileSync(show, copy);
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

/** The views that a show file can give to the name of a built-in layout. They are not the views of that layout. */
const OTHER_VIEWS: Record<Layout, string[]> = { Show: ["Patch"], Programmer: ["Outputs"], Patch: ["Programmer"], Outputs: ["Execute"], Stage: ["Playback"] };

// LAYOUT-BUILT-IN (owner, 2026-12-13; A 76): the names of the built-in layouts, Show, Programmer, Patch, Outputs and Stage, are in the engine. The bar and the show file use them.
// Store layout with one of these names leaves the stored layouts unchanged: from the field "Layout name", and from another client of the engine, which gets the answer Accepted. It does not use one of the 16 places.
// The operator stores 16 layouts of their own from the five layouts of the desk, and the 17th gets the refusal. The show file keeps the 16 in their order and holds no built-in name.
// A new engine that opens a copy of the file has the same layouts, in the same order, and the same DMX output: Cue stack 1 plays the Mover at full from a stored layout.
// A show file that holds the names of the five built-in layouts, with other views, between the layouts of the operator, opens without them: the layouts are the same, the five buttons of the desk keep their views, and the places that are left are free.
test("a built-in layout name stores no layout, from the field and from another client; the operator stores 16 layouts, and a new engine that opens the show file has the same layouts and the same DMX output; a show file that holds built-in names opens without them", { tag: ["@LAYOUT-BUILT-IN"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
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
    };
    /** Another client of the engine sends Store layout with each name of a built-in layout, with other views. Each answer is Accepted, and the stored layouts of `engine` are `own` still. */
    const expectBuiltInStoresNothing = async (engine: string, own: string[]) => {
      for (const name of LAYOUTS) {
        expect(await send(engine, { StoreLayout: { name, views: ["Patch"] } }), `Store layout ${name} from another client`).toBe("Accepted");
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
