import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, query, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, frameAfter, timeOf, type Checked, type Recording } from "../checks";
import { expectPlace, playing, showStagePage2, showTab } from "../cue-stacks";
import type { Frame } from "../frames";
import { openTempo, tempoControlsOf, useLayout } from "../layout";
import { afterEngine, afterFile, loadedAgain, settled } from "../settled";

const OUTPUT = 1;
/** The output sends 60 frames each second: the time between 2 frames, in milliseconds. */
const PERIOD = 1000 / 60;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };

/** The fade channels of the Mover: its two dimmers, Spot at 1/6 and Wash at 1/14, and the colour of the Wash at 1/16 to 1/19. */
const FADES = ["Spot: Dimmer", "Wash: Dimmer", "Red", "Green", "Blue", "White"] as const;
type FadeChannel = (typeof FADES)[number];
type Values = Record<FadeChannel, number>;

/** The fade channels of the Mover at rest: the value below at the start of Cue stack 1. The colour wheel at rest is 0. */
const BELOW: Values = { "Spot: Dimmer": 0, "Wash: Dimmer": 0, Red: 0, Green: 0, Blue: 0, White: 0 };

/**
 * A cue of Cue stack 1 on the Mover: the faders of the programmer, the output of the cue, the values of the fade channels and of the colour wheel,
 * and the Fade in and the Hold that the operator types in the group of the cue in the options, with the times in milliseconds.
 * The colour of a cue sets red, green and blue together (A 15). The colour wheel of the Spot goes to the nearest colour (A 20).
 */
type Cue = { faders: Array<[string, number]>; lit: Lit; values: Values; wheel: number; fadeIn: string; fadeMs: number; hold: string; holdMs: number };

/**
 * Cue stack 1 with chase timing: 3 cues, each with its own Fade in and Hold. One loop takes 4.5 s: Cue 1 from 0 s, Cue 2 from 1 s, Cue 3 from 2.5 s, and Cue 1 again from 4.5 s.
 * The Fade in and the Hold of each cue are not the same as those of the cue before it, so the test sees when the cue stack uses the times of another cue.
 */
const CUES: Cue[] = [
  // Cue 1: the Mover at full with Red 100% and Green 60%: 255 at the dimmers and at 1/16, 153 at 1/17. The nearest colour of the wheel is Orange: 36 at 1/8.
  {
    faders: [["Intensity", 100], ["Red", 100], ["Green", 60]],
    lit: { "1/6": 255, "1/8": 36, "1/14": 255, "1/16": 255, "1/17": 153, "1/21": 5 },
    values: { "Spot: Dimmer": 255, "Wash: Dimmer": 255, Red: 255, Green: 153, Blue: 0, White: 0 },
    wheel: 36,
    fadeIn: "0.5",
    fadeMs: 500,
    hold: "0.5",
    holdMs: 500,
  },
  // Cue 2: the Mover at 50% with Green 80% and Blue 100%: 128 at the dimmers, 204 at 1/17 and 255 at 1/18. The nearest colour of the wheel is Light blue: 108 at 1/8.
  {
    faders: [["Intensity", 50], ["Green", 80], ["Blue", 100]],
    lit: { "1/6": 128, "1/8": 108, "1/14": 128, "1/17": 204, "1/18": 255, "1/21": 5 },
    values: { "Spot: Dimmer": 128, "Wash: Dimmer": 128, Red: 0, Green: 204, Blue: 255, White: 0 },
    wheel: 108,
    fadeIn: "1",
    fadeMs: 1000,
    hold: "0.5",
    holdMs: 500,
  },
  // Cue 3: the Mover at full with Green 100%: 255 at the dimmers and at 1/17. The nearest colour of the wheel is Green: 54 at 1/8.
  {
    faders: [["Intensity", 100], ["Green", 100]],
    lit: { "1/6": 255, "1/8": 54, "1/14": 255, "1/17": 255, "1/21": 5 },
    values: { "Spot: Dimmer": 255, "Wash: Dimmer": 255, Red: 0, Green: 255, Blue: 0, White: 0 },
    wheel: 54,
    fadeIn: "0.5",
    fadeMs: 500,
    hold: "1.5",
    holdMs: 1500,
  },
];

/** The time of one run of Cue stack 1 alone: one loop of 4.5 s, then Cue 1 and the start of Cue 2 again. */
const RUN_MS = 6000;

/** The time of one run of Cue stack 1 in the order Ping-pong: Cue 1, Cue 2, Cue 3, Cue 2 and Cue 1 in 7 s, then Cue 2 again. */
const PING_PONG_MS = 8000;
/** The time of one run of Cue stack 1 in the order Random: 12 s, that is 6 to 12 cues. */
const RANDOM_MS = 12000;
/** In the order One time, Cue stack 1 plays Cue 1, Cue 2 and Cue 3 in 4.5 s and then stops. The run is 6 s. */
const ONE_TIME_MS = 6000;
const ONE_ROUND_MS = 4500;

/** The orders of a cue stack with chase timing in its options (Q19, A 52). */
const ORDERS = ["Loop", "One time", "Ping-pong", "Random"] as const;
type Order = (typeof ORDERS)[number];

/** The choices of the setting "Speed" in the options of a cue stack (Q30, A 132), with the factor of each: at Half the Fade in and the Hold of each cue take twice as long, at Double half as long. */
const SPEEDS = { Half: 0.5, Normal: 1, Double: 2 } as const;
type Speed = keyof typeof SPEEDS;

/** The settings "Speed" and "Time unit" in the options of a cue stack, with the choices of each. With Beats, the numbers of the Fade in and the Hold of each cue are beats of the desk (CHASE-BEATS). */
const CHOICES = { Speed: Object.keys(SPEEDS), "Time unit": ["Seconds", "Beats"] };
type Choice = keyof typeof CHOICES;

/** The tempos that the operator types for CHASE-BEATS, in beats a minute: the second is 2 times the first. At 90 a beat has 40 frames, at 180 it has 20 frames. */
const SLOW = 90;
const FAST = 180;
/** The time of `beats` beats at the tempo `bpm`, in milliseconds. */
const msOf = (beats: number, bpm: number) => (beats * 60_000) / bpm;
/** The factor of the times of the cues at the tempo `bpm`: with Beats, the Fade in 0.5 takes 0.5 beat, that is 0.5 s at 60 beats a minute. */
const paceOf = (bpm: number) => bpm / 60;

/** The tempo after a small move of the pitch of the DJ, from SLOW. */
const PITCHED = 93;
/**
 * A cue that refers to Cue stack 1 starts it with Cue 1. The operator types PITCHED in the Hold of Cue 2 of its third loop, and SLOW in the Hold of Cue 3, and the run ends in Cue 2 of the fourth loop:
 * the places in Cue stack 1, in seconds or in beats.
 */
const THIRD_LOOP = 9;
const [PITCH_AT, BACK_AT, REFERS_END] = [THIRD_LOOP + 2.25, THIRD_LOOP + 3.5, THIRD_LOOP + 6.25];
/** The Hold of the cue that refers to Cue stack 1: longer than the run, in seconds and in beats. */
const LONG_HOLD = "40";

/** A tempo in beats a minute, and the engine time from which it counts. */
type TempoFrom = { at: number; bpm: number };

