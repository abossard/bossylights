import { expect, GARAGE, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, query, request, send, sent } from "../api";
import type { Request } from "../../ui/src/engine-api.ts";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf, type Channel } from "../checks";
import type { Frame } from "../frames";
import { plugWidget } from "../widget";
import { padAt, WHITE } from "../controller";
import { canvasOf3D, edgeOf, editRoom, pressIn, pressKeys, roomButtonOf, roomFieldOf, typeIn } from "../draws-3d";
import { barControls, checkLayout, pressUndo, programmerOf, selectFixture, setChannels, showAttribute, showFader, useLayout } from "../layout";
import { litOf } from "../delta";
import { pressBlackout } from "../person";
import { addFxOf, inOptions } from "../cue-stacks";
import { aimed, chartOf, expected, linkLibrary, namesOf, painted, patchWalk, RIGS, WALKS, type Bytes, type Held, type Walk } from "../rigs";
import { setTempo, steps, stepsRgbw } from "../script-steps";
import { afterEmitted, afterEngine, settled } from "../settled";

const OUTPUT = 1;
/** The Fade in of Cue stack 1: the text in the field "Fade in", and the time in milliseconds. */
const FADE_IN = "1.5";
const FADE_MS = 1500;

/** A patch entry of the show file. */
type Placed = { fixture: number; name: string; mode: string; at: { universe: number; address: number }; first: number };
/** The show file: its patch, and the other parts unchanged. */
type Show = { patch: Placed[] } & Record<string, unknown>;

/** The garage rig with the Mover at `universe`/`address`. */
const moverAt = (show: Show, universe: number, address: number): Show => ({ ...show, patch: show.patch.map((entry) => (entry.name === "Mover" ? { ...entry, at: { universe, address } } : entry)) });

/**
 * The garage rig with 8 universes (Q7): the LED Matrix line 5, 6 and 7, copies of the LED Matrix line 4, on channels 1 to 320 of universe 6, 7 and 8.
 * Each line has 80 lights. The Mover goes to the free address 8/401, so the checks read a channel of universe 8.
 */
function eightUniverses(show: Show): Show {
  const line = show.patch.find((entry) => entry.name === "LED Matrix line 4")!;
  const added = [5, 6, 7].map((number, k) => ({ ...line, fixture: line.fixture + 1 + k, name: `LED Matrix line ${number}`, at: { universe: number + 1, address: 1 }, first: line.first + 80 * (k + 1) }));
  return moverAt({ ...show, patch: [...show.patch, ...added] }, 8, 401);
}

/** The head that a variant records: its name, its channel of the dimmer, its fade channels and its colour wheel in Cue stack 1. `last` are the fine bytes: 0 at the start and their value at the end. A fine byte is no straight line. `palette`: it has no red, green and blue, so its colour comes from the colour palette Orange. */
type Head = { name: string; palette?: true; dimmer: string; fades: Array<{ channel: string; end: number }>; last: Array<{ channel: string; end: number }>; wheel: { channel: string; value: number } };
/** The colour of the cue: Red 100% and Green 60%. */
const ORANGE = { red: 65535, green: 39321, blue: 0 };
/** The Mover in Cue stack 1: Intensity 100%, Red 100% and Green 60%. The colour of a cue sets Blue to 0 (A 15). The colour wheel of the Spot is a jump channel. The nearest colour of the wheel is Orange: 36 (A 20). */
const MOVER: Head = {
  name: "Mover",
  dimmer: "Spot: Dimmer",
  fades: [
    { channel: "Spot: Dimmer", end: 255 },
    { channel: "Wash: Dimmer", end: 255 },
    { channel: "Red", end: 255 },
    { channel: "Green", end: 153 },
    { channel: "Blue", end: 0 },
  ],
  last: [],
  wheel: { channel: "Color wheel", value: 36 },
};
/** The Front spot of the theatre rig in the same cue stack: a 16-bit dimmer over the end of universe 2, and a colour only on its wheel. Orange is 15 to 21 on the wheel, so 18. */
const FRONT_SPOT: Head = {
  name: "Front spot",
  palette: true,
  dimmer: "Master Dimmer",
  fades: [{ channel: "Master Dimmer", end: 255 }],
  last: [{ channel: "Dimmer Fine 16-bit", end: 255 }],
  wheel: { channel: "Color Wheel", value: 18 },
};

/**
 * The calculated variants of the garage rig. `rig` makes the show file from the garage rig, so no second show file is in git.
 * `output` is the output of the variant: a DDP output to a fake DDP device that sends `count` universes from universe 1 at 60 a second,
 * or a DMX USB Pro that sends universe 1 at 44 a second (A 6). `dimmer` is the DMX address of the Spot dimmer of the Mover in the variant.
 * The last variant is the theatre rig (THEATRE-RIG): its show file is in git, and its `head` is the Front spot.
 */
const VARIANTS: Array<{ name: string; on?: string; head?: Head; tag?: string[]; rig: (show: Show) => Show; output: { Ddp: { count: number } } | "DmxUsbPro"; dimmer: string }> = [
  { name: "a moved fixture", rig: (show) => moverAt(show, 1, 201), output: { Ddp: { count: 1 } }, dimmer: "1/206" },
  { name: "a DMX USB Pro output", rig: (show) => show, output: "DmxUsbPro", dimmer: "1/6" },
  { name: "the rig with 8 universes", rig: eightUniverses, output: { Ddp: { count: 8 } }, dimmer: "8/406" },
  { name: "the theatre rig", on: "the theatre rig", head: FRONT_SPOT, tag: ["@THEATRE-RIG"], rig: () => JSON.parse(readFileSync(RIGS.theatre.file, "utf8")), output: { Ddp: { count: 4 } }, dimmer: "2/512" },
];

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

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The value of the DMX channel `channel` in the debug mode of the output (Q50). */
async function valueAt(engine: string, { universe, address }: Channel) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return bytes[(universe - first) * 512 + address - 1];
}

/** Checks the output at `engine` and the debug mode in the UI: `value` at the DMX channel `channel`. */
async function expectOutput(engine: string, debug: Locator, channel: Channel, value: number) {
  await afterEngine(() => valueAt(engine, channel)).toBe(value);
  await useLayout(debug.page(), "Outputs");
  const mark = debug.locator(`[data-channel="${channel.universe}/${channel.address}"]`);
  if (value === 0) await expect(mark).toHaveCount(0);
  else await expect(mark).toHaveAttribute("data-value", String(value));
}

/** The time of the frame of the start: the first frame of `device` after the time `after` that is not the same as the frame at `after`. */
function startOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && !isDeepStrictEqual(frame.channels, last?.channels));
  if (!changed) throw new Error(`The output did not change after ${after} ms.`);
  return timeOf(changed);
}

