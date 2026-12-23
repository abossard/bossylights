import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, query, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, frameAfter, timeOf, type Checked, type Recording } from "../checks";
import { expectPlace, playing, showStagePage2, showTab } from "../cue-stacks";
import type { Frame } from "../frames";
import { cellOf, openTempo, putControl, tempoControlsOf, toolsOf, useLayout } from "../layout";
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

/** STACK-EDIT: the note of each cue of CUES. The tests know a cue by it when the cue has a new number. */
const NOTES = ["Intro", "Verse", "Chorus"];
/** Cue stack 1 plays on for this time after the last edit of a test, in milliseconds of the times of the cues. */
const AFTER_EDIT_MS = 4200;
/** Each fade channel of the Mover, and its index in the channels of a frame of universe 1. */
const PLACES: Array<[FadeChannel, number]> = [["Spot: Dimmer", 5], ["Wash: Dimmer", 13], ["Red", 15], ["Green", 16], ["Blue", 17], ["White", 18]];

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

/** Checks the groups of the cues in the options of a cue stack: one group for each item of `times`, in the order Cue 1, Cue 2 and more, each with its Fade in, its Hold and the note `note` if given. */
async function expectCues(options: Locator, times: Array<{ fadeIn: string; hold: string; note?: string }>) {
  await expect(cuesIn(options)).toHaveCount(times.length);
  for (const [at, { fadeIn, hold, note }] of times.entries()) {
    await expect(cuesIn(options).nth(at)).toHaveAccessibleName(`Cue ${at + 1}`);
    await expect(cueIn(options, at + 1).getByLabel("Fade in", { exact: true })).toHaveValue(fadeIn);
    await expect(cueIn(options, at + 1).getByLabel("Hold", { exact: true })).toHaveValue(hold);
    if (note !== undefined) await expect(cueIn(options, at + 1).getByLabel("Note", { exact: true })).toHaveValue(note);
  }
}

