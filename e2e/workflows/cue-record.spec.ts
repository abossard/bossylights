import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { isDeepStrictEqual } from "node:util";
import type { Command } from "../../ui/src/engine-api.ts";
import { query, request, send, sent } from "../api";
import { barControls, expectHeldThumbs, expectPinkButton, inLayout, useLayout } from "../layout";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;
/** The UV wash of the garage rig at 1/27 to 1/30: its dimmer is at 1/27. */
const UV = 27;
const GROUP = "Stage";

type Look = { spot: number; wash: number; uv: number; at21: number; lit: number };

/** The dimmer channels of the Mover and the UV wash, 1/21, and the number of channels that are not 0, in the channels of universe 1 from address 1. */
const lookOf = (channels: number[]): Look => ({ spot: channels[SPOT - 1], wash: channels[WASH - 1], uv: channels[UV - 1], at21: channels[20], lit: channels.filter((value) => value > 0).length });

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Look = { spot: 0, wash: 0, uv: 0, at21: 5, lit: 1 };
/** The group Stage at full intensity: 255 at 1/6, 1/14 and 1/27. */
const FULL: Look = { spot: 255, wash: 255, uv: 255, at21: 5, lit: 4 };
/** The group Stage at 50% intensity: 128 at 1/6, 1/14 and 1/27. */
const HALF: Look = { spot: 128, wash: 128, uv: 128, at21: 5, lit: 4 };

/** The second group of the cue with many fixtures: the Ball at 1/31 to 1/79 and the Strobe at 1/81 to 1/87. */
const FRONT = "Front";

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/**
 * The cue with many fixtures and groups at the output (CUE-MANY-FIXTURES):
 * - the Mover at pan 300° of its travel of 540°: 300 × 65535 / 540 = 36408, so 142 at 1/1 and 56 at 1/2.
 *   At tilt 100° of its travel of 190°: 100 × 65535 / 190 = 34492, so 134 at 1/3 and 188 at 1/4.
 * - the group Stage at full: 255 at 1/6, 1/14 and 1/27. The colour macro of the Mover stays at 5 at 1/21.
 * - the group Front at 50%: 128 at the master dimmer of the Ball, 1/36.
 * - the Ball at Red 100% and Green 50%: 255 and 128 on the red and the green channel of each of its 10 LEDs, from 1/38 in steps of 4.
 * - the Strobe at Blue 100%. It has no dimmer channel, so its intensity of 50% scales the blue (A 19): 128 at 1/83.
 */
const MANY: Lit = {
  "1/1": 142, "1/2": 56, "1/3": 134, "1/4": 188, "1/6": 255, "1/14": 255, "1/21": 5, "1/27": 255, "1/36": 128,
  ...Object.fromEntries(Array.from({ length: 10 }, (_, led): [string, number][] => [[`1/${38 + 4 * led}`, 255], [`1/${39 + 4 * led}`, 128]]).flat()),
  "1/83": 128,
};

/**
 * The Mover at full intensity with a colour that its colour wheel at 1/8 does not have (CUE-WHEEL-COLOUR). The Spot of the Mover has the colour wheel,
 * and the Wash mixes the colour with its red, green, blue and white channels at 1/16 to 1/19. The colour macro of the Wash stays at 5 at 1/21.
 * The home value of Pan of the Ball stays at 64 at 1/31.
 * - Green 80% and Blue 100% give 204 at 1/17 and 255 at 1/18. The nearest colour of the wheel is Light blue, 104 to 112: 108 at 1/8.
 * - Red 100% and Green 60% give 255 at 1/16 and 153 at 1/17. The nearest colour of the wheel is Orange, 32 to 40: 36 at 1/8.
 * The two colours have no shared part, so the white channel stays at 0.
 */
const LIGHT_BLUE: Lit = { "1/6": 255, "1/8": 108, "1/14": 255, "1/17": 204, "1/18": 255, "1/21": 5, "1/31": 64 };
const ORANGE: Lit = { "1/6": 255, "1/8": 36, "1/14": 255, "1/16": 255, "1/17": 153, "1/21": 5, "1/31": 64 };

