import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf, type Checked, type Recording } from "../checks";
import type { Frame } from "../frames";

const OUTPUT = 1;
/** The output sends 60 frames each second: the time between 2 frames, in milliseconds. */
const PERIOD = 1000 / 60;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };

/** The fade channels of the test, with the fixture and the channel of each: the two dimmers of the Mover at 1/6 and 1/14, the colour of its Wash at 1/16 to 1/19, and the dimmer of the UV wash at 1/27. */
const FADES = {
  "Spot: Dimmer": ["Mover", "Spot: Dimmer"],
  "Wash: Dimmer": ["Mover", "Wash: Dimmer"],
  Red: ["Mover", "Red"],
  Green: ["Mover", "Green"],
  Blue: ["Mover", "Blue"],
  White: ["Mover", "White"],
  "UV wash": ["UV wash", "Dimmer"],
} as const;
type FadeChannel = keyof typeof FADES;
type Values = Record<FadeChannel, number>;
const ALL = Object.keys(FADES) as FadeChannel[];
/** The fade channels of the Mover only. */
const MOVER = ALL.filter((channel) => FADES[channel][0] === "Mover");
/** The index of each fade channel in the channels of a frame of universe 1: the address minus 1. */
const AT: Record<FadeChannel, number> = { "Spot: Dimmer": 5, "Wash: Dimmer": 13, Red: 15, Green: 16, Blue: 17, White: 18, "UV wash": 26 };

/** The fade channels at rest: the value below at the start of Cue stack 1. The colour wheel at rest is 0. */
const BELOW: Values = { "Spot: Dimmer": 0, "Wash: Dimmer": 0, Red: 0, Green: 0, Blue: 0, White: 0, "UV wash": 0 };

/**
 * A cue of Cue stack 1: the faders of the programmer for the Mover, the output of the cue, the values of the fade channels and of the colour wheel,
 * and the Fade in and the Hold that the operator types in the group of the cue in the options, with the times in milliseconds.
 * The colour of a cue sets red, green and blue together (A 15). The colour wheel of the Spot goes to the nearest colour (A 20).
 */
type Cue = { faders: Array<[string, number]>; lit: Lit; values: Values; wheel: number; fadeIn: string; fadeMs: number; hold: string; holdMs: number };

/**
 * Cue stack 1: 3 cues, each with its own Fade in. Only Cue 1 holds the UV wash: in Cue 2 and Cue 3 the UV wash goes to the value below, because cue timing does not track (Q20).
 * The Fade in of each cue is not the same as that of the cue before it or after it, so the test sees when a step uses the Fade in of the cue that it leaves.
 * With chase timing one loop takes 5 s: Cue 1 from 0 s, Cue 2 from 1 s, Cue 3 from 2.5 s, and Cue 1 again from 5 s.
 */
const CUES: Cue[] = [
  // Cue 1: the Mover at full with Red 100% and Green 60%: 255 at the dimmers and at 1/16, 153 at 1/17. The nearest colour of the wheel is Orange: 36 at 1/8.
  // The UV wash at full: 255 at 1/27.
  {
    faders: [["Intensity", 100], ["Red", 100], ["Green", 60]],
    lit: { "1/6": 255, "1/8": 36, "1/14": 255, "1/16": 255, "1/17": 153, "1/21": 5, "1/27": 255 },
    values: { "Spot: Dimmer": 255, "Wash: Dimmer": 255, Red: 255, Green: 153, Blue: 0, White: 0, "UV wash": 255 },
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
    values: { "Spot: Dimmer": 128, "Wash: Dimmer": 128, Red: 0, Green: 204, Blue: 255, White: 0, "UV wash": 0 },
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
    values: { "Spot: Dimmer": 255, "Wash: Dimmer": 255, Red: 0, Green: 255, Blue: 0, White: 0, "UV wash": 0 },
    wheel: 54,
    fadeIn: "1.5",
    fadeMs: 1500,
    hold: "1",
    holdMs: 1000,
  },
];

/** A new cue has the Fade in 0 s (A 39), the Hold 1 s (A 49) and an empty note (A 57). */
const NEW_CUE = { fadeIn: "0", hold: "1", note: "" };

/** The notes that the operator types for Cue 1, Cue 2 and Cue 3 of Cue stack 1 (A 57). */
const NOTES = ["Walk in", "Blue wash for the verse", "Big finish"];
/** The notes after the operator changes the note of Cue 2 and clears the note of Cue 3: a cue with an empty note shows only its number (A 58). */
const EDITED = ["Walk in", "Blue wash, slow", ""];

