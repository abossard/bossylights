import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { send, sent } from "../api";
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
test("the bar holds Blackout, the layout buttons, Lock, Release and the Grand Master in each layout, and a press on a layout button shows its layout only", { tag: ["@DESK-BAR"] }, async ({ page, engine: ENGINE }) => {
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

    // The view of the output in Outputs shows the same values: the Mover is released, so only the colour macro at 5 is lit.
    await showLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(1);
    await expect(debug.locator(`[data-channel="1/21"]`)).toHaveAttribute("data-value", "5");
  } finally {
    udp.close();
  }
});
