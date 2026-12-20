import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Command } from "../../ui/src/engine-api.ts";
import { framePeriod, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf, type Checked, type Recording } from "../checks";
import { nameOf, recordCommands, sentBy } from "../commands";
import type { Frame } from "../frames";
import { useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 1;
/** A press on PageUp moves a fader up by 10%. The first press moves the fader from 0% to 10%: the level 26, as for the Grand Master (A 45). */
const STEP = 10;
const FIRST_LEVEL = 26;
/** The fader of each play goes up to 50%: the level 128 (A 45). */
const HALF = 50;
/** The Fade out of Cue stack 1 in `fadesOut`: the text in the field "Fade out", and the time in milliseconds. */
const FADE_OUT = "2";
const FADE_OUT_MS = 2000;
/** Two steps of the fader, 20%: the level 51 (A 45). */
const QUICK = 2;
const QUICK_LEVEL = 51;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** The position of Cue stack 1: Pan 300° and Tilt 100°. Pan and Pan fine are at 1/1 and 1/2, Tilt and Tilt fine at 1/3 and 1/4. */
const POSITION_1: Lit = { "1/1": 142, "1/2": 56, "1/3": 134, "1/4": 188 };
/** The position of Cue stack 3: Pan 100° and Tilt 50°. */
const POSITION_3: Lit = { "1/1": 47, "1/2": 104, "1/3": 67, "1/4": 94 };
/**
 * Cue stack 1: the Mover at full with Green 80%, Blue 100% and its position. Its intensity gives 255 at its two dimmer channels, Spot at 1/6 and Wash at 1/14.
 * The Wash mixes the colour: 204 at 1/17 and 255 at 1/18. The colour wheel of the Spot goes to the nearest colour, Light blue: 108 at 1/8 (A 20).
 */
const LIGHT_BLUE_FULL: Lit = { ...POSITION_1, "1/6": 255, "1/8": 108, "1/14": 255, "1/17": 204, "1/18": 255, "1/21": 5 };
/** Cue stack 1 with its fader at 50%: the fader scales the two dimmers to 128. The colour, the colour wheel and the position are not the intensity: they do not change. */
const LIGHT_BLUE_HALF: Lit = { ...POSITION_1, "1/6": 128, "1/8": 108, "1/14": 128, "1/17": 204, "1/18": 255, "1/21": 5 };
/** Cue stack 1 with the dimmers at `dimmer`: the colour, the colour wheel and the position of Cue stack 1 do not change. */
const lightBlueAt = (dimmer: number): Lit => ({ ...LIGHT_BLUE_FULL, "1/6": dimmer, "1/14": dimmer });
/** Cue stack 2: the Strobe at Blue 100%, 255 at 1/83. */
const STROBE_FULL: Lit = { "1/21": 5, "1/83": 255 };
/** Cue stack 2 with its fader at 50%: the Strobe has no dimmer channel, so the fader scales its colour (A 19, A 45): 128 at 1/83. */
const STROBE_HALF: Lit = { "1/21": 5, "1/83": 128 };
/** Cue stack 3: the Mover at 20% with Red 100%, Green 60% and its position: 51 at the two dimmers, 255 at 1/16 and 153 at 1/17. The nearest colour of the wheel is Orange: 36 at 1/8. */
const ORANGE_LOW: Lit = { ...POSITION_3, "1/6": 51, "1/8": 36, "1/14": 51, "1/16": 255, "1/17": 153, "1/21": 5 };
/** Cue stack 4: the Strobe at the intensity 50% with Red 100%. The Strobe has no dimmer channel, so the intensity scales its red (A 19): 128 at 1/81. */
const STROBE_RED: Lit = { "1/21": 5, "1/81": 128 };
/** Cue stack 4 alone with its fader at 50%: the fader scales the intensity of 50% to 25% (A 45), 64 at 1/81. */
const STROBE_RED_HALF: Lit = { "1/21": 5, "1/81": 64 };
/** Cue stack 4 over Cue stack 5 on the same priority level: the red of Cue stack 4, the latest (LTP), at the full intensity of Cue stack 5, the higher intensity (HTP): 255 at 1/81. */
const STROBE_RED_FULL: Lit = { "1/21": 5, "1/81": 255 };
/** Cue stack 4 alone with its fader at 50% and the dimmer curve Square law at the Strobe: the square of 25%, 16 at 1/81. */
const STROBE_RED_SQUARE: Lit = { "1/21": 5, "1/81": 16 };

/** One channel of a fixture and its value at the output. */
type Value = [fixture: string, channel: string, value: number];

/** The colour channels of the Strobe: Red `red`, Green 0 and Blue `blue`. */
const strobe = (red: number, blue: number): Value[] => [
  ["Strobe", "Red", red],
  ["Strobe", "Green", 0],
  ["Strobe", "Blue", blue],
];

/** The position channels of the Mover with the values of `position`. */
const positionOf = (position: Lit): Value[] => [
  ["Mover", "Pan", position["1/1"]],
  ["Mover", "Pan fine", position["1/2"]],
  ["Mover", "Tilt", position["1/3"]],
  ["Mover", "Tilt fine", position["1/4"]],
];

/** The channels of the Mover in Cue stack 1 with the dimmers at `dimmer`: Light blue, the colour wheel at Light blue, 108, and the position of Cue stack 1. */
const lightBlue = (dimmer: number): Value[] => [
  ["Mover", "Spot: Dimmer", dimmer],
  ["Mover", "Wash: Dimmer", dimmer],
  ["Mover", "Red", 0],
  ["Mover", "Green", 204],
  ["Mover", "Blue", 255],
  ["Mover", "Color wheel", 108],
  ...positionOf(POSITION_1),
];

/** The colour and the position of the Mover in Cue stack 3: Orange, the colour wheel at Orange, 36, and the position of Cue stack 3. */
const ORANGE: Value[] = [["Mover", "Red", 255], ["Mover", "Green", 153], ["Mover", "Blue", 0], ["Mover", "Color wheel", 36], ...positionOf(POSITION_3)];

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
      ...positionOf({ "1/1": 0, "1/2": 0, "1/3": 0, "1/4": 0 }),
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
    // At 10% the dimmers keep 51 of Cue stack 3, the higher intensity (HTP). The colour and the position are those of Cue stack 1, the latest (LTP).
    first: lightBlue(51),
    half: lightBlue(128),
    stopped: [["Mover", "Spot: Dimmer", 51], ["Mover", "Wash: Dimmer", 51], ...ORANGE],
  },
  // DIMMERLESS-HTP: Cue stack 4 has the Strobe at the intensity 50% with Red 100%. The fader scales the intensity of its play: 13 at 10%, and 64 at 50%. At 0% the output is at rest.
  {
    fader: "Cue stack 4",
    over: null,
    below: REST,
    up: STROBE_RED_HALF,
    first: strobe(13, 0),
    half: strobe(64, 0),
    stopped: [["Strobe", "Red", 0]],
  },
  // DIMMERLESS-HTP: over Cue stack 5, the Strobe at full intensity with Blue 100%, which started before on the same priority level, Normal. Cue stack 4 starts as the latest,
  // so its red has control (LTP). The Strobe keeps the higher intensity, the full intensity of Cue stack 5 (HTP). The fader scales the intensity of Cue stack 4 before
  // the compare, and only then the intensity scales the red: 255 from the frame at 10% to 50%. At 0% the output goes back to the blue of Cue stack 5 at once.
  {
    fader: "Cue stack 4",
    over: "Cue stack 5",
    below: STROBE_FULL,
    up: STROBE_RED_FULL,
    first: strobe(255, 0),
    half: strobe(255, 0),
    stopped: strobe(0, 255),
  },
];

