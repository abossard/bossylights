import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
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

/** The Fade of the programmer that the operator types (A 64), and the same time in milliseconds. */
const FADE = "1.5";
const FADE_MS = 1500;

/**
 * The fade channels of the colour of the Mover: Red, Green, Blue and White of its Wash at 1/16 to 1/19, with the index of each in the channels of a frame.
 * The Wash sends the part that red, green and blue share on its White channel.
 */
const COLOUR = { Red: 15, Green: 16, Blue: 17, White: 18 } as const;
type Colour = Record<keyof typeof COLOUR, number>;
const COLOURS = Object.keys(COLOUR) as Array<keyof typeof COLOUR>;
/** The index of the colour wheel of the Spot of the Mover at 1/8, and of its Pan at 1/1, in the channels of a frame. */
const WHEEL_AT = 7;
const PAN_AT = 0;

/** A colour of the Mover: the values of Red, Green, Blue and White, and the colour wheel of the Spot, which goes to the nearest colour (A 20). */
type Look = { colour: Colour; wheel: number };
/** Cue stack 1 holds Blue 100%: 255 on Blue, and the colour wheel at Blue, 72. */
const CUE: Look = { colour: { Red: 0, Green: 0, Blue: 255, White: 0 }, wheel: 72 };
/** The colour palette Orange: Red 100% and Green 60%, 255 and 153. The colour wheel goes to Orange, 36. */
const ORANGE = { name: "Orange", colour: { Red: 255, Green: 153, Blue: 0, White: 0 }, wheel: 36 };
/** The colour palette Lime: Green 100%, 255. The colour wheel goes to Green, 54. */
const LIME = { name: "Lime", colour: { Red: 0, Green: 255, Blue: 0, White: 0 }, wheel: 54 };
/**
 * Orange, then the Blue fader of the programmer at 100%: red 255, green 153 and blue 255. The three share 153, so the Wash sends 153 on White,
 * and 102 on Red and Blue. The colour wheel goes to the nearest colour, White, 2.
 */
const PUSHED: Look = { colour: { Red: 102, Green: 0, Blue: 102, White: 153 }, wheel: 2 };

/**
 * A position of the Mover in degrees, with its bytes: a pan or tilt in degrees gives the 16-bit value round(d × 65535 / travel), with the high byte on "Pan" or "Tilt"
 * and the low byte on "Pan fine" or "Tilt fine" (A 9). The Mover has a pan of 540° and a tilt of 190°.
 */
type Place = { pan: number; tilt: number; bytes: { Pan: number; "Pan fine": number; Tilt: number; "Tilt fine": number } };
/** Cue stack 1 holds 100° pan and 50° tilt: 12136 (47, 104) at 1/1 and 1/2, and 17246 (67, 94) at 1/3 and 1/4. */
const CUE_PLACE: Place = { pan: 100, tilt: 50, bytes: { Pan: 47, "Pan fine": 104, Tilt: 67, "Tilt fine": 94 } };
/** The position palette Stage: 400° pan and 150° tilt, 48544 (189, 160) and 51738 (202, 26). */
const STAGE = { name: "Stage", pan: 400, tilt: 150, bytes: { Pan: 189, "Pan fine": 160, Tilt: 202, "Tilt fine": 26 } };
/** Stage, then the Pan fader of the programmer at 500°: 60681 (237, 9). The tilt stays. */
const PUSHED_PLACE: Place = { pan: 500, tilt: 150, bytes: { Pan: 237, "Pan fine": 9, Tilt: 202, "Tilt fine": 26 } };

/** The output of the Mover: both dimmers at `dimmer`, the colour `look` and the position `place`. The colour macro stays at its home value, 5 at 1/21. */
function moverLit(dimmer: number, { colour, wheel }: Look, { bytes }: Place): Lit {
  const channels = Array.from({ length: 512 }, () => 0);
  [channels[0], channels[1], channels[2], channels[3]] = [bytes.Pan, bytes["Pan fine"], bytes.Tilt, bytes["Tilt fine"]];
  [channels[5], channels[13]] = [dimmer, dimmer];
  channels[WHEEL_AT] = wheel;
  for (const channel of COLOURS) channels[COLOUR[channel]] = colour[channel];
  channels[20] = 5;
  return litOf(channels);
}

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

