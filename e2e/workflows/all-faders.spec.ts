import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { query, send, sent } from "../api";
import { expectFade, timeOf, type Recording } from "../checks";
import { addFxOf } from "../cue-stacks";
import { betweenShare, canvasOf3D, drawnAs, farPlaces, litOn, pressIn, type Lit } from "../draws-3d";
import { expect } from "../engine";
import { againOf, averagesOf, barControls, barOf, boxOf, checkLayout, expectHeldFaders, expectHeldMark, pressUndo, programmerOf, selectFixture, setChannels, showAttribute, showFader, undoOf, undoValues, useLayout } from "../layout";
import { type Desk, NEXT_FRAMES_MS, onRig } from "../on-rig";
import { doctorIn, press as pressButton, pressBlackout } from "../person";
import { namesOf, type Bytes } from "../rigs";
import { setTempo } from "../script-steps";
import { afterFile, fitted, settled } from "../settled";
import { expectMasters, expectSources, HOME_BELOW, pressChannel, REASON, starting } from "../why";

// ALL-FADERS: the operator has a fader for each LED of a fixture. The rig is `rental`: Flat 1 at 1/110 and Flat 2 at 1/115 are Cameo FLAT PRO 7 with red, green, blue, white and amber, and no dimmer.
// Each value is by hand: White on red, green and blue goes to the white LED, the amber LED has its own fader, and the Intensity scales each LED. No value comes from the engine.

/** The bytes of a Flat: red, green, blue, white and amber. */
type Flat = [number, number, number, number, number];
const WHITE: Flat = [0, 0, 0, 255, 0];
const WARM: Flat = [0, 0, 0, 255, 128];
const RED: Flat = [255, 0, 0, 0, 0];
const DARK: Flat = [0, 0, 0, 0, 0];
const FLATS = ["Flat 1", "Flat 2"];
const PALETTE = "Warm front";
const FADE_S = 4;
const FADE_MS = 1000 * FADE_S;
/** The pictures for the review by eye (gitignored). */
const PROOF = "harness/out/all-faders-proof";

/** Flat 1 and Flat 2 have these bytes, and each other fixture is at rest. */
const shows = ({ expectHeld }: Desk, flat: Flat, why: string, second = flat) =>
  expectHeld("rest", why, Object.fromEntries([flat, second].map((bytes, at) => [FLATS[at], Object.fromEntries(bytes.map((value, channel) => [channel + 1, value]))])));

/** The bytes of Flat 1 and Flat 2 at the output, when other fixtures give light too. */
async function flats(engine: string): Promise<Flat[]> {
  const { bytes } = await sent(engine, 1);
  return [109, 114].map((from) => [...bytes.slice(from, from + 5)] as Flat);
}

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10, then the arrow in steps of 1. Each step waits for the value that the engine gives. */
async function faderTo(programmer: Locator, name: string, to: number) {
  await showFader(programmer.page(), name);
  const fader = programmer.getByRole("slider", { name, exact: true });
  await expect(fader, `the programmer has the fader ${name}`).toHaveCount(1);
  let at = Number(await fader.getAttribute("aria-valuemax"));
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  while (at > to) {
    const step = at - to >= 10 ? 10 : 1;
    await fader.press(step === 10 ? "PageDown" : "ArrowDown");
    at -= step;
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** Selects only `names`, fixtures or 1 group. */
async function selectOnly({ rig, page, programmer, buttons }: Desk, names: string[]) {
  await useLayout(page, "Programmer");
  // A press on a selected fixture takes it out of the selection, or starts a new selection with it after a value.
  const selected = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { pressed: true });
  while ((await selected.count()) > 0) {
    await selected.first().click();
    await settled(page);
  }
  for (const [at, name] of names.entries()) {
    if (name in rig.groups) await selectFixture(buttons("Groups", name));
    else {
      await selectFixture(buttons("Fixtures", name));
      for (const other of namesOf(rig)) await expect(buttons("Fixtures", other)).toHaveAttribute("aria-pressed", String(names.slice(0, at + 1).includes(other)));
    }
  }
}

/** The fader `name` of the programmer with its number and its lines. */
const faderBox = (programmer: Locator, name: string) => programmer.locator(".k-fader").filter({ has: programmer.page().getByRole("slider", { name, exact: true }) });
/** The number above the fader `name`. */
const shownOf = (programmer: Locator, name: string) => faderBox(programmer, name).locator(".k-fader-value");

/** A press on the pink number of the fader `name`. */
async function pressNumber(programmer: Locator, name: string) {
  await showFader(programmer.page(), name);
  const number = programmer.getByRole("button", { name: `Release ${name}`, exact: true });
  await expect(number, `the pink number of ${name} is a button`).toHaveCount(1);
  await number.click();
}

/** Selects both Flats: Intensity 100%, the palette White, Amber 50%. */
async function warm(desk: Desk) {
  await selectOnly(desk, FLATS);
  await faderTo(desk.programmer, "Intensity", 100);
  await desk.palette("White");
  await shows(desk, WHITE, "the palette White");
  await faderTo(desk.programmer, "Amber", 50);
  await shows(desk, WARM, "White and Amber 50%");
}

/** Stores the colour of the selected fixtures as the palette `name`. `replaces`: the desk has it already. */
async function storePalette({ page, programmer }: Desk, name: string, replaces = false) {
  await showAttribute(page, "Palettes");
  const field = programmer.getByLabel("Palette name", { exact: true });
  await field.fill(name);
  await programmer.getByRole("button", { name: replaces ? new RegExp(`^Replace ${name}`) : "Store colour palette" }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expect(field).toHaveValue("");
  await expect(paletteOf(programmer, name)).toHaveCount(1);
}

const paletteOf = (programmer: Locator, name: string) => programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name, exact: true });

/** Types `seconds` in the field Fade of the programmer. */
async function fadeOf({ page, programmer }: Desk, seconds: number) {
  await useLayout(page, "Programmer");
  const fade = programmer.getByLabel("Fade", { exact: true });
  await fade.fill(String(seconds));
  await fade.press("Enter");
  await expect(fade).toHaveValue(String(seconds));
}

const release = async (page: Page) => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();

/** Presses Record: the output has no change, and `Cue stack ${id}` plays. */
async function record({ page, programmer, inOneFrame }: Desk, id: number) {
  await useLayout(page, "Programmer");
  await inOneFrame(() => programmer.getByRole("button", { name: "Record", exact: true }).click(), "Record keeps the light", 0);
  await useLayout(page, "Show");
  await expect(stackOf(page, id)).toHaveAttribute("aria-pressed", "true");
}

