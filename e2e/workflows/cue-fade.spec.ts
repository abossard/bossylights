import { expect, test, type Clock, type Recorder } from "../engine";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, frameAfter, timeOf, type Checked } from "../checks";
import type { Frame } from "../frames";
import { inLayout, programmerOf, showFader, useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 1;
/** The Fade in of Cue stack 2: the text in the field "Fade in", and the time in milliseconds. */
const FADE_IN = "1.5";
const FADE_MS = 1500;
/** The Fade out of Cue stack 2: the text in the field "Fade out", and the time in milliseconds. */
const FADE_OUT = "2.5";
const FADE_OUT_MS = 2500;
/** The home value of Green of the Mover, at 1/17. It is the value below of Green when no cue stack controls it. */
const HOME_GREEN = 51;
/** The Default Fade out after the change: the text in the field "Default Fade out", and the time in milliseconds. */
const DEFAULT_FADE_OUT = "2";
const DEFAULT_FADE_OUT_MS = 2000;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the home value of Green of the Mover, 51 at 1/17, and the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/17": HOME_GREEN, "1/21": 5 };
/**
 * Cue stack 1: the Mover at 50% with Green 80% and Blue 100%. Its intensity gives 128 at its two dimmer channels, Spot at 1/6 and Wash at 1/14.
 * The Wash mixes the colour: 204 at 1/17 and 255 at 1/18. The colour wheel of the Spot goes to the nearest colour, Light blue: 108 at 1/8 (A 20).
 */
const LIGHT_BLUE: Lit = { "1/6": 128, "1/8": 108, "1/14": 128, "1/17": 204, "1/18": 255, "1/21": 5 };
/** Cue stack 2: the Mover at full with Red 100% and Green 60%: 255 at 1/6, 1/14 and 1/16, and 153 at 1/17. The nearest colour of the wheel is Orange: 36 at 1/8. */
const ORANGE: Lit = { "1/6": 255, "1/8": 36, "1/14": 255, "1/16": 255, "1/17": 153, "1/21": 5 };
/** Cue stack 3: the UV wash at 50%, 128 at its dimmer at 1/27. */
const UV_HALF: Lit = { "1/17": HOME_GREEN, "1/21": 5, "1/27": 128 };
/** Cue stack 4 and Cue stack 5: the UV wash at full, 255 at its dimmer at 1/27. */
const UV_FULL: Lit = { "1/17": HOME_GREEN, "1/21": 5, "1/27": 255 };
/** The colour wheel of the Mover is a jump channel. From the frame of the start it has the value of Cue stack 2: Orange, 36. */
const WHEEL = { channel: "Color wheel", value: 36 };
/** Cue stack 2, then Cue stack 1, on one priority level: the intensity of Cue stack 2 is higher, 255 (HTP). The colour is the colour of Cue stack 1, the latest (LTP). */
const LIGHT_BLUE_FULL: Lit = { "1/6": 255, "1/8": 108, "1/14": 255, "1/17": 204, "1/18": 255, "1/21": 5 };

/**
 * The two start orders of Cue stack 1 and Cue stack 2 on the level Normal. `alone` is the output of the first cue stack alone, and `both` the output of the two.
 * `channels` are the values of the Mover with the two cue stacks: each frame from `settle` milliseconds after the frame of the second start has these values.
 * The Fade in of Cue stack 2 is 1.5 s, and its Fade out 2.5 s. Cue stack 1 has 0 s.
 */
const ORDERS: Array<{ first: string; second: string; alone: Lit; both: Lit; settle: number; channels: Array<[string, number]>; fadeOut: number }> = [
  {
    first: "Cue stack 1",
    second: "Cue stack 2",
    alone: LIGHT_BLUE,
    both: ORANGE,
    settle: FADE_MS,
    channels: [["Spot: Dimmer", 255], ["Wash: Dimmer", 255], ["Red", 255], ["Green", 153], ["Blue", 0], ["Color wheel", 36]],
    fadeOut: FADE_OUT_MS,
  },
  {
    first: "Cue stack 2",
    second: "Cue stack 1",
    alone: ORANGE,
    both: LIGHT_BLUE_FULL,
    settle: 0,
    channels: [["Spot: Dimmer", 255], ["Wash: Dimmer", 255], ["Red", 0], ["Green", 204], ["Blue", 255], ["Color wheel", 108]],
    fadeOut: 0,
  },
];

/** A fade channel of the Mover: its value below at the start of Cue stack 2, and its value in Cue stack 2. */
type Fade = { channel: string; start: number; end: number };

/**
 * The two starts of Cue stack 2: from rest, and over Cue stack 1. The colour of a cue sets red, green and blue together (A 15),
 * so Cue stack 2 also sets Blue to 0. The White channel of the Wash stays at 0, because each fade channel goes in its own straight line.
 * `wheel` is the value below of the colour wheel: 0 at rest, and Light blue, 108, of Cue stack 1.
 */
const STARTS: Array<{ over: string | null; below: Lit; wheel: number; fades: Fade[] }> = [
  {
    over: null,
    below: REST,
    wheel: 0,
    fades: [
      { channel: "Spot: Dimmer", start: 0, end: 255 },
      { channel: "Wash: Dimmer", start: 0, end: 255 },
      { channel: "Red", start: 0, end: 255 },
      { channel: "Green", start: HOME_GREEN, end: 153 },
      { channel: "Blue", start: 0, end: 0 },
      { channel: "White", start: 0, end: 0 },
    ],
  },
  {
    over: "Cue stack 1",
    below: LIGHT_BLUE,
    wheel: 108,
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

/** The intensity of 50%, from 0 to 1. */
const HALF = 0.5;
/** Cue stack 6: the Strobe at full with Blue 100%. The Strobe has no dimmer, and its Red, Green and Blue are at 1/81, 1/82 and 1/83: 255 at 1/83. */
const STROBE_BLUE: Lit = { ...REST, "1/83": 255 };
/** Cue stack 7: the Strobe at 50% with Red 100%. The intensity scales the red: 128 at 1/81 (A 19). */
const STROBE_RED: Lit = { ...REST, "1/81": 128 };
/** Cue stack 7 over Cue stack 6 on one priority level: the intensity of Cue stack 6 is higher, full (HTP), and it scales the red of Cue stack 7, the latest (LTP): 255 at 1/81. */
const STROBE_RED_FULL: Lit = { ...REST, "1/81": 255 };

/**
 * One press on the button of the cue stack `name`: it starts the cue stack (`on`) with its Fade in, or stops it with its Fade out. The fade takes `ms` milliseconds.
 * The intensity of the Strobe goes in a straight line from the first value of `intensity` to the second, from 0 to 1. Each colour channel of `colours` goes
 * in its own straight line from its start value to its end value. The Mixer then scales each colour channel by the intensity. After the fade the output is `lit`.
 */
type StrobePress = { name: string; on: boolean; ms: number; intensity: [number, number]; colours: Array<[channel: string, start: number, end: number]>; lit: Lit };

/**
 * The two start orders of Cue stack 6 and Cue stack 7 on the level Normal: start the first, start the second, stop the second, stop the first.
 * Each has the Fade in 1.5 s and the Fade out 2 s. The intensity is HTP and the colour is LTP: over full intensity the intensity stays full,
 * and the colour goes from the colour below to the colour of the cue stack that started last.
 */
const STROBE_ORDERS: StrobePress[][] = [
  [
    { name: "Cue stack 6", on: true, ms: FADE_MS, intensity: [0, 1], colours: [["Red", 0, 0], ["Green", 0, 0], ["Blue", 0, 255]], lit: STROBE_BLUE },
    { name: "Cue stack 7", on: true, ms: FADE_MS, intensity: [1, 1], colours: [["Red", 0, 255], ["Green", 0, 0], ["Blue", 255, 0]], lit: STROBE_RED_FULL },
    { name: "Cue stack 7", on: false, ms: DEFAULT_FADE_OUT_MS, intensity: [1, 1], colours: [["Red", 255, 0], ["Green", 0, 0], ["Blue", 0, 255]], lit: STROBE_BLUE },
    { name: "Cue stack 6", on: false, ms: DEFAULT_FADE_OUT_MS, intensity: [1, 0], colours: [["Red", 0, 0], ["Green", 0, 0], ["Blue", 255, 0]], lit: REST },
  ],
  [
    { name: "Cue stack 7", on: true, ms: FADE_MS, intensity: [0, HALF], colours: [["Red", 0, 255], ["Green", 0, 0], ["Blue", 0, 0]], lit: STROBE_RED },
    { name: "Cue stack 6", on: true, ms: FADE_MS, intensity: [HALF, 1], colours: [["Red", 255, 0], ["Green", 0, 0], ["Blue", 0, 255]], lit: STROBE_BLUE },
    { name: "Cue stack 6", on: false, ms: DEFAULT_FADE_OUT_MS, intensity: [1, HALF], colours: [["Red", 0, 255], ["Green", 0, 0], ["Blue", 255, 0]], lit: STROBE_RED },
    { name: "Cue stack 7", on: false, ms: DEFAULT_FADE_OUT_MS, intensity: [HALF, 0], colours: [["Red", 255, 0], ["Green", 0, 0], ["Blue", 0, 0]], lit: REST },
  ],
];

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await inLayout(debug.page(), "Outputs", async () => {
    await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
    for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
  });
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/** Checks the output at `engine` while the operator holds a button. The desk cannot show the debug mode in the UI then, because a press on a layout button ends the hold. */
async function expectHeld(engine: string, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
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

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(programmer: Locator, name: string, to: number) {
  await showFader(programmer.page(), name);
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
 * The new cue stack `name` starts, and the output does not change (M12). Gives the button of the cue stack.
 */
async function record(page: Page, engine: string, debug: Locator, fixture: string, faders: Array<[string, number]>, lit: Lit, name: string) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await toggle(button, true);
  for (const [fader, percent] of faders) await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  const stack = buttonOf(page, name);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
  await useLayout(page, "Show");
  return stack;
}

/** Records the cue stack `name` as `record` does. Its Fade out is 0 s: its button then stops it, and the output is at rest at once. */
async function recordCue(page: Page, engine: string, debug: Locator, fixture: string, faders: Array<[string, number]>, lit: Lit, name: string) {
  await toggle(await record(page, engine, debug, fixture, faders, lit, name), false);
  await expectOutput(engine, debug, REST);
}

/**
 * The operator presses "Cue stack options": the region at the right edge shows the options of a new cue stack, with no cue stack selected, and the field "Default Fade out" shows `value` (M21, A 41, EXECUTE-FILL).
 * With `next`, the operator types it in the field and presses Enter. Then the operator presses "Cue stack options" again.
 */
async function expectDefaultFadeOut(page: Page, value: string, next?: string) {
  await useLayout(page, "Show");
  await toggle(optionsButton(page), true);
  const field = page.getByTestId("options-edge").getByRole("region", { name: "Options of a new cue stack", exact: true }).getByLabel("Default Fade out", { exact: true });
  expect(await field.count(), "the options of a new cue stack have the field Default Fade out").toBe(1);
  await expect(field).toHaveValue(value);
  if (next !== undefined) {
    await field.fill(next);
    await field.press("Enter");
    await expect(field).toHaveValue(next);
  }
  await toggle(optionsButton(page), false);
}

/**
 * Records the cue stack `name` with the UV wash at full, while the Default Fade out is 2 s. Its options show the Fade in 0 s and the Fade out 2 s.
 * It runs: its button stops it. At the frame of the stop the dimmer of the UV wash is at full, then it goes in a straight line to 0 in 2 s, and stays there.
 */
async function recordWithDefault(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, device: string, name: string, check: (checked: Checked) => void) {
  const stack = await record(page, engine, debug, "UV wash", [["Intensity", 100]], UV_FULL, name);
  const options = await optionsOf(page, name);
  await expect(options.getByLabel("Fade in", { exact: true })).toHaveValue("0");
  await expect(options.getByLabel("Fade out", { exact: true })).toHaveValue(DEFAULT_FADE_OUT);
  await toggle(optionsButton(page), false);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, UV_FULL);
  await clock.advance(await framePeriod(engine));

  const running = await clock.now();
  await useLayout(page, "Show");
  await toggle(stack, false);
  await clock.advance(DEFAULT_FADE_OUT_MS + (await framePeriod(engine)));
  const last = await clock.now();
  const stopped = recording.read();
  // The UV wash has no jump channel, so the frame of the stop has the same values as the frames before it: it is the last frame before the first change.
  const changed = startOf(stopped.frames, device, running);
  const stop = timeOf(stopped.frames.filter((frame) => frame.device === device && timeOf(frame) < changed).at(-1)!);
  check(expectFade(stopped, { fixture: "UV wash", channel: "Dimmer", from: stop, to: stop + DEFAULT_FADE_OUT_MS, start: 255, end: 0, tolerance: { frames: 0, value: 1 } }));
  check(expectNoDroppedFrames(stopped, { fixture: "UV wash", channel: "Dimmer", from: running, to: last }));
  await expectOutput(engine, debug, REST);
}

/** The toggle button "Cue stack options" of Execute (A 27). */
const optionsButton = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });

/** Presses "Cue stack options", then the button of the cue stack `name`: its options show, and the cue stack does not start or stop (A 27). */
async function optionsOf(page: Page, name: string) {
  await useLayout(page, "Show");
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

/** The setting "Held press" of a button (M23, A 42): how a press that you hold plays its cue stack. */
type HeldPress = "At once" | "Fade times";

/** Checks the choice "Held press" in the options of a cue stack: At once and Fade times, and only `held` is selected. */
async function expectHeldPress(options: Locator, held: HeldPress) {
  const choice = options.getByRole("radiogroup", { name: "Held press", exact: true });
  await expect(choice.getByRole("radio")).toHaveCount(2);
  for (const each of ["At once", "Fade times"]) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === held));
}