/** The cue of each step in the order Loop (A 50): Cue 1, Cue 2, Cue 3, then Cue 1 again. The value is the index in CUES. */
const LOOP = (step: number) => step % CUES.length;
/** The cue of each step in the order Ping-pong (A 52): Cue 1, Cue 2, Cue 3, Cue 2, then Cue 1 again. The first and the last cue play once at each turn. */
const PING_PONG = (step: number) => [0, 1, 2, 1][step % 4];

/** The colour wheel of the Spot of the Mover is at 1/8: index 7 of the channels of a frame of universe 1. Its dimmer is at 1/6. */
const WHEEL_AT = 7;
const DIMMER_AT = 5;

/** The Fade out of Cue stack 1 for the stop in Beats: the text in the field "Fade out", in seconds also with the Time unit Beats, and the time in milliseconds. */
const FADE_OUT = "1";
const FADE_OUT_MS = 1000;

/** A new cue has the Fade in 0 s (A 39) and the Hold 1 s (A 49). */
const NEW_CUE = { fadeIn: "0", hold: "1" };

/**
 * Cue stack 2: the Mover at 20% with Blue 100%: 51 at the dimmers and 255 at 1/18. The nearest colour of the wheel is Blue: 72 at 1/8.
 * It starts after Cue stack 1, on the same level Normal: it is the latest, so its colour has control (LTP), and the dimmers have the higher intensity of Cue stack 1 (HTP).
 */
const BLUE_LOW: Lit = { "1/6": 51, "1/8": 72, "1/14": 51, "1/18": 255, "1/21": 5 };
const BLUE_COLOUR: Array<[string, number]> = [["Red", 0], ["Green", 0], ["Blue", 255], ["White", 0], ["Color wheel", 72]];
/** Cue stack 1 runs this time before Cue stack 2 starts: it is in the Hold of Cue 1. */
const BEFORE_SECOND_MS = 700;
/**
 * Cue stack 1 and Cue stack 2 run together this time: Cue stack 1 goes to Cue 2, Cue 3 and Cue 1 again, and then it is in the Hold of Cue 1, from 5 s to 5.5 s.
 * Each press on a layout button costs the engine 2 frames, so the time ends in the middle of that Hold, with room for the steps after it.
 */
const TOGETHER_MS = 4300;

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

/** The setting of Cue stack 1 in the show file `file`: the `field` of its line in `list`. The file has no line for the first value of a setting (Loop, Normal, Seconds): then it is `none`. */
function stackSetting(file: string, list: "chase_orders" | "speeds" | "time_units", field: "order" | "speed" | "unit", none: string): string {
  const show = JSON.parse(readFileSync(file, "utf8"));
  const { look } = show.looks.find(({ name }: { name: string }) => name === "Cue stack 1");
  return (show[list] ?? []).find((line: { look: number }) => line.look === look)?.[field] ?? none;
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

/** The button of `fixture` in the programmer. */
const fixtureOf = (page: Page, fixture: string) =>
  page.getByRole("region", { name: "Programmer" }).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });

/** In the programmer, presses the button of the Mover and moves each fader of `faders` to its percent. The programmer has control: the output sends `lit`. */
async function program(page: Page, engine: string, debug: Locator, faders: Array<[string, number]>, lit: Lit) {
  const programmer = page.getByRole("region", { name: "Programmer" });
  await useLayout(page, "Programmer");
  await toggle(fixtureOf(page, "Mover"), true);
  for (const [fader, percent] of faders) await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit);
}

/**
 * Sets the faders of the programmer and presses Record in the programmer: the new cue stack `name` starts with one cue, the programmer releases the values,
 * and the output does not change (M12). Its Fade out is 0 s: its button then stops it, and the output is at rest at once.
 */
async function recordStack(page: Page, engine: string, debug: Locator, faders: Array<[string, number]>, lit: Lit, name: string) {
  await program(page, engine, debug, faders, lit);
  await useLayout(page, "Programmer");
  await page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: "Record", exact: true }).click();
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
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
  return options;
}

/** The group of each cue in the options of a cue stack: "Cue 1", "Cue 2" and more (A 49). */
const cuesIn = (options: Locator) => options.getByRole("group", { name: /^Cue \d+$/ });

/** The group of Cue `n` in the options of a cue stack. */
const cueIn = (options: Locator, n: number) => options.getByRole("group", { name: `Cue ${n}`, exact: true });

/** Checks the groups of the cues in the options of a cue stack: one group for each item of `times`, in the order Cue 1, Cue 2 and more, each with its Fade in and its Hold. */
async function expectCues(options: Locator, times: Array<{ fadeIn: string; hold: string }>) {
  await expect(cuesIn(options)).toHaveCount(times.length);
  for (const [at, { fadeIn, hold }] of times.entries()) {
    await expect(cuesIn(options).nth(at)).toHaveAccessibleName(`Cue ${at + 1}`);
    await expect(cueIn(options, at + 1).getByLabel("Fade in", { exact: true })).toHaveValue(fadeIn);
    await expect(cueIn(options, at + 1).getByLabel("Hold", { exact: true })).toHaveValue(hold);
  }
}