/** The variant of the garage rig that the engine of the test opens. Its show file comes from `GARAGE` at the start of the test. */
const it = test.extend<{ variant: string }>({
  variant: [VARIANTS[0].name, { option: true }],
  show: async ({ variant }, use, testInfo) => {
    const show = testInfo.outputPath("garage.bossylights");
    const garage: Show = JSON.parse(readFileSync(GARAGE, "utf8"));
    writeFileSync(show, JSON.stringify(VARIANTS.find(({ name }) => name === variant)!.rig(garage)));
    await use(show);
  },
});

// RIG-VARIANTS (Q7, DESIGN 3.5): the same workflow of CUE-RECORD and CUE-FADE runs on calculated variants of the garage rig. Code makes each variant
// from `e2e/garage.bossylights`: the Mover moved to 1/201, a DMX USB Pro output in place of the DDP output, and the rig with 8 universes of Q7
// with pixel strips, where a DDP output sends universes 1 to 8 and the Mover is at 8/401. The checks name the Mover and its channels, so they are the same
// for each variant: the mark of the rig gives the DMX address of each channel. The test checks that address for each variant, so the variant is really open.
// The operator records Cue stack 1 on the Mover in the programmer and sets its Fade in to 1.5 s. When it starts, each fade channel goes in a straight line
// from the home value to the value of the cue in 1.5 s, and the colour wheel jumps at once. When it stops, its Fade out of 0 s jumps back to the home value.
// The test reads each frame of the fake device in virtual time, and the debug mode of the output.
for (const { name, on = `the garage rig with ${name}`, head = MOVER, tag = [], output, dimmer } of VARIANTS) {
  it.describe(name, () => {
    it.use({ variant: name });
    it(`on ${on}: record a cue stack on the ${head.name} and set its Fade in to 1.5 s; when it starts, the intensity and the colour of the ${head.name} go in a straight line to the values of the cue in 1.5 s and the colour wheel jumps, and when it stops, the output goes back to rest; the checks name the ${head.name}, so they are the same for each variant`, { tag: ["@RIG-VARIANTS", ...tag] }, async ({ page, engine: ENGINE, network, adapters, clock, recording, check }) => {
      // The output, set before the item: a DDP output to a fake DDP device, or a DMX USB Pro.
      const device = output === "DmxUsbPro" ? await plugWidget(adapters, "EN000001") : await network.plug("Strip");
      const kind = output === "DmxUsbPro" ? { DmxUsbPro: { adapter: 1 } } : { Ddp: { address: (device as { address: string }).address, color: "Rgbw" as const } };
      const count = output === "DmxUsbPro" ? 1 : output.Ddp.count;
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind, universes: { first: 1, count }, rate: output === "DmxUsbPro" ? "44" : "60" } })).toBe("Accepted");
      if (head.palette) expect(await send(ENGINE, { SetColourPalette: { name: "Orange", ...ORANGE } })).toBe("Accepted");

      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");

      // The debug mode of the output in the output list.
      const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: output === "DmxUsbPro" ? "DMX USB Pro" : `DDP to ${(device as { address: string }).address}` });
      await useLayout(page, "Outputs");
      await line.getByRole("button", { name: "Debug" }).click();
      const debug = line.getByTestId(`debug-${OUTPUT}`);
      await expect(debug).toHaveCount(1);

      // The mark keeps the patch and the output for the checks. It gives the address of the Spot dimmer of the Mover in this variant.
      await clock.advance(await framePeriod(ENGINE));
      await recording.mark();
      const mover = recording.read().rigs[0].fixtures.find((fixture) => fixture.name === head.name)!;
      const spot = mover.channels.find((channel) => channel.name === head.dimmer)!;
      expect(`${spot.universe}/${spot.address}`).toBe(dimmer);
      await expectOutput(ENGINE, debug, spot, 0);

      // Record Cue stack 1: the Mover at full with Red 100% and Green 60%. The new cue stack starts, and the output does not change (M12). Its button stops it.
      const programmer = programmerOf(page);
      const fixture = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: head.name, exact: true });
      await useLayout(page, "Programmer");
      await toggle(fixture, true);
      for (const [fader, percent] of [["Intensity", 100], ...(head.palette ? [] : [["Red", 100], ["Green", 60]] as const)] as const) await faderTo(programmer, fader, percent);
      if (head.palette) {
        await showAttribute(page, "Palettes");
        await programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name: "Orange", exact: true }).click();
      }
      await expectOutput(ENGINE, debug, spot, 255);
      await useLayout(page, "Programmer");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(fixture).toHaveAttribute("aria-pressed", "false");
      const stack = buttonOf(page, "Cue stack 1");
      await useLayout(page, "Show");
      await expect(stack).toHaveAttribute("aria-pressed", "true");
      await expectOutput(ENGINE, debug, spot, 255);
      await useLayout(page, "Show");
      await toggle(stack, false);
      await expectOutput(ENGINE, debug, spot, 0);

      // In the options of Cue stack 1, type 1.5 in "Fade in" and press Enter. The cue stack does not start.
      const optionsButton = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });
      await useLayout(page, "Show");
      await toggle(optionsButton, true);
      await stack.click();
      const fadeIn = page.getByRole("region", { name: "Options of Cue stack 1", exact: true }).getByLabel("Fade in", { exact: true });
      await expect(fadeIn).toHaveValue("0");
      await fadeIn.fill(FADE_IN);
      await fadeIn.press("Enter");
      await expect(fadeIn).toHaveValue(FADE_IN);
      await toggle(optionsButton, false);
      await expect(stack).toHaveAttribute("aria-pressed", "false");
      await expectOutput(ENGINE, debug, spot, 0);
      await clock.advance(await framePeriod(ENGINE));

      // Start Cue stack 1, and advance 2 s. At the frame of the start each fade channel has its home value 0. Then it goes in a straight line
      // to the value of the cue in 1.5 s, and stays there. The colour wheel has the value of the cue from the frame of the start.
      const before = await clock.now();
      await useLayout(page, "Show");
      await toggle(stack, true);
      await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
      const end = await clock.now();
      const frames = recording.read();
      const start = startOf(frames.frames, device.name, before);
      for (const { channel } of [...head.fades, ...head.last]) check(expectValue(frames, { fixture: head.name, channel, from: start, to: start, value: 0 }));
      for (const { channel, end: value } of head.fades) check(expectFade(frames, { fixture: head.name, channel, from: start, to: start + FADE_MS, start: 0, end: value, tolerance: { frames: 0, value: 1 } }));
      for (const { channel, end: value } of head.last) check(expectValue(frames, { fixture: head.name, channel, from: start + FADE_MS, to: end, value }));
      check(expectValue(frames, { fixture: head.name, channel: head.wheel.channel, from: start, to: end, value: head.wheel.value }));
      check(expectNoDroppedFrames(frames, { fixture: head.name, channel: head.dimmer, from: before, to: end }));
      await expectOutput(ENGINE, debug, spot, 255);

      // Stop Cue stack 1, and advance 0.5 s. Its Fade out is 0 s: at the frame of the stop each channel jumps to its home value 0, and stays there.
      const running = await clock.now();
      await useLayout(page, "Show");
      await toggle(stack, false);
      await clock.advance(FADE_MS / 3);
      const last = await clock.now();
      const stopped = recording.read();
      const stop = startOf(stopped.frames, device.name, running);
      for (const { channel } of [...head.fades, ...head.last, head.wheel]) check(expectValue(stopped, { fixture: head.name, channel, from: stop, to: last, value: 0 }));
      check(expectNoDroppedFrames(stopped, { fixture: head.name, channel: head.dimmer, from: running, to: last }));
      await expectOutput(ENGINE, debug, spot, 0);
    });
  });
}