/** Presses `setting` in the choice `choice` in the options of a cue stack, for example Flash in "Press", and checks that it is selected. */
async function pick(options: Locator, choice: "Press" | "Held press", setting: string) {
  const radio = options.getByRole("radiogroup", { name: choice, exact: true }).getByRole("radio", { name: setting, exact: true });
  await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
}

/** Holds the mouse button down on `button`. While you hold it, the button shows its cue stack running. */
async function holdDown(button: Locator) {
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (box === null) throw new Error("The button does not show");
  await button.page().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await button.page().mouse.down();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** A second desk on the engine: its page, and the loss of its connection while the operator holds buttons there (BUTTON-HAND-RELEASE). */
type Desk = { page: Page; lose: () => Promise<void> };

/** The time that the UI waits before it connects again, in milliseconds (`RETRY_MS` in `ui/src/engine.ts`). */
const RETRY_MS = 1000;

/**
 * Opens a second desk on `engine` in a new page of `context`, in the layout Show. `lose` cuts the connection of the desk to the engine, as a network that breaks.
 * The browser clock stands still, so the desk connects again only when `clock` advances by the retry time of the UI. The operator then lifts the finger.
 * The press belonged to the lost connection, so the desk sends nothing for it.
 */
async function secondDesk(context: BrowserContext, engine: string, clock: Clock): Promise<Desk> {
  const page = await context.newPage();
  let opened = () => {};
  let cut = async () => {};
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    cut = async () => {
      await Promise.all([server.close(), client.close()]);
    };
    opened();
  });
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await useLayout(page, "Show");
  return {
    page,
    lose: async () => {
      const connected = new Promise<void>((resolve) => {
        opened = resolve;
      });
      await cut();
      // The UI sets its retry when it sees the loss. The advance must come after that, or the retry would wait for the part of the advance that came before.
      await expect(page.getByTestId("status")).toHaveText("disconnected");
      await clock.advance(RETRY_MS);
      await connected;
      await expect(page.getByTestId("status")).toHaveText("connected");
      await page.mouse.up();
    },
  };
}