/** The button of a cue stack on the grid of Execute. */
const stackOf = (page: Page, id: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^Cue stack ${id}\\b`) });

/** Presses the button of a cue stack: it starts, or it stops. */
async function press(page: Page, id: number, on: boolean) {
  await useLayout(page, "Show");
  await stackOf(page, id).click();
  await expect(stackOf(page, id)).toHaveAttribute("aria-pressed", String(on));
}

/** The number of each fixture, by name. */
const numbersOf = async (engine: string) => Object.fromEntries((await query(engine)).patch.map(({ name, fixture }) => [name, fixture]));

/** A picture of the desk for the review by eye. The desk has no fault of its layout. */
async function picture(page: Page, name: string) {
  mkdirSync(PROOF, { recursive: true });
  await checkLayout(page, name);
  await page.screenshot({ path: `${PROOF}/${name}.png`, animations: "disabled" });
}

/** The palette White, which `warm` presses. */
async function storeWhite({ desk }: { desk: Desk }) {
  expect(await send(desk.engine, { SetColourPalette: { name: "White", red: 65535, green: 65535, blue: 65535 } })).toBe("Accepted");
}

onRig.describe("each attribute of a fixture has a fader", () => {
  onRig.use({ walk: "rental" });
  onRig.beforeEach(storeWhite);

  onRig(
    "the fader Amber gives the amber LED of 2 FLAT PRO 7 its value, the Intensity and Blackout scale it, a palette and a cue keep it, a new colour sets it to 0 in the Fade, a Release with the Fade 0 ends the fade of the Release before it, and the show file keeps it",
    { tag: ["@ALL-FADERS"] },
    async ({ desk, show, reopen, recording, clock, check }, testInfo) => {
      onRig.slow();
      const { page, programmer, engine, advance, palette, expectHeld } = desk;
      await expectHeld("rest");
      await warm(desk);
      await expectHeldFaders(page, { Amber: true }, "after a move of Amber");
      await faderTo(programmer, "Intensity", 50);
      await shows(desk, [0, 0, 0, 128, 64], "Intensity 50%");
      await faderTo(programmer, "Intensity", 100);
      await shows(desk, WARM, "Intensity 100% again");

      // A new colour lets go of the amber. The palette gives it back.
      await storePalette(desk, PALETTE);
      await palette("Red");
      await shows(desk, RED, "the palette Red");
      await expectHeldFaders(page, { Red: true, Amber: false }, "after the palette Red");
      await expect(programmer.getByRole("slider", { name: "Amber", exact: true })).toHaveAttribute("aria-valuenow", "0");
      await palette(PALETTE);
      await shows(desk, WARM, "the palette Warm front");
      await expectHeldFaders(page, { Amber: true }, "after the palette Warm front");
      await record(desk, 1);
      await shows(desk, WARM, "Cue stack 1");

      // The Fade takes the amber to 0 in a straight line.
      await selectOnly(desk, FLATS);
      await fadeOf(desk, FADE_S);
      await showAttribute(page, "Palettes");
      await recording.mark();
      const from = await clock.now();
      await paletteOf(programmer, "Red").click();
      await advance(FADE_MS + 10 * NEXT_FRAMES_MS);
      const seen: Recording = recording.read();
      for (const fixture of FLATS)
        for (const [channel, start, end] of [["Red", 0, 255], ["White", 255, 0], ["Amber", 128, 0]] as const)
          check(expectFade(seen, { fixture, channel, from, to: from + FADE_MS, start, end, tolerance: { frames: 1, value: 1 } }));
      await shows(desk, RED, "the end of the Fade");

      // The Release fades back to the cue. 1 s later, the Release with the Fade 0 ends this fade at once.
      await release(page);
      await advance(1000);
      const [[, , , , amber]] = await flats(engine);
      expect(amber, "the amber is in the fade of the Release").toBeGreaterThan(0);
      expect(amber, "the amber is in the fade of the Release").toBeLessThan(64);
      await fadeOf(desk, 0);
      await release(page);
      await shows(desk, WARM, "a Release with the Fade 0 in the fade of a Release");

      await pressBlackout(page, true);
      await advance(NEXT_FRAMES_MS);
      expect(await flats(engine), "Blackout").toEqual([DARK, DARK]);
      await pressBlackout(page, false);
      await shows(desk, WARM, "Blackout off");

      // The engine starts again with the show file.
      await afterFile(show, () => readFileSync(show, "utf8")).toContain("Cue stack 1");
      const saved = testInfo.outputPath("saved.bossylights");
      copyFileSync(show, saved);
      const again = await reopen(saved);
      await page.goto(`/?engine=ws://${again.engine}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      await again.clock.advance(NEXT_FRAMES_MS);
      if ((await stackOf(page, 1).getAttribute("aria-pressed")) === "true") await press(page, 1, false);
      await again.clock.advance(NEXT_FRAMES_MS);
      expect(await flats(again.engine), "the cue stack does not play").toEqual([DARK, DARK]);
      await press(page, 1, true);
      await again.clock.advance(NEXT_FRAMES_MS);
      expect(await flats(again.engine), "Go after the start of the engine").toEqual([WARM, WARM]);
      await useLayout(page, "Programmer");
      await selectFixture(programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Flat 1", exact: true }));
      await showFader(page, "Amber");
      await expect(programmerOf(page).getByRole("slider", { name: "Amber", exact: true }), "the fader shows the value of the cue").toHaveAttribute("aria-valuenow", "50");
    },
  );

  onRig(
    "Undo of Record gives back each value that it took, a fader of the colour keeps the amber, a cue refers to a palette only while the programmer holds each part of it, Update with a new colour takes the amber out of the cue, and Update keeps the Cold white of a lamp with only whites that holds a colour",
    { tag: ["@ALL-FADERS"] },
    async ({ desk }) => {
      onRig.slow();
      const { page, programmer, engine, advance, inOneFrame, palette } = desk;
      // Channels gives the white LED and the amber LED 10. After Record, the fader Amber sets its channel. Undo takes this value back, and then Record.
      await selectOnly(desk, FLATS);
      await faderTo(programmer, "Intensity", 100);
      await palette("White");
      await setChannels(page, "4 to 5", 10);
      await shows(desk, [0, 0, 0, 10, 10], "Channels 4 to 5 at 10");
      await record(desk, 1);
      await selectOnly(desk, FLATS);
      await faderTo(programmer, "Amber", 50);
      await shows(desk, [0, 0, 0, 10, 128], "Amber 50% over the cue with the channels");
      await undoValues(page);
      await shows(desk, [0, 0, 0, 10, 10], "Undo of the Amber");
      await pressUndo(page);
      await expect(undoOf(page)).toHaveCount(1);
      await shows(desk, [0, 0, 0, 10, 10], "Undo of Record: channels 4 to 5 from before");
      await release(page);
      await shows(desk, DARK, "Release");

      await warm(desk);
      await storePalette(desk, PALETTE);
      await record(desk, 1);
      await selectOnly(desk, FLATS);
      await faderTo(programmer, "Intensity", 50);
      await shows(desk, [0, 0, 0, 128, 64], "a new Intensity over the cue");
      await undoValues(page);
      await shows(desk, WARM, "Undo of the Intensity");
      await pressUndo(page);
      await expect(undoOf(page)).toHaveCount(1);
      await shows(desk, WARM, "Undo of Record: the values from before");
      await expectHeldFaders(page, { Intensity: true, Red: true, Amber: true }, "after Undo of Record");
      await faderTo(programmer, "Intensity", 100);
      await shows(desk, WARM, "the Intensity 100% after Undo");

      // 1 fader changes 1 part of the colour. The amber stays.
      await palette("White");
      await faderTo(programmer, "Amber", 50);
      await showFader(page, "Green");
      const green = programmer.getByRole("slider", { name: "Green", exact: true });
      await green.press("Home");
      await expect(green).toHaveAttribute("aria-valuenow", "0");
      await shows(desk, [255, 0, 255, 0, 128], "Green 0% over White and Amber 50%");

      // The amber of the palette goes: the cue has the colour, and no reference that brings the amber back.
      await palette(PALETTE);
      await shows(desk, WARM, "the palette Warm front");
      await pressNumber(programmer, "Amber");
      await shows(desk, WHITE, "a release of only Amber");
      await expectHeldFaders(page, { Red: true, Amber: false }, "after a release of only Amber");
      await record(desk, 1);
      await shows(desk, WHITE, "the cue with the colour of the palette and no amber");
      await press(page, 1, false);

      // Update: the new colour goes into the cue, and the amber below it goes out.
      await selectOnly(desk, FLATS);
      await faderTo(programmer, "Intensity", 100);
      await palette(PALETTE);
      await shows(desk, WARM, "Warm front before Record");
      await record(desk, 2);
      await selectOnly(desk, FLATS);
      await palette("Red");
      await shows(desk, RED, "the palette Red over the cue");
      await useLayout(page, "Programmer");
      await programmer.getByRole("button", { name: "Update", exact: true }).click();
      const list = programmer.getByRole("region", { name: "Update", exact: true });
      await list.getByRole("radiogroup", { name: PALETTE, exact: true }).getByRole("radio", { name: "Only this cue", exact: true }).click();
      await inOneFrame(async () => {
        await list.getByRole("button", { name: "Confirm", exact: true }).click();
        await expect(list).toHaveCount(0);
      }, "Update keeps the light", 0);
      await expect(programmer.getByRole("alert")).toHaveCount(0);
      await release(page);
      await shows(desk, RED, "the cue after Update");
      await press(page, 2, false);
      await press(page, 2, true);
      await shows(desk, RED, "the cue after Update and Go");
      await press(page, 2, false);

      // A lamp with only white LEDs holds the colour of its group and shows no colour. Update keeps its Cold white.
      const lamp = async () => {
        await advance(NEXT_FRAMES_MS);
        return [...(await sent(engine, 1)).bytes.slice(139, 142)];
      };
      await selectOnly(desk, ["White"]);
      await faderTo(programmer, "Intensity", 100);
      await faderTo(programmer, "Cold white", 50);
      expect(await lamp(), "Cold white 50%").toEqual([128, 255, 255]);
      await record(desk, 3);
      await selectOnly(desk, ["Front"]);
      await palette("Red");
      await selectOnly(desk, ["White"]);
      await faderTo(programmer, "Cold white", 0);
      expect(await lamp(), "Cold white 0% over the cue").toEqual([0, 255, 255]);
      await useLayout(page, "Programmer");
      await programmer.getByRole("button", { name: "Update", exact: true }).click();
      await expect(list.getByRole("listitem").filter({ hasText: "Cue stack 3, Cue 1" }), "Update names the cue of the Cold white").toHaveCount(1);
      await list.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(list).toHaveCount(0);
      await release(page);
      expect(await lamp(), "the cue after Update has the new Cold white").toEqual([0, 255, 255]);
    },
  );

  onRig(
    "a new value of a palette goes to the amber of each fixture that holds the palette, a group with types that have no amber stores and gives back the amber, and the amber in the fade of a Release goes with its fixture",
    { tag: ["@ALL-FADERS"] },
    async ({ desk }) => {
      onRig.slow();
      const { page, programmer, engine, buttons, advance, palette } = desk;
      await warm(desk);
      await storePalette(desk, PALETTE);
      await palette(PALETTE);
      await shows(desk, WARM, "both Flats hold Warm front");
      await selectOnly(desk, ["Flat 2"]);
      await faderTo(programmer, "Amber", 100);
      await shows(desk, WARM, "Amber 100% on Flat 2", [0, 0, 0, 255, 255]);
      await storePalette(desk, PALETTE, true);
      await shows(desk, [0, 0, 0, 255, 255], "Flat 1 holds the palette and shows its new value");

      // The first fixture of Front is the dimmer pack, and the MAC Aura has no amber.
      await selectOnly(desk, ["Aura 1"]);
      await showAttribute(page, "Colour");
      await expect(programmer.getByRole("slider", { name: "Amber", exact: true }), "the MAC Aura has no amber").toHaveCount(0);
      await faderTo(programmer, "Intensity", 100);
      await selectFixture(buttons("Groups", "Front"));
      await faderTo(programmer, "Intensity", 100);
      await palette("White");
      await faderTo(programmer, "Amber", 50);
      await storePalette(desk, "Front warm");
      await palette("Red");
      await advance(NEXT_FRAMES_MS);
      expect(await flats(engine), "the group in Red").toEqual([RED, RED]);
      await palette("Front warm");
      await advance(NEXT_FRAMES_MS);
      expect(await flats(engine), "the group in Front warm").toEqual([WARM, WARM]);

      // The fixture goes in the fade of its Release. The new one at its place starts dark, and the other Flat goes on.
      await fadeOf(desk, FADE_S);
      await release(page);
      await advance(1000);
      const [first, second] = await flats(engine);
      expect(first, "both Flats are in the same fade").toEqual(second);
      expect(first[4], "the amber is in the fade").toBeGreaterThan(64);
      await removeFlat1(page);
      expect(await send(engine, { PatchMany: { name: "New", maker: "Cameo", model: "FLAT PRO 7", mode: "5 Channel RGBWA", at: { universe: 1, address: 110 }, quantity: 1 } })).toEqual({ Patched: { fixture: expect.any(Number) } });
      for (const why of ["at once", "1 s later"]) {
        await advance(why === "at once" ? NEXT_FRAMES_MS : 1000);
        const [new_, other] = await flats(engine);
        expect(new_, `the new fixture ${why}`).toEqual(DARK);
        expect(other[4], `the amber of Flat 2 fades on ${why}`).toBeGreaterThan(0);
      }
    },
  );

  onRig("the fader Amber over a cue with a rainbow FX gives the amber LED its value, and the rainbow goes on in the other LEDs", { tag: ["@ALL-FADERS"] }, async ({ desk, frames }) => {
    const { page, programmer, engine, advance } = desk;
    const numbers = await numbersOf(engine);
    expect(await send(engine, { SetGroup: { name: "Flats", members: FLATS.map((name) => ({ Fixture: { fixture: numbers[name] } })) } })).toBe("Accepted");
    await setTempo(page);
    await selectOnly(desk, FLATS);
    await faderTo(programmer, "Intensity", 100);
    await desk.palette("White");
    await record(desk, 1);
    await addFxOf(engine, "Flats", { stack: 1, cue: 1, at: 1 }, { Script: "huerainbow.js" });
    /** The bytes of Flat 1 in each frame of the next 8 beats. */
    const next = async () => {
      await advance(NEXT_FRAMES_MS);
      const before = frames().length;
      await advance(4000);
      return frames()
        .slice(before)
        .filter(({ device }) => device.endsWith("EN000001"))
        .map(({ channels }) => channels.slice(109, 114));
    };
    const changes = (seen: number[][]) => new Set(seen.map((bytes) => bytes.slice(0, 3).join())).size;
    const below = await next();
    expect(changes(below), "the rainbow runs").toBeGreaterThan(10);
    await selectOnly(desk, FLATS);
    await faderTo(programmer, "Amber", 50);
    const over = await next();
    expect(new Set(over.map((bytes) => bytes[4])), "the amber stays at 50%").toEqual(new Set([128]));
    expect(changes(over), "the rainbow goes on").toBeGreaterThan(10);
  });

  onRig("the operator sees the amber: in the 2D preview, in the swatch of a palette and in the Visualizer", { tag: ["@ALL-FADERS"] }, async ({ desk }) => {
    const { page, programmer, palette } = desk;
    await selectOnly(desk, FLATS);
    await faderTo(programmer, "Intensity", 100);
    await faderTo(programmer, "Amber", 100);
    await shows(desk, [0, 0, 0, 0, 255], "only Amber");
    const [red, green, blue] = (await averagesOf(page, [programmer.getByRole("group", { name: "2D preview", exact: true }).locator('[data-fixture="Flat 1"]')]))[0];
    expect(red > green && green > 2 * blue, `the 2D preview of Flat 1 is amber: ${[red, green, blue]}`).toBe(true);
    for (const [width, height] of [[1440, 900], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await showAttribute(page, "Colour");
      await picture(page, `rental-FLAT-PRO-7-Colour-${width}`);
    }
    await useLayout(page, "Show");
    await picture(page, "rental-FLAT-PRO-7-Visualizer-1280");

    // Red 100% with Amber 100%: the swatch has the light of both LEDs. The amber LED gives red and green, and no blue.
    await palette("Red");
    await faderTo(programmer, "Amber", 100);
    await shows(desk, [255, 0, 0, 0, 255], "Red and Amber 100%");
    await storePalette(desk, "Fire");
    const swatch = (name: string) => paletteOf(programmer, name).locator("i").evaluate((mark) => getComputedStyle(mark).backgroundColor.match(/[\d.]+/g)!.slice(0, 3).map(Number));
    const [plain, fire] = [await swatch("Red"), await swatch("Fire")];
    expect(plain[1], "the swatch of Red has no green").toBe(0);
    expect(fire[1], `the swatch of Fire has the green of the amber LED: ${fire}`).toBeGreaterThan(0);
    expect(fire[2], "the swatch of Fire has no blue").toBe(0);
  });
});