/** Types `text` in the field `label` of the group of Cue `n` and presses Enter. The field keeps the time. */
async function setTime(options: Locator, n: number, label: "Fade in" | "Hold", text: string) {
  const field = cueIn(options, n).getByLabel(label, { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue(text);
}

/** Types `text` in the field "Fade out" of the options of Cue stack 1 and presses Enter. The field keeps the time. */
async function setFadeOut(page: Page, text: string) {
  const field = (await optionsOf(page, "Cue stack 1")).getByLabel("Fade out", { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue(text);
  await toggle(optionsButton(page), false);
}

/**
 * Sets the faders of the programmer for Cue `n` of Cue stack 1, opens the options of Cue stack 1 and presses Record there (A 49).
 * Cue stack 1 gets Cue `n` after its last cue, with the Fade in 0 s and the Hold 1 s. The programmer releases the values and the selection clears.
 * Cue stack 1 does not start, and the desk makes no new cue stack: the output is at rest.
 */
async function recordInto(page: Page, engine: string, debug: Locator, n: number) {
  const cue = CUES[n - 1];
  await program(page, engine, debug, cue.faders, cue.lit);
  const options = await optionsOf(page, "Cue stack 1");
  const before = CUES.slice(0, n - 1).map(() => NEW_CUE);
  await expectCues(options, before);
  await options.getByRole("button", { name: "Record", exact: true }).click();
  await expectCues(options, [...before, NEW_CUE]);
  await useLayout(page, "Programmer");
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
  await useLayout(page, "Show");
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expect(buttonOf(page, "Cue stack 2")).toHaveCount(0);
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

/**
 * The checks of each frame of Cue stack 1 from the frame of its start `start` to `end` (A 50): the cue `cueOf(step)` at each step, by default Cue 1, Cue 2, Cue 3, then Cue 1 again, in a loop.
 * Each cue starts when the Hold of the cue before it ends. In the Fade in of the cue, each fade channel of `channels` goes in a straight line from the value
 * of the cue before it to the value of the cue. Cue 1 at the start comes from the value below. Then the channel has the value of the cue until the next cue starts.
 * When `wheel` is true, the colour wheel jumps to the value of the cue at the start of each cue (M20). The frame of the start of Cue stack 1 has the value of Cue 1.
 * The engine time of a frame is not exactly at the start of a cue, so the check of the colour wheel skips the one frame that is less than half a frame from the start of each later cue.
 * `after` gives the time after the start for each time of the cues: the setting "Speed" (Q30), and with the Time unit Beats the tempo, make the Fade in and the Hold of each cue longer or shorter (CHASE-BEATS).
 */
function chaseChecks(recording: Recording, start: number, end: number, channels: readonly FadeChannel[], wheel: boolean, cueOf: (step: number) => number = LOOP, after: (ms: number) => number = (ms) => ms): Checked[] {
  const checks: Checked[] = [];
  let below = BELOW;
  for (let from = 0, step = 0; start + after(from) < end; step += 1) {
    const cue = CUES[cueOf(step)];
    const at = start + after(from);
    const faded = start + after(from + cue.fadeMs);
    const next = start + after(from + cue.fadeMs + cue.holdMs);
    for (const channel of channels) {
      checks.push(expectFade(recording, { fixture: "Mover", channel, from: at, to: faded, start: below[channel], end: cue.values[channel], tolerance: { frames: 0, value: 1 } }));
      if (faded < end) checks.push(expectValue(recording, { fixture: "Mover", channel, from: faded, to: Math.min(next, end), value: cue.values[channel] }));
    }
    if (wheel) checks.push(expectValue(recording, { fixture: "Mover", channel: "Color wheel", from: step === 0 ? at : at + PERIOD / 2, to: Math.min(next - PERIOD / 2, end), value: cue.wheel }));
    below = cue.values;
    from += cue.fadeMs + cue.holdMs;
  }
  return checks;
}

/**
 * The time after the start for each time of the cues, for `chaseChecks`, with the Time unit Beats: 1000 of the times of the cues is 1 beat. The tempo `now` counts from the start,
 * and each tempo of `later` counts from its own time on. So a new tempo changes only how fast the beats go, and the cue goes on from the same place.
 */
function inBeats(now: TempoFrom, ...later: TempoFrom[]): (ms: number) => number {
  return (ms) => {
    const [next, ...rest] = later;
    const time = ms / paceOf(now.bpm);
    if (next === undefined || now.at + time <= next.at) return time;
    const passed = next.at - now.at;
    return passed + inBeats(next, ...rest)(ms - passed * paceOf(now.bpm));
  };
}

type Desk = { engine: string; clock: Clock; recording: Recorder };

/** Moves the engine time on to `time`. It does nothing when the engine time is later. */
async function toTime(clock: Clock, time: number) {
  const now = await clock.now();
  if (time > now) await clock.advance(Math.ceil(time - now));
}

/**
 * Types `bpm` in the field Tempo of Execute and presses Enter. The controls of the tempo show. It gives the tempo with the engine time directly before the press on Enter:
 * the tempo counts from the time at which the page sends it, and the frame of the press comes after it.
 */
async function typeTempo(page: Page, { engine, clock }: Desk, bpm: number): Promise<TempoFrom> {
  await useLayout(page, "Show");
  const field = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
  await field.fill(String(bpm));
  const at = await clock.now();
  await field.press("Enter");
  await afterEngine(async () => (await query(engine)).state.clock.bpm).toBe(bpm);
  return { at, bpm };
}

/** Starts the cue stack `name`, Cue stack 1 if not given, alone with its button, runs `meanwhile` and advances `ms`: the frames, the time before the press, the frame of the start and the end. */
async function startFor(page: Page, { engine, clock, recording }: Desk, device: string, ms: number, meanwhile = async () => {}, name = "Cue stack 1") {
  await useLayout(page, "Show");
  await clock.advance(await framePeriod(engine));
  const before = await clock.now();
  await toggle(buttonOf(page, name), true);
  await meanwhile();
  await clock.advance(ms);
  const end = await clock.now();
  const frames = recording.read();
  return { frames, before, start: changeOf(frames.frames, device, before), end };
}

/**
 * Starts Cue stack 1 alone with its button and advances 6 s: Cue 1, Cue 2, Cue 3, Cue 1 again, and the start of Cue 2 again.
 * The test checks each frame at the fake DDP device `device`. Then its button stops it: its Fade out is 0 s, so the output is at rest at once.
 * With the factor `speed` of the setting "Speed", and of the tempo with the Time unit Beats, the same cues take that many times less time, so the run is that many times shorter.
 * It gives the time after the start of each change of the colour wheel.
 */
async function runs(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void, speed = 1, meanwhile?: () => Promise<void>): Promise<number[]> {
  const { engine } = desk;
  const button = buttonOf(page, "Cue stack 1");
  const { frames, before, start, end } = await startFor(page, desk, device, RUN_MS / speed, meanwhile);
  for (const checked of chaseChecks(frames, start, end, FADES, true, LOOP, (ms) => ms / speed)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await expect(button).toHaveAttribute("aria-pressed", "true");

  await toggle(button, false);
  await expectOutput(engine, debug, REST);
  const own = frames.frames.filter((frame) => frame.device === device && timeOf(frame) >= start && timeOf(frame) <= end);
  return own.filter((frame, at) => at > 0 && frame.channels[WHEEL_AT] !== own[at - 1].channels[WHEEL_AT]).map((frame) => timeOf(frame) - start);
}

/**
 * CHASE-BEATS: starts Cue stack 1 alone at the tempo SLOW, with the Time unit Beats. In the Hold of Cue 1 the operator types FAST, and in the Hold of Cue 2 the operator types SLOW again.
 * Each cue goes on from the same place at the new tempo: the test checks each frame until Cue 1 comes again. Then the button stops Cue stack 1, and the output is at rest at once.
 */
async function runsThroughTempos(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const { engine, clock } = desk;
  const typed: TempoFrom[] = [];
  const { frames, before, start, end } = await startFor(page, desk, device, msOf(3, SLOW), async () => {
    await toTime(clock, (await clock.now()) + msOf(0.75, SLOW));
    typed.push(await typeTempo(page, desk, FAST));
    await toTime(clock, typed[0].at + msOf(1.5, FAST));
    typed.push(await typeTempo(page, desk, SLOW));
  });
  for (const checked of chaseChecks(frames, start, end, FADES, true, LOOP, inBeats({ at: start, bpm: SLOW }, ...typed))) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await toggle(buttonOf(page, "Cue stack 1"), false);
  await expectOutput(engine, debug, REST);
}

/**
 * CHASE-BEATS: starts Cue stack 1 alone at the tempo SLOW, with the Time unit Beats and the Fade out of 1 s. In the middle of the Fade in of Cue 2 the operator types FAST: the Spot dimmer goes on
 * from its value, faster, on a line with one bend and no jump. In the Hold of Cue 2 the operator presses the button, and types SLOW in the Fade out: the Fade out takes its seconds from the values of Cue 2,
 * and no new cue starts.
 */
async function fadesThroughTempos(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const { engine, clock } = desk;
  let faster: TempoFrom = { at: 0, bpm: FAST };
  let stop = 0;
  const { frames, start } = await startFor(page, desk, device, FADE_OUT_MS, async () => {
    await toTime(clock, (await clock.now()) + msOf(1.5, SLOW));
    faster = await typeTempo(page, desk, FAST);
    await toTime(clock, faster.at + msOf(0.75, FAST));
    stop = await clock.now();
    await toggle(buttonOf(page, "Cue stack 1"), false);
    await typeTempo(page, desk, SLOW);
  });

  const after = inBeats({ at: start, bpm: SLOW }, faster);
  const [from, to] = [CUES[0].fadeMs + CUES[0].holdMs, CUES[0].fadeMs + CUES[0].holdMs + CUES[1].fadeMs].map((ms) => start + after(ms));
  const [first, last] = [CUES[0], CUES[1]].map((cue) => cue.values["Spot: Dimmer"]);
  const line = (t: number) => (t <= faster.at ? first + ((last - first) * (t - from)) / msOf(1, SLOW) : last + ((first - last) * (to - t)) / msOf(1, FAST));
  const fade = frames.frames.filter((frame) => frame.device === device && timeOf(frame) >= from && timeOf(frame) <= to);
  expect(fade.filter((frame) => timeOf(frame) > faster.at).length, "the output sent frames of the Fade in after the new tempo").toBeGreaterThan(0);
  expect(
    fade.map((frame) => ({ t: timeOf(frame), got: frame.channels[DIMMER_AT], want: line(timeOf(frame)) })).filter(({ got, want }) => Math.abs(got - want) > 1),
    "each frame of the Fade in of Cue 2 has the value of its line in beats, and the new tempo makes no jump",
  ).toEqual([]);

  const stopped = frameAfter(frames.frames, device, stop);
  for (const channel of FADES) check(expectFade(frames, { fixture: "Mover", channel, from: stopped, to: stopped + FADE_OUT_MS, start: CUES[1].values[channel], end: BELOW[channel], tolerance: { frames: 0, value: 1 } }));
  check(expectValue(frames, { fixture: "Mover", channel: "Color wheel", from: stopped, to: stopped + FADE_OUT_MS, value: 0 }));
  await expectOutput(engine, debug, REST);
}

/**
 * CHASE-BEATS: starts Cue stack 2 alone at the tempo SLOW. It has Chase timing: its Cue 1 has the Hold 1, and its Cue 2 refers to Cue stack 1, which counts in `unit`. Cue stack 2 has the other Time unit.
 * In 2 cues of Cue stack 1 the operator types a tempo that is near. Cue stack 1 goes on from the same place: with Beats at the new tempo, with Seconds as before. Then the button stops Cue stack 2, and the output is at rest at once.
 */
async function refersThroughTempos(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void, unit: "Seconds" | "Beats") {
  const { engine, clock } = desk;
  const [held, one] = unit === "Beats" ? [1000, msOf(1, SLOW)] : [msOf(1, SLOW), 1000];
  const typed: TempoFrom[] = [];
  const { frames, before, start, end } = await startFor(page, desk, device, Math.ceil((REFERS_END - BACK_AT) * one), async () => {
    const second = (await clock.now()) + held;
    await toTime(clock, second + PITCH_AT * one);
    typed.push(await typeTempo(page, desk, PITCHED));
    await toTime(clock, second + BACK_AT * one);
    typed.push(await typeTempo(page, desk, SLOW));
  }, "Cue stack 2");
  const second = start + held;
  const after = unit === "Beats" ? inBeats({ at: second, bpm: SLOW }, ...typed) : (ms: number) => ms;
  for (const checked of chaseChecks(frames, second, end, [], true, LOOP, after)) check(checked);
  const [from, to] = [2.5, 3].map((place) => second + after((THIRD_LOOP + place) * 1000));
  check(expectFade(frames, { fixture: "Mover", channel: "Spot: Dimmer", from, to, start: CUES[1].values["Spot: Dimmer"], end: CUES[2].values["Spot: Dimmer"], tolerance: { frames: 0, value: 1 } }));
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await toggle(buttonOf(page, "Cue stack 2"), false);
  await expectOutput(engine, debug, REST);
}

/** In the options `options` of a cue stack, selects the Timing `timing`. */
async function setTiming(options: Locator, timing: "Chase timing" | "Cue timing") {
  const radio = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: timing, exact: true });
  await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
}

/**
 * CHASE-BEATS: starts Cue stack `n`, which has Cue timing and is on column `n`, row 1 of Execute, with its button. After `wait` the operator presses Go in its cell: Cue 2 is active. It advances `ms` and gives
 * the frames, the frame of Go and the end. Then the button stops the cue stack, and the output is at rest at once.
 */
async function goIn(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, n: number, wait: number, ms: number) {
  await useLayout(page, "Show");
  await toggle(buttonOf(page, `Cue stack ${n}`), true);
  await clock.advance(wait);
  const before = await clock.now();
  const cell = page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell", { name: `Column ${n}, row 1`, exact: true });
  await cell.getByRole("button", { name: "Go", exact: true }).click();
  await expect(cell.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 2");
  await clock.advance(ms);
  const end = await clock.now();
  const frames = recording.read();
  await toggle(buttonOf(page, `Cue stack ${n}`), false);
  await expectOutput(engine, debug, REST);
  return { frames, go: frameAfter(frames.frames, device, before), end };
}

/**
 * Starts Cue stack 1 alone and shows Stage and Page 2. Then the page fails: the next picture of the engine throws an error in the status line, which is in no view. Nobody presses a button.
 * The page loads again by itself and shows Stage and Page 2 again, and Running has Cue stack 1. Then the operator leaves the page, and no page is there while the chase plays. A new page has Cue stack 1 in Running (STAY-LIVE-REPAIR).
 * The device got each frame of the chase, from the start on. Then Stop in Running stops Cue stack 1: the output is at rest at once.
 */
async function runsWhilePageFails(page: Page, { engine, clock, recording }: Desk, device: { name: string; address: string }, check: (checked: Checked) => void) {
  await showStagePage2(page);
  await showTab(page, "Page 1");
  await clock.advance(await framePeriod(engine));
  const before = await clock.now();
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await showTab(page, "Page 2");

  const status = page.getByTestId("status");
  await status.evaluate((line) => {
    line.setAttribute = () => {
      throw new Error("the status line fails");
    };
  });
  // The command changes no value. The engine runs 1 frame for it and sends the next picture.
  await loadedAgain(page, () => send(engine, { ReleaseChannel: { channel: { universe: 8, address: 512 } } }));
  await expect(status).toHaveText("connected");
  await settled(page);
  await expectPlace(page, "Stage", "Page 2");
  await expect(playing(page)).toHaveCount(1);
  await expect(playing(page)).toContainText("Cue stack 1");

  const desk = page.url();
  await page.goto("about:blank");
  await clock.advance(RUN_MS);
  await page.goto(desk);
  await expect(status).toHaveText("connected");
  await expectPlace(page, "Show", "Page 1");
  await expect(playing(page)).toHaveCount(1);
  await expect(playing(page)).toContainText("Cue stack 1");

  await clock.advance(RUN_MS);
  const end = await clock.now();
  const frames = recording.read();
  for (const checked of chaseChecks(frames, changeOf(frames.frames, device.name, before), end, FADES, true)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));

  await playing(page).getByRole("button", { name: "Stop", exact: true }).click();
  await expect(playing(page)).toHaveCount(0);
  await showTab(page, "Page 1");
  // Debug closed with the page.
  await expectOutput(engine, await debugOf(page, device.address), REST);
}

/** Checks the setting "Order" in the options of a cue stack: 4 options, and only `order` is selected. */
async function expectOrder(options: Locator, order: Order) {
  const choice = options.getByRole("radiogroup", { name: "Order", exact: true });
  await expect(choice.getByRole("radio")).toHaveCount(ORDERS.length);
  for (const each of ORDERS) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === order));
}

/** In the options of Cue stack 1, changes the Order from `from` to `to`. The cues keep their times, and Cue stack 1 does not start: the output is at rest. */
async function setOrder(page: Page, engine: string, debug: Locator, from: Order, to: Order) {
  const options = await optionsOf(page, "Cue stack 1");
  await expectOrder(options, from);
  await options.getByRole("radiogroup", { name: "Order", exact: true }).getByRole("radio", { name: to, exact: true }).click();
  await expectOrder(options, to);
  await expectCues(options, CUES);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
}

/** Checks the setting `name` in the options of a cue stack: each of its choices, and only `picked` is selected. A setting that is not there fails the test at once. */
async function expectChoice(options: Locator, name: Choice, picked: string) {
  await expect(options.getByRole("radiogroup", { name: "Order", exact: true })).toHaveCount(1);
  const choice = options.getByRole("radiogroup", { name, exact: true });
  expect(await choice.count(), `the options of a cue stack have the setting ${name}`).toBe(1);
  await expect(choice.getByRole("radio")).toHaveCount(CHOICES[name].length);
  for (const each of CHOICES[name]) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === picked));
}

