import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { send, sent } from "../api";
import { expectNoDroppedFrames, expectValue, timeOf, type Checked } from "../checks";
import type { Frame } from "../frames";

const OUTPUT = 1;
/** A press on PageUp moves a fader up by 10%. The first press moves the fader from 0% to 10%: the level 26, as for the Grand Master (A 45). */
const STEP = 10;
const FIRST_LEVEL = 26;
/** The fader of each play goes up to 50%: the level 128 (A 45). */
const HALF = 50;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/**
 * Cue stack 1: the Mover at full with Green 80% and Blue 100%. Its intensity gives 255 at its two dimmer channels, Spot at 1/6 and Wash at 1/14.
 * The Wash mixes the colour: 204 at 1/17 and 255 at 1/18. The colour wheel of the Spot goes to the nearest colour, Light blue: 108 at 1/8 (A 20).
 */
const LIGHT_BLUE_FULL: Lit = { "1/6": 255, "1/8": 108, "1/14": 255, "1/17": 204, "1/18": 255, "1/21": 5 };
/** Cue stack 1 with its fader at 50%: the fader scales the two dimmers to 128. The colour and the colour wheel are not the intensity: they do not change. */
const LIGHT_BLUE_HALF: Lit = { "1/6": 128, "1/8": 108, "1/14": 128, "1/17": 204, "1/18": 255, "1/21": 5 };
/** Cue stack 2: the Strobe at Blue 100%, 255 at 1/83. */
const STROBE_FULL: Lit = { "1/21": 5, "1/83": 255 };
/** Cue stack 2 with its fader at 50%: the Strobe has no dimmer channel, so the fader scales its colour (A 19, A 45): 128 at 1/83. */
const STROBE_HALF: Lit = { "1/21": 5, "1/83": 128 };
/** Cue stack 3: the Mover at 20% with Red 100% and Green 60%: 51 at the two dimmers, 255 at 1/16 and 153 at 1/17. The nearest colour of the wheel is Orange: 36 at 1/8. */
const ORANGE_LOW: Lit = { "1/6": 51, "1/8": 36, "1/14": 51, "1/16": 255, "1/17": 153, "1/21": 5 };

/** One channel of a fixture and its value at the output. */
type Value = [fixture: string, channel: string, value: number];

/** The channels of the Mover in Cue stack 1 with the dimmers at `dimmer`: Light blue, and the colour wheel at Light blue, 108. */
const lightBlue = (dimmer: number): Value[] => [
  ["Mover", "Spot: Dimmer", dimmer],
  ["Mover", "Wash: Dimmer", dimmer],
  ["Mover", "Red", 0],
  ["Mover", "Green", 204],
  ["Mover", "Blue", 255],
  ["Mover", "Color wheel", 108],
];

/**
 * Each play moves the fader of a cue stack from 0% up to 50% with PageUp, then back to 0% with Home. When `over` is a cue stack, its button starts it first.
 * `below` is the output before the fader leaves 0%, and `up` the output with the fader at 50%.
 * `first` gives the values at the frame where the fader leaves 0%, at 10%: the cue stack starts there as the latest (M17), so its colour has control at once.
 * `half` gives the values of each frame with the fader at 50%. `stopped` gives the values of each frame from the frame where the fader is at 0%:
 * the cue stack stops (M18), and each channel has the value below at once, because the Fade out of the cue stack is 0 s.
 */