/** A press of the operator in the programmer. */
type Press = (desk: Desk) => Promise<void>;
const fader = (name: string, to: number): Press => ({ programmer }) => faderTo(programmer, name, to);
const colour = (name: string): Press => ({ palette }) => palette(name);
/** The button Off below the fader `name`. */
const off = (name: string): Press => async ({ page, programmer }) => {
  await showFader(page, name);
  await programmer.getByRole("button", { name: `${name} Off`, exact: true }).click();
};
/** The button `step` of the control `name` that has buttons. */
const button = (name: string, step: string): Press => async ({ page, programmer }) => {
  await showFader(page, name);
  const radio = programmer.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { name: step, exact: true });
  await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
};
/** The fader of the pulses that the Rivale has on the channel of its iris. */
const pulse: Press = async ({ page, programmer }) => {
  await showAttribute(page, "Beam");
  const fader = programmer.getByRole("group", { name: "Iris", exact: true }).getByRole("slider", { name: /^Pulse closing/ });
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", "100");
};
/** Each control of `names` has no fader and no buttons for the selected fixtures. */
const without = (...names: string[]): Press => async ({ page, programmer }) => {
  for (const name of names) {
    await showFader(page, name);
    await expect(programmer.getByRole("slider", { name, exact: true }), `the fader ${name}`).toHaveCount(0);
    await expect(programmer.getByRole("radiogroup", { name, exact: true }), `the buttons ${name}`).toHaveCount(0);
  }
};

/** Presses with `on` selected, and the channels of each fixture that then have another value. The values that came before stay. */
type Row = { on: string[]; press: Press[]; gives: Record<string, Bytes> };

/**
 * The presses on each rig, and the values by hand from the fixture files: the first fixture of `on` gives the buttons.
 * `red` has the changes when a second cue stack gives Intensity 100% and the palette Red to its fixtures: a new colour sets each part of the colour to its rest, and UV, hue and all of Beam stay.
 */
const LOOKS: Record<string, { does: string; rows: Row[]; red: Record<string, Bytes> }> = {
  mobile: {
    does: "UV on a GigBAR 2 stays with a new palette, a lamp with only UV has no fader UV, and no control moves a laser",
    rows: [
      { on: ["GigBAR"], press: [fader("Intensity", 100), fader("UV", 100)], gives: { GigBAR: { 4: 255, 5: 127 } } },
      { on: ["GigBAR"], press: [colour("Red")], gives: { GigBAR: { 1: 255 } } },
      { on: ["GigBAR"], press: [colour("Blue")], gives: { GigBAR: { 1: 0, 3: 255 } } },
      { on: ["UV"], press: [without("UV"), fader("Intensity", 100)], gives: { UV: { 1: 255 } } },
      { on: ["Laser"], press: [without("Red", "UV", "Zoom", "Prism")], gives: {} },
    ],
    red: { GigBAR: { 1: 255, 3: 0 } },
  },
  rental: {
    does: "colour temperature, cold white, focus in the 2 directions with its fine channel, iris, frost and prism",
    rows: [
      { on: ["Aura 1"], press: [fader("Colour temperature", 100)], gives: { "Aura 1": { 14: 255 } } },
      { on: ["Aura 1"], press: [off("Colour temperature")], gives: { "Aura 1": { 14: 0 } } },
      { on: ["Aura 1"], press: [fader("Colour temperature", 50)], gives: { "Aura 1": { 14: 138 } } },
      { on: ["White"], press: [fader("Intensity", 100), fader("Cold white", 0)], gives: { White: { 1: 0, 3: 255 } } },
      // The channel of the iris goes from open at 0 to closed at 191. Its pulses start at 192.
      { on: ["Rivale"], press: [fader("Iris", 50), fader("Frost", 30), fader("Frost 2", 40), fader("Focus", 40)], gives: { Rivale: { 26: 95, 31: 76, 32: 102, 12: 102, 13: 102 } } },
      { on: ["Rivale"], press: [button("Prism", "Prism (5-facet)"), button("Prism 2", "Linear Prism")], gives: { Rivale: { 27: 191, 29: 191 } } },
      { on: ["Rivale"], press: [button("Prism 2", "Off")], gives: { Rivale: { 29: 63 } } },
      { on: ["Focus Spot"], press: [without("Iris", "Amber"), fader("Focus", 40), colour("Red")], gives: { "Focus Spot": { 17: 153, 5: 11 } } },
    ],
    red: { "Aura 1": { 2: 255, 10: 255, 14: 0 }, "Focus Spot": { 9: 255, 10: 255 }, Rivale: { 8: 255, 9: 255, 17: 255, 18: 255 } },
  },
  hire: {
    does: "UV, lime, cyan and indigo, hue and saturation, a colour temperature in the 2 directions, the same prism on 2 types, and a frost with only on and off",
    rows: [
      { on: ["Hex"], press: [fader("Intensity", 100), colour("Blue"), fader("UV", 100)], gives: { Hex: { 3: 255, 6: 255 } } },
      { on: ["Hex"], press: [colour("Red")], gives: { Hex: { 1: 255, 3: 0 } } },
      // The last hand wins: the fader takes the channel from Channels.
      { on: ["Hex"], press: [(desk) => setChannels(desk.page, "5", 10)], gives: { Hex: { 5: 10 } } },
      { on: ["Hex"], press: [fader("Amber", 50)], gives: { Hex: { 5: 128 } } },
      { on: ["Hex"], press: [colour("White"), fader("Intensity", 50)], gives: { Hex: { 1: 0, 4: 128, 5: 0, 6: 128 } } },
      { on: ["Hex"], press: [fader("Intensity", 100), fader("Amber", 50)], gives: { Hex: { 4: 255, 5: 128, 6: 255 } } },
      { on: ["Lustr"], press: [fader("Intensity", 100), fader("Lime", 50), fader("Cyan", 50), fader("Indigo", 50)], gives: { Lustr: { 8: 255, 2: 128, 5: 128, 7: 128 } } },
      { on: ["Lustr"], press: [colour("Green")], gives: { Lustr: { 4: 255, 2: 0, 5: 0, 7: 0 } } },
      { on: ["Lustr"], press: [fader("Lime", 50)], gives: { Lustr: { 2: 128 } } },
      { on: ["COLORado"], press: [fader("Intensity", 100), fader("Hue", 120), fader("Saturation", 100)], gives: { COLORado: { 1: 85, 2: 255, 3: 255 } } },
      // The filter of the Encore is blue, so its full value is cold. The P-5 goes from 2000 K at 5 to 10000 K at 255, and 0 is no correction.
      { on: ["Encore", "P-5"], press: [fader("Colour temperature", 0)], gives: { Encore: { 7: 255 }, "P-5": { 3: 255 } } },
      { on: ["Encore", "P-5"], press: [fader("Colour temperature", 100)], gives: { Encore: { 7: 0 }, "P-5": { 3: 5 } } },
      { on: ["Encore", "P-5"], press: [off("Colour temperature")], gives: { "P-5": { 3: 0 } } },
      { on: ["Encore", "P-5"], press: [fader("Colour temperature", 0)], gives: { Encore: { 7: 255 }, "P-5": { 3: 255 } } },
      // The second prism of each type. The Pointe has 8 facets there.
      { on: ["375Z", "Pointe"], press: [button("Prism", "Off")], gives: { "375Z": { 9: 1 }, Pointe: { 14: 9 } } },
      { on: ["375Z", "Pointe"], press: [button("Prism", "5-facet prism")], gives: { "375Z": { 9: 133 }, Pointe: { 14: 90 } } },
      { on: ["Beam 5R"], press: [button("Frost", "Off")], gives: { "Beam 5R": { 9: 63 } } },
      { on: ["Beam 5R"], press: [button("Frost", "Enable frost")], gives: { "Beam 5R": { 9: 191 } } },
    ],
    red: {
      Hex: { 1: 255, 4: 0, 5: 0 }, Lustr: { 1: 255, 4: 0, 2: 0 }, COLORado: {}, Encore: { 2: 255, 3: 255, 5: 255, 6: 255, 7: 0 }, "P-5": { 2: 255, 4: 255, 3: 0 },
      "375Z": { 11: 255, 6: 35 }, Pointe: { 23: 255, 24: 255, 7: 64 }, "Beam 5R": { 8: 255, 3: 14 },
    },
  },
};

