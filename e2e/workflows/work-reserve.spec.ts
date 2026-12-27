import { copyFileSync, readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import type { Value } from "../../ui/src/engine-api.ts";
import { framePeriod, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, frameAfter } from "../checks";
import { recordCommands, sentBy } from "../commands";
import { playAgain, playing } from "../cue-stacks";
import { changes, expectShown, type Lit } from "../delta";
import { barControls, inLayout, programmerOf, showAttribute, showFader, useLayout } from "../layout";
import { afterEmitted, afterFile } from "../settled";

const OUTPUT = 1;
/** The output sends the universes 1 to 5: the fixtures of universe 1 and the 4 lines of the LED Matrix. */
const UNIVERSES = 5;
/** The group of all the fixtures of the garage rig, and the colour palette of the cues. */
const RIG = "Rig";
const WASH = "Wash";
/** The text of the alert when the engine refuses a command for its work limit. */
const WORK_LIMIT = "This command exceeds the engine's work limit.";
const REFUSED = "Refused WorkLimit";
/** The Fade in of the refused cue stack at its last start: the text in the field "Fade in", and the time in milliseconds. */
const FADE_IN = "1.5";
const FADE_MS = 1500;

/** Cue stack 1 has one cue. Each of the Cue stacks 2 to 13 has Cue timing, one cue of its own, and Cue 2, which refers to the cue stack before it. Cue stack 14 has one cue. */
const CHAIN = 13;
const LAST = 14;
/** The cue stacks from the largest to the smallest: Cue stack 13 to Cue stack 2, then Cue stack 1 and Cue stack 14. */
const LARGEST_FIRST = [...Array.from({ length: CHAIN - 1 }, (_, at) => CHAIN - at), 1, LAST];

const litOf = (first: number, channels: number[]): Lit =>
  Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`${first + Math.floor(at / 512)}/${(at % 512) + 1}`, value]] : [])));

/** The universes of the 4 lines of the LED Matrix. Each line has 80 pixels with 4 channels: red, green, blue and white. */
const LINES = [2, 3, 4, 5];
const PIXELS = 80;
/** The Ball has 10 LEDs with 4 channels each. Red of its first LED is at 1/38. */
const LEDS = 10;

/** The colours by their channel in a group of 4: 1 is red, 2 is green and 3 is blue. */
type Colour = 1 | 2 | 3;
/** The slot of the colour wheel of the Mover at 1/8 for red, green and blue. */
const WHEEL: Record<Colour, number> = { 1: 18, 2: 54, 3: 72 };

/** Each pixel of the 4 lines of the LED Matrix at `value` on the channel of `colour`. */
const matrix = (colour: Colour, value: number): Lit =>
  Object.fromEntries(LINES.flatMap((universe) => Array.from({ length: PIXELS }, (_, pixel): [string, number] => [`${universe}/${4 * pixel + colour}`, value])));

/** Each LED of the Ball at `value` on the channel of `colour`. */
const ball = (colour: Colour, value: number): Lit => Object.fromEntries(Array.from({ length: LEDS }, (_, led): [string, number] => [`1/${37 + 4 * led + colour}`, value]));

/**
 * The channels that the cue stacks set when they give each fixture full intensity and `colour` at 100%. A channel that no value controls stays out: the test compares the output only where an action changes it (FRAME-DELTA).
 * 255 at the dimmers: the Spot and the Wash of the Mover at 1/6 and 1/14, the UV wash at 1/27 and the Ball at 1/36.
 * The Wash of the Mover mixes the colour at 1/16 to 1/18, and its colour wheel goes to the slot of the colour. The Ball shows the colour on its 10 LEDs,
 * the Strobe at 1/81 to 1/83, and each pixel of the LED Matrix.
 */
const stacksIn = (colour: Colour): Lit => ({
  "1/6": 255,
  "1/8": WHEEL[colour],
  "1/14": 255,
  [`1/${15 + colour}`]: 255,
  "1/27": 255,
  "1/36": 255,
  ...ball(colour, 255),
  [`1/${80 + colour}`]: 255,
  ...matrix(colour, 255),
});

