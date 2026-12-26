import { type Clock, expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Command } from "../../ui/src/engine-api.ts";
import { framePeriod, query, request, send, sent } from "../api";
import { changes, expectShown } from "../delta";
import { barControls, channelOf, expectHeldFaders, expectHeldMark, expectHeldThumbs, expectPinkButton, inLayout, pressUndo, programmerOf, setChannels, showAttribute, showFader, showMasters, useLayout } from "../layout";
import { afterEngine, afterFile, afterFrames } from "../settled";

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
/** The name that the operator gives Cue stack 2 in the line beside Record (RECORD-RESULT). It starts with the old name, so the button is found by it. */
const HALF_NAME = "Cue stack 2 half";
/** The cues with a group entry for Stage before the Ball joins it: those of Cue stacks 1, 2, 3 and 7 (STORE-REPLACES). */
const STAGE_CUES = 4;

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

/** RECORD-MODE: the second output sends the universes 2 to 5 of the 4 lines of the LED Matrix. Each line has 80 pixels with 4 channels: red, green, blue and white. */
const MATRIX_OUTPUT = 13;
const LINES = [2, 3, 4, 5];
const PIXELS = 80;
/** Green 100% on the 4 lines of the LED Matrix: 255 on the green channel of each pixel. The LED Matrix has no dimmer channel, and with no intensity its colour goes to the output unchanged (A 19). */
const MATRIX_GREEN: Lit = Object.fromEntries(LINES.flatMap((universe) => Array.from({ length: PIXELS }, (_, pixel): [string, number] => [`${universe}/${4 * pixel + 2}`, 255])));

/** PROGRAMMER-CHANNELS: the channels of each line of the LED Matrix. The 4 lines have 1,280 channels. */
const LINE_CHANNELS = 4 * PIXELS;
/** Each channel of the 4 lines of the LED Matrix at `value`. */
const matrixAt = (value: number): Lit => Object.fromEntries(LINES.flatMap((universe) => Array.from({ length: LINE_CHANNELS }, (_, at): [string, number] => [`${universe}/${at + 1}`, value])));
/** Cue stack 8: channels 5 and 8 of the Mover at 40, and the 1,280 channels of the LED Matrix at 200. The Intensity 50% of the cue does not scale them. */
const CHANNELS: Lit = { "1/5": 40, "1/8": 40, ...matrixAt(200) };

/** Each channel of `lit` at 0: the change when these channels go dark. */
const darkOf = (lit: Lit): Lit => Object.fromEntries(Object.keys(lit).map((channel) => [channel, 0]));

/** RECORD-MODE: the channels of Cue stack 3 (MANY) that are not on the Mover: the UV wash at 1/27, the Ball at 1/36 and on its 10 LEDs, and the Strobe at 1/83. */
const NOT_MOVER: Lit = Object.fromEntries(Object.entries(MANY).filter(([channel]) => Number(channel.slice("1/".length)) > 23));
/** The Mover with Blue 100% from the programmer, over Cue stack 3: the Wash of the Mover gives 255 at 1/18 in place of the home value of Red at 1/16, and the colour wheel goes to Blue, 72 at 1/8. */
const BLUE: Lit = { "1/8": 72, "1/16": 0, "1/18": 255 };
/** The group master of Stage at 50% scales the dimmers of the Mover and the UV wash: 255 × 128 / 255 = 128 at 1/6, 1/14 and 1/27. */
const STAGE_HALF: Lit = { "1/6": 128, "1/14": 128, "1/27": 128 };
/**
 * The Grand Master at 50% multiplies with the group master of Stage: 255 × (128 / 255)² = 64.25 gives 64 at 1/6, 1/14 and 1/27.
 * It scales the Ball at 50%: 64 at 1/36. The Strobe has no dimmer channel, so it scales the Blue of the Strobe at 50%: 64 at 1/83 (A 19). The LEDs of the Ball stay as they are.
 */
const MASTERS_HALF: Lit = { "1/6": 64, "1/14": 64, "1/27": 64, "1/36": 64, "1/83": 64 };
/** The Grand Master at 50% also scales the Green of the LED Matrix, which has no dimmer channel: 255 × 128 / 255 = 128 on the green channel of each pixel. */
const MATRIX_HALF: Lit = Object.fromEntries(Object.keys(MATRIX_GREEN).map((channel) => [channel, 128]));
/**
 * Blackout sets the intensity to 0: the dimmers of the Mover, the UV wash and the Ball, and the Blue of the Strobe, which has no dimmer channel.
 * The position and the colour of the Mover and the colour of the LEDs of the Ball stay as they are. With the LED Matrix lit, its Green also goes to 0: it has no dimmer channel.
 */
const BLACKOUT_ONE: Lit = { "1/6": 0, "1/14": 0, "1/27": 0, "1/36": 0, "1/83": 0 };
const BLACKOUT: Lit = { ...BLACKOUT_ONE, ...darkOf(MATRIX_GREEN) };
/**
 * Cue stack 5 alone, from the Record option Touched fixtures: each attribute of the Mover. Its position (300° and 100°) and its full intensity come from Cue stack 3,
 * and Blue 100% comes from the programmer. The home value of Pan of the Ball stays at 64 at 1/31, and the colour macro of the Mover at 5 at 1/21.
 */
const TOUCHED: Lit = { "1/1": 142, "1/2": 56, "1/3": 134, "1/4": 188, "1/6": 255, "1/8": 72, "1/14": 255, "1/18": 255, "1/21": 5, "1/31": 64 };

/** CUE-GROUP-ENTRY: the group entry of Stage at full gives 255 at 1/6 and 1/14. The head entry of the UV wash at 40% has priority over it: 40% of 255 gives 102 at 1/27. */
const STAGE_UV: Lit = { "1/6": 255, "1/14": 255, "1/27": 102 };
/**
 * GROUP-ENTRY-FOLLOW: the Ball joins the group Stage. Its dimmer is at 1/36. The group entry of Stage at full gives the Ball 255 there.
 * The head entry of the UV wash in Cue stack 7 still gives 102 at 1/27. Cue stack 1 holds only the group entry: Stage at full, with the Ball, gives 255 at 1/6, 1/14, 1/27 and 1/36.
 */
const BALL = 36;
const STAGE_BALL_UV: Lit = { ...STAGE_UV, [`1/${BALL}`]: 255 };
const STAGE_BALL: Lit = { "1/6": 255, "1/14": 255, "1/27": 255, [`1/${BALL}`]: 255 };

/** The channels of `lit` in universe 1 (`one`), or in the universes of the LED Matrix. */
const inUniverseOne = (lit: Lit, one = true): Lit => Object.fromEntries(Object.entries(lit).filter(([channel]) => channel.startsWith("1/") === one));

/** Each channel that is not 0 in `bytes`, from address 1 of universe `first` on. */
const litFrom = (first: number, bytes: number[]): Lit =>
  Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`${first + Math.floor(at / 512)}/${(at % 512) + 1}`, value]] : [])));

/** RECORD-MODE: the debug mode of the two outputs (Q50): each channel of the universes 1 to 5 that is not 0. */
async function rigAt(engine: string): Promise<Lit> {
  const one = await sent(engine, OUTPUT);
  const lines = await sent(engine, MATRIX_OUTPUT);
  expect({ one: one.first, lines: lines.first, full: one.bytes.length >= 512 && lines.bytes.length >= LINES.length * 512 }).toEqual({ one: 1, lines: LINES[0], full: true });
  return { ...litFrom(one.first, one.bytes), ...litFrom(lines.first, lines.bytes) };
}

/**
 * After 1 frame period of engine time, the output differs from `before` in the channels of `changed` and in no other channel, with the values of `changed` (FRAME-DELTA).
 * The debug mode of each output in the UI shows the value of each channel of `changed`. `why` names the step in a failure. Gives each channel that is not 0 now.
 */