/** `own` with the channels of `changes` on top. */
const over = (own: Record<string, Bytes>, changes: Record<string, Bytes>): Record<string, Bytes> => ({ ...own, ...Object.fromEntries(Object.entries(changes).map(([name, bytes]) => [name, { ...own[name], ...bytes }])) });

for (const [walk, { does, rows, red }] of Object.entries(LOOKS)) {
  onRig.describe(`the controls on the rig ${walk}`, () => {
    onRig.use({ walk });
    onRig(`${does}. A cue keeps each value, and a cue stack with a new colour gives them back when it stops`, { tag: ["@ALL-FADERS"] }, async ({ desk }) => {
      onRig.slow();
      const { page, programmer, engine, palette, expectHeld } = desk;
      for (const [name, rgb] of Object.entries({ White: [65535, 65535, 65535], Green: [0, 65535, 0] })) expect(await send(engine, { SetColourPalette: { name, red: rgb[0], green: rgb[1], blue: rgb[2] } })).toBe("Accepted");
      let own: Record<string, Bytes> = {};
      for (const [at, { on, press, gives }] of rows.entries()) {
        await selectOnly(desk, on);
        for (const each of press) await each(desk);
        await expect(programmer.getByRole("alert")).toHaveCount(0);
        // Only a value ends the selection.
        if (Object.keys(gives).length === 0) for (const name of on) await desk.buttons("Fixtures", name).click();
        own = over(own, gives);
        await expectHeld("rest", `row ${at + 1}, ${on.join(" and ")}: ${JSON.stringify(gives)}`, own);
      }
      if (walk === "mobile") {
        await pressBlackout(page, true);
        await expectHeld("rest", "in Blackout the shutter of the GigBAR closes, and its LEDs keep their values", over(own, { GigBAR: { 5: 0 }, UV: { 1: 0 } }));
        await pressBlackout(page, false);
      }
      await record(desk, 1);
      await expectHeld("rest", "Cue stack 1 after Record", own);
      await press(page, 1, false);
      await expectHeld("rest", "Cue stack 1 stops");
      await press(page, 1, true);
      await expectHeld("rest", "Cue stack 1 starts again", own);
      await selectOnly(desk, Object.keys(red));
      await faderTo(programmer, "Intensity", 100);
      await palette("Red");
      await record(desk, 2);
      await expectHeld("rest", "Cue stack 2 gives red", over(own, red));
      await press(page, 2, false);
      await expectHeld("rest", "back in Cue stack 1", own);
    });
  });
}

/** The control `name` of the list that the engine gives to the window. */
const controlOf = async (engine: string, name: string) => (await query(engine)).programmer.controls.find((control) => control.name === name);

onRig.describe("a control on 2 types", () => {
  onRig.use({ walk: "rental" });

  onRig(
    "a fader starts at the rest when a pulse runs on its channel, and it ends the pulse. A step moves each fixture by the same distance up to its end, and 100% and 0% are for all",
    { tag: ["@ALL-FADERS"] },
    async ({ desk }) => {
      const { page, programmer, engine, expectHeld } = desk;
      // The pulse has the values 192 to 223, from fast to slow. The iris rests open at 0, so 1 step down is 99%.
      await selectOnly(desk, ["Rivale", "Focus Spot"]);
      await pulse(desk);
      const pulsing = (await sent(engine, 2)).bytes[54];
      expect(pulsing >= 192 && pulsing <= 223, `a pulse closes the iris: ${pulsing}`).toBe(true);
      const iris = (await controlOf(engine, "Iris"))!;
      expect(iris, "the list of controls has the iris").toBeDefined();
      expect({ lowest: iris.lowest, highest: iris.highest, fixtures: iris.fixtures, of: iris.of }, "a pulse is no number of the iris").toEqual({ lowest: null, highest: null, fixtures: 1, of: 2 });
      await showFader(page, "Iris");
      await expect(shownOf(programmer, "Iris"), "a pulse is no number").toHaveText("");
      await expect(faderBox(programmer, "Iris")).toContainText("1 of 2 fixtures");
      await programmer.getByRole("slider", { name: "Iris", exact: true }).press("ArrowDown");
      await expectHeld("rest", "the iris 1 step from open", { Rivale: { 26: 1 } });

      const focus = programmer.getByRole("slider", { name: "Focus", exact: true });
      await selectOnly(desk, ["Focus Spot"]);
      await faderTo(programmer, "Focus", 20);
      await selectOnly(desk, ["Rivale"]);
      await faderTo(programmer, "Focus", 60);
      await selectOnly(desk, ["Focus Spot", "Rivale"]);
      await showFader(page, "Focus");
      const { lowest, highest, held, fixtures, of } = (await controlOf(engine, "Focus"))!;
      expect({ lowest, highest, held, fixtures, of }, "the list of controls").toEqual({ lowest: 20, highest: 60, held: true, fixtures: 2, of: 2 });
      await expect(shownOf(programmer, "Focus"), "different values").toHaveText("20 to 60");
      // The channel of the Focus Spot goes from far to near, and the one of the Rivale from near to far.
      for (const [key, at, spot, rivale, why] of [
        ["PageUp", 30, undefined, undefined, "10% up"],
        ["PageUp", 40, 153, [204, 204], "40% and 80%"],
        ["PageUp", 50, undefined, undefined, "10% up"],
        ["PageUp", 60, undefined, undefined, "10% up"],
        ["PageUp", 70, 76, [255, 255], "70%, and the Rivale is at its end"],
        ["End", 100, 0, [255, 255], "100% for both"],
        ["Home", 0, 255, [0, 0], "0% for both"],
      ] as const) {
        await focus.press(key);
        await expect(focus).toHaveAttribute("aria-valuenow", String(at));
        if (spot !== undefined) await expectHeld("rest", why, { "Focus Spot": { 17: spot }, Rivale: { 26: 1, 12: rivale[0], 13: rivale[1] } });
      }

      // The Focus moves in steps of 0.1%: an arrow is 0.1, and with Shift it is 1. Its fine channel has the rest of the value.
      await selectOnly(desk, ["Rivale"]);
      await faderTo(programmer, "Focus", 40);
      for (const [key, at, coarse, fine] of [
        ["ArrowUp", "40.1", 102, 168],
        ["Shift+ArrowUp", "41.1", 105, 55],
        ["ArrowDown", "41", 104, 245],
      ] as const) {
        await focus.press(key);
        await expect(focus).toHaveAttribute("aria-valuenow", at);
        await expect(shownOf(programmer, "Focus")).toHaveText(at);
        await expectHeld("rest", `${key} to ${at}%`, { "Focus Spot": { 17: 255 }, Rivale: { 26: 1, 12: coarse, 13: fine } });
      }
    },
  );

  onRig("the Release of an iris goes to its cue in a straight line, and the prism goes back at once. The prism that the programmer holds has the pink mark, and a second press on it releases it", { tag: ["@ALL-FADERS"] }, async ({ desk, recording, clock, check }) => {
    const { page, programmer, advance, expectHeld } = desk;
    await selectOnly(desk, ["Rivale"]);
    await faderTo(programmer, "Iris", 0);
    await button("Prism", "Prism (5-facet)")(desk);
    await record(desk, 1);
    await expectHeld("rest", "the cue", { Rivale: { 26: 191, 27: 191 } });
    await selectOnly(desk, ["Rivale"]);
    await faderTo(programmer, "Iris", 100);
    await button("Prism", "Off")(desk);
    await expectHeld("rest", "the hand over the cue", { Rivale: { 26: 0, 27: 63 } });
    await fadeOf(desk, FADE_S);
    await recording.mark();
    const from = await clock.now();
    await release(page);
    await advance(FADE_MS + 10 * NEXT_FRAMES_MS);
    const seen: Recording = recording.read();
    check(expectFade(seen, { fixture: "Rivale", channel: "Iris", from, to: from + FADE_MS, start: 0, end: 191, tolerance: { frames: 1, value: 1 } }));
    const prism = seen.frames.filter((frame) => frame.device.endsWith("EN000002") && timeOf(frame) > from + NEXT_FRAMES_MS).map(({ channels }) => channels[55]);
    expect(new Set(prism), "the prism is in the beam from the first frames on").toEqual(new Set([191]));
    await expectHeld("rest", "after the Fade", { Rivale: { 26: 191, 27: 191 } });

    // The cue has the prism, and the programmer holds no value of it.
    await showAttribute(page, "Beam");
    const off = programmer.getByRole("radiogroup", { name: "Prism", exact: true }).getByRole("radio", { name: "Off", exact: true });
    await expectHeldMark(off, false, "with no value of the prism");
    await off.click();
    await expectHeldMark(off, true, "after a press on Off");
    await expectHeld("rest", "Off over the cue", { Rivale: { 26: 191, 27: 63 } });
    await off.click();
    await expectHeldMark(off, false, "after a second press on Off");
    await expectHeld("rest", "the second press releases the prism", { Rivale: { 26: 191, 27: 191 } });
  });
});