// RIG-VARIETY: the rig walk. The same presses run on each rig of `WALKS` (`e2e/rigs.ts`), and each check compares the full frame of each fake device with the charts of the fixtures.
// The charts are written by hand from the fixture files. A new rig is 1 entry of `WALKS`, and no test changes.

/** The test on the rig `walk`: a new show, or a copy of the show file of the rig, and a fixture library with only the types of the charts. */
const onRig = test.extend<{ walk: string; desk: Desk }>({
  walk: ["mobile", { option: true }],
  ownFxScripts: "e2e/fx-scripts",
  library: async ({}, use, testInfo) => {
    const folder = testInfo.outputPath("library");
    linkLibrary(folder);
    await use(folder);
  },
  show: async ({ walk }, use, testInfo) => {
    const { file } = WALKS[walk];
    const show = testInfo.outputPath("walk.bossylights");
    if (file !== undefined) copyFileSync(file, show);
    await use(show);
  },
  /** The rig on the real desk, with a fake device at each output and the palettes Red and Blue. */
  desk: async ({ walk, page, engine, network, adapters, clock, frames }, use) => {
    const rig = WALKS[walk];
    const devices: string[] = [];
    for (const [at, { kind, first, count }] of rig.outputs.entries()) {
      const output = at + 1;
      const usb = kind === "DmxUsbPro";
      const device = usb ? await plugWidget(adapters, serialOf(output)) : await network.plug("Strip");
      devices.push(device.name);
      const to = usb ? { DmxUsbPro: { adapter: output } } : { Ddp: { address: (device as { address: string }).address, color: "Rgbw" as const } };
      expect(await send(engine, { SetOutput: { output, kind: to, universes: { first, count }, rate: usb ? "44" : "60" } }), `the desk takes output ${output}`).toBe("Accepted");
    }
    // After the outputs: the desk takes a panel over the end of a universe only when 1 output sends both.
    if (rig.file === undefined) await patchWalk(engine, rig);
    for (const [palette, colour] of Object.entries(PALETTES)) expect(await send(engine, { SetColourPalette: { name: palette, ...colour } })).toBe("Accepted");
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    const programmer = programmerOf(page);
    const buttons = (row: "Groups" | "Fixtures", name: string) => programmer.getByRole("group", { name: row, exact: true }).getByRole("button", { name, exact: true });
    const framesOf = (at: number) => frames().filter(({ device }) => device === devices[at]);
    await use({
      rig,
      page,
      engine,
      programmer,
      buttons,
      advance: (ms) => clock.advance(ms),
      /** The message shows the channels that are not as the charts say, and the walk goes on, so 1 run shows the faults of each state. */
      expectHeld: async (held, why = `the state ${held}`, own, states) => {
        await clock.advance(NEXT_FRAMES_MS);
        for (const [at, bytes] of expected(rig, held, own, states).entries()) {
          const { first } = rig.outputs[at];
          const got = framesOf(at).at(-1)?.channels;
          expect(got?.length, `the frame of output ${at + 1}`).toBe(bytes.length);
          expect.soft(litOf(first, got!), `output ${at + 1}: ${why}`).toEqual(litOf(first, bytes));
        }
      },
      inOneFrame: async (act, why) => {
        await clock.advance(NEXT_FRAMES_MS);
        const before = devices.map((_, at) => framesOf(at).length);
        await act();
        await clock.advance(NEXT_FRAMES_MS);
        for (const at of devices.keys()) {
          const seen = framesOf(at).slice(before[at] - 1);
          expect.soft(seen.filter(({ channels }, n) => n > 0 && !isDeepStrictEqual(channels, seen[n - 1].channels)).length, `output ${at + 1} changes in at most 1 frame: ${why}`).toBeLessThanOrEqual(1);
        }
      },
      selectAll: async () => {
        await useLayout(page, "Programmer");
        const names = namesOf(rig);
        const group = Object.entries(rig.groups).find(([, members]) => members.length === names.length)?.[0];
        for (const name of group === undefined ? names : [group]) await selectFixture(buttons(group === undefined ? "Fixtures" : "Groups", name));
      },
      palette: async (name) => {
        await showAttribute(page, "Palettes");
        await programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name, exact: true }).click();
      },
    });
  },
});

/** The desk of a part of the rig walk. */
type Desk = {
  rig: Walk;
  page: Page;
  engine: string;
  programmer: Locator;
  buttons: (row: "Groups" | "Fixtures", name: string) => Locator;
  advance: (ms: number) => Promise<unknown>;
  /** Checks the last frame of each device with the charts of `expected`. */
  expectHeld: (held: Held, why?: string, own?: Record<string, Bytes>, states?: Record<string, Held>) => Promise<void>;
  /** Runs `act`, and checks that each output goes to its new values in 1 frame. */
  inOneFrame: (act: () => Promise<void>, why: string) => Promise<void>;
  /** Selects all fixtures: the group with all of them, or each fixture. */
  selectAll: () => Promise<void>;
  /** Presses the colour palette `name`. */
  palette: (name: string) => Promise<void>;
};

/** The name of the serial number of the DMX USB Pro at output `output`. */
const serialOf = (output: number) => `EN00000${output}`;
/** In this time each output sends a frame: the slowest one has 44 frames a second. */
const NEXT_FRAMES_MS = 2 * Math.ceil(1000 / 44);
/** The palettes of the rig walk. */
const PALETTES = { Red: { red: 65535, green: 0, blue: 0 }, Blue: { red: 0, green: 0, blue: 65535 } };
/** A beat at the tempo 120. */
const BEAT_MS = 500;