/** The output at rest after the home values of CUE-MANY-FIXTURES: Red of the Mover at 40 at 1/16, the colour macro at 5 at 1/21 and Pan of the Ball at 64 at 1/31. */
const HOMED: Lit = { "1/16": 40, "1/21": 5, "1/31": 64 };

/** The group of the Wave in STEP-REMOVE: only the Strobe at 1/81 to 1/87, with Red at 1/81, Green at 1/82 and Blue at 1/83. */
const SIDE = "Side";
/** Two free look numbers for the old sequence and the Wave of STEP-REMOVE and SEQUENCE-REMOVE. */
const SEQUENCE_LOOK = 20;
const WAVE_LOOK = 21;
/** The Wave on the group Side takes the colour of the cue of Cue stack 4, Red 100% and Green 60%: 255 at 1/81 and 153 at 1/82, over the home values. */
const WAVE: Lit = { ...HOMED, "1/81": 255, "1/82": 153 };

/** Sends `command` and gives the play that the engine started. */
async function started(engine: string, command: Command) {
  const reply = await send(engine, command);
  expect(reply, JSON.stringify(command)).toHaveProperty("Started");
  return (reply as Extract<typeof reply, { Started: unknown }>).Started.play;
}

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

/** In the patch, selects 1/`address` on the universe grid and opens the options of `fixture`. The Home value field of `channel` shows 0: type `value` and press Enter. */
async function homeTo(page: Page, address: number, fixture: string, channel: string, value: number) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: `1/${address}`, exact: true }).click();
  await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
  const field = page.getByLabel(`Options of ${fixture}`, { exact: true }).getByLabel(`Home value of ${channel}`, { exact: true });
  await expect(field).toHaveValue("0");
  await field.fill(String(value));
  await field.press("Enter");
  await expect(field).toHaveValue(String(value));
}

/** The debug mode of the output (Q50): the look of universe 1. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, ...lookOf(bytes) };
}

/** Moves the Intensity fader to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, percent: number) {
  await useLayout(page, "Programmer");
  const intensity = page.getByRole("region", { name: "Programmer" }).getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  for (let at = 100; at > percent; at -= 10) await intensity.press("PageDown");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(percent));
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

/** Checks the debug mode in the UI: `value` at 1/6, 1/14 and 1/27, 5 at 1/21, and no other channel that is not 0. */
async function expectDebug(debug: Locator, value: number) {
  await inLayout(debug.page(), "Outputs", async () => {
    await expect(debug.locator("[data-channel]")).toHaveCount(value === 0 ? 1 : 4);
    for (const channel of [SPOT, WASH, UV]) await expect(debug.locator(`[data-channel="1/${channel}"]`)).toHaveCount(value === 0 ? 0 : 1);
    if (value !== 0) for (const channel of [SPOT, WASH, UV]) await expect(debug.locator(`[data-channel="1/${channel}"]`)).toHaveAttribute("data-value", String(value));
    await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");
  });
}

/** The button of the cue stack `name` in Execute. Its name starts with the name of the cue stack. */
function buttonOf(page: Page, name: string) {
  return page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: new RegExp(`^${name}\\b`) });
}