/** Types `text` in the field `label` of the group of Cue `n` and presses Enter. The field keeps the text. */
async function setTime(options: Locator, n: number, label: "Fade in" | "Hold" | "Note", text: string) {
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
 * `bends` are the times of the cues at which a new Speed comes: in a Fade in, the line of each fade channel has a bend there (CELL-SPEED).
 */
function chaseChecks(recording: Recording, start: number, end: number, channels: readonly FadeChannel[], wheel: boolean, cueOf: (step: number) => number = LOOP, after: (ms: number) => number = (ms) => ms, bends: number[] = []): Checked[] {
  const checks: Checked[] = [];
  let below = BELOW;
  for (let from = 0, step = 0; start + after(from) < end; step += 1) {
    const cue = CUES[cueOf(step)];
    const at = start + after(from);
    const faded = start + after(from + cue.fadeMs);
    const next = start + after(from + cue.fadeMs + cue.holdMs);
    const bend = bends.find((ms) => ms > from && ms < from + cue.fadeMs);
    for (const channel of channels) {
      const [first, last] = [below[channel], cue.values[channel]];
      const bent = bend === undefined ? undefined : { at: start + after(bend), value: first + ((last - first) * (bend - from)) / cue.fadeMs };
      checks.push(expectFade(recording, { fixture: "Mover", channel, from: at, to: faded, start: first, end: last, bend: bent, tolerance: { frames: 0, value: 1 } }));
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
 * `cueOf` gives the cue of each step, as in `chaseChecks`. It gives the time after the start of each change of the colour wheel.
 */
async function runs(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void, speed = 1, meanwhile?: () => Promise<void>, cueOf = LOOP): Promise<number[]> {
  const { engine } = desk;
  const button = buttonOf(page, "Cue stack 1");
  const { frames, before, start, end } = await startFor(page, desk, device, RUN_MS / speed, meanwhile);
  for (const checked of chaseChecks(frames, start, end, FADES, true, cueOf, (ms) => ms / speed)) check(checked);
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

/** CELL-SPEED: the free cells of Execute that take the speed of a cue stack. */
type WithSpeedCell = "Cue stack 1" | "Cue stack 3" | "Cue stack 4";
const SPEED_CELLS: Record<WithSpeedCell, [column: number, row: number]> = { "Cue stack 1": [1, 2], "Cue stack 3": [3, 2], "Cue stack 4": [4, 2] };
const speedCellOf = (page: Page, stack: WithSpeedCell = "Cue stack 1") => cellOf(page, ...SPEED_CELLS[stack]).getByRole("group", { name: `Speed of ${stack}`, exact: true });

/** CELL-SPEED: the cell shows the name of the cue stack `stack` and the buttons Half, Normal and Double in full, and only `speed` is lit. */
async function expectSpeedCell(page: Page, speed: Speed, stack: WithSpeedCell = "Cue stack 1") {
  await useLayout(page, "Show");
  await expect(speedCellOf(page, stack)).toContainText(stack);
  await expect(speedCellOf(page, stack).getByRole("button")).toHaveCount(CHOICES.Speed.length);
  for (const each of CHOICES.Speed) {
    const button = speedCellOf(page, stack).getByRole("button", { name: each, exact: true });
    await expect(button).toHaveAttribute("aria-pressed", String(each === speed));
    await expect(button).toBeInViewport({ ratio: 0.9 });
  }
}

/** The presses in the speed cell while the cue stack runs: Double in the Hold of Cue 1, Normal in the middle of the Fade in of Cue 2, and Half in the Hold of Cue 3. `place` is the place in Cue stack 1, in seconds or beats. */
const SPEED_PRESSES: Array<{ speed: Speed; place: number }> = [{ speed: "Double", place: 0.75 }, { speed: "Normal", place: 1.5 }, { speed: "Half", place: 3.5 }];

/**
 * CELL-SPEED: starts the cue stack `stack` alone, with the Speed Normal, and does SPEED_PRESSES in the speed cell of Cue stack 1. Each press lights its button at once, and it counts from the frame after it:
 * the cue goes on from its place at the new Speed, as with a new tempo, so no value jumps: the line of the Fade in of Cue 2 has one bend at the press on Normal, and at Half each next cue takes 2 times the time. The test checks each frame until Cue 2 comes again.
 * One second or beat of the cues takes the time of 1 beat at `bpm`. Cue stack 2 plays Cue stack 1 after its own Cue 1, which takes `heldMs`: the test checks the colour wheel then. At the end the output is at rest.
 */
async function runsThroughSpeeds(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void, { bpm = 60, stack = "Cue stack 1", heldMs = 0 } = {}) {
  const { engine, clock } = desk;
  const pressed: Array<{ at: number; speed: Speed }> = [];
  const { frames, before, start, end } = await startFor(page, desk, device, Math.ceil(msOf(6 - SPEED_PRESSES.at(-1)!.place, bpm) / SPEEDS.Half), async () => {
    let from = { at: (await clock.now()) + heldMs, place: 0, speed: "Normal" as Speed };
    for (const { speed, place } of SPEED_PRESSES) {
      await toTime(clock, from.at + msOf(place - from.place, bpm) / SPEEDS[from.speed]);
      from = { at: await clock.now(), place, speed };
      pressed.push(from);
      await speedCellOf(page).getByRole("button", { name: speed, exact: true }).click();
      await expectSpeedCell(page, speed);
    }
  }, stack);
  const first = start + heldMs;
  const later = pressed.map(({ at, speed }) => ({ at: frameAfter(frames.frames, device, at), bpm: bpm * SPEEDS[speed] }));
  const tempos = [{ at: first, bpm }, ...later];
  let place = 0;
  const bends = later.map(({ at }, n) => (place += (at - tempos[n].at) * paceOf(tempos[n].bpm)));
  for (const checked of chaseChecks(frames, first, end, heldMs > 0 ? [] : FADES, true, LOOP, inBeats({ at: first, bpm }, ...later), bends)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await toggle(buttonOf(page, stack), false);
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

/** STACK-EDIT: the times of a cue with the Fade in 0 and the Hold 0: no next cue starts by itself. */
const NO_TIMES = { fadeIn: "0", fadeMs: 0, hold: "0", holdMs: Infinity };
type OwnTimes = Partial<typeof NO_TIMES>;

/** STACK-EDIT: the times and the notes of the cues `cues`, the indexes in CUES, or RECORDED for a new cue. With `own`, each cue has these times. */
const notedCues = (cues: number[], own: OwnTimes = {}) => cues.map((cue) => ({ ...(CUES[cue] ?? NEW_CUE), ...own, note: NOTES[cue] }));

/** The note of each cue of Cue stack 1 in the show file `file`, from Cue 1 on. */
const notesIn = (file: string): string[] =>
  JSON.parse(readFileSync(file, "utf8")).looks.filter(({ name }: { name: string }) => name === "Cue stack 1").map(({ cue }: { cue: { note?: string } }) => cue.note);

/** The button `name` in the group of Cue `n` in the options of a cue stack. */
const cueButton = (options: Locator, n: number, name: string) => cueIn(options, n).getByRole("button", { name, exact: true });

/**
 * STACK-EDIT: the options of Cue stack 1 have the cues `cues` in this order, the indexes in CUES, and each cue keeps its Fade in, its Hold and its Note.
 * Each cue has Remove. The first cue has no Earlier, and the last cue has no Later.
 */
async function expectEdited(options: Locator, cues: number[], own?: OwnTimes) {
  await expectCues(options, notedCues(cues, own));
  for (const at of cues.keys()) {
    await expect(cueButton(options, at + 1, "Earlier")).toHaveCount(at > 0 ? 1 : 0);
    await expect(cueButton(options, at + 1, "Later")).toHaveCount(at < cues.length - 1 ? 1 : 0);
    await expect(cueButton(options, at + 1, "Remove")).toHaveCount(1);
  }
}

/** CUE-ORDER: presses `label` in the group of Cue `n`. The cue moves by one place: the options then have the cues `cues`. */
async function moveCue(options: Locator, n: number, label: "Earlier" | "Later", cues: number[], own?: OwnTimes) {
  await cueButton(options, n, label).click();
  await expectEdited(options, cues, own);
}

/** CUE-REMOVE: presses Remove in the group of Cue `n`: the button asks for the second press. */
async function askRemove(options: Locator, n: number) {
  await cueButton(options, n, "Remove").click();
  const again = cueButton(options, n, `Press again to remove Cue ${n}`);
  await expect(again).toHaveCount(1);
  return again;
}

/** CUE-REMOVE: removes Cue `n` with 2 presses: the options then have the cues `cues`. It gives the engine time directly before the second press. */
async function removeCue(clock: Clock, options: Locator, n: number, cues: number[], own?: OwnTimes) {
  const again = await askRemove(options, n);
  const pressed = await clock.now();
  await again.click();
  await expectEdited(options, cues, own);
  return pressed;
}

/**
 * STACK-EDIT: what the Mover shows in a test of the edits: the cues of CUES, and after them the light from RECORDED to FADED. RECORDED: a new cue that has only the Strobe, so the Mover has no light.
 * REFERRED: Cue 1 of Cue stack 2 (BLUE_LOW). STOPPED: Cue stack 1 stopped by itself after its last cue. FADED: the Fade out after Stop.
 */
const [RECORDED, REFERRED, STOPPED, FADED] = [3, 4, 5, 6];
const SHOWN: Array<Pick<Cue, "values" | "wheel" | "fadeMs" | "holdMs">> = [
  ...CUES,
  { values: BELOW, wheel: 0, fadeMs: 0, holdMs: 1000 },
  { values: { ...BELOW, "Spot: Dimmer": 51, "Wash: Dimmer": 51, Blue: 255 }, wheel: 72, fadeMs: 0, holdMs: 1000 },
  { values: BELOW, wheel: 0, fadeMs: 0, holdMs: Infinity },
  { values: BELOW, wheel: 0, fadeMs: FADE_OUT_MS, holdMs: Infinity },
];

/**
 * STACK-EDIT: a cue that plays: its index in SHOWN. With `pressed`, a press starts it, and this is the engine time directly before the press. Without it, it starts when the Hold of the cue before it ends.
 * `fadeMs` and `holdMs` are its Fade in and its Hold when they are not those of SHOWN. With `below` it fades in from the value below, as Cue 1 at the start of a cue stack.
 */
type Played = { cue: number; pressed?: number; fadeMs?: number; holdMs?: number; below?: true };

/**
 * STACK-EDIT: checks each frame of the Mover from `start` to `end`: the cues `played`, one after the other. Each cue goes in its Fade in, in a straight line, from the light to its values, and stays there until the next cue
 * starts, also when that is in the middle of its Fade in. The light at a press is the light of the last frame before it (A 55). The colour wheel jumps at the start of each cue, and so does each channel
 * of a cue with the Fade in 0: the check of a jump skips a frame that is less than half a frame from it, as in `chaseChecks`, and the frame of a stop, as in `runsOneTime`.
 * With the factor `speed` the times of the cues are that many times shorter, as in `runs`.
 */
function expectPlayed(frames: Frame[], device: string, played: Played[], start: number, end: number, speed: number) {
  const starts: Array<{ cue: (typeof SHOWN)[number]; at: number; from: number; below?: true }> = [];
  for (const { cue, pressed, below, ...own } of played) {
    const last = starts.at(-1);
    const at = pressed !== undefined ? frameAfter(frames, device, pressed) : last ? last.at + (last.cue.fadeMs + last.cue.holdMs) / speed : start;
    const from = pressed !== undefined ? Math.max(...frames.filter((frame) => frame.device === device && timeOf(frame) < at).map(timeOf)) : at;
    starts.push({ cue: { ...SHOWN[cue], ...own }, at, from, below });
  }
  expect(starts.at(-1)!.at, "each cue starts in the time of the test").toBeLessThan(end);

  const light = (t: number, step: number, channel: FadeChannel): number => {
    if (step < 0) return BELOW[channel];
    const { cue, at, from, below } = starts[step];
    if (t >= at + cue.fadeMs / speed) return cue.values[channel];
    const first = below ? BELOW[channel] : light(from, step - 1, channel);
    return first + ((cue.values[channel] - first) * Math.max(0, t - at)) / (cue.fadeMs / speed);
  };
  const own = frames.filter((frame) => frame.device === device && timeOf(frame) >= start && timeOf(frame) <= end);
  const wrong = own.flatMap((frame) => {
    const t = timeOf(frame);
    const step = starts.filter(({ at }) => at <= t).length - 1;
    const near = starts.filter(({ at, cue }) => Math.abs(t - at) < PERIOD / 2 || (cue.holdMs === Infinity && cue.fadeMs === 0 && t >= at && t < at + PERIOD * 1.5));
    const values = near.some(({ cue }) => cue.fadeMs === 0) ? [] : PLACES.map(([channel, place]) => ({ t, channel: channel as string, got: frame.channels[place], want: light(t, step, channel) }));
    if (near.length === 0) values.push({ t, channel: "Color wheel", got: frame.channels[WHEEL_AT], want: starts[step].cue.wheel });
    return values.filter(({ channel, got, want }) => Math.abs(got - want) > (channel === "Color wheel" ? 0 : 1));
  });
  expect(wrong.slice(0, 5), `the first values that are wrong, of ${wrong.length}: each frame has the light of ${played.map(({ cue }) => NOTES[cue] ?? cue).join(", ")}`).toEqual([]);
}

/**
 * CELL-SPEED: Cue stack 3 with Chase timing, in beats: its Cue 1 has the light REFERRED, and each later cue refers to a cue stack of NESTED. Cue 2 of Cue stack 2 refers to Cue stack 1, and the one cue of Cue stack 4 has the light REFERRED.
 */
const NESTED = ["Cue stack 2", "Cue stack 4", "Cue stack 1"];
const NESTED_CUES = [NEW_CUE, { ...NEW_CUE, hold: "4" }, NEW_CUE, NEW_CUE];

/**
 * CELL-SPEED: starts Cue stack 3 alone at the tempo SLOW. In its Cue 2, 3 cue stacks show, and the operator presses Half for Cue stack 3 and then for Cue stack 1: no press moves the place of another cue stack, so the light of Cue stack 1 goes on
 * from its place, and the rest of each Hold takes 2 times the time. In Cue 3 the operator presses Half for Cue stack 4: Cue stack 1 and Cue stack 2 do not show then, but Cue stack 3 shows and keeps its place, so its Cue 4 and then its Cue 1 come on time.
 * The test checks each frame until then.
 */
async function nestedThroughSpeeds(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const { engine, clock } = desk;
  const pressed: number[] = [];
  const { frames, before, start, end } = await startFor(page, desk, device, msOf(4.5, SLOW), async () => {
    const from = await clock.now();
    for (const [stack, place] of [["Cue stack 3", 2.75], ["Cue stack 1", 4.25], ["Cue stack 4", 8]] as const) {
      await toTime(clock, from + msOf(place, SLOW));
      pressed.push(await clock.now());
      await speedCellOf(page, stack).getByRole("button", { name: "Half", exact: true }).click();
      await expectSpeedCell(page, "Half", stack);
    }
  }, "Cue stack 3");
  // The places after the start, in the times of the cues: 1000 is 1 beat. At the Speed Normal, Cue 2 of Cue stack 3 ends at 5000 and Cue 2 of Cue stack 1 ends at 4500.
  const halfAt = (place: number, end: number) => place + (end - place) * 2;
  const [outer, inner] = pressed.map((at) => (frameAfter(frames.frames, device, at) - start) * paceOf(SLOW));
  const [third, chorus] = [halfAt(outer, 5000), halfAt(inner, 4500)];
  const played: Played[] = [
    { cue: REFERRED, holdMs: 2000 },
    { cue: 0, below: true },
    { cue: 1, holdMs: chorus - 4000 },
    { cue: 2, fadeMs: 1000, holdMs: third - chorus - 1000 },
    { cue: REFERRED, holdMs: 2000 },
    { cue: 0, below: true, fadeMs: 1000, holdMs: 1000 },
    { cue: REFERRED, holdMs: 2000 },
  ];
  expectPlayed(frames.frames, device, played, start, end, paceOf(SLOW));
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await toggle(buttonOf(page, "Cue stack 3"), false);
  await expectOutput(engine, debug, REST);
}

/**
 * STACK-EDIT: starts Cue stack 3 alone again after `nestedThroughSpeeds`, so Cue stack 1 and Cue stack 3 have the Speed Half. In its Cue 2, 3 cue stacks show, one inside the other. Cue 1 of Cue stack 3 and Cue 1 of Cue stack 2
 * move with Later: each cue stack plays the cue that it played, at its new place. Then the operator changes the inner one, Cue stack 1: a new cue with Record, Later in a Fade in, Earlier and Remove in a Hold.
 * No press moves the place of a cue stack, and the light stays. Then the cue that shows goes: only then the next cue, the new one, starts, and Cue stack 3 goes to its next cue on time.
 */
async function nestedThroughEdits(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const { engine, clock } = desk;
  await useLayout(page, "Programmer");
  await toggle(fixtureOf(page, "Strobe"), true);
  await faderTo(page.getByRole("region", { name: "Programmer" }), "Blue", 100);
  let pressed = 0;
  const { frames, before, start, end } = await startFor(page, desk, device, msOf(3, SLOW), async () => {
    const from = await clock.now();
    const to = (place: number) => toTime(clock, from + msOf(place, SLOW));
    await to(4.25);
    for (const [stack, plays] of [["Cue stack 3", "Cue stack 2"], ["Cue stack 2", "Cue stack 1"]]) {
      const options = await optionsOf(page, stack);
      await cueButton(options, 1, "Later").click();
      await expect(cueIn(options, 1)).toContainText(plays);
      await toggle(optionsButton(page), false);
    }
    const options = await optionsOf(page, "Cue stack 1");
    await to(4.5);
    await options.getByRole("button", { name: "Record", exact: true }).click();
    await expectEdited(options, [0, 1, 2, RECORDED]);
    await to(6);
    await moveCue(options, 2, "Later", [0, 2, 1, RECORDED]);
    await to(7.25);
    await moveCue(options, 3, "Earlier", [0, 1, 2, RECORDED]);
    await removeCue(clock, options, 1, [1, 2, RECORDED]);
    await to(9.5);
    pressed = await removeCue(clock, options, 2, [1, RECORDED]);
    await toggle(optionsButton(page), false);
  }, "Cue stack 3");
  // The places after the start, in the times of the cues: 1000 is 1 beat. Cue 2 of Cue stack 3 ends at 10000.
  const removed = (frameAfter(frames.frames, device, pressed) - start) * paceOf(SLOW);
  const played: Played[] = [
    { cue: REFERRED, holdMs: 3000 },
    { cue: 0, below: true, fadeMs: 1000, holdMs: 1000 },
    { cue: 1, fadeMs: 2000, holdMs: 1000 },
    { cue: 2, fadeMs: 1000 },
    { cue: RECORDED, pressed, holdMs: 10000 - removed },
    { cue: REFERRED, holdMs: 4000 },
  ];
  expectPlayed(frames.frames, device, played, start, end, paceOf(SLOW));
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await toggle(buttonOf(page, "Cue stack 3"), false);
  await expectOutput(engine, debug, REST);
}

/** STACK-EDIT: the edits of an operator while Cue stack 1 plays: its options are open, and `to` moves the engine time to a place in Cue stack 1, in seconds or in beats after its start. It gives the cues that play. */
type Edits = (options: Locator, to: (place: number) => Promise<void>, clock: Clock) => Promise<Played[]>;

/** STACK-EDIT: starts the cue stack `stack` alone, runs `edits` and checks each frame. Then its button stops it when it still plays, and the output is at rest at once. */
async function playsEdited(page: Page, desk: Desk, debug: Locator, device: string, check: (checked: Checked) => void, speed: number, edits: Edits, stack = "Cue stack 1") {
  const { engine, clock } = desk;
  let played: Played[] = [];
  const { frames, before, start, end } = await startFor(page, desk, device, AFTER_EDIT_MS / speed, async () => {
    const from = await clock.now();
    played = await edits(await optionsOf(page, "Cue stack 1"), (place) => toTime(clock, from + (place * 1000) / speed), clock);
  }, stack);
  expectPlayed(frames.frames, device, played, start, end, speed);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await toggle(optionsButton(page), false);
  if (played.some(({ cue }) => cue === STOPPED || cue === FADED)) await expect(buttonOf(page, stack)).toHaveAttribute("aria-pressed", "false");
  else await toggle(buttonOf(page, stack), false);
  await expectOutput(engine, debug, REST);
}

/** CUE-REMOVE with Chase timing: Cue 2 of 3 goes in its Hold: Cue 3 starts. Then Cue 1 goes while the cue after it plays: the light stays, and the only cue plays again and again. */
const removesActive: Edits = async (options, to, clock) => {
  await to(2.2);
  const pressed = await removeCue(clock, options, 2, [0, 2]);
  await to(3.2);
  await removeCue(clock, options, 1, [2]);
  return [{ cue: 0 }, { cue: 1 }, { cue: 2, pressed }];
};

/** CUE-REMOVE with Chase timing: Cue 2 of 3 goes in the Hold of Cue 1: the light stays, and Cue 3 comes after Cue 1. Then the last cue goes in the middle of its Fade in: Cue 1 starts, from the light. */
const removesNext: Edits = async (options, to, clock) => {
  await to(0.7);
  await removeCue(clock, options, 2, [0, 2]);
  await to(1.25);
  const pressed = await removeCue(clock, options, 2, [0]);
  return [{ cue: 0 }, { cue: 2 }, { cue: 0, pressed }];
};

/**
 * CUE-ORDER with Chase timing: the cue that plays moves to the last place in the middle of its Fade in, and to the first place in its Hold. Its light does not change, and it ends on time.
 * Then the cues play in the new order.
 */
const movesActive: Edits = async (options, to) => {
  await to(1.5);
  await moveCue(options, 2, "Later", [0, 2, 1]);
  await to(2.2);
  await moveCue(options, 3, "Earlier", [0, 1, 2]);
  await moveCue(options, 2, "Earlier", [1, 0, 2]);
  return [{ cue: 0 }, { cue: 1 }, { cue: 0 }, { cue: 2 }, { cue: 1 }];
};

/** The row of Go and Back of the cue stack `name` while it runs: in its cell, or in the cell of the cue stack that plays it (A 147). */
const rowOf = (options: Locator, name: string) =>
  options.page().getByRole("region", { name: "Execute", exact: true }).getByRole("group", { name, exact: true }).filter({ has: options.page().getByRole("group", { name: "Active cue", exact: true }) });

/** The group "Active cue" in the row of the cue stack `name`. */
const activeIn = (options: Locator, name: string) => rowOf(options, name).getByRole("group", { name: "Active cue", exact: true });

/** Presses Go in the row of the cue stack `name`. It gives the engine time directly before the press. */
async function pressGo(options: Locator, name: string, clock: Clock) {
  const pressed = await clock.now();
  await rowOf(options, name).getByRole("button", { name: "Go", exact: true }).click();
  return pressed;
}

/**
 * CUE-ORDER and CUE-REMOVE with Cue timing: the cue that plays moves in its Fade in and in its Hold, and stays the active cue with the same light. Go starts the next cue of the new order.
 * Then Cue 2 of 3 goes while it plays: Cue 3 starts with its Fade in. Then the last cue goes while it plays: Cue 1 starts, as after Go.
 */
const editsWithGo: Edits = async (options, to, clock) => {
  const active = (n: number, cue: number) => expect(activeIn(options, "Cue stack 1")).toHaveText(`Cue ${n}: ${NOTES[cue]}`);
  const go = async (n: number, cue: number) => {
    const pressed = await pressGo(options, "Cue stack 1", clock);
    await active(n, cue);
    return pressed;
  };
  await to(0.7);
  const second = await go(2, 1);
  await to(1.2);
  await moveCue(options, 2, "Earlier", [1, 0, 2]);
  await active(1, 1);
  await to(2.2);
  const first = await go(2, 0);
  await to(3);
  await moveCue(options, 1, "Later", [0, 1, 2]);
  await active(1, 0);
  const again = await go(2, 1);
  await to(4.5);
  const third = await removeCue(clock, options, 2, [0, 2]);
  await active(2, 2);
  await to(5.5);
  const last = await removeCue(clock, options, 2, [0]);
  await active(1, 0);
  return [{ cue: 0 }, { cue: 1, pressed: second }, { cue: 0, pressed: first }, { cue: 1, pressed: again }, { cue: 2, pressed: third }, { cue: 0, pressed: last }];
};

/** CUE-REMOVE with the order Ping-pong: Cue 2 of 3 goes in its Hold on the way back from Cue 3: Cue 1 starts, and not Cue 3. Then the 2 cues that stay play one after the other. */
const removesBack: Edits = async (options, to, clock) => {
  await to(5.6);
  const pressed = await removeCue(clock, options, 2, [0, 2]);
  return [{ cue: 0 }, { cue: 1 }, { cue: 2 }, { cue: 1 }, { cue: 0, pressed }, { cue: 2 }, { cue: 0 }, { cue: 2 }];
};

/**
 * CUE-ORDER and CUE-REMOVE in a cue stack that waits on its Cue 1: no cue has a time (`own`), or a chase plays the cue stack, which has Cue timing. Cue 1 moves to the second place in its Fade in: its light does not change,
 * and its Fade in ends on time. Then this cue goes at its new place: the cue after it starts, with its Fade in, and not the new Cue 1.
 */
const editsWaiting = (own: OwnTimes = {}): Edits => async (options, to, clock) => {
  await to(0.25);
  await moveCue(options, 1, "Later", [1, 0, 2], own);
  await to(1.5);
  const pressed = await removeCue(clock, options, 2, [1, 2], own);
  return [{ cue: 0, ...own }, { cue: 2, ...own, pressed }];
};

/** STACK-EDIT with the order One time: after `edits`, Cue stack 1 stops by itself when the Hold of its last cue ends. */
const once = (edits: Edits): Edits => async (...run) => [...(await edits(...run)), { cue: STOPPED }];

/** STACK-EDIT: Stop in Running starts the Fade out of Cue stack 1 in the Hold of Cue 1. In the Fade out, Cue 1 moves and goes: the light goes out on the same line, and no cue starts. */
const editsInFadeOut: Edits = async (options, to, clock) => {
  await to(0.7);
  const pressed = await clock.now();
  await playing(options.page()).getByRole("button", { name: "Stop", exact: true }).click();
  await expect(playing(options.page())).toHaveCount(0);
  await to(1);
  await moveCue(options, 1, "Later", [1, 0, 2]);
  await removeCue(clock, options, 2, [1, 2]);
  return [{ cue: 0 }, { cue: FADED, pressed }];
};

/**
 * STACK-EDIT with Chase timing: a cue comes into Cue stack 1 in its second round, in the Hold of Cue 1 with Record, and in the Fade in of Cue 2 with "Refer to cue stack". The chase goes on from its cue,
 * and each new cue comes in its turn, after Cue 3. The programmer has only the Strobe, so each frame of the Mover is a frame of the chase.
 */
const addsCues: Edits = async (options, to) => {
  const page = options.page();
  await useLayout(page, "Programmer");
  await toggle(fixtureOf(page, "Strobe"), true);
  await faderTo(page.getByRole("region", { name: "Programmer" }), "Blue", 100);
  await useLayout(page, "Show");
  await to(5.2);
  await options.getByRole("button", { name: "Record", exact: true }).click();
  await expectCues(options, [...CUES, NEW_CUE]);
  await to(6.2);
  await options.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
  await options.getByRole("option", { name: "Cue stack 2", exact: true }).click();
  await expectCues(options, [...CUES, NEW_CUE, NEW_CUE]);
  return [{ cue: 0 }, { cue: 1 }, { cue: 2 }, { cue: 0 }, { cue: 1 }, { cue: 2 }, { cue: RECORDED }, { cue: REFERRED }];
};

/** STACK-EDIT: Cue stack 2 plays, with Chase timing. After its Cue 1, `held` seconds or beats of Cue stack 1, its Cue 2 plays Cue stack 1, and the operator changes Cue stack 1 with `edits`. */
const inCueStack2 = (edits: Edits, held: number): Edits => async (options, to, clock) => {
  const [first, ...played] = await edits(options, (place) => to(held + place), clock);
  return [{ cue: REFERRED, holdMs: held * 1000 }, { ...first, below: true }, ...played];
};

/**
 * STACK-EDIT: Cue stack 2 plays, with Cue timing. After Go its Cue 2 plays Cue stack 1, which has its own row of Go (A 147), and the operator changes Cue stack 1 with `edits`.
 * Cue 1 of Cue stack 1 starts in the Fade in of this Cue 2, 0 s (A 63).
 */
const inCueStack2WithGo = (edits: Edits): Edits => async (options, to, clock) => {
  const pressed = await pressGo(options, "Cue stack 2", clock);
  await expect(activeIn(options, "Cue stack 1")).toHaveText(`Cue 1: ${NOTES[0]}`);
  const [, ...played] = await edits(options, (place) => to(0.2 + place), clock);
  return [{ cue: REFERRED }, { cue: 0, pressed, fadeMs: 0 }, ...played];
};

/**
 * STACK-EDIT: Cue stack 2 plays, with Chase timing: its Cue 1 with the Fade in 1 and the Hold 1, and then Cue stack 1 for 1 beat, which is Cue 1 of Cue stack 1. In the second round, Cue 1 of Cue stack 2 fades in
 * from the light of Cue stack 1. In the middle of this Fade in, the operator changes Cue stack 1 with `edit`: the Fade in goes on in the same line. The next time, Cue stack 1 starts with its new Cue 1, `next` in CUES.
 */
const inFadeFromCueStack1 = (edit: (options: Locator, clock: Clock) => Promise<unknown>, next: number): Edits => async (options, to, clock) => {
  await to(3.4);
  await edit(options, clock);
  const fades: Played = { cue: REFERRED, fadeMs: 1000 };
  const forOneBeat = (cue: number): Played => ({ cue, below: true, holdMs: 1000 - CUES[cue].fadeMs });
  return [fades, forOneBeat(0), fades, forOneBeat(next), fades];
};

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
// CELL-SPEED (Q33): the operator puts the speed of Cue stack 1 in a free cell of Execute. The cell has the buttons Half, Normal and Double, and the lit button is the Speed of the options, also after save and open.
// A press in the cell while Cue stack 1 runs changes the time of its cues from the next frame on: the cue goes on from its place, no value jumps, and at Half the time between two changes of the DMX values is 2 times the time before.
// The same presses work while a cue of Cue stack 2 plays Cue stack 1.
// (A 132) The setting "Speed" is a group of 3 buttons in the options of a cue stack, as "Order" (A 52): the group has the name "Speed" and the buttons Half, Normal and Double.
// CHASE-BEATS (Q17): the options of a cue stack have the setting "Time unit": Seconds or Beats, first Seconds. With Beats, the numbers of the Fade in and the Hold of each cue are beats of the desk, and the fields
// keep the typed numbers. With Seconds a new tempo changes nothing. With Beats the chase of 3 cues runs at 180 and at 90 beats a minute: the beats between 2 changes of the colour wheel are equal, and each frame is on
// its place in beats. The operator types a new tempo in the Hold of a cue, in the middle of a Fade in and in the Fade out: the cue goes on from its place at the new tempo, and no value jumps. The Fade out stays in seconds.
// Each Speed and the Order One time work on Beats too. The show file keeps the Time unit: the desk opens a copy in a new engine, and the same button plays the same frames. A cue stack in Seconds with a cue that
// refers to Cue stack 1 plays its cues in beats, also with Chase timing: a small change of the tempo does not move the place in Cue stack 1. With Cue timing the Fade in after Go counts beats. `beat-input.spec.ts` checks the tempo and the beats of VirtualDJ, Tap and Audio.
// STACK-EDIT: each cue in the options has Remove, with a second press, and Earlier and Later. The test does each of them while Cue stack 1 plays, with Cue timing and with Chase timing, in beats and in seconds, and reads
// each frame: a cue that moves keeps its light, its place in its Fade in and its Hold, and a cue that goes gives way to the next cue, which fades in from the light. The desk opens copies of the show file: the cues play in the new order.
test("record Cue 2 and Cue 3 into Cue stack 1 with Record in its options, and type a Fade in and a Hold for each cue: Cue stack 1 runs from cue to cue on time in a loop, each fade channel of the Mover goes in a straight line from the cue before to the next cue in its Fade in and stays there for its Hold, and the colour wheel jumps at the start of each cue; a cue stack that started later keeps its colour at each new cue of Cue stack 1; the show file keeps each cue with its times; set the Order in the options of Cue stack 1 to Ping-pong, Random or One time: Ping-pong goes from Cue 1 to Cue 3 and back, Random goes to a random cue that is not the cue before it, One time plays each cue once and then stops, and the show file keeps the Order; set the Speed in the options of Cue stack 1 to Double, Half or Normal: the Fade in and the Hold of each cue take half as long at Double, twice as long at Half and the same at Normal, the fields of the cues keep the typed times, and the show file keeps the Speed, so after the desk opens it the button of Cue stack 1 plays the same frames; the page fails while Cue stack 1 plays: it loads again by itself with the same layout and page of Execute, and each frame of the chase is there; set the Time unit in the options of Cue stack 1 to Beats: the Fade in and the Hold of each cue count beats of the desk at each tempo, also when the operator types a new tempo in a Hold or in a fade, no value jumps, the Speed, the Order One time, Go and a cue that refers to Cue stack 1 work with it, and the show file keeps it; remove a cue of Cue stack 1 with 2 presses, or move it with Earlier and Later, also while it plays: the other cues keep their times and notes, the cue that plays keeps its light at its new place, the cue after a removed cue starts with its Fade in, and the show file keeps the cues in their order", { tag: ["@CHASE-CUES", "@CHASE-ORDER", "@STACK-SPEED", "@STAY-LIVE", "@PAGE-RETURN", "@DESK-STATUS", "@STAY-LIVE-REPAIR", "@TEMPO-LIVE", "@CHASE-BEATS", "@STACK-EDIT", "@CUE-REMOVE", "@CUE-ORDER", "@CELL-SPEED"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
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
  /** The desk opens a copy of the show file `source` in a new engine, with the name `name`. The output is at rest, and the options of Cue stack 1 show each choice of `kept` and the same typed times, those of `cues`. */
  const openAgain = async (name: string, kept: Partial<Record<Choice, string>>, cues: Parameters<typeof expectCues>[1] = CUES, source = current.file) => {
    const file = testInfo.outputPath(name);
    copyFileSync(source, file);
    const next = await reopen(file);
    await page.goto(`/?engine=ws://${next.engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugNext = await debugOf(page, device.address);
    await expectOutput(next.engine, debugNext, REST);
    await next.clock.advance(await framePeriod(next.engine));
    await next.recording.mark();

    const shown = await optionsOf(page, "Cue stack 1");
    for (const [choice, picked] of Object.entries(kept)) await expectChoice(shown, choice as Choice, picked);
    await expectCues(shown, cues);
    await toggle(optionsButton(page), false);
    await expectOutput(next.engine, debugNext, REST);
    current = { desk: next, debug: debugNext, file };
  };
  let was: Speed = "Normal";
  // CELL-SPEED: put the speed of Cue stack 1 in a free cell. It shows the Speed of the options for each Speed, also after open.
  await putControl(page, ...SPEED_CELLS["Cue stack 1"], "Speed of Cue stack 1");
  await expectSpeedCell(page, was);
  for (const speed of ["Double", "Half", "Normal"] as const) {
    await setChoice(page, current.desk.engine, current.debug, "Speed", was, speed);
    await expectSpeedCell(page, speed);
    await afterFile(current.file, () => stackSetting(current.file, "speeds", "speed", "Normal")).toBe(speed);
    await runs(page, current.desk, current.debug, device.name, check, SPEEDS[speed]);
    await openAgain(`speed-${speed}.bossylights`, { Speed: speed });
    await expectSpeedCell(page, speed);
    await runs(page, current.desk, current.debug, device.name, check, SPEEDS[speed]);
    was = speed;
  }

  // CELL-SPEED: press Double, Normal and Half in the cell while Cue stack 1 runs. The options then have Half, the last press.
  await runsThroughSpeeds(page, current.desk, current.debug, device.name, check);
  await setChoice(page, current.desk.engine, current.debug, "Speed", "Half", "Normal");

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
  await runsThroughSpeeds(page, current.desk, current.debug, device.name, check, { bpm: SLOW, stack: "Cue stack 2", heldMs: 1000 });
  await setChoice(page, current.desk.engine, current.debug, "Speed", "Half", "Normal");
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

  // STACK-EDIT: type a note for each cue of Cue stack 1. The test keeps a copy of the show file with the 3 cues.
  const noting = await optionsOf(page, "Cue stack 1");
  for (const [at, note] of NOTES.entries()) await setTime(noting, at + 1, "Note", note);
  await afterFile(current.file, () => notesIn(current.file)).toEqual(NOTES);
  const three = testInfo.outputPath("three-cues.bossylights");
  copyFileSync(current.file, three);
  await expectEdited(noting, [0, 1, 2]);

  // With Cue timing and Beats: move the active cue, and remove it 2 times, while Cue stack 1 plays. The one cue that stays cannot go: Remove is off, and the engine refuses it from another client.
  await toggle(optionsButton(page), false);
  await playsEdited(page, current.desk, current.debug, device.name, check, paceOf(SLOW), editsWithGo);
  const only = await optionsOf(page, "Cue stack 1");
  await expectEdited(only, [0]);
  await expect(cueButton(only, 1, "Remove"), "Remove is off for the last cue").toHaveAttribute("aria-disabled", "true");
  await expect(cueButton(only, 1, "Remove"), "Remove says why it is off").toHaveAccessibleDescription("Use Remove in Execute for the full cue stack.");
  await toggle(optionsButton(page), false);
  const { look } = (await query(current.desk.engine)).looks.find(({ name }) => name === "Cue stack 1")!;
  expect(await send(current.desk.engine, { RemoveCue: { look, cue: 1 } }), "the engine refuses the removal of the last cue").toEqual({ Refused: { reason: "LastCue" } });

  // CELL-SPEED: open the copy with the 3 cues. Record Cue stack 3 and Cue stack 4 and put the speed of each in a cell. Cue stack 3 plays the other cue stacks, one inside the other, and the operator presses Half for each. Then the operator changes the cues of each while they play.
  await openAgain("nested.bossylights", { "Time unit": "Beats" }, notedCues([0, 1, 2]), three);
  await setTiming(await optionsOf(page, "Cue stack 1"), "Chase timing");
  await toggle(optionsButton(page), false);
  for (const stack of ["Cue stack 3", "Cue stack 4"] as const) {
    await recordStack(page, current.desk.engine, current.debug, [["Intensity", 20], ["Blue", 100]], BLUE_LOW, stack);
    await putControl(page, ...SPEED_CELLS[stack], `Speed of ${stack}`);
    await expectSpeedCell(page, "Normal", stack);
  }
  const outside = await optionsOf(page, "Cue stack 3");
  for (const [at, stack] of NESTED.entries()) {
    await outside.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
    await outside.getByRole("option", { name: stack, exact: true }).click();
    await expect(cueIn(outside, at + 2)).toContainText(stack);
  }
  await setTime(outside, 2, "Hold", NESTED_CUES[1].hold);
  await toggle(optionsButton(page), false);
  await setChoice(page, current.desk.engine, current.debug, "Time unit", "Seconds", "Beats", "Cue stack 3", NESTED_CUES);
  await nestedThroughSpeeds(page, current.desk, current.debug, device.name, check);
  await nestedThroughEdits(page, current.desk, current.debug, device.name, check);

  // Open the copy with the 3 cues, and change the cues while Cue stack 1 plays: with Chase timing in beats and in seconds, in each Order, in the Fade out, with a new cue, with no times, while Cue stack 2 plays Cue stack 1, and while Cue stack 2 fades in from Cue stack 1.
  // Cue stack 2 counts in beats: its Cue 1 has the Hold 1.
  const stack2Goes = async () => setTiming(await optionsOf(page, "Cue stack 2"), "Cue timing");
  const stack2Alone = async () => {
    const other = await optionsOf(page, "Cue stack 2");
    await (await askRemove(other, 2)).click();
    await expectCues(other, [NEW_CUE]);
  };
  const stack2Fades = async () => {
    const other = await optionsOf(page, "Cue stack 2");
    await setTime(other, 1, "Fade in", "1");
    await setTime(other, 2, "Hold", "1");
  };
  const withoutTimes = async () => {
    const options = await optionsOf(page, "Cue stack 1");
    for (const n of [1, 2, 3]) {
      await setTime(options, n, "Fade in", NO_TIMES.fadeIn);
      await setTime(options, n, "Hold", NO_TIMES.hold);
    }
  };
  const editRuns: Array<{ edits: Edits; unit?: "Seconds"; order?: Order; stack?: string; timing?: "Cue timing"; fadeOut?: string; before?: () => Promise<void> }> = [
    { edits: removesActive },
    { edits: removesNext },
    { edits: movesActive },
    { edits: once(removesActive), order: "One time" },
    { edits: once(removesNext), order: "One time", unit: "Seconds" },
    { edits: removesBack, order: "Ping-pong" },
    // With 2 cues the order Random has one next cue: the other one (A 52).
    { edits: removesNext, order: "Random" },
    { edits: editsInFadeOut, unit: "Seconds", fadeOut: FADE_OUT },
    { edits: addsCues, before: stack2Alone },
    { edits: inCueStack2(removesActive, 1), stack: "Cue stack 2" },
    { edits: inCueStack2(removesNext, msOf(1, SLOW) / 1000), stack: "Cue stack 2", unit: "Seconds" },
    { edits: inCueStack2(movesActive, msOf(1, SLOW) / 1000), stack: "Cue stack 2", unit: "Seconds" },
    { edits: editsWaiting(NO_TIMES), before: withoutTimes },
    { edits: inCueStack2(editsWaiting(), 1), stack: "Cue stack 2", timing: "Cue timing" },
    { edits: inCueStack2WithGo(editsWithGo), stack: "Cue stack 2", timing: "Cue timing", before: stack2Goes },
    { edits: inFadeFromCueStack1((options, clock) => removeCue(clock, options, 1, [1, 2]), 1), stack: "Cue stack 2", before: stack2Fades },
    { edits: inFadeFromCueStack1((options) => moveCue(options, 1, "Later", [1, 0, 2]), 1), stack: "Cue stack 2", timing: "Cue timing", before: stack2Fades },
    { edits: removesActive, unit: "Seconds" },
    { edits: removesNext, unit: "Seconds" },
    { edits: movesActive, unit: "Seconds" },
  ];
  for (const [at, { edits, unit, order, stack, timing = "Chase timing", fadeOut, before }] of editRuns.entries()) {
    await openAgain(`edit-${at + 1}.bossylights`, { "Time unit": "Beats" }, notedCues([0, 1, 2]), three);
    if (before) {
      await before();
      await toggle(optionsButton(page), false);
    }
    await setTiming(await optionsOf(page, "Cue stack 1"), timing);
    await toggle(optionsButton(page), false);
    if (unit) await setChoice(page, current.desk.engine, current.debug, "Time unit", "Beats", unit);
    if (order) await setOrder(page, current.desk.engine, current.debug, "Loop", order);
    if (fadeOut) await setFadeOut(page, fadeOut);
    await playsEdited(page, current.desk, current.debug, device.name, check, unit ? 1 : paceOf(SLOW), edits, stack);
  }

  // The show file keeps the new order: the desk opens it, and Cue stack 1 plays Cue 2, Cue 1 and Cue 3 of the old order.
  const moved = [1, 0, 2];
  await afterFile(current.file, () => notesIn(current.file)).toEqual(moved.map((cue) => NOTES[cue]));
  await openAgain("moved.bossylights", { "Time unit": "Seconds" }, notedCues(moved));
  await runs(page, current.desk, current.debug, device.name, check, 1, undefined, (step) => moved[step % moved.length]);

  // While Lock is on, the desk refuses the removal, and each cue stays. Lock does not refuse Later: the cues have the first order again. Then Lock is off.
  const lock = toolsOf(page).getByRole("button", { name: "Lock", exact: true });
  await toggle(lock, true);
  const edited = await optionsOf(page, "Cue stack 1");
  await (await askRemove(edited, 2)).click();
  await expect(page.getByRole("region", { name: "Execute", exact: true }).getByRole("alert")).toHaveText("Execute is locked.");
  await expectEdited(edited, moved);
  await moveCue(edited, 1, "Later", [0, 1, 2]);
  await toggle(lock, false);

  // Press Remove for Cue 2 and then a field of Cue 1: the press on another place cancels it, and Cue 2 stays. Then remove Cue 2 with 2 presses: Cue stack 1 does not start, and the output is at rest.
  await askRemove(edited, 2);
  await cueIn(edited, 1).getByLabel("Hold", { exact: true }).click();
  await expectEdited(edited, [0, 1, 2]);
  const left = [0, 2];
  await removeCue(current.desk.clock, edited, 2, left);
  await toggle(optionsButton(page), false);
  await expectOutput(current.desk.engine, current.debug, REST);

  // The show file keeps it: the desk opens it, and Cue stack 1 goes from Cue 1 to the old Cue 3, and then to Cue 1 again.
  await afterFile(current.file, () => notesIn(current.file)).toEqual(left.map((cue) => NOTES[cue]));
  await openAgain("removed.bossylights", { "Time unit": "Seconds" }, notedCues(left));
  const withoutCue2 = (step: number) => left[step % left.length];
  await runs(page, current.desk, current.debug, device.name, check, 1, undefined, withoutCue2);

  // Cue 2 of Cue stack 2 still refers to Cue stack 1: after the Hold of its Cue 1, 1 beat, it plays the 2 cues.
  const outer = await startFor(page, current.desk, device.name, Math.ceil(msOf(1, SLOW) + RUN_MS), undefined, "Cue stack 2");
  for (const checked of chaseChecks(outer.frames, outer.start + msOf(1, SLOW), outer.end, [], true, withoutCue2)) check(checked);
  await toggle(buttonOf(page, "Cue stack 2"), false);
  await expectOutput(current.desk.engine, current.debug, REST);
});