/**
 * The channels that the programmer sets when it holds the full rig at 50% intensity, Red 100%, pan 540° and tilt 190°. The programmer has priority over the cue stacks.
 * 128 at the dimmers of the Mover, the UV wash and the Ball. The Strobe and the LED Matrix have no dimmer, so the intensity of 50% scales the red: 128 (A 19).
 * Red 100% gives 255 on the Wash of the Mover and on the 10 LEDs of the Ball, and the colour wheel goes to red, 18 at 1/8.
 * The Mover is at the end of its pan and its tilt: 255 at 1/1 to 1/4. The Ball gets the same degrees: pan 540° is the end of its pan, 255 at 1/31 and 1/32,
 * and tilt 190° of its 360°, which are the words 0 to 49151, gives 101 and 85 at 1/33 and 1/34 (RIG-VARIETY).
 */
const PROGRAMMED: Lit = {
  "1/1": 255,
  "1/2": 255,
  "1/3": 255,
  "1/4": 255,
  "1/6": 128,
  "1/8": WHEEL[1],
  "1/14": 128,
  "1/16": 255,
  "1/27": 128,
  "1/31": 255,
  "1/32": 255,
  "1/33": 101,
  "1/34": 85,
  "1/36": 128,
  ...ball(1, 255),
  "1/81": 128,
  ...matrix(1, 128),
};

/** RECORD-ROOM: the count of the Records of the full rig at the full room of the cue stacks. */
const RECORDS = 9;

/**
 * The 4 properties that no control in the desk sets: the zoom, and slot 2 of each of the 3 gobo wheels. The test sets them on the group Rig from the engine.
 * With the intensity, the colour and the position from the faders, the programmer holds 7 properties for each light of the full rig.
 */
const BEAM: Value[] = [{ Control: { control: 18, setting: { Amount: 32768 } } }, { Gobo: { wheel: 1, slot: 2 } }, { Gobo: { wheel: 2, slot: 2 } }, { Gobo: { wheel: 3, slot: 2 } }];

/**
 * The channels that BEAM sets. Slot 1 of a gobo wheel is Open and slot 2 is Gobo 1, at the middle of its range: 11 on the static gobo wheel of the Mover at 1/9 (8 to 15),
 * and 12 on its gobo wheel at 1/10 (8 to 17). No fixture of the garage rig has a zoom or a third gobo wheel.
 */
const GOBOS: Lit = { "1/9": 11, "1/10": 12 };

/** The channels when the full rig has full intensity, Blue 100%, pan and tilt 0° and BEAM. Pan and tilt 0° give 0 at the Mover and at the Ball. */
const RECORDED: Lit = { ...stacksIn(3), ...GOBOS };

/** The debug mode of the output (Q50): each channel from universe 1 on that is not 0, and whether the output sent all its universes. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length === UNIVERSES * 512, lit: litOf(first, bytes) };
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

/** After 1 frame period the output at `engine` sends all its universes. Gives the frame: each channel that is not 0. */
async function frameOf(engine: string, clock: { advance: (ms: number) => Promise<void> }): Promise<Lit> {
  await clock.advance(await framePeriod(engine));
  const { first, full, lit } = await litAt(engine);
  expect({ first, full }).toEqual({ first: 1, full: true });
  return lit;
}

/**
 * After 1 frame period the frame of the output at `engine` differs from the frame `before` in the channels of `changed` and in no other channel, with the values of `changed`.
 * The debug mode in the UI shows the value of each channel of `changed`. Gives the new frame.
 */
async function expectOutput(engine: string, debug: Locator, clock: { advance: (ms: number) => Promise<void> }, before: Lit, changed: Lit): Promise<Lit> {
  const lit = await frameOf(engine, clock);
  expect(changes(before, lit)).toEqual(changed);
  await inLayout(debug.page(), "Outputs", () => expectShown(debug, changed));
  return lit;
}

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The alert of Execute: the reason that the engine gives for a refusal. */
const alertOf = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("alert");

