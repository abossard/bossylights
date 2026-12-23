import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Command } from "../../ui/src/engine-api.ts";
import { framePeriod, query, send, sent } from "../api";
import { nameOf, recordCommands, sentBy } from "../commands";
import { boxOf, coloursOf, inLayout, PAPER_FILL, pressInPlace, useLayout } from "../layout";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf, type Checked, type Recording } from "../checks";
import type { Frame } from "../frames";
import { afterEngine, afterFile } from "../settled";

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
 * Last, Go from Cue 3, the last cue: the next cue after the last cue is Cue 1, so Go starts Cue 1 (A 56, A 146).
 */
const PRESSES: Array<{ press: "Go" | "Back"; cue: number; ms: number; during?: true }> = [
  { press: "Go", cue: 1, ms: 2000 },
  { press: "Go", cue: 2, ms: 2500 },
  { press: "Back", cue: 1, ms: 2000 },
  { press: "Back", cue: 0, ms: 1500 },
  { press: "Go", cue: 1, ms: 500 },
  { press: "Go", cue: 2, ms: 2000, during: true },
  { press: "Go", cue: 0, ms: 2000 },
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

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The cell of the grid of Execute that holds the button of the cue stack `name`. */
const cellOf = (page: Page, name: string) =>
  page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^${name}\\b`) }) });

/** The button "Go" or "Back" of the cue stack `name`: in the cell of its button (A 54). */
const stepOf = (page: Page, name: string, press: "Go" | "Back") => cellOf(page, name).getByRole("button", { name: press, exact: true });

/** The group "Active cue" in the cell of the cue stack `name`: with Cue timing it shows the active cue and its note while the cue stack runs (A 58). */
const activeOf = (page: Page, name: string) => cellOf(page, name).getByRole("group", { name: "Active cue", exact: true });

/** The group "Next cue" in the cell of the cue stack `name`: with Cue timing it shows the cue that Go starts next, beside the group "Active cue", while the cue stack runs (A 146). */
const nextOf = (page: Page, name: string) => cellOf(page, name).getByRole("group", { name: "Next cue", exact: true });

/** The text of the group of the cue index `cue` with the notes `notes`: "Cue 2: Chorus", or "Cue 2" when the note is empty (A 58). */
const cueText = (cue: number, notes: string[]) => (notes[cue] === "" ? `Cue ${cue + 1}` : `Cue ${cue + 1}: ${notes[cue]}`);

/**
 * Checks the group "Active cue" in the cell of the cue stack `name`: the text "Cue 2: Chorus" for the cue index `cue` and its note in `notes`, or "Cue 2" when the note is empty.
 * The group "Next cue" shows beside it with the text of the next cue, and after the last cue the next cue is Cue 1 (A 146).
 * `null`: the cell has no group "Active cue" and no group "Next cue", for a cue stack that is stopped and for a cue stack with Chase timing (A 58, A 146).
 */
async function expectActive(page: Page, name: string, cue: number | null, notes: string[]) {
  await useLayout(page, "Show");
  if (cue === null) {
    await expect(activeOf(page, name)).toHaveCount(0);
    await expect(nextOf(page, name)).toHaveCount(0);
    return;
  }
  await expect(activeOf(page, name)).toHaveText(cueText(cue, notes));
  await expect(nextOf(page, name)).toBeVisible();
  await expect(nextOf(page, name)).toHaveText(cueText((cue + 1) % notes.length, notes));
}

/** Checks the buttons Go and Back in the cell of the cue stack `name`: both show with cue timing, and none shows with chase timing (A 54). */
async function expectGoBack(page: Page, name: string, timing: Timing) {
  await useLayout(page, "Show");
  await expect(cellOf(page, name)).toHaveCount(1);
  for (const press of ["Go", "Back"] as const) await expect(stepOf(page, name, press)).toHaveCount(timing === "Cue timing" ? 1 : 0);
}

/** The button of `fixture` in the programmer. */
const fixtureOf = (page: Page, fixture: string) =>
  page.getByRole("region", { name: "Programmer" }).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });

/** In the programmer, presses the button of `fixture`, the Mover at first, and moves each fader of `faders` to its percent. The programmer has control: the output sends `lit`. */
async function program(page: Page, engine: string, debug: Locator, faders: Array<[string, number]>, lit: Lit, fixture = "Mover") {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer" });
  await toggle(fixtureOf(page, fixture), true);
  for (const [fader, percent] of faders) await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit);
}

/** Presses Record in the programmer: the new cue stack `name` starts with one cue, the programmer releases the values and the selection clears, and the output does not change (M12). Then its button stops it. */
async function recordNew(page: Page, engine: string, debug: Locator, lit: Lit, name: string) {
  await useLayout(page, "Programmer");
  await page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: "Record", exact: true }).click();
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
  await expect(fixtureOf(page, "UV wash")).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  const stack = buttonOf(page, name);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await useLayout(page, "Show");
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
  await useLayout(page, "Programmer");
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
  await useLayout(page, "Show");
  await toggle(optionsButton(page), true);
  await buttonOf(page, name).click();
  const options = page.getByRole("region", { name: `Options of ${name}`, exact: true });
  await expect(options).toHaveCount(1);
  // STACK-LABEL-FIT: with the options open, each cue stack button in Execute shows its full name.
  await useLayout(page, "Show");
  return options;
}

/** The group of each cue in the options of a cue stack: "Cue 1", "Cue 2" and more (A 49). */
const cuesIn = (options: Locator) => options.getByRole("group", { name: /^Cue \d+$/ });

/** The group of Cue `n` in the options of a cue stack. */
const cueIn = (options: Locator, n: number) => options.getByRole("group", { name: `Cue ${n}`, exact: true });

/** Checks the groups of the cues in the options of a cue stack: one group for each item of `times`, in the order Cue 1, Cue 2 and more, each with its Fade in and its Hold, and its Note when the item has one. */
async function expectCues(options: Locator, times: Array<{ fadeIn: string; hold: string; note?: string }>) {
  await useLayout(options.page(), "Show");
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
  await useLayout(options.page(), "Show");
  await expect(cuesIn(options)).toHaveCount(CUES.length);
  for (const [at, { fadeIn }] of CUES.entries()) {
    await expect(cuesIn(options).nth(at)).toHaveAccessibleName(`Cue ${at + 1}`);
    await expect(cueIn(options, at + 1).getByLabel("Fade in", { exact: true })).toHaveValue(fadeIn);
  }
}

/** Types `text` in the field `label` of the group of Cue `n` and presses Enter. The field keeps the text. */
async function setField(options: Locator, n: number, label: "Fade in" | "Hold" | "Note", text: string) {
  await useLayout(options.page(), "Show");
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
  await useLayout(page, "Programmer");
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
  await useLayout(page, "Show");
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expect(buttonOf(page, "Cue stack 2")).toHaveCount(0);
  await expectOutput(engine, debug, REST);
}

/** Checks the setting "Timing" in the options of a cue stack: Chase timing and Cue timing, and only `timing` is selected (A 54). */
async function expectTiming(options: Locator, timing: Timing) {
  await useLayout(options.page(), "Show");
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
 * `cues` gives the values, the colour wheel and the Fade in of each cue: CUES at first. A step with the Fade in 0 s has no fade: each channel has the value of the cue from the frame of the step.
 */
function stepChecks(recording: Recording, steps: Array<{ cue: number; at: number; start: Values }>, end: number, cues: Array<Pick<Cue, "values" | "wheel" | "fadeMs">> = CUES): Checked[] {
  return steps.flatMap(({ cue, at, start }, step) => {
    const { values, wheel, fadeMs } = cues[cue];
    const next = steps[step + 1]?.at;
    const until = next === undefined ? end : next - PERIOD / 2;
    const faded = at + fadeMs <= until;
    const fading = faded ? recording : { ...recording, frames: recording.frames.filter((frame) => timeOf(frame) < next) };
    return [
      ...ALL.flatMap((channel) => {
        const [fixture, name] = FADES[channel];
        const fade = fadeMs > 0 ? [expectFade(fading, { fixture, channel: name, from: at, to: at + fadeMs, start: start[channel], end: values[channel], tolerance: { frames: 0, value: 1 } })] : [];
        return faded ? [...fade, expectValue(recording, { fixture, channel: name, from: at + fadeMs, to: until, value: values[channel] })] : fade;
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
 * The group "Next cue" shows the cue after it. Before each Go the test reads the group "Next cue": Go starts that cue, also Go from Cue 3, the last cue, which starts Cue 1 (A 146).
 */
async function runsCues(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, check: (checked: Checked) => void, notes: string[]) {
  const button = buttonOf(page, "Cue stack 1");
  await expectActive(page, "Cue stack 1", null, notes);
  await clock.advance(await framePeriod(engine));
  const before = await clock.now();
  await toggle(button, true);
  await expectActive(page, "Cue stack 1", 0, notes);
  await clock.advance(WAIT_MS);
  await expectActive(page, "Cue stack 1", 0, notes);
  await expectOutput(engine, debug, CUES[0].lit);
  const pressed: number[] = [];
  for (const [at, { press, cue, ms }] of PRESSES.entries()) {
    pressed.push(await clock.now());
  await useLayout(page, "Show");
    const shown = press === "Go" ? await nextOf(page, "Cue stack 1").textContent() : null;
    await stepOf(page, "Cue stack 1", press).click();
    await expectActive(page, "Cue stack 1", cue, notes);
    if (shown !== null) await expect(activeOf(page, "Cue stack 1"), `Go starts the cue that the cell showed as next: ${shown}`).toHaveText(shown);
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
  await useLayout(page, "Show");
  await expect(button).toHaveAttribute("aria-pressed", "true");

  await toggle(button, false);
  await expectOutput(engine, debug, REST);
  await expectActive(page, "Cue stack 1", null, notes);
}

/** The Fade out of Cue stack 1 in `goes`: the text in the field "Fade out", and the time in milliseconds. */
const GO_FADE_OUT = "2";
const GO_FADE_OUT_MS = 2000;
/** The Fade out that Cue stack 1 has again after `goes`: a new cue stack has 0 s. */
const NO_FADE_OUT = "0";

/** The command that the desk had in the past for a Go on a stopped cue stack. A Go command replaces it (GO-STARTS-STACK). */
const START_COMMAND = "StartLook";

/**
 * GO-STARTS-STACK: `commands` are the commands that the page sent for `presses` presses on Go. Each press sends one command, and it is the same command for a stopped cue stack,
 * a running cue stack and a cue stack in its Fade out. The page keeps no list of plays: no command names a play.
 */
function expectGoCommands(commands: Command[], presses: number, what: string) {
  expect(commands, `${what}: each press on Go sends one command`).toHaveLength(presses);
  expect(commands.map(nameOf), `${what}: each press on Go sends the same command`).toEqual(Array(presses).fill(nameOf(commands[0])));
  expect(nameOf(commands[0]), `${what}: the page sends a Go command, not the command of a start`).not.toBe(START_COMMAND);
  for (const command of commands) expect(JSON.stringify(command), `${what}: the command names no play`).not.toContain('"play"');
}

/** In the options of the cue stack `name`, Cue stack 1 at first, types `text` in the field "Fade out" and presses Enter. The cue stack does not start: the output is at rest. */
async function setFadeOut(page: Page, engine: string, debug: Locator, text: string, name = "Cue stack 1") {
  const options = await optionsOf(page, name);
  const fadeOut = options.getByLabel("Fade out", { exact: true });
  await fadeOut.fill(text);
  await fadeOut.press("Enter");
  await expect(fadeOut).toHaveValue(text);
  await useLayout(page, "Show");
  await toggle(optionsButton(page), false);
  await useLayout(page, "Show");
  await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
}

/**
 * GO-STARTS-STACK (FR9.2, DP9.2): the engine does Go, and the page sends one Go command for each press and keeps no list of plays. Cue stack 1 has Cue timing and the Fade out 2 s.
 * Go on the stopped Cue stack 1 starts Cue 1: it fades in from the value below, and the cell shows Cue 1 with its note. Go on the running Cue stack 1 starts Cue 2 (A 55), with the same command.
 * The button stops Cue stack 1 from Cue 2, and 1 s later, in the middle of its Fade out, Go starts Cue 1, and not Cue 2 or Cue 3: the colour wheel jumps to Cue 1,
 * the UV wash comes back, and each channel keeps the value of Cue 1 when the Fade out of the old play ends. Two presses on Go in one turn of the page, from the stopped Cue stack 1,
 * send two commands: Cue 1 starts and Cue 2 follows. Then Cue stack 1 has the Fade out 0 s again.
 */
async function goes(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, check: (checked: Checked) => void, notes: string[]) {
  await recordCommands(page);
  const button = buttonOf(page, "Cue stack 1");
  /** Presses Go in the cell of Cue stack 1 and waits for its cell to show Cue `cue`. It gives the commands that the page sent. */
  const pressGo = (cue: number) =>
    sentBy(page, async () => {
      await useLayout(page, "Show");
      await stepOf(page, "Cue stack 1", "Go").click();
      await expectActive(page, "Cue stack 1", cue, notes);
    });
  await setFadeOut(page, engine, debug, GO_FADE_OUT);
  await expectActive(page, "Cue stack 1", null, notes);

  // Go on the stopped Cue stack 1: Cue 1 starts and stays for 3 s. Go on the running Cue stack 1: Cue 2 fades in.
  await clock.advance(await framePeriod(engine));
  const before = await clock.now();
  const starting = await pressGo(0);
  expectGoCommands(starting, 1, "Go on the stopped Cue stack 1");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await clock.advance(WAIT_MS);
  await expectActive(page, "Cue stack 1", 0, notes);
  await expectOutput(engine, debug, CUES[0].lit);
  const going = await clock.now();
  const next = await pressGo(1);
  expectGoCommands(next, 1, "Go on the running Cue stack 1");
  await clock.advance(CUES[1].fadeMs + WAIT_MS);
  await expectActive(page, "Cue stack 1", 1, notes);
  await expectOutput(engine, debug, CUES[1].lit);

  // The button stops Cue stack 1 from Cue 2: its cell has no active cue, and each channel goes to the value below in 2 s. After 1 s Go starts Cue 1.
  await useLayout(page, "Show");
  const stopped = await clock.now();
  await toggle(button, false);
  await expectActive(page, "Cue stack 1", null, notes);
  await clock.advance(GO_FADE_OUT_MS / 2);
  const pressing = await clock.now();
  const restarting = await pressGo(0);
  expectGoCommands(restarting, 1, "Go on Cue stack 1 in its Fade out");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await clock.advance(GO_FADE_OUT_MS + WAIT_MS);
  await expectActive(page, "Cue stack 1", 0, notes);
  await expectOutput(engine, debug, CUES[0].lit);
  const end = await clock.now();

  // Each frame: Cue 1 and Cue 2 as for a press on the button and on Go. The Fade out ran in a straight line from Cue 2 to the press on Go, and the colour wheel was at 0.
  // From the press, the colour wheel and each fade channel have the value of Cue 1 when its Fade in ends, until the end: the Fade out of the old play does not take them down.
  const frames = recording.read();
  const steps = [
    { cue: 0, at: jumpOf(frames.frames, device, before), start: BELOW },
    { cue: 1, at: jumpOf(frames.frames, device, going), start: CUES[0].values },
  ];
  for (const checked of stepChecks(frames, steps, stopped)) check(checked);
  const stop = jumpOf(frames.frames, device, stopped);
  const restart = jumpOf(frames.frames, device, pressing);
  const fading = { ...frames, frames: frames.frames.filter((frame) => timeOf(frame) < restart) };
  for (const channel of ALL) {
    const [fixture, name] = FADES[channel];
    check(expectFade(fading, { fixture, channel: name, from: stop, to: stop + GO_FADE_OUT_MS, start: CUES[1].values[channel], end: 0, tolerance: { frames: 0, value: 1 } }));
    check(expectValue(frames, { fixture, channel: name, from: restart + CUES[0].fadeMs, to: end, value: CUES[0].values[channel] }));
  }
  check(expectValue(frames, { fixture: "Mover", channel: "Color wheel", from: stop, to: restart - PERIOD / 2, value: 0 }));
  check(expectValue(frames, { fixture: "Mover", channel: "Color wheel", from: restart, to: end, value: CUES[0].wheel }));
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));

  // The button stops Cue stack 1 and its Fade out ends. Two presses on Go in one turn of the page, from the stopped Cue stack 1: the page sends two Go commands,
  // and the engine starts Cue 1 and then Cue 2. The cell shows Cue 2, and the output has Cue 2, with the UV wash at 0.
  await toggle(button, false);
  await clock.advance(GO_FADE_OUT_MS + WAIT_MS);
  await expectActive(page, "Cue stack 1", null, notes);
  await expectOutput(engine, debug, REST);
  await useLayout(page, "Show");
  const quick = await sentBy(page, async () => {
    await stepOf(page, "Cue stack 1", "Go").evaluate((element) => {
      (element as HTMLButtonElement).click();
      (element as HTMLButtonElement).click();
    });
    await expectActive(page, "Cue stack 1", 1, notes);
  });
  expectGoCommands(quick, 2, "Two presses on Go in one turn of the page, on the stopped Cue stack 1");
  await clock.advance(CUES[1].fadeMs + WAIT_MS);
  await expectActive(page, "Cue stack 1", 1, notes);
  await expectOutput(engine, debug, CUES[1].lit);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  expect(new Set([...starting, ...next, ...restarting, ...quick].map(nameOf)).size, "Go sends the same command for each cue stack state").toBe(1);

  // The button stops Cue stack 1: its Fade out ends and the output is at rest. Cue stack 1 has the Fade out 0 s again.
  await toggle(button, false);
  await clock.advance(GO_FADE_OUT_MS + WAIT_MS);
  await expectActive(page, "Cue stack 1", null, notes);
  await expectOutput(engine, debug, REST);
  await setFadeOut(page, engine, debug, NO_FADE_OUT);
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
  await useLayout(page, "Show");
  const button = buttonOf(page, "Cue stack 1");
  await clock.advance(await framePeriod(engine));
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

/** The values of a cue with the Mover only: the faders of the programmer, the output of the cue, the values of the fade channels and of the colour wheel. The UV wash stays at 0. */
type Programmed = Pick<Cue, "faders" | "lit" | "values" | "wheel">;

/** Cue 1 of Cue stack 3: the Mover at 60% with Green 100%: 153 at the dimmers and 255 at 1/17. The nearest colour of the wheel is Green: 54 at 1/8. */
const GREEN: Programmed = {
  faders: [["Intensity", 60], ["Green", 100]],
  lit: { "1/6": 153, "1/8": 54, "1/14": 153, "1/17": 255, "1/21": 5 },
  values: { "Spot: Dimmer": 153, "Wash: Dimmer": 153, Red: 0, Green: 255, Blue: 0, White: 0, "UV wash": 0 },
  wheel: 54,
};
/** Cue 2 of Cue stack 3, the change: the Mover at 40% with Green 80% and Blue 100%: 102 at the dimmers, 204 at 1/17 and 255 at 1/18. The nearest colour of the wheel is Light blue: 108 at 1/8. */
const LIGHT_BLUE: Programmed = {
  faders: [["Intensity", 40], ["Green", 80], ["Blue", 100]],
  lit: { "1/6": 102, "1/8": 108, "1/14": 102, "1/17": 204, "1/18": 255, "1/21": 5 },
  values: { "Spot: Dimmer": 102, "Wash: Dimmer": 102, Red: 0, Green: 204, Blue: 255, White: 0, "UV wash": 0 },
  wheel: 108,
};
/** Cue 1 of Cue stack 4: the Mover as in Cue 1 of Cue stack 1, at full with Red 100% and Green 60%, with no UV wash. The nearest colour of the wheel is Orange: 36 at 1/8. */
const ORANGE: Programmed = {
  faders: [["Intensity", 100], ["Red", 100], ["Green", 60]],
  lit: { "1/6": 255, "1/8": 36, "1/14": 255, "1/16": 255, "1/17": 153, "1/21": 5 },
  values: { "Spot: Dimmer": 255, "Wash: Dimmer": 255, Red: 255, Green: 153, Blue: 0, White: 0, "UV wash": 0 },
  wheel: 36,
};
/** The cue of Cue stack 2: the Mover at 20% with Blue 100% (BLUE_LOW). */
const BLUE: Programmed = {
  faders: [["Intensity", 20], ["Blue", 100]],
  lit: BLUE_LOW,
  values: { "Spot: Dimmer": 51, "Wash: Dimmer": 51, Red: 0, Green: 0, Blue: 255, White: 0, "UV wash": 0 },
  wheel: 72,
};

/**
 * Cue 2 of Cue stack 2 (REFER-GO-ROWS): the UV wash at 40%: 102 at 1/27. It holds no channel of the Mover, so with Cue timing the Mover goes to the value below (Q20),
 * and its colour wheel goes to 0.
 */
const UV_LOW: Programmed = {
  faders: [["Intensity", 40]],
  lit: { "1/21": 5, "1/27": 102 },
  values: { "Spot: Dimmer": 0, "Wash: Dimmer": 0, Red: 0, Green: 0, Blue: 0, White: 0, "UV wash": 102 },
  wheel: 0,
};

/** Cue stack 3 after the change: Cue 1, Cue 2, and Cue 3, which refers to Cue stack 2. Each cue has the Fade in 0 s and the Hold 1 s, so each plays 1 s. */
const CHANGED = [GREEN, LIGHT_BLUE, BLUE];

/** The cues of Cue stack 4 in its options: Cue 1 with its own values, and Cue 2, which refers to Cue stack 3, with the Fade in 0.5 s and the note "Chorus". */
const PARENT_CUES = [NEW_CUE, { fadeIn: "0.5", hold: "1", note: "Chorus" }];
const PARENT_NOTES = PARENT_CUES.map(({ note }) => note);
/** The Fade in of Cue 2 of Cue stack 4, in milliseconds. */
const REFER_FADE_MS = 500;
/** The cues of Cue stack 3 in its options after the change: Cue 3, which refers to Cue stack 2, has the note "Verse". */
const TARGET_CUES = [NEW_CUE, NEW_CUE, { ...NEW_CUE, note: "Verse" }];
/** The Hold of each cue of Cue stack 3, in milliseconds: a new cue has the Hold 1 s (A 49). */
const TARGET_HOLD_MS = 1000;
/** REFER-GO-ROWS: the Fade in of Cue 2 of Cue stack 3, which the operator types, and in milliseconds. Then the cues of Cue stack 3 in its options. */
const ROW_FADE_IN = "1";
const ROW_FADE_MS = 1000;
const ROW_TARGET_CUES = TARGET_CUES.map((cue, at) => (at === 1 ? { ...cue, fadeIn: ROW_FADE_IN } : cue));
/** REFER-GO-ROWS: the Rows of the button of Cue stack 4 (A 33), so that its cell has room for the row of each level. */
const TALL = "3";

/** What the desk shows when the engine refuses a loop of references (A 61). */
const LOOP = "A loop of cue stacks is not possible.";

/** The region Execute. */
const executeOf = (page: Page) => page.getByRole("region", { name: "Execute", exact: true });

/** The refusal that Execute shows. */
const alertOf = (page: Page) => executeOf(page).getByRole("alert");

/** The toggle button "Remove" of Execute (A 31). */
const removeButton = (page: Page) => executeOf(page).getByRole("button", { name: "Remove", exact: true });

/** The toggle button "Used by" of Execute (A 62). */
const usedByButton = (page: Page) => executeOf(page).getByRole("button", { name: "Used by", exact: true });

/** Opens the list "Refer to cue stack" in the options of a cue stack: it has the name of each other cue stack, `names`. Then picks `name`, and the list closes (A 59). */
async function referTo(options: Locator, names: string[], name: string) {
  await useLayout(options.page(), "Show");
  await options.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
  await expect(options.getByRole("option")).toHaveText(names);
  await options.getByRole("option", { name, exact: true }).click();
  await expect(options.getByRole("option")).toHaveCount(0);
}

/**
 * Checks the cue stack that each cue refers to in the options of a cue stack (A 59): one group for each item of `refers`. The group of a cue that refers to a cue stack
 * shows the name of that cue stack. A cue with `null` holds its own values, and its group shows no cue stack.
 */
async function expectRefers(options: Locator, refers: Array<string | null>) {
  await useLayout(options.page(), "Show");
  await expect(cuesIn(options)).toHaveCount(refers.length);
  for (const [at, name] of refers.entries()) {
    if (name === null) await expect(cueIn(options, at + 1)).not.toContainText("Cue stack");
    else await expect(cueIn(options, at + 1)).toContainText(name);
  }
}

/** While "Used by" is on, presses the button of the cue stack `name`: its Used by list shows `lines`, in this order, and the press does not start or stop the cue stack (A 62). */
async function expectUsedBy(page: Page, name: string, lines: string[]) {
  await useLayout(page, "Show");
  const button = buttonOf(page, name);
  const pressed = (await button.getAttribute("aria-pressed")) ?? "false";
  await button.click();
  const usedBy = page.getByRole("region", { name: `Used by ${name}`, exact: true });
  await expect(usedBy).toHaveCount(1);
  await expect(usedBy.getByRole("listitem")).toHaveText(lines);
  await expect(button).toHaveAttribute("aria-pressed", pressed);
}

/** The command that the desk had in the past to stop a play of the cue stack that Remove removes. A press on Remove does not send it (REMOVE-ONE-STEP). */
const RELEASE_COMMAND = "ReleaseHold";

/**
 * REMOVE-ONE-STEP: `commands` are the commands that the page sent for one press on Remove, then on the button of a cue stack. The press sends one command, for a stopped cue stack,
 * a cue stack that runs, a cue stack in its Fade out and a cue stack that the engine refuses to remove. The page keeps no list of plays: it stops no play, and no command names a play.
 */
function expectRemoveCommands(commands: Command[], what: string) {
  expect(commands, `${what}: a press on Remove sends one command`).toHaveLength(1);
  expect(nameOf(commands[0]), `${what}: the page does not stop a play`).not.toBe(RELEASE_COMMAND);
  expect(JSON.stringify(commands[0]), `${what}: the command names no play`).not.toContain('"play"');
}

/**
 * Presses Remove, then the button of the cue stack `name`, and waits for `done`: the result on the desk. It gives the commands that the page sent,
 * and `ran`, the count of engine frames that these commands ran. The engine runs one frame for each command, and none for a question.
 */
async function pressRemove(page: Page, engine: string, name: string, done: () => Promise<void>) {
  await recordCommands(page);
  await useLayout(page, "Show");
  await toggle(removeButton(page), true);
  const before = (await query(engine)).state.frame;
  const commands = await sentBy(page, async () => {
    await buttonOf(page, name).click();
    await done();
  });
  return { commands, ran: (await query(engine)).state.frame - before };
}

/**
 * Presses Remove, then the button of the cue stack `name`: a cue of the cue stack `by` refers to it, so the engine refuses the removal (A 61).
 * Execute shows the refusal, Remove is not pressed, and the cue stack stays: when it `runs`, it keeps on. The press sends one command (REMOVE-ONE-STEP). It gives that command.
 */
async function removeRefused(page: Page, engine: string, name: string, by: string, runs: boolean) {
  const { commands } = await pressRemove(page, engine, name, () => expect(alertOf(page)).toHaveText(`${by} refers to ${name}.`));
  expectRemoveCommands(commands, `Remove of ${name}, which ${by} refers to`);
  await expect(removeButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(buttonOf(page, name)).toHaveCount(1);
  await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", String(runs));
  return commands;
}

/** The item of the cue stack `name` in the list "Running" (A 47). */
const runningItem = (page: Page, name: string) => page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem").filter({ hasText: name });

/**
 * REMOVE-ONE-STEP: the cue stacks that the operator removes, each with its cue and the state that it is in at the press on Remove: it runs, it is in its Fade out after a stop,
 * or it runs again while its first play is still in the Fade out. Each has the Fade out 2 s, so a removal that waits for a Fade out takes 2 s.
 */
const REMOVALS: Array<{ name: string; cue: Programmed; state: "running" | "in its Fade out" | "running and in its Fade out" }> = [
  { name: "Cue stack 5", cue: ORANGE, state: "running" },
  { name: "Cue stack 6", cue: GREEN, state: "running and in its Fade out" },
  { name: "Cue stack 7", cue: LIGHT_BLUE, state: "in its Fade out" },
];

/** Records the cue stacks of `REMOVALS` with Record in the programmer, one after the other, and sets the Fade out 2 s in the options of each. The output is at rest. */
async function recordRemovable(page: Page, engine: string, debug: Locator) {
  for (const { name, cue } of REMOVALS) {
    await program(page, engine, debug, cue.faders, cue.lit);
    await recordNew(page, engine, debug, cue.lit, name);
    await setFadeOut(page, engine, debug, GO_FADE_OUT, name);
  }
}

/**
 * REMOVE-ONE-STEP (FR9.2, DP9.2): Remove of a cue stack is one engine command. Cue stack 2 runs: its values are the value below. For each cue stack of `REMOVALS`, the cue stack starts as the latest,
 * and has its state: it runs, it is in its Fade out, or it runs again with its first play in the Fade out. The operator presses Remove, then its button: the page sends one command, and the engine
 * stops each play of the cue stack, also the play in its Fade out, and removes the cue stack in the same frame. The output has the values of Cue stack 2 at the first frame after the press,
 * with no Fade out of the cue stack, and it stays at them when the Fade out of the first play would have ended. The cue stack goes from the grid and from the list "Running".
 * Then Cue stack 2 stops, and the output is at rest. It gives the commands that the page sent.
 */
async function removesPlaying(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const removed: Command[] = [];
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(engine, debug, BLUE_LOW);
  for (const { name, cue, state } of REMOVALS) {
    const button = buttonOf(page, name);
    await toggle(button, true);
    await expectOutput(engine, debug, cue.lit);
    if (state !== "running") {
      // The button stops the cue stack, and 1 s later Green is between the value of the cue and the value below: the Fade out runs, and the cue stack is not in the list "Running".
      await toggle(button, false);
      await clock.advance(GO_FADE_OUT_MS / 2);
      const { lit } = await litAt(engine);
      expect(lit["1/17"], `${name} ${state}: Green has left the value of the cue`).toBeLessThan(cue.lit["1/17"]);
      expect(lit["1/17"], `${name} ${state}: Green has not reached the value below`).toBeGreaterThan(0);
      await expect(runningItem(page, name)).toHaveCount(0);
    }
    if (state === "running and in its Fade out") {
      // The button starts the cue stack again: its second play has the values of the cue, while its first play is in the Fade out.
      await toggle(button, true);
      await expectOutput(engine, debug, cue.lit);
    }
    if (state !== "in its Fade out") await expect(runningItem(page, name)).toHaveCount(1);
    await expect(runningItem(page, "Cue stack 2")).toHaveCount(1);

    const before = await clock.now();
    const { commands, ran } = await pressRemove(page, engine, name, () => expect(button).toHaveCount(0));
    expectRemoveCommands(commands, `Remove of ${name} ${state}`);
    expect(ran, `Remove of ${name} ${state}: the engine removes it in one frame`).toBe(1);
    removed.push(...commands);
    await expectOutput(engine, debug, BLUE_LOW);
    await expect(runningItem(page, name)).toHaveCount(0);
    await expect(runningItem(page, "Cue stack 2")).toHaveCount(1);
    await clock.advance(GO_FADE_OUT_MS + (await framePeriod(engine)));
    await expectOutput(engine, debug, BLUE_LOW);

    // Each frame from the first frame after the press has the values of Cue stack 2: no Fade out of the removed cue stack, and nothing of it after the Fade out of its first play.
    const end = await clock.now();
    const frames = recording.read();
    const from = changeOf(frames.frames, device, before);
    for (const channel of ALL) {
      const [fixture, fade] = FADES[channel];
      check(expectValue(frames, { fixture, channel: fade, from, to: end, value: BLUE.values[channel] }));
    }
    check(expectValue(frames, { fixture: "Mover", channel: "Color wheel", from, to: end, value: BLUE.wheel }));
  }
  await toggle(buttonOf(page, "Cue stack 2"), false);
  await expectOutput(engine, debug, REST);
  return removed;
}

/**
 * The checks of each frame of Cue 2 of Cue stack 4 from the frame `go` of the press on Go to `end` (A 60). Cue 2 refers to Cue stack 3, whose cues are `cues`.
 * Cue stack 3 starts with Cue 1 at the frame of the press, and each of its cues plays for 1 s, then the next cue starts, and after the last cue Cue 1 starts again.
 * In the Fade in of Cue 2, each fade channel goes in a straight line from Cue 1 of Cue stack 4 to Cue 1 of Cue stack 3. The colour wheel jumps at the start of each cue (M20).
 * The engine time of a frame is not exactly at the start of a cue, so the checks skip the one frame that is less than half a frame from the start of each later cue.
 */
function referChecks(recording: Recording, go: number, end: number, cues: Programmed[]): Checked[] {
  const checks: Checked[] = [];
  for (let at = go, step = 0; at < end - PERIOD / 2; at += TARGET_HOLD_MS, step += 1) {
    const { values, wheel } = cues[step % cues.length];
    const from = step === 0 ? go + REFER_FADE_MS : at + PERIOD / 2;
    const until = Math.min(at + TARGET_HOLD_MS - PERIOD / 2, end);
    for (const channel of ALL) {
      const [fixture, name] = FADES[channel];
      if (step === 0) checks.push(expectFade(recording, { fixture, channel: name, from: go, to: go + REFER_FADE_MS, start: ORANGE.values[channel], end: values[channel], tolerance: { frames: 0, value: 1 } }));
      checks.push(expectValue(recording, { fixture, channel: name, from, to: until, value: values[channel] }));
    }
    checks.push(expectValue(recording, { fixture: "Mover", channel: "Color wheel", from: step === 0 ? go : at + PERIOD / 2, to: until, value: wheel }));
  }
  return checks;
}

/** REFER-GO-ROWS (A 147): the row of Go and Back of the cue stack `stack` in the cell of the cue stack `name`: a group with the name of `stack`. */
const rowOf = (page: Page, name: string, stack: string) => cellOf(page, name).getByRole("group", { name: stack, exact: true });

/** A row of Go and Back: the cue stack that it steps, the notes of its cues, and the index of its active cue. */
type Row = { stack: string; notes: string[]; cue: number };

/**
 * REFER-GO-ROWS (A 147): checks the rows of Go and Back in the cell of the cue stack `name` while it runs. `rows` gives each row from the top. The first row is the row of the cue stack
 * of the cell, and each next row is one level of reference to a cue stack with Cue timing. Each row is a group with the name of its cue stack and shows. It has one Go, one Back,
 * the group "Active cue" with its cue and its note, and the group "Next cue" with the cue that its Go starts next (A 58, A 146). The cell has no other row, no other Go and no other Back.
 */
async function expectRows(page: Page, name: string, rows: Row[]) {
  await useLayout(page, "Show");
  const cell = cellOf(page, name);
  const groups = cell.getByRole("group", { name: /^Cue stack \d+$/ });
  await expect(groups).toHaveCount(rows.length);
  for (const [at, { stack }] of rows.entries()) await expect(groups.nth(at)).toHaveAccessibleName(stack);
  for (const press of ["Go", "Back"] as const) await expect(cell.getByRole("button", { name: press, exact: true })).toHaveCount(rows.length);
  for (const { stack, notes, cue } of rows) {
    const row = rowOf(page, name, stack);
    await expect(row).toBeVisible();
    for (const press of ["Go", "Back"] as const) await expect(row.getByRole("button", { name: press, exact: true })).toHaveCount(1);
    await expect(row.getByRole("group", { name: "Active cue", exact: true })).toHaveText(cueText(cue, notes));
    await expect(row.getByRole("group", { name: "Next cue", exact: true })).toHaveText(cueText((cue + 1) % notes.length, notes));
  }
}

/** REFER-GO-ROWS: the cue stack of each level, with the notes of its cues: Cue stack 4, Cue stack 3, which Cue 2 of Cue stack 4 refers to, and Cue stack 2, which Cue 3 of Cue stack 3 refers to. */
const LEVELS = [
  { stack: "Cue stack 4", notes: PARENT_NOTES },
  { stack: "Cue stack 3", notes: TARGET_CUES.map(({ note }) => note) },
  { stack: "Cue stack 2", notes: ["", ""] },
];

/** The rows of the cell of Cue stack 4 when the row of each level has the active cue index of `cues`, from the top. */
const rowsAt = (cues: number[]): Row[] => cues.map((cue, level) => ({ ...LEVELS[level], cue }));

/**
 * Starts Cue stack 4 with cue timing alone with its button: Cue 1 holds its own values, ORANGE. After 1 s the operator presses Go: Cue 2 refers to Cue stack 3 (A 60),
 * and the group "Active cue" shows "Cue 2: Chorus" (A 58). Cue stack 3 has Chase timing, so the cell gets no row for it (A 147).
 * Cue 2 plays Cue stack 3 with the cues `cues`: the debug mode shows the values of each cue after its fade and before its end.
 * Each check of the debug mode costs the engine some frames for the presses on the layout buttons, so the first one is at 0.6 of the time of a cue: the fourth one is still in its cue.
 * The test checks each frame at the fake DDP device `device`. Then its button stops it: its Fade out is 0 s, so the output is at rest at once.
 */
async function runsRefer(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, check: (checked: Checked) => void, cues: Programmed[]) {
  const button = buttonOf(page, "Cue stack 4");
  await expectActive(page, "Cue stack 4", null, PARENT_NOTES);
  await clock.advance(await framePeriod(engine));
  const before = await clock.now();
  await toggle(button, true);
  await expectActive(page, "Cue stack 4", 0, PARENT_NOTES);
  await clock.advance(TARGET_HOLD_MS);
  await expectOutput(engine, debug, ORANGE.lit);
  const going = await clock.now();
  await useLayout(page, "Show");
  await stepOf(page, "Cue stack 4", "Go").click();
  await expectActive(page, "Cue stack 4", 1, PARENT_NOTES);
  await expectRows(page, "Cue stack 4", rowsAt([1]));
  await clock.advance(TARGET_HOLD_MS * 0.6);
  await expectOutput(engine, debug, cues[0].lit);
  for (let step = 1; step <= 3; step += 1) {
    await clock.advance(TARGET_HOLD_MS);
    await expectOutput(engine, debug, cues[step % cues.length].lit);
  }
  await expectActive(page, "Cue stack 4", 1, PARENT_NOTES);
  const end = await clock.now();
  const frames = recording.read();
  for (const checked of referChecks(frames, jumpOf(frames.frames, device, going), end, cues)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await expect(button).toHaveAttribute("aria-pressed", "true");

  await toggle(button, false);
  await expectOutput(engine, debug, REST);
  await expectActive(page, "Cue stack 4", null, PARENT_NOTES);
}

/**
 * REFER-GO-ROWS: the presses after the start of Cue stack 4, when Cue stack 3 and Cue stack 2 have Cue timing. Each press is on Go or Back in the row of the cue stack `row`.
 * `cues` gives the active cue index of each row that then shows, from the top: Cue stack 4, then each level. `cue` gives the values at the output after the fade, and `fadeMs` the time of the fade.
 */
const ROW_PRESSES: Array<{ row: string; press: "Go" | "Back"; cues: number[]; cue: Programmed; fadeMs: number }> = [
  // Go of Cue stack 4: Cue 2 refers to Cue stack 3. Its row shows with Cue 1, and Cue 1 of Cue stack 3 fades in the Fade in 0.5 s of Cue 2 (A 63).
  { row: "Cue stack 4", press: "Go", cues: [1, 0], cue: GREEN, fadeMs: REFER_FADE_MS },
  // Go of Cue stack 3: Cue 2 fades in its Fade in 1 s (A 55).
  { row: "Cue stack 3", press: "Go", cues: [1, 1], cue: LIGHT_BLUE, fadeMs: ROW_FADE_MS },
  // Go of Cue stack 3: Cue 3 refers to Cue stack 2. Its row shows with Cue 1.
  { row: "Cue stack 3", press: "Go", cues: [1, 2, 0], cue: BLUE, fadeMs: 0 },
  // Go, Back and Go of Cue stack 2: Cue 2, Cue 1 and Cue 2 again. Cue 2 holds only the UV wash.
  { row: "Cue stack 2", press: "Go", cues: [1, 2, 1], cue: UV_LOW, fadeMs: 0 },
  { row: "Cue stack 2", press: "Back", cues: [1, 2, 0], cue: BLUE, fadeMs: 0 },
  { row: "Cue stack 2", press: "Go", cues: [1, 2, 1], cue: UV_LOW, fadeMs: 0 },
  // Go of Cue stack 3 on Cue 3, its last cue, starts Cue 1 (A 56). Cue 3 is not active, so the row of Cue stack 2 goes away.
  { row: "Cue stack 3", press: "Go", cues: [1, 0], cue: GREEN, fadeMs: 0 },
  // Back of Cue stack 3 on Cue 1 starts Cue 3, its last cue (A 56). The row of Cue stack 2 shows again, and Cue stack 2 starts with Cue 1 again (A 60).
  { row: "Cue stack 3", press: "Back", cues: [1, 2, 0], cue: BLUE, fadeMs: 0 },
  // Go of Cue stack 4 on Cue 2, its last cue, starts Cue 1 (A 56). Cue 2 is not active, so the rows of Cue stack 3 and Cue stack 2 go away.
  { row: "Cue stack 4", press: "Go", cues: [0], cue: ORANGE, fadeMs: 0 },
  // Back of Cue stack 4 on Cue 1 starts Cue 2, its last cue (A 56). The row of Cue stack 3 shows again, and Cue stack 3 starts with Cue 1 again (A 60).
  { row: "Cue stack 4", press: "Back", cues: [1, 0], cue: GREEN, fadeMs: REFER_FADE_MS },
];

/**
 * REFER-GO-ROWS (A 147, owner 2026-12-14 and 2026-12-17): starts Cue stack 4 with its button: Cue 1, ORANGE, and its cell has only its own row. Then the operator presses Go and Back
 * in the rows of `ROW_PRESSES`. A cue stack with Cue timing that a cue refers to waits for Go and Back of its own row: after each press the desk advances 3 s, more than the Hold 1 s
 * of each cue, and the cue stays. After each press and after the 3 s, the cell has the row of each level whose cue is active, with its active cue and its next cue, and the debug mode
 * shows the values of the cue. The own buttons of Cue stack 3 and Cue stack 2 stay off: a reference does not start them (owner, 2026-12-11). The test checks each frame at the fake
 * DDP device `device`: each press fades each channel in the Fade in of the new cue from the values of the cue before it, and the colour wheel jumps (M20). Then its button stops it:
 * the output is at rest, and the cell has only its own Go and Back.
 */
async function runsRows(page: Page, { engine, clock, recording }: Desk, debug: Locator, device: string, check: (checked: Checked) => void) {
  const button = buttonOf(page, "Cue stack 4");
  await expectActive(page, "Cue stack 4", null, PARENT_NOTES);
  await clock.advance(await framePeriod(engine));
  const before = await clock.now();
  await toggle(button, true);
  await expectRows(page, "Cue stack 4", rowsAt([0]));
  await clock.advance(WAIT_MS);
  await expectRows(page, "Cue stack 4", rowsAt([0]));
  await expectOutput(engine, debug, ORANGE.lit);
  const pressed: number[] = [];
  for (const { row, press, cues, cue } of ROW_PRESSES) {
    await useLayout(page, "Show");
    pressed.push(await clock.now());
    await rowOf(page, "Cue stack 4", row).getByRole("button", { name: press, exact: true }).click();
    await expectRows(page, "Cue stack 4", rowsAt(cues));
    await clock.advance(WAIT_MS);
    await expectRows(page, "Cue stack 4", rowsAt(cues));
    await expectOutput(engine, debug, cue.lit);
    for (const name of ["Cue stack 3", "Cue stack 2"]) await expect(buttonOf(page, name), `${press} in the row of ${row} does not start the button of ${name}`).toHaveAttribute("aria-pressed", "false");
  }
  const end = await clock.now();
  const frames = recording.read();
  const cues = [{ ...ORANGE, fadeMs: 0 }, ...ROW_PRESSES.map(({ cue, fadeMs }) => ({ ...cue, fadeMs }))];
  const times = [before, ...pressed].map((time) => jumpOf(frames.frames, device, time));
  const steps = cues.map((_, step) => ({ cue: step, at: times[step], start: step === 0 ? BELOW : cues[step - 1].values }));
  for (const checked of stepChecks(frames, steps, end, cues)) check(checked);
  check(expectNoDroppedFrames(frames, { fixture: "Mover", channel: "Spot: Dimmer", from: before, to: end }));
  await useLayout(page, "Show");
  await expect(button).toHaveAttribute("aria-pressed", "true");

  await toggle(button, false);
  await expectOutput(engine, debug, REST);
  await expectActive(page, "Cue stack 4", null, PARENT_NOTES);
  await expectGoBack(page, "Cue stack 4", "Cue timing");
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
// GO-STARTS-STACK (FR9.2, DP9.2): the engine does Go, and the page sends one Go command for each press and keeps no list of plays. With the Fade out 2 s, Go on the stopped Cue stack 1
// starts Cue 1, and Go on the running Cue stack 1 starts Cue 2, with the same command. Go in the middle of the Fade out, after a stop from Cue 2, starts Cue 1: the colour wheel jumps,
// the UV wash comes back, and the values of Cue 1 stay when the Fade out of the old play ends. Two presses on Go in one turn of the page, from the stopped Cue stack 1, send two commands
// and start Cue 2. The command is not the command of a start, and it names no play.
// REMOVE-ONE-STEP (FR9.2, DP9.2): the engine does Remove, and the page sends one command for each press on Remove, then on a button, and keeps no list of plays. The engine refuses it while a cue
// of another cue stack refers to the cue stack: the cue stack keeps its output in each frame. Else it stops each play of the cue stack, also a play in its Fade out, and removes the cue stack in the
// same frame: the output has the values below at the first frame, with no Fade out (A 31). The test records Cue stack 5, Cue stack 6 and Cue stack 7 with the Fade out 2 s, and removes one that runs, one that
// runs again with its first play in the Fade out, and one that is in its Fade out, over Cue stack 2. The show file keeps the result: after the desk opens it again, these cue stacks are gone.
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
// CUE-REFER (Q20, M3, M4): a cue holds its own values, or it refers to a cue stack (M4). The operator records Cue stack 3 and Cue stack 4 with the Mover, sets Cue timing for
// Cue stack 4 and picks Cue stack 3 in the list "Refer to cue stack" of its options: Cue stack 4 gets Cue 2, which refers to Cue stack 3. Go to Cue 2 fades to the values of
// Cue stack 3. Remove of Cue stack 3 is refused while it runs, and it keeps on. The operator changes Cue stack 3: Record in its options adds Cue 2, and Cue 3 refers to Cue stack 2.
// Cue 2 of Cue stack 4 then plays Cue stack 3 from cue to cue, also the values of Cue stack 2, with no new Record of Cue stack 4 (M1). The engine refuses each loop of references:
// Cue stack 3 to Cue stack 4, and Cue stack 2 to Cue stack 4 or to Cue stack 3. Remove of Cue stack 2 is refused. "Used by" in Execute shows the cues that refer to each cue stack.
// The show file keeps each reference: after the desk opens it again, the options, the Used by lists, the refusals and the frames are the same. Then Remove of Cue stack 4 and of
// Cue stack 3 is possible, and the Used by lists become empty.
// CELL-NEXT-CUE (A 146): with Cue timing the cell of Cue stack 1 also has the group "Next cue" beside the group "Active cue" while the cue stack runs. It shows the cue that Go starts
// next with its note, and after the last cue the next cue is Cue 1. Before each Go the test reads the group "Next cue": Go starts that cue, also Go from Cue 3, the last cue,
// which starts Cue 1 with the frames of its Fade in at the output. A stopped cue stack and Chase timing have no group "Next cue", and the group follows a change of a note.
// (A 59) The options of a cue stack have the list "Refer to cue stack" after the button "Record". The list has the name of each other cue stack of the show. A pick of a name adds
// a cue after the last cue, and this cue refers to that cue stack, with the Fade in 0 s, the Hold 1 s and an empty note. The group of the cue shows the name of that cue stack.
// (A 60) A cue that refers to a cue stack plays that cue stack, as a step of a QLC+ chaser plays its function. The cue stack starts with Cue 1 at the frame of the start of the cue,
// and runs from cue to cue on time until the cue ends. In the Fade in of the cue, each fade channel goes in a straight line from its value at the output to the value of the cue stack.
// (A 61) The engine refuses a loop of references: the desk shows "A loop of cue stacks is not possible.". It refuses Remove of a cue stack that a cue refers to: the desk shows,
// for example, "Cue stack 4 refers to Cue stack 3.". The cue stack stays, and when it runs, it keeps on.
// (A 62) Execute has the toggle button "Used by", as in the programmer (A 30). Press it, then the button of a cue stack: the region "Used by Cue stack 3" has one line for each cue
// that refers to it, for example "Cue stack 4, Cue 2". The press does not start or stop the cue stack.
// REFER-GO-ROWS (owner, 2026-12-14 and 2026-12-17, A 147): a cue that refers to a cue stack with Cue timing waits for Go and Back of its own row. After the show file opens again,
// the operator gives Cue stack 2 a second cue, the UV wash at 40%, and sets Cue timing for Cue stack 2 and Cue stack 3. Cue stack 4 refers to Cue stack 3, and Cue stack 3 refers to
// Cue stack 2: 2 levels. The cell of Cue stack 4 gets one more row of Go and Back for each level, each with its active cue and its next cue, and a row shows only while its cue is active.
// Go and Back in a row step only its cue stack, and the cue stack waits there longer than the Hold of its cues. Go after the last cue starts Cue 1, Back on Cue 1 starts the last cue (A 56),
// and a cue stack starts with Cue 1 each time the cue that refers to it starts (A 60). A cue stack with Chase timing that a cue refers to gets no row. The test reads each frame.
// GO-LARGE (owner, 2026-12-22; product audit): the operator gives the button of Cue stack 1 2 rows. Go and Back take the extra height, Go has two thirds of the width and is filled, and Back is not filled.
// A press at the middle of the second row of the button is a press on Go: Cue stack 1 goes to Cue 2 at the output.
test("set the Timing of Cue stack 1 to Cue timing in its options: Go and Back show in its cell in Execute, Cue stack 1 stays on Cue 1 until a press on Go or Back, each press fades each channel in the Fade in of the new cue, a channel that the new cue does not hold goes to the value below, and the colour wheel jumps; each Go makes Cue stack 1 the latest, so its colour takes control from a cue stack that started later; the show file keeps the timing; set Chase timing again: Go and Back go away and Cue stack 1 runs from cue to cue on time with the Fade in and the Hold of each cue; type a Note for each cue in the options: with Cue timing the cell of Cue stack 1 shows the active cue and its note while it runs, at each Go and Back, a stopped cue stack and Chase timing show none, and the show file keeps each note; the cell also shows the next cue and its note beside the active cue, after the last cue the next cue is Cue 1, and Go starts the cue that the cell shows as next, also Go from the last cue, which starts Cue 1 at the output; pick a cue stack in the list Refer to cue stack in the options: the new cue plays the values of that cue stack, also after a change to it, the engine refuses a loop of references and Remove of a cue stack that a cue refers to, Used by in Execute shows the cues that refer to a cue stack, and the show file keeps each reference; with a Fade out of 2 s, Go on the stopped Cue stack 1 starts Cue 1, Go on the running Cue stack 1 starts Cue 2, and Go in the Fade out starts Cue 1 again, also two presses in one turn of the page, and each press sends one Go command that names no play; each press on Remove, then on a button, sends one command that names no play and removes the cue stack in one engine frame, also while it runs or fades out, and the show file keeps the result; a cue that refers to a cue stack with Cue timing waits for Go and Back of its own row: the cell of the outer cue stack gets one more row of Go and Back for each level, each with its active cue and next cue, and each row shows only while its cue is active", { tag: ["@ACTION-DECISION", "@CELL-NEXT-CUE", "@CUE-GO-BACK", "@CUE-NOTE", "@CUE-REFER", "@GO-STARTS-STACK", "@REFER-GO-ROWS", "@REMOVE-ONE-STEP", "@STACK-LABEL-FIT", "@EXECUTE-LOOK", "@GO-LARGE"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
  test.slow();
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  /** Each command that the page sends for a press on Remove, then on a button, whatever the state of the cue stack and the answer of the engine (REMOVE-ONE-STEP). */
  const removals: Command[] = [];

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(await framePeriod(ENGINE));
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

  // GO-STARTS-STACK: with the Fade out 2 s, Go starts Cue 1 on the stopped Cue stack 1, Go goes to Cue 2 on the running Cue stack 1, and Go in the Fade out starts Cue 1 again.
  // Each press sends one Go command that names no play, also two presses in one turn of the page from the stopped Cue stack 1.
  await goes(page, { engine: ENGINE, clock, recording }, debug, device.name, check, NOTES);

  // Change the note of Cue 2 and clear the note of Cue 3 in the options of Cue stack 1. Cue stack 1 does not start: the output is at rest, and its cell has no active cue.
  const edit = await optionsOf(page, "Cue stack 1");
  await setField(edit, 2, "Note", EDITED[1]);
  await setField(edit, 3, "Note", EDITED[2]);
  await expectCues(edit, withNotes(EDITED));

  // GO-LARGE: give the button of Cue stack 1 2 rows. Go and Back are higher than before. With the options closed, Go has two thirds of the width of the two, and only Go is filled.
  const steps = [stepOf(page, "Cue stack 1", "Go"), stepOf(page, "Cue stack 1", "Back")];
  const heights = async () => (await Promise.all(steps.map(boxOf))).map(({ height }) => height);
  const before = await heights();
  expect(Math.min(...before), "Go and Back of a button of 1 row are 24 px high at least").toBeGreaterThanOrEqual(24);
  const rows = edit.getByLabel("Rows", { exact: true });
  await rows.fill("2");
  await rows.press("Enter");
  await expect(rows).toHaveValue("2");
  await afterEngine(async () => (await heights()).map((height, at) => height > before[at]), { message: "Go and Back are higher on a button of 2 rows" }).toEqual([true, true]);
  await toggle(optionsButton(page), false);
  const [goBox, backBox] = await Promise.all(steps.map(boxOf));
  expect(goBox.width / (goBox.width + backBox.width), "Go has two thirds of the width of Go and Back").toBeGreaterThan(0.6);
  const [[goColours], [backColours]] = await Promise.all(steps.map((step) => coloursOf(step)));
  expect(goColours.ground, "Go is filled").toEqual(PAPER_FILL);
  expect(backColours.ground, "Back is not filled").not.toEqual(PAPER_FILL);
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
  await clock.advance(await framePeriod(ENGINE));
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await clock.advance(CUES[0].fadeMs + CUES[0].holdMs);
  await expectOutput(ENGINE, debug, CUES[0].lit);
  await expectActive(page, "Cue stack 1", 0, EDITED);
  const ahead = await clock.now();
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(ENGINE, debug, UNDER_LIT);
  await expectActive(page, "Cue stack 1", 0, EDITED);
  await expectActive(page, "Cue stack 2", null, EDITED);
  await clock.advance(CUES[0].fadeMs);

  // Press Go of Cue stack 1: Cue stack 1 becomes the latest, and its cell shows Cue 2 with its changed note. Each fade channel goes in a straight line from its value at the output
  // to Cue 2 in 1 s: the colour from the colour of Cue stack 2, the dimmers from 255 to 128 (HTP over 51 of Cue stack 2), and the UV wash to 0. The colour wheel jumps to 108.
  // GO-LARGE: the press is at the middle of the second row of the button, column 1, row 2: half of the width and 3/4 of the height of the button.
  const going = await clock.now();
  await pressInPlace(page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell", { name: "Column 1, row 2", exact: true }));
  await expectActive(page, "Cue stack 1", 1, EDITED);
  await clock.advance(2 * CUES[1].fadeMs);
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

  // CUE-REFER: record Cue stack 3 with Record in the programmer: Cue 1 with the Mover at 60% with Green 100%. Record Cue stack 4: Cue 1 with the Mover at full with Red 100% and Green 60%.
  await program(page, ENGINE, debug, GREEN.faders, GREEN.lit);
  await recordNew(page, ENGINE, debug, GREEN.lit, "Cue stack 3");
  await program(page, ENGINE, debug, ORANGE.faders, ORANGE.lit);
  await recordNew(page, ENGINE, debug, ORANGE.lit, "Cue stack 4");

  // In the options of Cue stack 4, set Cue timing. The list "Refer to cue stack" has each other cue stack. Pick Cue stack 3: Cue stack 4 gets Cue 2, which refers to Cue stack 3,
  // with the Fade in 0 s, the Hold 1 s and an empty note (A 59). Cue 1 holds its own values. Type the Fade in 0.5 s and the note "Chorus" for Cue 2. Cue stack 4 does not start.
  const parent = await optionsOf(page, "Cue stack 4");
  await expectCues(parent, [NEW_CUE]);
  await parent.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expectTiming(parent, "Cue timing");
  await referTo(parent, ["Cue stack 1", "Cue stack 2", "Cue stack 3"], "Cue stack 3");
  await expectCues(parent, [NEW_CUE, NEW_CUE]);
  await expectRefers(parent, [null, "Cue stack 3"]);
  await setField(parent, 2, "Fade in", PARENT_CUES[1].fadeIn);
  await setField(parent, 2, "Note", PARENT_CUES[1].note);
  await expectCues(parent, PARENT_CUES);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 4")).toHaveAttribute("aria-pressed", "false");
  await expectGoBack(page, "Cue stack 4", "Cue timing");
  await expectOutput(ENGINE, debug, REST);

  // Press "Used by" in Execute, then the button of each cue stack (A 62): the list of Cue stack 3 shows Cue 2 of Cue stack 4. No cue refers to Cue stack 2 or Cue stack 4.
  // The presses do not start a cue stack. Press "Used by" again: the list closes.
  await useLayout(page, "Show");
  await toggle(usedByButton(page), true);
  await expectUsedBy(page, "Cue stack 3", ["Cue stack 4, Cue 2"]);
  await expectUsedBy(page, "Cue stack 2", []);
  await expectUsedBy(page, "Cue stack 4", []);
  await toggle(usedByButton(page), false);
  await expect(page.getByRole("region", { name: /^Used by / })).toHaveCount(0);
  await expectOutput(ENGINE, debug, REST);

  // Start Cue stack 4 alone and press Go: Cue 2 plays the values of Cue stack 3, which has one cue. Each frame.
  await runsRefer(page, { engine: ENGINE, clock, recording }, debug, device.name, check, [GREEN]);

  // Start Cue stack 3 with its button. Press Remove, then the button of Cue stack 3: Cue 2 of Cue stack 4 refers to it, so the engine refuses the removal (A 61).
  // Cue stack 3 stays and keeps on, and the output does not change. Then its button stops it.
  await toggle(buttonOf(page, "Cue stack 3"), true);
  await expectOutput(ENGINE, debug, GREEN.lit);
  await clock.advance(await framePeriod(ENGINE));
  const refusing = await clock.now();
  removals.push(...(await removeRefused(page, ENGINE, "Cue stack 3", "Cue stack 4", true)));
  await expectOutput(ENGINE, debug, GREEN.lit);
  // REMOVE-ONE-STEP: the engine refuses before it stops a play, so Cue stack 3 keeps each channel in each frame of the press: no frame has a lower value.
  await clock.advance(await framePeriod(ENGINE));
  const refused = recording.read();
  for (const channel of ALL) {
    const [fixture, name] = FADES[channel];
    check(expectValue(refused, { fixture, channel: name, from: refusing, to: await clock.now(), value: GREEN.values[channel] }));
  }
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 3"), false);
  await expectOutput(ENGINE, debug, REST);

  // Change Cue stack 3 (M1): set the Mover to 40% with Green 80% and Blue 100% in the programmer, and press Record in the options of Cue stack 3: it gets Cue 2 (A 49).
  await program(page, ENGINE, debug, LIGHT_BLUE.faders, LIGHT_BLUE.lit);
  const target = await optionsOf(page, "Cue stack 3");
  await expectCues(target, [NEW_CUE]);
  await target.getByRole("button", { name: "Record", exact: true }).click();
  await expectCues(target, [NEW_CUE, NEW_CUE]);
  await useLayout(page, "Programmer");
  await expect(fixtureOf(page, "Mover")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // In the list "Refer to cue stack" of Cue stack 3, pick Cue stack 4: Cue stack 4 refers to Cue stack 3, so the engine refuses the loop and Cue stack 3 does not change (A 61).
  // Pick Cue stack 2: Cue stack 3 gets Cue 3, which refers to Cue stack 2, and the refusal goes away. Type the note "Verse" for Cue 3.
  await referTo(target, ["Cue stack 1", "Cue stack 2", "Cue stack 4"], "Cue stack 4");
  await expect(alertOf(page)).toHaveText(LOOP);
  await expectRefers(target, [null, null]);
  await referTo(target, ["Cue stack 1", "Cue stack 2", "Cue stack 4"], "Cue stack 2");
  await expect(alertOf(page)).toHaveCount(0);
  await expectRefers(target, [null, null, "Cue stack 2"]);
  await setField(target, 3, "Note", TARGET_CUES[2].note);
  await expectCues(target, TARGET_CUES);
  await toggle(optionsButton(page), false);
  await expect(buttonOf(page, "Cue stack 3")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // In the list of Cue stack 2, pick Cue stack 4, then Cue stack 3: each makes a loop of references, through 3 and through 2 cue stacks, so the engine refuses each (A 61).
  // Cue stack 2 keeps its one cue.
  const below = await optionsOf(page, "Cue stack 2");
  for (const name of ["Cue stack 4", "Cue stack 3"]) {
    await referTo(below, ["Cue stack 1", "Cue stack 3", "Cue stack 4"], name);
    await expect(alertOf(page)).toHaveText(LOOP);
    await expectRefers(below, [null]);
  }
  await expectCues(below, [NEW_CUE]);
  await toggle(optionsButton(page), false);
  await expectOutput(ENGINE, debug, REST);

  // The Used by lists follow the show live (A 62): Cue stack 2 shows Cue 3 of Cue stack 3. Press Remove, then the button of Cue stack 2: the engine refuses the removal (A 61).
  await useLayout(page, "Show");
  await toggle(usedByButton(page), true);
  await expectUsedBy(page, "Cue stack 2", ["Cue stack 3, Cue 3"]);
  await expectUsedBy(page, "Cue stack 3", ["Cue stack 4, Cue 2"]);
  await expectUsedBy(page, "Cue stack 4", []);
  await toggle(usedByButton(page), false);
  removals.push(...(await removeRefused(page, ENGINE, "Cue stack 2", "Cue stack 3", false)));
  await expectOutput(ENGINE, debug, REST);

  // Start Cue stack 4 alone and press Go: Cue 2 plays the changed Cue stack 3 from cue to cue, also Cue 3 with the values of Cue stack 2, with no new Record of Cue stack 4 (M1).
  await runsRefer(page, { engine: ENGINE, clock, recording }, debug, device.name, check, CHANGED);

  // REMOVE-ONE-STEP: record 3 more cue stacks with the Fade out 2 s. With Cue stack 2 below, remove one that runs, one that runs again with its first play in the Fade out, and one that is in its Fade out.
  await recordRemovable(page, ENGINE, debug);
  removals.push(...(await removesPlaying(page, { engine: ENGINE, clock, recording }, debug, device.name, check)));

  // The show file that holds the note "Verse" holds each change before it, also each reference. It holds none of the cue stacks that the operator removed.
  await afterFile(show, () => REMOVALS.some(({ name }) => readFileSync(show, "utf8").includes(`"${name}"`))).toBe(false);
  await afterFile(show, () => readFileSync(show, "utf8").includes(`"${TARGET_CUES[2].note}"`)).toBe(true);

  // The show file that holds Cue stack 2 holds each change before it, also the Cue timing of Cue stack 1.
  await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 2"')).toBe(true);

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

  // REMOVE-ONE-STEP: the show file has none of the cue stacks that the operator removed, and Cue stack 2 gives the same output as below them.
  for (const { name } of REMOVALS) await expect(buttonOf(page, name)).toHaveCount(0);
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(again.engine, debugAgain, BLUE_LOW);
  await toggle(buttonOf(page, "Cue stack 2"), false);
  await expectOutput(again.engine, debugAgain, REST);

  // Start Cue stack 1 alone again, and press Go, Go, Back and Back: each frame is the same as before, and its cell shows each cue with its changed note from the show file.
  await runsCues(page, again, debugAgain, device.name, check, EDITED);

  // Set Chase timing again: Go and Back go away, and each cue keeps its Fade in, its Hold and its Note. Start Cue stack 1 alone: it runs from cue to cue on time, and its cell has no active cue.
  await setTiming(page, again.engine, debugAgain, "Cue timing", "Chase timing");
  const chased = await optionsOf(page, "Cue stack 1");
  await expectCues(chased, withNotes(EDITED));
  await toggle(optionsButton(page), false);
  await runsChase(page, again, debugAgain, device.name, check);

  // CUE-REFER: the show file keeps each reference (A 60). The options of Cue stack 4 show Cue timing and Cue 2, which refers to Cue stack 3, with its Fade in and its note.
  // The options of Cue stack 3 show Cue 3, which refers to Cue stack 2, with its note. A pick of Cue stack 4 in its list is a loop, and the engine refuses it (A 61).
  const keptParent = await optionsOf(page, "Cue stack 4");
  await expectTiming(keptParent, "Cue timing");
  await expectCues(keptParent, PARENT_CUES);
  await expectRefers(keptParent, [null, "Cue stack 3"]);
  await toggle(optionsButton(page), false);
  await expectGoBack(page, "Cue stack 4", "Cue timing");
  const keptTarget = await optionsOf(page, "Cue stack 3");
  await expectTiming(keptTarget, "Chase timing");
  await expectCues(keptTarget, TARGET_CUES);
  await expectRefers(keptTarget, [null, null, "Cue stack 2"]);
  await referTo(keptTarget, ["Cue stack 1", "Cue stack 2", "Cue stack 4"], "Cue stack 4");
  await expect(alertOf(page)).toHaveText(LOOP);
  await expectRefers(keptTarget, [null, null, "Cue stack 2"]);
  await toggle(optionsButton(page), false);
  await expectOutput(again.engine, debugAgain, REST);

  // The Used by lists are the same as before (A 62), and the engine refuses Remove of Cue stack 3 (A 61).
  await useLayout(page, "Show");
  await toggle(usedByButton(page), true);
  await expectUsedBy(page, "Cue stack 2", ["Cue stack 3, Cue 3"]);
  await expectUsedBy(page, "Cue stack 3", ["Cue stack 4, Cue 2"]);
  await expectUsedBy(page, "Cue stack 4", []);
  await toggle(usedByButton(page), false);
  removals.push(...(await removeRefused(page, again.engine, "Cue stack 3", "Cue stack 4", false)));
  await expectOutput(again.engine, debugAgain, REST);

  // Start Cue stack 4 alone and press Go: each frame is the same as before, from the references in the show file.
  await runsRefer(page, again, debugAgain, device.name, check, CHANGED);

  // REFER-GO-ROWS: give Cue stack 2 a second cue with Record in its options: the UV wash at 40%. Set Cue timing for Cue stack 2: its own cell gets Go and Back (A 54).
  await program(page, again.engine, debugAgain, UV_LOW.faders, UV_LOW.lit, "UV wash");
  const lowest = await optionsOf(page, "Cue stack 2");
  await expectCues(lowest, [NEW_CUE]);
  await lowest.getByRole("button", { name: "Record", exact: true }).click();
  await expectCues(lowest, [NEW_CUE, NEW_CUE]);
  await lowest.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expectTiming(lowest, "Cue timing");
  await toggle(optionsButton(page), false);
  await useLayout(page, "Programmer");
  await expect(fixtureOf(page, "UV wash")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(again.engine, debugAgain, REST);

  // Set Cue timing for Cue stack 3, and type the Fade in 1 s for its Cue 2. Give the button of Cue stack 4 3 rows (A 33). No cue stack starts, and the desk refuses nothing.
  const middle = await optionsOf(page, "Cue stack 3");
  await middle.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expectTiming(middle, "Cue timing");
  await setField(middle, 2, "Fade in", ROW_FADE_IN);
  await expectCues(middle, ROW_TARGET_CUES);
  await expectRefers(middle, [null, null, "Cue stack 2"]);
  await toggle(optionsButton(page), false);
  const outer = await optionsOf(page, "Cue stack 4");
  const tall = outer.getByLabel("Rows", { exact: true });
  await tall.fill(TALL);
  await tall.press("Enter");
  await expect(tall).toHaveValue(TALL);
  await expect(alertOf(page)).toHaveCount(0);
  await toggle(optionsButton(page), false);
  for (const name of ["Cue stack 2", "Cue stack 3", "Cue stack 4"]) {
    await expectGoBack(page, name, "Cue timing");
    await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "false");
  }
  await expectOutput(again.engine, debugAgain, REST);

  // Start Cue stack 4 alone and press Go and Back in the row of each level: each cue stack waits for its own row, each row shows only while its cue is active. Each frame.
  await runsRows(page, again, debugAgain, device.name, check);

  // Press Remove, then the button of Cue stack 4: no cue refers to it, so the desk removes it (A 31), and the Used by list of Cue stack 3 is empty at once (A 62).
  // Then no cue refers to Cue stack 3: Remove of Cue stack 3 removes it, and the Used by list of Cue stack 2 is empty. The output stays at rest.
  for (const [name, referred] of [["Cue stack 4", "Cue stack 3"], ["Cue stack 3", "Cue stack 2"]] as const) {
    const { commands, ran } = await pressRemove(page, again.engine, name, () => expect(buttonOf(page, name)).toHaveCount(0));
    expectRemoveCommands(commands, `Remove of the stopped ${name}`);
    expect(ran, `Remove of the stopped ${name}: the engine removes it in one frame`).toBe(1);
    removals.push(...commands);
    await expect(removeButton(page)).toHaveAttribute("aria-pressed", "false");
    await expect(alertOf(page)).toHaveCount(0);
    await toggle(usedByButton(page), true);
    await expectUsedBy(page, referred, []);
    await toggle(usedByButton(page), false);
    await expectOutput(again.engine, debugAgain, REST);
  }

  // REMOVE-ONE-STEP: a press on Remove sent the same command for a cue stack that is stopped, that runs, that is in its Fade out, and that the engine refused to remove.
  expect(new Set(removals.map(nameOf)).size, "Remove sends the same command for each cue stack state").toBe(1);
});
