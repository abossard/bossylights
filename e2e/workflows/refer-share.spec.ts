import { type Clock, expect } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { framePeriod, send, sent } from "../api";
import { litOf, type Lit } from "../delta";
import { pressForOneFrame, programmerOf, showFader, useLayout } from "../layout";
import { RIGS, test, type Rig, type RigName } from "../rigs";

const OUTPUT = 1;

/** The debug mode of the output (Q50): each channel that is not 0, and whether the output sent `universes` universes. */
async function litAt(engine: string, universes: number) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length === universes * 512, lit: litOf(first, bytes) };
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

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The cell of the cue stack `name` on the grid of Execute: its button, and Go, Back and the Active cue of a cue stack with cue timing. */
const cellOf = (page: Page, name: string) =>
  page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^${name}\\b`) }) });

/** The alert of Execute: the reason that the engine gives for a refusal. */
const alertOf = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("alert");

/** The toggle button "Cue stack options" of Execute (A 27). */
const optionsButton = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });

/** The button of the fixture `name` in the programmer. */
const fixtureOf = (page: Page, name: string) => programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name, exact: true });

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Moves the fader `fader` to its end: 100%, or all its degrees. */
async function full(fader: Locator) {
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(await fader.getAttribute("aria-valuemax")));
}

/** Moves the fader `fader` in degrees to `to`: Home, then PageUp in steps of 10, or End, then PageDown in steps of 10, from the nearer end. Each step waits for the value that the engine holds. */
async function degreesTo(fader: Locator, to: number) {
  const most = Number(await fader.getAttribute("aria-valuemax"));
  const up = to <= most / 2;
  await fader.focus();
  await fader.press(up ? "Home" : "End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(up ? 0 : most));
  for (let at = up ? 10 : most - 10; up ? at <= to : at >= to; at += up ? 10 : -10) {
    await fader.press(up ? "PageUp" : "PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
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
async function type(scope: Locator, label: "Fade in" | "Hold", text: string) {
  const field = scope.getByLabel(label, { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue(text);
}

/** The group of Cue `n` in the options of a cue stack. */
const cueIn = (options: Locator, n: number) => options.getByRole("group", { name: `Cue ${n}`, exact: true });

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };

/** The output of the head of `rig` at full with no Pan and no Tilt. */
const headFull = ({ rest, head }: Rig): Lit => ({ ...rest, ...head.full });

/** The 16-bit word of `degrees` on a travel of `of` degrees, as the programmer sends it, and the 2 bytes of the word: the coarse byte and the fine byte, for example 300° of 540° is 36408, 142 and 56. */
const wordOf = (degrees: number, of: number) => Math.round((degrees * 65535) / of);
const pairOf = (word: number): [number, number] => [word >> 8, word & 255];

/** The 2 bytes of the Pan `pan` and the 2 bytes of the Tilt `tilt` at the channels of the head of `rig`. Each pair is a pair of channels. */
const turnsAt = ({ head }: Rig, [coarsePan, finePan]: [number, number], [coarseTilt, fineTilt]: [number, number]): Lit =>
  ({ [head.pan.coarse]: coarsePan, [head.pan.fine]: finePan, [head.tilt.coarse]: coarseTilt, [head.tilt.fine]: fineTilt });

/** The output of the head of `rig` when its Pan is the word `pan` and its Tilt the word `tilt`: a pair is 2 channels, and a pair of 0 shows no channel. */
const headAt = (rig: Rig, pan: number, tilt: number): Lit =>
  Object.fromEntries(Object.entries({ ...headFull(rig), ...turnsAt(rig, pairOf(pan), pairOf(tilt)) }).filter(([, value]) => value > 0));

/** The bytes of the Pan and of the Tilt on each rig, by its travel: at Cue 1, at Cue 2, half way between them, half way from Cue 2 to 0, and half way from 0 to Cue 2. */
const BYTES: Record<RigName, Record<"first" | "second" | "between" | "down" | "up", [[number, number], [number, number]]>> = {
  garage: { first: [[142, 56], [134, 188]], second: [[170, 170], [94, 80]], between: [[156, 113], [114, 134]], down: [[85, 85], [47, 40]], up: [[85, 85], [47, 40]] },
  // The words of Cue 2 are odd, 37449 and 16991: the part HALF is a little less than a half, so the way down has the higher word and the way up the lower one.
  theatre: { first: [[121, 231], [94, 208]], second: [[146, 73], [66, 95]], between: [[134, 24], [80, 152]], down: [[73, 37], [33, 48]], up: [[73, 36], [33, 47]] },
};

/** The Pan and the Tilt of Cue 1 and Cue 2 of Cue stack 1, in degrees. Cue 3 holds neither. */
const FIRST = { pan: 300, tilt: 100 };
const SECOND = { pan: 360, tilt: 70 };

/** The Fade in that the operator types for Cue 2 and Cue 3, in seconds, and half of it in milliseconds. */
const FADE_IN = "1";
const HALF_MS = 500;
/** The part of the Fade in at the last frame of this half: 30 frames of a 60th of a second in whole nanoseconds, 20 ns before the half. */
const HALF = (30 * Math.floor(1e9 / 60)) / 1e9;
/** The Fade in of Cue 1 of Cue stack 8 that the operator types, in seconds, and in milliseconds. */
const GO_FADE_IN = "2";
const GO_FADE_MS = 2000;
/** Each 0.1 s a cue of the cue stack before starts the cue stack before it. The test reads the output in the middle of a step. */
const STEP_MS = 100;

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit, { first, count } = RIGS.garage.universes) {
  expect(await litAt(engine, count)).toEqual({ first, full: true, lit });
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Presses Go or Back in the cell of the cue stack `name` in Execute. */
async function step(page: Page, name: string, press: "Go" | "Back") {
  await useLayout(page, "Show");
  await cellOf(page, name).getByRole("button", { name: press, exact: true }).click();
}

/** In the programmer, selects the fixture `head` and sets its intensity to 100%, and its Pan and its Tilt to `position` in degrees when it has one. */
async function program(page: Page, head: string, position?: { pan: number; tilt: number }) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await toggle(fixtureOf(page, head), true);
  await showFader(programmer.page(), "Intensity");
  await full(programmer.getByRole("slider", { name: "Intensity", exact: true }));
  if (position) {
    await showFader(programmer.page(), "Pan");
    await degreesTo(programmer.getByRole("slider", { name: "Pan", exact: true }), position.pan);
    await degreesTo(programmer.getByRole("slider", { name: "Tilt", exact: true }), position.tilt);
  }
}

// REFER-SHARE (M4, A 55, A 60): a Go or a Back of a cue stack with cue timing works on the channels that the cue stack had control of at the press.
// Each channel of the new cue fades from its value at the output. Each other channel that the cue stack had control of goes to the value below.
// Pan and Tilt of the Mover are a pair of 2 channels each, with one 16-bit value. A pair in the new cue fades as one value.
// A pair that is not in the new cue goes to the value below as one value. The test reads each byte of the output after half of the Fade in, in virtual time.
test("a Go and a Back of a cue stack with cue timing fade the Pan and the Tilt of the Mover as 16-bit values: a pair that the new cue holds goes from the value at the output to its value, a pair that it does not hold goes to the value below, and the other channels do not change", { tag: ["@REFER-SHARE", "@REFER-SHARE-TEST", "@THEATRE-RIG", "@BOTH-RIGS"] }, async ({ page, engine: ENGINE, on, rig, network, clock }) => {
  const { rest: REST, head, universes } = rig;
  const bytes = BYTES[on];
  const words = (position: { pan: number; tilt: number } | undefined): [number, number] => (position ? [wordOf(position.pan, head.pan.degrees), wordOf(position.tilt, head.tilt.degrees)] : [0, 0]);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output to a fake DDP device, in debug mode. The output is at rest.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST, universes);
  await clock.advance(await framePeriod(ENGINE));

  // Record Cue stack 1 with Record in the programmer: Cue 1 holds the Mover at full with Pan 300° and Tilt 100°. The output shows the 2 bytes of each pair.
  await program(page, head.name, FIRST);
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await clock.advance(await framePeriod(ENGINE));
  const first = headAt(rig, ...words(FIRST));
  expect(first).toMatchObject(turnsAt(rig, ...bytes.first));
  await expectOutput(ENGINE, debug, first, universes);
  await press(page, "Cue stack 1", false);
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, REST, universes);

  // Record Cue 2 in the options of Cue stack 1: the Mover at full with Pan 360° and Tilt 70°. Record Cue 3 with the Mover at full and no Pan and no Tilt.
  // Cue 2 and Cue 3 have a Fade in of 1 s. Cue timing: Cue stack 1 starts at Cue 1 and waits for Go.
  await program(page, head.name, SECOND);
  const options = await optionsOf(page, "Cue stack 1");
  await options.getByRole("button", { name: "Record Cue 2", exact: true }).click();
  await expect(cueIn(options, 2)).toHaveCount(1);
  await program(page, head.name);
  await optionsOf(page, "Cue stack 1");
  await options.getByRole("button", { name: "Record Cue 3", exact: true }).click();
  await expect(cueIn(options, 3)).toHaveCount(1);
  for (const n of [2, 3]) await type(cueIn(options, n), "Fade in", FADE_IN);
  await options.getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expect(options.getByRole("radio", { name: "Cue timing", exact: true })).toBeChecked();
  await press(page, "Cue stack 1", true);
  await clock.advance(await framePeriod(ENGINE));
  const second = headAt(rig, ...words(SECOND));
  expect(second).toMatchObject(turnsAt(rig, ...bytes.second));
  await expectOutput(ENGINE, debug, first, universes);
  const go = () => step(page, "Cue stack 1", "Go");
  const back = () => step(page, "Cue stack 1", "Back");

  // Go to Cue 2: Cue 2 holds the Pan and the Tilt. After half of the Fade in, each pair is half way between the 2 values, with its fine byte.
  await go();
  await clock.advance(HALF_MS);
  const half = (from: [number, number], to: [number, number]) => headAt(rig, Math.round(from[0] + (to[0] - from[0]) * HALF), Math.round(from[1] + (to[1] - from[1]) * HALF));
  await expectOutput(ENGINE, debug, half(words(FIRST), words(SECOND)), universes);
  expect(half(words(FIRST), words(SECOND))).toMatchObject(turnsAt(rig, ...bytes.between));
  await clock.advance(HALF_MS + (await framePeriod(ENGINE)));
  await expectOutput(ENGINE, debug, second, universes);

  // Go to Cue 3: Cue 3 holds neither pair. Each pair goes to the value below, 0, as one value: after half of the Fade in each is half of its value, with its fine byte.
  await go();
  await clock.advance(HALF_MS);
  await expectOutput(ENGINE, debug, half(words(SECOND), words(undefined)), universes);
  expect(half(words(SECOND), words(undefined))).toMatchObject(turnsAt(rig, ...bytes.down));
  await clock.advance(HALF_MS + (await framePeriod(ENGINE)));
  await expectOutput(ENGINE, debug, headFull(rig), universes);

  // Back to Cue 2: each pair goes from 0 at the output to its value in Cue 2, so after half of the Fade in it is half of its value.
  await back();
  await clock.advance(HALF_MS);
  await expectOutput(ENGINE, debug, half(words(undefined), words(SECOND)), universes);
  expect(half(words(undefined), words(SECOND))).toMatchObject(turnsAt(rig, ...bytes.up));
  await clock.advance(HALF_MS + (await framePeriod(ENGINE)));
  await expectOutput(ENGINE, debug, second, universes);

  // Back to Cue 1: its Fade in is 0 s, so each pair is at its value of Cue 1 at once.
  await back();
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, first, universes);
});

/** The universes 1 to 5: the garage rig with the 4 lines of the LED Matrix. */
const FIVE = { first: 1, count: 5 };

/** The 4 lines of the LED Matrix: 80 pixels each, with the 4 channels Red, Green, Blue and White of each pixel, in the universes 2 to 5. */
const LINES = [1, 2, 3, 4];
const PIXELS = 80;

/** The output of Cue 1 of Cue stack 8: the Mover at full in green. Its colour wheel goes to the nearest colour, 54 at 1/8 (A 20). */
const GREEN: Lit = { ...REST, "1/6": 255, "1/8": 54, "1/14": 255, "1/17": 255 };

/** The output when the 4 lines of the LED Matrix show red `value` and nothing else shows: Red of each pixel, the first channel of its 4. */
const redLines = (value: number): Lit => ({ ...REST, ...Object.fromEntries(LINES.flatMap((line) => Array.from({ length: PIXELS }, (_, pixel): [string, number] => [`${line + 1}/${4 * pixel + 1}`, value]))) });

/** In the options `options` of a cue stack, picks the cue stack `name` in the list Refer to cue stack with a press that is longer than one frame: a new cue refers to it. */
async function referTo(options: Locator, name: string, engine: string, clock: Clock) {
  await options.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
  await pressForOneFrame(options.getByRole("option", { name, exact: true }), engine, clock);
}

// REFER-SHARE (M4, A 55, A 60, A 61): a cue that refers to a cue stack shares the plan of that cue stack and does not copy it.
// Cue stack 1 shows red on the 320 pixels of the 4 lines of the LED Matrix. Each of the cue stacks 2 to 8 has Cue 1 with the Mover in green.
// Its Cue 2 and Cue 3 each refer to the cue stack before it. So Cue stack 8 reaches the 320 pixels in 128 ways. A copy for each way is more than 40000 pixels.
// Cue stack 8 has Cue timing. The desk keeps it, with no alert. Cue 1 of each cue stack has a Hold of 0.1 s, so each 0.1 s Cue 2 starts the cue stack before it.
// After a Go, Cue stack 1 shows red in 0.6 s. A Back goes from the output at the press: the pixels of Cue stack 1 go to the value below, and the Mover fades in to green.
test("each of the Cue stacks 2 to 8 has a Cue 1 with the Mover in green and 2 cues that refer to the cue stack before it: Cue stack 8 takes Cue timing with no alert, Go plays through the cue stacks to Cue stack 1 and shows red on the 320 pixels of the LED Matrix, and Back fades them to the value below while the Mover fades in", { tag: ["@REFER-SHARE", "@REFER-SHARE-TEST"] }, async ({ page, engine: ENGINE, network, clock }) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output to a fake DDP device, in debug mode: the universes 1 to 5 (the Mover and the LED Matrix). The output is at rest.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 5 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST, FIVE);
  await clock.advance(await framePeriod(ENGINE));

  // Record Cue stack 1 with Record in the programmer: the 4 lines of the LED Matrix in red at 100%. The output shows red on each pixel.
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  for (const line of LINES) await toggle(fixtureOf(page, `LED Matrix line ${line}`), true);
  await showFader(programmer.page(), "Red");
  await full(programmer.getByRole("slider", { name: "Red", exact: true }));
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, redLines(255), FIVE);
  await press(page, "Cue stack 1", false);
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, REST, FIVE);

  // Record the Cue stacks 2 to 8 with Record in the programmer: Cue 1 holds the Mover at full in green. In its options, Cue 1 has a Hold of 0.1 s, and 2 cues refer to the cue stack before it.
  for (let look = 2; look <= 8; look += 1) {
    await useLayout(page, "Programmer");
    await toggle(fixtureOf(page, "Mover"), true);
    await showFader(programmer.page(), "Intensity");
    await full(programmer.getByRole("slider", { name: "Intensity", exact: true }));
    await showFader(programmer.page(), "Green");
    await full(programmer.getByRole("slider", { name: "Green", exact: true }));
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await useLayout(page, "Show");
    await expect(buttonOf(page, `Cue stack ${look}`)).toHaveAttribute("aria-pressed", "true");
    await press(page, `Cue stack ${look}`, false);
    const options = await optionsOf(page, `Cue stack ${look}`);
    await type(cueIn(options, 1), "Hold", "0.1");
    await referTo(options, `Cue stack ${look - 1}`, ENGINE, clock);
    await expect(cueIn(options, 2)).toHaveCount(1);
    await referTo(options, `Cue stack ${look - 1}`, ENGINE, clock);
    await expect(cueIn(options, 3)).toHaveCount(1);
    await expect(alertOf(page)).toHaveCount(0);
  }
  await clock.advance(await framePeriod(ENGINE));
  await expectOutput(ENGINE, debug, REST, FIVE);

  // Cue stack 8: Cue 1 has a Fade in of 2 s, and Cue timing. The desk keeps it with no alert. Cue stack 8 starts at Cue 1: the Mover fades in to green.
  const options = await optionsOf(page, "Cue stack 8");
  await type(cueIn(options, 1), "Fade in", GO_FADE_IN);
  await options.getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expect(options.getByRole("radio", { name: "Cue timing", exact: true })).toBeChecked();
  await expect(alertOf(page)).toHaveCount(0);
  await press(page, "Cue stack 8", true);
  await clock.advance(GO_FADE_MS + (await framePeriod(ENGINE)));
  await expectOutput(ENGINE, debug, GREEN, FIVE);

  // Go: Cue 2 of Cue stack 8 starts Cue stack 7 with its Cue 1: the Mover stays in green. Each 0.1 s Cue 2 of the cue stack before starts the cue stack before it,
  // so after 0.6 s Cue stack 1 shows red on the 320 pixels, and the Mover has no value from a cue.
  await step(page, "Cue stack 8", "Go");
  await clock.advance(STEP_MS * 0.5);
  await expectOutput(ENGINE, debug, GREEN, FIVE);
  await clock.advance(STEP_MS * 6.5);
  await expectOutput(ENGINE, debug, redLines(255), FIVE);

  // Cue 2 of Cue stack 7 ends after 1 s, and Cue 3 starts Cue stack 6 again with its Cue 1: the Mover is green again, and the 320 pixels have no value.
  // At 2 s Cue stack 1 shows red again.
  await clock.advance(STEP_MS * 4.5);
  await expectOutput(ENGINE, debug, GREEN, FIVE);
  await clock.advance(STEP_MS * 8.5);
  await expectOutput(ENGINE, debug, redLines(255), FIVE);

  // Back: Cue 1 has a Fade in of 2 s. The 320 pixels of Cue stack 1 go from red 255 to the value below, 0: after 0.5 s they have 191, which is 25% of the Fade in less.
  // The Mover goes from the value below to green in the same time: 64 is 25% of 255. The colour wheel jumps at once. After the Fade in the output is Cue 1.
  await step(page, "Cue stack 8", "Back");
  await clock.advance(HALF_MS);
  await expectOutput(ENGINE, debug, { ...redLines(191), "1/6": 64, "1/8": 54, "1/14": 64, "1/17": 64 }, FIVE);
  await clock.advance(GO_FADE_MS - HALF_MS + (await framePeriod(ENGINE)));
  await expectOutput(ENGINE, debug, GREEN, FIVE);
});