/** The own lines of the operator: 1 new control, and a wrong line with the number of a control of the desk. */
onRig.describe("the faders of Intensity, Position and Colour", () => {
  onRig.use({ walk: "rental" });
  onRig.beforeEach(storeWhite);

  onRig(
    "Intensity, Red and Pan come from their lines: different values show as 2 numbers, a press on the pink number releases only this control, a fader starts at what the fixture shows, a part says on how many fixtures it is, and a line below the palettes says how many fixtures take them",
    { tag: ["@ALL-FADERS"] },
    async ({ desk }) => {
      onRig.slow();
      const { page, programmer, engine, expectHeld } = desk;
      await selectOnly(desk, ["Focus Spot"]);
      await faderTo(programmer, "Intensity", 20);
      await selectOnly(desk, ["Rivale"]);
      await faderTo(programmer, "Intensity", 60);
      await selectOnly(desk, ["Focus Spot", "Rivale"]);
      await showFader(page, "Intensity");
      const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
      await expect(shownOf(programmer, "Intensity"), "different values").toHaveText("20 to 60");
      await expect(intensity).toHaveAttribute("aria-valuenow", "20");
      expect(await controlOf(engine, "Intensity")).toMatchObject({ number: 1, lowest: 20, highest: 60, held: true, fixtures: 2, of: 2 });
      // Intensity sets each light to the new value.
      for (const at of ["30", "40"]) {
        await intensity.press("PageUp");
        await expect(intensity).toHaveAttribute("aria-valuenow", at);
      }
      await expect(shownOf(programmer, "Intensity")).toHaveText("40");
      await expectHeld("rest", "40% on both", { "Focus Spot": { 9: 102, 10: 102 }, Rivale: { 8: 102, 9: 102 } });
      await pressNumber(programmer, "Intensity");
      await expect(shownOf(programmer, "Intensity")).toHaveText("0");
      await expectHeldFaders(page, { Intensity: false }, "after a press on its pink number");
      await expectHeld("rest", "a press on the pink number releases the Intensity");

      // A fader starts at the value that the fixture shows, here from a cue.
      await selectOnly(desk, ["Focus Spot"]);
      await faderTo(programmer, "Intensity", 60);
      await showFader(page, "Pan");
      await programmer.getByRole("slider", { name: "Pan", exact: true }).press("End");
      const aimed = { "Focus Spot": { 1: 255, 2: 255, 9: 153, 10: 153 } };
      await expectHeld("rest", "Intensity 60% and Pan at its end", aimed);
      await record(desk, 1);
      await selectOnly(desk, ["Focus Spot"]);
      for (const [name, at] of [["Intensity", "60"], ["Pan", "630"]]) {
        await showFader(page, name);
        await expect(shownOf(programmer, name), `${name} of the cue`).toHaveText(at);
        await expectHeldFaders(page, { [name]: false }, "with the value of the cue");
      }
      await press(page, 1, false);
      await expectHeld("rest", "the cue stack stops");

      // Red is a part of the colour and Amber is another one: the number of Red releases the colour, and the Amber stays.
      await warm(desk);
      await pressNumber(programmer, "Red");
      await shows(desk, [0, 0, 0, 0, 128], "a press on the pink number of Red releases the colour alone");
      await expectHeldFaders(page, { Red: false, Green: false, Blue: false, Amber: true }, "after a press on the number of Red");
      await release(page);

      // The colour temperature of the Aura rests at Off.
      await selectOnly(desk, ["Aura 1"]);
      await showFader(page, "Colour temperature");
      await expect(shownOf(programmer, "Colour temperature")).toHaveText("Off");
      await faderTo(programmer, "Colour temperature", 50);
      await expect(shownOf(programmer, "Colour temperature")).toHaveText("50");
      await selectOnly(desk, ["Aura 1", "Aura 2"]);
      await showFader(page, "Colour temperature");
      await expect(shownOf(programmer, "Colour temperature"), "Off and a number").toHaveText("Off, 50");
      await programmer.getByRole("button", { name: "Colour temperature Off", exact: true }).click();
      await expect(shownOf(programmer, "Colour temperature")).toHaveText("Off");
      await expectHeld("rest", "Off on both");
      await release(page);

      // The dimmer pack has no colour.
      await selectOnly(desk, ["Flat 1", "Pack"]);
      await showFader(page, "Red");
      await expect(faderBox(programmer, "Red")).toContainText("1 of 2 fixtures");
      await expect(programmer.getByText("The palettes go to 1 of 2 fixtures", { exact: true })).toBeVisible();
      expect(await controlOf(engine, "Red")).toMatchObject({ number: 2, fixtures: 1, of: 2 });
      await selectOnly(desk, ["Flat 1", "Flat 2"]);
      await showFader(page, "Red");
      await expect(faderBox(programmer, "Red")).not.toContainText("fixtures");
      await expect(programmer.getByText(/^The palettes go to/)).toHaveCount(0);
    },
  );
});

/** The bytes of the fixtures of the tests below, at their own addresses: 2 Flats, the lamp White with a dimmer, a third Flat and a lamp with 2 white LEDs and no dimmer. */
const PLACES = { "Flat 1": [110, 5], "Flat 2": [115, 5], White: [140, 3], "Flat 3": [150, 5], Whites: [160, 2] } as const;
type Placed = keyof typeof PLACES;

