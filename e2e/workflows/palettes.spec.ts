import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { send, sent } from "../api";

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
test("set a colour on the Strobe in the programmer and store it as the colour palette Orange: the palette button shows. Select the Ball and press the palette button: the output sends the colour on each LED of the Ball. Select the Mover and press it: the Mover mixes the colour, and its colour wheel goes to the nearest colour", { tag: ["@PALETTE-COLOUR"] }, async ({ page, engine: ENGINE }) => {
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
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await orange.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MOVER });
    await expectLit(debug, MOVER);
  } finally {
    udp.close();
  }
});