async function expectChanges(engine: string, clock: Clock, debugs: { one: Locator; lines: Locator }, before: Lit, changed: Lit, why: string): Promise<Lit> {
  await clock.advance(await framePeriod(engine));
  await afterEngine(async () => changes(before, await rigAt(engine)), { message: why }).toEqual(changed);
  await inLayout(debugs.one.page(), "Outputs", async () => {
    await expectShown(debugs.one, inUniverseOne(changed));
    await expectShown(debugs.lines, inUniverseOne(changed, false));
  });
  return rigAt(engine);
}

/** Masters: select `group` in the choice "Group" and press "Add group master". Gives the new fader "Group master of <group>", at 100% (A 37). */
async function addGroupMaster(page: Page, group: string) {
  await showMasters(page);
  const masters = page.getByRole("region", { name: "Masters", exact: true });
  const choice = masters.getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio", { name: group, exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "true");
  await masters.getByRole("button", { name: "Add group master", exact: true }).click();
  const fader = masters.getByRole("slider", { name: `Group master of ${group}`, exact: true });
  await expect(fader).toHaveAttribute("aria-valuenow", "100");
  return fader;
}

/** Sets the master fader `fader` in Show to `percent`: End, then PageDown in steps of 10%. */
async function masterTo(fader: Locator, percent: number) {
  await useLayout(fader.page(), "Show");
  await fader.focus();
  await fader.press("End");
  for (let at = 100; at > percent; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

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

/** In the patch, selects 1/`address` on the universe grid and opens the options of `fixture`: options that are open follow the selected fixture (OPTIONS-FOLLOW). The Home value field of `channel` shows 0: type `value` and press Enter. */
async function homeTo(page: Page, address: number, fixture: string, channel: string, value: number) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: `1/${address}`, exact: true }).click();
  const button = patch.getByRole("button", { name: "Fixture options", exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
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
  await showAttribute(page, "Intensity");
  const intensity = programmerOf(page).getByRole("slider", { name: "Intensity" });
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

/** Turns on the debug mode of the DDP output `output` to `to` in the output list. */
async function debugOf(page: Page, to: string, output = OUTPUT) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${output}`);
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

/**
 * CUE-GROUP-ENTRY: presses "Cue stack options", then the button of the cue stack `name`. The group of Cue 1 in its options shows the name of the group Stage one time:
 * the cue has one group entry for Stage. It shows no name of `heads`: the cue has no head entry for these fixtures. The press does not start or stop the cue stack.
 */
async function expectGroupEntry(page: Page, name: string, heads: string[]) {
  await useLayout(page, "Show");
  const optionsButton = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });
  const button = buttonOf(page, name);
  const pressed = (await button.getAttribute("aria-pressed")) ?? "false";
  await toggle(optionsButton, true);
  await button.click();
  const cue = page.getByLabel(`Options of ${name}`, { exact: true }).getByRole("group", { name: "Cue 1", exact: true });
  await expect(cue).toHaveCount(1);
  await expect(cue.getByText(GROUP, { exact: true }), `The group of Cue 1 of ${name} shows the group ${GROUP}`).toHaveCount(1);
  for (const head of heads) await expect(cue.getByText(head, { exact: true }), `The group of Cue 1 of ${name} shows no head entry for ${head}`).toHaveCount(0);
  await toggle(optionsButton, false);
  await expect(button).toHaveAttribute("aria-pressed", pressed);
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
// RECORD-MODE (FR8, M6, M7, M12): the programmer has the choice "Record option" with 3 modes: Changed attributes, Touched fixtures and Full output. Changed attributes is the first mode,
// and the Records of Cue stacks 1 to 4 use it. A second output sends the universes 2 to 5 of the LED Matrix. Each check compares the output before and after one action (FRAME-DELTA).
// Before each Record of a new mode, the group master of Stage and the Grand Master go to 50%, and the operator latches Blackout. After it, Blackout goes off and the masters go back to 100%.
// Touched fixtures: Cue stack 3 is the source. The programmer sets Blue 100% on the Mover. Record stores the new cue in Cue stack 5, with each attribute of the Mover and its value
// before the masters and Blackout: the position and the full intensity from Cue stack 3, and Blue from the programmer. The output does not change (M12).
// The operator stops Cue stack 3. Cue stack 5 alone gives the Mover with its position, full intensity and Blue. The UV wash, the Ball and the Strobe go dark.
// Full output: Cue stack 3 plays again over Cue stack 5, and the programmer sets Green 100% on the 4 lines of the LED Matrix. Record stores the new cue in Cue stack 6,
// with each attribute of all fixtures and its value before the masters and Blackout. The cue keeps its room of 64 entries: the LED Matrix alone has 320 pixels. The operator stops Cue stacks 3 and 5.
// Cue stack 6 alone gives the same output. The operator saves the show with "Save as…" in Show file, and the desk opens it again. Cue stack 5 alone and Cue stack 6 alone give the same output again.
// CUE-GROUP-ENTRY (FR8, M6, M7, A 128): when all heads of a group get the same value, Record stores one group entry that refers to the group. The group of the cue in the options
// of its cue stack shows the name of the group. Cue stack 1 holds Stage at full: its Cue 1 shows Stage and no fixture. After Cue stack 6, the operator selects Changed attributes again,
// sets Stage to full, then taps the UV wash and sets it to 40%. Record stores the new cue in Cue stack 7, with a group entry for Stage and a head entry for the UV wash.
// The head entry has priority over the group entry in the same cue: Cue stack 7 alone gives 255 to the Mover and 102 to the UV wash. Its Cue 1 shows Stage and no head entry for the Mover.
// The cue holds only the intensity, so the home value of Red of the Mover stays at the output. After the desk opens the show again, Cue stack 7 alone gives the same output, and the options
// of Cue stacks 7 and 1 show Stage again.
// GROUP-ENTRY-FOLLOW (FR2.3, DP2.3, DP8.1, M6, M7): a group entry follows the members of its group. The cues refer to Stage by its name, so a change of the members changes them. In the desk that opened the show,
// Cue stack 7 plays alone. The operator selects the Mover, the UV wash and the Ball, types the name Stage and presses Store group: the Ball joins Stage. The playing cue gives 255 at 1/36 to the Ball, with no other change:
// the UV wash keeps 102 at 1/27 from its head entry, and Cue stack 7 stays on. The cue stacks keep one group entry for Stage and no head entry for the Ball. Cue stack 7 stops, and Cue stack 1, which did not play, starts:
// it also gives 255 to the Ball. The operator saves the show with "Save as…", and the desk opens it again: Cue stack 7 and then Cue stack 1 give the same output as before the save.
test("press the group button Stage, set the intensity to full and press Record: the new cue stack starts, the programmer releases the values, the output does not change, and a Release in the programmer leaves the values of the cue at the output. The button of each new cue stack in Execute stops and starts it. One cue holds many fixtures and groups with the intensity, colour, pan and tilt that you changed: Record stores only these, and the button plays each of them at the output. A colour on the Mover gives the slot of the nearest colour of its colour wheel, also when the button plays the cue. The desk has no step and no sequence: the engine refuses both, a Wave plays a recorded cue, and the desk has no old look pad. The Record option Touched fixtures stores each attribute of the fixtures that you changed, and Full output stores each attribute of all fixtures, with the values before the Grand Master, the group masters and Blackout: each new cue alone gives these values at the output, also after the desk saves the show and opens it again. When all heads of a group get the same value, Record stores one group entry, and the options of the cue stack show the name of the group. A head entry in the same cue has priority over the group entry at the output, also after the desk opens the show again. When you add a fixture to a group with Store group, each cue with a group entry for that group controls the new fixture: the playing cue gives it its value at once, a cue that does not play gives it its value when it starts, and the same holds after the desk saves the show and opens it again. One fader of the attribute Channels moves the 1,280 channels of the 4 lines of the LED Matrix in one frame, and a cue holds them", { tag: ["@CUE-RECORD-FIRST", "@CUE-PLAY-BUTTON", "@CUE-MANY-FIXTURES", "@CUE-WHEEL-COLOUR", "@STEP-REMOVE", "@CUE-RECORD-FRAMES", "@SEQUENCE-REMOVE", "@CLOCK-CHECK-DELTAS", "@PROGRAMMER-PINK", "@RECORD-MODE", "@CUE-GROUP-ENTRY", "@GROUP-ENTRY-FOLLOW", "@PROGRAMMER-LAYOUT", "@PROGRAMMER-CHANNELS", "@PROGRAMMER-FLOW", "@RECORD-RESULT", "@STORE-REPLACES", "@UNDO", "@SMALL-REST", "@RECORD-RESULT-ALL"] }, async ({ page, engine: ENGINE, network, frames: allFrames, clock, reopen }, testInfo) => {
  test.slow();
  const device = await network.plug("Strip");
  const to = device.address;
  /** The channels of each frame that the fake device received, in the order of arrival. */
  const frames = () => allFrames().filter((frame) => frame.device === device.name).map((frame) => frame.channels);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
  const debug = await debugOf(page, to);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });

  // The group Stage of GROUP-MAKE: select the Mover and the UV wash, type the name Stage and store the group. Then clear the selection.
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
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
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await afterFrames(allFrames.log, () => frames().length > 0 && lookOf(frames().at(-1)!)).toEqual(FULL);
  await expectDebug(debug, 255);

  // PROGRAMMER-PINK: the programmer holds the intensity of Stage, so the Intensity fader has a pink thumb. It holds no pan, tilt or colour, so these faders of the Mover have a paper thumb.
  // Record and Release are pink. The Grand Master is not a value of the programmer, so its thumb is not pink.
  await useLayout(page, "Programmer");
  await expectHeldFaders(page, { Intensity: true, Pan: false, Tilt: false, Red: false, Green: false, Blue: false }, "while the programmer holds Intensity 100% of Stage");
  await expectHeldThumbs(await barControls(page), { "Grand Master": false }, "while the programmer holds Intensity 100% of Stage");
  await expectPinkButton(programmer.getByRole("button", { name: "Record", exact: true }), "Record in the programmer");
  await expectPinkButton((await barControls(page)).getByRole("button", { name: "Release", exact: true }), "Release in the bar");

  // Press Record. The programmer clears the selection (A 17).
  const atRecord = frames().length;
  const newStack = programmer.getByRole("group", { name: "New cue stack", exact: true });
  const record = async () => {
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(group).toHaveAttribute("aria-pressed", "false");
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await expect(uv).toHaveAttribute("aria-pressed", "false");
  };
  /** The output stays at full: each frame from the first press on Record gives 255 at 1/6, 1/14 and 1/27. */
  const expectFullSinceRecord = async () => {
    const before = frames().length;
    await clock.advance(await framePeriod(ENGINE));
    expect(frames().length).toBeGreaterThan(before);
    expect(frames().slice(atRecord).map(lookOf).filter((look) => JSON.stringify(look) !== JSON.stringify(FULL))).toEqual([]);
    await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
    await expectDebug(debug, 255);
  };
  await record();
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await expectFullSinceRecord();

  // UNDO: Undo takes the new cue stack away, also from its cell in Execute, and the programmer holds Stage at 100% again. No frame goes dark. Then press Record again.
  await pressUndo(page);
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 1"), "the cell of the new cue stack is empty after Undo").toHaveCount(0);
  await expectFullSinceRecord();
  await useLayout(page, "Programmer");
  await expect(newStack, "the line of the new cue stack goes with it").toHaveCount(0);
  await toggle(group, true);
  await expectHeldFaders(page, { Intensity: true, Pan: false, Tilt: false, Red: false, Green: false, Blue: false }, "after Undo of Record: the programmer holds Intensity 100% of Stage again");
  await showAttribute(page, "Intensity");
  await expect(programmer.getByRole("slider", { name: "Intensity" })).toHaveAttribute("aria-valuenow", "100");
  await record();

  // RECORD-RESULT: one line beside Record shows the new cue stack: its name in the field Name, its page and its place.
  await expect(newStack, "one line shows the new cue stack after Record").toHaveCount(1);
  const newName = newStack.getByLabel("Name", { exact: true });
  await expect(newName).toHaveValue("Cue stack 1");
  await expect(newStack).toContainText("Page 1, column 1, row 1");
  // The programmer released the values: press Stage, and the Intensity fader shows 0, the intensity that the programmer holds.
  await toggle(group, true);
  await showAttribute(page, "Intensity");
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await expect(intensity).toHaveAttribute("aria-valuenow", "0");
  await expectHeldFaders(page, { Intensity: false, Pan: false, Tilt: false, Red: false, Green: false, Blue: false }, "after Record: the programmer holds no value");

  // The new cue stack plays the cue: the output does not change.
  await expectFullSinceRecord();

  // A Release in the programmer leaves the values of the cue at the output. The desk does not refuse it.
  await useLayout(page, "Programmer");
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);

  // The programmer has priority over the cue stack: Stage at 50% gives 128 at 1/6, 1/14 and 1/27.
  await intensityTo(page, 50);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
  await expectDebug(debug, 128);
  await useLayout(page, "Programmer");
  await expectHeldThumbs(programmer, { Intensity: true }, "while the programmer holds Intensity 50% over Cue stack 1");
  await expect(newStack, "the line goes when the programmer holds a value again").toHaveCount(0);

  // Release: the cue stack below gets control again, and the output gives the 255 of the cue. The Intensity fader shows 0, and its thumb is not pink.
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);
  await useLayout(page, "Programmer");
  await expect(intensity).toHaveAttribute("aria-valuenow", "0");
  await expectHeldThumbs(programmer, { Intensity: false }, "after Release");

  // No frame from the press on Record went below the values of the programmer or the cue: 128 to 255 at 1/6, 1/14 and 1/27, 5 at 1/21, and no other channel.
  const last = frames().length;
  await clock.advance(await framePeriod(ENGINE));
  expect(frames().length).toBeGreaterThan(last);
  expect(frames().slice(atRecord).map(lookOf).filter((look) => look.lit !== 4 || look.at21 !== 5 || Math.min(look.spot, look.wash, look.uv) < 128)).toEqual([]);
  expect(lookOf(frames().at(-1)!)).toEqual(FULL);

  // PROGRAMMER-PINK: Home on the Intensity fader sets 0%. The programmer holds 0% over the cue stack, so the output goes to rest, and the thumb at 0% is pink.
  await useLayout(page, "Programmer");
  await intensity.focus();
  await intensity.press("Home");
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);
  await useLayout(page, "Programmer");
  await expect(intensity).toHaveAttribute("aria-valuenow", "0");
  await expectHeldThumbs(programmer, { Intensity: true }, "while the programmer holds Intensity 0% over Cue stack 1");

  // Release takes the pink away and gives the output of before: the 255 of the cue.
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);
  await useLayout(page, "Programmer");
  await expectHeldThumbs(programmer, { Intensity: false }, "after Release of Intensity 0%");

  // Execute has one button for the new cue stack, with its name "Cue stack 1" (A 18). It is pressed, because the cue stack runs.
  await useLayout(page, "Show");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const first = buttonOf(page, "Cue stack 1");
  await expect(first).toHaveCount(1);
  await expect(first).toContainText("Cue stack 1");
  await expect(execute.getByRole("gridcell", { name: "Column 1, row 1", exact: true })).toContainText("Cue stack 1");
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(1);
  await expect(first).toHaveAttribute("aria-pressed", "true");

  // PROGRAMMER-PINK: Record in the options of a cue stack is pink too. The press on the button of the cue stack in Cue stack options does not stop it.
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await toggle(optionsButton, true);
  await first.click();
  const options = page.getByLabel("Options of Cue stack 1", { exact: true });
  await expect(options).toHaveCount(1);
  await expectPinkButton(options.getByRole("button", { name: "Record Cue 2", exact: true }), "Record in the options of Cue stack 1");
  await toggle(optionsButton, false);
  await expect(options).toHaveCount(0);
  await expect(first).toHaveAttribute("aria-pressed", "true");

  // CUE-GROUP-ENTRY: all heads of Stage got the same value, so the cue has one group entry. Cue 1 of Cue stack 1 shows Stage, and no head entry for the Mover or the UV wash.
  await expectGroupEntry(page, "Cue stack 1", ["Mover", "UV wash"]);

  // Press the button: the cue stack stops, and its channels go back to the home value. The output is at rest again: 0 at 1/6, 1/14 and 1/27, 5 at 1/21.
  await toggle(first, false);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);
  await afterFrames(allFrames.log, () => frames().length > 0 && lookOf(frames().at(-1)!)).toEqual(REST);

  // Press it again: the cue stack starts, and the output sends the values of the cue, 255 at 1/6, 1/14 and 1/27.
  await useLayout(page, "Show");
  await toggle(first, true);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);

  // Stop Cue stack 1 again. Then program a second cue: Stage at 50% gives 128 at 1/6, 1/14 and 1/27.
  await useLayout(page, "Show");
  await toggle(first, false);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await useLayout(page, "Programmer");
  if ((await group.getAttribute("aria-pressed")) !== "true") await toggle(group, true);
  await intensityTo(page, 50);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });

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
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
  await expectDebug(debug, 128);

  // RECORD-RESULT: the line still shows Cue stack 2. Type a name in the line and press Stop, with no change of layout: the output is at rest. Execute shows the name, and the button is not pressed.
  await useLayout(page, "Programmer");
  await expect(newName).toHaveValue("Cue stack 2");
  await expect(newStack).toContainText("Page 1, column 2, row 1");
  await newName.fill(HALF_NAME);
  await newName.press("Enter");
  await newStack.getByRole("button", { name: "Stop", exact: true }).click();
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expectDebug(debug, 0);
  await useLayout(page, "Show");
  await expect(second).toContainText(HALF_NAME);
  await expect(second).toHaveAttribute("aria-pressed", "false");

  // Each button plays its own cue: Cue stack 1 gives 255, and a second press stops it.
  await toggle(first, true);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...FULL });
  await expectDebug(debug, 255);
  await useLayout(page, "Show");
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await toggle(first, false);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);

  // Cue stack 2 gives 128 again, and a second press stops it.
  await useLayout(page, "Show");
  await toggle(second, true);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...HALF });
  await expectDebug(debug, 128);
  await toggle(second, false);
  await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, ...REST });
  await expectDebug(debug, 0);
  await afterFrames(allFrames.log, () => frames().length > 0 && lookOf(frames().at(-1)!)).toEqual(REST);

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
  await expectHeldFaders(page, { Intensity: true, Red: true, Green: true, Blue: true }, "while the programmer holds the intensity and the colour of the Ball");

  // A tap on the Strobe starts a new selection: Blue 100%.
  await toggle(strobe, true);
  await expect(ball).toHaveAttribute("aria-pressed", "false");
  await faderTo(programmer, "Blue", 100);
  await expectHeldFaders(page, { Intensity: true, Red: true, Green: true, Blue: true }, "while the programmer holds the intensity and the colour of the Strobe");

  // A tap on the Mover starts a new selection: pan 300° and tilt 100°.
  await toggle(mover, true);
  await expect(strobe).toHaveAttribute("aria-pressed", "false");
  await faderTo(programmer, "Pan", 300);
  await faderTo(programmer, "Tilt", 100);
  // PROGRAMMER-PINK: the programmer holds the intensity of the Mover from Stage and its position, and no colour. The position is one value: Pan and Tilt have a pink thumb together.
  await expectHeldFaders(page, { Intensity: true, Pan: true, Tilt: true, Red: false, Green: false, Blue: false }, "while the programmer holds the intensity and the position of the Mover");

  // The output sends each value of the programmer, and the UI shows them in the debug mode.
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MANY });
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
  await clock.advance(await framePeriod(ENGINE));
  expect(frames().length).toBeGreaterThan(recorded);
  expect(frames().slice(atMany).map(litOf).filter((lit) => !isDeepStrictEqual(lit, MANY))).toEqual([]);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MANY });
  await expectLit(debug, MANY);

  // Press the button of Cue stack 3: it stops. The programmer holds no value, so each channel goes back to its home value: only 5 at 1/21.
  await useLayout(page, "Show");
  await toggle(third, false);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: { "1/21": 5 } });
  await expectLit(debug, { "1/21": 5 });

  // Press it again: the output sends each value of the cue.
  await useLayout(page, "Show");
  await toggle(third, true);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: MANY });
  await expectLit(debug, MANY);

  // Record stored only the changed attributes (M7). The cue holds no position of the Ball and no colour of the Mover,
  // so a new home value goes to the output while Cue stack 3 plays: Pan of the Ball at 64 gives 64 at 1/31, and Red of the Mover at 40 gives 40 at 1/16.
  await homeTo(page, 31, "Ball", "Pan", 64);
  await homeTo(page, 1, "Mover", "Red", 40);
  const homed: Lit = { ...MANY, "1/16": 40, "1/31": 64 };
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: homed });
  await expectLit(debug, homed);

  // Press the button of Cue stack 3: it stops, and the output sends only the home values: 40 at 1/16, 5 at 1/21 and 64 at 1/31.
  await useLayout(page, "Show");
  await toggle(third, false);
  const rest = HOMED;
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: rest });
  await expectLit(debug, rest);
  await afterFrames(allFrames.log, () => frames().length > 0 && litOf(frames().at(-1)!)).toEqual(rest);

  // CUE-WHEEL-COLOUR: a tap on the Mover starts a new selection. Intensity full, Green 80% and Blue 100%. The colour wheel has no such colour,
  // so it goes to the nearest colour, Light blue: 108 at 1/8. The desk does not refuse the colour.
  await useLayout(page, "Programmer");
  await toggle(mover, true);
  await intensityTo(page, 100);
  await faderTo(programmer, "Green", 80);
  await faderTo(programmer, "Blue", 100);
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: LIGHT_BLUE });
  await expectLit(debug, LIGHT_BLUE);

  // PROGRAMMER-PINK: the programmer holds the intensity and the colour of the Mover, and no position. Red has a pink thumb at 0%, with Green and Blue.
  await useLayout(page, "Programmer");
  await expectHeldFaders(page, { Intensity: true, Pan: false, Tilt: false, Red: true, Green: true, Blue: true }, "while the programmer holds the intensity and the colour of the Mover");

  // Release: the thumbs are not pink, and the output is the same as before the programmer held the values: only the home values. The intensity goes back to full for the next colour.
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);
  await useLayout(page, "Programmer");
  await expectHeldFaders(page, { Intensity: false, Pan: false, Tilt: false, Red: false, Green: false, Blue: false }, "after Release of the colour of the Mover");
  await intensityTo(page, 100);

  // Red 100%, Green 60% and Blue 0%: the nearest colour of the wheel is now Orange, 36 at 1/8.
  await faderTo(programmer, "Red", 100);
  await faderTo(programmer, "Green", 60);
  await faderTo(programmer, "Blue", 0);
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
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
  await clock.advance(await framePeriod(ENGINE));
  expect(frames().length).toBeGreaterThan(wheeled);
  expect(frames().slice(atWheel).map(litOf).filter((lit) => !isDeepStrictEqual(lit, ORANGE))).toEqual([]);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
  await expectLit(debug, ORANGE);

  // Press the button of Cue stack 4: it stops, and the output sends only the home values. The colour wheel goes back to 0 at 1/8.
  await useLayout(page, "Show");
  await toggle(fourth, false);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: rest });
  await expectLit(debug, rest);

  // Press it again: the button plays the cue, and the colour wheel goes to the slot of Orange again, 36 at 1/8.
  await useLayout(page, "Show");
  await toggle(fourth, true);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
  await expectLit(debug, ORANGE);
  await afterFrames(allFrames.log, () => frames().length > 0 && litOf(frames().at(-1)!)).toEqual(ORANGE);

  // STEP-REMOVE: the engine has no step. It refuses the old command PutStep, which the type Command no longer has, and the output does not change.
  const oldStep = { PutStep: { look: SEQUENCE_LOOK, name: "Old step", step: { target: { Fixture: { fixture: 1 } }, values: { intensity: 65535 } } } } as unknown as Command;
  expect(await request(ENGINE, { Send: { command: oldStep } })).toEqual({ Refused: { reason: "NotACommand" } });
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: ORANGE });
  await expectLit(debug, ORANGE);

  // Press the button of Cue stack 4: it stops, and the output sends only the home values.
  await useLayout(page, "Show");
  await toggle(fourth, false);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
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
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);
  // The engine has no look for the old sequence: no look has its number, its name or a sequence, and a start of its number gives a refusal.
  const after = (await query(ENGINE)).looks;
  expect(after.filter((look) => look.look === SEQUENCE_LOOK || look.name === "Stage sequence" || "sequence" in look)).toEqual([]);
  expect(await send(ENGINE, { StartLook: { look: SEQUENCE_LOOK } })).toEqual({ Refused: { reason: "NoSuchLook" } });
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);

  // The Wave stays until FX-2D. It refers to a cue (no control in the desk makes it): the Wave on the group Side takes its colour from the cue of Cue stack 4 (A 21).
  expect(await send(ENGINE, { PutPattern: { look: WAVE_LOOK, name: "Side wave", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Cue: { look: lookNamed("Cue stack 4") } } } } } })).toBe("Accepted");

  // The old look pads are gone: the grid of Execute has only the buttons of the 4 cue stacks (EXEC-CELLS), and no control on the page has the name of the sequence or the Wave.
  await useLayout(page, "Show");
  await expect(execute.getByRole("grid").getByRole("button")).toHaveCount(4);
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(4);
  await expect(page.getByRole("button", { name: /Stage sequence|Side wave/ })).toHaveCount(0);
  await expect(page.getByText(/Stage sequence|Side wave/)).toHaveCount(0);
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });

  // The Wave gives the Strobe the colour of the cue of Cue stack 4: 255 at 1/81 and 153 at 1/82. The cue has one colour, so the Wave does not change in time.
  const wave = await started(ENGINE, { StartLook: { look: WAVE_LOOK } });
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: WAVE });
  await expectLit(debug, WAVE);
  await useLayout(page, "Show");
  for (const button of [first, second, third, fourth]) await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await send(ENGINE, { StopLook: { play: wave } })).toBe("Accepted");
  await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: HOMED });
  await expectLit(debug, HOMED);
  await afterFrames(allFrames.log, () => frames().length > 0 && litOf(frames().at(-1)!)).toEqual(HOMED);

  // RECORD-MODE: the second output sends the universes 2 to 5 of the LED Matrix to a second DDP device, in debug mode. The LED Matrix is dark, and universe 1 has only the home values.
  const matrix = await network.plug("Matrix");
  expect(await send(ENGINE, { SetOutput: { output: MATRIX_OUTPUT, kind: { Ddp: { address: matrix.address, color: "Rgbw" } }, universes: { first: LINES[0], count: LINES.length }, rate: null } })).toBe("Accepted");
  const debugs = { one: debug, lines: await debugOf(page, matrix.address, MATRIX_OUTPUT) };
  let rig = await expectChanges(ENGINE, clock, debugs, HOMED, {}, "Universe 1 has only the home values, and the LED Matrix is dark.");

  // Touched fixtures: Cue stack 3 is the source. It plays the values of MANY over the home values.
  await useLayout(page, "Show");
  await toggle(third, true);
  rig = await expectChanges(ENGINE, clock, debugs, rig, changes(HOMED, homed), "Cue stack 3 plays the values of MANY over the home values.");

  // A tap on the Mover starts a new selection: Blue 100%. The programmer touches only the colour of the Mover.
  await useLayout(page, "Programmer");
  await toggle(mover, true);
  await faderTo(programmer, "Blue", 100);
  rig = await expectChanges(ENGINE, clock, debugs, rig, BLUE, "Blue 100% on the Mover: 255 on the Blue of its Wash, and the colour wheel at Blue.");

  // Add the group master of Stage. At 100% it does not change the output.
  const stageMaster = await addGroupMaster(page, GROUP);
  rig = await expectChanges(ENGINE, clock, debugs, rig, {}, "The group master of Stage at 100% does not scale.");
  const grandMaster = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
  const blackout = (await barControls(page)).getByRole("button", { name: /^Blackout/ });

  /**
   * Before each Record of a new mode: the group master of Stage at 50% scales the Mover and the UV wash, the Grand Master at 50% scales each intensity again (`grand`),
   * and a tap on Blackout latches it: each intensity goes to 0 (`dark`). Gives the output before the masters and after each master.
   */
  const mastersDown = async (unscaled: Lit, grand: Lit, dark: Lit) => {
    await showMasters(page);
    await masterTo(stageMaster, 50);
    const staged = await expectChanges(ENGINE, clock, debugs, unscaled, STAGE_HALF, "The group master of Stage at 50% scales the Mover and the UV wash.");
    await masterTo(grandMaster, 50);
    const mastered = await expectChanges(ENGINE, clock, debugs, staged, grand, "The Grand Master at 50% multiplies with the group master of Stage.");
    await blackout.click();
    await expect(blackout).toHaveAccessibleName("Blackout on");
    const blacked = await expectChanges(ENGINE, clock, debugs, mastered, dark, "Blackout sets each intensity to 0.");
    return { unscaled, staged, mastered, blacked };
  };

  /** After the Record: a second tap on Blackout ends it, then the Grand Master and the group master of Stage go back to 100%. The output gives the values of `mastered`, `staged` and `unscaled` again, in this order. */
  const mastersUp = async ({ unscaled, staged, mastered, blacked }: Awaited<ReturnType<typeof mastersDown>>) => {
    await blackout.click();
    await expect(blackout).toHaveAccessibleName("Blackout");
    const ended = await expectChanges(ENGINE, clock, debugs, blacked, changes(blacked, mastered), "Blackout ends: each intensity comes back.");
    await masterTo(grandMaster, 100);
    const grandUp = await expectChanges(ENGINE, clock, debugs, ended, changes(ended, staged), "The Grand Master at 100% does not scale.");
    await showMasters(page);
    await masterTo(stageMaster, 100);
    return expectChanges(ENGINE, clock, debugs, grandUp, changes(grandUp, unscaled), "The group master of Stage at 100% does not scale.");
  };

  const touchedDown = await mastersDown(rig, MASTERS_HALF, BLACKOUT_ONE);
  rig = touchedDown.blacked;

  // The Record option shows its first mode, Changed attributes: the Records of Cue stacks 1 to 4 used it. Select Touched fixtures.
  await useLayout(page, "Programmer");
  const recordOption = programmer.getByRole("radiogroup", { name: "Record option", exact: true });
  const mode = (name: string) => recordOption.getByRole("radio", { name, exact: true });
  await expect(mode("Changed attributes")).toHaveAttribute("aria-checked", "true");
  await mode("Touched fixtures").click();
  await expect(mode("Touched fixtures")).toHaveAttribute("aria-checked", "true");
  await expect(mode("Changed attributes")).toHaveAttribute("aria-checked", "false");
  await expect(mode("Full output")).toHaveAttribute("aria-checked", "false");

  // Press Record: the desk stores the cue in the new cue stack "Cue stack 5", and Cue stack 5 runs. Cue stack 3 still runs. The desk refuses nothing, and the programmer clears the selection (A 17).
  const atTouched = frames().length;
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await useLayout(page, "Show");
  const fifth = buttonOf(page, "Cue stack 5");
  await expect(fifth).toHaveAttribute("aria-pressed", "true");
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(5);
  await expect(third).toHaveAttribute("aria-pressed", "true");
  await useLayout(page, "Programmer");
  await expect(mover).toHaveAttribute("aria-pressed", "false");

  // The output does not change (M12): each frame from the press on Record gives the same values, with the masters at 50% and Blackout on.
  const touched = frames().length;
  await clock.advance(await framePeriod(ENGINE));
  expect(frames().length).toBeGreaterThan(touched);
  expect(frames().slice(atTouched).map(litOf).filter((lit) => !isDeepStrictEqual(lit, inUniverseOne(rig)))).toEqual([]);
  rig = await expectChanges(ENGINE, clock, debugs, rig, {}, "Record with Touched fixtures does not change the output.");

  // Blackout ends, and the Grand Master and the group master of Stage go back to 100%. Cue stacks 3 and 5 play: the output gives the same values as before the masters.
  rig = await mastersUp(touchedDown);

  // Press the button of the source, Cue stack 3: it stops, and Cue stack 5 plays alone. Cue stack 5 holds each attribute of the Mover, with its value before the masters and Blackout:
  // the position and the full intensity from Cue stack 3, and Blue 100% from the programmer. It holds no attribute of the UV wash, the Ball and the Strobe: they go dark.
  await useLayout(page, "Show");
  await toggle(third, false);
  await expect(fifth).toHaveAttribute("aria-pressed", "true");
  rig = await expectChanges(ENGINE, clock, debugs, rig, darkOf(NOT_MOVER), "Cue stack 5 alone keeps each attribute of the Mover, and no attribute of the fixtures that the programmer did not touch.");
  expect(rig).toEqual(TOUCHED);

  // Full output: Cue stack 3 plays again over Cue stack 5. Both are the sources. The UV wash, the Ball and the Strobe get the values of Cue stack 3 again.
  await toggle(third, true);
  rig = await expectChanges(ENGINE, clock, debugs, rig, NOT_MOVER, "Cue stack 3 plays again over Cue stack 5.");

  // Select the 4 lines of the LED Matrix and set Green 100%: 255 on the green channel of each pixel. The 320 pixels of the LED Matrix are more than the 64 entries of a cue.
  await useLayout(page, "Programmer");
  for (const line of [1, 2, 3, 4]) await toggle(fixtures.getByRole("button", { name: `LED Matrix line ${line}`, exact: true }), true);
  await faderTo(programmer, "Green", 100);
  rig = await expectChanges(ENGINE, clock, debugs, rig, MATRIX_GREEN, "Green 100% on the 4 lines of the LED Matrix.");
  const full = rig;
  expect(full).toEqual({ ...TOUCHED, ...NOT_MOVER, ...MATRIX_GREEN });

  // PROGRAMMER-CHANNELS: All selects the 320 channels of each line. The fader of channel 1 goes to 255 and then in 5 steps to 205, and the 1,280 channels go with it.
  // Each frame has the Green of before, or one value on the 1,280 channels: no frame has a part of a step.
  await showAttribute(page, "Channels");
  const channel = channelOf(page, 1).getByRole("slider", { name: "Red", exact: true });
  await expect(channel).toHaveAttribute("aria-valuenow", "0");
  await programmer.getByRole("button", { name: "All", exact: true }).click();
  const atFader = allFrames().length;
  await channel.focus();
  await channel.press("End");
  await expect(channel).toHaveAttribute("aria-valuenow", "255");
  for (let at = 245; at >= 205; at -= 10) {
    await channel.press("PageDown");
    await expect(channel).toHaveAttribute("aria-valuenow", String(at));
  }
  rig = await expectChanges(ENGINE, clock, debugs, rig, matrixAt(205), "One fader of the attribute Channels moves the 1,280 channels of the LED Matrix.");
  const steps = allFrames().slice(atFader).filter((frame) => frame.device === matrix.name).map(({ channels }) => LINES.flatMap((_, at) => channels.slice(512 * at, 512 * at + LINE_CHANNELS)));
  const green = steps.filter((bytes) => bytes.every((byte, at) => byte === (at % 4 === 1 ? 255 : 0)));
  const whole = steps.filter((bytes) => bytes.length === LINES.length * LINE_CHANNELS && new Set(bytes).size === 1);
  expect(steps.length - green.length - whole.length, "each frame has the values of before or one value on the 1,280 channels").toBe(0);
  expect(new Set(whole.map(([byte]) => byte)), "a frame has the last value on the 1,280 channels").toContain(205);

  // Blackout sets them to 0. Release channels while Blackout is on changes no channel, and after Blackout the Green of the programmer comes back.
  await blackout.click();
  rig = await expectChanges(ENGINE, clock, debugs, rig, { ...BLACKOUT_ONE, ...darkOf(matrixAt(205)) }, "Blackout sets the 1,280 channels to 0.");
  await setChannels(page, `1 to ${LINE_CHANNELS}`);
  await programmer.getByRole("button", { name: "Release channels", exact: true }).click();
  rig = await expectChanges(ENGINE, clock, debugs, rig, {}, "Release channels while Blackout is on.");
  await blackout.click();
  rig = await expectChanges(ENGINE, clock, debugs, rig, changes(rig, full), "Blackout ends: the Green of the LED Matrix comes back.");
  expect(rig).toEqual(full);

  // The masters before Record: the group master of Stage and the Grand Master at 50%, and Blackout on. The Grand Master also scales the Green of the LED Matrix.
  const fullDown = await mastersDown(rig, { ...MASTERS_HALF, ...MATRIX_HALF }, BLACKOUT);
  rig = fullDown.blacked;

  // Select Full output and press Record: the desk stores the cue in the new cue stack "Cue stack 6", and Cue stack 6 runs. Cue stacks 3 and 5 still run.
  // The desk refuses nothing: the cue keeps its room of 64 entries. The programmer clears the selection (A 17).
  await useLayout(page, "Programmer");
  await mode("Full output").click();
  await expect(mode("Full output")).toHaveAttribute("aria-checked", "true");
  await expect(mode("Touched fixtures")).toHaveAttribute("aria-checked", "false");
  const atFull = frames().length;
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await useLayout(page, "Show");
  const sixth = buttonOf(page, "Cue stack 6");
  await expect(sixth).toHaveAttribute("aria-pressed", "true");
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(6);
  for (const button of [third, fifth]) await expect(button).toHaveAttribute("aria-pressed", "true");
  await useLayout(page, "Programmer");
  for (const line of [1, 2, 3, 4]) await expect(fixtures.getByRole("button", { name: `LED Matrix line ${line}`, exact: true })).toHaveAttribute("aria-pressed", "false");

  // The output does not change (M12): each frame from the press on Record gives the same values, with Blackout on.
  const recordedFull = frames().length;
  await clock.advance(await framePeriod(ENGINE));
  expect(frames().length).toBeGreaterThan(recordedFull);
  expect(frames().slice(atFull).map(litOf).filter((lit) => !isDeepStrictEqual(lit, inUniverseOne(rig)))).toEqual([]);
  rig = await expectChanges(ENGINE, clock, debugs, rig, {}, "Record with Full output does not change the output.");

  // Blackout ends, and the Grand Master and the group master of Stage go back to 100%: the output gives the same values as before the masters.
  rig = await mastersUp(fullDown);
  expect(rig).toEqual(full);

  // Press the buttons of the sources, Cue stacks 3 and 5: they stop, and Cue stack 6 plays alone. It holds each attribute of all fixtures, with its value before the masters and Blackout,
  // so the output does not change: the Mover, the UV wash, the Ball, the Strobe and each pixel of the LED Matrix keep their values.
  await useLayout(page, "Show");
  await toggle(third, false);
  await toggle(fifth, false);
  await expect(sixth).toHaveAttribute("aria-pressed", "true");
  rig = await expectChanges(ENGINE, clock, debugs, rig, {}, "Cue stack 6 alone gives the full output from the press on Record.");

  // CUE-GROUP-ENTRY: press the button of Cue stack 6: it stops, and only the home values stay. Select the Record option Changed attributes again.
  await toggle(sixth, false);
  rig = await expectChanges(ENGINE, clock, debugs, rig, changes(full, HOMED), "Cue stack 6 stops: only the home values stay.");
  await useLayout(page, "Programmer");
  await mode("Changed attributes").click();
  await expect(mode("Changed attributes")).toHaveAttribute("aria-checked", "true");
  await expect(mode("Full output")).toHaveAttribute("aria-checked", "false");

  // Press the group button Stage and set the intensity to full: all heads of Stage get the same value, 255 at 1/6, 1/14 and 1/27.
  await toggle(group, true);
  await intensityTo(page, 100);
  rig = await expectChanges(ENGINE, clock, debugs, rig, { "1/6": 255, "1/14": 255, "1/27": 255 }, "Stage at full.");

  // A tap on the UV wash starts a new selection (A 7). The UV wash at 40% gives 102 at 1/27. The Mover keeps the full intensity of Stage.
  await toggle(uv, true);
  await expect(group).toHaveAttribute("aria-pressed", "false");
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await intensityTo(page, 40);
  rig = await expectChanges(ENGINE, clock, debugs, rig, { "1/27": 102 }, "The UV wash at 40% after Stage at full.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_UV });

  // Press Record: the desk stores the cue in the new cue stack "Cue stack 7", and Cue stack 7 runs. The desk refuses nothing, and the programmer clears the selection (A 17).
  const atGroup = frames().length;
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  for (const button of [uv, mover, group]) await expect(button).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  const seventh = buttonOf(page, "Cue stack 7");
  await expect(seventh).toHaveAttribute("aria-pressed", "true");
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(7);
  await expect(sixth).toHaveAttribute("aria-pressed", "false");

  // The output does not change (M12): each frame from the press on Record gives Stage at full with the UV wash at 40%.
  const grouped = frames().length;
  await clock.advance(await framePeriod(ENGINE));
  expect(frames().length).toBeGreaterThan(grouped);
  expect(frames().slice(atGroup).map(litOf).filter((lit) => !isDeepStrictEqual(lit, inUniverseOne(rig)))).toEqual([]);
  rig = await expectChanges(ENGINE, clock, debugs, rig, {}, "Record with a group entry and a head entry does not change the output.");

  // Cue 1 of Cue stack 7 shows Stage: the cue has one group entry for Stage, and no head entry for the Mover.
  await expectGroupEntry(page, "Cue stack 7", ["Mover"]);

  // Press the button of Cue stack 7: it stops, and only the home values stay. Press it again: the cue alone gives 255 at 1/6 and 1/14 from the group entry of Stage,
  // and 102 at 1/27 from the head entry of the UV wash, which has priority over the group entry. The cue holds only the intensity: Red of the Mover stays at its home value, 40 at 1/16.
  await toggle(seventh, false);
  rig = await expectChanges(ENGINE, clock, debugs, rig, changes(STAGE_UV, {}), "Cue stack 7 stops: only the home values stay.");
  expect(rig).toEqual(HOMED);
  await toggle(seventh, true);
  rig = await expectChanges(ENGINE, clock, debugs, rig, STAGE_UV, "Cue stack 7 alone: the head entry of the UV wash has priority over the group entry of Stage.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_UV });

  // PROGRAMMER-CHANNELS: Cue stack 7 stops. Channels 5 and 8 of the Mover at 40, and the 4 lines of the LED Matrix with Intensity 50% and each channel at 200: the value by hand is last, so 200 is at the output.
  await toggle(seventh, false);
  rig = await expectChanges(ENGINE, clock, debugs, rig, changes(STAGE_UV, {}), "Cue stack 7 stops before the cue with channels.");
  await useLayout(page, "Programmer");
  await toggle(mover, true);
  await setChannels(page, "5, 8", 40);
  rig = await expectChanges(ENGINE, clock, debugs, rig, { "1/5": 40, "1/8": 40 }, "Channels 5 and 8 of the Mover at 40.");
  await useLayout(page, "Programmer");
  const lines = [1, 2, 3, 4].map((line) => fixtures.getByRole("button", { name: `LED Matrix line ${line}`, exact: true }));
  for (const line of lines) await toggle(line, true);
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await intensityTo(page, 50);
  await setChannels(page, `1 to ${LINE_CHANNELS}`, 200);
  rig = await expectChanges(ENGINE, clock, debugs, rig, matrixAt(200), "The 1,280 channels of the LED Matrix at 200 with Intensity 50%.");

  // Press Record: Cue stack 8 plays the channels, and the programmer holds none. Each frame from the press on Record gives the same values (M12).
  const atChannels = allFrames().length;
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  rig = await expectChanges(ENGINE, clock, debugs, rig, {}, "Record with channels does not change the output.");
  const framesOf = (name: string, first: number) => allFrames().slice(atChannels).filter((frame) => frame.device === name).map((frame) => litFrom(first, frame.channels));
  expect(framesOf(device.name, 1).filter((lit) => !isDeepStrictEqual(lit, inUniverseOne(rig)))).toEqual([]);
  expect(framesOf(matrix.name, LINES[0]).filter((lit) => !isDeepStrictEqual(lit, inUniverseOne(rig, false)))).toEqual([]);
  await useLayout(page, "Programmer");
  for (const button of [mover, ...lines]) await expectHeldMark(button, false, "after Record with channels");
  await useLayout(page, "Show");
  const eighth = buttonOf(page, "Cue stack 8");
  await expect(eighth).toHaveAttribute("aria-pressed", "true");
  await expect(execute.getByRole("grid").getByRole("button", { name: /^Cue stack/ })).toHaveCount(8);
  await toggle(eighth, false);
  rig = await expectChanges(ENGINE, clock, debugs, rig, darkOf(CHANNELS), "Cue stack 8 stops: only the home values stay.");
  await toggle(eighth, true);
  rig = await expectChanges(ENGINE, clock, debugs, rig, CHANNELS, "Cue stack 8 gives the channels again.");

  // The operator saves the show as a new show file with "Save as…" in Show file. The desk opens a copy of that show file in a new engine. The output is at rest:
  // universe 1 has only the home values, and the LED Matrix is dark.
  await useLayout(page, "Outputs");
  const showFile = page.getByRole("region", { name: "Show file", exact: true });
  const saved = testInfo.outputPath("record-option.bossylights");
  await showFile.getByRole("button", { name: "Save as…", exact: true }).click();
  await showFile.getByRole("textbox", { name: "New file on the engine", exact: true }).fill(saved);
  await showFile.getByRole("button", { name: "Save here", exact: true }).click();
  await expect(showFile.getByRole("textbox", { name: "New file on the engine", exact: true })).toHaveCount(0);
  await expect(showFile.getByRole("alert")).toHaveCount(0);
  await expect(showFile.getByRole("status")).toHaveText("Autosave on");
  await afterFile(saved, () => existsSync(saved) && readFileSync(saved, "utf8").includes('"Cue stack 6"')).toBe(true);
  await afterFile(saved, () => readFileSync(saved, "utf8").includes('"Cue stack 7"')).toBe(true);
  await afterFile(saved, () => readFileSync(saved, "utf8").includes('"Cue stack 8"')).toBe(true);
  const copy = testInfo.outputPath("record-option-opened.bossylights");
  copyFileSync(saved, copy);
  // PROGRAMMER-CHANNELS: only the cue of Cue stack 8 has the field "channels". Each other cue is as in a show file from before, and Cue stacks 5, 6 and 7 play after the desk opens the file.
  const withChannels = (JSON.parse(readFileSync(copy, "utf8")).looks as Array<{ name: string }>).filter((look) => JSON.stringify(look).includes('"channels"'));
  expect(withChannels.map(({ name }) => name)).toEqual(["Cue stack 8"]);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugsAgain = { one: await debugOf(page, to), lines: await debugOf(page, matrix.address, MATRIX_OUTPUT) };
  rig = await expectChanges(again.engine, again.clock, debugsAgain, HOMED, {}, "The desk opens the show at rest.");

  // Press the button of Cue stack 5: it plays alone and gives the same output as before the save.
  await useLayout(page, "Show");
  await toggle(fifth, true);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, changes(HOMED, TOUCHED), "Cue stack 5 alone gives each attribute of the Mover after the desk opens the show.");
  await toggle(fifth, false);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, changes(TOUCHED, HOMED), "Cue stack 5 stops.");

  // PROGRAMMER-CHANNELS: the show file keeps the channels of Cue stack 8.
  await toggle(eighth, true);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, CHANNELS, "Cue stack 8 alone gives its channels after the desk opens the show.");
  await toggle(eighth, false);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, darkOf(CHANNELS), "Cue stack 8 stops after the desk opens the show.");

  // Press the button of Cue stack 6: it plays alone and gives the full output, the same as before the save.
  await toggle(sixth, true);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, changes(HOMED, full), "Cue stack 6 alone gives the full output after the desk opens the show.");
  expect(rig).toEqual(full);

  // CUE-GROUP-ENTRY: press the button of Cue stack 6: it stops. Press the button of Cue stack 7: it plays alone and gives the same output as before the save.
  // The head entry of the UV wash still has priority over the group entry of Stage.
  await toggle(sixth, false);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, changes(full, HOMED), "Cue stack 6 stops after the desk opens the show.");
  await toggle(seventh, true);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, STAGE_UV, "Cue stack 7 alone gives Stage at full and the UV wash at 40% after the desk opens the show.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_UV });

  // The show file keeps the group entries: Cue 1 of Cue stack 7 and Cue 1 of Cue stack 1 show Stage again.
  await expectGroupEntry(page, "Cue stack 7", ["Mover"]);
  await expectGroupEntry(page, "Cue stack 1", ["Mover", "UV wash"]);

  // GROUP-ENTRY-FOLLOW: Cue stack 7 plays alone, and the Ball has no value: 1/36 is at 0. Select the Mover, the UV wash and the Ball, type the name Stage and press Store group.
  // Store group replaces the members of Stage, so the Ball joins the Mover and the UV wash. Then clear the selection. The programmer holds no value.
  // STORE-REPLACES: the button says that it replaces Stage, and how many cues have a group entry for it.
  expect(rig).toEqual({ ...HOMED, ...STAGE_UV });
  await useLayout(page, "Programmer");
  for (const button of [mover, uv, ball]) await toggle(button, true);
  await programmer.getByLabel("Group name", { exact: true }).fill(GROUP);
  const replace = programmer.getByRole("button", { name: `Replace ${GROUP}, in ${STAGE_CUES} cues`, exact: true });
  await expect(replace, "the button says what it replaces and how many cues use it").toHaveCount(1);
  await replace.click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expect(programmer.getByLabel("Group name", { exact: true })).toHaveValue("");
  await expect(group).toHaveCount(1);
  for (const button of [mover, uv, ball]) await toggle(button, false);
  await expect(group).toHaveAttribute("aria-pressed", "false");

  // The playing cue gives the Ball 255 at 1/36 from the group entry of Stage. No other channel changes: the head entry of the UV wash still gives 102 at 1/27, and Cue stack 7 stays on.
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, { [`1/${BALL}`]: 255 }, "The playing Cue stack 7 gives the Ball its value when the Ball joins Stage.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_BALL_UV });
  await useLayout(page, "Show");
  await expect(seventh).toHaveAttribute("aria-pressed", "true");
  await expectGroupEntry(page, "Cue stack 7", ["Mover", "Ball"]);

  // Press the button of Cue stack 7: it stops, and only the home values stay. Press the button of Cue stack 1, which did not play: it gives Stage at full, with the Ball, as one group entry.
  await toggle(seventh, false);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, changes(STAGE_BALL_UV, {}), "Cue stack 7 stops after the Ball joined Stage.");
  expect(rig).toEqual(HOMED);
  await toggle(first, true);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, STAGE_BALL, "Cue stack 1 gives the Ball its value after the Ball joined Stage.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_BALL });
  await expectGroupEntry(page, "Cue stack 1", ["Mover", "UV wash", "Ball"]);
  await toggle(first, false);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, changes(STAGE_BALL, {}), "Cue stack 1 stops.");
  await toggle(seventh, true);
  rig = await expectChanges(again.engine, again.clock, debugsAgain, rig, STAGE_BALL_UV, "Cue stack 7 plays again with the Ball in Stage.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_BALL_UV });

  // The operator saves the show with "Save as…". The desk opens a copy in a new engine, after the engine before it stops its outputs. The output is at rest.
  await useLayout(page, "Outputs");
  const followed = testInfo.outputPath("group-follow.bossylights");
  await showFile.getByRole("button", { name: "Save as…", exact: true }).click();
  await showFile.getByRole("textbox", { name: "New file on the engine", exact: true }).fill(followed);
  await showFile.getByRole("button", { name: "Save here", exact: true }).click();
  await expect(showFile.getByRole("textbox", { name: "New file on the engine", exact: true })).toHaveCount(0);
  await expect(showFile.getByRole("alert")).toHaveCount(0);
  await expect(showFile.getByRole("status")).toHaveText("Autosave on");
  await afterFile(followed, () => existsSync(followed) && readFileSync(followed, "utf8").includes('"Cue stack 7"')).toBe(true);
  const followedCopy = testInfo.outputPath("group-follow-opened.bossylights");
  copyFileSync(followed, followedCopy);
  const followedAgain = await reopen(followedCopy);
  await page.goto(`/?engine=ws://${followedAgain.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugsFollowed = { one: await debugOf(page, to), lines: await debugOf(page, matrix.address, MATRIX_OUTPUT) };
  rig = await expectChanges(followedAgain.engine, followedAgain.clock, debugsFollowed, HOMED, {}, "The desk opens the show at rest after the Ball joined Stage.");

  // Press the button of Cue stack 7: it plays alone and gives the same output as before the save, with the Ball at 255 and the UV wash at 102.
  await useLayout(page, "Show");
  await toggle(seventh, true);
  rig = await expectChanges(followedAgain.engine, followedAgain.clock, debugsFollowed, rig, STAGE_BALL_UV, "Cue stack 7 alone gives the Ball its value after the desk opens the show.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_BALL_UV });

  // Press the button of Cue stack 7: it stops. Press the button of Cue stack 1: it plays alone and gives Stage at full, with the Ball, as before the save.
  await toggle(seventh, false);
  rig = await expectChanges(followedAgain.engine, followedAgain.clock, debugsFollowed, rig, changes(STAGE_BALL_UV, {}), "Cue stack 7 stops after the desk opens the show.");
  await toggle(first, true);
  rig = await expectChanges(followedAgain.engine, followedAgain.clock, debugsFollowed, rig, STAGE_BALL, "Cue stack 1 alone gives the Ball its value after the desk opens the show.");
  expect(rig).toEqual({ ...HOMED, ...STAGE_BALL });
  await expectGroupEntry(page, "Cue stack 1", ["Mover", "UV wash", "Ball"]);
  await expectGroupEntry(page, "Cue stack 7", ["Mover", "Ball"]);

  // RECORD-RESULT: the operator records Cue stack 9 and then removes it in Execute. The line "New cue stack" goes, as its cue stack is no longer in the show.
  await useLayout(page, "Programmer");
  await toggle(group, true);
  await intensityTo(page, 50);
  await useLayout(page, "Programmer");
  // A held channel with no fixture is no value of the programmer: Record stores nothing of it, and the line shows. No control of the UI holds such a channel, so it comes through the engine API.
  expect(await send(followedAgain.engine, { SetChannel: { channel: { universe: 8, address: 512 }, value: 1 } })).toBe("Accepted");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(newName).toHaveValue("Cue stack 9");
  await useLayout(page, "Show");
  const ninth = buttonOf(page, "Cue stack 9");
  await execute.getByRole("button", { name: "Remove", exact: true }).click();
  await ninth.click();
  await expect(ninth).toHaveCount(0);
  await useLayout(page, "Programmer");
  await expect(newStack, "the line goes with its cue stack").toHaveCount(0);
  await pressUndo(page);
  await useLayout(page, "Show");
  await expect(ninth, "Undo gives Cue stack 9 back").toHaveCount(1);
  await useLayout(page, "Programmer");
  await expect(newStack, "the line does not come back with the number 9").toHaveCount(0);
});