const PLAYS: Array<{ fader: string; over: string | null; below: Lit; up: Lit; first: Value[]; half: Value[]; stopped: Value[] }> = [
  // From rest: the fader scales the two dimmers of the Mover. At 0% the output is at rest.
  {
    fader: "Cue stack 1",
    over: null,
    below: REST,
    up: LIGHT_BLUE_HALF,
    first: lightBlue(FIRST_LEVEL),
    half: lightBlue(128),
    stopped: [
      ["Mover", "Spot: Dimmer", 0],
      ["Mover", "Wash: Dimmer", 0],
      ["Mover", "Red", 0],
      ["Mover", "Green", 0],
      ["Mover", "Blue", 0],
      ["Mover", "Color wheel", 0],
    ],
  },
  // The Strobe has no dimmer channel: the fader scales its blue. At 0% the output is at rest.
  {
    fader: "Cue stack 2",
    over: null,
    below: REST,
    up: STROBE_HALF,
    first: [
      ["Strobe", "Red", 0],
      ["Strobe", "Green", 0],
      ["Strobe", "Blue", FIRST_LEVEL],
    ],
    half: [
      ["Strobe", "Red", 0],
      ["Strobe", "Green", 0],
      ["Strobe", "Blue", 128],
    ],
    stopped: [["Strobe", "Blue", 0]],
  },
  // Over Cue stack 3, which started before: Cue stack 1 starts as the latest, so its colour has control. At 0% the output goes back to Cue stack 3 alone.
  {
    fader: "Cue stack 1",
    over: "Cue stack 3",
    below: ORANGE_LOW,
    up: LIGHT_BLUE_HALF,
    // At 10% the dimmers keep 51 of Cue stack 3, the higher intensity (HTP). The colour is the colour of Cue stack 1, the latest (LTP).
    first: lightBlue(51),
    half: lightBlue(128),
    stopped: [
      ["Mover", "Spot: Dimmer", 51],
      ["Mover", "Wash: Dimmer", 51],
      ["Mover", "Red", 255],
      ["Mover", "Green", 153],
      ["Mover", "Blue", 0],
      ["Mover", "Color wheel", 36],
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

/** The grid of Execute. */
const gridOf = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid");

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => gridOf(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The fader of the cue stack `name` on the grid of Execute. It has the name of the cue stack (A 44). */
const faderOf = (page: Page, name: string) => gridOf(page).getByRole("slider", { name, exact: true });

/**
 * In the programmer, presses the button of `fixture`, moves each fader of `faders` to its percent and presses Record. Before Record the output sends `lit`.
 * The new cue stack `name` starts, and the output does not change (M12). Its Fade out is 0 s: its button then stops it, and the output is at rest at once.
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

/** The choice "Playback" in the options of a cue stack (A 44). */
const playbackOf = (options: Locator) => options.getByRole("radiogroup", { name: "Playback", exact: true });

/** Checks the choice "Playback" in the options of a cue stack: Button and Fader, and only `playback` is selected. */
async function expectPlayback(options: Locator, playback: "Button" | "Fader") {
  await expect(playbackOf(options).getByRole("radio")).toHaveCount(2);
  for (const each of ["Button", "Fader"]) await expect(playbackOf(options).getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === playback));
}

/**
 * The options of the cue stack `name` show Playback Button: a new cue stack has a button. Press Fader in "Playback" and close the options:
 * a fader with the name of the cue stack is on the grid at 0%, and the button is not (A 44). The cue stack does not start: the output is at rest.
 */
async function setFader(page: Page, engine: string, debug: Locator, name: string) {
  const options = await optionsOf(page, name);
  await expectPlayback(options, "Button");
  await playbackOf(options).getByRole("radio", { name: "Fader", exact: true }).click();
  await expectPlayback(options, "Fader");
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, name)).toHaveCount(0);
  await expect(faderOf(page, name)).toHaveAttribute("aria-valuenow", "0");
  await expectOutput(engine, debug, REST);
}

/** The time of the frame of a change: the first frame of `device` after the time `after` that is not the same as the frame at `after`. */
function changeOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && !isDeepStrictEqual(frame.channels, last?.channels));
  if (!changed) throw new Error(`The output did not change after ${after} ms.`);
  return timeOf(changed);
}

/** Does each play of `PLAYS` on `engine`, and checks each frame at the fake DDP device `device` and the debug mode of the output. */
async function plays(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, device: string, check: (checked: Checked) => void) {
  for (const { fader: name, over, below, up, first, half, stopped } of PLAYS) {
    const fader = faderOf(page, name);
    await expect(fader).toHaveAttribute("aria-valuenow", "0");
    if (over) {
      await toggle(buttonOf(page, over), true);
      await expectOutput(engine, debug, below);
    }
    await clock.advance(100);

    // Move the fader up to 50% with PageUp. The first press moves it from 0% to 10%: the cue stack starts as the latest at that frame.
    const before = await clock.now();
    await fader.focus();
    for (let at = STEP; at <= HALF; at += STEP) {
      await fader.press("PageUp");
      await expect(fader).toHaveAttribute("aria-valuenow", String(at));
    }
    await expectOutput(engine, debug, up);
    const raised = await clock.now();
    await clock.advance(500);
    const end = await clock.now();
    const frames = recording.read();
    const start = changeOf(frames.frames, device, before);
    for (const [fixture, channel, value] of first) check(expectValue(frames, { fixture, channel, from: start, to: start, value }));
    for (const [fixture, channel, value] of half) check(expectValue(frames, { fixture, channel, from: raised, to: end, value }));
    check(expectNoDroppedFrames(frames, { fixture: first[0][0], channel: first[0][1], from: before, to: end }));
    await expectOutput(engine, debug, up);

    // Move the fader to 0% with Home: the cue stack stops. Each channel has the value below at once, and keeps it.
    const running = await clock.now();
    await fader.press("Home");
    await expect(fader).toHaveAttribute("aria-valuenow", "0");
    await clock.advance(500);
    const last = await clock.now();
    const after = recording.read();
    const stop = changeOf(after.frames, device, running);
    for (const [fixture, channel, value] of stopped) check(expectValue(after, { fixture, channel, from: stop, to: last, value }));
    check(expectNoDroppedFrames(after, { fixture: stopped[0][0], channel: stopped[0][1], from: running, to: last }));
    await expectOutput(engine, debug, below);

    // Stop the cue stack below with its button: the output is at rest.
    if (over) {
      await toggle(buttonOf(page, over), false);
      await expectOutput(engine, debug, REST);
    }
  }
}

