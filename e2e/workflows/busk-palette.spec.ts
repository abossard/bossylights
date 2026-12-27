import { expect, test, type Clock } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { framePeriod, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, frameAfter, timeOf, type Checked, type Recording } from "../checks";
import type { Frame } from "../frames";
import { barControls, expectHeldFaders, programmerOf, showAttribute, showFader, useLayout } from "../layout";
import { afterEngine } from "../settled";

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
/** The index of "Spot: Dimmer" in the channels of a frame. "Wash: Dimmer" is at 13. */
const DIMMER_AT = 5;
const DIMMERS = ["Spot: Dimmer", "Wash: Dimmer"] as const;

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
/** The Red fader of the programmer at 100% and no other colour: 255 on Red. The colour wheel goes to Red, 18. */
const RED: Look = { colour: { Red: 255, Green: 0, Blue: 0, White: 0 }, wheel: 18 };
/** The index of "Dimmer" of the UV wash at 1/27, and of "Red" and "Blue" of the Strobe at 1/81 and 1/83, in the channels of a frame. The Strobe has no dimmer channel. */
const UV_DIMMER_AT = 26;
const STROBE_RED_AT = 80;
const STROBE_BLUE_AT = 82;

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
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/**
 * Waits until the faders of the programmer show `held`, the values of the palette that the operator pressed: the engine ran the frame of the press.
 * Then checks that the output stays at that frame until `clock.advance`: 2 reads of the debug mode, one after the other, give `lit`, and the engine time does not move.
 * Each read closes its connection, and a closed connection that holds no Blackout runs no engine frame (PALETTE-FADE-FRAMES). Gives the engine time of the frame of the press.
 */
