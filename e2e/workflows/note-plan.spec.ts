import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { framePeriod, send, sent } from "../api";
import { expectFade, expectUnchanged, expectValue, timeOf } from "../checks";
import type { Frame } from "../frames";
import { useLayout } from "../layout";

const OUTPUT = 1;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** Cue 1 of Cue stack 1: the Mover at full with Red 100%. The nearest colour of the wheel is Red: 18 at 1/8. */
const RED: Lit = { "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255, "1/21": 5 };
/** Cue 2 of Cue stack 1: the Mover at full with Blue 100%. The nearest colour of the wheel is Blue: 72 at 1/8. */
const BLUE: Lit = { "1/6": 255, "1/8": 72, "1/14": 255, "1/18": 255, "1/21": 5 };

/** The Hold of each cue of Cue stack 1, in seconds as the operator types it, and in milliseconds. */
const HOLD = "0.5";
const HOLD_MS = 500;
/** The Fade out of Cue stack 1 before the change and after it, as the operator types it, and the time of the longer one in milliseconds. */
const FADE_OUT_BEFORE = "1";
const FADE_OUT_AFTER = "2";
const FADE_OUT_MS = 2000;
/** The output has its last value from this time after the end of a fade. */
const SETTLED_MS = 100;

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
  expect(await litAt(engine)).toEqual({ first: 1, full: true, lit });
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

/** The place of the Spot: Dimmer of the Mover, 1/6, in the bytes of a frame. */
const SPOT = 5;

/** The time of the first frame of `device` after the time `after` in which the Spot: Dimmer of the Mover is not `from`. */
function spotChange(frames: Frame[], device: string, after: number, from: number): number {
  const changed = frames.find((frame) => frame.device === device && timeOf(frame) > after && frame.channels[SPOT] !== from);
  if (!changed) throw new Error(`The Spot: Dimmer did not change from ${from} after ${after} ms.`);
  return timeOf(changed);
}

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The cell of the cue stack `name` on the grid of Execute: its button, and Go, Back and the Active cue of a cue stack with cue timing. */
const cellOf = (page: Page, name: string) =>
  page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^${name}\\b`) }) });

/** The toggle button "Cue stack options" of Execute (A 27). */
const optionsButton = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });

/** The button of the Mover in the programmer. */
const moverOf = (page: Page) => page.getByRole("region", { name: "Programmer" }).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true });

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Moves the fader `name` of the programmer to its end: 100%. */
async function full(programmer: Locator, name: string) {
  const fader = programmer.getByRole("slider", { name, exact: true });
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(await fader.getAttribute("aria-valuemax")));
}

/** In the programmer, selects the Mover and sets its intensity and the colour fader `colour` to 100%. */
async function program(page: Page, colour: "Red" | "Green" | "Blue") {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer" });
  await toggle(moverOf(page), true);
  await full(programmer, "Intensity");
  await full(programmer, colour);
}

/** Presses "Cue stack options", then the button of the cue stack `name`: its options show, and the cue stack does not start or stop (A 27). */
async function optionsOf(page: Page, name: string) {
  await useLayout(page, "Show");
  if ((await optionsButton(page).getAttribute("aria-pressed")) !== "true") await toggle(optionsButton(page), true);
  await buttonOf(page, name).click();
  const options = page.getByRole("region", { name: `Options of ${name}`, exact: true });
  await expect(options).toHaveCount(1);
  return options;
}

/** Closes the options of cue stacks, then presses the button of the cue stack `name`: it starts when `pressed`, and it stops with its Fade out when not. */
async function press(page: Page, name: string, pressed: boolean) {
  await useLayout(page, "Show");
  if ((await optionsButton(page).getAttribute("aria-pressed")) === "true") await toggle(optionsButton(page), false);
  await toggle(buttonOf(page, name), pressed);
}

/** Types `text` in the field `label` of `scope` and presses Enter. The field keeps the text. */
async function type(scope: Locator, label: "Note" | "Hold" | "Fade out", text: string) {
  const field = scope.getByLabel(label, { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue(text);
}

/** The group of Cue `n` in the options of a cue stack. */
const cueIn = (options: Locator, n: number) => options.getByRole("group", { name: `Cue ${n}`, exact: true });

/** The text of the Active cue of the cell `cell`. */
const activeOf = (cell: Locator) => cell.getByRole("group", { name: "Active cue", exact: true });

/** The Next cue of the cell `cell`: it shows beside the Active cue (A 146). */
const nextOf = (cell: Locator) => cell.getByRole("group", { name: "Next cue", exact: true });

// NOTE-PLAN (M9, A 52, A 57): the plan of a cue stack keeps no note, and keeps the Fade out only for the order One time, for the stop after one round.
// A change of a note, or of a Fade out in another order, does not compile the plans again: the cue stack that plays goes on with the output that it had,
// and a stop takes the new Fade out. In the order One time the Fade out is in the plan, so the plan of the cue stack that plays changes with it:
// the stop after one round takes the new Fade out. The test reads each frame of a fake DDP device in virtual time, and the debug mode of the output.
test("change the Note of a cue and the Fade out of a cue stack while it plays: a Note of a cue with cue timing changes the Active cue and not the output, also in a cue that refers to another cue stack; a Fade out in the order Loop is the time of the next Stop; a Fade out in the order One time is the time of the stop after one round", { tag: ["@CELL-NEXT-CUE", "@NOTE-PLAN", "@NOTE-PLAN-TEST"] }, async ({ page, engine: ENGINE, network, clock, recording, check }) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output to a fake DDP device, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(await framePeriod(ENGINE));
  await recording.mark();

  // Record Cue stack 1 with Record in the programmer: Cue 1 is Red. Its button stops it at once, with its Fade out of 0 s.
  await program(page, "Red");
  await page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, RED);
  await useLayout(page, "Show");
  await press(page, "Cue stack 1", false);
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, REST);
  const running = page.getByRole("region", { name: "Running" });

  // Record Cue stack 2 with Record in the programmer: Cue 1 is Green. In its options, set Cue timing, and pick Cue stack 1 in Refer to cue stack: Cue 2 refers to Cue stack 1,
  // which has one cue. Go from Cue 1 to Cue 2: Cue stack 1 plays through the reference, and the output is Red.
  await program(page, "Green");
  await page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "true");
  const second = await optionsOf(page, "Cue stack 2");
  await second.getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expect(second.getByRole("radio", { name: "Cue timing", exact: true })).toBeChecked();
  await second.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
  await second.getByRole("option", { name: "Cue stack 1", exact: true }).click();
  await expect(cueIn(second, 2)).toHaveCount(1);
  await cellOf(page, "Cue stack 2").getByRole("button", { name: "Go", exact: true }).click();
  await clock.advance(await framePeriod(ENGINE));
  await expect(activeOf(cellOf(page, "Cue stack 2"))).toHaveText("Cue 2");
  await expect(nextOf(cellOf(page, "Cue stack 2"))).toHaveText("Cue 1");
  await expectOutput(ENGINE, debug, RED);
  await useLayout(page, "Show");

  // Type a Note in the cue that refers, while it plays. The Active cue shows it. Each frame has the same output as before.
  const beforeRefer = await clock.now();
  await type(cueIn(second, 2), "Note", "Solo");
  await clock.advance(2 * HOLD_MS);
  await expect(activeOf(cellOf(page, "Cue stack 2"))).toHaveText("Cue 2: Solo");
  await expect(nextOf(cellOf(page, "Cue stack 2"))).toHaveText("Cue 1");
  await expectOutput(ENGINE, debug, RED);
  await useLayout(page, "Show");
  const afterRefer = await clock.now();
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer", "Red", "Color wheel"]) check(expectUnchanged(recording.read(), { fixture: "Mover", channel, from: beforeRefer, to: afterRefer }));

  // Stop Cue stack 2 in Running: its Fade out is 0 s, so the output is at rest at once.
  await running.getByRole("button", { name: "Stop", exact: true }).click();
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, REST);
  await useLayout(page, "Show");

  // The programmer has Blue, and Record in the options of Cue stack 1 stores it as Cue 2. Each cue has a Hold of 0.5 s.
  await program(page, "Blue");
  const options = await optionsOf(page, "Cue stack 1");
  await options.getByRole("button", { name: "Record", exact: true }).click();
  await expect(cueIn(options, 2)).toHaveCount(1);
  for (const n of [1, 2]) await type(cueIn(options, n), "Hold", HOLD);
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, REST);

  // Cue timing: Cue stack 1 starts at Cue 1 and waits for Go. It plays: the output is Red.
  await useLayout(page, "Show");
  await options.getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expect(options.getByRole("radio", { name: "Cue timing", exact: true })).toBeChecked();
  await press(page, "Cue stack 1", true);
  await clock.advance(await framePeriod(ENGINE));
  const first = cellOf(page, "Cue stack 1");
  await expectOutput(ENGINE, debug, RED);
  await optionsOf(page, "Cue stack 1");

  // Type a Note in Cue 1 and in Cue 2 while Cue stack 1 plays. The Active cue shows the Note of Cue 1. Each frame has the output of Cue 1, before and after the change.
  const beforeNote = await clock.now();
  await type(cueIn(options, 1), "Note", "Verse");
  await type(cueIn(options, 2), "Note", "Chorus");
  await clock.advance(2 * HOLD_MS);
  await expect(activeOf(first)).toHaveText("Cue 1: Verse");
  await expect(nextOf(first)).toHaveText("Cue 2: Chorus");
  await expectOutput(ENGINE, debug, RED);
  await useLayout(page, "Show");
  const afterNote = await clock.now();
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer", "Red", "Color wheel"]) {
    const value = channel === "Color wheel" ? 18 : 255;
    check(expectValue(recording.read(), { fixture: "Mover", channel, from: beforeNote, to: afterNote, value }));
  }

  // Go: Cue 2 plays with its Note, and the output is Blue.
  await first.getByRole("button", { name: "Go", exact: true }).click();
  await clock.advance(await framePeriod(ENGINE));
  await expect(activeOf(first)).toHaveText("Cue 2: Chorus");
  await expect(nextOf(first)).toHaveText("Cue 1: Verse");
  await expectOutput(ENGINE, debug, BLUE);
  await useLayout(page, "Show");

  // Stop Cue stack 1 in Running: its Fade out is 0 s, so the output is at rest at once.
  await running.getByRole("button", { name: "Stop", exact: true }).click();
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, REST);
  await useLayout(page, "Show");

  // Chase timing and the order Loop for Cue stack 1, with the Fade out 1 s. It plays Cue 1 and Cue 2 again and again, with the Spot at full.
  await optionsOf(page, "Cue stack 1");
  await options.getByRole("radio", { name: "Chase timing", exact: true }).click();
  await expect(options.getByRole("radio", { name: "Chase timing", exact: true })).toBeChecked();
  await type(options, "Fade out", FADE_OUT_BEFORE);
  await press(page, "Cue stack 1", true);
  await clock.advance(2 * HOLD_MS);
  await optionsOf(page, "Cue stack 1");

  // Change the Fade out to 2 s while Cue stack 1 plays, then press Stop in Running. The Fade out takes the new time: the Spot goes in a straight line from full to 0
  // in 2 s from the frame of the press. A Fade out of 1 s gives 0 after 1 s, so it fails this check.
  const beforeLoop = await clock.now();
  await type(options, "Fade out", FADE_OUT_AFTER);
  await clock.advance(await framePeriod(ENGINE));
  await running.getByRole("button", { name: "Stop", exact: true }).click();
  await clock.advance(FADE_OUT_MS + SETTLED_MS + 2 * (await framePeriod(ENGINE)));
  const afterLoop = await clock.now();
  const stopLoop = spotChange(recording.read().frames, device.name, beforeLoop, 255);
  check(expectValue(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: beforeLoop, to: stopLoop - 1, value: 255 }));
  check(expectFade(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: stopLoop, to: stopLoop + FADE_OUT_MS, start: 255, end: 0, tolerance: { frames: 1, value: 1 } }));
  check(expectValue(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: stopLoop + FADE_OUT_MS + SETTLED_MS, to: afterLoop, value: 0 }));
  await expectOutput(ENGINE, debug, REST);
  await useLayout(page, "Show");

  // The order One time with the Fade out 1 s: Cue stack 1 plays Cue 1 and Cue 2 once, one round of 2 Holds, and stops by itself with its Fade out. Change the Fade out to 2 s
  // while it plays. The Fade out in its plan takes the new time: after the round the Spot goes in a straight line from full to 0 in 2 s, and Cue stack 1 stops.
  await optionsOf(page, "Cue stack 1");
  await type(options, "Fade out", FADE_OUT_BEFORE);
  await options.getByRole("radio", { name: "One time", exact: true }).click();
  await expect(options.getByRole("radio", { name: "One time", exact: true })).toBeChecked();
  await clock.advance(await framePeriod(ENGINE));
  const beforeOne = await clock.now();
  await press(page, "Cue stack 1", true);
  await optionsOf(page, "Cue stack 1");
  await clock.advance(HOLD_MS / 2);
  await type(options, "Fade out", FADE_OUT_AFTER);
  await clock.advance(2 * HOLD_MS + FADE_OUT_MS + SETTLED_MS + 2 * (await framePeriod(ENGINE)));
  const afterOne = await clock.now();
  const startOne = spotChange(recording.read().frames, device.name, beforeOne, 0);
  const stopOne = startOne + 2 * HOLD_MS;
  check(expectValue(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: startOne, to: stopOne - 100, value: 255 }));
  check(expectFade(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: stopOne, to: stopOne + FADE_OUT_MS, start: 255, end: 0, tolerance: { frames: 1, value: 1 } }));
  check(expectValue(recording.read(), { fixture: "Mover", channel: "Spot: Dimmer", from: stopOne + FADE_OUT_MS + SETTLED_MS, to: afterOne, value: 0 }));
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);
});