// STACK-FADER-START (Q33, M17, M18): a control in Execute can be a fader for the intensity of a cue stack (Q33). The operator records Cue stack 1 on the Mover,
// Cue stack 2 on the Strobe and Cue stack 3 on the Mover, as in CUE-RECORD. In the options of Cue stack 1 and Cue stack 2 the operator sets "Playback" to Fader:
// the fader of each cue stack is in the cell of its button, at 0%. Cue stack 3 keeps its button.
// When a fader leaves 0%, its cue stack starts as the latest (M17): over Cue stack 3, which started before, the colour of Cue stack 1 has control
// from the first frame. The percent of the fader scales the intensity of the cue stack: 50% gives 128 at the dimmers of the Mover, and at the blue of the Strobe,
// which has no dimmer channel (A 19). The colour of the Mover is not the intensity, so the fader does not scale it. At 0% the cue stack stops (M18):
// each channel goes back to the value below, the home value or Cue stack 3. Its Fade out is 0 s, so the stop is a jump.
// The test reads each frame of a fake DDP device in virtual time, and the debug mode of the output. The show file keeps the fader: the desk opens
// the show file again, the faders of Cue stack 1 and Cue stack 2 are on the grid at 0%, Cue stack 3 has its button, and each play gives the same frames again.
// The decisions for a missing decision, in DECISIONS.md:
// (A 44) The options of a cue stack have the choice "Playback" with "Button" and "Fader", after "Held press". It is the type of an item in the Execute window
// of MagicQ. A new cue stack has Button. A press on Fader puts a fader with the name of the cue stack in the cell of its button, at 0%. The show file keeps
// the choice, and the fader opens at 0%.
// (A 45) When the fader of a cue stack leaves 0%, the cue stack starts as the latest (M17). The percent of the fader scales the intensity of the cue stack,
// as the Grand Master does: 50% is 128. On a fixture with no dimmer channel, it scales the colour (A 19). At 0% the cue stack stops with its Fade out (M18).
test("set the control of a cue stack in Execute to a fader in its options: when the fader leaves 0%, the cue stack starts as the latest and the fader scales its intensity, 50% gives 128 at the dimmers of the Mover and at the colour of the Strobe, which has no dimmer channel; at 0% the cue stack stops and each channel goes back to the value below; the show file keeps the fader", { tag: ["@STACK-FADER-START"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
  test.setTimeout(60_000); // each play advances the engine time by 1.1 s in parts of 100 ms, on 2 engines
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(100);
  await recording.mark();

  // Record Cue stack 1: the Mover at full, Green 80% and Blue 100%. Its options show Playback Button. Set it to Fader.
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 100], ["Green", 80], ["Blue", 100]], LIGHT_BLUE_FULL, "Cue stack 1");
  await setFader(page, ENGINE, debug, "Cue stack 1");

  // Record Cue stack 2: the Strobe at Blue 100%. Set it to Fader.
  await recordCue(page, ENGINE, debug, "Strobe", [["Blue", 100]], STROBE_FULL, "Cue stack 2");
  await setFader(page, ENGINE, debug, "Cue stack 2");

  // Record Cue stack 3: the Mover at 20%, Red 100% and Green 60%. Its control stays a button.
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 20], ["Red", 100], ["Green", 60]], ORANGE_LOW, "Cue stack 3");
  const button = await optionsOf(page, "Cue stack 3");
  await expectPlayback(button, "Button");
  await toggle(optionsButton(page), false);

  // Move the fader of Cue stack 1 and of Cue stack 2 from rest, then the fader of Cue stack 1 over Cue stack 3.
  await plays(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

  // The show file that holds Cue stack 3 holds each change before it, also the faders of Cue stack 1 and Cue stack 2.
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

  // The grid shows the faders of Cue stack 1 and Cue stack 2 at 0%, with no button, and the button of Cue stack 3 from the show file.
  for (const name of ["Cue stack 1", "Cue stack 2"]) {
    await expect(faderOf(page, name)).toHaveAttribute("aria-valuenow", "0");
    await expect(buttonOf(page, name)).toHaveCount(0);
  }
  await expect(buttonOf(page, "Cue stack 3")).toHaveAttribute("aria-pressed", "false");
  const kept = await optionsOf(page, "Cue stack 3");
  await expectPlayback(kept, "Button");
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);

  // Each play gives the same frames again.
  await plays(page, again, debugAgain, device.name, check);
});