/**
 * The fader of Cue stack 1 moves from 50% to each percent `to`, above 0%, while Cue stack 3, which started later, runs.
 * The fader changes the intensity of Cue stack 1: the dimmers of the Mover get `dimmer`, the higher intensity of the two cue stacks (HTP).
 * Cue stack 1 does not become the latest (M17): the colour and the position stay those of Cue stack 3 in each frame.
 */
const MOVES: Array<{ to: number; dimmer: number }> = [
  // Up: 80% of Cue stack 1 is 204, more than 51 of Cue stack 3.
  { to: 80, dimmer: 204 },
  // Down: 30% of Cue stack 1 is 77, more than 51 of Cue stack 3.
  { to: 30, dimmer: 77 },
  // Up to full: 255.
  { to: 100, dimmer: 255 },
];

/** The output with Cue stack 3 as the latest over Cue stack 1: Orange and the position of Cue stack 3, and `dimmer` at the two dimmers. */
const orangeAt = (dimmer: number): Lit => ({ ...ORANGE_LOW, "1/6": dimmer, "1/14": dimmer });

/** The commands that the desk had in the past for a start, a level and a stop. A fader command replaces them (FADER-GESTURE). */
const PLAY_COMMANDS = ["StartLook", "SetPlayLevel", "StopLook"];

/**
 * FADER-GESTURE: `commands` are the commands that the page sent for `moves` moves of a fader. Each move sends one command, and it is the same fader command
 * for a start from 0%, a new level and a stop at 0%. The page keeps no list of plays: no command names a play.
 */