// CUE-RECORD-FIRST (Q14, Q15, Q16, M5, M12): the operator builds a cue in the programmer (Q14). The group button Stage selects the Mover and the UV wash (Q15),
// and the Intensity fader at full gives 255 at 1/6, 1/14 and 1/27. The operator presses Record in the programmer: the desk stores the values as a cue
// in a new cue stack, and the new cue stack starts. The programmer releases its values (M12). The cue stack now gives the values, so the DMX output
// does not change: the test checks each frame that the output sends, from the press on Record on.
// The programmer holds no value after Record: the Intensity fader of Stage shows 0, the value that the programmer holds (A 9).
// A Release in the programmer leaves the values of the cue at the output. The programmer has priority over all cue stacks: Stage at 50% gives 128,
// and a Release gives the 255 of the cue again, because the cue stack below gets control again.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 17) After Record the programmer also clears the selection, as CLEAR in MagicQ deselects the heads. Each fixture button and group button is then not pressed.
// CUE-PLAY-BUTTON (Q14, M12, A 18): each new cue stack gets a button with its name in Execute, "Cue stack 1", then "Cue stack 2". The button is pressed
// while its cue stack runs. A press stops the cue stack, and its channels go back to the value below: here the home value, 0 at 1/6, 1/14 and 1/27.
// A second press starts the cue stack again, and the output sends the values of the cue. The test stops Cue stack 1 before it records Cue stack 2,
// so that only one cue stack runs at a time: the priority of two cue stacks is in CUE-FADE.
// CUE-MANY-FIXTURES (Q14, Q15, Q16, M5, M12, M7): one cue holds many fixtures and groups, each with the attributes that the operator changed (Q16).
// The operator stores the group Front with the Ball and the Strobe. Stage goes to full and Front to 50% intensity. Then a tap on a fixture starts a new
// selection (A 7): the Ball gets Red 100% and Green 50%, the Strobe gets Blue 100%, and the Mover gets pan 300° and tilt 100° (M5). Record stores the cue
// in "Cue stack 3". The output does not change (M12), and the button of Cue stack 3 stops and plays each attribute at the output (values in MANY).
// Record stores only the changed attributes (M7): the cue holds no position of the Ball and no colour of the Mover. So, while Cue stack 3 plays,
// a new home value of Pan of the Ball (64 at 1/31) and of Red of the Mover (40 at 1/16) goes to the output.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 19) On a fixture with colour mixing and no dimmer channel, the intensity scales the colour, as the virtual dimmer of MagicQ. For example, intensity 50%
// and Blue 100% give 128. The programmer and a cue give the same value, so the output does not change at Record (M12). With no intensity, the colour goes
// to the output unchanged.
// CUE-WHEEL-COLOUR (Q13, Q14, M5, M12): the operator sets a colour on the Mover with the Red, Green and Blue faders. The Wash mixes the colour,
// and the colour wheel of the Spot goes to the slot of the nearest colour of the wheel (Q13), also for a colour that the wheel does not have.
// The desk does not refuse the colour. Record stores the colour in "Cue stack 4" (M5), and the output does not change (M12).
// The button of Cue stack 4 stops it, and a second press plays the cue: the output sends the same slot of the wheel again.
// The decision for a missing decision, in DECISIONS.md:
// (A 20) The nearest colour of a wheel is the slot with one colour that has the smallest distance in red, green and blue.
// STEP-REMOVE (Q14, Q16, M5, M12): the desk has no step. The engine refuses the old command PutStep, and the output does not change.
// A Wave refers to a cue in place of a step. The desk has no control that makes or plays a Wave (FX-2D replaces it),
// so the test makes and plays it through the engine API, with the cues that it recorded in the UI. The Wave on the group Side takes the colour of the cue of Cue stack 4.
// The old look pads are gone: Execute has only the buttons of the 4 cue stacks, and the page has no control for the Wave.
// SEQUENCE-REMOVE (Q19, M3): the desk has no sequence. A cue stack with chase timing replaces it (CHASE). The engine refuses the old command PutSequence,
// the output does not change, the engine has no look for it, and the Wave stays until FX-2D.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 21) A Wave that refers to a cue takes the colour of each entry of the cue as a swatch, in the order of the entries. An entry with no colour gives no swatch.
// PROGRAMMER-PINK (owner, 2026-12-14; desk layout round 3, A 109): pink shows the programmer. A fader of a value that the programmer holds has a pink thumb, also at 0%, and Record and Release are pink.
// The picture holds the colour as one value and the position as one value: Red, Green and Blue have a pink thumb together, and so have Pan and Tilt. A Release or a Record gives the thumbs their normal colour,
// and a Release gives the same DMX output as before the programmer held the values. The test reads the thumbs from the pixels of the screen, and the DMX values at the output.
test("press the group button Stage, set the intensity to full and press Record: the new cue stack starts, the programmer releases the values, the output does not change, and a Release in the programmer leaves the values of the cue at the output. The button of each new cue stack in Execute stops and starts it. One cue holds many fixtures and groups with the intensity, colour, pan and tilt that you changed: Record stores only these, and the button plays each of them at the output. A colour on the Mover gives the slot of the nearest colour of its colour wheel, also when the button plays the cue. The desk has no step and no sequence: the engine refuses both, a Wave plays a recorded cue, and the desk has no old look pad", { tag: ["@CUE-RECORD-FIRST", "@CUE-PLAY-BUTTON", "@CUE-MANY-FIXTURES", "@CUE-WHEEL-COLOUR", "@STEP-REMOVE", "@CUE-RECORD-FRAMES", "@SEQUENCE-REMOVE", "@CLOCK-CHECK-DELTAS", "@PROGRAMMER-PINK"] }, async ({ page, engine: ENGINE, network, frames: allFrames, clock }) => {
  const device = await network.plug("Strip");
  const to = device.address;
  /** The channels of each frame that the fake device received, in the order of arrival. */
  const frames = () => allFrames().filter((frame) => frame.device === device.name).map((frame) => frame.channels);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
  const debug = await debugOf(page, to);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });

  // The group Stage of GROUP-MAKE: select the Mover and the UV wash, type the name Stage and store the group. Then clear the selection.
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer" });
  const mover = programmer.getByRole("button", { name: "Mover", exact: true });
  const uv = programmer.getByRole("button", { name: "UV wash", exact: true });
  await toggle(mover, true);
  await toggle(uv, true);
  await programmer.getByLabel("Group name", { exact: true }).fill(GROUP);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  const group = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: GROUP, exact: true });
  await expect(group).toHaveCount(1);
  await toggle(mover, false);
  await toggle(uv, false);
  await expect(group).toHaveAttribute("aria-pressed", "false");

  // Press the group button Stage and set the intensity to full: 255 at 1/6, 1/14 and 1/27. Each frame at the output gives the same values.
  await toggle(group, true);
  await intensityTo(page, 100);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expect.poll(() => frames().length > 0 && lookOf(frames().at(-1)!)).toEqual(FULL);
  await expectDebug(debug, 255);

  // PROGRAMMER-PINK: the programmer holds the intensity of Stage, so the Intensity fader has a pink thumb. It holds no pan, tilt or colour, so these faders of the Mover have a paper thumb.
  // Record and Release are pink. The Grand Master is not a value of the programmer, so its thumb is not pink.
  await useLayout(page, "Programmer");
  await expectHeldThumbs(programmer, { Intensity: true, Pan: false, Tilt: false, Red: false, Green: false, Blue: false }, "while the programmer holds Intensity 100% of Stage");
  await expectHeldThumbs(await barControls(page), { "Grand Master": false }, "while the programmer holds Intensity 100% of Stage");
  await expectPinkButton(programmer.getByRole("button", { name: "Record", exact: true }), "Record in the programmer");
  await expectPinkButton((await barControls(page)).getByRole("button", { name: "Release", exact: true }), "Release in the bar");

  // Press Record. The programmer clears the selection (A 17).
  const atRecord = frames().length;
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(group).toHaveAttribute("aria-pressed", "false");
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await expect(uv).toHaveAttribute("aria-pressed", "false");

  // The programmer released the values: press Stage, and the Intensity fader shows 0, the intensity that the programmer holds.
  await toggle(group, true);
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await expect(intensity).toHaveAttribute("aria-valuenow", "0");
  await expectHeldThumbs(programmer, { Intensity: false, Pan: false, Tilt: false, Red: false, Green: false, Blue: false }, "after Record: the programmer holds no value");

  // The new cue stack plays the cue: the output does not change. Each frame from the press on Record gives 255 at 1/6, 1/14 and 1/27.
  const released = frames().length;
  await clock.advance(100);
  expect(frames().length).toBeGreaterThan(released);
  expect(frames().slice(atRecord).map(lookOf).filter((look) => JSON.stringify(look) !== JSON.stringify(FULL))).toEqual([]);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);

  // A Release in the programmer leaves the values of the cue at the output. The desk does not refuse it.
  await useLayout(page, "Programmer");
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);

  // The programmer has priority over the cue stack: Stage at 50% gives 128 at 1/6, 1/14 and 1/27.
  await intensityTo(page, 50);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
  await expectDebug(debug, 128);
  await useLayout(page, "Programmer");
  await expectHeldThumbs(programmer, { Intensity: true }, "while the programmer holds Intensity 50% over Cue stack 1");

  // Release: the cue stack below gets control again, and the output gives the 255 of the cue. The Intensity fader shows 0, and its thumb is not pink.
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);
  await useLayout(page, "Programmer");
  await expect(intensity).toHaveAttribute("aria-valuenow", "0");
  await expectHeldThumbs(programmer, { Intensity: false }, "after Release");

  // No frame from the press on Record went below the values of the programmer or the cue: 128 to 255 at 1/6, 1/14 and 1/27, 5 at 1/21, and no other channel.
  const last = frames().length;
  await clock.advance(100);
  expect(frames().length).toBeGreaterThan(last);
  expect(frames().slice(atRecord).map(lookOf).filter((look) => look.lit !== 4 || look.at21 !== 5 || Math.min(look.spot, look.wash, look.uv) < 128)).toEqual([]);
  expect(lookOf(frames().at(-1)!)).toEqual(FULL);

  // PROGRAMMER-PINK: Home on the Intensity fader sets 0%. The programmer holds 0% over the cue stack, so the output goes to rest, and the thumb at 0% is pink.
  await useLayout(page, "Programmer");
  await intensity.focus();
  await intensity.press("Home");
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);
  await useLayout(page, "Programmer");
  await expect(intensity).toHaveAttribute("aria-valuenow", "0");
  await expectHeldThumbs(programmer, { Intensity: true }, "while the programmer holds Intensity 0% over Cue stack 1");

  // Release takes the pink away and gives the output of before: the 255 of the cue.
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);
  await useLayout(page, "Programmer");
  await expectHeldThumbs(programmer, { Intensity: false }, "after Release of Intensity 0%");

  // Execute has one button for the new cue stack, with its name "Cue stack 1" (A 18). It is pressed, because the cue stack runs.
  await useLayout(page, "Show");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const first = buttonOf(page, "Cue stack 1");
  await expect(first).toHaveCount(1);
  await expect(first).toContainText("Cue stack 1");
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(1);
  await expect(first).toHaveAttribute("aria-pressed", "true");

  // PROGRAMMER-PINK: Record in the options of a cue stack is pink too. The press on the button of the cue stack in Cue stack options does not stop it.
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await toggle(optionsButton, true);
  await first.click();
  const options = page.getByLabel("Options of Cue stack 1", { exact: true });
  await expect(options).toHaveCount(1);
  await expectPinkButton(options.getByRole("button", { name: "Record", exact: true }), "Record in the options of Cue stack 1");
  await toggle(optionsButton, false);
  await expect(options).toHaveCount(0);
  await expect(first).toHaveAttribute("aria-pressed", "true");

  // Press the button: the cue stack stops, and its channels go back to the home value. The output is at rest again: 0 at 1/6, 1/14 and 1/27, 5 at 1/21.
  await toggle(first, false);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);
  await expect.poll(() => frames().length > 0 && lookOf(frames().at(-1)!)).toEqual(REST);

  // Press it again: the cue stack starts, and the output sends the values of the cue, 255 at 1/6, 1/14 and 1/27.
  await useLayout(page, "Show");
  await toggle(first, true);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);

  // Stop Cue stack 1 again. Then program a second cue: Stage at 50% gives 128 at 1/6, 1/14 and 1/27.
  await useLayout(page, "Show");
  await toggle(first, false);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await useLayout(page, "Programmer");
  if ((await group.getAttribute("aria-pressed")) !== "true") await toggle(group, true);
  await intensityTo(page, 50);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });

  // Press Record: the desk stores the cue in the new cue stack "Cue stack 2", and Execute gets its button. The new cue stack runs, so its button is pressed.
  // Cue stack 1 stays stopped. The output does not change: 128 at 1/6, 1/14 and 1/27.
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  const second = buttonOf(page, "Cue stack 2");
  await expect(second).toHaveCount(1);
  await expect(second).toContainText("Cue stack 2");
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(2);
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Programmer");
  await expect(intensity).toHaveAttribute("aria-valuenow", "0");
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
  await expectDebug(debug, 128);

  // Press the button of Cue stack 2: it stops, and the output is at rest.
  await useLayout(page, "Show");
  await toggle(second, false);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);

  // Each button plays its own cue: Cue stack 1 gives 255, and a second press stops it.
  await toggle(first, true);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);
  await useLayout(page, "Show");
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await toggle(first, false);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);

  // Cue stack 2 gives 128 again, and a second press stops it.
  await useLayout(page, "Show");
  await toggle(second, true);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
  await expectDebug(debug, 128);
  await toggle(second, false);
  await expect.poll(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);
  await expect.poll(() => frames().length > 0 && lookOf(frames().at(-1)!)).toEqual(REST);

  // CUE-MANY-FIXTURES: store the group Front with the Ball and the Strobe. Then clear the selection.
  await useLayout(page, "Programmer");
  const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
  const ball = fixtures.getByRole("button", { name: "Ball", exact: true });
  const strobe = fixtures.getByRole("button", { name: "Strobe", exact: true });
  await toggle(ball, true);
  await toggle(strobe, true);
  await programmer.getByLabel("Group name", { exact: true }).fill(FRONT);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  const front = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: FRONT, exact: true });
  await expect(front).toHaveCount(1);
  await toggle(ball, false);
  await toggle(strobe, false);

  // The group Stage at full, and the group Front at 50%.
  await toggle(group, true);
  await intensityTo(page, 100);
  await toggle(front, true);
  await expect(group).toHaveAttribute("aria-pressed", "false");
  await intensityTo(page, 50);

  // A tap on the Ball starts a new selection (A 7): Red 100% and Green 50%.
  await toggle(ball, true);
  await expect(strobe).toHaveAttribute("aria-pressed", "false");
  await expect(front).toHaveAttribute("aria-pressed", "false");
  await faderTo(programmer, "Red", 100);
  await faderTo(programmer, "Green", 50);
  // PROGRAMMER-PINK: the programmer holds the intensity of the Ball from Front and its colour. The colour is one value, so Blue at 0% has a pink thumb with Red and Green.
  await expectHeldThumbs(programmer, { Intensity: true, Red: true, Green: true, Blue: true }, "while the programmer holds the intensity and the colour of the Ball");

  // A tap on the Strobe starts a new selection: Blue 100%.
  await toggle(strobe, true);
  await expect(ball).toHaveAttribute("aria-pressed", "false");
  await faderTo(programmer, "Blue", 100);
  await expectHeldThumbs(programmer, { Intensity: true, Red: true, Green: true, Blue: true }, "while the programmer holds the intensity and the colour of the Strobe");

  // A tap on the Mover starts a new selection: pan 300° and tilt 100°.
  await toggle(mover, true);
  await expect(strobe).toHaveAttribute("aria-pressed", "false");
  await faderTo(programmer, "Pan", 300);
  await faderTo(programmer, "Tilt", 100);
  // PROGRAMMER-PINK: the programmer holds the intensity of the Mover from Stage and its position, and no colour. The position is one value: Pan and Tilt have a pink thumb together.
  await expectHeldThumbs(programmer, { Intensity: true, Pan: true, Tilt: true, Red: false, Green: false, Blue: false }, "while the programmer holds the intensity and the position of the Mover");

  // The output sends each value of the programmer, and the UI shows them in the debug mode.
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MANY });
  await expectLit(debug, MANY);

  // Press Record: the desk stores the cue in the new cue stack "Cue stack 3", and Execute gets its button. Cue stack 3 runs, so its button is pressed.
  // Cue stacks 1 and 2 stay stopped. The programmer clears the selection (A 17).
  const atMany = frames().length;
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  const third = buttonOf(page, "Cue stack 3");
  await expect(third).toHaveCount(1);
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(3);
  await expect(third).toHaveAttribute("aria-pressed", "true");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Programmer");
  for (const button of [mover, ball, strobe, group, front]) await expect(button).toHaveAttribute("aria-pressed", "false");

  // The output does not change (M12): each frame from the press on Record gives the values of MANY.
  const recorded = frames().length;
  await clock.advance(100);
  expect(frames().length).toBeGreaterThan(recorded);
  expect(frames().slice(atMany).map(litOf).filter((lit) => !isDeepStrictEqual(lit, MANY))).toEqual([]);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MANY });
  await expectLit(debug, MANY);

  // Press the button of Cue stack 3: it stops. The programmer holds no value, so each channel goes back to its home value: only 5 at 1/21.
  await useLayout(page, "Show");
  await toggle(third, false);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: { "1/21": 5 } });
  await expectLit(debug, { "1/21": 5 });

  // Press it again: the output sends each value of the cue.
  await useLayout(page, "Show");
  await toggle(third, true);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MANY });
  await expectLit(debug, MANY);

  // Record stored only the changed attributes (M7). The cue holds no position of the Ball and no colour of the Mover,
  // so a new home value goes to the output while Cue stack 3 plays: Pan of the Ball at 64 gives 64 at 1/31, and Red of the Mover at 40 gives 40 at 1/16.
  await homeTo(page, 31, "Ball", "Pan", 64);
  await homeTo(page, 1, "Mover", "Red", 40);
  const homed: Lit = { ...MANY, "1/16": 40, "1/31": 64 };
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: homed });
  await expectLit(debug, homed);

  // Press the button of Cue stack 3: it stops, and the output sends only the home values: 40 at 1/16, 5 at 1/21 and 64 at 1/31.
  await useLayout(page, "Show");
  await toggle(third, false);
  const rest = HOMED;
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: rest });
  await expectLit(debug, rest);
  await expect.poll(() => frames().length > 0 && litOf(frames().at(-1)!)).toEqual(rest);

  // CUE-WHEEL-COLOUR: a tap on the Mover starts a new selection. Intensity full, Green 80% and Blue 100%. The colour wheel has no such colour,
  // so it goes to the nearest colour, Light blue: 108 at 1/8. The desk does not refuse the colour.
  await useLayout(page, "Programmer");
  await toggle(mover, true);
  await intensityTo(page, 100);
  await faderTo(programmer, "Green", 80);
  await faderTo(programmer, "Blue", 100);
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: LIGHT_BLUE });
  await expectLit(debug, LIGHT_BLUE);

  // PROGRAMMER-PINK: the programmer holds the intensity and the colour of the Mover, and no position. Red has a pink thumb at 0%, with Green and Blue.
  await useLayout(page, "Programmer");
  await expectHeldThumbs(programmer, { Intensity: true, Pan: false, Tilt: false, Red: true, Green: true, Blue: true }, "while the programmer holds the intensity and the colour of the Mover");

  // Release: the thumbs are not pink, and the output is the same as before the programmer held the values: only the home values. The intensity goes back to full for the next colour.
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);
  await useLayout(page, "Programmer");
  await expectHeldThumbs(programmer, { Intensity: false, Pan: false, Tilt: false, Red: false, Green: false, Blue: false }, "after Release of the colour of the Mover");
  await intensityTo(page, 100);

  // Red 100%, Green 60% and Blue 0%: the nearest colour of the wheel is now Orange, 36 at 1/8.
  await faderTo(programmer, "Red", 100);
  await faderTo(programmer, "Green", 60);
  await faderTo(programmer, "Blue", 0);
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
  await expectLit(debug, ORANGE);

  // Press Record: the desk stores the cue in the new cue stack "Cue stack 4", and Cue stack 4 runs. The programmer clears the selection (A 17).
  const atWheel = frames().length;
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  const fourth = buttonOf(page, "Cue stack 4");
  await expect(fourth).toHaveCount(1);
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(4);
  await expect(fourth).toHaveAttribute("aria-pressed", "true");
  for (const button of [first, second, third]) await expect(button).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Programmer");
  await expect(mover).toHaveAttribute("aria-pressed", "false");

  // The output does not change (M12): each frame from the press on Record gives the values of ORANGE, with 36 at 1/8.
  const wheeled = frames().length;
  await clock.advance(100);
  expect(frames().length).toBeGreaterThan(wheeled);
  expect(frames().slice(atWheel).map(litOf).filter((lit) => !isDeepStrictEqual(lit, ORANGE))).toEqual([]);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
  await expectLit(debug, ORANGE);

  // Press the button of Cue stack 4: it stops, and the output sends only the home values. The colour wheel goes back to 0 at 1/8.
  await useLayout(page, "Show");
  await toggle(fourth, false);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: rest });
  await expectLit(debug, rest);

  // Press it again: the button plays the cue, and the colour wheel goes to the slot of Orange again, 36 at 1/8.
  await useLayout(page, "Show");
  await toggle(fourth, true);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
  await expectLit(debug, ORANGE);
  await expect.poll(() => frames().length > 0 && litOf(frames().at(-1)!)).toEqual(ORANGE);

  // STEP-REMOVE: the engine has no step. It refuses the old command PutStep, which the type Command no longer has, and the output does not change.
  const oldStep = { PutStep: { look: SEQUENCE_LOOK, name: "Old step", step: { target: { Fixture: { fixture: 1 } }, values: { intensity: 65535 } } } } as unknown as Command;
  expect(await request(ENGINE, { Send: { command: oldStep } })).toEqual({ Refused: { reason: "NotACommand" } });
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
  await expectLit(debug, ORANGE);

  // Press the button of Cue stack 4: it stops, and the output sends only the home values.
  await useLayout(page, "Show");
  await toggle(fourth, false);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);

  // Store the group Side with the Strobe. Then clear the selection.
  await useLayout(page, "Programmer");
  await toggle(strobe, true);
  await programmer.getByLabel("Group name", { exact: true }).fill(SIDE);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  const side = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: SIDE, exact: true });
  await expect(side).toHaveCount(1);
  await toggle(strobe, false);

  // SEQUENCE-REMOVE: the engine has no sequence. It refuses the old command PutSequence, which the type Command no longer has, and the output does not change.
  const { looks } = await query(ENGINE);
  const lookNamed = (name: string) => looks.find((look) => look.name === name)!.look;
  const oldSequence = { PutSequence: { look: SEQUENCE_LOOK, name: "Stage sequence", sequence: { items: [{ look: lookNamed("Cue stack 1") }] } } } as unknown as Command;
  expect(await request(ENGINE, { Send: { command: oldSequence } })).toEqual({ Refused: { reason: "NotACommand" } });
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);
  // The engine has no look for the old sequence: no look has its number, its name or a sequence, and a start of its number gives a refusal.
  const after = (await query(ENGINE)).looks;
  expect(after.filter((look) => look.look === SEQUENCE_LOOK || look.name === "Stage sequence" || "sequence" in look)).toEqual([]);
  expect(await send(ENGINE, { StartLook: { look: SEQUENCE_LOOK } })).toEqual({ Refused: { reason: "NoSuchLook" } });
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);

  // The Wave stays until FX-2D. It refers to a cue (no control in the desk makes it): the Wave on the group Side takes its colour from the cue of Cue stack 4 (A 21).
  expect(await send(ENGINE, { PutPattern: { look: WAVE_LOOK, name: "Side wave", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Cue: { look: lookNamed("Cue stack 4") } } } } } })).toBe("Accepted");

  // The old look pads are gone: the grid of Execute has only the buttons of the 4 cue stacks (EXEC-CELLS), and no control on the page has the name of the sequence or the Wave.
  await useLayout(page, "Show");
  await expect(execute.getByRole("grid").getByRole("button")).toHaveCount(4);
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(4);
  await expect(page.getByRole("button", { name: /Stage sequence|Side wave/ })).toHaveCount(0);
  await expect(page.getByText(/Stage sequence|Side wave/)).toHaveCount(0);
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });

  // The Wave gives the Strobe the colour of the cue of Cue stack 4: 255 at 1/81 and 153 at 1/82. The cue has one colour, so the Wave does not change in time.
  const wave = await started(ENGINE, { StartLook: { look: WAVE_LOOK } });
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: WAVE });
  await expectLit(debug, WAVE);
  await useLayout(page, "Show");
  for (const button of [first, second, third, fourth]) await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await send(ENGINE, { StopLook: { play: wave } })).toBe("Accepted");
  await expect.poll(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);
  await expect.poll(() => frames().length > 0 && litOf(frames().at(-1)!)).toEqual(HOMED);
});
