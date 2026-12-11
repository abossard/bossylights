import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync } from "node:fs";
import { send, sent } from "../api";
import { barControls, useLayout } from "../layout";

const OUTPUT = 12;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The name of the colour palette. */
const PALETTE = "Orange";

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/**
 * The Strobe of the garage rig (Q58) at 1/81 to 1/87, with Red at 1/81, Green at 1/82 and Blue at 1/83, at Red 100% and Green 60%.
 * It has no dimmer channel and the programmer holds no intensity for it, so the colour goes to the output unchanged (A 19): 255 at 1/81 and 153 at 1/82.
 */
const STROBE: Lit = { ...REST, "1/81": 255, "1/82": 153 };
/** The palette on the Ball at 1/31 to 1/79: the same colour on each of its 10 LEDs (M8), 255 on the red channel and 153 on the green channel, from 1/38 in steps of 4. */
const BALL: Lit = { ...STROBE, ...Object.fromEntries(Array.from({ length: 10 }, (_, led): [string, number][] => [[`1/${38 + 4 * led}`, 255], [`1/${39 + 4 * led}`, 153]]).flat()) };
/**
 * The palette on the Mover at 1/1 to 1/23: the Wash mixes the colour, 255 at 1/16 and 153 at 1/17. The colour wheel of the Spot goes to the nearest colour,
 * Orange, 36 at 1/8 (A 20). The colour macro of the Wash stays at 5 at 1/21.
 */
const MOVER: Lit = { ...BALL, "1/8": 36, "1/16": 255, "1/17": 153 };
/** The Strobe with its own colour, Red 100% and Green 100%: 255 at 1/81 and 1/82. The Ball and the Mover keep the colour of the palette. */
const OWN: Lit = { ...MOVER, "1/82": 255 };
/**
 * The new colour of the palette, Blue 100%, at the Ball and the Mover: 255 on the blue channel of each LED of the Ball, from 1/40 in steps of 4,
 * and 255 at 1/18 of the Wash. The colour wheel of the Spot goes to Blue, 72 at 1/8 (A 20). The Strobe keeps its own colour, 255 at 1/81 and 1/82.
 */
const BLUE: Lit = { ...REST, "1/81": 255, "1/82": 255, ...Object.fromEntries(Array.from({ length: 10 }, (_, led): [string, number] => [`1/${40 + 4 * led}`, 255])), "1/8": 72, "1/18": 255 };
/** The name of the second colour palette. */
const SEA = "Sea";
/**
 * The colour Green 100% on the palette Orange, after the desk opens the show file again: 255 on the green channel of each LED of the Ball, from 1/39 in steps of 4,
 * and 255 at 1/17 of the Wash. The colour wheel of the Spot goes to Green, 54 at 1/8 (A 20). The Strobe keeps its own colour, 255 at 1/81 and 1/82.
 */
const GREEN: Lit = { ...REST, "1/81": 255, "1/82": 255, ...Object.fromEntries(Array.from({ length: 10 }, (_, led): [string, number] => [`1/${39 + 4 * led}`, 255])), "1/8": 54, "1/17": 255 };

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

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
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