function expectFaderCommands(commands: Command[], moves: number, what: string) {
  expect(commands, `${what}: each move of the fader sends one command`).toHaveLength(moves);
  expect(commands.map(nameOf), `${what}: a start, a level and a stop are the same command`).toEqual(Array(moves).fill(nameOf(commands[0])));
  expect(PLAY_COMMANDS, `${what}: the page sends a fader command, not the command of a start, a level or a stop`).not.toContain(nameOf(commands[0]));
  for (const command of commands) expect(JSON.stringify(command), `${what}: the command names no play`).not.toContain('"play"');
}

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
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
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer" });
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await toggle(button, true);
  for (const [fader, percent] of faders) await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit);
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  const stack = buttonOf(page, name);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
  await useLayout(page, "Show");
  await toggle(stack, false);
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
  // STACK-LABEL-FIT: with the options open, each cue stack button and each fader in Execute shows its full name, and the value of the selected fader can be read.
  await useLayout(page, "Show");
  return options;
}

/** The choice "Playback" in the options of a cue stack (A 44). */
const playbackOf = (options: Locator) => options.getByRole("radiogroup", { name: "Playback", exact: true });

/** Checks the choice "Playback" in the options of a cue stack: Button and Fader, and only `playback` is selected. */
async function expectPlayback(options: Locator, playback: "Button" | "Fader") {
  await expect(playbackOf(options).getByRole("radio")).toHaveCount(2);
  for (const each of ["Button", "Fader"]) await expect(playbackOf(options).getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === playback));
}

/** Checks the choice "Priority level" in the options of a cue stack: Normal is selected. */
async function expectNormal(options: Locator) {
  await expect(options.getByRole("radiogroup", { name: "Priority level", exact: true }).getByRole("radio", { name: "Normal", exact: true })).toHaveAttribute("aria-checked", "true");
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
  await useLayout(page, "Show");
  await toggle(optionsButton(page), false);
  await useLayout(page, "Show");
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
  await recordCommands(page);
  for (const { fader: name, over, below, up, first, half, stopped } of PLAYS) {
    await useLayout(page, "Show");
    const fader = faderOf(page, name);
    await expect(fader).toHaveAttribute("aria-valuenow", "0");
    if (over) {
      await toggle(buttonOf(page, over), true);
      await expectOutput(engine, debug, below);
    }
    await clock.advance(await framePeriod(engine));

    // Move the fader up to 50% with PageUp. The first press moves it from 0% to 10%: the cue stack starts as the latest at that frame.
    const before = await clock.now();
    await useLayout(page, "Show");
    await fader.focus();
    const raising = await sentBy(page, async () => {
      for (let at = STEP; at <= HALF; at += STEP) {
        await fader.press("PageUp");
        await expect(fader).toHaveAttribute("aria-valuenow", String(at));
      }
      await expectOutput(engine, debug, up);
    });
    const raised = await clock.now();
    await clock.advance(FADE_OUT_MS / 4);
    const end = await clock.now();
    const frames = recording.read();
    const start = changeOf(frames.frames, device, before);
    for (const [fixture, channel, value] of first) check(expectValue(frames, { fixture, channel, from: start, to: start, value }));
    for (const [fixture, channel, value] of half) check(expectValue(frames, { fixture, channel, from: raised, to: end, value }));
    check(expectNoDroppedFrames(frames, { fixture: first[0][0], channel: first[0][1], from: before, to: end }));
    await expectOutput(engine, debug, up);

    // Move the fader to 0% with Home: the cue stack stops. Each channel has the value below at once, and keeps it.
    const running = await clock.now();
    await useLayout(page, "Show");
    const stopping = await sentBy(page, async () => {
      await fader.press("Home");
      await expect(fader).toHaveAttribute("aria-valuenow", "0");
      await clock.advance(FADE_OUT_MS / 4);
      await expectOutput(engine, debug, below);
    });
    const last = await clock.now();
    const after = recording.read();
    const stop = changeOf(after.frames, device, running);
    for (const [fixture, channel, value] of stopped) check(expectValue(after, { fixture, channel, from: stop, to: last, value }));
    check(expectNoDroppedFrames(after, { fixture: stopped[0][0], channel: stopped[0][1], from: running, to: last }));
    expectFaderCommands([...raising, ...stopping], HALF / STEP + 1, `${name}${over ? ` over ${over}` : ""}: from 0% to 50% and back to 0%`);

    // Stop the cue stack below with its button: the output is at rest.
    if (over) {
      await useLayout(page, "Show");
      await toggle(buttonOf(page, over), false);
      await expectOutput(engine, debug, REST);
    }
  }
}

