import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf, type Checked } from "../checks";
import type { Frame } from "../frames";

const OUTPUT = 1;
/** The Fade in of Cue stack 2: the text in the field "Fade in", and the time in milliseconds. */
const FADE_IN = "1.5";
const FADE_MS = 1500;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/**
 * Cue stack 1: the Mover at 50% with Green 80% and Blue 100%. Its intensity gives 128 at its two dimmer channels, Spot at 1/6 and Wash at 1/14.
 * The Wash mixes the colour: 204 at 1/17 and 255 at 1/18. The colour wheel of the Spot goes to the nearest colour, Light blue: 108 at 1/8 (A 20).
 */
const LIGHT_BLUE: Lit = { "1/6": 128, "1/8": 108, "1/14": 128, "1/17": 204, "1/18": 255, "1/21": 5 };
/** Cue stack 2: the Mover at full with Red 100% and Green 60%: 255 at 1/6, 1/14 and 1/16, and 153 at 1/17. The nearest colour of the wheel is Orange: 36 at 1/8. */
const ORANGE: Lit = { "1/6": 255, "1/8": 36, "1/14": 255, "1/16": 255, "1/17": 153, "1/21": 5 };
/** Cue stack 3: the UV wash at 50%, 128 at its dimmer at 1/27. */
const UV_HALF: Lit = { "1/21": 5, "1/27": 128 };
/** The colour wheel of the Mover is a jump channel. From the frame of the start it has the value of Cue stack 2: Orange, 36. */
const WHEEL = { channel: "Color wheel", value: 36 };

/** A fade channel of the Mover: its value below at the start of Cue stack 2, and its value in Cue stack 2. */
type Fade = { channel: string; start: number; end: number };

/**
 * The two starts of Cue stack 2: from rest, and over Cue stack 1. The colour of a cue sets red, green and blue together (A 15),
 * so Cue stack 2 also sets Blue to 0. The White channel of the Wash stays at 0, because each fade channel goes in its own straight line.
 */
const STARTS: Array<{ over: string | null; below: Lit; fades: Fade[] }> = [
  {
    over: null,
    below: REST,
    fades: [
      { channel: "Spot: Dimmer", start: 0, end: 255 },
      { channel: "Wash: Dimmer", start: 0, end: 255 },
      { channel: "Red", start: 0, end: 255 },
      { channel: "Green", start: 0, end: 153 },
      { channel: "Blue", start: 0, end: 0 },
      { channel: "White", start: 0, end: 0 },
    ],
  },
  {
    over: "Cue stack 1",
    below: LIGHT_BLUE,
    fades: [
      { channel: "Spot: Dimmer", start: 128, end: 255 },
      { channel: "Wash: Dimmer", start: 128, end: 255 },
      { channel: "Red", start: 0, end: 255 },
      { channel: "Green", start: 204, end: 153 },
      { channel: "Blue", start: 255, end: 0 },
      { channel: "White", start: 0, end: 0 },
    ],
  },
];

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await expect.poll(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(programmer: Locator, name: string, to: number) {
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

/**
 * In the programmer, presses the button of `fixture`, moves each fader of `faders` to its percent and presses Record. Before Record the output sends `lit`.
 * The new cue stack `name` starts, and the output does not change (M12). Its button then stops it: the output is at rest.
 */
async function recordCue(page: Page, engine: string, debug: Locator, fixture: string, faders: Array<[string, number]>, lit: Lit, name: string) {
  const programmer = page.getByRole("region", { name: "Programmer" });
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await toggle(button, true);
  for (const [fader, percent] of faders) await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const stack = buttonOf(page, name);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);
}

/** The toggle button "Cue stack options" of Execute (A 27). */
const optionsButton = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });

/** Presses "Cue stack options", then the button of the cue stack `name`: its options show, and the cue stack does not start or stop (A 27). */
async function optionsOf(page: Page, name: string) {
  await toggle(optionsButton(page), true);
  await buttonOf(page, name).click();
  const options = page.getByRole("region", { name: `Options of ${name}`, exact: true });
  await expect(options).toHaveCount(1);
  return options;
}

/** The time of the frame of the start: the first frame of `device` after the time `after` that is not the same as the frame at `after`. */
function startOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && !isDeepStrictEqual(frame.channels, last?.channels));
  if (!changed) throw new Error(`The output did not change after ${after} ms.`);
  return timeOf(changed);
}

/**
 * Starts Cue stack 2 from rest, then over Cue stack 1, on `engine`, and checks each frame of its Fade in at the fake DDP device `device`.
 * At the frame of the start each fade channel has the value below, and the colour wheel has the value of the cue at once.
 * Then each fade channel goes in a straight line to the value of the cue in 1.5 s, and stays there.
 */