/** Moves the fader `name` of the programmer in degrees to `to`: Home, then PageUp in steps of 10, or End, then PageDown in steps of 10, from the nearer end. Each step waits for the value that the engine holds. */
async function degreesTo(programmer: Locator, name: "Pan" | "Tilt", to: number) {
  const fader = programmer.getByRole("slider", { name, exact: true });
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

/** Types `name` in "Palette name" and presses `store`. The desk does not refuse it, and the palette button `name` shows in its group. */
async function storePalette(programmer: Locator, name: string, store: "Store colour palette" | "Store position palette") {
  await programmer.getByLabel("Palette name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: store, exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  const group = store === "Store colour palette" ? "Colour palettes" : "Position palettes";
  await expect(programmer.getByRole("group", { name: group, exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
}

/** Types `time` in the field "Fade" of the programmer and presses Enter (A 64). The desk does not refuse it. */
async function fadeOf(programmer: Locator, time: string) {
  const fade = programmer.getByLabel("Fade", { exact: true });
  await fade.fill(time);
  await fade.press("Enter");
  await expect(fade).toHaveValue(time);
  await expect(programmer.getByRole("alert")).toHaveCount(0);
}

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The first frame of `device` after the time `after` in which the byte `at` is not the same as in the last frame at or before `after`. */
function changeOf(frames: Frame[], device: string, at: number, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && frame.channels[at] !== last?.channels[at]);
  if (!changed) throw new Error(`The byte ${at} of the output did not change after ${after} ms.`);
  return timeOf(changed);
}

/** The colour of the Mover in the last frame of `device` before the time `before`: the colour at the output before a press. */
function colourBefore(frames: Frame[], device: string, before: number): Colour {
  const last = frames.filter((frame) => frame.device === device && timeOf(frame) < before).at(-1);
  if (!last) throw new Error(`The output sent no frame before ${before} ms.`);
  return Object.fromEntries(COLOURS.map((channel) => [channel, last.channels[COLOUR[channel]]])) as Colour;
}

/**
 * The checks of a colour palette with the colour `look` that the operator applies at the frame `at`, with the Fade 1.5 s, until `until` (M22, A 64).
 * Each colour channel goes in a straight line from `start`, its value at the output, to the value of the palette in 1.5 s, and then stays there.
 * The colour wheel jumps to the value of the palette at the frame of the press, and the colour macro stays at 5 (M20). The palette does not change the dimmers.
 */
function colourChecks(recording: Recording, at: number, until: number, start: Colour, { colour, wheel }: Look): Checked[] {
  return [
    ...COLOURS.map((channel) => expectFade(recording, { fixture: "Mover", channel, from: at, to: at + FADE_MS, start: start[channel], end: colour[channel], tolerance: { frames: 0, value: 1 } })),
    expectValue(recording, { fixture: "Mover", channel: "Color wheel", from: at, to: until, value: wheel }),
    expectValue(recording, { fixture: "Mover", channel: "Color macro", from: at, to: until, value: 5 }),
    expectValue(recording, { fixture: "Mover", channel: "Spot: Dimmer", from: at, to: until, value: 255 }),
    expectValue(recording, { fixture: "Mover", channel: "Wash: Dimmer", from: at, to: until, value: 255 }),
  ];
}

// PALETTE-FADE (M22, M20): the programmer has the field "Fade", with the first value 0 s. The operator records Cue stack 1 on the Mover: full intensity, Blue 100%,
// 100° pan and 50° tilt. Cue stack 1 runs below the programmer. With the Fade at 0 s, the operator stores the colour palettes Orange and Lime and the position palette
// Stage from the Mover, and releases the Mover: the output sends Cue stack 1 again.
// The operator types 1.5 in "Fade" and presses Orange. Red, Green, Blue and White go in a straight line from the values of Cue stack 1 to Orange in 1.5 s.
// The colour wheel jumps to Orange at the frame of the press, and the colour macro stays (M20). Then the operator presses Lime, and Orange again in the fade of Lime:
// the fade to Orange starts from the colour at the output at the press, not from Lime and not from Orange. Stage moves the 16-bit pan and tilt in a straight line
// from the position of Cue stack 1 in 1.5 s. With the Fade still at 1.5 s, a move of the Blue, Pan and Intensity faders goes to the output at once.
// With the Fade at 0 s again, Lime goes to the output at once.
// The decision for a missing decision, in DECISIONS.md:
// (A 64) The field "Fade" of the programmer holds a time in seconds. Type a time, for example 1.5, then press Enter or leave the field, as for "Fade in" (A 39).
// The fade of a palette starts at the frame of the press. There each fade channel has its value at the output.
test("the programmer has the field Fade with the first value 0 s; type 1.5 in Fade and press a colour palette over a running cue stack: each colour channel goes in a straight line from the output to the palette in 1.5 s, and the colour wheel jumps at once; press another colour palette in the fade: the new fade starts from the colour at the output; press a position palette: pan and tilt go in a straight line to the palette in 1.5 s; a fader move goes to the output at once; with the Fade at 0 s a palette goes to the output at once", { tag: ["@PALETTE-FADE"] }, async ({ page, engine: ENGINE, network, clock, recording, check }) => {
  test.setTimeout(120_000); // the test advances the engine time by about 10 s in parts of 100 ms, and moves many faders with a wait for each step
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(100);
  await recording.mark();

  // M22: the programmer has the field "Fade". Its first value is 0 s.
  const programmer = page.getByRole("region", { name: "Programmer" });
  const fade = programmer.getByLabel("Fade", { exact: true });
  await expect(fade).toHaveValue("0");
  const mover = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true });
  const colours = programmer.getByRole("group", { name: "Colour palettes", exact: true });
  const places = programmer.getByRole("group", { name: "Position palettes", exact: true });

  // Select the Mover: full intensity, Blue 100%, 100° pan and 50° tilt. Record stores Cue stack 1, which starts. The selection clears, and the output does not change (M12).
  const UNDER = moverLit(255, CUE, CUE_PLACE);
  await toggle(mover, true);
  await faderTo(programmer, "Intensity", 100);
  await faderTo(programmer, "Blue", 100);
  await degreesTo(programmer, "Pan", CUE_PLACE.pan);
  await degreesTo(programmer, "Tilt", CUE_PLACE.tilt);
  await expectOutput(ENGINE, debug, UNDER);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await expectOutput(ENGINE, debug, UNDER);

  // With the Fade at 0 s, select the Mover and store Orange, then Lime, then the position Stage. Each fader move goes to the output at once.
  await toggle(mover, true);
  await faderTo(programmer, "Red", 100);
  await faderTo(programmer, "Green", 60);
  await expectOutput(ENGINE, debug, moverLit(255, ORANGE, CUE_PLACE));
  await storePalette(programmer, ORANGE.name, "Store colour palette");
  await faderTo(programmer, "Red", 0);
  await faderTo(programmer, "Green", 100);
  await expectOutput(ENGINE, debug, moverLit(255, LIME, CUE_PLACE));
  await storePalette(programmer, LIME.name, "Store colour palette");
  await degreesTo(programmer, "Pan", STAGE.pan);
  await degreesTo(programmer, "Tilt", STAGE.tilt);
  await expectOutput(ENGINE, debug, moverLit(255, LIME, STAGE));
  await storePalette(programmer, STAGE.name, "Store position palette");

  // Release with the Fade at 0 s: the Mover lets go of its values at once, and the output sends Cue stack 1. The Mover stays selected.
  await programmer.getByRole("button", { name: "Release", exact: true }).click();
  await expectOutput(ENGINE, debug, UNDER);
  await expect(mover).toHaveAttribute("aria-pressed", "true");

  // Type 1.5 in "Fade" and press Enter. The output does not change.
  await fadeOf(programmer, FADE);
  await expectOutput(ENGINE, debug, UNDER);

  // Press Orange: each colour channel goes from the colour of Cue stack 1 to Orange in 1.5 s, and the colour wheel jumps from Blue to Orange at the frame of the press.
  await clock.advance(100);
  const before = await clock.now();
  await colours.getByRole("button", { name: ORANGE.name, exact: true }).click();
  await clock.advance(FADE_MS + 500);
  const faded = await clock.now();
  const orange = recording.read();
  const pressed = changeOf(orange.frames, device.name, WHEEL_AT, before);
  for (const checked of colourChecks(orange, pressed, faded, CUE.colour, ORANGE)) check(checked);
  check(expectNoDroppedFrames(orange, { fixture: "Mover", channel: "Red", from: before, to: faded }));
  await expectOutput(ENGINE, debug, moverLit(255, ORANGE, CUE_PLACE));

  // Press Lime, then Orange again 0.5 s later, in the fade of Lime. Until the second press, each colour channel goes from Orange to Lime.
  // From the second press, each colour channel goes from its value in the frame before the press to Orange in 1.5 s. The colour wheel jumps at each press.
  await clock.advance(100);
  const second = await clock.now();
  await colours.getByRole("button", { name: LIME.name, exact: true }).click();
  await clock.advance(FADE_MS / 3);
  const during = await clock.now();
  await colours.getByRole("button", { name: ORANGE.name, exact: true }).click();
  await clock.advance(FADE_MS + 500);
  const back = await clock.now();
  const both = recording.read();
  const lime = changeOf(both.frames, device.name, WHEEL_AT, second);
  const again = changeOf(both.frames, device.name, WHEEL_AT, during);
  expect(again - lime, "the second press comes in the fade of Lime").toBeLessThan(FADE_MS);
  const cut = { ...both, frames: both.frames.filter((frame) => timeOf(frame) < again) };
  for (const checked of colourChecks(cut, lime, again - PERIOD / 2, ORANGE.colour, LIME)) check(checked);
  for (const checked of colourChecks(both, again, back, colourBefore(both.frames, device.name, again), ORANGE)) check(checked);
  check(expectNoDroppedFrames(both, { fixture: "Mover", channel: "Red", from: second, to: back }));
  await expectOutput(ENGINE, debug, moverLit(255, ORANGE, CUE_PLACE));

  // Press Stage: pan and tilt go from the position of Cue stack 1 to Stage in 1.5 s, as 16-bit values. The colour stays.
  // Stage changes no jump channel, and at the frame of the press pan and tilt have their values at the output (A 64): the frame of the press is the last frame before the first change of Pan.
  await clock.advance(100);
  const placing = await clock.now();
  await places.getByRole("button", { name: STAGE.name, exact: true }).click();
  await clock.advance(FADE_MS + 500);
  const placed = await clock.now();
  const stage = recording.read();
  const moved = changeOf(stage.frames, device.name, PAN_AT, placing);
  const press = timeOf(stage.frames.filter((frame) => frame.device === device.name && timeOf(frame) < moved).at(-1)!);
  for (const channel of ["Pan", "Tilt"] as const) {
    check(expectFade(stage, { fixture: "Mover", channel, from: press, to: press + FADE_MS, start: CUE_PLACE.bytes[channel], end: STAGE.bytes[channel], tolerance: { frames: 0, value: 1 } }));
  }
  for (const channel of ["Pan fine", "Tilt fine"] as const) check(expectValue(stage, { fixture: "Mover", channel, from: press + FADE_MS, to: placed, value: STAGE.bytes[channel] }));
  for (const channel of COLOURS) check(expectValue(stage, { fixture: "Mover", channel, from: placing, to: placed, value: ORANGE.colour[channel] }));
  check(expectValue(stage, { fixture: "Mover", channel: "Color wheel", from: placing, to: placed, value: ORANGE.wheel }));
  check(expectNoDroppedFrames(stage, { fixture: "Mover", channel: "Pan", from: placing, to: placed }));
  await expectOutput(ENGINE, debug, moverLit(255, ORANGE, STAGE));

  // With the Fade still at 1.5 s, move the Blue fader to 100%, the Pan fader to 500° and the Intensity fader to 50%. Each move goes to the output at once (M22):
  // the first change of Blue already has the new colour, the first change of Pan is 540° (End), and the frame of the last fader step already has the end values.
  await clock.advance(100);
  const pushing = await clock.now();
  await faderTo(programmer, "Blue", 100);
  await degreesTo(programmer, "Pan", PUSHED_PLACE.pan);
  await faderTo(programmer, "Intensity", 50);
  const pushed = await clock.now();
  await clock.advance(FADE_MS + 500);
  const still = await clock.now();
  const faders = recording.read();
  const blue = changeOf(faders.frames, device.name, COLOUR.Blue, pushing);
  for (const channel of COLOURS) check(expectValue(faders, { fixture: "Mover", channel, from: blue, to: still, value: PUSHED.colour[channel] }));
  check(expectValue(faders, { fixture: "Mover", channel: "Color wheel", from: blue, to: still, value: PUSHED.wheel }));
  const pan = changeOf(faders.frames, device.name, PAN_AT, pushing);
  check(expectValue(faders, { fixture: "Mover", channel: "Pan", from: pan, to: pan, value: 255 }));
  const ends: Array<[string, number]> = [["Pan", 237], ["Pan fine", 9], ["Tilt", 202], ["Tilt fine", 26], ["Spot: Dimmer", 128], ["Wash: Dimmer", 128]];
  for (const [channel, value] of ends) check(expectValue(faders, { fixture: "Mover", channel, from: pushed, to: still, value }));
  check(expectNoDroppedFrames(faders, { fixture: "Mover", channel: "Blue", from: pushing, to: still }));
  await expectOutput(ENGINE, debug, moverLit(128, PUSHED, PUSHED_PLACE));

  // Type 0 in "Fade" and press Lime: the colour and the colour wheel go to Lime at once, at the frame of the press.
  await fadeOf(programmer, "0");
  await clock.advance(100);
  const jumping = await clock.now();
  await colours.getByRole("button", { name: LIME.name, exact: true }).click();
  await clock.advance(500);
  const jumped = await clock.now();
  const last = recording.read();
  const at = changeOf(last.frames, device.name, WHEEL_AT, jumping);
  for (const channel of COLOURS) check(expectValue(last, { fixture: "Mover", channel, from: at, to: jumped, value: LIME.colour[channel] }));
  check(expectValue(last, { fixture: "Mover", channel: "Color wheel", from: at, to: jumped, value: LIME.wheel }));
  await expectOutput(ENGINE, debug, moverLit(128, LIME, PUSHED_PLACE));
});