/** In the options of the cue stack `stack`, Cue stack 1 if not given, changes the setting `name` from `from` to `to`. The cues keep the times `times` that the operator typed, and the cue stack does not start: the output is at rest. */
async function setChoice(page: Page, engine: string, debug: Locator, name: Choice, from: string, to: string, stack = "Cue stack 1", times: Parameters<typeof expectCues>[1] = CUES) {
  const options = await optionsOf(page, stack);
  await expectChoice(options, name, from);
  await options.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { name: to, exact: true }).click();
  await expectChoice(options, name, to);
  await expectCues(options, times);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, stack)).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
}

/**
 * The cue of each step of Cue stack 1 from the frame of its start `start` to `end`: the cue with the colour wheel of the first frame after the start of the step.
 * The next step starts after the Fade in and the Hold of that cue. The value is the index in CUES.
 */
function stepsOf(frames: Frame[], device: string, start: number, end: number): number[] {
  const own = frames.filter((frame) => frame.device === device);
  const steps: number[] = [];
  for (let at = start; at < end; ) {
    const wheel = own.find((frame) => timeOf(frame) > at + PERIOD / 2)?.channels[WHEEL_AT];
    const cue = CUES.findIndex((each) => each.wheel === wheel);
    if (cue < 0) throw new Error(`At ${at} ms no cue starts: the colour wheel is ${wheel}.`);
    steps.push(cue);
    at += CUES[cue].fadeMs + CUES[cue].holdMs;
  }
  return steps;
}