/** Moves `fader` to `to` with PageUp or PageDown in steps of 10%. Each step waits for the percent of the fader. */
async function moveTo(fader: Locator, to: number) {
  await useLayout(fader.page(), "Show");
  let at = Number(await fader.getAttribute("aria-valuenow"));
  await fader.focus();
  while (at !== to) {
    const up = at < to;
    at += up ? STEP : -STEP;
    await fader.press(up ? "PageUp" : "PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/**
 * The fader of Cue stack 1 moves to 50%: Cue stack 1 starts. The button of Cue stack 3 starts it later: Cue stack 3 is the latest, so its colour and position have control.
 * Then the fader of Cue stack 1 does each move of `MOVES`, and the test checks each frame at the fake DDP device and the debug mode of the output.
 * At the end the fader goes to 0% and the button stops Cue stack 3: the output is at rest.
 */
async function moves(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, check: (checked: Checked) => void) {
  await recordCommands(page);
  const fader = faderOf(page, "Cue stack 1");
  await useLayout(page, "Show");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  const starting = await sentBy(page, async () => {
    await moveTo(fader, HALF);
    await expectOutput(engine, debug, LIGHT_BLUE_HALF);
  });
  expectFaderCommands(starting, HALF / STEP, "Cue stack 1: from 0% to 50%");
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 3"), true);
  await expectOutput(engine, debug, orangeAt(128));

  let level = HALF;
  for (const { to, dimmer } of MOVES) {
    await clock.advance(await framePeriod(engine));
    const before = await clock.now();
    const sentMoves = await sentBy(page, async () => {
      await moveTo(fader, to);
      await expectOutput(engine, debug, orangeAt(dimmer));
    });
    expectFaderCommands(sentMoves, Math.abs(to - level) / STEP, `Cue stack 1: from ${level}% to ${to}%`);
    level = to;
    const moved = await clock.now();
    await clock.advance(FADE_OUT_MS / 4);
    const end = await clock.now();
    const frames = recording.read();
    for (const [fixture, channel, value] of ORANGE) check(expectValue(frames, { fixture, channel, from: before, to: end, value }));
    for (const channel of ["Spot: Dimmer", "Wash: Dimmer"]) check(expectValue(frames, { fixture: "Mover", channel, from: moved, to: end, value: dimmer }));
    check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
    await expectOutput(engine, debug, orangeAt(dimmer));
  }

  // The fader at 0% stops Cue stack 1: Cue stack 3 alone. Its button stops it: the output is at rest.
  await useLayout(page, "Show");
  const stopping = await sentBy(page, async () => {
    await fader.press("Home");
    await expect(fader).toHaveAttribute("aria-valuenow", "0");
    await expectOutput(engine, debug, ORANGE_LOW);
  });
  expectFaderCommands(stopping, 1, `Cue stack 1: from ${level}% to 0%`);
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 3"), false);
  await expectOutput(engine, debug, REST);
}

/** The button "Move" of Execute. */
const moveButton = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Move", exact: true });

/**
 * STACK-LABEL-FIT: the fader of Cue stack 2 is at 50% and the Strobe has 128. A press on the fader with Cue stack options on, and a press on it with Move on, select its cell:
 * the cell has a light ground, and the value of the fader and its name stay readable. The press does not move the fader, and the output keeps 128.
 * Then the fader goes to 0%, and the output is at rest.
 */
async function readsSelected(page: Page, engine: string, debug: Locator) {
  await useLayout(page, "Show");
  const fader = faderOf(page, "Cue stack 2");
  const cell = gridOf(page).getByRole("gridcell").filter({ has: page.getByRole("slider", { name: "Cue stack 2", exact: true }) });
  await moveTo(fader, HALF);
  await expectOutput(engine, debug, STROBE_HALF);
  for (const tool of [optionsButton(page), moveButton(page)]) {
    await useLayout(page, "Show");
    await toggle(tool, true);
    await fader.click();
    await expect(cell).toHaveAttribute("aria-selected", "true");
    await useLayout(page, "Show");
    await expect(fader).toHaveAttribute("aria-valuenow", String(HALF));
    await expectOutput(engine, debug, STROBE_HALF);
    await useLayout(page, "Show");
    await toggle(tool, false);
    await useLayout(page, "Show");
  }
  await fader.focus();
  await fader.press("Home");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  await expectOutput(engine, debug, REST);
}

/**
 * STACK-LABEL-FIT (A 96): the fader of Cue stack 2 is in a cell of 1 by 1. Set Cue timing in its options: Go and Back show in its cell, at the right of the value of the fader.
 * The layout is read with the options open and closed, and with the active cue. The fader moves to 50%: Cue stack 2 starts with Cue 1, and the Strobe has 128.
 * Cue stack 2 has one cue, so Go starts Cue 1 again: the fader stays at 50% and the Strobe keeps 128. Then the fader goes to 0%, and the output is at rest.
 */
async function goesOnFader(page: Page, engine: string, debug: Locator) {
  await useLayout(page, "Show");
  const fader = faderOf(page, "Cue stack 2");
  const cell = gridOf(page).getByRole("gridcell").filter({ has: page.getByRole("slider", { name: "Cue stack 2", exact: true }) });
  const active = cell.getByRole("group", { name: "Active cue", exact: true });
  const options = page.getByRole("region", { name: "Options of Cue stack 2", exact: true });
  const cueTiming = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true });
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  await toggle(optionsButton(page), true);
  await fader.click();
  await expect(options).toHaveCount(1);
  for (const size of ["Columns", "Rows"]) await expect(options.getByLabel(size, { exact: true })).toHaveValue("1");
  await cueTiming.click();
  await expect(cueTiming).toHaveAttribute("aria-checked", "true");
  for (const press of ["Go", "Back"]) await expect(cell.getByRole("button", { name: press, exact: true })).toHaveCount(1);
  await useLayout(page, "Show");
  await toggle(optionsButton(page), false);
  await useLayout(page, "Show");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  await expect(active).toHaveCount(0);
  await expectOutput(engine, debug, REST);

  await moveTo(fader, HALF);
  await expectOutput(engine, debug, STROBE_HALF);
  await useLayout(page, "Show");
  await expect(active).toHaveText("Cue 1");
  await cell.getByRole("button", { name: "Go", exact: true }).click();
  await expect(active).toHaveText("Cue 1");
  await expect(fader).toHaveAttribute("aria-valuenow", String(HALF));
  await useLayout(page, "Show");
  await expectOutput(engine, debug, STROBE_HALF);
  await useLayout(page, "Show");
  await fader.focus();
  await fader.press("Home");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  await expectOutput(engine, debug, REST);
}

/** The channels of the Mover that go in a straight line to the value below when Cue stack 1 stops: the two dimmers at `dimmer`, Green and Blue. The colour wheel jumps (A 40). */
const fadesOf = (dimmer: number): Array<[channel: string, from: number]> => [["Spot: Dimmer", dimmer], ["Wash: Dimmer", dimmer], ["Green", 204], ["Blue", 255]];

/**
 * FADER-GESTURE: the Fade out of Cue stack 1 is 2 s. The fader moves from 0% to 50% and back to 0%: the cue stack stops with its Fade out, and the engine does it,
 * with the same fader command as for each other move. The fader moves from 0% to 50% and back to 0% again, and in the middle of the Fade out from 0% to 10%:
 * the cue stack starts again as the latest at the level 26, and the Fade out of the play that stops does not take it down. At 0% it stops with its Fade out again.
 * Two steps of the fader in one turn of the page, from 0%, send two commands: the output has the level of the second step.
 */
async function fadesOut(page: Page, { engine, clock, recording }: { engine: string; clock: Clock; recording: Recorder }, debug: Locator, device: string, check: (checked: Checked) => void) {
  await recordCommands(page);
  const fader = faderOf(page, "Cue stack 1");
  /** Moves the fader from 0% to 50% with PageUp. It gives the commands that the page sent. */
  const toHalf = () =>
    sentBy(page, async () => {
      await moveTo(fader, HALF);
      await expectOutput(engine, debug, LIGHT_BLUE_HALF);
    });
  /** Moves the fader to 0% with Home. It gives the commands that the page sent. */
  const toZero = () =>
    sentBy(page, async () => {
      await useLayout(page, "Show");
      await fader.press("Home");
      await expect(fader).toHaveAttribute("aria-valuenow", "0");
    });
  /** Checks that Cue stack 1 stops in `fadesOf(dimmer)` in a straight line from the frame of the stop `stop` to the value below, and that the colour wheel jumps there at once. */
  const expectFadeOut = (frames: Recording, stop: number, last: number, dimmer: number) => {
    for (const [channel, start] of fadesOf(dimmer)) check(expectFade(frames, { fixture: "Mover", channel, from: stop, to: stop + FADE_OUT_MS, start, end: 0, tolerance: { frames: 0, value: 1 } }));
    check(expectValue(frames, { fixture: "Mover", channel: "Color wheel", from: stop, to: last, value: 0 }));
  };

  // Set the Fade out of Cue stack 1 to 2 s in its options. With Cue stack options on, a press on its fader selects it and does not move it.
  await useLayout(page, "Show");
  await toggle(optionsButton(page), true);
  await fader.click();
  const fadeOut = page.getByRole("region", { name: "Options of Cue stack 1", exact: true }).getByLabel("Fade out", { exact: true });
  await fadeOut.fill(FADE_OUT);
  await fadeOut.press("Enter");
  await expect(fadeOut).toHaveValue(FADE_OUT);
  await useLayout(page, "Show");
  await toggle(optionsButton(page), false);
  await useLayout(page, "Show");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  await expectOutput(engine, debug, REST);

  // The fader moves to 50% and to 0%: the cue stack stops with its Fade out. The fader shows 0% at once, and the output goes to the value below in 2 s.
  const raising = await toHalf();
  await clock.advance(await framePeriod(engine));
  const running = await clock.now();
  const stopping = await toZero();
  await clock.advance(FADE_OUT_MS + (await framePeriod(engine)));
  const last = await clock.now();
  const stopped = recording.read();
  expectFadeOut(stopped, changeOf(stopped.frames, device, running), last, 128);
  check(expectNoDroppedFrames(stopped, { fixture: "Mover", channel: "Spot: Dimmer", from: running, to: last }));
  await expectOutput(engine, debug, REST);
  expectFaderCommands([...raising, ...stopping], HALF / STEP + 1, "Cue stack 1 with a Fade out of 2 s: from 0% to 50% and back to 0%");

  // The fader moves to 50% and to 0% again. After 1 s of the Fade out it moves from 0% to 10%: the cue stack starts as the latest at the level 26, with its colour and its position.
  // The Fade out of the play that stops does not take the new play down: when it ends, the dimmers keep 26.
  const raisingAgain = await toHalf();
  await clock.advance(await framePeriod(engine));
  const runningAgain = await clock.now();
  const stoppingAgain = await toZero();
  await clock.advance(FADE_OUT_MS / 2);
  const raised = await clock.now();
  await useLayout(page, "Show");
  await fader.focus();
  const restarting = await sentBy(page, async () => {
    await fader.press("PageUp");
    await expect(fader).toHaveAttribute("aria-valuenow", String(STEP));
  });
  await clock.advance(FADE_OUT_MS);
  const end = await clock.now();
  const restarted = recording.read();
  const stoppedAt = changeOf(restarted.frames, device, runningAgain);
  const restart = changeOf(restarted.frames, device, raised);
  for (const [fixture, channel, value] of lightBlue(FIRST_LEVEL).filter(([, channel]) => !channel.endsWith("Dimmer"))) check(expectValue(restarted, { fixture, channel, from: restart, to: end, value }));
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer"]) check(expectValue(restarted, { fixture: "Mover", channel, from: stoppedAt + FADE_OUT_MS, to: end, value: FIRST_LEVEL }));
  check(expectNoDroppedFrames(restarted, { fixture: "Mover", channel: "Spot: Dimmer", from: raised, to: end }));
  await expect(fader).toHaveAttribute("aria-valuenow", String(STEP));
  await expectOutput(engine, debug, lightBlueAt(FIRST_LEVEL));

  // The fader moves to 0%: the new play stops with its Fade out, from the level 26.
  const runningThird = await clock.now();
  const stoppingThird = await toZero();
  await clock.advance(FADE_OUT_MS + (await framePeriod(engine)));
  const lastThird = await clock.now();
  const stoppedThird = recording.read();
  expectFadeOut(stoppedThird, changeOf(stoppedThird.frames, device, runningThird), lastThird, FIRST_LEVEL);
  await expectOutput(engine, debug, REST);
  expectFaderCommands([...raisingAgain, ...stoppingAgain, ...restarting, ...stoppingThird], HALF / STEP + 3, "Cue stack 1 with a Fade out of 2 s: a move from 0% during the Fade out");

  // Two steps of the fader in one turn of the page, from 0%: the page sends two commands, and the output has the level of the second. The fader moves to 0%.
  await useLayout(page, "Show");
  const quick = await sentBy(page, async () => {
    await fader.evaluate((element, count) => {
      for (let step = 0; step < count; step++) element.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }));
    }, QUICK);
    await expect(fader).toHaveAttribute("aria-valuenow", String(QUICK * STEP));
    await expectOutput(engine, debug, lightBlueAt(QUICK_LEVEL));
    await toZero();
    await clock.advance(FADE_OUT_MS + (await framePeriod(engine)));
    await expectOutput(engine, debug, REST);
  });
  expectFaderCommands(quick, QUICK + 1, "Cue stack 1: two steps in one turn of the page, then 0%");
}