/** Holds the button `button` down with one more finger, the pointer `finger`, while the mouse holds another button. */
async function fingerDown(button: Locator, finger: number) {
  await button.dispatchEvent("pointerdown", { pointerId: finger, isPrimary: false, button: 0, pointerType: "touch" });
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/**
 * Releases the mouse button from the button that `holdDown` holds. The button shows its cue stack stopped at once (A 40).
 * With `desk`, the hold is on that desk, and its connection breaks in place of the release: the engine releases the button with the same rules (BUTTON-HAND-RELEASE).
 * The caller then checks the frames first, and the button after them.
 */
async function release(button: Locator, desk?: Desk) {
  if (desk) return desk.lose();
  await button.page().mouse.up();
  await useLayout(button.page(), "Show");
  await expect(button).toHaveAttribute("aria-pressed", "false");
}

/**
 * Starts and stops Cue stack 2 from rest, then over Cue stack 1, on `engine`, and checks each frame of its Fade in and of its Fade out `fadeOut`,
 * in milliseconds, at the fake DDP device `device`. `play` is "Tap": a tap on the Hybrid button starts it, and the next tap stops it.
 * Else the operator holds the Flash button of Cue stack 2, or its Hybrid button for a long press, for 2 s, then releases it, and `play` is the setting "Held press" of the button (A 42).
 * At the frame of the start the colour wheel has the value of the cue at once. After a tap, and for the hold with Fade times,
 * each fade channel has the value below there, then goes in a straight line to the value of the cue in 1.5 s, and stays there.
 * For the hold At once each fade channel has the value of the cue from the first frame of the hold.
 * At the frame of the stop the colour wheel has the value below at once. With a Fade out of 0 s, and at the release At once, each fade channel also has
 * the value below at once. Else each fade channel has the value of the cue at the frame of the stop, then goes in a straight line to the value below
 * in the Fade out, and stays there. With `desk`, the operator holds the button on that desk, and the connection of the desk breaks in place of the release.
 */
async function startsAndStops(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, device: string, fadeOut: number, check: (checked: Checked) => void, play: "Tap" | HeldPress = "Tap", desk?: Desk) {
  const button = buttonOf(page, "Cue stack 2");
  for (const { over, below, wheel, fades } of STARTS) {
    // Over Cue stack 1: start it first. Its Fade in is 0 s, so its values are at the output at once.
    await useLayout(page, "Show");
    if (over) {
      await toggle(buttonOf(page, over), true);
      await expectOutput(engine, debug, below);
    }
    await clock.advance(await framePeriod(engine));

    // Start Cue stack 2 with a tap, or hold its button down, and advance 2 s.
    const before = await clock.now();
    await useLayout(page, "Show");
    if (play === "Tap") await toggle(button, true);
    else await holdDown(desk ? buttonOf(desk.page, "Cue stack 2") : button);
    await clock.advance(FADE_MS + (await framePeriod(engine)));
    const end = await clock.now();
    const frames = recording.read();
    const start = startOf(frames.frames, device, before);
    if (play === "At once") for (const { channel, end: value } of fades) check(expectValue(frames, { fixture: "Mover", channel, from: start, to: end, value }));
    else {
      for (const { channel, start: value } of fades) check(expectValue(frames, { fixture: "Mover", channel, from: start, to: start, value }));
      for (const { channel, start: from, end: to } of fades) check(expectFade(frames, { fixture: "Mover", channel, from: start, to: start + FADE_MS, start: from, end: to, tolerance: { frames: 0, value: 1 } }));
    }
    check(expectValue(frames, { fixture: "Mover", channel: WHEEL.channel, from: start, to: end, value: WHEEL.value }));
    check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
    if (play === "Tap") await expectOutput(engine, debug, ORANGE);
    else await expectHeld(engine, ORANGE);

    // Stop Cue stack 2 with a tap, or release its button, and advance the Fade out and 1 frame period more. The button shows the stop at once.
    // The output goes back to the value below.
    const running = await clock.now();
    if (play === "Tap") {
      await useLayout(page, "Show");
      await toggle(button, false);
    } else await release(button, desk);
    await clock.advance(fadeOut + (await framePeriod(engine)));
    const last = await clock.now();
    const stopped = recording.read();
    const stop = startOf(stopped.frames, device, running);
    check(expectValue(stopped, { fixture: "Mover", channel: WHEEL.channel, from: stop, to: last, value: wheel }));
    for (const { channel, start: value, end } of fades) {
      if (fadeOut === 0 || play === "At once") check(expectValue(stopped, { fixture: "Mover", channel, from: stop, to: last, value }));
      else check(expectFade(stopped, { fixture: "Mover", channel, from: stop, to: stop + fadeOut, start: end, end: value, tolerance: { frames: 0, value: 1 } }));
    }
    check(expectNoDroppedFrames(stopped, { fixture: "Mover", channel: "Spot: Dimmer", from: running, to: last }));
    await expectOutput(engine, debug, below);
    await useLayout(page, "Show");
    await expect(button).toHaveAttribute("aria-pressed", "false");

    // Stop Cue stack 1: its Fade out is 0 s. The output is at rest.
    if (over) {
      await useLayout(page, "Show");
      await toggle(buttonOf(page, over), false);
      await expectOutput(engine, debug, REST);
    }
  }
}

/** A press of this time or more is a long press, in milliseconds (A 35). */
const LONG_PRESS_MS = 350;
/** The time of one frame of the DDP output at its rate of 60 frames a second, in milliseconds. */
const FRAME_MS = 1000 / 60;

/**
 * Holds the Hybrid button of Cue stack 2 down for a long press from rest, while its setting "Held press" is At once, and releases it (A 42).
 * The press starts the cue stack as a tap does: at the frame of the start each fade channel has the value below, and the colour wheel the value of the cue.
 * When the press becomes a long press, the output shows the full values of the cue, and it stays there while the operator holds the button.
 * The engine makes the press a long press on the engine clock, 350 ms after the press (BUTTON-GESTURE). The press comes to the engine at most one frame
 * before the frame of the start. So each fade channel goes on the line of the Fade in until 2 frames before 350 ms, and has the value of the cue from one frame after 350 ms.
 * At the release each channel has the value below at once, also with the Fade out of 2.5 s, and the cue stack stops.
 * With `desk`, the operator holds the button on that desk, and the connection of the desk breaks in place of the release.
 */
async function longPressAtOnce(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, device: string, check: (checked: Checked) => void, desk?: Desk) {
  const button = buttonOf(page, "Cue stack 2");
  const [{ below, wheel, fades }] = STARTS;
  await clock.advance(await framePeriod(engine));

  // Hold the button down. After 350 ms of engine time the press is a long press: the output shows the values of the cue.
  const before = await clock.now();
  await useLayout(page, "Show");
  await holdDown(desk ? buttonOf(desk.page, "Cue stack 2") : button);
  await clock.advance(LONG_PRESS_MS + (await framePeriod(engine)));
  await expectHeld(engine, ORANGE);
  const full = await clock.now();

  // Hold the button for 1.5 s more. The output keeps the values of the cue.
  await clock.advance(FADE_MS);
  const held = await clock.now();
  const frames = recording.read();
  const start = startOf(frames.frames, device, before);
  for (const { channel, start: value } of fades) check(expectValue(frames, { fixture: "Mover", channel, from: start, to: start, value }));
  for (const { channel, end: value } of fades) check(expectValue(frames, { fixture: "Mover", channel, from: full, to: held, value }));
  check(expectValue(frames, { fixture: "Mover", channel: WHEEL.channel, from: start, to: held, value: WHEEL.value }));
  // The long press runs on the engine clock: until 2 frames before 350 ms each fade channel goes on the line of the Fade in, and from one frame after 350 ms it has the value of the cue.
  const fading = { ...frames, frames: frames.frames.filter((frame) => timeOf(frame) <= start + LONG_PRESS_MS - 2 * FRAME_MS) };
  for (const { channel, start: from, end: to } of fades) check(expectFade(fading, { fixture: "Mover", channel, from: start, to: start + FADE_MS, start: from, end: to, tolerance: { frames: 0, value: 1 } }));
  for (const { channel, end: value } of fades) check(expectValue(frames, { fixture: "Mover", channel, from: start + LONG_PRESS_MS + FRAME_MS, to: held, value }));
  await expectHeld(engine, ORANGE);

  // Release the button, and advance the Fade out and 1 frame period more. The cue stack stops, and each channel has the value below at once.
  await release(button, desk);
  await clock.advance(FADE_OUT_MS + (await framePeriod(engine)));
  const last = await clock.now();
  const stopped = recording.read();
  const stop = startOf(stopped.frames, device, held);
  for (const { channel, start: value } of fades) check(expectValue(stopped, { fixture: "Mover", channel, from: stop, to: last, value }));
  check(expectValue(stopped, { fixture: "Mover", channel: WHEEL.channel, from: stop, to: last, value: wheel }));
  check(expectNoDroppedFrames(stopped, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: last }));
  await expectOutput(engine, debug, below);
  await useLayout(page, "Show");
  await expect(button).toHaveAttribute("aria-pressed", "false");
}