// The charts at their addresses give the values of the theatre rig that a person wrote by hand: this checks `expected`.
test("on the theatre rig, the charts of the fixtures give the hand-written values at rest and at full", { tag: ["@RIG-VARIETY"] }, () => {
  const { rest, head, dimmer, colour } = RIGS.theatre;
  const [first] = WALKS.theatre.outputs;
  expect(litOf(first.first, expected(WALKS.theatre, "rest")[0])).toEqual(rest);
  expect(litOf(first.first, expected(WALKS.theatre, "full")[0])).toEqual({ ...rest, ...head.full, ...dimmer.full, ...colour.full });
});

/** Moves the fader `name` in degrees to `to`: Home, then PageUp in steps of 10. */
async function degreesTo(programmer: Locator, name: "Pan" | "Tilt", to: number) {
  const fader = programmer.getByRole("slider", { name, exact: true });
  await fader.press("Home");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  for (let at = 10; at <= to; at += 10) {
    await fader.press("PageUp");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** The parts of the rig walk: what each one does, and its presses. */
const PARTS: Record<Walk["parts"][number], { does: string; walk: (desk: Desk) => Promise<void> }> = {
  Light: {
    does: "select all fixtures: Intensity at 100%, the palette Red, the Grand Master at 50% and Blackout give each fixture the values of its chart, and no other channel changes",
    walk: async ({ page, programmer, expectHeld, selectAll, palette }) => {
      await expectHeld("rest");
      await selectAll();
      await faderTo(programmer, "Intensity", 100);
      await expectHeld("full");
      await palette("Red");
      await expectHeld("red");

      await useLayout(page, "Show");
      const master = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
      await master.focus();
      for (let at = 90; at >= 50; at -= 10) {
        await master.press("PageDown");
        await expect(master).toHaveAttribute("aria-valuenow", String(at));
      }
      await expectHeld("half");
      await master.press("End");
      await expect(master).toHaveAttribute("aria-valuenow", "100");
      await expectHeld("red");

      await pressBlackout(page, true);
      await expectHeld("dark");
      await pressBlackout(page, false);
      await expectHeld("red");
    },
  },
  // The first selected fixture can have no colour, no pan and no tilt: the faders are those of the first fixture that has them. A colour wheel takes the faders too.
  Colour: {
    does: "select all fixtures: the faders of Position are those of the first fixture that turns, the fader Red gives each fixture its red, and the palette that the operator stores gives it again",
    walk: async ({ rig, page, programmer, expectHeld, selectAll, palette }) => {
      await selectAll();
      await showAttribute(page, "Position");
      for (const [name, degrees] of Object.entries(rig.travel!)) await expect(programmer.getByRole("slider", { name, exact: true }), `the travel of ${name}`).toHaveAttribute("aria-valuemax", String(degrees));
      await faderTo(programmer, "Intensity", 100);
      await showAttribute(page, "Colour");
      await expect(programmer.getByRole("slider", { name: "Red", exact: true }), "a mixed selection has the fader Red").toHaveCount(1);
      await faderTo(programmer, "Red", 100);
      await expectHeld("red", "the fader Red at 100%");

      await showAttribute(page, "Palettes");
      await programmer.getByLabel("Palette name", { exact: true }).fill("Own red");
      await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
      await expect(programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name: "Own red", exact: true })).toHaveCount(1);
      await programmer.getByRole("button", { name: "Release", exact: true }).click();
      await expectHeld("rest", "after Release");
      await faderTo(programmer, "Intensity", 100);
      await palette("Own red");
      await expectHeld("red", "the stored palette");
    },
  },
  // Each pair starts at different positions. A move of Tilt gives each head the same degrees on its own travel, and each head keeps its own pan.
  Aim: {
    does: "set 2 fixtures to different positions, then select both: Tilt 1 step up and Tilt at 100 degrees give each head these degrees, and each one keeps its own pan",
    walk: async ({ rig, page, programmer, buttons, expectHeld, inOneFrame }) => {
      const own: Record<string, Bytes> = {};
      for (const [first, second] of rig.aims!) {
        const starts = { [first]: { pan: 50, tilt: 30 }, [second]: { pan: 100, tilt: 60 } };
        const aim = (tilt?: number) => {
          for (const [name, at] of Object.entries(starts)) own[name] = aimed(chartOf(rig, name), { ...at, tilt: tilt ?? at.tilt });
          return own;
        };
        await showAttribute(page, "Position");
        for (const [name, { pan, tilt }] of Object.entries(starts)) {
          await selectFixture(buttons("Fixtures", name));
          const turns = chartOf(rig, name).turn!.pan !== undefined;
          await expect(programmer.getByRole("slider", { name: "Tilt", exact: true }), `${name} has the fader Tilt`).toHaveCount(1);
          await expect(programmer.getByRole("slider", { name: "Pan", exact: true }), `the fader Pan of ${name}`).toHaveCount(turns ? 1 : 0);
          if (turns) await degreesTo(programmer, "Pan", pan);
          await degreesTo(programmer, "Tilt", tilt);
        }
        await expectHeld("rest", `${first} and ${second} at different positions`, aim());

        for (const name of [first, second]) await selectFixture(buttons("Fixtures", name));
        const fader = programmer.getByRole("slider", { name: "Tilt", exact: true });
        await expect(fader).toHaveAttribute("aria-valuenow", "30");
        await inOneFrame(async () => {
          await fader.press("ArrowUp");
          await expect(fader).toHaveAttribute("aria-valuenow", "31");
        }, `Tilt 1 step up on ${first} and ${second}`);
        await expectHeld("rest", `${first} and ${second} at a tilt of 31 degrees`, aim(31));
        await degreesTo(programmer, "Tilt", 100);
        await expectHeld("rest", `${first} and ${second} at a tilt of 100 degrees`, aim(100));
      }
    },
  },
  // Gobo 7 of the Rivale is 70 to 77 on its channel 21. The gobo wheel of the Focus Spot has 6 gobos, so it stays.
  Gobo: {
    does: "the gobo 7 on the group of the Rivale and the Focus Spot, and on the 2 fixtures one by one, goes to the Rivale, and the Focus Spot, which has 6 gobos, stays as it is",
    walk: async ({ page, programmer, buttons, expectHeld }) => {
      await showAttribute(page, "Beam");
      const spots = ["Rivale", "Focus Spot"];
      for (const select of [[buttons("Groups", "Spots")], spots.map((name) => buttons("Fixtures", name))]) {
        for (const button of select) await selectFixture(button);
        await programmer.getByRole("radiogroup", { name: "Rotating gobos, 1", exact: true }).getByRole("radio", { name: "R.Gobo 7", exact: true }).click();
        await expectHeld("rest", `gobo 7 on ${select.length} selected`, { Rivale: { 21: 73 } });
        await expect(programmer.getByRole("alert")).toHaveCount(0);
        await programmer.getByRole("button", { name: "Release", exact: true }).click();
        await expectHeld("rest", "after Release");
      }
    },
  },
  // 299 lamps are more than 256 commands, and lamps with 2 colours in turn are more than the 64 values of a cue.
  Many: {
    does: "299 of 300 lamps take a palette in 1 frame. Record refuses the lamps with 2 colours in turn and the programmer keeps them, and a cue holds the 299 red lamps",
    walk: async ({ rig, page, programmer, buttons, expectHeld, inOneFrame, palette }) => {
      const without = rig.groups.Even[70];
      await useLayout(page, "Programmer");
      const all = buttons("Groups", "All");
      await selectFixture(all);
      await faderTo(programmer, "Intensity", 100);
      // A second press clears the selection. The third one selects the group again, with no value, so a press on a lamp takes it out.
      await all.click();
      await expect(all).toHaveAttribute("aria-pressed", "false");
      await selectFixture(all);
      await toggle(buttons("Fixtures", without), false);
      await inOneFrame(() => palette("Red"), "the palette Red on 299 lamps");
      await expect(programmer.getByRole("alert")).toHaveCount(0);
      await expectHeld("red", "299 lamps are red", {}, { [without]: "full" });

      await selectFixture(buttons("Groups", "Odd"));
      await palette("Blue");
      const blue = Object.fromEntries(rig.groups.Odd.map((name) => [name, { 1: 0, 3: 255 }]));
      await expectHeld("red", "the odd lamps are blue", blue, { [without]: "full" });
      const record = programmer.getByRole("button", { name: "Record", exact: true });
      await record.click();
      await expect(programmer.getByRole("alert")).toContainText("too many different values");
      await expectHeld("red", "the programmer keeps the 2 colours after the Record that does not fit", blue, { [without]: "full" });

      await selectFixture(all);
      await toggle(buttons("Fixtures", without), false);
      await palette("Red");
      await expectHeld("red", "299 lamps are red again", {}, { [without]: "full" });
      await record.click();
      await expect(programmer.getByRole("alert")).toHaveCount(0);
      await useLayout(page, "Show");
      const button = buttonOf(page, "Cue stack 1");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expectHeld("red", "Cue stack 1 plays the cue", {}, { [without]: "full" });
      await toggle(button, false);
      await expectHeld("rest", "Cue stack 1 stops");
      await toggle(button, true);
      await expectHeld("red", "Cue stack 1 starts again", {}, { [without]: "full" });
    },
  },
  // The channel of the intensity is also a strobe. A strobe is no part of the band that dims: it stays as set until its level is 0, and it jumps.
  Strobe: {
    does: "set the strobe on the channel that also dims: the Grand Master at 50%, a Fade in and the fader of its cue stack at 50% keep its value, and the Grand Master at 0% and Blackout make it dark. Beam has a fader for it, and none for a laser",
    walk: async ({ rig, page, programmer, buttons, advance, expectHeld, inOneFrame }) => {
      await useLayout(page, "Programmer");
      const own = Object.fromEntries(rig.strobes!.map(({ fixture, channel, value }) => [fixture, { [channel]: value }]));
      for (const { fixture, channel, value } of rig.strobes!) {
        await selectFixture(buttons("Fixtures", fixture));
        await setChannels(page, String(channel), value);
      }
      await expectHeld("rest", "the strobes run", own);

      await useLayout(page, "Show");
      const master = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
      const faderAt = async (fader: Locator, key: "Home" | "End", to: number) => {
        await fader.press(key);
        await expect(fader).toHaveAttribute("aria-valuenow", key === "Home" ? "0" : "100");
        for (let at = 90; key === "End" && at >= to; at -= 10) {
          await fader.press("PageDown");
          await expect(fader).toHaveAttribute("aria-valuenow", String(at));
        }
      };
      await faderAt(master, "End", 50);
      await expectHeld("rest", "the strobes at the Grand Master 50%", own);
      await faderAt(master, "Home", 0);
      await expectHeld("rest", "the strobes at the Grand Master 0%");
      await faderAt(master, "End", 100);
      await expectHeld("rest", "the strobes at the Grand Master 100% again", own);
      await pressBlackout(page, true);
      await expectHeld("rest", "the strobes in Blackout");
      await pressBlackout(page, false);
      await expectHeld("rest", "the strobes after Blackout", own);

      await useLayout(page, "Programmer");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await useLayout(page, "Show");
      const button = buttonOf(page, "Cue stack 1");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expectHeld("rest", "Cue stack 1 plays the strobes", own);
      await toggle(button, false);
      await expectHeld("rest", "Cue stack 1 stops");
      await inOptions(page, 1, async (options) => {
        const fadeIn = options.getByLabel("Fade in", { exact: true });
        await fadeIn.fill(FADE_IN);
        await fadeIn.press("Enter");
        await expect(fadeIn).toHaveValue(FADE_IN);
      });
      await inOneFrame(async () => {
        await toggle(button, true);
        await advance(FADE_MS);
      }, "the strobes jump in a Fade in");
      await expectHeld("rest", "the strobes after the Fade in", own);
      await inOptions(page, 1, async (options) => options.getByRole("radiogroup", { name: "Playback", exact: true }).getByRole("radio", { name: "Fader", exact: true }).click());
      const fader = page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("slider", { name: "Cue stack 1", exact: true });
      await faderAt(fader, "End", 50);
      await expectHeld("rest", "the strobes with the fader of Cue stack 1 at 50%", own);

      await useLayout(page, "Programmer");
      await showAttribute(page, "Beam");
      if (rig.laser !== undefined) {
        await selectFixture(buttons("Fixtures", rig.laser));
        await expect.soft(programmer.getByText("This fixture has no zoom, no strobe, no speed and no gobo", { exact: true }), "Beam of a laser").toBeVisible();
        await expect.soft(programmer.getByRole("slider"), "the faders in Beam of a laser").toHaveCount(0);
        await buttons("Fixtures", rig.laser).click();
      }
      for (const { fixture, of, fader } of rig.strobes!) {
        await selectFixture(buttons("Fixtures", fixture));
        await expect.soft(programmer.getByRole("group", { name: of, exact: true }).getByRole("slider", { name: fader, exact: true }), `the strobe of ${fixture} in Beam`).toHaveCount(1);
        await buttons("Fixtures", fixture).click();
      }
    },
  },
  // Each group has 2 fixtures side by side. The picture has their columns after one another, and the rows of the fixture. The dimmer of a fixture has no cell.
  Picture: {
    does: "a script draws on 2 fixtures of each type: each pixel has the cell at its column and row, at the output and in the FX preview",
    walk: async ({ rig, page, engine, programmer, buttons, advance, expectHeld }) => {
      await setTempo(page);
      await useLayout(page, "Programmer");
      for (const group of Object.keys(rig.groups)) {
        await selectFixture(buttons("Groups", group));
        await faderTo(programmer, "Intensity", 100);
      }
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await useLayout(page, "Show");
      const button = buttonOf(page, "Cue stack 1");
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await toggle(button, false);
      for (const [at, group] of Object.keys(rig.groups).entries()) await addFxOf(engine, group, { look: 1, cue: 1, at: at + 1 }, { Script: "steps.js" });
      await expectHeld("rest", "Cue stack 1 does not run");

      const picture = (step: number) =>
        Object.fromEntries(
          Object.values(rig.groups).flatMap((members) =>
            members.map((name, at) => {
              const chart = chartOf(rig, name);
              return [name, painted(chart, at * chart.grid!.columns, (chart.grid!.white ? stepsRgbw : steps)(step))];
            }),
          ),
        );
      await toggle(button, true);
      for (const step of [0, 1]) {
        await expectHeld("full", `step ${step} of the script`, picture(step));
        await advance(BEAT_MS - NEXT_FRAMES_MS);
      }
      await inOptions(page, 1, async (options) => {
        await options.getByRole("button", { name: /^FX\b/ }).click();
        const fx = options.getByRole("region", { name: "FX of Cue 1", exact: true });
        for (const [at, members] of Object.values(rig.groups).entries()) {
          const { columns, rows } = chartOf(rig, members[0]).grid!;
          const preview = fx.getByRole("group", { name: `FX ${at + 1}`, exact: true }).getByRole("img", { name: "FX preview", exact: true });
          await expect(preview, `the columns of the picture of ${members}`).toHaveJSProperty("width", members.length * columns);
          await expect(preview, `the rows of the picture of ${members}`).toHaveJSProperty("height", rows);
        }
      });
    },
  },
};