onRig.describe("a fader or a palette changes only its own part of the light", () => {
  onRig.use({ walk: "rental" });
  onRig.beforeEach(storeWhite);
  // Flat 3 comes after the lamp White in the patch, and Flat 1 before it.
  onRig.beforeEach(async ({ desk }) => {
    onRig.slow();
    for (const [name, maker, model, mode] of [
      ["Flat 3", "Cameo", "FLAT PRO 7", "5 Channel RGBWA"],
      ["Whites", "American DJ", "COB Cannon Wash DW", "2 Channel"],
    ] as const)
      expect(await send(desk.engine, { PatchMany: { name, maker, model, mode, at: { universe: 1, address: PLACES[name][0] }, quantity: 1 } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  });

  /** The bytes of `names` in the next frame. */
  async function lightOf({ engine, advance }: Desk, ...names: Placed[]) {
    await advance(NEXT_FRAMES_MS);
    const { bytes } = await sent(engine, 1);
    return Object.fromEntries(names.map((name) => [name, [...bytes.slice(PLACES[name][0] - 1, PLACES[name][0] - 1 + PLACES[name][1])]]));
  }

  /** Selects `name` at Intensity 100%, and then does `presses`. */
  async function lit(desk: Desk, name: Placed, ...presses: Press[]) {
    await selectOnly(desk, [name]);
    await faderTo(desk.programmer, "Intensity", 100);
    for (const press of presses) await press(desk);
  }

  onRig("Intensity 0% in the Fade of a Release makes each lamp of the selection dark at once, also the red of a fixture with no dimmer", { tag: ["@REPAIR-COLOUR"] }, async ({ desk }) => {
    const { page, engine, programmer, buttons, advance } = desk;
    const numbers = await numbersOf(engine);
    for (const pair of [["Flat 1", "White"], ["White", "Flat 3"]] as const) {
      const group = pair.join(" and ");
      expect(await send(engine, { SetGroup: { name: group, members: pair.map((name) => ({ Fixture: { fixture: numbers[name] } })) } })).toBe("Accepted");
      const flat = pair.find((name) => name !== "White")!;
      await selectOnly(desk, [flat]);
      await desk.palette("Red");
      // A group holds one Intensity for its lamps, so the Release fades them together.
      await selectOnly(desk, []);
      await selectFixture(buttons("Groups", group));
      await faderTo(programmer, "Intensity", 100);
      expect(await lightOf(desk, ...pair), `${group} at 100%`).toEqual({ [flat]: RED, White: [255, 255, 255] });
      await fadeOf(desk, FADE_S);
      await pressNumber(programmer, "Intensity");
      await advance(FADE_MS / 4);
      const fading = await lightOf(desk, ...pair);
      expect(fading[flat], "the colour alone shows at 100%, so the Fade of the red goes from 100% to 100%").toEqual(RED);
      expect(fading.White[2], "the dimmer is in the Fade").toBeGreaterThan(128);
      expect(fading.White[2], "the dimmer is in the Fade").toBeLessThan(255);
      await programmer.getByRole("slider", { name: "Intensity", exact: true }).press("Home");
      await expectHeldFaders(page, { Intensity: true }, "after Intensity 0%");
      for (const why of ["at once", "after a moment"]) expect.soft(await lightOf(desk, ...pair), `${group} at 0% ${why}`).toEqual({ [flat]: DARK, White: [255, 255, 0] });
      await fadeOf(desk, 0);
      await release(page);
    }
  });

  onRig("the fader Red of a selection keeps the Cold white of a lamp that has no red, and a palette lets go of it", { tag: ["@REPAIR-COLOUR"] }, async ({ desk }) => {
    const { page, programmer, palette } = desk;
    await lit(desk, "Flat 1", colour("Blue"), fader("Amber", 50));
    await lit(desk, "White", fader("Cold white", 50));
    const before = { "Flat 1": [0, 0, 255, 0, 128], White: [128, 255, 255] };
    expect(await lightOf(desk, "Flat 1", "White"), "before the move of Red").toEqual(before);
    for (const [pair, to, red] of [[["Flat 1", "White"], 100, 255], [["White", "Flat 1"], 0, 0]] as const) {
      await selectOnly(desk, [...pair]);
      await faderTo(programmer, "Red", to);
      expect.soft(await lightOf(desk, "Flat 1", "White"), `Red ${to}% on ${pair.join(" and ")}`).toEqual({ ...before, "Flat 1": [red, 0, 255, 0, 128] });
    }
    await selectOnly(desk, ["White"]);
    await showFader(page, "Cold white");
    await expect.soft(shownOf(programmer, "Cold white"), "the fader Cold white").toHaveText("50");
    await expectHeldFaders(page, { "Cold white": true }, "after the move of Red");
    await selectOnly(desk, ["Flat 1", "White"]);
    await palette("Red");
    expect(await lightOf(desk, "Flat 1", "White"), "a palette is a complete colour").toEqual({ "Flat 1": RED, White: [255, 255, 255] });
  });

  onRig("Record keeps the red beside the white LED with each Record option, and the cue gives it back", { tag: ["@REPAIR-COLOUR"] }, async ({ desk }) => {
    const { page, programmer } = desk;
    // Flat 1 has red and its own White. Flat 2 mixes its white from the palette White. Flat 3 has the palette White and its own White.
    const names = ["Flat 1", "Flat 2", "Flat 3"] as const;
    for (const [at, option] of ["Changed attributes", "Touched fixtures", "Full output"].entries()) {
      await lit(desk, "Flat 1", colour("Red"), fader("White", 100));
      await lit(desk, "Flat 2", colour("White"), fader("Amber", 50));
      await lit(desk, "Flat 3", colour("White"), fader("White", 50));
      const before = await lightOf(desk, ...names);
      expect(before, "before Record").toMatchObject({ "Flat 1": [255, 0, 0, 255, 0], "Flat 2": WARM });
      const mode = programmer.getByRole("radiogroup", { name: "Record option", exact: true }).getByRole("radio", { name: option, exact: true });
      await mode.click();
      await expect(mode).toHaveAttribute("aria-checked", "true");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await useLayout(page, "Show");
      await expect(stackOf(page, at + 1)).toHaveAttribute("aria-pressed", "true");
      expect.soft(await lightOf(desk, ...names), `Record with ${option}`).toEqual(before);
      await press(page, at + 1, false);
      expect(await lightOf(desk, ...names), "the cue stack stops").toEqual({ "Flat 1": DARK, "Flat 2": DARK, "Flat 3": DARK });
      await press(page, at + 1, true);
      expect.soft(await lightOf(desk, ...names), `the cue of ${option} plays again`).toEqual(before);
      await press(page, at + 1, false);
    }
  });

  onRig("a palette on a selection gives a lamp with 2 white LEDs its Intensity on each LED again", { tag: ["@REPAIR-COLOUR"] }, async ({ desk }) => {
    const { palette } = desk;
    for (const [pair, level, value] of [[["Flat 1", "Whites"], 100, 255], [["Whites", "Flat 1"], 50, 128]] as const) {
      await lit(desk, "Flat 1");
      await lit(desk, "Whites", fader("Intensity", level));
      expect(await lightOf(desk, "Whites"), `Intensity ${level}%`).toEqual({ Whites: [value, value] });
      await fader("Cold white", 20)(desk);
      const { Whites: [cold, warmer] } = await lightOf(desk, "Whites");
      expect(cold, "Cold white 20%").toBeLessThan(value);
      expect(warmer, "Warm white stays").toBe(value);
      await selectOnly(desk, [...pair]);
      await palette("Red");
      expect.soft(await lightOf(desk, "Flat 1", "Whites"), `the palette Red on ${pair.join(" and ")}`).toEqual({ "Flat 1": RED, Whites: [value, value] });
      await release(desk.page);
    }
  });
});

onRig.describe("Why of the parts of a colour", () => {
  onRig.use({ walk: "rental", doctor: async ({}, use, testInfo) => use(testInfo.outputPath("doctor")) });
  onRig.beforeEach(storeWhite);

  onRig(
    "Why has the white and the amber of a palette as 1 source: by hand, also below the light of Doctor, and then the cue with its palette. The Grand Master has the value before and after it",
    { tag: ["@ALL-FADERS", "@WHY-SOURCES"] },
    async ({ desk, clock }) => {
      const { page, engine, palette } = desk;
      const LEDS = [["White", 113], ["Amber", 114]] as const;
      const byteOf = (address: number) => async () => (await sent(engine, 1)).bytes[address - 1];
      /** Why of the white LED and of the amber LED of Flat 1 has `sources`, and the Grand Master leaves the byte at the output as it is. */
      const whyHas = async (sources: Parameters<typeof expectSources>[3]) => {
        for (const [name, address] of LEDS) {
          await pressChannel(page, `1/${address}`);
          await expectSources(page, clock, name, [...sources, HOME_BELOW]);
          const byte = await byteOf(address)();
          await expectMasters(page, [{ name: "Grand Master", percent: 100, values: [byte, byte] }], byteOf(address));
        }
      };
      await warm(desk);
      await storePalette(desk, PALETTE);
      await palette("Red");
      await release(page);
      await selectOnly(desk, FLATS);
      const byHand = await starting(clock, () => palette(PALETTE));
      await whyHas([{ source: "Programmer", reason: REASON.programmer.wins, started: byHand, by: "hand" }]);

      // Doctor lights 1 fixture after the other, in an order of its own. Its white has no amber, so the amber LED of Flat 1 is at 0 while Doctor lights it.
      const doctor = doctorIn(page);
      await doctor.open();
      await doctor.start("Each light is the light in Patch");
      await pressButton(doctor.rehearsal, /^Yes\b/);
      const lights = async (act: () => Promise<void>) => {
        const from = await starting(clock, act);
        await desk.advance(NEXT_FRAMES_MS);
        return from;
      };
      let started = await lights(() => pressButton(doctor.view, /^Light \d+ lights\b/));
      while ((await byteOf(114)()) !== 0) {
        const place = (await doctor.place.innerText()).trim();
        started = await lights(async () => {
          await pressButton(doctor.question, "No light is on");
          await expect(doctor.view.getByText(place, { exact: true })).toHaveCount(0);
        });
      }
      await whyHas([
        { source: "Doctor", reason: REASON.doctor.wins, started, by: "Doctor" },
        { source: "Programmer", reason: REASON.doctor.loses, started: byHand, by: "hand" },
      ]);
      await pressButton(doctor.view, "End step");
      await whyHas([{ source: "Programmer", reason: REASON.programmer.wins, started: byHand, by: "hand" }]);

      const byCue = await starting(clock, () => record(desk, 1));
      await whyHas([{ source: `Cue stack 1, Cue 1, Palette ${PALETTE}`, reason: REASON.only.wins, started: byCue, by: "hand" }]);
    },
  );
});

/** A channel with a fader: its rig, its fixture, the name of the fader, the channel, and the name in Why. The file of the fixture calls the colour temperature of a MAC Aura "Beam CTC". */
const NAMED: [walk: string, fixture: string, fader: string, channel: string, name: string][] = [
  ["rental", "Aura 1", "Colour temperature", "1/33", "Beam CTC, Colour temperature"],
  ["rental", "Rivale", "Iris", "2/55", "Iris"],
  ["hire", "Hex", "UV", "1/6", "UV"],
];
for (const [walk, fixture, fader, channel, name] of NAMED)
  onRig.describe(`Why of the fader ${fader}`, () => {
    onRig.use({ walk });
    onRig(`Why of the channel ${channel} has the name ${name}`, { tag: ["@ALL-FADERS", "@WHY-SOURCES"] }, async ({ desk, clock }) => {
      await selectOnly(desk, [fixture]);
      const started = await starting(clock, () => faderTo(desk.programmer, fader, 40));
      await pressChannel(desk.page, channel);
      await expectSources(desk.page, clock, name, [{ source: "Programmer", reason: REASON.programmer.wins, started, by: "hand" }, HOME_BELOW]);
    });
  });

// The screens and the light (chapter 7 of the brief). The pictures are for the review by eye, beside the ones of the simulation.

const WINDOWS = [{ width: 1440, height: 900 }, { width: 1280, height: 720 }];
/** The palettes of an evening beside Red and Blue of the rig walk: the view keeps room for all of them. */
const EVENING = { Amber: [65535, 40000, 0], Yellow: [65535, 65535, 0], Green: [0, 65535, 0], Cyan: [0, 65535, 65535], Magenta: [65535, 0, 65535], White: [65535, 65535, 65535] };
/** 1 fixture of each type of the rig, and its groups with mixed types. */
const SCREENS: Record<string, string[]> = {
  rental: ["Pack", "Aura 1", "Strobe 1", "Flat 1", "White", "Focus Spot", "Rivale", "Front", "Spots"],
  hire: ["Hex", "Lustr", "COLORado", "Encore", "P-5", "375Z", "Pointe", "Beam 5R", "Front", "Spots"],
  mobile: ["GigBAR", "Par 1", "Wash 1", "Bar", "UV", "Laser"],
};
/** What is in view with no scroll, by fixture, attribute and width of the window. In the large window the shorter tracks of 8 faders or more leave room for the second line of faders. */
const WHOLE: Record<string, (view: Locator) => Locator[]> = {
  "Rivale Beam 1440": (view) => ["Prism1 Rotation", "Prism2 Rotation", "Color Wheel"].map((name) => view.getByRole("group", { name, exact: true })),
  "Rivale Beam 1280": (view) => [view.getByRole("group", { name: "Shutter / Strobe", exact: true }), view.getByRole("radiogroup", { name: "Prism", exact: true })],
  "Flat 1 Colour 1280": (view) => [view.getByRole("group", { name: "Colour palettes", exact: true })],
  "Hex Colour 1280": (view) => [view.getByRole("group", { name: "Colour palettes", exact: true })],
};
/** The faders that only some fixtures of a mixed group have, each with its line. */
const COUNTS: Record<string, Record<string, string>> = {
  "hire Front": { White: "1 of 3 fixtures", Amber: "1 of 3 fixtures", UV: "1 of 3 fixtures", "Colour temperature": "2 of 3 fixtures" },
};
/** The view Beam of the Rivale from the top: faders, strobes, prism buttons, prism rotation, other speeds, gobos. */
const RIVALE_BEAM = [
  ...["Zoom", "Focus", "Iris", "Frost", "Frost 2", "group Shutter / Strobe", "buttons Prism", "buttons Prism 2", "group Prism1 Rotation", "group Prism2 Rotation"],
  ...["group Color Wheel", "group Rotating gobos, 1", "group Gobo1 Rotation", "group Fixed gobos", "group Iris", "buttons Rotating gobos, 1", "buttons Fixed gobos"],
];

/** The faults of a screen of the programmer beside the ones of `checkLayout`, in words: a control that lies on another one, and a part of `whole` that is not in full in view. */
async function screenFaults(view: Locator, whole: Locator[]) {
  const faults = await view.evaluate((element) => {
    const shown = [...element.querySelectorAll('[role="slider"], button, input')].filter((each) => each.checkVisibility({ visibilityProperty: true }));
    const nameOf = (each: Element) => each.getAttribute("aria-label") ?? each.textContent?.trim();
    const over = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    return shown.flatMap((one, at) => shown.slice(at + 1).filter((other) => !one.contains(other) && !other.contains(one) && over(one.getBoundingClientRect(), other.getBoundingClientRect())).map((other) => `${nameOf(one)} lies on ${nameOf(other)}`));
  });
  for (const part of whole) {
    const seen = await part.evaluate((element) => new Promise<number>((done) => new IntersectionObserver(([entry], own) => {
      own.disconnect();
      done(entry.intersectionRatio);
    }).observe(element)));
    if (seen < 0.999) faults.push(`${part} is not in full in view`);
  }
  return faults;
}

/** The faders and the buttons of the view Beam from the top, each with the group that has it. */
const beamOrder = (view: Locator) =>
  view.locator('[role="slider"], [role="radiogroup"]').evaluateAll((all) => {
    const names = all.map((each) => {
      if (each.getAttribute("role") === "radiogroup") return `buttons ${each.getAttribute("aria-label")}`;
      const group = each.closest('[role="group"]')?.getAttribute("aria-label");
      return group ? `group ${group}` : each.getAttribute("aria-label");
    });
    return names.filter((name, at) => name !== names[at - 1] && name !== "buttons Record option");
  });

/**
 * The Visualizer after the last value: a picture of it in 2D (Show) and in 3D (Stage) in the proof folder, the points of the 3D picture, and the colour of `fixture` in 2D.
 * The 3D picture starts at its first view after the 2D of Show, so `turn` turns it each time.
 */
async function visualized({ page, advance }: Desk, name: string, { fixture, turn }: { fixture?: string; turn?: (canvas: Locator) => Promise<unknown> } = {}) {
  mkdirSync(PROOF, { recursive: true });
  await advance(NEXT_FRAMES_MS);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  await useLayout(page, "Show");
  await settled(page);
  await view.screenshot({ path: `${PROOF}/${name}-2D.png` });
  const flat = fixture === undefined ? [] : (await averagesOf(page, [view.locator(`[data-fixture="${fixture}"]`)]))[0];
  await useLayout(page, "Stage");
  const canvas = canvasOf3D(view);
  await turn?.(canvas);
  const picture = await drawnAs(canvas, name, () => true);
  await canvas.screenshot({ path: `${PROOF}/${name}-3D.png` });
  return { canvas, picture, flat };
}

/** The red, green and blue of all points together. */
const sumOf = (lit: Lit[]) => (["red", "green", "blue"] as const).map((part) => lit.reduce((sum, each) => sum + each[part], 0));

/** Drags the 3D picture by `dx` and `dy` px, as the operator turns the view. */
async function drag(canvas: Locator, dx: number, dy: number) {
  const { x, y, width, height } = await boxOf(canvas);
  const [page, from] = [canvas.page(), [x + width / 2, y + height / 2]];
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(from[0] + dx, from[1] + dy);
  await page.mouse.up();
}

/** What the Visualizer shows of the new controls, on black. No value of a pixel is fixed: each check compares 2 pictures of the same look. */
const LIGHT: Record<string, (desk: Desk) => Promise<void>> = {
  rental: async (desk) => {
    const { page, programmer, engine } = desk;
    await page.setViewportSize(WINDOWS[0]);
    // A selected fixture has an edge in 3D, so it is selected in both pictures.
    await selectOnly(desk, ["Flat 1"]);
    const dark = await visualized(desk, "rental-dark", { fixture: "Flat 1" });
    const { canvas } = dark;
    await faderTo(programmer, "Intensity", 100);
    await faderTo(programmer, "Amber", 100);
    const amber = await visualized(desk, "rental-Flat-Amber", { fixture: "Flat 1" });
    const lit = await litOn(canvas, amber.picture, dark.picture);
    for (const [where, [red, , blue]] of [["2D", amber.flat], ["3D", sumOf(lit)]] as const) expect.soft(red, `amber has more red than blue in ${where}`).toBeGreaterThan(blue);
    await release(page);

    /** The light of the Rivale in a view that `turn` gives: `name` gives the points that have more light than with the rig dark. */
    const rivaleIn = async (view: string, turn: (canvas: Locator) => Promise<unknown>) => {
      const none = await visualized(desk, `rental-${view}-dark`, { turn });
      return async (name: string) => litOn(canvas, (await visualized(desk, `rental-Rivale-${name}`, { turn })).picture, none.picture);
    };
    // From the side, the Rivale at the end of the row is in front, in the middle of the picture.
    await selectOnly(desk, ["Rivale"]);
    const side = await rivaleIn("side", (canvas) => drag(canvas, -393, 0));
    await faderTo(programmer, "Intensity", 100);
    const open = await side("Iris-100-Frost-0");
    await faderTo(programmer, "Iris", 20);
    expect.soft((await side("Iris-20")).length, "the lit area with the iris at 20% is smaller").toBeLessThan(open.length);
    await faderTo(programmer, "Iris", 100);
    for (const frost of ["Frost", "Frost 2"]) {
      await faderTo(programmer, frost, 100);
      expect.soft(betweenShare(await side(`${frost}-100`)), `${frost} has more points between dark and bright`).toBeGreaterThan(betweenShare(open));
      await faderTo(programmer, frost, 0);
    }
    await release(page);

    // From above, the prism shows its places around the lens of the Rivale, which stands in the middle of the room.
    const [rivale, flat] = await Promise.all(["Rivale", "Flat 1"].map(async (each) => (await query(engine)).patch.find(({ name }) => name === each)!.fixture));
    const edit = async (command: Parameters<typeof send>[1]) => expect(await send(engine, command)).toBe("Accepted");
    const { size } = (await query(engine)).room;
    const [left, right, back, front] = size.sides;
    const [x, z] = [(left + right) / 2, (back + front) / 2];
    for (const [axis, mm] of [["X", x], ["Z", z]] as const) await edit({ Place: { members: [{ Fixture: { fixture: rivale } }], act: { To: { axis, mm } } } });
    const fromTop = () => pressIn(page.getByRole("region", { name: "Visualizer", exact: true }), "Top");
    await selectOnly(desk, ["Rivale"]);
    const above = await rivaleIn("above", fromTop);
    await faderTo(programmer, "Intensity", 100);
    await faderTo(programmer, "Zoom", 50);
    expect.soft(farPlaces(await above("Prism-off")), "1 place with no prism").toBe(1);
    await button("Prism", "Prism (5-facet)")(desk);
    expect.soft(farPlaces(await above("Prism-on")), "5 places with the prism").toBe(5);
    await release(page);

    // VISUALIZER-ROOM: the Rivale and a Flat shine to the front, and a wall and a booth stop the light. The new controls change no part of this.
    const members = [{ Fixture: { fixture: rivale } }, { Fixture: { fixture: flat } }];
    for (const act of [{ To: { axis: "Z", mm: z } }, { To: { axis: "Y", mm: size.height / 2 } }, { AngleTo: { axis: "X", angle: 900 } }] as const) await edit({ Place: { members, act } });
    const beams = async (where: string) => {
      const lit: Record<string, number> = {};
      await selectOnly(desk, ["Rivale"]);
      const rivaleHere = await rivaleIn(where, fromTop);
      await selectOnly(desk, ["Rivale"]);
      await faderTo(programmer, "Intensity", 100);
      for (const [name, act] of [["Iris", () => faderTo(programmer, "Iris", 50)], ["Frost", async () => (await faderTo(programmer, "Iris", 100), faderTo(programmer, "Frost", 100))], ["Prism", () => button("Prism", "Prism (5-facet)")(desk)]] as const) {
        await act();
        lit[name] = (await rivaleHere(`${where}-${name}`)).length;
      }
      await release(page);
      await selectOnly(desk, ["Flat 1"]);
      const none = await visualized(desk, `rental-${where}-Flat-dark`, { turn: fromTop });
      await selectOnly(desk, ["Flat 1"]);
      await faderTo(programmer, "Intensity", 100);
      await faderTo(programmer, "Amber", 100);
      lit.Amber = (await litOn(canvas, (await visualized(desk, `rental-${where}-Amber`, { turn: fromTop })).picture, none.picture)).length;
      await release(page);
      return lit;
    };
    const free = await beams("free");
    // A quarter of the room: from the top, the light before the wall is then large enough to see in each room.
    const stop = Math.round((front - back) / 4);
    for (const [at, kind] of (["Wall", "Booth"] as const).entries()) {
      await edit({ EditRoom: { Add: kind } });
      await edit({ EditRoom: { Put: { thing: at + 1, to: { Size: [20_000, 4000, 200] } } } });
      await edit({ EditRoom: { Put: { thing: at + 1, to: { At: [x, z + (at === 0 ? stop : -stop)] } } } });
    }
    const stopped = await beams("stopped");
    for (const [name, points] of Object.entries(stopped)) {
      expect.soft(points, `${name}: light before the wall`).toBeGreaterThan(0);
      expect.soft(points, `${name}: a wall stops the light`).toBeLessThan(0.8 * free[name]);
    }
  },
  mobile: async (desk) => {
    const { page, programmer } = desk;
    await page.setViewportSize(WINDOWS[0]);
    await selectOnly(desk, ["GigBAR"]);
    const dark = await visualized(desk, "mobile-dark", { fixture: "GigBAR" });
    await faderTo(programmer, "Intensity", 100);
    await faderTo(programmer, "UV", 100);
    const uv = await visualized(desk, "mobile-GigBAR-UV", { fixture: "GigBAR" });
    for (const [where, [, green, blue]] of [["2D", uv.flat], ["3D", sumOf(await litOn(dark.canvas, uv.picture, dark.picture))]] as const) expect.soft(blue, `UV has more blue than green in ${where}`).toBeGreaterThan(green);
    await pressNumber(programmer, "UV");
    const gone = await visualized(desk, "mobile-GigBAR-UV-released");
    expect.soft(await litOn(dark.canvas, gone.picture, dark.picture), "no light after the press on the number of UV").toEqual([]);
  },
};

for (const [walk, screens] of Object.entries(SCREENS)) {
  onRig.describe(`the screens and the light of the rig ${walk}`, () => {
    onRig.use({ walk });
    onRig(`Colour and Beam of each type and of the mixed groups fit the programmer in a large and a small window${walk in LIGHT ? ", and the Visualizer shows the new controls" : ""}`, { tag: ["@ALL-FADERS"] }, async ({ desk }) => {
      onRig.slow();
      const { page, programmer, engine } = desk;
      for (const [name, [red, green, blue]] of Object.entries(EVENING)) expect(await send(engine, { SetColourPalette: { name, red, green, blue } })).toBe("Accepted");
      const view = page.getByRole("region", { name: "Programmer", exact: true });
      for (const name of screens) {
        await selectOnly(desk, [name]);
        for (const [fader, line] of Object.entries(COUNTS[`${walk} ${name}`] ?? {})) {
          await showFader(page, fader);
          expect.soft(await faderBox(programmer, fader).textContent(), `${fader} on the group ${name}`).toContain(line);
        }
        for (const attribute of ["Colour", "Beam"] as const) {
          await showAttribute(page, attribute);
          for (const window of WINDOWS) {
            await page.setViewportSize(window);
            await fitted(page);
            const where = `${walk}-${name.replace(/ 1$/, "")}-${attribute}-${window.width}`;
            await picture(page, where);
            const whole = WHOLE[`${name} ${attribute} ${window.width}`]?.(view) ?? [];
            expect.soft(await screenFaults(view, [...["Record", "Release"].map((each) => view.getByRole("button", { name: each, exact: true })), ...whole]), where).toEqual([]);
          }
        }
        if (name === "Rivale") {
          expect.soft(await beamOrder(view), "the order in Beam").toEqual(RIVALE_BEAM);
          const [one, two] = await Promise.all(["Prism", "Prism 2"].map((each) => boxOf(programmer.getByRole("radiogroup", { name: each, exact: true }))));
          expect.soft(two.y, "the prism buttons are in 1 stack").toBeGreaterThanOrEqual(one.y + one.height);
        }
      }
      await LIGHT[walk]?.(desk);
    });
  });
}

const OWN_LINES = `# My controls
control 32 Frame rotation in Beam moves "all blade rotation" as fader from 0 to 100 %
control 21 Frost in Beam moves Frost as slider from 0 to 100 %
`;
const withLine = onRig.extend({
  ownControls: async ({}, use, testInfo) => {
    const file = testInfo.outputPath("controls.txt");
    writeFileSync(file, OWN_LINES);
    await use(file);
  },
});

withLine.describe("the own lines of the operator", () => {
  withLine.use({ walk: "rental" });
  withLine(
    "1 line of text gives the operator the fader Frame rotation, from the press to the DMX value and the cue. A wrong line changes nothing, and the view Engine names it. With no such line the cue keeps the value, the output leaves it out, and the view Engine names the number",
    { tag: ["@ALL-FADERS"] },
    async ({ desk, show, reopen, ownControls }, testInfo) => {
      withLine.slow();
      const { page, programmer, expectHeld } = desk;
      await selectOnly(desk, ["Rivale"]);
      await faderTo(programmer, "Frame rotation", 25);
      await expectHeld("rest", "Frame rotation 25%", { Rivale: { 41: 64 } });
      await faderTo(programmer, "Frost", 30);
      await expectHeld("rest", "Frost of the desk", { Rivale: { 31: 76, 41: 64 } });
      await record(desk, 1);
      await expectHeld("rest", "Record", { Rivale: { 31: 76, 41: 64 } });
      await expect(await rulesOf(page, /^Fixture controls, line 3: ./), "the wrong line").toHaveCount(1);
      await expect(await rulesOf(page, /^Fixture controls.*\b32\b/), "a number with a line").toHaveCount(0);

      /** The frost and the turn of the blades of the Rivale after Go in a new engine with the show file. The engine saves the show again. */
      const goIn = async (name: string, controls?: string) => {
        const saved = testInfo.outputPath(`${name}.bossylights`);
        copyFileSync(last, saved);
        last = saved;
        const { engine, clock } = await reopen(saved, controls);
        await page.goto(`/?engine=ws://${engine}/api`);
        await expect(page.getByTestId("status")).toHaveText("connected");
        await useLayout(page, "Show");
        if ((await stackOf(page, 1).getAttribute("aria-pressed")) === "false") await press(page, 1, true);
        await clock.advance(NEXT_FRAMES_MS);
        const { bytes } = await sent(engine, 2);
        expect(await send(engine, { SetColourPalette: { name: `Saved ${name}`, red: 0, green: 65535, blue: 0 } })).toBe("Accepted");
        await afterFile(saved, () => readFileSync(saved, "utf8")).toContain(`Saved ${name}`);
        return [bytes[59], bytes[69]];
      };
      await afterFile(show, () => readFileSync(show, "utf8")).toContain("Cue stack 1");
      let last = show;
      expect(await goIn("without"), "with no line the blades stay in the middle").toEqual([76, 128]);
      await expect(await rulesOf(page, /^Fixture controls.*\b32\b/), "the number of the cue with no line").toHaveCount(1);
      expect(await goIn("with", ownControls), "the line is back").toEqual([76, 64]);
    },
  );
});

/** The lines of the tab Rules of the view Engine with the text `text`. */
async function rulesOf(page: Page, text: RegExp) {
  const layout = barOf(page).getByRole("button", { name: "Engine", exact: true });
  await layout.click();
  await expect(layout).toHaveAttribute("aria-pressed", "true");
  const view = page.getByRole("region", { name: "Engine", exact: true });
  const tab = view.getByRole("button", { name: "Rules", exact: true });
  if ((await tab.getAttribute("aria-pressed")) !== "true") await tab.click();
  await expect(tab).toHaveAttribute("aria-pressed", "true");
  await expect(view.getByRole("textbox", { name: "Rules and views", exact: true })).toHaveCount(1);
  return view.getByRole("listitem").filter({ hasText: text });
}

/** Removes Flat 1 in the Patch at the second press. */
async function removeFlat1(page: Page) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch", exact: true });
  await patch.getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: "1/110", exact: true }).click();
  await patch.getByRole("button", { name: "Remove fixture", exact: true }).click();
  await againOf(patch, "Flat 1").click();
  await expect(againOf(patch, "Flat 1")).toHaveCount(0);
}
