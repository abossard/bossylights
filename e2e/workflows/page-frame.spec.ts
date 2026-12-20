import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { query, send, sent } from "../api";
import { recordCommands, sentBy } from "../commands";
import { changes, type Lit } from "../delta";
import { barControls, useLayout } from "../layout";
import { recordPictures, shownAt, type Shown } from "../page-frame";

// POLL-TO-EVENT: a test waits for the event "the page shows the picture of frame N", and then checks the value one time.
// The status of the connection, `[data-testid="status"]`, has the attribute `data-frame`: the engine frame of the picture that the page shows (`e2e/page-frame.ts`).
// The page shows a frame when its picture of it is final: at that moment the debug cells of the output show the DMX values that the output sent in that frame.
// The test records what the page shows at each new frame, with the debug mode of the output on. The operator holds the UV wash at full in the programmer (255 at 1/27),
// then presses PageDown on a fader, one time or in a burst. In virtual time each command that the engine accepts runs 1 engine frame, so the page shows the frame of the last
// command at the end of the burst. At that moment the debug cells show the final value, equal to the bytes that the output sent. The page never shows a frame
// that the engine has not run.

const OUTPUT = 1;
/** The UV wash of the garage rig (Q58) has its dimmer at 1/27: full intensity gives 255. */
const UV_WASH = "1/27";

/** The press of a run: PageDown on `fader` in the programmer or in the bar, `presses` times, from 100%. `delta` is the channel that the run changes, with its value after it. */
const RUNS: Array<{ fader: "Intensity" | "Grand Master"; presses: number; delta: Lit }> = [
  { fader: "Intensity", presses: 1, delta: { [UV_WASH]: 230 } },
  { fader: "Intensity", presses: 5, delta: { [UV_WASH]: 128 } },
  { fader: "Grand Master", presses: 5, delta: { [UV_WASH]: 128 } },
];

/** The desk of a run: the page, its engine and the debug cells of its output. */
type Desk = { page: Page; engine: string; debug: Locator };

/** Each channel of universe 1 that is not 0, with its value, as the output sent it. */
async function litOf(engine: string): Promise<Lit> {
  const { bytes } = await sent(engine, OUTPUT);
  return Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/**
 * The operator does `act`, a press in the UI. The page then shows the picture of the engine frame of its last command:
 * `shown` is what the page showed at that moment, and `engine` is the frame that the engine has run now.
 */
async function operated(desk: Desk, act: () => Promise<void>) {
  const before = (await query(desk.engine)).state.frame;
  const commands = await sentBy(desk.page, act);
  expect(commands.length, "the press sends a command to the engine").toBeGreaterThan(0);
  const shown: Shown = await shownAt(desk.page, before + commands.length);
  return { shown, commands: commands.length, engine: (await query(desk.engine)).state.frame };
}

/** In the programmer, the operator presses the button of the UV wash, then End on Intensity. */
async function holdAtFull(page: Page) {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer", exact: true });
  const wash = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "UV wash", exact: true });
  await wash.click();
  await expect(wash).toHaveAttribute("aria-pressed", "true");
  const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
  await intensity.focus();
  await intensity.press("End");
}

for (const { fader, presses, delta } of RUNS) {
  test(
    `after ${presses} ${presses === 1 ? "press" : "presses"} of PageDown on ${fader}, the page shows the frame of the last command, and at that moment its debug cells show the DMX values of that frame`,
    { tag: ["@POLL-TO-EVENT"] },
    async ({ page, engine, network }) => {
      const device = await network.plug("Strip");
      expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
      await page.goto(`/?engine=ws://${engine}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      await recordCommands(page);
      const debug = await debugOf(page, device.address);
      await recordPictures(debug);
      const desk: Desk = { page, engine, debug };

      // The operator holds the UV wash at full: the page shows the frame of the commands, and its debug cells show 255 at 1/27.
      const held = await operated(desk, () => holdAtFull(page));
      expect(held.shown.frame, "the page shows the frame that the engine ran").toBeLessThanOrEqual(held.engine);
      expect(held.shown.lit, `the debug cells at the frame ${held.shown.frame}`).toMatchObject({ [UV_WASH]: 255 });

      // The presses: the page shows the frame of the last command, and the debug cells show the final value at that moment.
      if (fader === "Intensity") await useLayout(page, "Programmer");
      const container = fader === "Intensity" ? page.getByRole("region", { name: "Programmer", exact: true }) : await barControls(page);
      const slider = container.getByRole("slider", { name: fader, exact: true });
      const run = await operated(desk, async () => {
        await slider.focus();
        for (let press = 0; press < presses; press += 1) await slider.press("PageDown");
      });
      expect(run.commands, "one command for each press").toBe(presses);
      expect(run.shown.frame, "the page shows the frame that the engine ran").toBeLessThanOrEqual(run.engine);
      expect(run.shown.frame, "the page shows a frame after the frame of the hold").toBeGreaterThan(held.shown.frame);
      expect(changes(held.shown.lit, run.shown.lit), `the debug cells at the frame ${run.shown.frame}`).toEqual(delta);
      // The debug cells show the bytes that the output sent.
      expect(await litOf(engine)).toEqual(run.shown.lit);
    },
  );
}