/**
 * DIMMERLESS-HTP: in the options of the Strobe, set the dimmer curve to Square law. The output stays at rest. The fader of Cue stack 4 moves to 50%:
 * the fader scales the intensity of 50% to 25% first, and only then the curve applies, so the Strobe gets the square of 25%: 16 at 1/81.
 * Then the fader goes to 0%, and the output is at rest.
 */
async function curved(page: Page, engine: string, debug: Locator) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: "1/81", exact: true }).click();
  await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
  const square = page.getByLabel("Options of Strobe", { exact: true }).getByRole("radiogroup", { name: "Dimmer curve", exact: true }).getByRole("radio", { name: "Square law", exact: true });
  await square.click();
  await expect(square).toHaveAttribute("aria-checked", "true");
  await expectOutput(engine, debug, REST);
  const fader = faderOf(page, "Cue stack 4");
  await moveTo(fader, HALF);
  await expectOutput(engine, debug, STROBE_RED_SQUARE);
  await useLayout(page, "Show");
  await fader.focus();
  await fader.press("Home");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  await expectOutput(engine, debug, REST);
}

// STACK-FADER-START (Q33, M17, M18): a control in Execute can be a fader for the intensity of a cue stack (Q33). The operator records Cue stack 1 on the Mover,
// Cue stack 2 on the Strobe and Cue stack 3 on the Mover, as in CUE-RECORD. In the options of Cue stack 1 and Cue stack 2 the operator sets "Playback" to Fader:
// the fader of each cue stack is in the cell of its button, at 0%. Cue stack 3 keeps its button.
// When a fader leaves 0%, its cue stack starts as the latest (M17): over Cue stack 3, which started before, the colour of Cue stack 1 has control
// from the first frame. The percent of the fader scales the intensity of the cue stack: 50% gives 128 at the dimmers of the Mover, and at the blue of the Strobe,
// which has no dimmer channel (A 19). The colour of the Mover is not the intensity, so the fader does not scale it. At 0% the cue stack stops (M18):
// each channel goes back to the value below, the home value or Cue stack 3. Its Fade out is 0 s, so the stop is a jump.
// STACK-FADER-MOVE (Q33, M17, M18): Cue stack 1 runs with its fader at 50%, and Cue stack 3 starts later with its button. The fader of Cue stack 1 moves
// above 0%, up to 80%, down to 30% and up to 100%: it changes the intensity of Cue stack 1 at the dimmers of the Mover (HTP), and Cue stack 1 does not
// become the latest (M17). Cue stack 3 keeps its colour and its position in each frame. Only a fader that leaves 0% makes the cue stack the latest.
// The test reads each frame of a fake DDP device in virtual time, and the debug mode of the output. The show file keeps the fader: the desk opens
// the show file again, the faders of Cue stack 1 and Cue stack 2 are on the grid at 0%, Cue stack 3 has its button, and each play gives the same frames again.
// FADER-GESTURE (FR9.2, DP9.2): the engine does the fader of a cue stack, and the page sends one fader command for each move and keeps no list of plays.
// Each move of a fader sends one command: the same command for a start from 0%, a new level and a stop at 0%, and it names no play. Then the operator sets the Fade out
// of Cue stack 1 to 2 s in its options. The fader moves to 50% and to 0%: the dimmers, Green and Blue of the Mover go in a straight line to the value below in 2 s, and
// the colour wheel jumps. The fader moves to 50% and to 0% again, and after 1 s of the Fade out from 0% to 10%: Cue stack 1 starts again as the latest at the level 26,
// so its colour and its position have control at once, and the dimmers keep 26 when the Fade out of the old play ends. At 0% it stops with its Fade out again.
// Two steps of the fader in one turn of the page, from 0%, send two commands and give the level of the second step.
// The decisions for a missing decision, in DECISIONS.md:
// (A 44) The options of a cue stack have the choice "Playback" with "Button" and "Fader", after "Held press". It is the type of an item in the Execute window
// of MagicQ. A new cue stack has Button. A press on Fader puts a fader with the name of the cue stack in the cell of its button, at 0%. The show file keeps
// the choice, and the fader opens at 0%.
// (A 45) When the fader of a cue stack leaves 0%, the cue stack starts as the latest (M17). The percent of the fader scales the intensity of the cue stack,
// as the Grand Master does: 50% is 128. On a fixture with no dimmer channel, it scales the colour (A 19). At 0% the cue stack stops with its Fade out (M18).
// DIMMERLESS-HTP (FR4.2, DP4.2): the Strobe has no dimmer channel. The operator records Cue stack 4 with the Strobe at the intensity 50% and Red 100%, sets it to Fader,
// and records Cue stack 5 with the Strobe at full intensity and Blue 100%. Both are on the priority level Normal. The fader of Cue stack 4 alone scales its intensity:
// 64 at the red with the fader at 50%. Cue stack 5 starts with its button, then the fader of Cue stack 4 leaves 0%: the Mixer takes the intensity HTP and the colour LTP
// on the one priority level, and only then scales the colour channels. The red of Cue stack 4 shows at the full intensity of Cue stack 5: 255 at 1/81 from the frame at 10%
// and with the fader at 50%, because the fader scales the intensity of its own play before the compare. At 0% the blue of Cue stack 5 shows again. The desk opens
// the show file again, and each play gives the same frames. At the end the operator sets the dimmer curve of the Strobe to Square law: the fader of Cue stack 4 at 50%
// gives the square of 25%, 16 at 1/81, because the curve applies after the fader and the compare.
test("set the control of a cue stack in Execute to a fader in its options: when the fader leaves 0%, the cue stack starts as the latest and the fader scales its intensity, 50% gives 128 at the dimmers of the Mover and at the colour of the Strobe, which has no dimmer channel; at 0% the cue stack stops and each channel goes back to the value below; the show file keeps the fader; a move of the fader above 0% changes the intensity, and a cue stack that started later keeps its colour and position; each move of a fader sends one fader command that names no play, also for a start and a stop; a cue stack with a Fade out stops with it at 0%, and a move from 0% during the Fade out starts it again as the latest at the level of the fader; on the Strobe, a cue stack that starts later on the same priority level gives its colour at the higher intensity of the two, and its fader scales its own intensity before that compare and before the dimmer curve", { tag: ["@STACK-FADER-START", "@STACK-FADER-MOVE", "@FADER-GESTURE", "@STACK-LABEL-FIT", "@DIMMERLESS-HTP"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
  test.slow();
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(await framePeriod(ENGINE));
  await recording.mark();

  // Record Cue stack 1: the Mover at full, Green 80%, Blue 100%, Pan 300° and Tilt 100°. Its options show Playback Button. Set it to Fader.
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 100], ["Green", 80], ["Blue", 100], ["Pan", 300], ["Tilt", 100]], LIGHT_BLUE_FULL, "Cue stack 1");
  await setFader(page, ENGINE, debug, "Cue stack 1");

  // Record Cue stack 2: the Strobe at Blue 100%. Set it to Fader.
  await recordCue(page, ENGINE, debug, "Strobe", [["Blue", 100]], STROBE_FULL, "Cue stack 2");
  await setFader(page, ENGINE, debug, "Cue stack 2");

  // Record Cue stack 3: the Mover at 20%, Red 100%, Green 60%, Pan 100° and Tilt 50°. Its control stays a button.
  await recordCue(page, ENGINE, debug, "Mover", [["Intensity", 20], ["Red", 100], ["Green", 60], ["Pan", 100], ["Tilt", 50]], ORANGE_LOW, "Cue stack 3");
  const button = await optionsOf(page, "Cue stack 3");
  await expectPlayback(button, "Button");
  await toggle(optionsButton(page), false);

  // DIMMERLESS-HTP: record Cue stack 4: the Strobe at the intensity 50% with Red 100%. Its options show the priority level Normal. Set it to Fader.
  await recordCue(page, ENGINE, debug, "Strobe", [["Intensity", 50], ["Red", 100]], STROBE_RED, "Cue stack 4");
  const red = await optionsOf(page, "Cue stack 4");
  await expectNormal(red);
  await toggle(optionsButton(page), false);
  await setFader(page, ENGINE, debug, "Cue stack 4");

  // Record Cue stack 5: the Strobe at full intensity with Blue 100%. Its options show the priority level Normal. Its control stays a button.
  await recordCue(page, ENGINE, debug, "Strobe", [["Intensity", 100], ["Blue", 100]], STROBE_FULL, "Cue stack 5");
  const blue = await optionsOf(page, "Cue stack 5");
  await expectPlayback(blue, "Button");
  await expectNormal(blue);
  await toggle(optionsButton(page), false);

  // Move the fader of Cue stack 1 and of Cue stack 2 from rest, then the fader of Cue stack 1 over Cue stack 3. Then the fader of Cue stack 4 from rest, and over Cue stack 5.
  await plays(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

  // Move the fader of Cue stack 1 above 0% while Cue stack 3, which started later, runs.
  await moves(page, { engine: ENGINE, clock, recording }, debug, check);

  // The press on a fader with Cue stack options on, or with Move on, selects its cell: the value of the fader stays readable.
  await readsSelected(page, ENGINE, debug);

  // The show file that holds Cue stack 3 holds each change before it, also the faders of Cue stack 1 and Cue stack 2. The show file that holds Cue stack 5 also holds the fader of Cue stack 4.
  await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 3"')).toBe(true);
  await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 5"')).toBe(true);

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

  // The grid shows the faders of Cue stack 1, Cue stack 2 and Cue stack 4 at 0%, with no button, and the buttons of Cue stack 3 and Cue stack 5 from the show file.
  await useLayout(page, "Show");
  for (const name of ["Cue stack 1", "Cue stack 2", "Cue stack 4"]) {
    await expect(faderOf(page, name)).toHaveAttribute("aria-valuenow", "0");
    await expect(buttonOf(page, name)).toHaveCount(0);
  }
  await expect(buttonOf(page, "Cue stack 3")).toHaveAttribute("aria-pressed", "false");
  await expect(buttonOf(page, "Cue stack 5")).toHaveAttribute("aria-pressed", "false");
  const kept = await optionsOf(page, "Cue stack 3");
  await expectPlayback(kept, "Button");
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);

  // Each play and each move gives the same frames again.
  await plays(page, again, debugAgain, device.name, check);
  await moves(page, again, debugAgain, check);

  // Cue stack 1 with a Fade out of 2 s: the stop of the fader, a move from 0% during the Fade out, and two steps in one turn of the page.
  await fadesOut(page, again, debugAgain, device.name, check);

  // The fader of Cue stack 2 with Cue timing in its cell of 1 by 1: its name, its value, Go and Back show in full, and Go keeps the level of the fader.
  await goesOnFader(page, again.engine, debugAgain);

  // DIMMERLESS-HTP: the dimmer curve Square law at the Strobe applies after the fader of Cue stack 4.
  await curved(page, again.engine, debugAgain);
});