/**
 * Starts Cue stack 1 alone in the order Ping-pong and advances 8 s: Cue 1, Cue 2, Cue 3, Cue 2, Cue 1, and Cue 2 again.
 * Each cue fades from the cue before it with its own Fade in, and stays for its own Hold. Then its button stops it, and the output is at rest at once.
 */
async function runsPingPong(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const button = buttonOf(page, "Cue stack 1");
  const { frames, before, start, end } = await startFor(page, desk, device, PING_PONG_MS);
  for (const checked of chaseChecks(frames, start, end, FADES, true, PING_PONG)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await toggle(button, false);
  await expectOutput(desk.engine, debug, REST);
}

/**
 * Starts Cue stack 1 alone in the order Random and advances 12 s. It starts with Cue 1 (A 50). Each next cue is a cue that is not the cue before it (A 52),
 * the steps go to each of the 3 cues, and the steps are not those of Loop or Ping-pong. Each cue fades from the cue before it with its own Fade in, and stays for its own Hold.
 * Then its button stops it, and the output is at rest at once.
 */
async function runsRandom(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const button = buttonOf(page, "Cue stack 1");
  const { frames, before, start, end } = await startFor(page, desk, device, RANDOM_MS);
  const last = end - PERIOD;
  const steps = stepsOf(frames.frames, device, start, last);
  expect(steps[0]).toBe(0);
  for (let step = 1; step < steps.length; step += 1) expect(steps[step], `step ${step + 1} of ${JSON.stringify(steps)}`).not.toBe(steps[step - 1]);
  expect(new Set(steps).size).toBe(CUES.length);
  expect(steps).not.toEqual(steps.map((_, step) => LOOP(step)));
  expect(steps).not.toEqual(steps.map((_, step) => PING_PONG(step)));
  for (const checked of chaseChecks(frames, start, last, FADES, true, (step) => steps[step])) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await toggle(button, false);
  await expectOutput(desk.engine, debug, REST);
}

/**
 * Starts Cue stack 1 alone in the order One time and advances 6 s. It plays Cue 1, Cue 2 and Cue 3 once, as in a loop. After the Hold of Cue 3, at 4.5 s,
 * it stops with its Fade out of 0 s (A 52): the fade channels and the colour wheel are at rest at once. The check skips the frame of the stop (A 40).
 * The button shows Cue stack 1 stopped, and the output is at rest. With the factor `speed` the same cues take that many times less time, as in `runs`.
 */
async function runsOneTime(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void, speed = 1) {
  const { frames, before, start, end } = await startFor(page, desk, device, ONE_TIME_MS / speed);
  const stop = start + ONE_ROUND_MS / speed;
  for (const checked of chaseChecks(frames, start, stop - PERIOD / 2, FADES, true, LOOP, (ms) => ms / speed)) check(checked);
  for (const channel of FADES) check(expectValue(frames, { fixture: "Mover", channel, from: stop + PERIOD * 1.5, to: end, value: BELOW[channel] }));
  check(expectValue(frames, { fixture: "Mover", channel: "Color wheel", from: stop + PERIOD * 1.5, to: end, value: 0 }));
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(desk.engine, debug, REST);
}

// CHASE-CUES (Q19, M3): a cue stack is a list of one or more cues with a timing setting (M3). Chase timing runs from cue to cue on time, with a fade time
// and a hold time for each cue (Q19). The operator records Cue stack 1 on the Mover with Record in the programmer, as in CUE-RECORD: it has Cue 1.
// The operator then sets the programmer for Cue 2 and Cue 3, and records each of them into Cue stack 1 with Record in its options: the options show Cue 1, Cue 2
// and Cue 3, and the desk makes no new cue stack. In the group of each cue the operator types its own Fade in and Hold. When Cue stack 1 starts, Cue 1 fades
// in from the value below, holds, and then each cue fades from the cue before it to its values, holds, and the next cue starts. After Cue 3, Cue 1 starts again.
// The colour wheel jumps at the start of each cue (M20). The test reads each frame of a fake DDP device in virtual time, and the debug mode of the output.
// M17: a new cue in chase timing does not make the cue stack the latest. Cue stack 2 on the Mover starts after Cue stack 1 on the same level, so its colour has control (LTP).
// Cue stack 1 goes to Cue 2, Cue 3 and Cue 1 again, and the colour and the colour wheel of Cue stack 2 stay in each frame. The dimmers follow the cues of Cue stack 1,
// the higher intensity (HTP). When Cue stack 2 stops, its Fade out is 0 s: the output goes to the cue of Cue stack 1 at once (M20).
// M3: the show file keeps each cue: the desk opens the show file again, the options show each cue with its Fade in and Hold, and Cue stack 1 gives the same frames again.
// The decisions for a missing decision, in DECISIONS.md:
// (A 49) The options of a cue stack have one group for each cue after "Rows", as the cue list of the Cue Stack window of MagicQ. The groups have the names
// "Cue 1", "Cue 2" and more. Each group has the field "Fade in" (A 39) and then the field "Hold", in seconds: type a time, then press Enter or leave the field.
// The button "Record" after the last cue stores the values of the programmer as a new cue after the last cue, as RECORD in the Cue Stack window of MagicQ.
// Then the programmer releases its values and the selection clears, as after Record in the programmer (M12), and the cue stack does not start or stop.
// A new cue has the Fade in 0 s and the Hold 1 s, so a new chase goes to the next cue each second and not at each frame.
// (A 50) A cue stack with chase timing starts with Cue 1, and its fade channels start from the value below (A 39). Each cue fades in its Fade in time, stays
// for its Hold time, and then the next cue starts. After the last cue, Cue 1 starts again. In the Fade in of each later cue, each fade channel goes in a straight
// line from the value of the cue before it. Wheels, shutter and macro channels jump at the start of each cue (M20). Thus a cue stack with one cue keeps its values.
// CHASE-ORDER (Q19, M3): chase timing has the order Loop, One time, Ping-pong or Random. The options of Cue stack 1 show the setting "Order", first Loop.
// The operator sets Ping-pong, then Random, then One time, and starts Cue stack 1 alone each time. The test reads each frame. The show file keeps One time:
// after the reopen the options show One time and Cue stack 1 plays the same frames. Then the operator sets Loop again, and Cue stack 1 runs in a loop as before.
// (A 52) The options of a cue stack have the setting "Order": Loop, One time, Ping-pong or Random, as the chase direction and Run once in MagicQ and the
// run order of a QLC+ chaser. A new cue stack has Loop (A 50). One time plays Cue 1 to the last cue once, and after the Hold of the last cue the cue stack stops
// with its Fade out, as a QLC+ chaser with Single Shot. Ping-pong plays Cue 1 to the last cue and then back to Cue 1, again and again. The first and the last cue
// play once at each turn. Random starts with Cue 1 (A 50), and then each next cue is a random cue that is not the cue before it. Each cue keeps its own Fade in and Hold.
// STACK-SPEED (Q30): the options of a cue stack have the setting "Speed": Half, Normal or Double, first Normal. At Half the Fade in and the Hold of each cue take twice as long,
// at Double half as long, and the colour wheel jumps at the start of each cue, as before. The fields of the cues keep the times that the operator typed. The operator presses the button of
// Cue stack 1 and the test reads each frame. The show file keeps the Speed: the desk opens a copy in a new engine, the options show the Speed, and the same button plays the same frames.
// The test starts with no speed in the press: only the show file can give it. It checks the Fade in and the Hold of the chase. An FX in a cue comes with FX-ITEM, which checks the Speed for FX.
// (A 132) The setting "Speed" is a group of 3 buttons in the options of a cue stack, as "Order" (A 52): the group has the name "Speed" and the buttons Half, Normal and Double.
// CHASE-BEATS (Q17): the options of a cue stack have the setting "Time unit": Seconds or Beats, first Seconds. With Beats, the numbers of the Fade in and the Hold of each cue are beats of the desk, and the fields
// keep the typed numbers. With Seconds a new tempo changes nothing. With Beats the chase of 3 cues runs at 180 and at 90 beats a minute: the beats between 2 changes of the colour wheel are equal, and each frame is on
// its place in beats. The operator types a new tempo in the Hold of a cue, in the middle of a Fade in and in the Fade out: the cue goes on from its place at the new tempo, and no value jumps. The Fade out stays in seconds.
// Each Speed and the Order One time work on Beats too. The show file keeps the Time unit: the desk opens a copy in a new engine, and the same button plays the same frames. A cue stack in Seconds with a cue that
// refers to Cue stack 1 plays its cues in beats, also with Chase timing: a small change of the tempo does not move the place in Cue stack 1. With Cue timing the Fade in after Go counts beats. `beat-input.spec.ts` checks the tempo and the beats of VirtualDJ, Tap and Audio.
test("record Cue 2 and Cue 3 into Cue stack 1 with Record in its options, and type a Fade in and a Hold for each cue: Cue stack 1 runs from cue to cue on time in a loop, each fade channel of the Mover goes in a straight line from the cue before to the next cue in its Fade in and stays there for its Hold, and the colour wheel jumps at the start of each cue; a cue stack that started later keeps its colour at each new cue of Cue stack 1; the show file keeps each cue with its times; set the Order in the options of Cue stack 1 to Ping-pong, Random or One time: Ping-pong goes from Cue 1 to Cue 3 and back, Random goes to a random cue that is not the cue before it, One time plays each cue once and then stops, and the show file keeps the Order; set the Speed in the options of Cue stack 1 to Double, Half or Normal: the Fade in and the Hold of each cue take half as long at Double, twice as long at Half and the same at Normal, the fields of the cues keep the typed times, and the show file keeps the Speed, so after the desk opens it the button of Cue stack 1 plays the same frames; the page fails while Cue stack 1 plays: it loads again by itself with the same layout and page of Execute, and each frame of the chase is there; set the Time unit in the options of Cue stack 1 to Beats: the Fade in and the Hold of each cue count beats of the desk at each tempo, also when the operator types a new tempo in a Hold or in a fade, no value jumps, the Speed, the Order One time, Go and a cue that refers to Cue stack 1 work with it, and the show file keeps it", { tag: ["@CHASE-CUES", "@CHASE-ORDER", "@STACK-SPEED", "@STAY-LIVE", "@PAGE-RETURN", "@DESK-STATUS", "@STAY-LIVE-REPAIR", "@TEMPO-LIVE", "@CHASE-BEATS"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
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

  // Record Cue stack 1 with Record in the programmer: the values of Cue 1. Its options show one cue, Cue 1, with the Fade in 0 s and the Hold 1 s.
  await recordStack(page, ENGINE, debug, CUES[0].faders, CUES[0].lit, "Cue stack 1");
  const first = await optionsOf(page, "Cue stack 1");
  await expectCues(first, [NEW_CUE]);
  await toggle(optionsButton(page), false);

  // Record Cue 2 and Cue 3 into Cue stack 1 with Record in its options.
  await recordInto(page, ENGINE, debug, 2);
  await recordInto(page, ENGINE, debug, 3);

  // In the options of Cue stack 1, type the Fade in and the Hold of each cue and press Enter. Cue stack 1 does not start: the output is at rest.
  const options = await optionsOf(page, "Cue stack 1");
  for (const [at, { fadeIn, hold }] of CUES.entries()) {
    await setTime(options, at + 1, "Fade in", fadeIn);
    await setTime(options, at + 1, "Hold", hold);
  }
  await expectCues(options, CUES);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Start Cue stack 1 alone: each frame of one loop and more.
  await runs(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

  // Record Cue stack 2 with Record in the programmer: the Mover at 20% with Blue 100%. It is a new cue stack with one cue.
  await recordStack(page, ENGINE, debug, [["Intensity", 20], ["Blue", 100]], BLUE_LOW, "Cue stack 2");
  const second = await optionsOf(page, "Cue stack 2");
  await expectCues(second, [NEW_CUE]);
  await toggle(optionsButton(page), false);
  await expectOutput(ENGINE, debug, REST);

  // M17: start Cue stack 1, and 0.7 s later, in the Hold of Cue 1, start Cue stack 2. Cue stack 2 is the latest: its colour and colour wheel have control.
  await clock.advance(await framePeriod(ENGINE));
  const before = await clock.now();
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await clock.advance(BEFORE_SECOND_MS);
  await expectOutput(ENGINE, debug, CUES[0].lit);
  const ahead = await clock.now();
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(ENGINE, debug, { ...BLUE_LOW, "1/6": 255, "1/14": 255 });

  // Cue stack 1 goes to Cue 2, to Cue 3 and to Cue 1 again. No new cue makes it the latest: each frame keeps the colour and the colour wheel of Cue stack 2.
  // The dimmers have the higher intensity of the two cue stacks, which is the intensity of each cue of Cue stack 1.
  await clock.advance(TOGETHER_MS);
  const end = await clock.now();
  const frames = recording.read();
  const start = changeOf(frames.frames, device.name, before);
  const later = changeOf(frames.frames, device.name, ahead);
  for (const checked of chaseChecks(frames, start, end, ["Spot: Dimmer", "Wash: Dimmer"], false)) check(checked);
  for (const [channel, value] of BLUE_COLOUR) check(expectValue(frames, { fixture: "Mover", channel, from: later, to: end, value }));
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));

  // Stop Cue stack 2 in the Hold of Cue 1 of Cue stack 1. Its Fade out is 0 s: the output has the values of Cue 1 at once. Stop Cue stack 1: the output is at rest.
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 2"), false);
  await expectOutput(ENGINE, debug, CUES[0].lit);
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), false);
  await expectOutput(ENGINE, debug, REST);

  // The show file that holds Cue stack 2 holds each change before it, also each cue of Cue stack 1 with its Fade in and its Hold.
  await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 2"')).toBe(true);

  // PAGE-RETURN: Cue stack 1 plays while the page fails and loads again.
  await runsWhilePageFails(page, { engine: ENGINE, clock, recording }, device, check);

  // CHASE-ORDER: the options of Cue stack 1 show the Order Loop. Set Ping-pong and start Cue stack 1 alone: Cue 1, Cue 2, Cue 3, Cue 2, Cue 1 and Cue 2 again.
  await setOrder(page, ENGINE, debug, "Loop", "Ping-pong");
  await runsPingPong(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

  // Set Random and start Cue stack 1 alone: Cue 1, then each next cue is a random cue that is not the cue before it.
  await setOrder(page, ENGINE, debug, "Ping-pong", "Random");
  await runsRandom(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

  // Set One time. The show file then changes: it keeps the Order. Start Cue stack 1 alone: Cue 1, Cue 2 and Cue 3 once, then it stops by itself.
  await setOrder(page, ENGINE, debug, "Random", "One time");
  await afterFile(show, () => stackSetting(show, "chase_orders", "order", "Loop")).toBe("OneTime");
  await runsOneTime(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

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

  // The options of Cue stack 1 show Cue 1, Cue 2 and Cue 3 with their Fade in and Hold, and the Order One time, from the show file. Cue stack 2 has one cue with the times of a new cue.
  const kept = await optionsOf(page, "Cue stack 1");
  await expectCues(kept, CUES);
  await expectOrder(kept, "One time");
  await toggle(optionsButton(page), false);
  const keptSecond = await optionsOf(page, "Cue stack 2");
  await expectCues(keptSecond, [NEW_CUE]);
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);

  // Start Cue stack 1 alone again in the order One time: each frame is the same as before, and it stops by itself.
  await runsOneTime(page, again, debugAgain, device.name, check);

  // Set the Order Loop again and start Cue stack 1 alone: each frame is the same as the first loop.
  await setOrder(page, again.engine, debugAgain, "One time", "Loop");
  await runs(page, again, debugAgain, device.name, check);

  // STACK-SPEED: the options show the Speed Normal at first. Set Double, Half and Normal, one after the other. For each Speed: set it in the options (the cues keep their typed times, and the output is at rest),
  // wait until the show file has it, and start Cue stack 1 alone: the same cues take the Fade in and the Hold that the Speed gives. Then the desk opens a copy of the show file in a new engine:
  // the options show the Speed and the same typed times, and the button of Cue stack 1 gives the same frames again, with no Speed in the press.
  let current: { desk: Desk; debug: Locator; file: string } = { desk: again, debug: debugAgain, file: copy };
  /** The desk opens a copy of the show file in a new engine, with the name `name`. The output is at rest, and the options of Cue stack 1 show each choice of `kept` and the same typed times. */
  const openAgain = async (name: string, kept: Partial<Record<Choice, string>>) => {
    const file = testInfo.outputPath(name);
    copyFileSync(current.file, file);
    const next = await reopen(file);
    await page.goto(`/?engine=ws://${next.engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugNext = await debugOf(page, device.address);
    await expectOutput(next.engine, debugNext, REST);
    await next.clock.advance(await framePeriod(next.engine));
    await next.recording.mark();

    const shown = await optionsOf(page, "Cue stack 1");
    for (const [choice, picked] of Object.entries(kept)) await expectChoice(shown, choice as Choice, picked);
    await expectCues(shown, CUES);
    await toggle(optionsButton(page), false);
    await expectOutput(next.engine, debugNext, REST);
    current = { desk: next, debug: debugNext, file };
  };
  let was: Speed = "Normal";
  for (const speed of ["Double", "Half", "Normal"] as const) {
    await setChoice(page, current.desk.engine, current.debug, "Speed", was, speed);
    await afterFile(current.file, () => stackSetting(current.file, "speeds", "speed", "Normal")).toBe(speed);
    await runs(page, current.desk, current.debug, device.name, check, SPEEDS[speed]);
    await openAgain(`speed-${speed}.bossylights`, { Speed: speed });
    await runs(page, current.desk, current.debug, device.name, check, SPEEDS[speed]);
    was = speed;
  }

  // CHASE-BEATS: the options show the Time unit Seconds, and a show file with only Seconds says nothing about it. The operator types a new tempo in the Hold of Cue 1: with Seconds each frame is the same as at the tempo before.
  const inSeconds = await optionsOf(page, "Cue stack 1");
  await expectChoice(inSeconds, "Time unit", "Seconds");
  await toggle(optionsButton(page), false);
  expect(readFileSync(current.file, "utf8"), "a show file with only Seconds has no Time unit").not.toContain("time_units");
  await openTempo(page);
  await runs(page, current.desk, current.debug, device.name, check, 1, async () => {
    await toTime(current.desk.clock, (await current.desk.clock.now()) + BEFORE_SECOND_MS);
    await typeTempo(page, current.desk, FAST);
  });

  // Select Beats. The cues keep the typed numbers, and the show file has the Time unit. The field Hold refuses a text that is no number of beats, and it keeps its number.
  await setChoice(page, current.desk.engine, current.debug, "Time unit", "Seconds", "Beats");
  await afterFile(current.file, () => stackSetting(current.file, "time_units", "unit", "Seconds")).toBe("Beats");
  const refusing = await optionsOf(page, "Cue stack 1");
  const hold = cueIn(refusing, 1).getByLabel("Hold", { exact: true });
  await hold.fill("half");
  await hold.press("Enter");
  await expect(cueIn(refusing, 1)).toContainText("Type a number of beats, for example 0.5");
  // The reason is part of the label of the field while it shows, so the test presses Escape on the keyboard: the field has the focus.
  await page.keyboard.press("Escape");
  await expectCues(refusing, CUES);
  await toggle(optionsButton(page), false);

  // The same cues at 180 and at 90 beats a minute: each frame is on its place in beats, and the beats between 2 changes of the colour wheel are equal. A frame can come up to 1 frame after the change, at each tempo.
  const beatsOf: number[][] = [];
  for (const bpm of [FAST, SLOW]) {
    await typeTempo(page, current.desk, bpm);
    beatsOf.push((await runs(page, current.desk, current.debug, device.name, check, paceOf(bpm))).map((ms) => ms / msOf(1, bpm)));
  }
  const [fast, slow] = beatsOf;
  expect(fast.length, "the colour wheel changes the same number of times in the same beats at each tempo").toBe(slow.length);
  for (const [at, beats] of fast.entries()) expect(Math.abs(beats - slow[at]), `the change ${at + 1} of the colour wheel comes after the same beats at each tempo: ${fast} and ${slow}`).toBeLessThanOrEqual(PERIOD / msOf(1, FAST) + PERIOD / msOf(1, SLOW));

  // The operator types a new tempo in the Hold of 2 cues, then in the middle of a Fade in, and then in the Fade out, which takes its seconds.
  await runsThroughTempos(page, current.desk, current.debug, device.name, check);
  await setFadeOut(page, FADE_OUT);
  await fadesThroughTempos(page, current.desk, current.debug, device.name, check);
  await setFadeOut(page, "0");

  // The Speed Double makes the beats half as long, and Half makes them twice as long. The desk opens a copy of the show file in a new engine: it keeps Beats, Double, the typed numbers and the tempo, and the same button gives the same frames.
  await setChoice(page, current.desk.engine, current.debug, "Speed", "Normal", "Double");
  await afterFile(current.file, () => stackSetting(current.file, "speeds", "speed", "Normal")).toBe("Double");
  await runs(page, current.desk, current.debug, device.name, check, paceOf(SLOW) * SPEEDS.Double);
  await openAgain("beats.bossylights", { "Time unit": "Beats", Speed: "Double" });
  await useLayout(page, "Show");
  await openTempo(page);
  await expect(tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true })).toHaveValue(String(SLOW));
  await runs(page, current.desk, current.debug, device.name, check, paceOf(SLOW) * SPEEDS.Double);
  await setChoice(page, current.desk.engine, current.debug, "Speed", "Double", "Half");
  await runs(page, current.desk, current.debug, device.name, check, paceOf(SLOW) * SPEEDS.Half);
  await setChoice(page, current.desk.engine, current.debug, "Speed", "Half", "Normal");

  // In the order One time, Cue stack 1 stops by itself after the beats of its 3 cues.
  await setOrder(page, current.desk.engine, current.debug, "Loop", "One time");
  await runsOneTime(page, current.desk, current.debug, device.name, check, paceOf(SLOW));
  await setOrder(page, current.desk.engine, current.debug, "One time", "Loop");

  // Cue stack 2 has the Time unit Seconds. Set Cue timing in its options and pick Cue stack 1 in "Refer to cue stack": Cue 2 refers to Cue stack 1. After Go, Cue stack 1 plays its cues in beats, from the frame of Go on.
  const refers = await optionsOf(page, "Cue stack 2");
  await expectChoice(refers, "Time unit", "Seconds");
  await setTiming(refers, "Cue timing");
  await refers.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
  await refers.getByRole("option", { name: "Cue stack 1", exact: true }).click();
  await expect(cueIn(refers, 2)).toContainText("Cue stack 1");
  await toggle(optionsButton(page), false);
  const inner = await goIn(page, current.desk, current.debug, device.name, 2, msOf(0.75, SLOW), msOf(3, SLOW));
  for (const checked of chaseChecks(inner.frames, inner.go, inner.end, [], true, LOOP, (ms) => ms / paceOf(SLOW))) check(checked);
  check(expectFade(inner.frames, { fixture: "Mover", channel: "Spot: Dimmer", from: inner.go + msOf(1, SLOW), to: inner.go + msOf(2, SLOW), start: CUES[0].values["Spot: Dimmer"], end: CUES[1].values["Spot: Dimmer"], tolerance: { frames: 0, value: 1 } }));

  // Set Chase timing for Cue stack 2 and a long Hold for its Cue 2: it goes to Cue 2 by itself. A small change of the tempo, as a DJ makes it with the pitch, does not move the place in Cue stack 1. Then the same with the 2 Time units exchanged.
  const refersOnTime = await optionsOf(page, "Cue stack 2");
  await setTiming(refersOnTime, "Chase timing");
  await setTime(refersOnTime, 2, "Hold", LONG_HOLD);
  await toggle(optionsButton(page), false);
  await refersThroughTempos(page, current.desk, current.debug, device.name, check, "Beats");
  const long = [NEW_CUE, { ...NEW_CUE, hold: LONG_HOLD }];
  await setChoice(page, current.desk.engine, current.debug, "Time unit", "Beats", "Seconds");
  await setChoice(page, current.desk.engine, current.debug, "Time unit", "Seconds", "Beats", "Cue stack 2", long);
  await refersThroughTempos(page, current.desk, current.debug, device.name, check, "Seconds");
  await setChoice(page, current.desk.engine, current.debug, "Time unit", "Seconds", "Beats");

  // Set Cue timing for Cue stack 1. After Go, Cue 2 fades in from Cue 1 in 1 beat, and then it stays.
  await setTiming(await optionsOf(page, "Cue stack 1"), "Cue timing");
  await toggle(optionsButton(page), false);
  const stepped = await goIn(page, current.desk, current.debug, device.name, 1, msOf(0.75, SLOW), msOf(1.5, SLOW));
  const faded = stepped.go + msOf(1, SLOW);
  for (const channel of FADES) {
    check(expectFade(stepped.frames, { fixture: "Mover", channel, from: stepped.go, to: faded, start: CUES[0].values[channel], end: CUES[1].values[channel], tolerance: { frames: 0, value: 1 } }));
    check(expectValue(stepped.frames, { fixture: "Mover", channel, from: faded, to: stepped.end, value: CUES[1].values[channel] }));
  }
  check(expectValue(stepped.frames, { fixture: "Mover", channel: "Color wheel", from: stepped.go, to: stepped.end, value: CUES[1].wheel }));
});