/** The toggle button "Cue stack options" of Execute (A 27). */
const optionsButton = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });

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

/** Presses "Cue stack options", then the button of the cue stack `name`: its options show, and the cue stack does not start or stop (A 27). */
async function optionsOf(page: Page, name: string) {
  await useLayout(page, "Show");
  if ((await optionsButton(page).getAttribute("aria-pressed")) !== "true") await toggle(optionsButton(page), true);
  await buttonOf(page, name).click();
  const options = page.getByRole("region", { name: `Options of ${name}`, exact: true });
  await expect(options).toHaveCount(1);
  return options;
}

/** Shows Execute with the options of cue stacks closed, so a press on a button starts or stops its cue stack. */
async function execute(page: Page) {
  await useLayout(page, "Show");
  if ((await optionsButton(page).getAttribute("aria-pressed")) === "true") await toggle(optionsButton(page), false);
}

/**
 * The answer of the engine to each command of the page, in the order of arrival, for example "Accepted", "Grabbed", "Started" or "Refused WorkLimit".
 * The page gets these answers on its connection to the engine. The answer to `Drew`, with which the page tells the engine that it drew a picture (REAL-DELAY), is not one of them. Call it before the page opens the UI.
 */
type Answers = string[] & { arrived: EventEmitter };

function answersOf(page: Page): Answers {
  const answers = Object.assign([] as string[], { arrived: new EventEmitter() });
  const commandAnswers = ["Accepted", "Patched", "Started", "Grabbed", "Stopping", "Failed"];
  page.on("websocket", (socket) => {
    /** For each request with no answer yet, in their order: whether it is `Drew`. A `Subscribe` has no answer. */
    const asked: boolean[] = [];
    socket.on("framesent", ({ payload }) => {
      if (String(payload) !== '"Subscribe"') asked.push(String(payload).startsWith('{"Drew"'));
    });
    socket.on("framereceived", ({ payload }) => {
      if (/^\{"(?:Picture|Changed|Health)"/.test(String(payload)) || asked.shift() === true) return;
      let reply: unknown;
      try {
        reply = JSON.parse(String(payload));
      } catch {
        return; // Another socket of the page, for example the one of the dev server, can get a message that is not JSON.
      }
      if (typeof reply === "string" && commandAnswers.includes(reply)) answers.push(reply);
      else if (typeof reply === "object" && reply !== null) {
        const kind = Object.keys(reply)[0];
        if (kind === "Refused") {
          const reason: unknown = (reply as { Refused: { reason: unknown } }).Refused.reason;
          answers.push(`Refused ${typeof reason === "string" ? reason : JSON.stringify(reason)}`);
        } else if (commandAnswers.includes(kind)) answers.push(kind);
      }
      answers.arrived.emit("answer");
    });
  });
  return answers;
}

/** Runs `act` in the UI and waits for the answer of the engine to each command that the page sends. Gives these answers. */
async function answered(page: Page, answers: Answers, act: () => Promise<void>): Promise<string[]> {
  const from = answers.length;
  const commands = await sentBy(page, act);
  await afterEmitted(answers.arrived, "answer", () => answers.length).toBeGreaterThanOrEqual(from + commands.length);
  return answers.slice(from);
}

/** Runs `act` in the UI. The engine refuses no command that the page sends. */
async function taken(page: Page, answers: Answers, act: () => Promise<void>) {
  expect((await answered(page, answers, act)).filter((answer) => answer.startsWith("Refused"))).toEqual([]);
}

/** Presses `key` on the fader `fader`: the engine takes each command of the press, and the fader shows `value`. */
async function pressOn(page: Page, answers: Answers, fader: Locator, key: string, value: number) {
  await fader.focus();
  await taken(page, answers, () => fader.press(key));
  await expect(fader).toHaveAttribute("aria-valuenow", String(value));
}

// WORK-RESERVE (FR6, FR7, FR8 on DP10): the programmer, a palette store and Record have a fixed reserve of work, sized to the full rig.
// The cue stacks that play get the rest of the work limit. So a show with many running cue stacks does not refuse an edit.
// The operator records 14 cue stacks of the full rig at full intensity with the colour palette Wash in green. Each of the Cue stacks 2 to 13 has Cue timing
// and a cue that refers to the cue stack before it, so each of them needs more work than the cue stack before it. Together they need more than the work limit.
// The operator starts the cue stacks in Execute, from the largest to the smallest. The engine refuses a start when the cue stacks that play have no more room.
// The test does not assume the size of the reserve: it measures the room of the cue stacks until the engine refuses.
// Then the operator programs the full rig: 50% intensity, Red 100%, pan and tilt. The operator stores the colour palette Wash again from the red of the programmer,
// and the running cue stacks show red after a Release. The operator records the full rig in Blue 100%: the new cue stack starts, and the output does not change.
// The reserve is fixed: the cue stacks that play do not get it, also when the programmer holds no value. A cue stack that stops gives its room to the next cue stack.
// RECORD-ROOM: the plays of Record have their own part of the work limit. The operator records the full rig with 7 properties 9 times, one after the other.
// The engine refuses no Record and no value of the programmer, also after the 9 Records. The plays of Record do not take the room of the cue stacks.
// DIMMERLESS-FADE: the work of a fade fits the work limit. The refused cue stack stops and starts again with a Fade in of 1.5 s, at the full room of the cue stacks.
// The engine takes the start. The Strobe and the LED Matrix have no dimmer: their intensity stays full (HTP), and their colour goes in a straight line from Blue to Red.
// The output sends each frame of the fade.
// PLAY-AGAIN (A 213): the desk opens a copy of the show file and of the file with what plays, as after a forced end. The cue stacks that play now had room before the end,
// the plays of Record too, so one press on Play again starts them all: the engine refuses none, and the output is the same as before the end.
test("record 14 cue stacks of the full rig and start them in Execute until the engine refuses a start for its work limit: the programmer still sets the intensity, the colour, the pan and the tilt of the full rig, a store of the colour palette goes to the running cue stacks, and Record of the full rig with 7 properties starts 9 new cue stacks, one after the other, with no refusal and no change at the output; after them the programmer still sets the full rig; a cue stack that the engine refused stays refused with an empty programmer, and starts when another cue stack stops; it starts again with a Fade in at the full room of the cue stacks, and the Strobe and the LED Matrix fade from Blue to Red in each frame; after a forced end, one press on Play again starts all these cue stacks again", { tag: ["@WORK-RESERVE", "@FRAME-DELTA", "@RECORD-ROOM", "@DIMMERLESS-FADE", "@STAY-LIVE", "@PLAY-AGAIN"] }, async ({ page, engine: ENGINE, network, clock, recording, check, show, reopen }, testInfo) => {
  test.slow();
  const answers = answersOf(page);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output to a fake DDP device, in debug mode: the universes 1 to 5. The output is at rest.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: UNIVERSES }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await recording.mark();
  // Each check of the output compares it with the frame before the action and lists only the channels that the action changes (FRAME-DELTA).
  // `was` holds the channels that the programmer and the cue stacks set now, and `outputIs` gives the change from `was` to `to`.
  let frame = await frameOf(ENGINE, clock);
  let was: Lit = {};
  const outputIs = async (to: Lit) => {
    frame = await expectOutput(ENGINE, debug, clock, frame, changes(was, to));
    was = to;
  };

  // Select each fixture of the garage rig and store the group Rig. Set the full rig to full intensity and Green 100%, and store the colour palette Wash.
  // Press Wash: Cue 1 refers to the palette. Record: Cue stack 1 starts, and the programmer releases the values and clears the selection (A 17).
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const slider = (name: string) => programmer.getByRole("slider", { name, exact: true });
  const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button");
  const count = await fixtures.count();
  for (let at = 0; at < count; at++) await toggle(fixtures.nth(at), true);
  await programmer.getByLabel("Group name", { exact: true }).fill(RIG);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  const rig = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: RIG, exact: true });
  await expect(rig).toHaveCount(1);
  await showFader(page, "Intensity");
  await full(slider("Intensity"));
  await showFader(page, "Green");
  await full(slider("Green"));
  await showAttribute(page, "Palettes");
  await programmer.getByLabel("Palette name", { exact: true }).fill(WASH);
  await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
  const wash = programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name: WASH, exact: true });
  await expect(wash).toHaveCount(1);

  // Each cue stack: Rig at full intensity with Wash, then Record. Stop the new cue stack. Each of the Cue stacks 2 to 13 gets Cue 2, which refers to the cue stack before it, and Cue timing.
  for (let look = 1; look <= LAST; look += 1) {
    const name = `Cue stack ${look}`;
    await useLayout(page, "Programmer");
    if (look > 1) {
      await toggle(rig, true);
      await showFader(page, "Intensity");
      await full(slider("Intensity"));
    }
    await showAttribute(page, "Palettes");
    await wash.click();
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await execute(page);
    await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "true");
    await toggle(buttonOf(page, name), false);
    if (look === 1 || look > CHAIN) continue;
    const options = await optionsOf(page, name);
    await options.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
    await options.getByRole("option", { name: `Cue stack ${look - 1}`, exact: true }).click();
    await expect(options.getByRole("group", { name: "Cue 2", exact: true })).toHaveCount(1);
    await options.getByRole("radio", { name: "Cue timing", exact: true }).click();
    await expect(options.getByRole("radio", { name: "Cue timing", exact: true })).toBeChecked();
    await expect(alertOf(page)).toHaveCount(0);
  }
  await outputIs({});

  // Start the cue stacks from the largest to the smallest. The engine starts a cue stack while the cue stacks that play have room for it.
  // Else it refuses the start for its work limit: Execute shows the alert, and the button is not pressed.
  await execute(page);
  const running: string[] = [];
  const refused: string[] = [];
  for (const look of LARGEST_FIRST) {
    const name = `Cue stack ${look}`;
    const replies = await answered(page, answers, () => buttonOf(page, name).click());
    if (replies.some((answer) => answer.startsWith("Refused"))) {
      expect(replies, name).toContain(REFUSED);
      await expect(alertOf(page)).toHaveText(WORK_LIMIT);
      await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "false");
      refused.push(name);
    } else {
      await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "true");
      await expect(alertOf(page)).toHaveCount(0);
      running.push(name);
    }
  }
  expect(refused.length, "the cue stacks need more than the work limit").toBeGreaterThan(0);
  expect(running.length).toBeGreaterThan(0);
  await outputIs(stacksIn(2));

  // The cue stacks that play have no more room. The programmer still sets the full rig: Red 100%, 50% intensity, pan 540° and tilt 190°. The engine refuses no command.
  await useLayout(page, "Programmer");
  await toggle(rig, true);
  await showFader(page, "Red");
  await pressOn(page, answers, slider("Red"), "End", 100);
  await showFader(page, "Intensity");
  await pressOn(page, answers, slider("Intensity"), "End", 100);
  for (let percent = 90; percent >= 50; percent -= 10) await pressOn(page, answers, slider("Intensity"), "PageDown", percent);
  await showFader(page, "Pan");
  await pressOn(page, answers, slider("Pan"), "End", 540);
  await pressOn(page, answers, slider("Tilt"), "End", 190);
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await outputIs(PROGRAMMED);

  // Store the colour palette Wash again: it takes the red of the programmer. The engine changes the running cue stacks that refer to it and refuses nothing.
  // The programmer has priority, so the output does not change.
  await showAttribute(page, "Palettes");
  await programmer.getByLabel("Palette name", { exact: true }).fill(WASH);
  await taken(page, answers, () => programmer.getByRole("button", { name: new RegExp(`^Replace ${WASH}, in \\d+ cues$`) }).click());
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await outputIs(PROGRAMMED);

  // Release in the bar: the running cue stacks get control again, at full intensity, and they show Wash in red.
  await useLayout(page, "Programmer");
  await taken(page, answers, async () => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click());
  await outputIs(stacksIn(1));

  // RECORD-ROOM: Record the full rig 9 times at the full room of the cue stacks. Each time the programmer holds 7 properties for each light: full intensity,
  // Blue 100% and pan and tilt 0° from the faders, and BEAM from the engine. Pan and tilt 0° because Record refuses a pan or a tilt that a fixture with no travel cannot show.
  // The engine refuses no value of the programmer and no Record. Each Record starts the next new cue stack, Cue stack 15 first,
  // and the output does not change: the new cue stack gives the values of the programmer.
  for (let record = 1; record <= RECORDS; record += 1) {
    await useLayout(page, "Programmer");
    if ((await rig.getAttribute("aria-pressed")) !== "true") await toggle(rig, true);
    await showFader(page, "Intensity");
    await pressOn(page, answers, slider("Intensity"), "End", 100);
    await showFader(page, "Blue");
    await pressOn(page, answers, slider("Blue"), "End", 100);
    await showFader(page, "Pan");
    await pressOn(page, answers, slider("Pan"), "Home", 0);
    for (const value of BEAM) expect(await send(ENGINE, { SetProperty: { target: { Group: { group: RIG } }, value } }), `${JSON.stringify(value)} before Record ${record}`).toMatchObject({ Grabbed: {} });
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await outputIs(RECORDED);
    await useLayout(page, "Programmer");
    await taken(page, answers, () => programmer.getByRole("button", { name: "Record", exact: true }).click());
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await execute(page);
    await expect(buttonOf(page, `Cue stack ${LAST + record}`)).toHaveAttribute("aria-pressed", "true");
    await outputIs(RECORDED);
  }

  // After the 9 Records the reserve of the programmer is the same: the programmer still sets the full rig to Red 100%, 50% intensity, pan 540° and tilt 190°.
  // The engine refuses no command, and the gobos of the new cue stacks stay. Release in the bar: the new cue stacks get control again.
  await useLayout(page, "Programmer");
  await toggle(rig, true);
  await showFader(page, "Red");
  await pressOn(page, answers, slider("Red"), "End", 100);
  await showFader(page, "Intensity");
  await pressOn(page, answers, slider("Intensity"), "End", 100);
  for (let percent = 90; percent >= 50; percent -= 10) await pressOn(page, answers, slider("Intensity"), "PageDown", percent);
  await showFader(page, "Pan");
  await pressOn(page, answers, slider("Pan"), "End", 540);
  await pressOn(page, answers, slider("Tilt"), "End", 190);
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await outputIs({ ...PROGRAMMED, ...GOBOS });
  await useLayout(page, "Programmer");
  await taken(page, answers, async () => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click());
  await outputIs(RECORDED);

  // The programmer holds no value now, and the reserve stays fixed: the engine refuses the first refused cue stack again, and the output does not change.
  await execute(page);
  const again = await answered(page, answers, () => buttonOf(page, refused[0]).click());
  expect(again).toContain(REFUSED);
  await expect(alertOf(page)).toHaveText(WORK_LIMIT);
  await expect(buttonOf(page, refused[0])).toHaveAttribute("aria-pressed", "false");
  await outputIs(RECORDED);

  // Stop the largest running cue stack: the output does not change. Its room goes to the cue stacks that play, and the 9 plays of Record do not take it:
  // the refused cue stack starts, and as the latest cue stack it gives Wash in red. The gobos of the new cue stacks stay.
  await execute(page);
  await taken(page, answers, () => buttonOf(page, running[0]).click());
  await expect(buttonOf(page, running[0])).toHaveAttribute("aria-pressed", "false");
  await outputIs(RECORDED);
  await execute(page);
  await taken(page, answers, () => buttonOf(page, refused[0]).click());
  await expect(buttonOf(page, refused[0])).toHaveAttribute("aria-pressed", "true");
  await expect(alertOf(page)).toHaveCount(0);
  await outputIs({ ...stacksIn(1), ...GOBOS });

  // DIMMERLESS-FADE: stop the cue stack again. The output goes back to the new cue stacks in Blue, and the cue stack gives its room back.
  // Set the Fade in of its Cue 1 to 1.5 s, and start it again: the engine takes the start, and the full rig fades to Wash in red in 1.5 s.
  await execute(page);
  await taken(page, answers, () => buttonOf(page, refused[0]).click());
  await expect(buttonOf(page, refused[0])).toHaveAttribute("aria-pressed", "false");
  await outputIs(RECORDED);
  const options = await optionsOf(page, refused[0]);
  const fadeIn = options.getByRole("group", { name: "Cue 1", exact: true }).getByLabel("Fade in", { exact: true });
  await taken(page, answers, async () => {
    await fadeIn.fill(FADE_IN);
    await fadeIn.press("Enter");
  });
  await expect(fadeIn).toHaveValue(FADE_IN);
  await execute(page);
  const before = await clock.now();
  await taken(page, answers, () => buttonOf(page, refused[0]).click());
  await expect(buttonOf(page, refused[0])).toHaveAttribute("aria-pressed", "true");
  await expect(alertOf(page)).toHaveCount(0);
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  const end = await clock.now();

  // The Strobe and the 4 lines of the LED Matrix have no dimmer. From the frame of the press their intensity stays full (HTP), and their colour goes
  // in a straight line from Blue to Red in 1.5 s. The output sends each frame. Then the output shows Wash in red, and the gobos of the new cue stacks stay.
  const frames = recording.read();
  const press = frameAfter(frames.frames, device.name, before);
  const LIGHTS = ["Strobe", ...LINES.map((_, line) => `LED Matrix line ${line + 1}`)];
  const BLUE_TO_RED: Array<[channel: string, start: number, end: number]> = [["Red", 0, 255], ["Green", 0, 0], ["Blue", 255, 0]];
  for (const fixture of LIGHTS) {
    for (const [channel, start, value] of BLUE_TO_RED) check(expectFade(frames, { fixture, channel, from: press, to: press + FADE_MS, start, end: value, intensity: { start: 1, end: 1 }, tolerance: { frames: 0, value: 1 } }));
    check(expectNoDroppedFrames(frames, { fixture, channel: "Red", from: before, to: end }));
  }
  await outputIs({ ...stacksIn(1), ...GOBOS });

  // PLAY-AGAIN: the files as a forced end leaves them, in a new engine. Nothing plays there.
  const plays = [...running.slice(1), refused[0], ...Array.from({ length: RECORDS }, (_, record) => `Cue stack ${LAST + record + 1}`)];
  const files = [show, `${show}.playing`];
  await afterFile(files[1], () => JSON.parse(readFileSync(files[1], "utf8")).stacks).toHaveLength(plays.length);
  await afterFile(show, () => readFileSync(show, "utf8")).toContain(`"Cue stack ${LAST + RECORDS}"`);
  const copy = testInfo.outputPath("after-the-end.bossylights");
  for (const [at, file] of files.entries()) copyFileSync(file, [copy, `${copy}.playing`][at]);
  const next = await reopen(copy);
  await page.goto(`/?engine=ws://${next.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await debugOf(page, device.address);
  const rest = await frameOf(next.engine, next.clock);
  await execute(page);
  await expect(playing(page)).toHaveCount(0);

  // One press on Play again: each cue stack plays again, and the output is the same as before the end.
  const from = answers.length;
  await playAgain(page).click();
  await afterEmitted(answers.arrived, "answer", () => answers.slice(from)).not.toEqual([]);
  expect(answers.slice(from), "the engine refuses no cue stack that played before the end").toEqual(["Accepted"]);
  await expect(playing(page)).toHaveCount(plays.length);
  for (const name of plays) await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "true");
  await expect(playAgain(page)).toHaveCount(0);
  await next.clock.advance(FADE_MS);
  await expectOutput(next.engine, debug, next.clock, rest, was);
});