/** The Fade in and the Hold of each cue of Cue stack 1 with the notes `notes`. */
const withNotes = (notes: string[]) => CUES.map(({ fadeIn, hold }, at) => ({ fadeIn, hold, note: notes[at] }));

/** The timings of a cue stack in its options (M3, A 54). */
const TIMINGS = ["Chase timing", "Cue timing"] as const;
type Timing = (typeof TIMINGS)[number];

/** With cue timing, Cue stack 1 stays on Cue 1 this time after its start: much more than the Fade in and the Hold of Cue 1, so with chase timing it would go to Cue 2 and Cue 3. */
const WAIT_MS = 3000;

/**
 * The presses on Go and Back after the start of Cue stack 1 with cue timing, the cue that each press starts (the index in CUES), and the time that the desk then advances.
 * Go to Cue 2, Go to Cue 3, Back to Cue 2, Back to Cue 1. Each time is more than the Fade in and the Hold of the new cue, so the test sees that the cue stack waits.
 * Then Go to Cue 2, and 0.5 s later, in the Fade in of 1 s of Cue 2, Go to Cue 3: `during` marks this press. Cue 3 fades from the values at the output at the press,
 * which are between Cue 1 and Cue 2, and not from the values of Cue 2 (A 55).
 */
const PRESSES: Array<{ press: "Go" | "Back"; cue: number; ms: number; during?: true }> = [
  { press: "Go", cue: 1, ms: 2000 },
  { press: "Go", cue: 2, ms: 2500 },
  { press: "Back", cue: 1, ms: 2000 },
  { press: "Back", cue: 0, ms: 1500 },
  { press: "Go", cue: 1, ms: 500 },
  { press: "Go", cue: 2, ms: 2000, during: true },
];

/** The time of one run of Cue stack 1 with chase timing alone: one loop of 5 s, then Cue 1 again. */
const RUN_MS = 6000;

/**
 * Cue stack 2: the Mover at 20% with Blue 100%: 51 at the dimmers and 255 at 1/18. The nearest colour of the wheel is Blue: 72 at 1/8.
 */
const BLUE_LOW: Lit = { "1/6": 51, "1/8": 72, "1/14": 51, "1/18": 255, "1/21": 5 };
/**
 * Cue stack 2 starts after Cue stack 1, on the same level Normal, while Cue stack 1 is on Cue 1: Cue stack 2 is the latest, so its colour and colour wheel have control (LTP).
 * The dimmers of the Mover have the higher intensity of Cue 1 (HTP), and the UV wash has the value of Cue 1, because Cue stack 2 does not set it.
 */
const UNDER: Values = { "Spot: Dimmer": 255, "Wash: Dimmer": 255, Red: 0, Green: 0, Blue: 255, White: 0, "UV wash": 255 };
const UNDER_LIT: Lit = { "1/6": 255, "1/8": 72, "1/14": 255, "1/18": 255, "1/21": 5, "1/27": 255 };
const UNDER_WHEEL = 72;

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