/**
 * Starts the two cue stacks of `ORDERS` in each order on the level Normal, and checks the output of each order: the two dimmers of the Mover have the higher intensity,
 * 255 (HTP), also when the brighter cue stack starts first. The colour and the colour wheel are those of the cue stack that started last (LTP).
 * When the second cue stack stops, the output goes back to the first cue stack alone. When the first cue stack stops, the output is at rest.
 */
async function startsInOrders(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, device: string, check: (checked: Checked) => void) {
  for (const { first, second, alone, both, settle, channels, fadeOut } of ORDERS) {
    await useLayout(page, "Show");
    await toggle(buttonOf(page, first), true);
    await clock.advance(FADE_MS + (await framePeriod(engine)));
    await expectOutput(engine, debug, alone);

    // Start the second cue stack. The two dimmers have the higher intensity, and the colour and the colour wheel are those of the second cue stack.
    const before = await clock.now();
    await useLayout(page, "Show");
    await toggle(buttonOf(page, second), true);
    await clock.advance(FADE_MS + (await framePeriod(engine)));
    const end = await clock.now();
    const frames = recording.read();
    const start = startOf(frames.frames, device, before);
    for (const [channel, value] of channels) check(expectValue(frames, { fixture: "Mover", channel, from: start + settle, to: end, value }));
    check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
    await expectOutput(engine, debug, both);

    // Stop the second cue stack: the output goes back to the first cue stack alone. Stop the first cue stack: the output is at rest.
    await useLayout(page, "Show");
    await toggle(buttonOf(page, second), false);
    await clock.advance(fadeOut + (await framePeriod(engine)));
    await expectOutput(engine, debug, alone);
    await useLayout(page, "Show");
    await toggle(buttonOf(page, first), false);
    await clock.advance(FADE_OUT_MS + (await framePeriod(engine)));
    await expectOutput(engine, debug, REST);
  }
}