for (const [name, rig] of Object.entries(WALKS)) {
  onRig.describe(`the rig ${name}`, () => {
    onRig.use({ walk: name });
    for (const part of rig.parts) onRig(`${part} on the rig ${name}: ${PARTS[part].does}`, { tag: ["@RIG-VARIETY"] }, ({ desk }) => PARTS[part].walk(desk));
  });
}

/** The numbers of the fixtures of the desk, by name. */
const numbersOf = async (engine: string) => Object.fromEntries((await query(engine)).patch.map(({ name, fixture }) => [name, fixture]));
const selects = (fixture: number): Request => ({ Select: { press: { Fixture: { fixture } } } });
const selectsGroup = (group: string): Request => ({ Select: { press: { Group: { group } } } });
/** The Refusal `reason` as an answer. */
const refused = (reason: string) => ({ Refused: { reason } });

// VISUALIZER-ROOM: 300 red lamps hang in a zigzag grid of 20 columns, 1 m apart. Undo takes all of them back in 1 step. Then the operator moves 1 lamp out of the grid, and its old place is empty.
// The group of 4 lamps has a grid of 2 by 3 cells with 2 free cells. As group gives the lamps the cells of that grid, and the 2 free cells are empty in the 3D picture. No act changes a channel.
onRig.describe("the places of 300 lamps", () => {
  onRig.use({ walk: "ceiling" });
  onRig("select all lamps, make a zigzag grid and hang it: 1 Undo takes the 300 places back. Take 1 lamp out, and give 4 lamps the grid of their group with free cells: no channel changes", { tag: ["@RIG-VARIETY", "@VIEW-3D"] }, async ({ desk: { rig, page, engine, selectAll, palette, expectHeld } }) => {
    type Place = { fixture: number; at: [number, number, number]; turn: [number, number, number]; own: boolean };
    const roomNow = async () => (await query(engine)).room;
    const view = page.getByRole("region", { name: "Visualizer", exact: true });
    const canvas = canvasOf3D(view);
    const press = async (message: Request) => expect(await request(engine, message)).toBe("Accepted");
    const command = (command: Extract<Request, { Send: unknown }>["Send"]["command"]) => press({ Send: { command } });
    const act = (name: string) => pressIn(view, name);

    await selectAll();
    await palette("Red");
    await expectHeld("red");
    const numbers = await numbersOf(engine);
    const lamps = namesOf(rig).map((name) => numbers[name]);
    const start = await roomNow();
    expect(start.places).toHaveLength(300);
    await useLayout(page, "Stage");
    await expect(canvas).toBeVisible();
    await editRoom(view);
    await checkLayout(page, "Edit room");
    await typeIn(view, "Columns", "20", "20");
    await typeIn(view, "Across", "1", "1.00 m");
    await typeIn(view, "Down", "100 cm", "1.00 m");
    await act("Zigzag");
    await expect(roomButtonOf(view, "Zigzag")).toHaveAttribute("aria-pressed", "true");

    /** The place of the lamp `at` in the zigzag grid, from 0. Row 1 is at the back, and the grid is around the middle of the room. */
    const inGrid = (at: number): [number, number] => {
      const [row, column] = [Math.floor(at / 20), at % 20];
      return [-9500 + 1000 * (row % 2 === 0 ? column : 19 - column), -7000 + 1000 * row];
    };
    const byNumber = (places: Place[]) => places.sort((one, other) => one.fixture - other.fixture);
    const gridWith = (y: number, turn: Place["turn"]) => ({ ...start, places: byNumber(lamps.map((fixture, at) => ({ fixture, at: [inGrid(at)[0], y, inGrid(at)[1]], turn, own: true }))) });
    await act("Grid");
    await expect(roomFieldOf(view, "Angle X"), "the lamps keep their angle").toHaveValue("30°");
    await settled(page);
    expect(await roomNow(), "300 lamps in the grid").toEqual(gridWith(0, [300, 0, 0]));
    expect(inGrid(20), "Low 21 is behind the last lamp of the first row").toEqual([inGrid(19)[0], inGrid(19)[1] + 1000]);
    await expectHeld("red", "the grid");
    await pressUndo(page);
    expect(await roomNow(), "1 Undo takes 300 places back").toEqual(start);
    await act("Grid");
    await act("Hang");
    await expect(roomFieldOf(view, "Y")).toHaveValue("4.00 m");
    const hangs = gridWith(4000, [0, 0, 1800]);
    expect(await roomNow(), "300 lamps hang").toEqual(hangs);

    // 1 lamp goes to the front right corner, alone in row 16. Its old place is empty.
    const [one, two, three, four] = lamps;
    await press(selects(one));
    await expect(roomFieldOf(view, "X")).toHaveValue("-9.50 m");
    await canvas.focus();
    await pressKeys(page, "M X 19m Enter");
    await pressKeys(page, "M Z 15m Enter");
    const missing = { ...hangs, places: hangs.places.map((each) => (each.fixture === one ? { ...each, at: [9500, 4000, 8000] } : each)) };
    expect(await roomNow(), "a grid with a missing head").toEqual(missing);

    // With no selected group there is no grid of a group.
    await act("As group");
    await expect(view.getByRole("alert")).toBeVisible();
    expect(await roomNow(), "As group with no group").toEqual(missing);

    // The cells of the 4 lamps: 1/1, 2/1, 1/2 and 2/3.
    const member = (fixture: number) => ({ Fixture: { fixture } });
    const name = "Corner";
    await command({ SetGroup: { name, members: [one, two, three, four].map(member) } });
    await command({ SetGroupGrid: { name, columns: null, rows: 3 } });
    await command({ MoveInGroup: { name, member: member(three), cell: [1, 2] } });
    await command({ MoveInGroup: { name, member: member(four), cell: [2, 3] } });
    await command({ SetGroupGrid: { name, columns: 2, rows: null } });
    await press(selectsGroup(name));
    await act("As group");
    const cells = new Map([[one, [0, -500]], [two, [1000, -500]], [three, [0, 500]], [four, [1000, 1500]]]);
    const places = missing.places.map((each) => ({ ...each, at: cells.has(each.fixture) ? [cells.get(each.fixture)![0], 4000, cells.get(each.fixture)![1]] : each.at }));
    await settled(page);
    expect((await roomNow()).places, "each lamp has its cell around the middle of the 4 lamps").toEqual(places);

    // From above, the edges of the 4 selected lamps are in their cells, and a press on a free cell finds no lamp.
    await act("Top");
    await act("Frame");
    const edge = await edgeOf(canvas, () => press(selectsGroup(name)));
    const cellOf = ([x, y]: [number, number]) => `${Math.min(2, 1 + Math.floor((2 * (x - edge.left)) / edge.wide))}/${Math.min(3, 1 + Math.floor((3 * (y - edge.top)) / edge.high))}`;
    expect([...new Set(edge.points.map(cellOf))].sort(), "the cells with a lamp").toEqual(["1/1", "1/2", "2/1", "2/3"]);
    const lampAt = (cell: string) => {
      const own = edge.points.filter((point) => cellOf(point) === cell);
      const middle = (axis: 0 | 1) => (Math.min(...own.map((point) => point[axis])) + Math.max(...own.map((point) => point[axis]))) / 2;
      return [middle(0), middle(1)];
    };
    const selected = async () => (await query(engine)).programmer.fixtures;
    const [column1, row2] = lampAt("1/2");
    const [column2, row3] = lampAt("2/3");
    await page.mouse.click(column2, row2);
    await page.mouse.click(column1, row3);
    await settled(page);
    expect([...(await selected())].sort(), "a press on a free cell").toEqual([one, two, three, four].sort());
    await page.mouse.click(column2, row3);
    await settled(page);
    expect([...(await selected())].sort(), "a press on the lamp in the cell 2/3 takes it out of the selection").toEqual([one, two, three].sort());
    await expectHeld("red", "each place of the 300 lamps");
  });
});