async function startsWithFadeIn(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, device: string, check: (checked: Checked) => void) {
  for (const { over, below, fades } of STARTS) {
    // Over Cue stack 1: start it first. Its Fade in is 0 s, so its values are at the output at once.
    if (over) {
      await toggle(buttonOf(page, over), true);
      await expectOutput(engine, debug, below);
    }
    await clock.advance(100);

    // Start Cue stack 2, and advance 2 s.
    const before = await clock.now();
    await toggle(buttonOf(page, "Cue stack 2"), true);
    await clock.advance(FADE_MS + 500);
    const end = await clock.now();
    const frames = recording.read();
    const start = startOf(frames.frames, device, before);
    for (const { channel, start: value } of fades) check(expectValue(frames, { fixture: "Mover", channel, from: start, to: start, value }));
    for (const { channel, start: from, end: to } of fades) check(expectFade(frames, { fixture: "Mover", channel, from: start, to: start + FADE_MS, start: from, end: to, tolerance: { frames: 0, value: 1 } }));
    check(expectValue(frames, { fixture: "Mover", channel: WHEEL.channel, from: start, to: end, value: WHEEL.value }));
    check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
    await expectOutput(engine, debug, ORANGE);

    // Stop Cue stack 2: the output goes back to the value below. Stop Cue stack 1: the output is at rest.
    await toggle(buttonOf(page, "Cue stack 2"), false);
    await expectOutput(engine, debug, below);
    if (over) {
      await toggle(buttonOf(page, over), false);
      await expectOutput(engine, debug, REST);
    }
  }
}

// CUE-FADE-IN (Q17, Q24, M9, M20, M21): each cue has a Fade in time in seconds (Q17, M9). The operator records two cue stacks on the Mover in the programmer, as in CUE-RECORD.
// A new cue has the Fade in 0 s: Record does not change the output (M12), and Cue stack 1 jumps to its values when it starts. The operator sets the Fade in of
// Cue stack 2 to 1.5 s in its options. When Cue stack 2 starts, each fade channel goes in a straight line from the value below to the value of the cue in 1.5 s,
// then it stays there. The value below is the home value at rest, or the value of the cue stack that controls the channel below it (M20).
// The colour wheel is a jump channel: it has the value of the cue from the frame of the start (M20). The programmer has no control for a shutter or a colour macro,
// so the colour wheel is the jump channel of this test. The test reads each frame of a fake DDP device in virtual time, and the debug mode of the output.
// On one priority level the intensity is HTP (Q24, LEVEL-HTP-LTP). So Cue stack 1 is on the level Low, and Cue stack 2 on Normal has control of each channel that it sets (M15).
// The show file keeps the Fade in: the desk opens the show file again, the field shows 1.5, and the two starts of Cue stack 2 give the same frames again.
// The decision for a missing decision, in DECISIONS.md:
// (A 39) The options of a cue stack have the field "Fade in" after "Rows", as the Fade in time of a cue in the Cue Stack window of MagicQ. It holds the Fade in
// of the cue of the cue stack, in seconds. A new cue has 0 s, so Record does not change the output (M12). Type a time, for example 1.5, then press Enter or leave
// the field, as for "Columns". The fade starts at the frame of the start: there the fade channels have the value below.
test("set the Fade in of a cue stack to 1.5 s in its options: when it starts, the intensity and the colour of the Mover go in a straight line from the value below to the values of the cue in 1.5 s, from rest and over a cue stack on the level Low, and the colour wheel jumps at once; the show file keeps the Fade in", { tag: ["@CUE-FADE-IN"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(100);
  await recording.mark();

  // Record Cue stack 1: the Mover at 50%, Green 80% and Blue 100%. Record Cue stack 2: the Mover at full, Red 100% and Green 60%.
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 50], ["Green", 80], ["Blue", 100]], LIGHT_BLUE, "Cue stack 1");
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 100], ["Red", 100], ["Green", 60]], ORANGE, "Cue stack 2");

  // The options of Cue stack 1: the Fade in of a new cue is 0 s. Set its priority level to Low.
  const first = await optionsOf(page, "Cue stack 1");
  await expect(first.getByLabel("Fade in", { exact: true })).toHaveValue("0");
  const low = first.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: "Low", exact: true });
  await low.click();
  await expect(low).toHaveAttribute("aria-checked", "true");
  await toggle(optionsButton(page), false);

  // The options of Cue stack 2: its Fade in is 0 s. Type 1.5 and press Enter. The cue stack does not start: the output is at rest.
  const fadeIn = (await optionsOf(page, "Cue stack 2")).getByLabel("Fade in", { exact: true });
  await expect(fadeIn).toHaveValue("0");
  await fadeIn.fill(FADE_IN);
  await fadeIn.press("Enter");
  await expect(fadeIn).toHaveValue(FADE_IN);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Start Cue stack 2 from rest, then over Cue stack 1: each frame of its Fade in.
  await startsWithFadeIn(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

  // Record Cue stack 3: the UV wash at 50%. The show file that holds Cue stack 3 holds each change before it, also the Fade in of Cue stack 2.
  await recordCue(page, ENGINE, debug, "UV wash", [["Intensity", 50]], UV_HALF, "Cue stack 3");
  await expect.poll(() => readFileSync(show, "utf8").includes('"Cue stack 3"')).toBe(true);

  // The desk opens a copy of the show file in a new engine. The output is at rest.
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(again.engine, debugAgain, REST);
  await again.clock.advance(100);
  await again.recording.mark();

  // The options of each cue stack show its Fade in from the show file: 1.5 s for Cue stack 2, and 0 s for Cue stack 1 and Cue stack 3.
  for (const [name, time] of [["Cue stack 1", "0"], ["Cue stack 2", FADE_IN], ["Cue stack 3", "0"]]) {
    await expect((await optionsOf(page, name)).getByLabel("Fade in", { exact: true })).toHaveValue(time);
    await toggle(optionsButton(page), false);
  }
  await expectOutput(again.engine, debugAgain, REST);

  // Start Cue stack 2 from rest, then over Cue stack 1, again: each frame of its Fade in is the same as before.
  await startsWithFadeIn(page, again, debugAgain, device.name, check);
});
