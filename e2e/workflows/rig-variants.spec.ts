import { expect, GARAGE, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf, type Channel } from "../checks";
import type { Frame } from "../frames";
import { plugWidget } from "../widget";
import { useLayout } from "../layout";
import { afterEngine } from "../settled";

const OUTPUT = 1;
/** The Fade in of Cue stack 1: the text in the field "Fade in", and the time in milliseconds. */
const FADE_IN = "1.5";
const FADE_MS = 1500;

/** A patch entry of the show file. */
type Placed = { fixture: number; name: string; mode: string; at: { universe: number; address: number }; first: number };
/** The show file: its patch, and the other parts unchanged. */
type Show = { patch: Placed[] } & Record<string, unknown>;

/** The garage rig with the Mover at `universe`/`address`. */
const moverAt = (show: Show, universe: number, address: number): Show => ({ ...show, patch: show.patch.map((entry) => (entry.name === "Mover" ? { ...entry, at: { universe, address } } : entry)) });

/**
 * The garage rig with 8 universes (Q7): the LED Matrix line 5, 6 and 7, copies of the LED Matrix line 4, on channels 1 to 320 of universe 6, 7 and 8.
 * Each line has 80 lights. The Mover goes to the free address 8/401, so the checks read a channel of universe 8.
 */
function eightUniverses(show: Show): Show {
  const line = show.patch.find((entry) => entry.name === "LED Matrix line 4")!;
  const added = [5, 6, 7].map((number, k) => ({ ...line, fixture: line.fixture + 1 + k, name: `LED Matrix line ${number}`, at: { universe: number + 1, address: 1 }, first: line.first + 80 * (k + 1) }));
  return moverAt({ ...show, patch: [...show.patch, ...added] }, 8, 401);
}

/**
 * The calculated variants of the garage rig. `rig` makes the show file from the garage rig, so no second show file is in git.
 * `output` is the output of the variant: a DDP output to a fake DDP device that sends `count` universes from universe 1 at 60 a second,
 * or a DMX USB Pro that sends universe 1 at 44 a second (A 6). `dimmer` is the DMX address of the Spot dimmer of the Mover in the variant.
 */
const VARIANTS: Array<{ name: string; rig: (show: Show) => Show; output: { Ddp: { count: number } } | "DmxUsbPro"; dimmer: string }> = [
  { name: "a moved fixture", rig: (show) => moverAt(show, 1, 201), output: { Ddp: { count: 1 } }, dimmer: "1/206" },
  { name: "a DMX USB Pro output", rig: (show) => show, output: "DmxUsbPro", dimmer: "1/6" },
  { name: "the rig with 8 universes", rig: eightUniverses, output: { Ddp: { count: 8 } }, dimmer: "8/406" },
];

/** The fade channels of the Mover in Cue stack 1: Intensity 100%, Red 100% and Green 60%. The colour of a cue sets Blue to 0 (A 15). */
const FADES: Array<{ channel: string; end: number }> = [
  { channel: "Spot: Dimmer", end: 255 },
  { channel: "Wash: Dimmer", end: 255 },
  { channel: "Red", end: 255 },
  { channel: "Green", end: 153 },
  { channel: "Blue", end: 0 },
];
/** The colour wheel of the Spot is a jump channel. The nearest colour of the wheel is Orange: 36 (A 20). */
const WHEEL = { channel: "Color wheel", value: 36 };

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(programmer: Locator, name: string, to: number) {
  await useLayout(programmer.page(), "Programmer");
  const fader = programmer.getByRole("slider", { name, exact: true });
  const most = Number(await fader.getAttribute("aria-valuemax"));
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(most));
  for (let at = most - 10; at >= to; at -= 10) {
    await fader.press("PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The value of the DMX channel `channel` in the debug mode of the output (Q50). */
async function valueAt(engine: string, { universe, address }: Channel) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return bytes[(universe - first) * 512 + address - 1];
}

/** Checks the output at `engine` and the debug mode in the UI: `value` at the DMX channel `channel`. */
async function expectOutput(engine: string, debug: Locator, channel: Channel, value: number) {
  await afterEngine(() => valueAt(engine, channel)).toBe(value);
  await useLayout(debug.page(), "Outputs");
  const mark = debug.locator(`[data-channel="${channel.universe}/${channel.address}"]`);
  if (value === 0) await expect(mark).toHaveCount(0);
  else await expect(mark).toHaveAttribute("data-value", String(value));
}

/** The time of the frame of the start: the first frame of `device` after the time `after` that is not the same as the frame at `after`. */
function startOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && !isDeepStrictEqual(frame.channels, last?.channels));
  if (!changed) throw new Error(`The output did not change after ${after} ms.`);
  return timeOf(changed);
}