/** The show file `path` as an object, or null while the file is not whole: the engine writes it after each change. */
function readShow(path: string): { rules?: Record<string, unknown>; priorities?: unknown } | null {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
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
// STACK-FADE-OUT (Q17, Q24, M9, M20, M21): each cue stack has a Fade out time in seconds (M9, M21). A new cue stack has 0 s (M21): the stop of Cue stack 2 is a jump
// to the value below (M20). The operator sets the Fade out of Cue stack 2 to 2.5 s in its options. When Cue stack 2 stops, each fade channel goes in a straight line
// from the value of the cue to the value below in 2.5 s, then it stays there. The value below is the value of Cue stack 1, or at rest the home value (M20).
// Green of the Mover has the home value 51 (FIXT-HOME), so the value below at rest is not 0. The colour wheel jumps to the value below at the frame of the stop (M20).
// The show file keeps the Fade out: after the desk opens the show file again, the field shows 2.5, and the two stops give the same frames again.
// The decisions for a missing decision, in DECISIONS.md:
// (A 39) The options of a cue stack have the field "Fade in" after "Rows", as the Fade in time of a cue in the Cue Stack window of MagicQ. It holds the Fade in
// of the cue of the cue stack, in seconds. A new cue has 0 s, so Record does not change the output (M12). Type a time, for example 1.5, then press Enter or leave
// the field, as for "Columns". The fade starts at the frame of the start: there the fade channels have the value below.
// (A 40) The options of a cue stack have the field "Fade out" after "Fade in", as the Release time of a MagicQ cue stack. It holds the Fade out of the cue stack,
// in seconds. Type a time, then press Enter or leave the field, as for "Fade in". A press on the button stops the cue stack at once, and the button shows it stopped
// during the Fade out. The Fade out starts at the frame of the stop. There the fade channels have the values of the cue, and wheels, shutter and macro channels have
// the value below.
// FADE-OUT-DEFAULT (Q17, Q24, M9, M20, M21): a desk setting gives the Fade out of each new cue stack. Its first value is 0 s (M21): Cue stack 1, 2 and 3 get 0 s.
// The operator sets the Default Fade out to 2 s. The cue stacks that exist keep their Fade out. Cue stack 4, a new cue stack, gets 2 s: when it stops, the dimmer
// of the UV wash goes in a straight line from full to 0 in 2 s (M20). The show file keeps the setting: after the desk opens the show file again, the field shows 2,
// and Cue stack 5, recorded after that, also gets 2 s and fades out in 2 s.
// (A 41) Execute has the field "Default Fade out" next to the button "Cue stack options", as the default options of new cue stacks in MagicQ. It holds the Fade out
// of each new cue stack, in seconds. Its first value is 0 s. Type a time, then press Enter or leave the field, as for "Fade out". A change does not change
// the cue stacks that exist.
// LEVEL-HTP-LTP (Q17, Q24, M9, M20, M21): on one priority level, HTP for intensity and LTP for the other channels (Q24). It is the default rule of the desk
// and of the garage rig: the test does not change the rule. After the reopen, the operator sets Cue stack 1 to Normal. Cue stack 2 has the higher intensity.
// In each start order the two dimmers of the Mover have the intensity of Cue stack 2, 255, also when Cue stack 1 starts after it. The colour and the colour
// wheel are those of the cue stack that started last. When the second cue stack stops, the output goes back to the first cue stack alone (M20).
// HTP-ONLY (owner, 2026-12-12; FR4.1, DP4.1): HTP for intensity is fixed: the setting "brightness" of the Mixer rules goes away. The desk saves no such setting in the show file.
// A show file that still stores the old setting opens with HTP: the test writes the old setting Latest into a copy of the saved show file, opens it in a new engine, starts the
// brighter Cue stack 2 first, then Cue stack 1, and the two dimmers of the Mover stay at 255 at the DMX output, as with the show file that the desk saved.
// FLASH-FADE (Q23, Q27, Q32, M23): each button has a setting for a hold: at once, or with the fade times of the cue stack. The default is at once (M23).
// The operator sets "Press" of Cue stack 2 to Flash (Q27) and holds its button for 2 s, from rest and over Cue stack 1. At once: the output shows the full
// values of the cue at the first frame of the hold, and at the release the value below at once, also with the Fade in of 1.5 s and the Fade out of 2.5 s.
// Fade times: each frame is the same as after a tap. The show file keeps the setting: after the desk opens the show file again, the options show Fade times,
// and each hold gives the same frames again. A tap on the Hybrid button still uses the Fade in and the Fade out with each setting. A long press on the Hybrid
// button with At once starts the cue stack as a tap, shows the full values of the cue when the press becomes a long press, and its release gives the value
// below at once.
// The decision for a missing decision, in DECISIONS.md:
// (A 42) The options of a cue stack have the choice "Held press" with "At once" and "Fade times", after "Press". "Hold" is the hold time of chase timing,
// so the choice has another name. A press on a setting sets it on the button at once. A new button has At once. The setting applies to each press on a Flash
// button and to a long press on a Hybrid button. At once: the output shows the full values of the cue at the first frame of the hold. At the release each
// channel has the value below at once. Fade times: the cue stack starts with its Fade in and stops with its Fade out, as after a tap. A press on a Hybrid
// button starts its cue stack with its Fade in, because the desk knows only at 350 ms that the press is a long press. With At once, the output shows the full
// values of the cue from the time that the press becomes a long press. A tap and a Toggle press always use the Fade in and the Fade out. The show file keeps
// the setting of each button. A show file with no setting gives At once.
// BUTTON-GESTURE (FR9.2, DP9.2): the engine does the press and the release of a button with the rules of its setting "Press" and its setting "Held press".
// The long press of 350 ms runs on the engine clock: with At once, the full values of the cue show from 350 ms of engine time after the press, and the browser
// sends no command for it. A long press on the Hybrid button with Fade times gives the same frames as a hold of the Flash button with Fade times.
// BUTTON-HAND-RELEASE (FR9.2, DP9.2): when a desk loses its connection, the engine releases each button that the desk holds with the same rules as a release.
// The operator holds buttons on a second desk, and the connection of that desk breaks. A Flash hold with Fade times and a long press on the Hybrid button with
// At once give the same frames as after the release. A release before 350 ms is a tap: the Hybrid cue stack stays on with its Fade in. A Toggle press stays on.
// The desk can hold more buttons at a time, one for each finger: the engine releases each of them, and a button that another desk holds stays.
// DIMMERLESS-FADE (FR4.2, DP4.3 over DP4.2): on a fixture with no dimmer, a fade in, a fade out and a crossfade between 2 cues fade the intensity and the colour
// of the light separately, then the Mixer scales the colour channels by the intensity. The operator records Cue stack 6, the Strobe at full with Blue 100%,
// and Cue stack 7, the Strobe at 50% with Red 100%. The Default Fade out gives each the Fade out 2 s, and the operator sets the Fade in of each to 1.5 s.
// In each start order the test reads each frame of the Strobe through the 4 fades: the Fade in of the first cue stack from rest, the crossfade to the second,
// the Fade out of the second back to the first, and the Fade out of the first to rest. The intensity is HTP and the colour is LTP on one priority level (Q24).
test("set the Fade in of a cue stack to 1.5 s and its Fade out to 2.5 s in its options: when it starts, the intensity and the colour of the Mover go in a straight line from the value below to the values of the cue in 1.5 s, and when it stops, back to the value below in 2.5 s, from rest and over a cue stack on the level Low; the colour wheel jumps at once, and a Fade out of 0 s jumps; the show file keeps the Fade in and the Fade out; the Default Fade out, first 0 s, gives the Fade out of each new cue stack, and the show file keeps it; on one priority level the intensity is HTP and the other channels are LTP, in both start orders, as the default rule of the garage rig, also when a show file that stores the old setting Latest opens again, and the saved show file has no setting for intensity; a held button plays its cue stack At once by default, with the full values of the cue at the first frame of the hold and the value below at once at the release, or with Fade times, and the show file keeps the setting; the engine makes a held Hybrid press a long press at 350 ms of engine time; when a desk loses its connection, the engine releases each button that the desk holds as a release, and a Hybrid tap and a Toggle press stay on; on the Strobe, a fixture with no dimmer, each Fade in, crossfade and Fade out in both start orders fades the intensity and the colour separately, and the intensity scales the colour", { tag: ["@CUE-FADE-IN", "@STACK-FADE-OUT", "@FADE-OUT-DEFAULT", "@LEVEL-HTP-LTP", "@FLASH-FADE", "@LONG-PRESS-VIRTUAL", "@BUTTON-GESTURE", "@BUTTON-HAND-RELEASE", "@DIMMERLESS-FADE", "@HTP-ONLY", "@EXECUTE-LOOK", "@EXECUTE-FILL"] }, async ({ page, context, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
  test.slow();
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The first value of the Default Fade out is 0 s.
  await expectDefaultFadeOut(page, "0");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);

  // FIXT-HOME: in the options of the Mover, set the home value of Green to 51. At rest the output sends 51 at 1/17.
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: "1/1", exact: true }).click();
  await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
  const green = page.getByLabel("Options of Mover", { exact: true }).getByLabel("Home value of Green", { exact: true });
  await green.fill(String(HOME_GREEN));
  await green.press("Enter");
  await expect(green).toHaveValue(String(HOME_GREEN));
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(await framePeriod(ENGINE));
  await recording.mark();

  // Record Cue stack 1: the Mover at 50%, Green 80% and Blue 100%. Record Cue stack 2: the Mover at full, Red 100% and Green 60%.
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 50], ["Green", 80], ["Blue", 100]], LIGHT_BLUE, "Cue stack 1");
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 100], ["Red", 100], ["Green", 60]], ORANGE, "Cue stack 2");

  // The options of Cue stack 1: the Fade in of a new cue is 0 s, and the Fade out of a new cue stack is 0 s. Set its priority level to Low.
  const first = await optionsOf(page, "Cue stack 1");
  await expect(first.getByLabel("Fade in", { exact: true })).toHaveValue("0");
  await expect(first.getByLabel("Fade out", { exact: true })).toHaveValue("0");
  const low = first.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: "Low", exact: true });
  await low.click();
  await expect(low).toHaveAttribute("aria-checked", "true");
  await toggle(optionsButton(page), false);

  // The options of Cue stack 2: its Fade in is 0 s, and its Fade out is 0 s. Type 1.5 in "Fade in" and press Enter. The cue stack does not start: the output is at rest.
  const second = await optionsOf(page, "Cue stack 2");
  const fadeIn = second.getByLabel("Fade in", { exact: true });
  await expect(fadeIn).toHaveValue("0");
  await expect(second.getByLabel("Fade out", { exact: true })).toHaveValue("0");
  await fadeIn.fill(FADE_IN);
  await fadeIn.press("Enter");
  await expect(fadeIn).toHaveValue(FADE_IN);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Start and stop Cue stack 2 from rest, then over Cue stack 1: each frame of its Fade in. Its Fade out is 0 s: at the stop each channel jumps to the value below.
  await startsAndStops(page, { engine: ENGINE, clock, recording }, debug, device.name, 0, check);

  // The options of Cue stack 2: type 2.5 in "Fade out" and press Enter. The Fade in stays 1.5 s. The cue stack does not start: the output is at rest.
  const options = await optionsOf(page, "Cue stack 2");
  const fadeOut = options.getByLabel("Fade out", { exact: true });
  await fadeOut.fill(FADE_OUT);
  await fadeOut.press("Enter");
  await expect(fadeOut).toHaveValue(FADE_OUT);
  await expect(options.getByLabel("Fade in", { exact: true })).toHaveValue(FADE_IN);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Start and stop Cue stack 2 from rest, then over Cue stack 1: each frame of its Fade in and of its Fade out.
  await startsAndStops(page, { engine: ENGINE, clock, recording }, debug, device.name, FADE_OUT_MS, check);

  // FLASH-FADE: the options of Cue stack 2 show the setting "Held press" of its button: a new button has At once. Set "Press" to Flash.
  const flash = await optionsOf(page, "Cue stack 2");
  await expectHeldPress(flash, "At once");
  await pick(flash, "Press", "Flash");
  await expectHeldPress(flash, "At once");
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Hold the Flash button of Cue stack 2 from rest, then over Cue stack 1: the full values of the cue at the first frame of the hold,
  // and the value below at once at the release.
  await startsAndStops(page, { engine: ENGINE, clock, recording }, debug, device.name, FADE_OUT_MS, check, "At once");

  // Select Fade times. Hold the Flash button again: each frame of the Fade in and of the Fade out is the same as after a tap.
  const fadeTimes = await optionsOf(page, "Cue stack 2");
  await pick(fadeTimes, "Held press", "Fade times");
  await expectHeldPress(fadeTimes, "Fade times");
  await toggle(optionsButton(page), false);
  await expectOutput(ENGINE, debug, REST);
  await startsAndStops(page, { engine: ENGINE, clock, recording }, debug, device.name, FADE_OUT_MS, check, "Fade times");

  // Set "Press" back to Hybrid for the taps below. The button keeps Fade times.
  const hybrid = await optionsOf(page, "Cue stack 2");
  await pick(hybrid, "Press", "Hybrid");
  await expectHeldPress(hybrid, "Fade times");
  await toggle(optionsButton(page), false);
  await expectOutput(ENGINE, debug, REST);

  // Record Cue stack 3: the UV wash at 50%. The Default Fade out is 0 s, so its Fade out is 0 s: its stop is a jump to rest.
  await recordCue(page, ENGINE, debug, "UV wash", [["Intensity", 50]], UV_HALF, "Cue stack 3");

  // Type 2 in "Default Fade out" and press Enter. Each cue stack that exists keeps its Fade out: 0 s, 2.5 s and 0 s. The output is at rest.
  await expectDefaultFadeOut(page, "0", DEFAULT_FADE_OUT);
  for (const [name, fadeOutTime] of [["Cue stack 1", "0"], ["Cue stack 2", FADE_OUT], ["Cue stack 3", "0"]]) {
    const kept = await optionsOf(page, name);
    await expect(kept.getByLabel("Fade out", { exact: true })).toHaveValue(fadeOutTime);
    await toggle(optionsButton(page), false);
  }
  await expectOutput(ENGINE, debug, REST);

  // Record Cue stack 4: the UV wash at full. Its Fade out is 2 s from the Default Fade out: when it stops, the UV wash fades to 0 in 2 s.
  await recordWithDefault(page, { engine: ENGINE, clock, recording }, debug, device.name, "Cue stack 4", check);

  // The show file that holds Cue stack 4 holds each change before it, also the Fade in and the Fade out of Cue stack 2 and the Default Fade out.
  await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 4"')).toBe(true);

  // The desk opens a copy of the show file in a new engine. The output is at rest.
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(again.engine, debugAgain, REST);
  await again.clock.advance(await framePeriod(again.engine));
  await again.recording.mark();

  // The Default Fade out from the show file is 2 s.
  await expectDefaultFadeOut(page, DEFAULT_FADE_OUT);

  // The options of each cue stack show its Fade in and its Fade out from the show file: 1.5 s and 2.5 s for Cue stack 2, 0 s for Cue stack 1 and Cue stack 3,
  // and 0 s and 2 s for Cue stack 4. The button of Cue stack 2 keeps the held press Fade times, and each other button has At once.
  const REOPENED: Array<[name: string, fadeIn: string, fadeOut: string, held: HeldPress]> = [
    ["Cue stack 1", "0", "0", "At once"],
    ["Cue stack 2", FADE_IN, FADE_OUT, "Fade times"],
    ["Cue stack 3", "0", "0", "At once"],
    ["Cue stack 4", "0", DEFAULT_FADE_OUT, "At once"],
  ];
  for (const [name, fadeInTime, fadeOutTime, held] of REOPENED) {
    const reopened = await optionsOf(page, name);
    await expect(reopened.getByLabel("Fade in", { exact: true })).toHaveValue(fadeInTime);
    await expect(reopened.getByLabel("Fade out", { exact: true })).toHaveValue(fadeOutTime);
    await expectHeldPress(reopened, held);
    await toggle(optionsButton(page), false);
  }
  await expectOutput(again.engine, debugAgain, REST);

  // Start and stop Cue stack 2 from rest, then over Cue stack 1, again: each frame of its Fade in and of its Fade out is the same as before.
  await startsAndStops(page, again, debugAgain, device.name, FADE_OUT_MS, check);

  // Record Cue stack 5: the UV wash at full. The Default Fade out from the show file gives it 2 s: when it stops, the UV wash fades to 0 in 2 s.
  await recordWithDefault(page, again, debugAgain, device.name, "Cue stack 5", check);

  // FLASH-FADE after the reopen: set "Press" of Cue stack 2 to Flash. Its button keeps Fade times, so each hold gives the same frames as before the reopen.
  const kept = await optionsOf(page, "Cue stack 2");
  await pick(kept, "Press", "Flash");
  await expectHeldPress(kept, "Fade times");
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);
  await startsAndStops(page, again, debugAgain, device.name, FADE_OUT_MS, check, "Fade times");

  // BUTTON-HAND-RELEASE: hold the Flash button of Cue stack 2 on a second desk, from rest and over Cue stack 1, and the connection of that desk breaks.
  // The engine releases the button with the rules of a release: each frame is the same as after the release, with the Fade out of 2.5 s for Fade times.
  const desk = await secondDesk(context, again.engine, again.clock);
  await startsAndStops(page, again, debugAgain, device.name, FADE_OUT_MS, check, "Fade times", desk);

  // BUTTON-GESTURE: set "Press" back to Hybrid. The button keeps Fade times. A long press on the Hybrid button starts Cue stack 2 with its Fade in,
  // the Fade in goes on when the press becomes a long press, and the release after the long press stops it with its Fade out: each hold gives the same frames as with Flash.
  const hybridAgain = await optionsOf(page, "Cue stack 2");
  await pick(hybridAgain, "Press", "Hybrid");
  await expectHeldPress(hybridAgain, "Fade times");
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);
  await startsAndStops(page, again, debugAgain, device.name, FADE_OUT_MS, check, "Fade times");

  // Select At once. The button keeps Hybrid. A long press on the Hybrid button starts Cue stack 2 as a tap, then shows the full values of the cue,
  // and its release gives the value below at once.
  const atOnce = await optionsOf(page, "Cue stack 2");
  await pick(atOnce, "Held press", "At once");
  await expect(atOnce.getByRole("radiogroup", { name: "Press", exact: true }).getByRole("radio", { name: "Hybrid", exact: true })).toHaveAttribute("aria-checked", "true");
  await expectHeldPress(atOnce, "At once");
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);
  await longPressAtOnce(page, again, debugAgain, device.name, check);

  // BUTTON-HAND-RELEASE: a long press on the Hybrid button on the second desk, and the connection of that desk breaks. Each channel has the value below at once,
  // as after the release.
  await longPressAtOnce(page, again, debugAgain, device.name, check, desk);

  // BUTTON-HAND-RELEASE: the second desk holds the Hybrid button for 1 frame period, and its connection breaks. A release before 350 ms is a tap, so Cue stack 2 stays on.
  // At the frame of the start each fade channel has the value below. Then it goes in a straight line to the value of the cue in 1.5 s, also after 350 ms, and stays there.
  // A tap on the button on this desk stops it with its Fade out of 2.5 s.
  const tapped = buttonOf(page, "Cue stack 2");
  const [{ fades }] = STARTS;
  await useLayout(page, "Show");
  await again.clock.advance(await framePeriod(again.engine));
  const pressed = await again.clock.now();
  await holdDown(buttonOf(desk.page, "Cue stack 2"));
  await again.clock.advance(await framePeriod(again.engine));
  await desk.lose();
  await again.clock.advance(FADE_MS + (await framePeriod(again.engine)));
  const faded = await again.clock.now();
  const tap = again.recording.read();
  const tapStart = startOf(tap.frames, device.name, pressed);
  for (const { channel, start: value } of fades) check(expectValue(tap, { fixture: "Mover", channel, from: tapStart, to: tapStart, value }));
  for (const { channel, start: from, end: to } of fades) check(expectFade(tap, { fixture: "Mover", channel, from: tapStart, to: tapStart + FADE_MS, start: from, end: to, tolerance: { frames: 0, value: 1 } }));
  check(expectValue(tap, { fixture: "Mover", channel: WHEEL.channel, from: tapStart, to: faded, value: WHEEL.value }));
  check(expectNoDroppedFrames(tap, { fixture: "Mover", channel: "Spot: Dimmer", from: pressed, to: faded }));
  await expectOutput(again.engine, debugAgain, ORANGE);
  await useLayout(page, "Show");
  await expect(tapped).toHaveAttribute("aria-pressed", "true");
  await toggle(tapped, false);
  await again.clock.advance(FADE_OUT_MS + (await framePeriod(again.engine)));
  await expectOutput(again.engine, debugAgain, REST);

  // BUTTON-HAND-RELEASE: the engine releases each button that the second desk holds, and only these. Set "Press" of Cue stack 3 to Toggle and of Cue stack 4 to Flash.
  for (const [name, press] of [["Cue stack 3", "Toggle"], ["Cue stack 4", "Flash"]]) {
    const pressOptions = await optionsOf(page, name);
    await pick(pressOptions, "Press", press);
    await toggle(optionsButton(page), false);
  }
  await expectOutput(again.engine, debugAgain, REST);

  // This desk holds the Hybrid button of Cue stack 1. The second desk holds the Hybrid button of Cue stack 2 with the mouse, and the Flash button of Cue stack 4
  // and the Toggle button of Cue stack 3 with two more fingers. After 400 ms each Hybrid press is a long press. The Mover shows Cue stack 2 over Cue stack 1 on the
  // level Low. The UV wash shows Cue stack 4 at full over Cue stack 3 at 50% (HTP).
  await useLayout(page, "Show");
  await holdDown(buttonOf(page, "Cue stack 1"));
  await holdDown(buttonOf(desk.page, "Cue stack 2"));
  await fingerDown(buttonOf(desk.page, "Cue stack 4"), 2);
  await fingerDown(buttonOf(desk.page, "Cue stack 3"), 3);
  await again.clock.advance(LONG_PRESS_MS + (await framePeriod(again.engine)));
  await expectHeld(again.engine, { ...ORANGE, "1/27": 255 });

  // The connection of the second desk breaks. Cue stack 2 and Cue stack 4 stop with the rules of a release, At once: from the frame of the stop the Mover has the values
  // of Cue stack 1, and the UV wash the value of Cue stack 3. The Toggle press stays on, and the hold on this desk stays.
  const holding = await again.clock.now();
  await desk.lose();
  await again.clock.advance(await framePeriod(again.engine));
  const lost = await again.clock.now();
  const dropped = again.recording.read();
  const drop = startOf(dropped.frames, device.name, holding);
  const [, { fades: underFades, wheel: underWheel }] = STARTS;
  for (const { channel, start: value } of underFades) check(expectValue(dropped, { fixture: "Mover", channel, from: drop, to: lost, value }));
  check(expectValue(dropped, { fixture: "Mover", channel: WHEEL.channel, from: drop, to: lost, value: underWheel }));
  check(expectValue(dropped, { fixture: "UV wash", channel: "Dimmer", from: drop, to: lost, value: UV_HALF["1/27"] }));
  const RUNS: Array<[name: string, runs: boolean]> = [["Cue stack 1", true], ["Cue stack 2", false], ["Cue stack 3", true], ["Cue stack 4", false]];
  for (const [name, runs] of RUNS) await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", String(runs));
  await expectHeld(again.engine, { ...LIGHT_BLUE, "1/27": 128 });

  // Release the button of Cue stack 1 on this desk: the Mover is at rest. A press on the Toggle button of Cue stack 3 stops it: the output is at rest.
  await release(buttonOf(page, "Cue stack 1"));
  await expectOutput(again.engine, debugAgain, UV_HALF);
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 3"), false);
  await expectOutput(again.engine, debugAgain, REST);

  // LEVEL-HTP-LTP: the options of Cue stack 1 show the level Low from the show file. Set it to Normal. Cue stack 2 is on Normal.
  const levelOf = (options: Locator, level: string) => options.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: level, exact: true });
  const lowered = await optionsOf(page, "Cue stack 1");
  await expect(levelOf(lowered, "Low")).toHaveAttribute("aria-checked", "true");
  await levelOf(lowered, "Normal").click();
  await expect(levelOf(lowered, "Normal")).toHaveAttribute("aria-checked", "true");
  await toggle(optionsButton(page), false);
  const normal = await optionsOf(page, "Cue stack 2");
  await expect(levelOf(normal, "Normal")).toHaveAttribute("aria-checked", "true");
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);

  // Start the two cue stacks in each order. The garage rig has the default rule of the desk: HTP for intensity, LTP for the other channels (Q24).
  await startsInOrders(page, again, debugAgain, device.name, check);

  // DIMMERLESS-FADE: record Cue stack 6, the Strobe at full with Blue 100%, and Cue stack 7, the Strobe at 50% with Red 100%. Record does not change the output.
  // Each new cue stack gets the Fade out 2 s from the Default Fade out: its stop after Record fades the Strobe to rest. Set the Fade in of each to 1.5 s.
  const STROBE_CUES: Array<[name: string, faders: Array<[string, number]>, lit: Lit]> = [
    ["Cue stack 6", [["Intensity", 100], ["Blue", 100]], STROBE_BLUE],
    ["Cue stack 7", [["Intensity", 50], ["Red", 100]], STROBE_RED],
  ];
  for (const [name, faders, lit] of STROBE_CUES) {
    await toggle(await record(page, again.engine, debugAgain, "Strobe", faders, lit, name), false);
    await again.clock.advance(DEFAULT_FADE_OUT_MS + (await framePeriod(again.engine)));
    await expectOutput(again.engine, debugAgain, REST);
    const strobe = await optionsOf(page, name);
    await expect(strobe.getByLabel("Fade out", { exact: true })).toHaveValue(DEFAULT_FADE_OUT);
    const strobeFadeIn = strobe.getByLabel("Fade in", { exact: true });
    await strobeFadeIn.fill(FADE_IN);
    await strobeFadeIn.press("Enter");
    await expect(strobeFadeIn).toHaveValue(FADE_IN);
    await toggle(optionsButton(page), false);
  }
  await expectOutput(again.engine, debugAgain, REST);

  // In each start order: start the first cue stack, start the second, stop the second, and stop the first. Each press starts one fade at the frame of the press.
  // The Strobe has no jump channel, and a fade from rest does not change the output in its first frames, so the frame of the press is the first frame after the press.
  // In each frame of the fade, each colour channel has the line of the colour times the line of the intensity. After the fade the output is `lit`.
  for (const presses of STROBE_ORDERS) {
    for (const { name, on, ms, intensity: [first, last], colours, lit } of presses) {
      await again.clock.advance(await framePeriod(again.engine));
      const before = await again.clock.now();
      await useLayout(page, "Show");
      await toggle(buttonOf(page, name), on);
      await again.clock.advance(ms + (await framePeriod(again.engine)));
      const end = await again.clock.now();
      const frames = again.recording.read();
      const press = frameAfter(frames.frames, device.name, before);
      for (const [channel, start, value] of colours) check(expectFade(frames, { fixture: "Strobe", channel, from: press, to: press + ms, start, end: value, intensity: { start: first, end: last }, tolerance: { frames: 0, value: 1 } }));
      check(expectNoDroppedFrames(frames, { fixture: "Strobe", channel: "Red", from: before, to: end }));
      await expectOutput(again.engine, debugAgain, lit);
    }
  }

  // HTP-ONLY: the desk saved the show file. Cue stack 1 and Cue stack 2 are on Normal in it. The setting for intensity is not in the file: HTP is fixed.
  const level = () => {
    const file = readShow(copy);
    return file === null ? "unreadable" : "priorities" in file ? "Low" : "Normal";
  };
  await afterFile(copy, level).toBe("Normal");
  const saved = readShow(copy)!;
  expect.soft(Object.keys(saved.rules ?? {})).not.toContain("brightness");

  // HTP-ONLY: an older show file stores the setting for intensity with the value Latest. The desk opens it in a new engine, and the engine ignores the setting.
  const stored = testInfo.outputPath("reopened-old-rule.bossylights");
  writeFileSync(stored, JSON.stringify({ ...saved, rules: { ...saved.rules, brightness: "Latest" } }));
  const old = await reopen(stored);
  await page.goto(`/?engine=ws://${old.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugOld = await debugOf(page, device.address);
  await expectOutput(old.engine, debugOld, REST);
  await old.clock.advance(await framePeriod(old.engine));
  await old.recording.mark();

  // The options of Cue stack 1 and Cue stack 2 show the level Normal from the show file.
  for (const name of ["Cue stack 1", "Cue stack 2"]) {
    const kept = await optionsOf(page, name);
    await expect(levelOf(kept, "Normal")).toHaveAttribute("aria-checked", "true");
    await toggle(optionsButton(page), false);
  }

  // Start the two cue stacks in each order again, the brighter cue stack first in the second order: the output is the same as before, HTP for intensity.
  await startsInOrders(page, old, debugOld, device.name, check);
});