onRig.describe("the programmer with a mixed selection", () => {
  // What a move of the fader Red gives, for each state of the selected lights. The pars mix red, green and blue at 1, 2 and 3, and the UV cannon has no colour.
  // The Bar has 4 heads with red, green and blue at 5, 13, 21 and 29, and its own light has only the strobe and the dimmer. After a move the fader shows the new red, on the screen and on the controller.
  onRig("a move of the fader Red gives each selected light its own green and blue with the new red in 1 frame, also when the first light has no colour, and the fader then shows this red on the screen and on the controller. With no light that has a colour, the move is stale", { tag: ["@RIG-VARIETY"] }, async ({ desk: { page, programmer, engine, expectHeld, inOneFrame }, midi }) => {
    const numbers = await numbersOf(engine);
    const bar = (await query(engine)).patch.find(({ name }) => name === "Bar")!;
    /** The light of the head `n` of the Bar: the heads are its last lights. */
    const head = (n: number) => ({ Light: { light: bar.first + bar.lights - 5 + n } });
    const par = (name: string) => ({ Fixture: { fixture: numbers[name] } });
    await useLayout(page, "Programmer");
    const red = programmer.getByRole("slider", { name: "Red", exact: true });
    const [green, blue] = [{ red: 0, green: 65535, blue: 0 }, { red: 0, green: 0, blue: 65535 }];
    const rows: Array<{ why: string; select: string[]; holds?: Array<[ReturnType<typeof par> | ReturnType<typeof head>, typeof green]>; gives: Record<string, Bytes>; answer?: unknown }> = [
      { why: "2 pars hold no value", select: ["Par 1", "Par 2"], gives: { "Par 1": { 1: 255 }, "Par 2": { 1: 255 } } },
      { why: "2 pars hold green", select: ["Par 1", "Par 2"], holds: [[par("Par 1"), green], [par("Par 2"), green]], gives: { "Par 1": { 1: 255, 2: 255 }, "Par 2": { 1: 255, 2: 255 } } },
      { why: "a par holds green and a par holds blue", select: ["Par 1", "Par 2"], holds: [[par("Par 1"), green], [par("Par 2"), blue]], gives: { "Par 1": { 1: 255, 2: 255 }, "Par 2": { 1: 255, 3: 255 } } },
      { why: "only the second par holds a value", select: ["Par 1", "Par 2"], holds: [[par("Par 2"), blue]], gives: { "Par 1": { 1: 255 }, "Par 2": { 1: 255, 3: 255 } } },
      { why: "the first light has no colour", select: ["UV", "Par 1", "Par 2"], holds: [[par("Par 1"), green], [par("Par 2"), blue]], gives: { "Par 1": { 1: 255, 2: 255 }, "Par 2": { 1: 255, 3: 255 } } },
      { why: "the heads of the Bar hold different colours", select: ["Bar"], holds: [[head(1), green], [head(2), blue]], gives: { Bar: { 5: 255, 6: 255, 13: 255, 15: 255, 21: 255, 29: 255 } } },
      { why: "no light has a colour", select: ["UV"], gives: {}, answer: refused("Stale") },
    ];
    expect(await request(engine, { Select: { press: { Attribute: { attribute: "Colour" } } } })).toBe("Accepted");
    for (const { why, select, holds = [], gives, answer = "Accepted" } of rows) {
      for (const [target, colour] of holds) await send(engine, { SetColour: { target, ...colour } });
      for (const name of select) expect(await request(engine, selects(numbers[name])), `the press on ${name}`).toBe("Accepted");
      await inOneFrame(async () => {
        const reply = await request(engine, { Program: { act: { Move: { fader: "Red", to: 65535 } } } });
        if (answer === "Accepted") expect.soft(reply, why).not.toHaveProperty("Refused");
        else expect.soft(reply, why).toEqual(answer);
      }, why);
      await expectHeld("rest", why, gives);
      if (answer === "Accepted") await expect.soft(red, `the fader Red: ${why}`).toHaveAttribute("aria-valuenow", "100");
      if (select.includes("Bar")) {
        // The fader 1 of the controller is at 0%, and the value is at 100%: the guide shows the value at the top pad.
        const controller = await midi.plug();
        controller.move(1, 0);
        await afterEmitted(controller.leds, "led", () => controller.lit()[padAt(1, 1)], `the guide of the fader 1: ${why}`).toBe(`${WHITE} at 100%`);
      }
      expect(await send(engine, { Release: { target: null, fade: 0 } })).toBe("Accepted");
      // A stale move is no value, so the selection stays: the presses take it away.
      const { programmer } = await query(engine);
      for (const fixture of programmer.applied ? [] : programmer.fixtures) await request(engine, selects(fixture));
    }
  });

  // The table of the selection: each press, value and edit, and what is selected after it. A selection with no fixture never has a value.
  onRig("each press on a fixture and a group, each value, each edit of the patch and Record give the selection of the table, and a refused act changes nothing", { tag: ["@RIG-VARIETY"] }, async ({ desk: { engine } }) => {
    const numbers = await numbersOf(engine);
    const [one, two, three] = ["Par 1", "Par 2", "Par 3"].map((name) => numbers[name]);
    for (const [name, members] of [["Pair", [one, two]], ["Other", [three]]] as const) expect(await send(engine, { SetGroup: { name, members: members.map((fixture) => ({ Fixture: { fixture } })) } })).toBe("Accepted");
    const value: Request = { Program: { act: { Set: { Intensity: 65535 } } } };
    const gone: Request = { Program: { act: { Apply: { kind: "Colour", name: "Gone", fade: 0 } } } };
    const edit = (command: Extract<Request, { Send: unknown }>["Send"]["command"]): Request => ({ Send: { command } });
    const rows: Array<[why: string, event: Request, fixtures: number[], group: string | null, applied: boolean, refuses?: true]> = [
      ["Nothing: a value is refused", value, [], null, false, true],
      ["Nothing: a fixture", selects(one), [one], null, false],
      ["Fixtures: one more", selects(two), [one, two], null, false],
      ["Fixtures: a refused act", gone, [one, two], null, false, true],
      ["Fixtures: a second press", selects(one), [two], null, false],
      ["Fixtures: the last one", selects(two), [], null, false],
      ["Nothing: a group", selectsGroup("Pair"), [one, two], "Pair", false],
      ["Group: its own button", selectsGroup("Pair"), [], null, false],
      ["Nothing: a fixture again", selects(three), [three], null, false],
      ["Fixtures: a group", selectsGroup("Pair"), [one, two], "Pair", false],
      ["Group: a fixture of it", selects(one), [two], null, false],
      ["Fixtures: the group again", selectsGroup("Pair"), [one, two], "Pair", false],
      ["Group: another fixture", selects(three), [one, two, three], null, false],
      ["Fixtures: another group", selectsGroup("Other"), [three], "Other", false],
      ["Group: another group", selectsGroup("Pair"), [one, two], "Pair", false],
      ["Group: a value", value, [one, two], "Pair", true],
      ["Group, applied: a value", value, [one, two], "Pair", true],
      ["Group, applied: a refused act", gone, [one, two], "Pair", true, true],
      ["Group, applied: another attribute", { Select: { press: { Attribute: { attribute: "Colour" } } } }, [one, two], "Pair", true],
      ["Group, applied: another group", selectsGroup("Other"), [three], "Other", false],
      ["Group: a value for Other", value, [three], "Other", true],
      ["Group, applied: its own button", selectsGroup("Other"), [], null, false],
      ["Nothing: Pair", selectsGroup("Pair"), [one, two], "Pair", false],
      ["Group: a value for Pair", value, [one, two], "Pair", true],
      ["Group, applied: a fixture", selects(two), [two], null, false],
      ["Fixtures: one more again", selects(one), [two, one], null, false],
      ["Fixtures: a value", value, [two, one], null, true],
      ["Fixtures, applied: a value", value, [two, one], null, true],
      ["Fixtures, applied: a group", selectsGroup("Pair"), [one, two], "Pair", false],
      ["Group: a value before the edits", value, [one, two], "Pair", true],
      ["Group, applied: a member is gone", edit({ Unpatch: { fixture: two } }), [one], "Pair", true],
      ["Group, applied: the group is gone", edit({ RemoveGroup: { name: "Pair" } }), [one], null, true],
      ["Fixtures, applied: a fixture starts a new selection", selects(three), [three], null, false],
      ["Fixtures: one more before the edits", selects(one), [three, one], null, false],
      ["Fixtures: a value before the edits", value, [three, one], null, true],
      ["Fixtures, applied: a fixture is gone", edit({ Unpatch: { fixture: three } }), [one], null, true],
      ["Fixtures, applied: the last fixture is gone", edit({ Unpatch: { fixture: one } }), [], null, false],
      ["Nothing: the UV cannon", selects(numbers.UV), [numbers.UV], null, false],
      ["Fixtures: a value for the UV cannon", value, [numbers.UV], null, true],
      ["Fixtures, applied: Record", edit("Record"), [], null, false],
    ];
    for (const [why, event, fixtures, group, applied, refuses = false] of rows) {
      const reply = await request(engine, event);
      expect(typeof reply === "object" && "Refused" in reply, `${why}: ${JSON.stringify(reply).slice(0, 200)}`).toBe(refuses);
      const { programmer } = await query(engine);
      expect.soft({ fixtures: programmer.fixtures, group: programmer.group, applied: programmer.applied }, why).toEqual({ fixtures, group, applied });
    }
  });
});