async function pressedAt(programmer: Locator, engine: string, clock: Clock, held: Record<string, number>, lit: Lit): Promise<number> {
  for (const [name, value] of Object.entries(held)) {
    await showFader(programmer.page(), name);
    await expect(programmer.getByRole("slider", { name, exact: true })).toHaveAttribute("aria-valuenow", String(value));
  }
  const at = await clock.now();
  for (const read of ["first", "second"]) expect(await litAt(engine), `the ${read} read of the debug mode after the press gives the frame of the press`).toEqual({ first: 1, full: true, lit });
  expect(await clock.now(), "the reads of the debug mode run no engine frame").toBe(at);
  return at;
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
  await showFader(programmer.page(), name);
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
  await showFader(programmer.page(), name);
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
  await showAttribute(programmer.page(), "Palettes");
  await programmer.getByLabel("Palette name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: store, exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  const group = store === "Store colour palette" ? "Colour palettes" : "Position palettes";
  await expect(programmer.getByRole("group", { name: group, exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
}

/** Types `time` in the field "Fade" of the programmer and presses Enter (A 64). The desk does not refuse it. */
async function fadeOf(programmer: Locator, time: string) {
  await useLayout(programmer.page(), "Programmer");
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
 * The colour wheel jumps to the value of the palette at the frame of the press, and the colour macro stays at 5 (M20). The palette does not change the dimmers:
 * both stay at `dimmer`, or the check skips them when `dimmer` is null.
 */
function colourChecks(recording: Recording, at: number, until: number, start: Colour, { colour, wheel }: Look, dimmer: number | null = 255): Checked[] {
  return [
    ...COLOURS.map((channel) => expectFade(recording, { fixture: "Mover", channel, from: at, to: at + FADE_MS, start: start[channel], end: colour[channel], tolerance: { frames: 0, value: 1 } })),
    expectValue(recording, { fixture: "Mover", channel: "Color wheel", from: at, to: until, value: wheel }),
    expectValue(recording, { fixture: "Mover", channel: "Color macro", from: at, to: until, value: 5 }),
    ...(dimmer === null ? [] : DIMMERS.map((channel) => expectValue(recording, { fixture: "Mover", channel, from: at, to: until, value: dimmer }))),
  ];
}

/** The time of the frame of the press that starts a fade of the byte `at`: the last frame of `device` before the first change of that byte after `after` (A 64, A 65). */
function startOf(frames: Frame[], device: string, at: number, after: number): number {
  const first = changeOf(frames, device, at, after);
  return timeOf(frames.filter((frame) => frame.device === device && timeOf(frame) < first).at(-1)!);
}

/**
 * The checks of the colour of a Release with the Fade 1.5 s at the frame `at`, until `until` (M22, A 65). Each colour channel goes in a straight line from `start`,
 * its value at the output, to the value of Cue stack 1 in 1.5 s. The colour wheel jumps to the value of Cue stack 1 at the frame of the press, and the colour macro stays at 5 (M20).
 */
function colourReleaseChecks(recording: Recording, at: number, until: number, start: Colour): Checked[] {
  return [
    ...COLOURS.map((channel) => expectFade(recording, { fixture: "Mover", channel, from: at, to: at + FADE_MS, start: start[channel], end: CUE.colour[channel], tolerance: { frames: 0, value: 1 } })),
    expectValue(recording, { fixture: "Mover", channel: "Color wheel", from: at, to: until, value: CUE.wheel }),
    expectValue(recording, { fixture: "Mover", channel: "Color macro", from: at, to: until, value: 5 }),
  ];
}

/** The checks of the 16-bit pan and tilt of a Release with the Fade 1.5 s at the frame `at`: each goes in a straight line from `start` to the position of Cue stack 1 in 1.5 s. */
function placeReleaseChecks(recording: Recording, at: number, start: Place): Checked[] {
  return (["Pan", "Tilt"] as const).map((channel) => expectFade(recording, { fixture: "Mover", channel, from: at, to: at + FADE_MS, start: start.bytes[channel], end: CUE_PLACE.bytes[channel], tolerance: { frames: 0, value: 1 } }));
}

/** The checks of the dimmers of a Release with the Fade 1.5 s at the frame `at`: each goes in a straight line from `start` to the 255 of Cue stack 1 in 1.5 s. */
function dimmerReleaseChecks(recording: Recording, at: number, start: number): Checked[] {
  return DIMMERS.map((channel) => expectFade(recording, { fixture: "Mover", channel, from: at, to: at + FADE_MS, start, end: 255, tolerance: { frames: 0, value: 1 } }));
}

// PALETTE-FADE (M22, M20): the programmer has the field "Fade", with the first value 0 s. The operator records Cue stack 1 on the Mover: full intensity, Blue 100%,
// 100° pan and 50° tilt. Cue stack 1 runs below the programmer. With the Fade at 0 s, the operator stores the colour palettes Orange and Lime and the position palette
// Stage from the Mover, and releases the Mover: the output sends Cue stack 1 again.
// The operator types 1.5 in "Fade" and presses Orange. Red, Green, Blue and White go in a straight line from the values of Cue stack 1 to Orange in 1.5 s.
// The colour wheel jumps to Orange at the frame of the press, and the colour macro stays (M20). Then the operator presses Lime, and Orange again in the fade of Lime:
// the fade to Orange starts from the colour at the output at the press, not from Lime and not from Orange. Stage moves the 16-bit pan and tilt in a straight line
// from the position of Cue stack 1 in 1.5 s. With the Fade still at 1.5 s, a move of the Blue, Pan and Intensity faders goes to the output at once.
// With the Fade at 0 s again, Lime goes to the output at once.
// RELEASE-FADE (M22, M20): the operator types 1.5 in "Fade" again and presses Release over Lime, 50% intensity and the pan of 500°. Green, Blue, the dimmers and the 16-bit pan and tilt
// each go in a straight line from the output to the values of Cue stack 1 in 1.5 s, and the colour wheel jumps at once. The colour macro stays.
// Then the operator holds the look of Orange and the Blue fader, Stage and 50% intensity, and presses Release: Red, Green, Blue and White go in a straight line too.
// After 0.5 s a move of the Intensity fader stops the fade of the dimmers: they go to the new value at once and stay, while colour, pan and tilt go on.
// Then Lime stops the fade of the colour: its fade starts from the colour at the output.
// Last, the operator holds Lime, Stage and 40% intensity, presses Release, and after 0.6 s presses Release all: each channel goes to the home value at once, with no fade left.
// RELEASE-CHUNK: Release with a Fade lets go of all attributes of all selected fixtures in one step. The operator starts Cue stack 1 again and records Cue stack 2 with the Strobe
// at Blue 100%. Then the operator selects the Mover, the UV wash and the Strobe, presses Stage, holds Red 100% and 40% intensity, and presses Release.
// The colour wheel of the Mover jumps at the frame of the press, and each fade channel of the three fixtures starts its fade at the same frame. The Strobe has no dimmer channel:
// its colour does not change before that frame, and Red goes from 102 at the output to 0 with no frame at full Red.
// PALETTE-FADE-FRAMES (FR1, DP1, DP7): after the first press of Orange and of Stage, the output stays at the frame of the press until clock.advance.
// A read of the debug mode closes its connection, which holds no Blackout, and runs no engine frame. So each frame of the 1.5 s fade comes in clock.advance,
// and each span of clock.advance has only its own frames, also when a press or a read of the debug mode comes in during the span.
// The decisions for a missing decision, in DECISIONS.md:
// (A 64) The field "Fade" of the programmer holds a time in seconds. Type a time, for example 1.5, then press Enter or leave the field, as for "Fade in" (A 39).
// The fade of a palette starts at the frame of the press. There each fade channel has its value at the output.
// (A 65) A Release with a Fade time starts its fade at the frame of the press. There each fade channel of the programmer has its value at the output. Then it goes in a straight line
// to the value below (M20). A new value on a channel stops the fade of that channel at once, and the fades of the other channels go on. Release all stops each fade at once.
// DIMMERLESS-PROGRAMMER: the Strobe has no dimmer channel. Cue stack 2 plays the Strobe at Blue 100%. The operator selects the Strobe and moves only the Intensity fader. The programmer holds no colour.
// The intensity dims the Blue of Cue stack 2 as it dims a dimmer, and the hue stays: 50% gives 128 at 1/83, and 0% gives 0. Red and Green stay at 0. Release with the Fade at 1.5 s goes in a straight line
// from 0 back to the 255 of Cue stack 2. The Intensity fader shows the 100% of Cue stack 2 before the hold, and its thumb is pink only while the programmer holds the intensity.
test("the programmer has the field Fade with the first value 0 s; type 1.5 in Fade and press a colour palette over a running cue stack: each colour channel goes in a straight line from the output to the palette in 1.5 s, and the colour wheel jumps at once; press another colour palette in the fade: the new fade starts from the colour at the output; press a position palette: pan and tilt go in a straight line to the palette in 1.5 s; a fader move goes to the output at once; with the Fade at 0 s a palette goes to the output at once; press Release with the Fade at 1.5 s: each fade channel goes in a straight line back to the cue stack below in 1.5 s, and the colour wheel jumps at once; a new value on a channel stops its fade and the other channels go on; Release all releases each fade at once; press Release with the Fade at 1.5 s over the Mover, the UV wash and the Strobe: each attribute of each selected fixture starts its fade at the same frame, and the colour of the Strobe goes from the output to the cue stack below with no frame at full Red; hold only the intensity of the Strobe over Cue stack 2 with Blue 100%: 50% gives 128 at 1/83 and 0% gives 0, and Release with the Fade at 1.5 s goes in a straight line back to 255", { tag: ["@PALETTE-FADE", "@RELEASE-FADE", "@PALETTE-FADE-FRAMES", "@RELEASE-CHUNK", "@DIMMERLESS-PROGRAMMER"] }, async ({ page, engine: ENGINE, network, clock, recording, check }) => {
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

  // M22: the programmer has the field "Fade". Its first value is 0 s.
  const programmer = programmerOf(page);
  const fade = programmer.getByLabel("Fade", { exact: true });
  await useLayout(page, "Programmer");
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
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await expectOutput(ENGINE, debug, UNDER);

  // With the Fade at 0 s, select the Mover and store Orange, then Lime, then the position Stage. Each fader move goes to the output at once.
  await useLayout(page, "Programmer");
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
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expectOutput(ENGINE, debug, UNDER);
  await useLayout(page, "Programmer");
  await expect(mover).toHaveAttribute("aria-pressed", "true");

  // Type 1.5 in "Fade" and press Enter. The output does not change.
  await fadeOf(programmer, FADE);
  await expectOutput(ENGINE, debug, UNDER);

  // Press Orange: each colour channel goes from the colour of Cue stack 1 to Orange in 1.5 s, and the colour wheel jumps from Blue to Orange at the frame of the press.
  // Until clock.advance the output stays at the frame of the press: the colour wheel of Orange and the colour of Cue stack 1. So each frame of the fade comes in clock.advance.
  await clock.advance(await framePeriod(ENGINE));
  const before = await clock.now();
  await showAttribute(page, "Palettes");
  await colours.getByRole("button", { name: ORANGE.name, exact: true }).click();
  const orangeAt = await pressedAt(programmer, ENGINE, clock, { Red: 100, Green: 60 }, moverLit(255, { colour: CUE.colour, wheel: ORANGE.wheel }, CUE_PLACE));
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const faded = await clock.now();
  const orange = recording.read();
  const pressed = changeOf(orange.frames, device.name, WHEEL_AT, before);
  expect(pressed, "the frame of the press is the last engine frame before clock.advance").toBe(orangeAt);
  for (const checked of colourChecks(orange, pressed, faded, CUE.colour, ORANGE)) check(checked);
  check(expectNoDroppedFrames(orange, { fixture: "Mover", channel: "Red", from: before, to: faded }));
  await expectOutput(ENGINE, debug, moverLit(255, ORANGE, CUE_PLACE));

  // Press Lime, then Orange again 0.5 s later, in the fade of Lime. Until the second press, each colour channel goes from Orange to Lime.
  // From the second press, each colour channel goes from its value in the frame before the press to Orange in 1.5 s. The colour wheel jumps at each press.
  await clock.advance(await framePeriod(ENGINE));
  const second = await clock.now();
  await showAttribute(page, "Palettes");
  await colours.getByRole("button", { name: LIME.name, exact: true }).click();
  await clock.advance(FADE_MS / 3);
  const during = await clock.now();
  await colours.getByRole("button", { name: ORANGE.name, exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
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
  // Until clock.advance the output stays at the frame of the press, with the position of Cue stack 1. So each frame of the fade comes in clock.advance.
  await clock.advance(await framePeriod(ENGINE));
  const placing = await clock.now();
  await showAttribute(page, "Palettes");
  await places.getByRole("button", { name: STAGE.name, exact: true }).click();
  const stageAt = await pressedAt(programmer, ENGINE, clock, { Pan: STAGE.pan, Tilt: STAGE.tilt }, moverLit(255, ORANGE, CUE_PLACE));
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const placed = await clock.now();
  const stage = recording.read();
  const moved = changeOf(stage.frames, device.name, PAN_AT, placing);
  const press = timeOf(stage.frames.filter((frame) => frame.device === device.name && timeOf(frame) < moved).at(-1)!);
  expect(press, "the frame of the press is the last engine frame before clock.advance").toBe(stageAt);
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
  await clock.advance(await framePeriod(ENGINE));
  const pushing = await clock.now();
  await faderTo(programmer, "Blue", 100);
  await degreesTo(programmer, "Pan", PUSHED_PLACE.pan);
  await faderTo(programmer, "Intensity", 50);
  const pushed = await clock.now();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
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
  await clock.advance(await framePeriod(ENGINE));
  const jumping = await clock.now();
  await showAttribute(page, "Palettes");
  await colours.getByRole("button", { name: LIME.name, exact: true }).click();
  await clock.advance(await framePeriod(ENGINE));
  const jumped = await clock.now();
  const last = recording.read();
  const at = changeOf(last.frames, device.name, WHEEL_AT, jumping);
  for (const channel of COLOURS) check(expectValue(last, { fixture: "Mover", channel, from: at, to: jumped, value: LIME.colour[channel] }));
  check(expectValue(last, { fixture: "Mover", channel: "Color wheel", from: at, to: jumped, value: LIME.wheel }));
  await expectOutput(ENGINE, debug, moverLit(128, LIME, PUSHED_PLACE));

  // Type 1.5 in "Fade" and press Release over Lime, 50% intensity and the pan of 500°. At the press the colour wheel jumps from Lime to the Blue of Cue stack 1 (M20).
  // Green, Blue, the dimmers, and the 16-bit pan and tilt go in a straight line from the output to Cue stack 1 in 1.5 s, all from the frame of the press (A 65, RELEASE-CHUNK). Red and White stay at 0.
  await fadeOf(programmer, FADE);
  await clock.advance(await framePeriod(ENGINE));
  const releasing = await clock.now();
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const released = await clock.now();
  const down = recording.read();
  const colourDown = changeOf(down.frames, device.name, WHEEL_AT, releasing);
  const placeDown = startOf(down.frames, device.name, PAN_AT, releasing);
  const dimmerDown = startOf(down.frames, device.name, DIMMER_AT, releasing);
  expect({ placeDown, dimmerDown }, "the pan and the dimmers start their fade at the frame where the colour wheel jumps").toEqual({ placeDown: colourDown, dimmerDown: colourDown });
  for (const checked of [...colourReleaseChecks(down, colourDown, released, LIME.colour), ...placeReleaseChecks(down, placeDown, PUSHED_PLACE), ...dimmerReleaseChecks(down, dimmerDown, 128)]) check(checked);
  for (const channel of ["Pan fine", "Tilt fine"] as const) check(expectValue(down, { fixture: "Mover", channel, from: placeDown + FADE_MS, to: released, value: CUE_PLACE.bytes[channel] }));
  for (const channel of DIMMERS) check(expectValue(down, { fixture: "Mover", channel, from: dimmerDown + FADE_MS, to: released, value: 255 }));
  check(expectNoDroppedFrames(down, { fixture: "Mover", channel: "Red", from: releasing, to: released }));
  await expectOutput(ENGINE, debug, UNDER);

  // Hold new values with the Fade still at 1.5 s: Orange and Stage fade in, then the Blue fader goes to 100% and the Intensity fader to 50% at once.
  // The output is the look of Orange and the Blue fader (Red 102, Green 0, Blue 102, White 153), 50% intensity and Stage.
  await showAttribute(page, "Palettes");
  await colours.getByRole("button", { name: ORANGE.name, exact: true }).click();
  await places.getByRole("button", { name: STAGE.name, exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  await faderTo(programmer, "Blue", 100);
  await faderTo(programmer, "Intensity", 50);
  await expectOutput(ENGINE, debug, moverLit(128, PUSHED, STAGE));

  // Press Release. Red, Green, Blue and White go in a straight line to Cue stack 1, also White, which has 153 at the press.
  // After 0.5 s move the Intensity fader to 40%: the dimmers stop their fade and go to 102 at once, and they stay at 102 after the 1.5 s of the fade.
  // The colour, the pan and the tilt go on, because the new value is only on the dimmers.
  await clock.advance(await framePeriod(ENGINE));
  const holding = await clock.now();
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await clock.advance(FADE_MS / 3);
  const beforeFader = await clock.now();
  await faderTo(programmer, "Intensity", 40);
  const afterFader = await clock.now();

  // Press Lime 0.4 s later, in the fade of the release: the colour fade stops, and each colour channel goes from its value at the output to Lime in 1.5 s.
  // The pan and the tilt go on to Cue stack 1, and the dimmers stay at 102.
  await clock.advance((FADE_MS * 4) / 15);
  await showAttribute(page, "Palettes");
  await colours.getByRole("button", { name: LIME.name, exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const stopped = await clock.now();
  const stops = recording.read();
  const colourStart = changeOf(stops.frames, device.name, WHEEL_AT, holding);
  const limeStart = changeOf(stops.frames, device.name, WHEEL_AT, colourStart);
  expect(limeStart - colourStart, "the press on Lime comes in the fade of the release").toBeLessThan(FADE_MS);
  const placeStart = startOf(stops.frames, device.name, PAN_AT, holding);
  const dimmerStart = startOf(stops.frames, device.name, DIMMER_AT, holding);
  const colourCut = { ...stops, frames: stops.frames.filter((frame) => timeOf(frame) < limeStart) };
  const dimmerCut = { ...stops, frames: stops.frames.filter((frame) => timeOf(frame) <= beforeFader) };
  for (const checked of colourReleaseChecks(colourCut, colourStart, limeStart, PUSHED.colour)) check(checked);
  for (const checked of colourChecks(stops, limeStart, stopped, colourBefore(stops.frames, device.name, limeStart), LIME, 102)) check(checked);
  for (const checked of dimmerReleaseChecks(dimmerCut, dimmerStart, 128)) check(checked);
  for (const channel of DIMMERS) check(expectValue(stops, { fixture: "Mover", channel, from: afterFader, to: stopped, value: 102 }));
  for (const checked of placeReleaseChecks(stops, placeStart, STAGE)) check(checked);
  for (const channel of ["Pan fine", "Tilt fine"] as const) check(expectValue(stops, { fixture: "Mover", channel, from: placeStart + FADE_MS, to: stopped, value: CUE_PLACE.bytes[channel] }));
  check(expectNoDroppedFrames(stops, { fixture: "Mover", channel: "Red", from: holding, to: stopped }));
  await expectOutput(ENGINE, debug, moverLit(102, LIME, CUE_PLACE));

  // Hold the position again: Stage fades in. The programmer holds Lime, Stage and 40% intensity. Press Release, and after 0.6 s press Release all:
  // each fade of the release is in the middle of its line at that frame, and then each channel has its home value at once. Only the colour macro stays at 5.
  await clock.advance(await framePeriod(ENGINE));
  await showAttribute(page, "Palettes");
  await places.getByRole("button", { name: STAGE.name, exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  await expectOutput(ENGINE, debug, moverLit(102, LIME, STAGE));
  const lettingAll = await clock.now();
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await clock.advance((FADE_MS * 2) / 5);
  const midway = await clock.now();
  await useLayout(page, "Show");
  await page.getByRole("button", { name: "Release all", exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const homed = await clock.now();
  const homes = recording.read();
  const allAt = changeOf(homes.frames, device.name, WHEEL_AT, midway);
  expect(allAt - midway, "Release all comes in the fade of the release").toBeLessThan(FADE_MS);
  const running = { ...homes, frames: homes.frames.filter((frame) => timeOf(frame) < allAt) };
  for (const checked of colourReleaseChecks(running, changeOf(homes.frames, device.name, WHEEL_AT, lettingAll), allAt, LIME.colour)) check(checked);
  for (const checked of placeReleaseChecks(running, startOf(homes.frames, device.name, PAN_AT, lettingAll), STAGE)) check(checked);
  for (const checked of dimmerReleaseChecks(running, startOf(homes.frames, device.name, DIMMER_AT, lettingAll), 102)) check(checked);
  for (const channel of [...COLOURS, "Color wheel", "Pan", "Pan fine", "Tilt", "Tilt fine", ...DIMMERS]) check(expectValue(homes, { fixture: "Mover", channel, from: allAt, to: homed, value: 0 }));
  check(expectValue(homes, { fixture: "Mover", channel: "Color macro", from: allAt, to: homed, value: 5 }));
  check(expectNoDroppedFrames(homes, { fixture: "Mover", channel: "Red", from: lettingAll, to: homed }));
  await expectOutput(ENGINE, debug, REST);

  // RELEASE-CHUNK: press Cue stack 1 in Execute: it plays again. Select the Strobe, move the Intensity fader and the Blue fader to 100%, and press Record:
  // Cue stack 2 plays the Strobe with Blue at full, 255 at 1/83. The Strobe has no dimmer channel, so its intensity scales its colour.
  const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
  const uvWash = fixtures.getByRole("button", { name: "UV wash", exact: true });
  const strobe = fixtures.getByRole("button", { name: "Strobe", exact: true });
  const BELOW: Lit = { ...UNDER, "1/83": 255 };
  await useLayout(page, "Show");
  await buttonOf(page, "Cue stack 1").click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await expectOutput(ENGINE, debug, UNDER);
  await useLayout(page, "Programmer");
  await toggle(strobe, true);
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await faderTo(programmer, "Intensity", 100);
  await faderTo(programmer, "Blue", 100);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(strobe).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "true");
  await expectOutput(ENGINE, debug, BELOW);

  // DIMMERLESS-PROGRAMMER: select the Strobe. The programmer holds no value of it: the Intensity fader shows the 100% that the Strobe shows (ALL-FADERS), and no thumb is pink. Cue stack 2 still gives Blue 255 at 1/83.
  const strobeIntensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
  await showFader(page, "Intensity");
  await toggle(strobe, true);
  await expect(strobeIntensity).toHaveAttribute("aria-valuenow", "100");
  await expectHeldFaders(page, { Intensity: false, Red: false, Green: false, Blue: false }, "while the programmer holds no value of the Strobe");
  await expectOutput(ENGINE, debug, BELOW);

  // The Intensity fader at 50%, with no colour held: the programmer dims the Blue of Cue stack 2 as it dims a dimmer, 128 at 1/83. Red and Green stay at 0, so the hue stays.
  await faderTo(programmer, "Intensity", 50);
  await expectOutput(ENGINE, debug, { ...UNDER, "1/83": 128 });
  await useLayout(page, "Programmer");
  await expectHeldFaders(page, { Intensity: true, Red: false, Green: false, Blue: false }, "while the programmer holds only the intensity of the Strobe");

  // Home on the fader gives 0%. The programmer holds 0%, so the Strobe is dark: Blue is 0 in each frame from the press, and 1/83 leaves the output. The Mover and Cue stack 2 do not change.
  await showFader(page, "Intensity");
  const homing = await clock.now();
  await strobeIntensity.press("Home");
  await expect(strobeIntensity).toHaveAttribute("aria-valuenow", "0");
  await expectOutput(ENGINE, debug, UNDER);
  await useLayout(page, "Programmer");
  await expectHeldFaders(page, { Intensity: true, Red: false, Green: false, Blue: false }, "while the programmer holds the intensity 0% of the Strobe");

  // Press Release with the Fade at 1.5 s. The Blue stays 0 until the frame of the press, then goes in a straight line from 0 to the 255 of Cue stack 2 in 1.5 s (A 65).
  await clock.advance(await framePeriod(ENGINE));
  const unholding = await clock.now();
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const unheld = recording.read();
  const unheldAt = startOf(unheld.frames, device.name, STROBE_BLUE_AT, unholding);
  check(expectValue(unheld, { fixture: "Strobe", channel: "Blue", from: frameAfter(unheld.frames, device.name, homing), to: unheldAt, value: 0 }));
  check(expectFade(unheld, { fixture: "Strobe", channel: "Blue", from: unheldAt, to: unheldAt + FADE_MS, start: 0, end: 255, tolerance: { frames: 0, value: 1 } }));
  check(expectNoDroppedFrames(unheld, { fixture: "Strobe", channel: "Blue", from: unholding, to: await clock.now() }));
  await expectOutput(ENGINE, debug, BELOW);
  await useLayout(page, "Programmer");
  await expectHeldFaders(page, { Intensity: false }, "after Release");

  // Select the Mover, the UV wash and the Strobe, each with its button. Press Stage: the Mover goes to Stage in 1.5 s. Then move the Red fader to 100% and the Intensity fader to 40%.
  // The Mover has Red 255, the colour wheel at Red, its dimmers at 102 and Stage. The UV wash has its dimmer at 102 at 1/27. The Strobe has Red 102 at 1/81 and Blue 0.
  await useLayout(page, "Programmer");
  for (const fixture of [mover, uvWash, strobe]) await toggle(fixture, true);
  await showAttribute(page, "Palettes");
  await places.getByRole("button", { name: STAGE.name, exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  await faderTo(programmer, "Red", 100);
  await faderTo(programmer, "Intensity", 40);
  await expectOutput(ENGINE, debug, { ...moverLit(102, RED, STAGE), "1/27": 102, "1/81": 102 });

  // Press Release with the Fade at 1.5 s. Release lets go of all attributes of the three fixtures in one step: at the frame of the press the colour wheel of the Mover jumps
  // to the Blue of Cue stack 1, and each fade channel of the three fixtures starts its fade at the same frame, from its value at the output (A 65).
  // The Strobe keeps its colour until that frame. Then its Red goes in a straight line from 102 to 0, and its Blue from 0 to the 255 of Cue stack 2: no frame has full Red.
  await clock.advance(await framePeriod(ENGINE));
  const chunking = await clock.now();
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const chunked = await clock.now();
  const chunk = recording.read();
  const chunkAt = changeOf(chunk.frames, device.name, WHEEL_AT, chunking);
  const fadeChannels = { "Mover, Spot: Dimmer": DIMMER_AT, "Mover, Red": COLOUR.Red, "Mover, Pan": PAN_AT, "UV wash, Dimmer": UV_DIMMER_AT, "Strobe, Red": STROBE_RED_AT, "Strobe, Blue": STROBE_BLUE_AT };
  const starts = Object.fromEntries(Object.entries(fadeChannels).map(([channel, at]) => [channel, startOf(chunk.frames, device.name, at, chunking)]));
  expect(starts, "each fade channel of the selected fixtures starts its fade at the frame where the colour wheel of the Mover jumps").toEqual(Object.fromEntries(Object.keys(fadeChannels).map((channel) => [channel, chunkAt])));
  check(expectValue(chunk, { fixture: "Strobe", channel: "Red", from: chunking, to: chunkAt, value: 102 }));
  check(expectFade(chunk, { fixture: "Strobe", channel: "Red", from: chunkAt, to: chunkAt + FADE_MS, start: 102, end: 0, tolerance: { frames: 0, value: 1 } }));
  check(expectFade(chunk, { fixture: "Strobe", channel: "Blue", from: chunkAt, to: chunkAt + FADE_MS, start: 0, end: 255, tolerance: { frames: 0, value: 1 } }));
  check(expectFade(chunk, { fixture: "UV wash", channel: "Dimmer", from: chunkAt, to: chunkAt + FADE_MS, start: 102, end: 0, tolerance: { frames: 0, value: 1 } }));
  for (const checked of [...colourReleaseChecks(chunk, chunkAt, chunked, RED.colour), ...placeReleaseChecks(chunk, chunkAt, STAGE), ...dimmerReleaseChecks(chunk, chunkAt, 102)]) check(checked);
  for (const channel of ["Pan fine", "Tilt fine"] as const) check(expectValue(chunk, { fixture: "Mover", channel, from: chunkAt + FADE_MS, to: chunked, value: CUE_PLACE.bytes[channel] }));
  check(expectNoDroppedFrames(chunk, { fixture: "Strobe", channel: "Red", from: chunking, to: chunked }));
  await expectOutput(ENGINE, debug, BELOW);
});
