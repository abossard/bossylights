import { readFileSync, writeFileSync } from "node:fs";
import { openDesk, drag, widgetOf } from "../desk";
import { expect, GARAGE, test } from "../engine";
import { settled } from "../settled";

/** With no song, the desk shows a Drop with 16 bars. */
const BARS = 16;
const START = "First bar";
const END = "Last bar";

/** A rule for some bars of a Drop, the ends that have a handle, and what the operator does one after the other. `to`: the bar where the mouse ends, or the key. `on`: the handle. A key with none goes to the handle that has the frame. */
const RULES: readonly { bars: string; span: { edge: "Start" | "End"; bars: number } | null; handles: string[]; steps: readonly { does: string; on?: string; from?: number; to: number | string; bars: string; handles: string[] }[] }[] = [
  { bars: "All", span: null, handles: [START, END], steps: [
    { does: "drag the right handle", on: END, to: 13, bars: "First 13", handles: [END] },
    { does: "drag it back to the end", on: END, to: 16, bars: "All", handles: [START, END] },
    { does: "drag the left handle", on: START, to: 8, bars: "Last 8", handles: [START] },
  ] },
  { bars: "First 13", span: { edge: "Start", bars: 13 }, handles: [END], steps: [
    { does: "drag over bars near the end", from: 9, to: 15, bars: "First 15", handles: [END] },
    { does: "press the left arrow", on: END, to: "ArrowLeft", bars: "First 14", handles: [END] },
    { does: "press Home", to: "Home", bars: "First 1", handles: [END] },
    { does: "press End", to: "End", bars: "All", handles: [START, END] },
  ] },
  { bars: "Last 8", span: { edge: "End", bars: 8 }, handles: [START], steps: [
    { does: "drag over bars near the start", from: 3, to: 6, bars: "Last 14", handles: [START] },
    { does: "press the right arrow", on: START, to: "ArrowRight", bars: "Last 13", handles: [START] },
    { does: "press End", to: "End", bars: "Last 1", handles: [START] },
    { does: "press Home", to: "Home", bars: "All", handles: [START, END] },
  ] },
];

test.use({
  show: async ({}, use, info) => {
    const path = info.outputPath("auto-dj.bossylights");
    const show = JSON.parse(readFileSync(GARAGE, "utf8"));
    const rules = RULES.map(({ span }, at) => ({ id: 101 + at, is: { Rule: { place: { path: [{ is: "Drop", not: false }], at: 0, span, nth: null, bpm: null }, stacks: [], pick: "Random", every: null, off: false } } }));
    writeFileSync(path, JSON.stringify({ ...show, things: [...show.things, ...rules] }));
    await use(path);
  },
});

test("the bars of a rule of Auto-DJ: only an end that moves has a handle, and no drag and no key changes First to Last or back in 1 step", async ({ page, engine: ENGINE }) => {
  await openDesk(page, ENGINE, "Auto-DJ");
  const rule = page.locator('[data-widget="autoRule"]');
  const picked = rule.getByRole("radiogroup", { name: "Bars" }).getByRole("radio", { checked: true });
  const shows = async (why: string, bars: string, handles: string[]) => {
    await settled(page);
    await expect.soft(picked, `${why}: the bars`).toHaveText(bars, { timeout: 500 });
    expect.soft(await rule.getByRole("slider").evaluateAll((all) => all.map((each) => each.ariaLabel)), `${why}: the handles`).toEqual(handles);
  };
  for (const [at, { bars, handles, steps }] of RULES.entries()) {
    await test.step(bars, async () => {
      await widgetOf(page, "Rules").getByRole("option").nth(at).click();
      await shows(bars, bars, handles);
      for (const { does, on, from, to, ...then } of steps) {
        const handle = rule.getByRole("slider", { name: on });
        if (typeof to === "string") {
          if (on) await handle.focus();
          await page.keyboard.press(to);
        } else {
          const box = (await rule.locator(".r-cells").boundingBox())!;
          const y = box.y + box.height / 2;
          const line = (bar: number) => ({ x: box.x + (bar * box.width) / BARS, y });
          const middle = (bar: number) => line(bar - 0.5);
          const ownBox = on ? await handle.boundingBox() : null;
          await drag(page, ownBox ? { x: ownBox.x + ownBox.width / 2, y } : middle(from!), on ? line(to) : middle(to));
        }
        await shows(`${bars}, ${does}`, then.bars, then.handles);
      }
    });
  }
});