/** The cell of the grid of Execute that holds the button of the cue stack `name`. */
const cellOf = (page: Page, name: string) =>
  page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^${name}\\b`) }) });

/** The button "Go" or "Back" of the cue stack `name`: in the cell of its button (A 54). */
const stepOf = (page: Page, name: string, press: "Go" | "Back") => cellOf(page, name).getByRole("button", { name: press, exact: true });

/** The group "Active cue" in the cell of the cue stack `name`: with Cue timing it shows the active cue and its note while the cue stack runs (A 58). */
const activeOf = (page: Page, name: string) => cellOf(page, name).getByRole("group", { name: "Active cue", exact: true });

/**
 * Checks the group "Active cue" in the cell of the cue stack `name`: the text "Cue 2: Chorus" for the cue index `cue` and its note in `notes`, or "Cue 2" when the note is empty.
 * `null`: the cell has no group "Active cue", for a cue stack that is stopped and for a cue stack with Chase timing (A 58).
 */
async function expectActive(page: Page, name: string, cue: number | null, notes: string[]) {
  if (cue === null) {
    await expect(activeOf(page, name)).toHaveCount(0);
    return;
  }
  const note = notes[cue];
  await expect(activeOf(page, name)).toHaveText(note === "" ? `Cue ${cue + 1}` : `Cue ${cue + 1}: ${note}`);
}

/** Checks the buttons Go and Back in the cell of the cue stack `name`: both show with cue timing, and none shows with chase timing (A 54). */
async function expectGoBack(page: Page, name: string, timing: Timing) {
  await expect(cellOf(page, name)).toHaveCount(1);
  for (const press of ["Go", "Back"] as const) await expect(stepOf(page, name, press)).toHaveCount(timing === "Cue timing" ? 1 : 0);
}

/** The button of `fixture` in the programmer. */
const fixtureOf = (page: Page, fixture: string) =>
  page.getByRole("region", { name: "Programmer" }).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });

/** In the programmer, presses the button of the Mover and moves each fader of `faders` to its percent. The programmer has control: the output sends `lit`. */
async function program(page: Page, engine: string, debug: Locator, faders: Array<[string, number]>, lit: Lit) {
  const programmer = page.getByRole("region", { name: "Programmer" });
  await toggle(fixtureOf(page, "Mover"), true);
  for (const [fader, percent] of faders) await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit);
}

/** Presses Record in the programmer: the new cue stack `name` starts with one cue, the programmer releases the values and the selection clears, and the output does not change (M12). Then its button stops it. */
async function recordNew(page: Page, engine: string, debug: Locator, lit: Lit, name: string) {
  await page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: "Record", exact: true }).click();
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
  await expect(fixtureOf(page, "UV wash")).toHaveAttribute("aria-pressed", "false");
  const stack = buttonOf(page, name);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);
}

/**
 * Records Cue stack 1 with Record in the programmer: the values of Cue 1. The operator sets the faders of the Mover, then presses the UV wash: after a value is set,
 * the press starts a new selection, so only the UV wash is selected. The operator sets its intensity to full. The programmer keeps the values of the Mover.
 * Its Fade out is 0 s: its button then stops it, and the output is at rest at once.
 */
async function recordFirst(page: Page, engine: string, debug: Locator) {
  const programmer = page.getByRole("region", { name: "Programmer" });
  await toggle(fixtureOf(page, "Mover"), true);
  for (const [fader, percent] of CUES[0].faders) await faderTo(programmer, fader, percent);
  await toggle(fixtureOf(page, "UV wash"), true);
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
  await faderTo(programmer, "Intensity", 100);
  await expectOutput(engine, debug, CUES[0].lit);
  await recordNew(page, engine, debug, CUES[0].lit, "Cue stack 1");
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

/** The group of each cue in the options of a cue stack: "Cue 1", "Cue 2" and more (A 49). */
const cuesIn = (options: Locator) => options.getByRole("group", { name: /^Cue \d+$/ });

/** The group of Cue `n` in the options of a cue stack. */
const cueIn = (options: Locator, n: number) => options.getByRole("group", { name: `Cue ${n}`, exact: true });

/** Checks the groups of the cues in the options of a cue stack: one group for each item of `times`, in the order Cue 1, Cue 2 and more, each with its Fade in and its Hold, and its Note when the item has one. */
async function expectCues(options: Locator, times: Array<{ fadeIn: string; hold: string; note?: string }>) {
  await expect(cuesIn(options)).toHaveCount(times.length);
  for (const [at, { fadeIn, hold, note }] of times.entries()) {
    await expect(cuesIn(options).nth(at)).toHaveAccessibleName(`Cue ${at + 1}`);
    await expect(cueIn(options, at + 1).getByLabel("Fade in", { exact: true })).toHaveValue(fadeIn);
    await expect(cueIn(options, at + 1).getByLabel("Hold", { exact: true })).toHaveValue(hold);
    if (note !== undefined) await expect(cueIn(options, at + 1).getByLabel("Note", { exact: true })).toHaveValue(note);
  }
}

/** Checks the groups of the cues of Cue stack 1 in its options: Cue 1, Cue 2 and Cue 3, each with its Fade in. */
async function expectFadeIns(options: Locator) {
  await expect(cuesIn(options)).toHaveCount(CUES.length);
  for (const [at, { fadeIn }] of CUES.entries()) {
    await expect(cuesIn(options).nth(at)).toHaveAccessibleName(`Cue ${at + 1}`);
    await expect(cueIn(options, at + 1).getByLabel("Fade in", { exact: true })).toHaveValue(fadeIn);
  }
}

/** Types `text` in the field `label` of the group of Cue `n` and presses Enter. The field keeps the text. */
async function setField(options: Locator, n: number, label: "Fade in" | "Hold" | "Note", text: string) {
  const field = cueIn(options, n).getByLabel(label, { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue(text);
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
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expect(buttonOf(page, "Cue stack 2")).toHaveCount(0);
  await expectOutput(engine, debug, REST);
}

/** Checks the setting "Timing" in the options of a cue stack: Chase timing and Cue timing, and only `timing` is selected (A 54). */
async function expectTiming(options: Locator, timing: Timing) {
  const choice = options.getByRole("radiogroup", { name: "Timing", exact: true });
  await expect(choice.getByRole("radio")).toHaveCount(TIMINGS.length);
  for (const each of TIMINGS) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === timing));
}

/**
 * In the options of Cue stack 1, changes the Timing from `from` to `to` (A 54). The cues keep their Fade in, and Cue stack 1 does not start: the output is at rest.
 * The cell of Cue stack 1 in Execute then has Go and Back only with Cue timing.
 */
async function setTiming(page: Page, engine: string, debug: Locator, from: Timing, to: Timing) {
  const options = await optionsOf(page, "Cue stack 1");
  await expectTiming(options, from);
  await options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: to, exact: true }).click();
  await expectTiming(options, to);
  await expectFadeIns(options);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expectGoBack(page, "Cue stack 1", to);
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
 * The checks of each frame of Cue stack 1 with cue timing (A 55): each step starts at the frame `at` of its start or of its press on Go or Back, and its cue is `cue`, the index in CUES.
 * In the Fade in of the new cue, each fade channel goes in a straight line from `start`, its value at the output, to the value of the new cue. A channel that the new cue
 * does not hold goes to the value below, 0. Then each channel stays at the value of the cue until the frame before the next step, or until `end`: the cue stack waits.
 * When the next step starts in the Fade in, the check of the fade reads only the frames before the next step, and the channel does not get the value of the cue.
 * The colour wheel jumps to the value of the cue at the frame of the step (M20).
 */
function stepChecks(recording: Recording, steps: Array<{ cue: number; at: number; start: Values }>, end: number): Checked[] {
  return steps.flatMap(({ cue, at, start }, step) => {
    const { values, wheel, fadeMs } = CUES[cue];
    const next = steps[step + 1]?.at;
    const until = next === undefined ? end : next - PERIOD / 2;
    const faded = at + fadeMs <= until;
    const fading = faded ? recording : { ...recording, frames: recording.frames.filter((frame) => timeOf(frame) < next) };
    return [
      ...ALL.flatMap((channel) => {
        const [fixture, name] = FADES[channel];
        const fade = expectFade(fading, { fixture, channel: name, from: at, to: at + fadeMs, start: start[channel], end: values[channel], tolerance: { frames: 0, value: 1 } });
        return faded ? [fade, expectValue(recording, { fixture, channel: name, from: at + fadeMs, to: until, value: values[channel] })] : [fade];
      }),
      expectValue(recording, { fixture: "Mover", channel: "Color wheel", from: at, to: until, value: wheel }),
    ];
  });
}

/** The colour wheel of the Spot of the Mover is at 1/8: index 7 of the channels of a frame of universe 1. */
const WHEEL_AT = 7;

/**
 * The time of the frame of a step: the first frame of `device` after the time `after` with another colour wheel than the frame at `after`.
 * Each step of Cue stack 1 changes the colour wheel (M20). In a Fade in the fade channels change at each frame, so only the colour wheel marks the step.
 */
function jumpOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const jumped = own.find((frame) => timeOf(frame) > after && frame.channels[WHEEL_AT] !== last?.channels[WHEEL_AT]);
  if (!jumped) throw new Error(`The colour wheel did not change after ${after} ms.`);
  return timeOf(jumped);
}

/** The values of the fade channels in the last frame of `device` before the time `before`: the values at the output before a press. */
function valuesBefore(frames: Frame[], device: string, before: number): Values {
  const last = frames.filter((frame) => frame.device === device && timeOf(frame) < before).at(-1);
  if (!last) throw new Error(`The output sent no frame before ${before} ms.`);
  return Object.fromEntries(ALL.map((channel) => [channel, last.channels[AT[channel]]])) as Values;
}

type Desk = { engine: string; clock: Clock; recording: Recorder };

/**
 * Starts Cue stack 1 with cue timing alone with its button: it fades in Cue 1 from the value below and stays on Cue 1 for 3 s.
 * Then the operator presses Go, Go, Back and Back in the cell of Cue stack 1: Cue 2, Cue 3, Cue 2 and Cue 1. Each step fades in the Fade in of the new cue, the UV wash goes to 0
 * at Cue 2 and comes back at Cue 1, and the cue stack stays on each cue until the next press. The test checks each frame at the fake DDP device `device`.
 * Then the operator presses Go, and Go again in the Fade in of Cue 2: each channel fades to Cue 3 from its value in the frame before the press (A 55).
 * Then its button stops it: its Fade out is 0 s, so the output is at rest at once.
 * The cell of Cue stack 1 has no group "Active cue" while it is stopped. After the start and after each press, the group shows the cue that started and its note from `notes` (A 58),
 * and when the cue stack has faded in the cue and no press follows in its Fade in, the debug mode shows the values of that cue.
 */
async function runsCues(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, check: (checked: Checked) => void, notes: string[]) {
  const button = buttonOf(page, "Cue stack 1");
  await expectActive(page, "Cue stack 1", null, notes);
  await clock.advance(100);
  const before = await clock.now();
  await toggle(button, true);
  await expectActive(page, "Cue stack 1", 0, notes);
  await clock.advance(WAIT_MS);
  await expectActive(page, "Cue stack 1", 0, notes);
  await expectOutput(engine, debug, CUES[0].lit);
  const pressed: number[] = [];
  for (const [at, { press, cue, ms }] of PRESSES.entries()) {
    pressed.push(await clock.now());
    await stepOf(page, "Cue stack 1", press).click();
    await expectActive(page, "Cue stack 1", cue, notes);
    await clock.advance(ms);
    await expectActive(page, "Cue stack 1", cue, notes);
    if (!PRESSES[at + 1]?.during) await expectOutput(engine, debug, CUES[cue].lit);
  }
  const end = await clock.now();
  const frames = recording.read();
  const cues = [0, ...PRESSES.map(({ cue }) => cue)];
  const times = [before, ...pressed].map((time) => jumpOf(frames.frames, device, time));
  // A press marked `during` comes in the Fade in of the cue before it: its step starts from the values of the frame before the press, and not from the values of a cue.
  for (const [at, { during }] of PRESSES.entries()) if (during) expect(times[at + 1] - times[at], `press ${at + 1} comes in the Fade in`).toBeLessThan(CUES[cues[at]].fadeMs);
  const steps = cues.map((cue, step) => ({
    cue,
    at: times[step],
    start: step === 0 ? BELOW : PRESSES[step - 1].during ? valuesBefore(frames.frames, device, times[step]) : CUES[cues[step - 1]].values,
  }));
  for (const checked of stepChecks(frames, steps, end)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await expect(button).toHaveAttribute("aria-pressed", "true");

  await toggle(button, false);
  await expectOutput(engine, debug, REST);
  await expectActive(page, "Cue stack 1", null, notes);
}

/**
 * The checks of each frame of Cue stack 1 with chase timing from the frame of its start `start` to `end` (A 50), on the fade channels of the Mover: Cue 1, Cue 2, Cue 3, then Cue 1 again.
 * Each cue starts when the Hold of the cue before it ends. In the Fade in of the cue, each fade channel goes in a straight line from the value of the cue before it to the value of the cue.
 * Cue 1 at the start comes from the value below. The colour wheel jumps to the value of the cue at the start of each cue (M20).
 * The engine time of a frame is not exactly at the start of a cue, so the check of the colour wheel skips the one frame that is less than half a frame from the start of each later cue.
 */
function chaseChecks(recording: Recording, start: number, end: number): Checked[] {
  const checks: Checked[] = [];
  let below = BELOW;
  for (let at = start, step = 0; at < end - PERIOD / 2; step += 1) {
    const cue = CUES[step % CUES.length];
    const faded = at + cue.fadeMs;
    const next = faded + cue.holdMs;
    for (const channel of MOVER) {
      checks.push(expectFade(recording, { fixture: "Mover", channel, from: at, to: faded, start: below[channel], end: cue.values[channel], tolerance: { frames: 0, value: 1 } }));
      if (faded < end) checks.push(expectValue(recording, { fixture: "Mover", channel, from: faded, to: Math.min(next, end), value: cue.values[channel] }));
    }
    checks.push(expectValue(recording, { fixture: "Mover", channel: "Color wheel", from: step === 0 ? at : at + PERIOD / 2, to: Math.min(next - PERIOD / 2, end), value: cue.wheel }));
    below = cue.values;
    at = next;
  }
  return checks;
}

/**
 * Starts Cue stack 1 with chase timing alone with its button and advances 6 s: it runs from cue to cue on time. Then its button stops it, and the output is at rest at once.
 * The cell of Cue stack 1 has no group "Active cue" while it runs (A 58).
 */
async function runsChase(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const button = buttonOf(page, "Cue stack 1");
  await clock.advance(100);
  const before = await clock.now();
  await toggle(button, true);
  await expectActive(page, "Cue stack 1", null, EDITED);
  await clock.advance(RUN_MS);
  await expectActive(page, "Cue stack 1", null, EDITED);
  const end = await clock.now();
  const frames = recording.read();
  for (const checked of chaseChecks(frames, changeOf(frames.frames, device, before), end)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await toggle(button, false);
  await expectOutput(engine, debug, REST);
}

// CUE-GO-BACK (Q20, M3, M4): a cue stack is one kind of list with a timing setting (M3). Chase timing runs on time. Cue timing waits for Go, with Go, Back and
// a fade time for each cue, and no tracking (Q20). The operator records Cue stack 1 with Cue 1 on the Mover and the UV wash, and records Cue 2 and Cue 3 on the Mover only
// with Record in its options, as in CHASE-CUES. The operator types the Fade in and the Hold of each cue. The options show the choice "Timing", first Chase timing.
// The operator sets Cue timing: Go and Back show in the cell of Cue stack 1 in Execute. Cue stack 1 starts with Cue 1 and stays on it for 3 s. Go starts Cue 2, Go Cue 3,
// Back Cue 2 and Back Cue 1. Each step fades in the Fade in of the new cue, and the colour wheel jumps (M20). Cue 2 does not hold the UV wash: it goes to 0 (no tracking).
// Then Go starts Cue 2, and a Go in the Fade in of Cue 2 starts Cue 3: each channel fades to Cue 3 from its value in the frame before the press (A 55).
// The test reads each frame of a fake DDP device in virtual time, and the debug mode of the output.
// M17: a cue stack becomes the latest at each Go. Cue stack 2 on the Mover starts after Cue stack 1 on the same level, so its colour has control (LTP).
// A press on Go of Cue stack 1 makes Cue stack 1 the latest: the colour fades from the colour of Cue stack 2 to Cue 2 of Cue stack 1, and the colour wheel jumps.
// M3: the show file keeps the timing: the desk opens the show file again, the options show Cue timing, and Cue stack 1 gives the same frames again.
// Then the operator sets Chase timing again: Go and Back go away, each cue keeps its Fade in and Hold, and Cue stack 1 runs from cue to cue on time.
// The decisions for a missing decision, in DECISIONS.md:
// (A 54) The options of a cue stack have the choice "Timing" with "Chase timing" and "Cue timing", before "Order", as the chase setting of a cue stack in MagicQ.
// A new cue stack has Chase timing. With Cue timing, the cell of the button of the cue stack in Execute also has the buttons "Go" and "Back", as the GO and BACK keys
// of a playback in MagicQ. With Chase timing, the cell has no Go and no Back. A change of the timing does not start or stop the cue stack, and each cue keeps its
// Fade in and its Hold. The show file keeps the timing.
// (A 55) A cue stack with cue timing starts with Cue 1, as with chase timing (A 50), and stays on its cue until a press on Go or Back. Go starts the next cue, and
// Back starts the cue before. The fade starts at the frame of the press. In the Fade in of the new cue, each fade channel goes in a straight line from its value at the
// output to the value of the new cue. A fade channel that the new cue does not hold goes to the value below in the same time, because the cue stack does not track (Q20).
// Wheels, shutter and macro channels jump at the press (M20).
// CUE-NOTE (Q20, M3, M4): each cue has a note. The group of each cue in the options has the field "Note" after "Hold", empty for a new cue. The operator types a note for
// Cue 1, Cue 2 and Cue 3. With Cue timing the cell of Cue stack 1 has the group "Active cue" while it runs: it shows the cue that the start, Go or Back started and its note,
// at the same time as the frames of that cue. The operator then changes the note of Cue 2 and clears the note of Cue 3: a cue with an empty note shows only its number.
// The group shows the cue that Go started in the Fade in of the cue before it, also when Cue stack 2 started later. A cue stack that is stopped and a cue stack with Chase timing
// have no group. The show file keeps each note: the options and the group show them after the desk opens the show file again, and after Chase timing again the options keep them.
// (A 57) The group of each cue in the options of a cue stack has the text field "Note" after "Hold", as the cue name of the Cue Stack window of MagicQ. Type a note, then
// press Enter or leave the field, as for "Hold". A new cue has an empty note, also a cue that Record stores, and an empty note is valid. The show file keeps the note of each cue.
// (A 58) With Cue timing, the cell of the button of the cue stack in Execute also has the group "Active cue", after "Go" and "Back", while the cue stack runs. The text of the
// group is the cue and its note, for example "Cue 2: Chorus". A cue with an empty note gives the text "Cue 2". The group shows the cue that the last Go or Back started, also in
// the Fade in of that cue. A cue stack that is stopped and a cue stack with Chase timing have no group "Active cue".
test("set the Timing of Cue stack 1 to Cue timing in its options: Go and Back show in its cell in Execute, Cue stack 1 stays on Cue 1 until a press on Go or Back, each press fades each channel in the Fade in of the new cue, a channel that the new cue does not hold goes to the value below, and the colour wheel jumps; each Go makes Cue stack 1 the latest, so its colour takes control from a cue stack that started later; the show file keeps the timing; set Chase timing again: Go and Back go away and Cue stack 1 runs from cue to cue on time with the Fade in and the Hold of each cue; type a Note for each cue in the options: with Cue timing the cell of Cue stack 1 shows the active cue and its note while it runs, at each Go and Back, a stopped cue stack and Chase timing show none, and the show file keeps each note", { tag: ["@CUE-GO-BACK", "@CUE-NOTE"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
  test.setTimeout(150_000); // the test advances the engine time by 37 s in parts of 100 ms, on 2 engines
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(100);
  await recording.mark();

  // Record Cue stack 1 with Record in the programmer: Cue 1 on the Mover and the UV wash. Record Cue 2 and Cue 3 on the Mover into Cue stack 1 with Record in its options.
  await recordFirst(page, ENGINE, debug);
  await recordInto(page, ENGINE, debug, 2);
  await recordInto(page, ENGINE, debug, 3);
  await expectGoBack(page, "Cue stack 1", "Chase timing");

  // In the options of Cue stack 1, type the Fade in, the Hold and the Note of each cue and press Enter. Each cue has an empty note before (A 57).
  // The Timing is Chase timing, and the cell of Cue stack 1 has no Go and no Back.
  const options = await optionsOf(page, "Cue stack 1");
  await expectCues(options, CUES.map(() => NEW_CUE));
  for (const [at, { fadeIn, hold }] of CUES.entries()) {
    await setField(options, at + 1, "Fade in", fadeIn);
    await setField(options, at + 1, "Hold", hold);
    await setField(options, at + 1, "Note", NOTES[at]);
  }
  await expectCues(options, withNotes(NOTES));
  await expectTiming(options, "Chase timing");
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Set Cue timing in the options of Cue stack 1: Go and Back show in its cell. Start Cue stack 1 alone, and press Go, Go, Back and Back: each frame.
  await setTiming(page, ENGINE, debug, "Chase timing", "Cue timing");
  await runsCues(page, { engine: ENGINE, clock, recording }, debug, device.name, check, NOTES);

  // Change the note of Cue 2 and clear the note of Cue 3 in the options of Cue stack 1. Cue stack 1 does not start: the output is at rest, and its cell has no active cue.
  const edit = await optionsOf(page, "Cue stack 1");
  await setField(edit, 2, "Note", EDITED[1]);
  await setField(edit, 3, "Note", EDITED[2]);
  await expectCues(edit, withNotes(EDITED));
  await toggle(optionsButton(page), false);
  await expectActive(page, "Cue stack 1", null, EDITED);
  await expectOutput(ENGINE, debug, REST);

  // Record Cue stack 2 with Record in the programmer: the Mover at 20% with Blue 100%. It is a new cue stack with one cue and Chase timing: its cell has no Go and no Back.
  await program(page, ENGINE, debug, [["Intensity", 20], ["Blue", 100]], BLUE_LOW);
  await recordNew(page, ENGINE, debug, BLUE_LOW, "Cue stack 2");
  const second = await optionsOf(page, "Cue stack 2");
  await expectCues(second, [NEW_CUE]);
  await expectTiming(second, "Chase timing");
  await toggle(optionsButton(page), false);
  await expectGoBack(page, "Cue stack 2", "Chase timing");
  await expectOutput(ENGINE, debug, REST);

  // M17: start Cue stack 1: it stays on Cue 1, and its cell shows Cue 1 with its note. Then start Cue stack 2: it is the latest, so its colour and colour wheel have control.
  // The dimmers of the Mover have the higher intensity of Cue 1 (HTP), and the UV wash stays at full from Cue 1. The cell of Cue stack 2 has no active cue (Chase timing).
  await clock.advance(100);
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await clock.advance(1000);
  await expectOutput(ENGINE, debug, CUES[0].lit);
  await expectActive(page, "Cue stack 1", 0, EDITED);
  const ahead = await clock.now();
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(ENGINE, debug, UNDER_LIT);
  await expectActive(page, "Cue stack 1", 0, EDITED);
  await expectActive(page, "Cue stack 2", null, EDITED);
  await clock.advance(500);

  // Press Go of Cue stack 1: Cue stack 1 becomes the latest, and its cell shows Cue 2 with its changed note. Each fade channel goes in a straight line from its value at the output
  // to Cue 2 in 1 s: the colour from the colour of Cue stack 2, the dimmers from 255 to 128 (HTP over 51 of Cue stack 2), and the UV wash to 0. The colour wheel jumps to 108.
  const going = await clock.now();
  await stepOf(page, "Cue stack 1", "Go").click();
  await expectActive(page, "Cue stack 1", 1, EDITED);
  await clock.advance(2000);
  await expectActive(page, "Cue stack 1", 1, EDITED);
  const end = await clock.now();
  const frames = recording.read();
  const later = changeOf(frames.frames, device.name, ahead);
  const go = changeOf(frames.frames, device.name, going);
  for (const channel of ALL) {
    const [fixture, name] = FADES[channel];
    check(expectValue(frames, { fixture, channel: name, from: later, to: go - PERIOD / 2, value: UNDER[channel] }));
  }
  check(expectValue(frames, { fixture: "Mover", channel: "Color wheel", from: later, to: go - PERIOD / 2, value: UNDER_WHEEL }));
  for (const checked of stepChecks(frames, [{ cue: 1, at: go, start: UNDER }], end)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: ahead, to: end }));

  // Stop Cue stack 2. Its Fade out is 0 s: the output has Cue 2 of Cue stack 1. Stop Cue stack 1: the output is at rest, and its cell has no active cue.
  await toggle(buttonOf(page, "Cue stack 2"), false);
  await expectOutput(ENGINE, debug, CUES[1].lit);
  await expectActive(page, "Cue stack 1", 1, EDITED);
  await toggle(buttonOf(page, "Cue stack 1"), false);
  await expectOutput(ENGINE, debug, REST);
  await expectActive(page, "Cue stack 1", null, EDITED);

  // The show file that holds Cue stack 2 holds each change before it, also the Cue timing of Cue stack 1.
  await expect.poll(() => readFileSync(show, "utf8").includes('"Cue stack 2"')).toBe(true);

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

  // The options of Cue stack 1 show Cue timing, and the Fade in, the Hold and the changed Note of each cue, from the show file. Go and Back show in its cell.
  // Cue stack 2 has Chase timing and its cue has an empty note.
  const kept = await optionsOf(page, "Cue stack 1");
  await expectTiming(kept, "Cue timing");
  await expectCues(kept, withNotes(EDITED));
  await toggle(optionsButton(page), false);
  await expectGoBack(page, "Cue stack 1", "Cue timing");
  await expectActive(page, "Cue stack 1", null, EDITED);
  const keptSecond = await optionsOf(page, "Cue stack 2");
  await expectTiming(keptSecond, "Chase timing");
  await expectCues(keptSecond, [NEW_CUE]);
  await toggle(optionsButton(page), false);
  await expectGoBack(page, "Cue stack 2", "Chase timing");
  await expectOutput(again.engine, debugAgain, REST);

  // Start Cue stack 1 alone again, and press Go, Go, Back and Back: each frame is the same as before, and its cell shows each cue with its changed note from the show file.
  await runsCues(page, again, debugAgain, device.name, check, EDITED);

  // Set Chase timing again: Go and Back go away, and each cue keeps its Fade in, its Hold and its Note. Start Cue stack 1 alone: it runs from cue to cue on time, and its cell has no active cue.
  await setTiming(page, again.engine, debugAgain, "Cue timing", "Chase timing");
  const chased = await optionsOf(page, "Cue stack 1");
  await expectCues(chased, withNotes(EDITED));
  await toggle(optionsButton(page), false);
  await runsChase(page, again, debugAgain, device.name, check);
});