/** The variant of the garage rig that the engine of the test opens. Its show file comes from `GARAGE` at the start of the test. */
const it = test.extend<{ variant: string }>({
  variant: [VARIANTS[0].name, { option: true }],
  show: async ({ variant }, use, testInfo) => {
    const show = testInfo.outputPath("garage.bossylights");
    const garage: Show = JSON.parse(readFileSync(GARAGE, "utf8"));
    writeFileSync(show, JSON.stringify(VARIANTS.find(({ name }) => name === variant)!.rig(garage)));
    await use(show);
  },
});

// RIG-VARIANTS (Q7, DESIGN 3.5): the same workflow of CUE-RECORD and CUE-FADE runs on calculated variants of the garage rig. Code makes each variant
// from `e2e/garage.bossylights`: the Mover moved to 1/201, a DMX USB Pro output in place of the DDP output, and the rig with 8 universes of Q7
// with pixel strips, where a DDP output sends universes 1 to 8 and the Mover is at 8/401. The checks name the Mover and its channels, so they are the same
// for each variant: the mark of the rig gives the DMX address of each channel. The test checks that address for each variant, so the variant is really open.
// The operator records Cue stack 1 on the Mover in the programmer and sets its Fade in to 1.5 s. When it starts, each fade channel goes in a straight line
// from the home value to the value of the cue in 1.5 s, and the colour wheel jumps at once. When it stops, its Fade out of 0 s jumps back to the home value.
// The test reads each frame of the fake device in virtual time, and the debug mode of the output.
for (const { name, output, dimmer } of VARIANTS) {
  it.describe(name, () => {
    it.use({ variant: name });
    it(`on the garage rig with ${name}: record a cue stack on the Mover and set its Fade in to 1.5 s; when it starts, the intensity and the colour of the Mover go in a straight line to the values of the cue in 1.5 s and the colour wheel jumps, and when it stops, the output goes back to rest; the checks name the Mover, so they are the same for each variant`, { tag: ["@RIG-VARIANTS"] }, async ({ page, engine: ENGINE, network, adapters, clock, recording, check }) => {
      // The output, set before the item: a DDP output to a fake DDP device, or a DMX USB Pro.
      const device = output === "DmxUsbPro" ? await plugWidget(adapters, "EN000001") : await network.plug("Strip");
      const kind = output === "DmxUsbPro" ? { DmxUsbPro: { adapter: 1 } } : { Ddp: { address: (device as { address: string }).address, color: "Rgbw" as const } };
      const count = output === "DmxUsbPro" ? 1 : output.Ddp.count;
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind, universes: { first: 1, count }, rate: output === "DmxUsbPro" ? "44" : "60" } })).toBe("Accepted");

      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");

      // The debug mode of the output in the output list.
      const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: output === "DmxUsbPro" ? "DMX USB Pro" : `DDP to ${(device as { address: string }).address}` });
      await useLayout(page, "Outputs");
      await line.getByRole("button", { name: "Debug" }).click();
      const debug = line.getByTestId(`debug-${OUTPUT}`);
      await expect(debug).toHaveCount(1);

      // The mark keeps the patch and the output for the checks. It gives the address of the Spot dimmer of the Mover in this variant.
      await clock.advance(await framePeriod(ENGINE));
      await recording.mark();
      const mover = recording.read().rigs[0].fixtures.find((fixture) => fixture.name === "Mover")!;
      const spot = mover.channels.find((channel) => channel.name === "Spot: Dimmer")!;
      expect(`${spot.universe}/${spot.address}`).toBe(dimmer);
      await expectOutput(ENGINE, debug, spot, 0);

      // Record Cue stack 1: the Mover at full with Red 100% and Green 60%. The new cue stack starts, and the output does not change (M12). Its button stops it.
      const programmer = page.getByRole("region", { name: "Programmer" });
      const fixture = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true });
      await useLayout(page, "Programmer");
      await toggle(fixture, true);
      for (const [fader, percent] of [["Intensity", 100], ["Red", 100], ["Green", 60]] as const) await faderTo(programmer, fader, percent);
      await expectOutput(ENGINE, debug, spot, 255);
      await useLayout(page, "Programmer");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(fixture).toHaveAttribute("aria-pressed", "false");
      const stack = buttonOf(page, "Cue stack 1");
      await useLayout(page, "Show");
      await expect(stack).toHaveAttribute("aria-pressed", "true");
      await expectOutput(ENGINE, debug, spot, 255);
      await useLayout(page, "Show");
      await toggle(stack, false);
      await expectOutput(ENGINE, debug, spot, 0);

      // In the options of Cue stack 1, type 1.5 in "Fade in" and press Enter. The cue stack does not start.
      const optionsButton = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });
      await useLayout(page, "Show");
      await toggle(optionsButton, true);
      await stack.click();
      const fadeIn = page.getByRole("region", { name: "Options of Cue stack 1", exact: true }).getByLabel("Fade in", { exact: true });
      await expect(fadeIn).toHaveValue("0");
      await fadeIn.fill(FADE_IN);
      await fadeIn.press("Enter");
      await expect(fadeIn).toHaveValue(FADE_IN);
      await toggle(optionsButton, false);
      await expect(stack).toHaveAttribute("aria-pressed", "false");
      await expectOutput(ENGINE, debug, spot, 0);
      await clock.advance(await framePeriod(ENGINE));

      // Start Cue stack 1, and advance 2 s. At the frame of the start each fade channel has its home value 0. Then it goes in a straight line
      // to the value of the cue in 1.5 s, and stays there. The colour wheel has the value of the cue from the frame of the start.
      const before = await clock.now();
      await useLayout(page, "Show");
      await toggle(stack, true);
      await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
      const end = await clock.now();
      const frames = recording.read();
      const start = startOf(frames.frames, device.name, before);
      for (const { channel } of FADES) check(expectValue(frames, { fixture: "Mover", channel, from: start, to: start, value: 0 }));
      for (const { channel, end: value } of FADES) check(expectFade(frames, { fixture: "Mover", channel, from: start, to: start + FADE_MS, start: 0, end: value, tolerance: { frames: 0, value: 1 } }));
      check(expectValue(frames, { fixture: "Mover", channel: WHEEL.channel, from: start, to: end, value: WHEEL.value }));
      check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
      await expectOutput(ENGINE, debug, spot, 255);

      // Stop Cue stack 1, and advance 0.5 s. Its Fade out is 0 s: at the frame of the stop each channel jumps to its home value 0, and stays there.
      const running = await clock.now();
      await useLayout(page, "Show");
      await toggle(stack, false);
      await clock.advance(FADE_MS / 3);
      const last = await clock.now();
      const stopped = recording.read();
      const stop = startOf(stopped.frames, device.name, running);
      for (const { channel } of [...FADES, WHEEL]) check(expectValue(stopped, { fixture: "Mover", channel, from: stop, to: last, value: 0 }));
      check(expectNoDroppedFrames(stopped, { fixture: "Mover", channel: "Spot: Dimmer", from: running, to: last }));
      await expectOutput(ENGINE, debug, spot, 0);
    });
  });
}