// PALETTE-COLOUR (Q21, M8): the operator sets a colour on the Strobe in the programmer: Red 100% and Green 60%. The operator types the name Orange
// in "Palette name" and presses "Store colour palette". The palette button Orange shows in "Colour palettes" in the programmer.
// A colour palette holds one general value (M8), so it gives the same colour to each fixture and each head that you apply it to.
// A tap on the Ball selects it, and a press on the palette button gives each of the 10 LEDs of the Ball the colour of the palette.
// A tap on the Mover starts a new selection (A 7), and the palette button gives the Mover the colour: the Wash mixes it, and the colour wheel
// of the Spot goes to the nearest colour (A 20). A fixture that is not selected does not change.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 24) The programmer has the field "Palette name" and the button "Store colour palette", as "Group name" and "Store group". The button of each
// colour palette shows in "Colour palettes" in the programmer, with the name of the palette, as a palette in the Colour window of MagicQ.
// "Store colour palette" stores the colour of the selected fixture. The programmer keeps its values, as Record of a palette in MagicQ, so the output does not change.
// PALETTE-IN-CUE (Q21, M8): the Ball and the Mover have the colour of the palette Orange, and the Strobe gets its own colour. Record stores the cue in
// Cue stack 1, and the cue refers to the palette at the Ball and the Mover (Q21). The cue holds the own colour of the Strobe (M4). The operator then stores
// a new colour, Blue 100%, on the palette Orange from the LED Matrix line 1, which is in universe 2 (A 25). The running cue stack sends the new colour
// at the Ball and the Mover at once, and the Strobe keeps its own colour. A stop and a new start of the cue stack give the new colour again.
// PALETTE-SHOW-FILE (Q21, M8): the operator stores a second colour palette, Sea, from the LED Matrix line 1, and stops Cue stack 1. The engine saves the palettes
// into the show file. A new engine opens that show file: the palette buttons Orange and Sea show in the order that the operator made them, and Cue stack 1
// sends the colour of the palette Orange. The cue still refers to the palette Orange: a new colour, Green 100%, on Orange gives the running cue stack the new colour.
test("set a colour on the Strobe in the programmer and store it as the colour palette Orange: the palette button shows. Select the Ball and press the palette button: the output sends the colour on each LED of the Ball. Select the Mover and press it: the Mover mixes the colour, and its colour wheel goes to the nearest colour. Press Record: the cue refers to the palette. Store a new colour on the palette Orange: the output of the running cue stack sends the new colour. The show file keeps the palettes and the palette that the cue refers to", { tag: ["@PALETTE-COLOUR", "@PALETTE-IN-CUE", "@PALETTE-SHOW-FILE"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debug, REST);

    // The programmer has no colour palette yet.
    await useLayout(page, "Programmer");
    const programmer = page.getByRole("region", { name: "Programmer" });
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    const strobe = fixtures.getByRole("button", { name: "Strobe", exact: true });
    const ball = fixtures.getByRole("button", { name: "Ball", exact: true });
    const mover = fixtures.getByRole("button", { name: "Mover", exact: true });
    const palettes = programmer.getByRole("group", { name: "Colour palettes", exact: true });
    await expect(palettes.getByRole("button")).toHaveCount(0);

    // Select the Strobe and set Red 100% and Green 60%: 255 at 1/81 and 153 at 1/82.
    await toggle(strobe, true);
    await faderTo(programmer, "Red", 100);
    await faderTo(programmer, "Green", 60);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: STROBE });
    await expectLit(debug, STROBE);

    // Type the name Orange and store the colour as a colour palette. The palette button Orange shows. The desk does not refuse it.
    await useLayout(page, "Programmer");
    await programmer.getByLabel("Palette name", { exact: true }).fill(PALETTE);
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    const orange = palettes.getByRole("button", { name: PALETTE, exact: true });
    await expect(orange).toHaveCount(1);
    await expect(orange).toContainText(PALETTE);
    await expect(palettes.getByRole("button")).toHaveCount(1);

    // The programmer keeps its values (A 24): the output does not change.
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: STROBE });
    await expectLit(debug, STROBE);

    // A tap on the Ball starts a new selection (A 7). The selection alone does not change the output.
    await useLayout(page, "Programmer");
    await toggle(ball, true);
    await expect(strobe).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: STROBE });

    // Press the palette button: each of the 10 LEDs of the Ball gets the colour of the palette, 255 on red and 153 on green. The Mover does not change.
    await orange.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: BALL });
    await expectLit(debug, BALL);

    // A tap on the Mover starts a new selection (A 7). Press the palette button: the Wash mixes the colour, and the colour wheel goes to Orange, 36 at 1/8.
    // The Ball and the Strobe keep the colour.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await orange.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVER });
    await expectLit(debug, MOVER);

    // PALETTE-IN-CUE: a tap on the Strobe starts a new selection (A 7). Green 100% gives the Strobe its own colour, Red 100% and Green 100%: 255 at 1/81 and 1/82.
    await useLayout(page, "Programmer");
    await toggle(strobe, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await faderTo(programmer, "Green", 100);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: OWN });
    await expectLit(debug, OWN);

    // Press Record: the desk stores the cue in the new cue stack "Cue stack 1", and Cue stack 1 runs, so its button in Execute is pressed.
    // The programmer releases the values and clears the selection (A 17). The output does not change (M12).
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await useLayout(page, "Show");
    const stack = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
    await expect(stack).toHaveCount(1);
    await expect(stack).toHaveAttribute("aria-pressed", "true");
    await useLayout(page, "Programmer");
    for (const button of [strobe, ball, mover]) await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: OWN });
    await expectLit(debug, OWN);

    // A tap on the LED Matrix line 1 selects it. Blue 100% gives it Red 0%, Green 0% and Blue 100% (A 15). It is in universe 2, so the output of universe 1 does not change.
    await useLayout(page, "Programmer");
    const line = fixtures.getByRole("button", { name: "LED Matrix line 1", exact: true });
    await toggle(line, true);
    await faderTo(programmer, "Blue", 100);
    await expect(programmer.getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await expect(programmer.getByRole("slider", { name: "Green", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: OWN });
    await expectLit(debug, OWN);

    // Type the name Orange and store the new colour on the palette Orange (A 25). The desk does not refuse it, and it makes no second palette button.
    await useLayout(page, "Programmer");
    await programmer.getByLabel("Palette name", { exact: true }).fill(PALETTE);
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(orange).toHaveCount(1);
    await expect(palettes.getByRole("button")).toHaveCount(1);

    // The cue refers to the palette, so the running cue stack sends the new colour at the Ball and the Mover: 255 on the blue channel of each LED of the Ball,
    // 255 at 1/18 of the Wash, and the colour wheel at Blue, 72 at 1/8. The Strobe keeps the own colour of the cue. Cue stack 1 still runs.
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: BLUE });
    await expectLit(debug, BLUE);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");

    // Press the button of Cue stack 1: it stops. The programmer holds no value in universe 1, so only the colour macro of the Mover stays, 5 at 1/21.
    await toggle(stack, false);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debug, REST);

    // Press it again: the cue stack starts with the new colour of the palette.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: BLUE });
    await expectLit(debug, BLUE);

    // PALETTE-SHOW-FILE: the LED Matrix line 1 is still selected. Green 100% gives it Blue 100% and Green 100%. It is in universe 2, so the output of universe 1 does not change.
    await useLayout(page, "Programmer");
    await expect(line).toHaveAttribute("aria-pressed", "true");
    await faderTo(programmer, "Green", 100);
    await expect(programmer.getByRole("slider", { name: "Blue", exact: true })).toHaveAttribute("aria-valuenow", "100");
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: BLUE });

    // Type the name Sea and store the colour as a second colour palette. The palette button Sea shows after Orange.
    await programmer.getByLabel("Palette name", { exact: true }).fill(SEA);
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toContainText([PALETTE, SEA]);

    // Press the button of Cue stack 1: it stops, and only 5 at 1/21 stays.
    await useLayout(page, "Show");
    await toggle(stack, false);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debug, REST);

    // The engine saves in the background, and each save holds each change before it. When the show file holds the palette Sea, it also holds the new colour of
    // the palette Orange and the cue that refers to it. The desk opens a copy of that show file in a new engine. All cue stacks are stopped, so the output is at rest.
    await expect.poll(() => readFileSync(show, "utf8").includes(`"${SEA}"`)).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await expect.poll(() => litAt(AGAIN)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debugAgain, REST);

    // The show file keeps the palettes: the palette buttons Orange and Sea show in "Colour palettes", in the order that the operator made them.
    await useLayout(page, "Programmer");
    await expect(palettes.getByRole("button")).toHaveCount(2);
    await expect(palettes.getByRole("button")).toContainText([PALETTE, SEA]);

    // Press the button of Cue stack 1: the cue stack starts, and the output sends the colour of the palette Orange at the Ball and the Mover, and the own colour of the Strobe.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await expect.poll(() => litAt(AGAIN)).toEqual({ first: 1, full: true, lit: BLUE });
    await expectLit(debugAgain, BLUE);

    // The show file keeps the palette that the cue refers to. Select the LED Matrix line 1 and set Green 100%: it gets Red 0%, Green 100% and Blue 0%.
    // Store this colour on the palette Orange. The desk makes no third palette button.
    await useLayout(page, "Programmer");
    await toggle(line, true);
    await faderTo(programmer, "Green", 100);
    await expect(programmer.getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await expect(programmer.getByRole("slider", { name: "Blue", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await programmer.getByLabel("Palette name", { exact: true }).fill(PALETTE);
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toHaveCount(2);

    // The running cue stack sends the new colour at the Ball and the Mover: 255 on the green channel of each LED of the Ball, 255 at 1/17 of the Wash,
    // and the colour wheel at Green, 54 at 1/8. The Strobe keeps the own colour of the cue. The palette Sea does not change the cue.
    await expect.poll(() => litAt(AGAIN)).toEqual({ first: 1, full: true, lit: GREEN });
    await expectLit(debugAgain, GREEN);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");
  } finally {
    udp.close();
  }
});

/** The second Beam Ball, which the operator adds at 1/100 from the fixture library, in its mode with 49 channels. Its button has the name of its model. */
const SECOND = { maker: "Stairville", model: "Beam Ball 100 Quad LED", mode: "49-Channel", address: 100 };
/** The name of the position palette. */
const POSITION = "Drums";
/** The name of the second position palette. */
const BASS = "Bass";

/**
 * A pan or tilt in degrees gives the 16-bit value round(d × 65535 / travel): its high byte on the coarse channel, its low byte on the fine channel (A 9).
 * The Mover has a pan of 540° and a tilt of 190°. A Beam Ball has a pan of 540° and a tilt of 360°. The fixed positions of its tilt are the bytes 0 to 191,
 * so its tilt goes out as round(value × 49151 / 65535).
 * The second Ball at 60° pan and 50° tilt: 7282 (28, 114) at 1/100 and 1/101, and 6826 (26, 170) at 1/102 and 1/103. The output at rest has only 5 at 1/21.
 */
const SECOND_OWN: Lit = { ...REST, "1/100": 28, "1/101": 114, "1/102": 26, "1/103": 170 };
/** The Mover at 500° pan and 150° tilt: 60681 (237, 9) at 1/1 and 1/2, and 51738 (202, 26) at 1/3 and 1/4. */
const MOVER_AT: Lit = { ...SECOND_OWN, "1/1": 237, "1/2": 9, "1/3": 202, "1/4": 26 };
/** The Ball at 40° pan and 330° tilt: 4854 (18, 246) at 1/31 and 1/32, and 45055 (175, 255) at 1/33 and 1/34. These are the positions of the palette Drums. */
const STORED: Lit = { ...MOVER_AT, "1/31": 18, "1/32": 246, "1/33": 175, "1/34": 255 };
/** The new positions of the palette Drums: the Mover at 50° pan and 30° tilt, 6068 (23, 180) and 10348 (40, 108). The Ball at 520° pan and 20° tilt, 63108 (246, 132) and 2731 (10, 171). */
const MOVED: Lit = { ...SECOND_OWN, "1/1": 23, "1/2": 180, "1/3": 40, "1/4": 108, "1/31": 246, "1/32": 132, "1/33": 10, "1/34": 171 };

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

/** Sets the pan and the tilt of the selected fixture in the programmer, in degrees. */
async function positionOf(programmer: Locator, pan: number, tilt: number) {
  await degreesTo(programmer.getByRole("slider", { name: "Pan", exact: true }), pan);
  await degreesTo(programmer.getByRole("slider", { name: "Tilt", exact: true }), tilt);
}

// PALETTE-POSITION (Q21, M8): the operator adds a second Beam Ball at 1/100 and gives it its own position in the programmer, 60° pan and 50° tilt.
// The operator sets the Mover to 500° pan and 150° tilt, and the Ball to 40° pan and 330° tilt. With the Mover and the Ball selected, the operator types
// the name Drums in "Palette name" and presses "Store position palette". The palette button Drums shows in "Position palettes".
// A position palette holds the position of each head (M8). Release of the Mover and the Ball gives them pan and tilt 0.
// With the Mover, the Ball and the second Ball selected, a press on Drums sends the Mover and the Ball each to its own position.
// The second Ball is not in the palette, so it does not change. Record stores the cue in Cue stack 1, and the cue refers to the palette (Q21).
// The operator stores new positions of the Mover and the Ball on the palette Drums and releases them: the running cue stack sends the new positions.
// The decision for a missing decision, in DECISIONS.md:
// (A 26) The programmer has the button "Store position palette" next to "Store colour palette". It stores the pan and tilt of each selected fixture, as Record of
// a position palette in MagicQ stores each head. The button of each position palette shows in "Position palettes" in the programmer. A press on it gives each
// selected fixture that is in the palette its own position. "Store position palette" with the name of a position palette that exists stores the new positions on that palette, as (A 25).
// PALETTE-SHOW-FILE (Q21, M8): the operator stores the position of the second Ball as a second position palette, Bass, and stops Cue stack 1. The engine saves
// the palettes into the show file. A new engine opens that show file: the palette buttons Drums and Bass show in the order that the operator made them, and Cue stack 1
// sends the positions of the palette Drums. The cue still refers to the palette Drums: new positions on Drums give the running cue stack the new positions.
test("store the positions of the Mover and the Ball as the position palette Drums: the palette button shows. Release them, select them with a second Ball and press the palette button: the Mover and the Ball each go to their own position, and the second Ball does not change. Press Record: the cue refers to the palette. Store new positions on the palette Drums: the output of the running cue stack sends the new positions. The show file keeps the palettes and the palette that the cue refers to", { tag: ["@PALETTE-POSITION", "@PALETTE-SHOW-FILE"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });

    // PATCH-ADD-GRID: select the free cell 1/100 and add the second Ball from the fixture library there, in its mode with 49 channels. At rest it sends 0.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    const cell = patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: `1/${SECOND.address}`, exact: true });
    await cell.click();
    await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(SECOND.address));
    await patch.getByLabel("Fixture type", { exact: true }).fill(SECOND.model);
    await patch.getByRole("option", { name: `${SECOND.maker} ${SECOND.model}` }).click();
    await patch.getByRole("radio", { name: SECOND.mode }).click();
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(cell).toHaveAttribute("data-fixture", SECOND.model);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debug, REST);

    // The programmer has no position palette yet.
    await useLayout(page, "Programmer");
    const programmer = page.getByRole("region", { name: "Programmer" });
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    const mover = fixtures.getByRole("button", { name: "Mover", exact: true });
    const ball = fixtures.getByRole("button", { name: "Ball", exact: true });
    const second = fixtures.getByRole("button", { name: SECOND.model, exact: true });
    const palettes = programmer.getByRole("group", { name: "Position palettes", exact: true });
    await expect(palettes.getByRole("button")).toHaveCount(0);

    // Select the second Ball and give it its own position, 60° pan and 50° tilt.
    await toggle(second, true);
    await positionOf(programmer, 60, 50);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: SECOND_OWN });
    await expectLit(debug, SECOND_OWN);

    // A tap on the Mover starts a new selection (A 7). Set it to 500° pan and 150° tilt.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 500, 150);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVER_AT });
    await expectLit(debug, MOVER_AT);

    // A tap on the Ball starts a new selection. Set it to 40° pan and 330° tilt.
    await useLayout(page, "Programmer");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 40, 330);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // A tap on the Mover starts a new selection, and a tap on the Ball adds it.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await expect(second).toHaveAttribute("aria-pressed", "false");

    // Type the name Drums and store the positions as a position palette. The palette button Drums shows in "Position palettes", and no colour palette shows.
    await programmer.getByLabel("Palette name", { exact: true }).fill(POSITION);
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    const drums = palettes.getByRole("button", { name: POSITION, exact: true });
    await expect(drums).toHaveCount(1);
    await expect(drums).toContainText(POSITION);
    await expect(palettes.getByRole("button")).toHaveCount(1);
    await expect(programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button")).toHaveCount(0);

    // The programmer keeps its values (A 26): the output does not change.
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // Release of the Mover and the Ball: the Fade field is 0 s, so their pan and tilt go back to 0 at once. The second Ball keeps its own position.
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: SECOND_OWN });
    await expectLit(debug, SECOND_OWN);

    // A tap on the Mover starts a new selection. Taps on the Ball and the second Ball add them. The selection alone does not change the output.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await toggle(second, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: SECOND_OWN });

    // Press the palette button: the Mover goes to 500° pan and 150° tilt, and the Ball to 40° pan and 330° tilt, each to its own position.
    // The second Ball is not in the palette (M8), so it stays at 60° pan and 50° tilt.
    await drums.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // Press Record: the desk stores the cue in the new cue stack "Cue stack 1", and Cue stack 1 runs. The programmer releases the values and clears
    // the selection (A 17). The output does not change (M12).
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await useLayout(page, "Show");
    const stack = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
    await expect(stack).toHaveCount(1);
    await expect(stack).toHaveAttribute("aria-pressed", "true");
    await useLayout(page, "Programmer");
    for (const button of [mover, ball, second]) await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // Set new positions in the programmer: the Mover to 50° pan and 30° tilt, then, in a new selection, the Ball to 520° pan and 20° tilt.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await positionOf(programmer, 50, 30);
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 520, 20);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVED });

    // Select the Mover and the Ball, type the name Drums and store the new positions on the palette Drums. The desk does not refuse it, and it makes no second palette button.
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await programmer.getByLabel("Palette name", { exact: true }).fill(POSITION);
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(drums).toHaveCount(1);
    await expect(palettes.getByRole("button")).toHaveCount(1);

    // Release of the Mover and the Ball: the cue refers to the palette, so the running cue stack sends the new positions. The second Ball keeps the position of the cue.
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVED });
    await expectLit(debug, MOVED);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");

    // Press the button of Cue stack 1: it stops. The programmer holds no position, so pan and tilt go to 0, and only 5 at 1/21 stays.
    await toggle(stack, false);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debug, REST);

    // Press it again: the cue stack starts with the new positions of the palette, and the second Ball goes to its own position of the cue.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVED });
    await expectLit(debug, MOVED);

    // PALETTE-SHOW-FILE: a tap on the second Ball starts a new selection. Set it to 60° pan and 50° tilt, the position of the cue, so the output does not change.
    await useLayout(page, "Programmer");
    await toggle(second, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 60, 50);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVED });

    // Type the name Bass and store the position as a second position palette. The palette button Bass shows after Drums. Release of the second Ball does not change the output.
    await programmer.getByLabel("Palette name", { exact: true }).fill(BASS);
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toContainText([POSITION, BASS]);
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVED });

    // Press the button of Cue stack 1: it stops, and only 5 at 1/21 stays.
    await useLayout(page, "Show");
    await toggle(stack, false);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debug, REST);

    // The engine saves in the background, and each save holds each change before it. When the show file holds the palette Bass, it also holds the new positions of
    // the palette Drums and the cue that refers to it. The desk opens a copy of that show file in a new engine. All cue stacks are stopped, so the output is at rest.
    await expect.poll(() => readFileSync(show, "utf8").includes(`"${BASS}"`)).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await expect.poll(() => litAt(AGAIN)).toEqual({ first: 1, full: true, lit: REST });
    await expectLit(debugAgain, REST);

    // The show file keeps the palettes: the palette buttons Drums and Bass show in "Position palettes", in the order that the operator made them.
    await useLayout(page, "Programmer");
    await expect(palettes.getByRole("button")).toHaveCount(2);
    await expect(palettes.getByRole("button")).toContainText([POSITION, BASS]);

    // Press the button of Cue stack 1: the cue stack starts. The Mover and the Ball go to the positions of the palette Drums, and the second Ball to its own position of the cue.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await expect.poll(() => litAt(AGAIN)).toEqual({ first: 1, full: true, lit: MOVED });
    await expectLit(debugAgain, MOVED);

    // The show file keeps the palette that the cue refers to. Set the Mover to 500° pan and 150° tilt, then, in a new selection, the Ball to 40° pan and 330° tilt.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await positionOf(programmer, 500, 150);
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 40, 330);
    await expect.poll(() => litAt(AGAIN)).toEqual({ first: 1, full: true, lit: STORED });

    // Select the Mover and the Ball and store these positions on the palette Drums. The desk makes no third palette button.
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await programmer.getByLabel("Palette name", { exact: true }).fill(POSITION);
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toHaveCount(2);

    // Release of the Mover and the Ball: the running cue stack sends the new positions of the palette Drums. The palette Bass does not change the cue.
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expect.poll(() => litAt(AGAIN)).toEqual({ first: 1, full: true, lit: STORED });
    await expectLit(debugAgain, STORED);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");
  } finally {
    udp.close();
  }
});
