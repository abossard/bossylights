import type { Locator, Page } from "@playwright/test";
import type { Command, StoredLayout } from "../../ui/src/engine-api.ts";
import { expect, GARAGE, RETRY_MS, test } from "../engine";
import { createSocket } from "node:dgram";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { framePeriod, query, request, send, sent } from "../api";
import { expectFade, expectValue, frameAfter, timeOf } from "../checks";
import { latePictures, recordCommands, sentBy } from "../commands";
import { execute as executeOf, inOptions, stack as stackOf, toggle as toggleStack } from "../cue-stacks";
import { changes, expectShown, type Lit, litOf } from "../delta";
import { canvasOf3D, countDraws, drawnAs, drawsOf, EDGE_PX, edgeOf, editRoom, editRoomOf, enlarge, expectSegments, fieldIn, isRed as isRedPoint, litOn, pictureOf, placeXOf, pointsIn, pressIn, pressKeys, putAt, redLight, rednessOf, redOf, roomButtonOf, roomFieldOf, rowsIn, runsIn, segmentsIn, selectOnly, setChannelsOf, stripFieldsOf, stripIn, stripLengthOf, toggleStrip, typeAll, typeIn, typeX } from "../draws-3d";
import { arranging, ATTRIBUTES, attributesOf, averagesOf, barControls, barOf, boxOf, channelOf, checkLayout, coloursOf, DRAWING, expectHeldMark, expectHeldThumbs, PAPER_FILL, pixelsAt, pressUndo, programmerOf, setChannels, showAttribute, toolsOf, undoOf, useLayout } from "../layout";
import { ROW_BY_ROW } from "../rigs";
import { afterEngine, afterFile, afterRequests, fitted, settled } from "../settled";
import { expectMasters, expectPast, pressChannel } from "../why";

const OUTPUT = 12;
const DIMMER ={ maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };

// W1b (Q51): the operator patches one dimmer from the fixture library and sets its intensity to full in the programmer.
// The Mover of the garage rig (Q58) is at 1/1 to 1/23, so the dimmer goes to the free address 1/24.
// The debug mode of the output (Q50) shows 255 at 1/24, the Mover at rest (5 at 1/21), and 0 on each other channel of universe 1.
const ADDRESS = 24;
// PATCH-QUANTITY (owner, 2026-12-22): then the operator types the Name Dimmer and the Quantity 4, and adds 4 dimmers with one press. At 1/80 they do not fit,
// because the Strobe is at 1/81 to 1/87: the desk adds none and names the Strobe. At 1/88 it adds Dimmer 1 to Dimmer 4, and the address moves to the next free place each time.
// Dimmer 3 at full gives 255 at 1/90 and changes no other channel. The operator changes its name to Left in the Fixture options, and each view shows the name.
// 2 more dimmers get the names Dimmer 5 and Dimmer 6: the numbers go on after the highest one in use.
// When the desk refuses a press for its address or its universe, the text says what to do, and nothing changes.
const NAME = "Dimmer";
/** The first address of the 4 dimmers. Dimmer 3 is at 1/90. */
const ROW = 88;
const THIRD = ROW + 2;

/** Presses on Add fixture that the desk refuses, and what the text says. A PAR has one DMX line, so it cannot go from 6/510 to 7/2. */
const REFUSED = [
  { type: { maker: "MARQ", model: "Colormax Par64", mode: "5-Channel" }, universe: 6, address: 510, says: "Select another address" },
];

/** Each channel from universe 1 that is not 0. */
test("patch one dimmer at universe 1, address 24, set its intensity to full: the output sends 255 at 1/24. Add 4 dimmers with one press and set the third to full: only its channel changes, and each view shows its new name", { tag: ["@PATCH-DIMMER", "@WIRE-FIELDS", "@PATCH-RIG", "@PATCH-QUANTITY"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  let output: number | undefined;
  let fixture: number | undefined;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of W1a, set before the item. A fixed number: the first free number of the UI races with W1a.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
    output = OUTPUT;
    await useLayout(page, "Outputs");
    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.getByTestId(`debug-${OUTPUT}`);
    await expect(debug).toHaveCount(1);

    await useLayout(page, "Patch");
    // Patch: the dimmer from the fixture library, in its mode with one channel, at universe 1, address 24.
    const patch = page.getByRole("region", { name: "Patch" });
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByLabel("Universe", { exact: true }).fill("1");
    await patch.getByLabel("Address", { exact: true }).fill(String(ADDRESS));
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: DIMMER.model })).toHaveCount(1);

    // PATCH-QUANTITY: the address moves to the next free place. The garage rig uses 1/25 to 1/79, so it is 1/80.
    const address = patch.getByLabel("Address", { exact: true });
    await expect(address).toHaveValue("80");
    await expect(patch.getByLabel("Universe", { exact: true })).toHaveValue("1");

    // The engine has the fixture that the operator patched, at 1/24.
    const patched = (await query(ENGINE)).patch.filter((p) => p.maker === DIMMER.maker && p.model === DIMMER.model);
    expect(patched.map(({ mode, universe, address }) => ({ mode, universe, address }))).toEqual([{ mode: DIMMER.mode, universe: 1, address: ADDRESS }]);
    fixture = patched[0].fixture;

    await useLayout(page, "Programmer");
    // Programmer: select the fixture, then set its intensity to full.
    const programmer = programmerOf(page);
    await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    await useLayout(page, "Outputs");
    // The debug mode of the output: 255 at 1/24, 5 at 1/21, 0 on each other channel of universe 1.
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, OUTPUT);
        return { first, full: bytes.length >= 512, at24: bytes[ADDRESS - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at24: 255, at21: 5, lit: 2 });
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");

    // PATCH-QUANTITY: the operator adds 4 dimmers at 1/80. The Strobe uses 1/81 to 1/87, so the first dimmer is on 1/80 and each other one on the next free place. Undo takes the 4 dimmers back.
    const bytes = async () => (await sent(ENGINE, OUTPUT)).bytes;
    const [rig, alone] = [(await query(ENGINE)).patch, await bytes()];
    /** The dimmers with a number in the Patch: the engine, the universe grid and the list have the fixture of `names` at each address, and the Address field has `next`. */
    const cell = (channel: number) => patch.getByRole("gridcell", { name: `1/${channel}`, exact: true });
    const lineOf = (name: string, at: number) => patch.getByRole("listitem").filter({ hasText: `${name}, ${DIMMER.maker} ${DIMMER.model}, ${DIMMER.mode}, 1/${at}` });
    const expectDimmers = async (names: Record<number, string>, next: number) => {
      await afterEngine(async () => (await query(ENGINE)).patch.slice(rig.length).map(({ name, model, mode, universe, address, channels }) => ({ name, model, mode, universe, address, channels }))).toEqual(
        Object.entries(names).map(([at, name]) => ({ name, model: DIMMER.model, mode: DIMMER.mode, universe: 1, address: Number(at), channels: 1 })),
      );
      for (const [at, name] of Object.entries(names)) {
        await expect(cell(Number(at))).toHaveAttribute("data-fixture", name);
        await expect(lineOf(name, Number(at))).toHaveCount(1);
      }
      await expect(patch.getByRole("alert")).toHaveCount(0);
      await expect(address).toHaveValue(String(next));
    };
    await useLayout(page, "Patch");
    const quantity = patch.getByLabel("Quantity", { exact: true });
    const add = patch.getByRole("button", { name: "Add fixture" });
    await patch.getByLabel("Name", { exact: true }).fill(NAME);
    await expect(quantity).toHaveValue("1");
    await quantity.fill("4");
    await add.click();
    await expectDimmers({ 80: "Dimmer 1", 88: "Dimmer 2", 89: "Dimmer 3", 90: "Dimmer 4" }, 91);
    expect(await bytes()).toEqual(alone);
    await pressUndo(page);
    await expectDimmers({}, 91);
    await afterEngine(async () => (await query(ENGINE)).patch).toEqual(rig);

    // The same press at 1/88 adds the 4 dimmers one after the other. They are at rest, so no channel changes.
    await patch.getByLabel("Name", { exact: true }).fill(NAME);
    await quantity.fill("4");
    await address.fill(String(ROW));
    await add.click();
    await expectDimmers({ 88: "Dimmer 1", 89: "Dimmer 2", 90: "Dimmer 3", 91: "Dimmer 4" }, 92);
    expect(await bytes()).toEqual(alone);

    // Programmer: select Dimmer 3 and set its intensity to full. The first dimmer has its value, so this press starts a new selection. 1/90 goes from 0 to 255, and no other channel changes.
    await useLayout(page, "Programmer");
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    await fixtures.getByRole("button", { name: "Dimmer 3", exact: true }).click();
    await expect(fixtures.getByRole("button", { name: patched[0].name, exact: true })).toHaveAttribute("aria-pressed", "false");
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await afterEngine(async () => changes(litOf(1, alone), litOf(1, await bytes()))).toEqual({ [`1/${THIRD}`]: 255 });
    await useLayout(page, "Outputs");
    await expectShown(debug, { [`1/${THIRD}`]: 255, [`1/${ADDRESS}`]: 255 });

    // Fixture options: change the name of Dimmer 3 to Left. The grid, the list, the title of the options, the Programmer and Why show it, and no channel changes.
    const third = await bytes();
    await useLayout(page, "Patch");
    await cell(THIRD).click();
    await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
    const name = patch.getByRole("region", { name: "Options of Dimmer 3", exact: true }).getByLabel("Name", { exact: true });
    await expect(name).toHaveValue("Dimmer 3");
    await name.fill("Left");
    await name.press("Enter");
    await expect(patch.getByRole("region", { name: "Options of Left", exact: true }).getByText(`Left, 1/${THIRD}`, { exact: true })).toBeVisible();
    await expectDimmers({ 88: "Dimmer 1", 89: "Dimmer 2", 90: "Left", 91: "Dimmer 4" }, THIRD);
    await expect(page.getByRole("region", { name: "Why", exact: true }).getByLabel("Fixture", { exact: true })).toHaveText("Left");
    await useLayout(page, "Programmer");
    await expect(fixtures.getByRole("button", { name: "Left", exact: true })).toHaveCount(1);
    await expect(fixtures.getByRole("button", { name: "Dimmer 3", exact: true })).toHaveCount(0);
    await afterEngine(bytes).toEqual(third);

    // Add 2 more dimmers at 1/92: Dimmer 5 and Dimmer 6. The Name field still has Dimmer.
    await useLayout(page, "Patch");
    await quantity.fill("2");
    await address.fill("92");
    await add.click();
    await expectDimmers({ 88: "Dimmer 1", 89: "Dimmer 2", 90: "Left", 91: "Dimmer 4", 92: "Dimmer 5", 93: "Dimmer 6" }, 94);
    expect(await bytes()).toEqual(third);

    // One fixture that the desk refuses: the text says what to do. The patch and the output do not change.
    const universe = patch.getByLabel("Universe", { exact: true });
    const alert = patch.getByRole("alert");
    const full = (await query(ENGINE)).patch;
    await quantity.fill("1");
    for (const { type, universe: at, address: channel, says } of REFUSED) {
      await patch.getByLabel("Fixture type", { exact: true }).fill(type.model);
      await patch.getByRole("option", { name: `${type.maker} ${type.model}` }).click();
      await patch.getByRole("radio", { name: new RegExp(`^${type.mode}`) }).first().click();
      await universe.fill(String(at));
      await address.fill(String(channel));
      await add.click();
      await expect(alert).toContainText(says);
    }

    // Move Left to universe 9: the text gives the number of universes of the desk.
    await universe.fill("9");
    await patch.getByRole("button", { name: "Move fixture", exact: true }).click();
    await expect(alert).toContainText("8 universes");
    await afterEngine(async () => (await query(ENGINE)).patch).toEqual(full);
    expect(await bytes()).toEqual(third);
  } finally {
    if (fixture !== undefined) {
      await send(ENGINE, { ReleaseIntensity: { target: { Fixture: { fixture } } } });
      await send(ENGINE, { Unpatch: { fixtures: [fixture] } });
    }
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    udp.close();
  }
});

/** The faders of a view: the name of each with its most, or with a list when more than one fader has this name. */
type Faders = Record<string, number | number[]>;

/** The desk in the layout Programmer with the output of the universes 1 and 2 to `to`: its views, the presses of the operator and the checks of the two tests of the Programmer. */
async function programmerDesk(page: Page, engine: string, to: string) {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: [1, 2], rate: null } })).toBe("Accepted");
  const lit = async () => litOf(1, (await sent(engine, OUTPUT)).bytes);
  let last = await lit();
  /** The channels at the output that changed since the check before, each with its value. Then the page shows that frame. */
  const expectOutput = async (changed: Lit, why: string) => {
    await afterEngine(async () => changes(last, await lit()), { message: why }).toEqual(changed);
    last = await lit();
    await settled(page);
  };

  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer", exact: true });
  const selection = page.getByRole("region", { name: "Fixture selection", exact: true });
  const groups = selection.getByRole("group", { name: "Groups", exact: true });
  const fixtures = selection.getByRole("group", { name: "Fixtures", exact: true });
  const search = selection.getByRole("searchbox", { name: "Search", exact: true });
  const buttonIn = (row: Locator, name: string) => row.getByRole("button", { name, exact: true });
  const press = async (button: Locator) => {
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  };
  /** Sets the fader `name` of the Programmer with `key`: End for the most, Home for 0, PageDown for 10 less, PageUp for 10 more. The fader then shows `value`. */
  const setFader = async (name: string, value: number, ...keys: string[]) => {
    const fader = programmer.getByRole("slider", { name, exact: true });
    await fader.focus();
    for (const key of keys) {
      await fader.press(key);
      await settled(page);
    }
    await expect(fader).toHaveAttribute("aria-valuenow", String(value));
  };
  /** The faders of the Programmer, each with its most in the unit of the attribute. */
  const expectFaders = async (most: Faders) => {
    for (const [name, each] of Object.entries(most)) await expect(programmer.getByRole("slider", { name, exact: true })).toHaveCount([each].flat().length);
    const shown = await programmer.getByRole("slider").evaluateAll((all) => all.map((fader) => `${fader.getAttribute("aria-label")} ${fader.getAttribute("aria-valuemax")}`));
    expect(shown.sort()).toEqual(Object.entries(most).flatMap(([name, each]) => [each].flat().map((top) => `${name} ${top}`)).sort());
  };
  /** Selects only `fixture` in the Programmer and makes it red at full. */
  const makeRed = async (fixture: string) => {
    const selected = fixtures.getByRole("button", { pressed: true });
    while ((await selected.count()) > 0) {
      await selected.first().click();
      await settled(page);
    }
    await press(buttonIn(fixtures, fixture));
    await showAttribute(page, "Colour");
    await setFader("Red", 100, "End");
    await showAttribute(page, "Intensity");
    await setFader("Intensity", 100, "End");
  };
  return { programmer, selection, groups, fixtures, search, buttonIn, press, setFader, makeRed, expectFaders, expectOutput, lit };
}

/** A spot with a zoom at its channel 15 and an effect channel at its channel 16. */
const SPOT = { maker: "American DJ", model: "Focus Spot 4Z", mode: "18 Channel" };
/** Its shutter is open at rest. */
const SPOT_AT_REST: Lit = { "1/107": 32 };
/** Its faders in Beam: the zoom, the focus, the speed of pan and tilt, and each strobe and each rotation of its wheels and its two prisms, by the name of the capability. */
const SPOT_BEAM: Faders = {
  Zoom: 100, Focus: 100, "Pan/Tilt Speed": 100, "Strobing Fast-Slow": 100, "Pulse Strobing Slow-Fast": 100, "Random Strobing Slow-Fast": 100,
  "Color Wheel Clockwise Rotation Fast-Slow": 100, "Color Wheel Counter Clockwise Rotation Slow-Fast": 100,
  "Gobo Wheel Clockwise Rotation Fast-Slow": 100, "Gobo Wheel Counter-Clockwise Rotation Slow-Fast": 100,
  "Gobo Rotation Clockwise Fast-Slow": 100, "Gobo Rotation Counter-Clockwise Slow-Fast": 100,
  "Clockwise Rotation Fast-Slow": [100, 100], "Counter-Clockwise Rotation Slow-Fast": [100, 100],
};

/** The Red of each of the 80 pixels of the LED Matrix line 1, 2/1 to 2/320, at `value`. */
const lineRed = (value: number): Lit => Object.fromEntries(Array.from({ length: 80 }, (_, pixel): [string, number] => [`2/${4 * pixel + 1}`, value]));

// PROGRAMMER-LAYOUT (owner, 2026-12-11 and 2026-12-14; desk layout rounds 2 and 3): the layout Programmer has the Programmer, Attribute and the Fixture selection.
// The Fixture selection has the groups, then the fixtures, and the search at the left. The button of a group or a fixture shows its colour and its intensity at the output,
// and a pink mark while the programmer holds a value of it. The selection, the values of the programmer and the output are three things:
// a fixture that is not selected keeps its mark, and with the Grand Master at 0 its picture is dark and the mark stays.
// Attribute has the seven attributes, and the Programmer shows the selected one in real units: intensity and colour in percent, pan and tilt in degrees beside the XY pad, and a gobo by its name.
// The 2D preview in the Programmer shows each pixel panel as a line of pixels and each other fixture as a disc, and each selected fixture has a paper edge.
// The search finds a fixture, a group or a palette by its name. A palette that it finds works as its palette button.
test("press Mover in the Fixture selection and set Intensity to full: the output sends 255 at 1/6 and 1/14. Then set each attribute of a fixture, a group and a strip: only their channels change, and the buttons and the 2D preview show the output", { tag: ["@PROGRAMMER-LAYOUT"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  try {
    const { programmer, selection, groups, fixtures, search, buttonIn, press, setFader, expectFaders, expectOutput } = await programmerDesk(page, ENGINE, `127.0.0.1:${udp.address().port}`);
    const [mover, strobe, line] = ["Mover", "Strobe", "LED Matrix line 1"].map((name) => buttonIn(fixtures, name));
    const palettesIn = (row: Locator, name: string) => row.getByRole("group", { name, exact: true });
    /** The colour of the live picture of each button of `buttons`. */
    const looksOf = (...buttons: Locator[]) => averagesOf(page, buttons.map((button) => button.getByTestId("look")));
    const isRed = ([red, green, blue]: number[]) => red > 2 * green && red > 2 * blue;

    // The rig: one button for each fixture, no group, and Intensity is the first attribute.
    const rig = (await query(ENGINE)).patch.map(({ name }) => name);
    await expect(fixtures.getByRole("button")).toHaveCount(rig.length);
    for (const name of rig) await expect(buttonIn(fixtures, name)).toHaveCount(1);
    await expect(groups.getByRole("button")).toHaveCount(0);
    await expect(attributesOf(page)).toHaveText([...ATTRIBUTES]);
    await expect(attributesOf(page).and(page.locator('[aria-selected="true"]'))).toHaveText("Intensity");
    await expectHeldMark(mover, false, "at the start");
    const [dark] = await looksOf(mover);

    // The first proof: Mover, then Intensity at full.
    await press(mover);
    await expectFaders({ Intensity: 100 });
    await setFader("Intensity", 100, "End");
    await expectOutput({ "1/6": 255, "1/14": 255 }, "the Mover at full");
    await expect(mover).toContainText("100%");
    await expectHeldMark(mover, true, "after Intensity 100%");

    // Colour, then Intensity at 50%: the picture of the button is red, and then a darker red.
    await showAttribute(page, "Colour");
    await expectFaders({ Red: 100, Green: 100, Blue: 100, White: 100 });
    await setFader("Red", 100, "End");
    await expectOutput({ "1/8": 18, "1/16": 255 }, "Red 100% on the Mover");
    const [full] = await looksOf(mover);
    expect(isRed(full), `the picture of the Mover is red: ${full}`).toBe(true);
    // The engine decodes the light: the two heads of the Mover, each with its colour at its level. The window shows it and decodes no channel.
    const lightOfMover = async () => {
      const reply = await request(ENGINE, "Lights");
      const light = typeof reply === "object" && "Lights" in reply ? reply.Lights.fixtures.find(({ fixture }) => fixture === 1) : undefined;
      return { rgb: light?.rgb, percent: light?.percent };
    };
    expect(await lightOfMover()).toEqual({ rgb: [255, 0, 0, 255, 0, 0], percent: 100 });
    await showAttribute(page, "Intensity");
    await setFader("Intensity", 50, ...Array.from({ length: 5 }, () => "PageDown"));
    await expectOutput({ "1/6": 128, "1/14": 128 }, "the Mover at 50%");
    await expect(mover).toContainText("50%");
    const [half] = await looksOf(mover);
    expect(await lightOfMover()).toEqual({ rgb: [128, 0, 0, 128, 0, 0], percent: 50 });
    expect(half[0], "the picture of the Mover at 50% is darker than at 100%").toBeLessThan(full[0]);
    expect(half[0], "the picture of the Mover at 50% is lighter than at rest").toBeGreaterThan(dark[0]);

    // Palettes: store the colour of the Mover as Warm.
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill("Warm");
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(buttonIn(palettesIn(programmer, "Colour palettes"), "Warm")).toHaveCount(1);

    // The Strobe starts a new selection. The programmer still holds the Mover: its mark stays, also while the Grand Master at 0 makes it dark.
    await press(strobe);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await settled(page);
    await expectHeldMark(mover, true, "while the Mover is not selected");
    await expectHeldMark(strobe, false, "while the Strobe is selected and has no value");
    const grandMaster = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
    await grandMaster.press("Home");
    await expectOutput({ "1/6": 0, "1/14": 0 }, "the Grand Master at 0");
    await expect(mover).toContainText(/(^|\D)0%/);
    expect(await lightOfMover(), "the light has the Grand Master").toEqual({ rgb: [0, 0, 0, 0, 0, 0], percent: 0 });
    await expectHeldMark(mover, true, "with the Grand Master at 0");
    await expect(strobe).toHaveAttribute("aria-pressed", "true");
    expect((await looksOf(mover))[0][0], "the picture of the Mover is dark with the Grand Master at 0").toBeLessThan(half[0]);
    await grandMaster.press("End");
    await expectOutput({ "1/6": 128, "1/14": 128 }, "the Grand Master at 100%");

    // Colour has a palette button for each colour palette, and no position palette.
    await showAttribute(page, "Colour");
    await expect(palettesIn(programmer, "Position palettes")).toHaveCount(0);
    await buttonIn(palettesIn(programmer, "Colour palettes"), "Warm").click();
    await expectOutput({ "1/81": 255 }, "Warm on the Strobe");
    await expect(programmer.getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "100");
    await expectHeldMark(strobe, true, "after Warm");
    expect(isRed((await looksOf(strobe))[0]), "the picture of the Strobe is red").toBe(true);

    // The group Side with the Mover and the Strobe. The row of the groups is above the row of the fixtures, and the search is at the left of the two.
    await press(mover);
    await press(strobe);
    await programmer.getByLabel("Group name", { exact: true }).fill("Side");
    await programmer.getByRole("button", { name: "Store group", exact: true }).click();
    const side = buttonIn(groups, "Side");
    await expect(groups.getByRole("button")).toHaveCount(1);
    await checkLayout(page, "the Fixture selection with a group");
    const [searchBox, groupsBox, fixturesBox, sideBox, moverBox] = await Promise.all([search, groups, fixtures, side, mover].map(boxOf));
    expect(sideBox.y + sideBox.height, "the groups are above the fixtures").toBeLessThanOrEqual(moverBox.y);
    for (const row of [groupsBox, fixturesBox]) expect(searchBox.x + searchBox.width, "the search is at the left").toBeLessThanOrEqual(row.x);

    // A press on Side selects its two fixtures. Its picture is red, and the 2D preview has a mark on these two only.
    await press(side);
    for (const name of rig) await expect(buttonIn(fixtures, name)).toHaveAttribute("aria-pressed", String(["Mover", "Strobe"].includes(name)));
    await settled(page);
    await expectHeldMark(side, true, "while the programmer holds the Mover and the Strobe");
    expect(isRed((await looksOf(side))[0]), "the picture of Side is red").toBe(true);
    const preview = programmer.getByRole("group", { name: "2D preview", exact: true });
    const drawn = (name: string) => preview.locator(`[data-fixture="${name}"]`);
    await expect(preview.locator("[data-fixture]")).toHaveCount(rig.length);
    const expectPreviewMarks = async (selected: string[]) => {
      for (const name of rig) expect((await coloursOf(drawn(name)))[0].edge.join() === PAPER_FILL.join(), `the 2D preview has a mark on ${name}`).toBe(selected.includes(name));
    };
    await expectPreviewMarks(["Mover", "Strobe"]);
    for (const name of rig) {
      const { width, height } = await boxOf(drawn(name));
      if (name.startsWith("LED Matrix line")) expect(width, `${name} is a line of pixels`).toBeGreaterThan(4 * height);
      else expect(Math.abs(width - height), `${name} is a disc`).toBeLessThanOrEqual(1);
    }
    await showAttribute(page, "Intensity");
    const [dim] = await looksOf(side);
    await setFader("Intensity", 100, "End");
    await expectOutput({ "1/6": 255, "1/14": 255 }, "Side at full");
    expect((await looksOf(side))[0][0], "the picture of Side at 100% is lighter than at 50%").toBeGreaterThan(dim[0]);
    const record = programmer.getByRole("button", { name: "Record", exact: true });
    for (const seen of [preview, record]) await expect(seen).toBeInViewport({ ratio: 1 });
    const [previewBox, recordBox] = await Promise.all([preview, record].map(boxOf));
    expect(Math.max(previewBox.y, recordBox.y), "the 2D preview is beside Record, not above it").toBeLessThan(Math.min(previewBox.y + previewBox.height, recordBox.y + recordBox.height));

    // Position: the XY pad and the faders in degrees. The middle of the pad is the middle of the travel. A position palette gives it back.
    await press(mover);
    await expect(strobe).toHaveAttribute("aria-pressed", "false");
    await expectPreviewMarks(["Mover"]);
    await showAttribute(page, "Position");
    await expectFaders({ Pan: 540, Tilt: 190 });
    await expect(palettesIn(programmer, "Colour palettes")).toHaveCount(0);
    await programmer.getByRole("application", { name: /^XY pad/ }).click();
    await expectOutput({ "1/1": 128, "1/3": 128 }, "the middle of the XY pad");
    await expect(programmer.getByRole("slider", { name: "Pan", exact: true })).toHaveAttribute("aria-valuenow", "270");
    await expect(programmer.getByRole("slider", { name: "Tilt", exact: true })).toHaveAttribute("aria-valuenow", "95");
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill("Middle");
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await showAttribute(page, "Position");
    await setFader("Pan", 0, "Home");
    await expectOutput({ "1/1": 0 }, "Pan at 0°");
    await buttonIn(palettesIn(programmer, "Position palettes"), "Middle").click();
    await expectOutput({ "1/1": 128 }, "the position palette Middle");
    await setFader("Pan", 0, "Home");
    await expectOutput({ "1/1": 0 }, "Pan at 0° again");
    await search.fill("mid");
    const found = selection.getByRole("group", { name: "Palettes", exact: true });
    await expect(found.getByRole("button")).toHaveCount(1);
    await buttonIn(found, "Middle").click();
    await expectOutput({ "1/1": 128 }, "the position palette Middle from the search");
    await search.fill("");

    // Beam: the third gobo of the first gobo wheel of the Mover has the values 24 to 31.
    await showAttribute(page, "Beam");
    await programmer.getByRole("radiogroup", { name: "Static gobo", exact: true }).getByRole("radio", { name: "Gobo 3", exact: true }).click();
    await expectOutput({ "1/9": 27 }, "Gobo 3 on the Mover");

    // The search finds a fixture, a palette and a group. Warm goes to the strip that the first search found.
    await search.fill("line 1");
    await expect(fixtures.getByRole("button")).toHaveCount(1);
    await expect(groups.getByRole("button")).toHaveCount(0);
    await press(line);
    await showAttribute(page, "FX");
    await expect(programmer.getByText("This fixture has no FX", { exact: true })).toBeVisible();
    await search.fill("WAR");
    await expect(fixtures.getByRole("button")).toHaveCount(0);
    await expect(found.getByRole("button")).toHaveCount(1);
    await buttonIn(found, "Warm").click();
    await expectOutput(lineRed(255), "Warm on the LED Matrix line 1");
    const [red, other] = await averagesOf(page, ["LED Matrix line 1", "LED Matrix line 2"].map(drawn));
    expect(isRed(red), `the 2D preview shows the pixels of line 1 in red: ${red}`).toBe(true);
    expect(isRed(other), `the 2D preview shows the pixels of line 2 dark: ${other}`).toBe(false);
    await search.fill("side");
    await expect(side).toHaveCount(1);
    await expect(fixtures.getByRole("button")).toHaveCount(0);
    await search.fill("");
    await expect(fixtures.getByRole("button")).toHaveCount(rig.length);
    await expect(found.getByRole("button")).toHaveCount(0);
    await expect(line).toHaveAttribute("aria-pressed", "true");

    // Release lets go of the strip only: its mark goes, and the Mover and the Strobe keep theirs.
    await expectHeldMark(line, true, "after Warm");
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput(lineRed(0), "Release of the LED Matrix line 1");
    await expectHeldMark(line, false, "after Release");
    for (const button of [mover, strobe, side]) await expectHeldMark(button, true, "after Release of the LED Matrix line 1");

    // Two more fixtures: a spot with a zoom and an effect channel at 1/100, and a pixel panel of 16 columns and 4 rows at 2/321.
    expect(await send(ENGINE, { Patch: { name: "Spot", ...SPOT, at: { universe: 1, address: 100 } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
    expect(await send(ENGINE, { PatchPanel: { name: "Panel", panel: { columns: 16, rows: 4, color: "Rgb", wiring: ROW_BY_ROW }, at: { universe: 2, address: 321 }, quantity: 1 } })).toEqual({ Patched: { fixture: expect.any(Number) } });
    await expectOutput(SPOT_AT_REST, "the Spot and the Panel at rest");
    await expect(fixtures.getByRole("button")).toHaveCount(rig.length + 2);
    await expect(preview.locator("[data-fixture]")).toHaveCount(rig.length + 2);

    // Beam has the zoom in percent. Release gives the zoom back, and the mark goes.
    const spot = buttonIn(fixtures, "Spot");
    await press(spot);
    await showAttribute(page, "Beam");
    await expectFaders(SPOT_BEAM);
    await setFader("Zoom", 100, "End");
    await expectOutput({ "1/114": 255 }, "the zoom of the Spot at 100%");
    await expectHeldMark(spot, true, "after Zoom 100%");
    await setFader("Zoom", 90, "PageDown");
    await expectOutput({ "1/114": 230 }, "the zoom of the Spot at 90%");
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput({ "1/114": 0 }, "Release of the Spot");
    await expectHeldMark(spot, false, "after Release of the Spot");

    // FX has the effect channel of the Spot, with the value at the output.
    await showAttribute(page, "FX");
    await expect(programmer.getByText("This fixture has no FX", { exact: true })).toHaveCount(0);
    expect(await send(ENGINE, { SetChannel: { channel: { universe: 1, address: 115 }, value: 60 } })).toBe("Accepted");
    await expectOutput({ "1/115": 60 }, "the effect channel of the Spot");
    await expect(programmer.getByRole("listitem").filter({ hasText: "Dim curves" })).toContainText("60");

    // The 2D preview shows the rows of the Panel: red in the first row only, and then in the left half only.
    const panel = drawn("Panel");
    const rowsAndColumns = async () => {
      const { x, y, width, height } = await panel.evaluate((picture) => {
        const box = picture.getBoundingClientRect();
        return { x: box.x + picture.clientLeft, y: box.y + picture.clientTop, width: picture.clientWidth, height: picture.clientHeight };
      });
      const at = (column: number, row: number): [number, number] => [Math.round(x + ((column + 0.5) * width) / 16), Math.round(y + ((row + 0.5) * height) / 4)];
      return (await pixelsAt(page, [at(1, 0), at(14, 0), at(1, 3), at(14, 3)])).map(isRed);
    };
    const redPixels = async (value: number, pixels: number[]) => {
      for (const pixel of pixels) expect(await send(ENGINE, { SetChannel: { channel: { universe: 2, address: 321 + 3 * pixel }, value } })).toBe("Accepted");
      await expectOutput(Object.fromEntries(pixels.map((pixel) => [`2/${321 + 3 * pixel}`, value])), `${pixels.length} red pixels of the Panel at ${value}`);
      return rowsAndColumns();
    };
    await panel.scrollIntoViewIfNeeded();
    const firstRow = Array.from({ length: 16 }, (_, column) => column);
    const leftHalf = [0, 1, 2, 3].flatMap((row) => Array.from({ length: 8 }, (_, column) => 16 * row + column));
    expect(await redPixels(255, firstRow), "red in the first row").toEqual([true, true, false, false]);
    await redPixels(0, firstRow);
    expect(await redPixels(255, leftHalf), "red in the left half").toEqual([true, false, true, false]);
  } finally {
    udp.close();
  }
});

// VISUALIZER-LIVE (owner, 2026-12-11 and 2026-12-21): the layout Show has the Visualizer. It shows each fixture of the rig at the light of the output, in rows by group.
// The Mover holds red and is dark. The operator sets its intensity to full: 1/6 and 1/14 go from 0 to 255, and the Mover turns red in the Visualizer. The Grand Master makes it dark and red again while the Visualizer shows.
// A fixture is in the row of the first group that has it, and a fixture with no group is in the last row. The view says which values are estimates, and its head has the frames per second and the frame time.
test("set the red Mover to full: the output sends 255 at 1/6 and 1/14, and the Mover turns red in the Visualizer. Each of the 9 fixtures shows there with and without a group", { tag: ["@VIEW-2D"] }, async ({ page, reopen, network }, testInfo) => {
  // The file of the Ball gives no travel of its pan and its tilt, so the engine takes an estimate. The library of today does not have this model, or the show takes its travel from there.
  const show = JSON.parse(readFileSync(GARAGE, "utf8"));
  const ball = show.modes["Stairville / Beam Ball 100 Quad LED / 49-Channel"];
  ball.model += " with no travel";
  ball.mode.degrees = null;
  const file = testInfo.outputPath("no-travel.bossylights");
  writeFileSync(file, JSON.stringify(show));
  const { engine: ENGINE } = await reopen(file);
  const { address } = await network.plug("Strip");
  const { fixtures, buttonIn, press, setFader, expectOutput } = await programmerDesk(page, ENGINE, address);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const rig = (await query(ENGINE)).patch;
  const named = (...names: string[]) => names.sort();
  /** The rows from the top: the name of each one, and the names of its fixtures. */
  const rows = () =>
    view.locator("[data-fixture]").evaluateAll((pictures) => {
      const rows: Array<[row: string, fixtures: string[]]> = [];
      for (const picture of pictures) {
        const name = picture.closest('[role="group"]')?.getAttribute("aria-label") ?? "";
        if (rows.at(-1)?.[0] !== name) rows.push([name, []]);
        rows.at(-1)![1].push(picture.getAttribute("data-fixture")!);
      }
      return rows.map(([name, fixtures]) => [name, fixtures.sort()]);
    });
  const isRed = ([red, green, blue]: number[]) => red > 2 * green && red > 2 * blue;
  const moverIsRed = async () => isRed((await averagesOf(page, [view.getByRole("img", { name: "Mover", exact: true })]))[0]);

  // The Mover holds red with its intensity at 0.
  await press(buttonIn(fixtures, "Mover"));
  await showAttribute(page, "Colour");
  await setFader("Red", 100, "End");
  await expectOutput({ "1/8": 18, "1/16": 255 }, "Red 100% on the Mover");
  await useLayout(page, "Show");
  await settled(page);
  expect(rig).toHaveLength(9);
  expect(await rows(), "with no group, each fixture is in one row").toEqual([["No group", named(...rig.map(({ name }) => name))]]);
  expect(await moverIsRed(), "the Mover at 0% is dark in the Visualizer").toBe(false);

  await useLayout(page, "Programmer");
  await showAttribute(page, "Intensity");
  await setFader("Intensity", 100, "End");
  await expectOutput({ "1/6": 255, "1/14": 255 }, "the Mover at full");
  await useLayout(page, "Show");
  await settled(page);
  expect(await moverIsRed(), "the Mover at 100% is red in the Visualizer").toBe(true);
  const master = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
  for (const [key, level] of [["Home", 0], ["End", 255]] as const) {
    await master.press(key);
    await expectOutput({ "1/6": level, "1/14": level }, `the Grand Master at ${level}`);
    expect(await moverIsRed(), `the Mover in the Visualizer with the Grand Master at ${level}`).toBe(level > 0);
  }

  // The Mover is in 3 groups and shows in the first one. The group Mover only has no other fixture, so it has no row.
  const idOf = (name: string) => rig.find((each) => each.name === name)!.fixture;
  for (const [group, ...names] of [["Heads", "Mover", "Ball"], ["Mover only", "Mover"], ["Zone", "Mover", "Strobe"]]) {
    expect(await send(ENGINE, { SetGroup: { name: group, members: names.map((name) => ({ Fixture: { fixture: idOf(name) } })) } })).toBe("Accepted");
  }
  await expectOutput({}, "the 3 groups");
  const inGroups = ["Ball", "Mover", "Strobe"];
  expect(await rows(), "each fixture is in the row of its first group").toEqual([
    ["Heads", ["Ball", "Mover"]], ["Zone", ["Strobe"]], ["No group", named(...rig.map(({ name }) => name).filter((name) => !inGroups.includes(name)))],
  ]);
  expect(await moverIsRed(), "the Mover is red in the row Heads").toBe(true);

  // The estimates by name, and the reading in the head.
  await expect(view).toContainText("Estimates: size and beam of each fixture.");
  await expect(view).toContainText("Travel: Ball.");
  await expect(view.locator(".k-view-head").getByText(DRAWING)).toBeVisible();
});

/** A pixel panel of 4 pixels, with its strobe at its channel 13. */
const PANEL = { maker: "Stairville", model: "CLB4 RGB Compact LED Bar 4", mode: "14 Channel" };
const PANEL_ADDRESS = 100;

// VISUALIZER-LIVE (owner, 2026-12-11 and 2026-12-21): the layout Stage shows the rig in 3D over Execute. The operator records a cue stack with the red Mover, and presses it in Stage: 1/6, 1/8, 1/14 and 1/16 change, and the 3D picture gets red.
// A second press stops it: the output and the picture go back. A Ball and a line of the LED Matrix have their light there too. A panel with a strobe flashes there. A drag turns the picture and a pinch makes it larger, and no channel changes.
// The desk loads the 3D part only when a view draws in 3D, and it draws nothing in 3D while the view does not show or draws in 2D.
// With Arrange the operator selects 2D for the Visualizer, takes it back with Undo, selects it again and stores the layout. A new engine opens the show: Stage is in 2D, and the cue stack gives the same DMX values.
// A computer that cannot draw in 3D says so, and the desk works on.
test("press the cue stack of the red Mover in Stage: the output changes and the 3D picture gets red. Select 2D and store the layout: no channel changes, and Stage is in 2D after a restart", { tag: ["@VIEW-3D"] }, async ({ page, reopen, network }, testInfo) => {
  const file = testInfo.outputPath("in-3d.bossylights");
  copyFileSync(GARAGE, file);
  const { engine: ENGINE } = await reopen(file);
  const { address } = await network.plug("Strip");
  await countDraws(page);
  let parts: string[] = [];
  page.on("request", (request) => void (/three/i.test(request.url()) && parts.push(request.url())));
  const { programmer, setFader, makeRed, expectOutput, lit } = await programmerDesk(page, ENGINE, address);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const canvas = canvasOf3D(view);
  const release = (await barControls(page)).getByRole("button", { name: "Release", exact: true });
  const isDark = (picture: Parameters<typeof redOf>[0]) => redOf(picture) === 0;
  const isRed = (picture: Parameters<typeof redOf>[0]) => redOf(picture) > 0;

  // The operator records the red Mover as a cue stack and stops it. Record takes the values out of the programmer.
  const rest = await lit();
  await makeRed("Mover");
  const red = changes(rest, await lit());
  expect(red, "the Mover is red at full").toEqual({ "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255 });
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await settled(page);
  const [added] = (await query(ENGINE)).cues.slice(-1);
  await useLayout(page, "Show");
  const stack = () => stackOf(page, added.stack);
  await expect(stack()).toHaveAttribute("aria-pressed", "true");
  await stack().click();
  const back = Object.fromEntries(Object.keys(red).map((channel) => [channel, 0]));
  await expectOutput({}, "the Mover at rest");
  expect(parts, "no view draws in 3D, so the desk did not load the 3D part").toEqual([]);
  expect((await drawsOf(page)).calls).toBe(0);

  // Stage: the Visualizer in 3D over Execute. The dark rig shows.
  await useLayout(page, "Stage");
  await expect(view).toBeVisible();
  await expect(canvas).toBeVisible();
  const dark = await drawnAs(canvas, "the dark rig", (picture) => isDark(picture) && new Set(picture.map(String)).size > 1);
  expect(parts, "the desk loaded the 3D part").not.toEqual([]);
  await expect(view).toContainText("Estimates: size and beam of each fixture.");
  await expect(view.locator(".k-view-head").getByText(DRAWING)).toBeVisible();

  // The press on the cue stack: the output and the picture. The next press takes both back.
  await stack().click();
  await expectOutput(red, "the cue stack of the red Mover");
  await drawnAs(canvas, "the red Mover", isRed);
  await stack().click();
  await expectOutput(back, "the cue stack stopped");
  expect(await drawnAs(canvas, "the Mover dark again", isDark)).toHaveLength(dark.length);

  // A drag turns the picture, and a pinch makes it larger: the browser sends it as the wheel with Control. The output stays.
  const different = (before: typeof dark) => (picture: typeof dark) => String(picture) !== String(before);
  const { x, y, width, height } = await boxOf(canvas);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  // The pointer moves in each of the 30 parts of 300 ms of page time. The window draws at most each 33 ms, so in 10 frames at most.
  const { frames } = await drawsOf(page);
  for (let step = 1; step <= 30; step += 1) {
    await page.mouse.move(x + width / 2 - (step * width) / 120, y + height / 2);
    await page.clock.runFor(10);
  }
  const turns = (await drawsOf(page)).frames - frames;
  expect(turns, "the picture follows the drag").toBeGreaterThan(1);
  expect(turns, "at most 30 frames in 1 second").toBeLessThanOrEqual(10);
  await page.mouse.up();
  const turned = await drawnAs(canvas, "turned with a drag", different(dark));
  const pinch = async (dy: number) => {
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, dy);
    await page.keyboard.up("Control");
  };
  await pinch(-300);
  const larger = await drawnAs(canvas, "larger with a pinch", different(turned));
  await pinch(300);
  await drawnAs(canvas, "smaller with a pinch", different(larger));
  await expectOutput({}, "a drag and a pinch on the 3D picture");

  // The forms that are no Mover: the Ball and a pixel line. The window draws nothing in 3D while the Programmer shows.
  for (const fixture of ["Ball", "LED Matrix line 1"]) {
    await useLayout(page, "Programmer");
    const drawn = await drawsOf(page);
    const before = await lit();
    await makeRed(fixture);
    expect(changes(before, await lit()), `${fixture} is at the output`).not.toEqual({});
    await page.clock.runFor(1000);
    expect(await drawsOf(page), "the Visualizer does not show, so it does not draw").toEqual(drawn);
    await useLayout(page, "Stage");
    // The eye goes near to the selected fixture: a pixel line is thin.
    await pressIn(view, "Frame");
    await drawnAs(canvas, `${fixture} in red`, isRed);
    await release.click();
    await drawnAs(canvas, `${fixture} dark again`, isDark);
  }
  // A pixel panel with a strobe flashes: with the strobe slow, the red pixels go on and off while no value changes.
  expect(await send(ENGINE, { Patch: { name: "Panel", ...PANEL, at: { universe: 1, address: PANEL_ADDRESS } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  await useLayout(page, "Programmer");
  await makeRed("Panel");
  await useLayout(page, "Stage");
  // Frame shows the selected Panel, which is at the end of the row.
  await pressIn(view, "Frame");
  await drawnAs(canvas, "the Panel in red", isRed);
  await useLayout(page, "Programmer");
  await showAttribute(page, "Beam");
  await setFader("Strobe", 10, "PageUp");
  const strobe = await lit();
  expect(strobe[`1/${PANEL_ADDRESS + 12}`], "the strobe of the Panel is at the output").toBeGreaterThan(0);
  await useLayout(page, "Stage");
  await settled(page);
  const flashes: boolean[] = [];
  for (let step = 0; step < 12; step += 1) {
    await page.clock.runFor(50);
    flashes.push(isRed(await pictureOf(canvas)));
  }
  expect(new Set(flashes), "the Panel is on and off in the 3D picture").toEqual(new Set([true, false]));
  expect(changes(strobe, await lit()), "no value changed while it flashed").toEqual({});
  await release.click();
  await drawnAs(canvas, "the Panel dark again", isDark);
  await afterEngine(async () => changes(rest, await lit()), { message: "each fixture at rest again" }).toEqual({});

  // The choice 2D or 3D is in the Layout options of the Visualizer only. Undo takes it back. No choice changes a channel.
  const options = page.getByTestId("options-edge");
  const choice = (name: "2D" | "3D") => options.getByRole("button", { name, exact: true });
  const expectChoice = async (draws: "2D" | "3D") => {
    for (const name of ["2D", "3D"] as const) await expect(choice(name)).toHaveAttribute("aria-pressed", String(name === draws));
    await expect(canvas).toHaveCount(draws === "3D" ? 1 : 0);
    await expect(view.locator('[data-fixture="Mover"]')).toHaveCount(draws === "3D" ? 0 : 1);
  };
  const cover = (name: string) => page.getByRole("button", { name: `Arrange: ${name}`, exact: true });
  const tool = (name: string) => toolsOf(page).getByRole("button", { name, exact: true });
  const beforeChoice = await lit();
  await arranging(page, async () => {
    await cover("Execute").click();
    for (const name of ["2D", "3D"] as const) await expect(choice(name), "Execute has no choice").toHaveCount(0);
    await cover("Visualizer").click();
    await expectChoice("3D");
    await checkLayout(page);
    await choice("2D").click();
    await expectChoice("2D");
    await tool("Undo").click();
    await expect(canvas).toHaveCount(1);
    if ((await choice("2D").count()) === 0) await cover("Visualizer").click();
    await expectChoice("3D");
    await choice("2D").click();
    await expectChoice("2D");
    await tool("Store layout").click();
    await expect(toolsOf(page).getByText("Stored the layout Stage.", { exact: true })).toBeVisible();
  });
  await afterEngine(lit, { message: "the choice 2D changes no channel" }).toEqual(beforeChoice);

  // In 2D the light changes and nothing draws in 3D.
  const drawn = await drawsOf(page);
  await stack().click();
  await afterEngine(async () => changes(beforeChoice, await lit()), { message: "the cue stack in 2D" }).toEqual(red);
  await page.clock.runFor(1000);
  expect(await drawsOf(page), "2D draws nothing in 3D").toEqual(drawn);
  await stack().click();
  await afterEngine(lit, { message: "the cue stack stopped in 2D" }).toEqual(beforeChoice);

  // A new engine opens the show file. This page cannot draw in 3D: a computer with no WebGL.
  const copy = testInfo.outputPath("again.bossylights");
  await afterFile(file, () => (JSON.parse(readFileSync(file, "utf8")).layouts as StoredLayout[]).filter(({ name }) => name === "Stage").map(({ regions }) => regions.find((region) => region.view === "Visualizer"))).toEqual([{ view: "Visualizer", at: [1, 1, 9, 4] }]);
  copyFileSync(file, copy);
  const { engine: AGAIN } = await reopen(copy);
  await page.addInitScript(() => {
    const context = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.startsWith("webgl") ? null : context.call(this, kind, ...rest);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  parts = [];
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await useLayout(page, "Stage");
  const litAgain = async () => litOf(1, (await sent(AGAIN, OUTPUT)).bytes);
  const mover = view.locator('[data-fixture="Mover"]');
  const moverIsRed = async () => {
    const [[r, g, b]] = await averagesOf(page, [mover]);
    return r > 2 * g && r > 2 * b;
  };
  await expect(mover, "Stage is in 2D after the restart").toHaveCount(1);
  await expect(canvas).toHaveCount(0);
  await afterEngine(litAgain, { message: "the stored choice changes no channel after the restart" }).toEqual(beforeChoice);
  await stack().click();
  await afterEngine(async () => changes(beforeChoice, await litAgain()), { message: "the cue stack after the restart" }).toEqual(red);
  expect(await moverIsRed(), "the Mover is red in 2D").toBe(true);
  expect(parts, "with 2D in Stage the desk does not load the 3D part").toEqual([]);

  const says = view.getByText("3D does not work on this computer. Select 2D.", { exact: true });
  await expect(says).toHaveCount(0);
  await arranging(page, async () => {
    await cover("Visualizer").click();
    await choice("3D").click();
    await expect(says).toBeVisible();
  });
  await stack().click();
  await afterEngine(litAgain, { message: "the desk works on with no 3D" }).toEqual(beforeChoice);
  await arranging(page, async () => {
    await cover("Visualizer").click();
    await choice("2D").click();
    await expect(says).toHaveCount(0);
    await expect(mover).toHaveCount(1);
  });
});

/** The address to which the operator moves the Mover. Its channel 1 is there. */
const MOVER_TO = 100;

/** The operator moves the Mover, which sends `channels`, to its new address in Patch. The channels that then change at the output, each with its value. */
async function moveMover(page: Page, channels: Record<number, number>): Promise<Lit> {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch", exact: true });
  await patch.locator('[data-channel="1/6"]').click();
  await patch.locator(`[data-channel="1/${MOVER_TO}"]`).click();
  await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(MOVER_TO));
  await patch.getByRole("button", { name: "Move fixture", exact: true }).click();
  return Object.fromEntries(Object.entries(channels).flatMap(([channel, value]) => [[`1/${channel}`, 0], [`1/${MOVER_TO - 1 + Number(channel)}`, value]]));
}

// VISUALIZER-ROOM: the operator puts the Mover where it is in the real room. A cue stack holds the Mover in red. A selected fixture has an edge in the 3D picture, and a press on the Mover there selects it.
// Edit room shows the field X: 150 cm and Enter put the Mover at the right of the middle, and its beam starts there. All other places stay. Escape, a wrong text and a place outside the limits change nothing.
// A second window shows the same X. The Mover keeps its place after a move to a new address, a save and a restart, and the picture is the same. Undo takes a place back.
// No press in the picture, no place and no Undo of it changes a channel.
test("select the red Mover with a press in the 3D picture, type 150cm in X: its beam starts at the new place and no channel changes, also after a new address and a restart", { tag: ["@VIEW-3D"] }, async ({ page, context, reopen, network }, testInfo) => {
  const file = testInfo.outputPath("in-the-room.bossylights");
  copyFileSync(GARAGE, file);
  const { engine: ENGINE } = await reopen(file);
  const { address } = await network.plug("Strip");
  const { programmer, fixtures, buttonIn, press, makeRed, expectOutput, lit } = await programmerDesk(page, ENGINE, address);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const canvas = canvasOf3D(view);
  type Picture = Awaited<ReturnType<typeof pictureOf>>;
  const isRed = (picture: Picture) => redOf(picture) > 0;
  const same = (as: Picture) => (picture: Picture) => String(picture) === String(as);
  /** The picture has an edge of about 1 px around a selected fixture, so the test reads points that are close. */
  const drawn = (what: string, holds: (picture: Picture) => boolean) => drawnAs(canvas, what, holds, EDGE_PX);
  const mover = buttonIn(fixtures, "Mover");
  /** The red points of the 3D picture, from the middle of the canvas to the right. */
  const redX = async () => {
    const points = await pointsIn(canvas, await drawn("the red Mover", isRed), isRedPoint, EDGE_PX);
    const { x, width } = await boxOf(canvas);
    return points.map(([at]) => at - x - width / 2);
  };
  const roomOf = async (engine: string) => (await query(engine)).room;

  // The red Mover is a cue stack that plays, so its light stays when the selection changes. Record leaves nothing selected.
  await makeRed("Mover");
  await expectOutput({ "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255 }, "the Mover is red at full");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await settled(page);
  const [added] = (await query(ENGINE)).cues.slice(-1);
  await expectOutput({}, "the cue stack holds the red Mover");

  // The Mover selected, and then not: the picture has an edge around it, and no other change.
  await press(mover);
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  const selected = await drawn("the red Mover, selected", isRed);
  await useLayout(page, "Programmer");
  await mover.click();
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Stage");
  const free = await drawn("the red Mover, not selected", (picture) => isRed(picture) && !same(selected)(picture));
  const edge = await pointsIn(canvas, free, (colour, at) => String(colour) !== String(selected[at]), EDGE_PX);
  const middleOf = (all: number[]) => (Math.min(...all) + Math.max(...all)) / 2;
  const [moverX, moverY] = [middleOf(edge.map(([x]) => x)), middleOf(edge.map(([, y]) => y))];

  // A press on the Mover in the picture selects it. A press beside the rig, and a drag that Escape stops, change nothing.
  await page.mouse.click(moverX, moverY);
  await drawn("the Mover selected with a press in the picture", same(selected));
  expect((await query(ENGINE)).programmer.fixtures).toEqual([1]);
  const { x, y, width, height } = await boxOf(canvas);
  await page.mouse.click(x + 8, y + 8);
  await drawn("the Mover still selected after a press on the empty room", same(selected));
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 50, y + height / 2);
  await drawn("the room turned with a drag", (picture) => !same(selected)(picture));
  await page.keyboard.press("Escape");
  await drawn("the room as before the drag", same(selected));
  await page.mouse.move(x + width / 2 + 60, y + height / 2);
  await drawn("the room still as before, with the button down", same(selected));
  await page.mouse.up();
  await drawn("the room still as before the drag", same(selected));
  await expectOutput({}, "presses and a drag in the 3D picture");

  // Edit room: X in m. The Mover is the first of 9 fixtures in one row, 1.2 m apart, so its beam starts at the left of the middle.
  const before = await roomOf(ENGINE);
  await editRoom(view);
  await expect(placeXOf(view)).toHaveValue("-4.80 m");
  await checkLayout(page, "Edit room");
  expect(Math.max(...(await redX())), "all of the beam is at the left of the middle").toBeLessThan(0);
  await typeX(view, "150cm", "1.50 m");
  await expectOutput({}, "the Mover at a new place");
  const placed = { ...before, places: before.places.map((each) => (each.fixture === 1 ? { ...each, at: [1500, each.at[1], each.at[2]], own: true } : each)) };
  expect(before.places.find(({ fixture }) => fixture === 1), "the Mover had its start place").toMatchObject({ at: [-4800, 0, 0], own: false });
  expect(await roomOf(ENGINE), "only the X of the Mover changed").toEqual(placed);
  expect(Math.max(...(await redX())), "the beam starts at the right of the middle").toBeGreaterThan(0);

  // Each unit, and texts that change nothing.
  for (const [text, shows] of [["-2m", "-2.00 m"], ["1.5", "1.50 m"], ["-250 mm", "-0.25 m"], ["1500mm", "1.50 m"]]) await typeX(view, text, shows);
  await placeXOf(view).fill("2");
  await placeXOf(view).press("Escape");
  await expect(placeXOf(view), "Escape keeps the place").toHaveValue("1.50 m");
  for (const wrong of ["150q", "999m"]) {
    await placeXOf(view).fill(wrong);
    await placeXOf(view).press("Enter");
    await expect(placeXOf(view), `${wrong} is refused`).toHaveAttribute("aria-invalid", "true");
    await placeXOf(view).press("Escape");
    await expect(placeXOf(view)).toHaveValue("1.50 m");
  }
  expect(await roomOf(ENGINE)).toEqual(placed);
  await expectOutput({}, "each text in X");

  // A second window has the same selection and the same place.
  const other = await context.newPage();
  await other.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(other.getByTestId("status")).toHaveText("connected");
  await useLayout(other, "Stage");
  const there = other.getByRole("region", { name: "Visualizer", exact: true });
  await editRoom(there);
  await expect(placeXOf(there)).toHaveValue("1.50 m");
  await other.close();

  // The Mover moves to a free address: its light goes there, and its place stays.
  await expectOutput(await moveMover(page, { 6: 255, 8: 18, 14: 255, 16: 255, 21: 5 }), "the red Mover at its new address");
  expect(await roomOf(ENGINE), "a new address moves no fixture in the room").toEqual(placed);
  await useLayout(page, "Stage");
  await editRoom(view);
  await expect(placeXOf(view)).toHaveValue("1.50 m");
  await useLayout(page, "Programmer");
  await mover.click();
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Stage");
  await expect(editRoomOf(view), "Edit room ended when the Visualizer went").toHaveAttribute("aria-pressed", "false");
  const last = await redX();
  const shows = await lit();

  // A new engine opens the show file: the Mover has its place, and the picture of its light is the same.
  const copy = testInfo.outputPath("in-the-room-again.bossylights");
  await afterFile(file, () => JSON.parse(readFileSync(file, "utf8")).places).toEqual([{ fixture: 1, at: [1500, 0, 0], turn: [0, 0, 0] }]);
  await afterFile(file, () => JSON.parse(readFileSync(file, "utf8")).patch.find((each: { fixture: number }) => each.fixture === 1).at).toEqual({ universe: 1, address: MOVER_TO });
  copyFileSync(file, copy);
  const { engine: AGAIN } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await roomOf(AGAIN), "the same room after a restart").toEqual(placed);
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  await stackOf(page, added.stack).click();
  const litAgain = async () => litOf(1, (await sent(AGAIN, OUTPUT)).bytes);
  await afterEngine(litAgain, { message: "the cue stack after a restart" }).toEqual(shows);
  await settled(page);
  expect(await redX(), "the beam starts at the same place after a restart").toEqual(last);

  // Undo takes back a place. After the restart there was nothing to take back.
  await expect(undoOf(page)).toHaveAttribute("aria-disabled", "true");
  await useLayout(page, "Programmer");
  await press(mover);
  await useLayout(page, "Stage");
  await editRoom(view);
  await typeX(view, "2", "2.00 m");
  await pressUndo(page);
  await expect(placeXOf(view), "Undo takes the place back").toHaveValue("1.50 m");
  expect(await roomOf(AGAIN)).toEqual(placed);
  expect(await litAgain(), "a place and its Undo change no channel").toEqual(shows);
});

// STRIPS: LED Matrix line 1 of the garage has 80 RGBW segments on 5 m, and the Visualizer shows it as 1 m until the operator types its length. The segments are red and green in turns.
// Edit room has the field Length for a strip and not for the Mover. 5m and Enter make the strip 5 times as wide in the picture, as high as before and with the same middle, and its 80 segments still show in turns.
// Escape and a length outside the limits change nothing, and Undo takes the length back. 2 strips with other lengths show Various, and with the Mover in the selection too the length goes only to the strips.
// The show file keeps the length: after a restart the field and the picture are the same. No act moves a fixture, changes the room or changes a channel.
test("type 5m in Length for LED Matrix line 1: its 80 segments are 5 m long in the 3D picture and no channel changes, also after Undo and a restart", { tag: ["@VIEW-3D"] }, async ({ page, reopen, network }, testInfo) => {
  const LINE = 6;
  const file = testInfo.outputPath("strip.bossylights");
  copyFileSync(GARAGE, file);
  const { engine: ENGINE } = await reopen(file);
  const { address } = await network.plug("Strip");
  const { fixtures, buttonIn, press, expectOutput, lit } = await programmerDesk(page, ENGINE, address);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const canvas = canvasOf3D(view);
  const length = stripLengthOf(view);
  const line = (number: number) => buttonIn(fixtures, `LED Matrix line ${number}`);
  const roomNow = async (engine = ENGINE) => (await query(engine)).room;

  /** Segment 1 red, segment 2 green, and so on to segment 80: 255 on channel 1 or 2 of its 4 channels. */
  const TURNS: Lit = Object.fromEntries(Array.from({ length: 80 }, (_, at) => [`2/${at * 4 + (at % 2) + 1}`, 255]));
  const light = async (engine: string) => {
    for (const first of [1, 6]) {
      const channels = Array.from({ length: 40 }, (_, at): [number, number] => [first + at * 8, first + at * 8]);
      expect(await send(engine, { SetChannels: { target: { Fixture: { fixture: LINE } }, channels, value: 255 } })).toBe("Accepted");
    }
  };
  await light(ENGINE);
  await expectOutput(TURNS, "the segments in turns");

  // Edit room with only the strip selected. It goes 2 m to the front, so that it stands alone.
  await press(line(1));
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  await editRoom(view);
  await typeIn(view, "Z", "2m", "2.00 m");
  const start = await roomNow();
  await pressIn(view, "Frame");
  const inTurns = "RG".repeat(40);
  expect(await segmentsIn(canvas, "the strip of 1 m, near"), "80 segments").toBe(inTurns);
  await pressIn(view, "Front");
  const short = await stripIn(canvas, "the strip of 1 m");

  /** The room with the strips of `lengths` in mm at an own length, and all else as at the start. */
  const withLengths = (lengths: Record<number, number>) => ({
    ...start,
    shapes: start.shapes.map((shape) => (shape.fixture in lengths ? { ...shape, length: lengths[shape.fixture], own: true, segment_length: expect.any(Number) } : shape)),
  });
  await expect(length, "the Visualizer has the field Length for a strip").toHaveValue("1.00 m");
  await checkLayout(page, "Edit room with a strip");
  expect(start.shapes.map(({ fixture, own, segments, rows, length }) => ({ fixture, own, segments, rows, length }))).toEqual([6, 7, 8, 9].map((fixture) => ({ fixture, own: false, segments: 80, rows: 1, length: 1000 })));

  const type = async (text: string, shows: string) => {
    await length.fill(text);
    await length.press("Enter");
    await expect(length, `Length after ${text} and Enter`).toHaveValue(shows);
  };
  await type("5m", "5.00 m");
  await expectOutput({}, "the strip with its real length");
  expect(await roomNow(), "only the length of the strip changed").toEqual(withLengths({ [LINE]: 5000 }));
  expect((await roomNow()).shapes.find(({ fixture }) => fixture === LINE)?.segment_length, "62.5 mm for each segment").toBe(62_500);
  const long = await stripIn(canvas, "the strip of 5 m");
  // A side of the light is at most 1 point beside its place.
  expect(Math.abs(long.wide - 5 * short.wide), `5 times as wide: ${short.wide} px and ${long.wide} px`).toBeLessThanOrEqual(5 * 2 * EDGE_PX);
  for (const side of ["x", "y", "high"] as const) expect(Math.abs(long[side] - short[side]), `the same ${side}`).toBeLessThanOrEqual(2 * EDGE_PX);
  await pressIn(view, "Frame");
  expect(await segmentsIn(canvas, "the strip of 5 m, near"), "80 segments on 5 m").toBe(inTurns);
  await pressIn(view, "Front");
  expect(await stripIn(canvas, "the strip of 5 m again")).toEqual(long);

  // Escape, and lengths that the desk refuses.
  await length.fill("4");
  await length.press("Escape");
  await expect(length, "Escape keeps the length").toHaveValue("5.00 m");
  for (const wrong of ["999m", "0", "-1m", "5q"]) {
    await length.fill(wrong);
    await length.press("Enter");
    await expect(length, `${wrong} is refused`).toHaveAttribute("aria-invalid", "true");
    await length.press("Escape");
    await expect(length).toHaveValue("5.00 m");
  }
  expect(await roomNow()).toEqual(withLengths({ [LINE]: 5000 }));
  expect(await stripIn(canvas, "the strip as before")).toEqual(long);

  // Undo, and the length in another unit.
  await pressUndo(page);
  await expect(length, "Undo takes the length back").toHaveValue("1.00 m");
  expect(await roomNow()).toEqual(start);
  expect(await stripIn(canvas, "the strip of 1 m again")).toEqual(short);
  await expectOutput({}, "Undo of a length");
  await type("500cm", "5.00 m");
  expect(await stripIn(canvas, "the strip of 500 cm")).toEqual(long);

  // 2 strips and the Mover: the field shows Various, and a length goes only to the strips. With only the Mover there is no field.
  await useLayout(page, "Programmer");
  await press(line(2));
  await press(buttonIn(fixtures, "Mover"));
  await useLayout(page, "Stage");
  await editRoom(view);
  await expect(length).toHaveValue("");
  await expect(length).toHaveAttribute("placeholder", "Various");
  await type("2.5", "2.50 m");
  expect(await roomNow(), "only the 2 strips").toEqual(withLengths({ [LINE]: 2500, 7: 2500 }));
  await pressUndo(page);
  expect(await roomNow(), "1 Undo takes both back").toEqual(withLengths({ [LINE]: 5000 }));
  await useLayout(page, "Programmer");
  for (const number of [1, 2]) {
    await line(number).click();
    await expect(line(number)).toHaveAttribute("aria-pressed", "false");
  }
  await useLayout(page, "Stage");
  await editRoom(view);
  await expect(roomFieldOf(view, "X")).toHaveValue("-4.80 m");
  await expect(length, "the Mover has no length").toHaveCount(0);
  await expectOutput({}, "the lengths of 2 strips");
  const [last, shows] = [await roomNow(), await lit()];

  // A new engine opens the show file: the same length in the field and in the picture.
  const copy = testInfo.outputPath("strip-again.bossylights");
  await afterFile(file, () => (JSON.parse(readFileSync(file, "utf8")).strips ?? []).map(({ fixture, segments, rows, length }: Record<string, unknown>) => ({ fixture, segments, rows, length }))).toEqual([{ fixture: LINE, segments: 80, rows: 1, length: 5000 }]);
  copyFileSync(file, copy);
  const { engine: AGAIN } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await roomNow(AGAIN), "the same room after a restart").toEqual(last);
  await light(AGAIN);
  await afterEngine(async () => litOf(1, (await sent(AGAIN, OUTPUT)).bytes), { message: "the same light after a restart" }).toEqual(shows);
  await useLayout(page, "Programmer");
  await press(line(1));
  await useLayout(page, "Stage");
  await editRoom(view);
  await expect(length, "the length after a restart").toHaveValue("5.00 m");
  await pressIn(view, "Front");
  expect(await stripIn(canvas, "the strip after a restart")).toEqual(long);
});

// STRIPS: the 4 LED strips of the garage as they are: 80 RGBW segments on 5 m, 10 mm wide, 1 over the other. The operator types the length and the width 1 time for all 4.
// From the front of the room each strip shows its 80 segments in turns, also when 10 mm is less than 1 px, and a press near a strip finds it. Only White of segment 80, channel 2/320, gives 1 white segment at the right end.
// Starts right puts it at the left end, and the next light of the strip shows with no other act. Segments shows the heads that have no segment, and the segments with no head are grey. No act changes a channel.
test("give the 4 LED strips of the garage their real form: 5 m, 10 mm wide and 80 segments: segments in turns, White alone on 2/320, Starts right and the next light show in the 3D picture, and no channel changes", { tag: ["@VIEW-3D"] }, async ({ page, reopen, network }, testInfo) => {
  const STRIPS = [6, 7, 8, 9];
  const [FIRST] = STRIPS;
  const file = testInfo.outputPath("strips.bossylights");
  copyFileSync(GARAGE, file);
  const { engine: ENGINE } = await reopen(file);
  const { address } = await network.plug("Strip");
  const { lit, makeRed, buttonIn, fixtures, press, setFader } = await programmerDesk(page, ENGINE, address);
  await enlarge(page);
  // Each strip has a universe of its own, 2 to 5.
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes: [1, 2, 3, 4, 5], rate: null } })).toBe("Accepted");
  const rest = await lit();
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const canvas = canvasOf3D(view);
  const strip = stripFieldsOf(view);
  const shapes = async () => (await query(ENGINE)).room.shapes;
  const shapeNow = async () => (await shapes()).find(({ fixture }) => fixture === FIRST);

  /** The channels at 255 of each strip. */
  const light = new Map<number, number[]>();
  const expectLight = async (why: string) => {
    const channels = STRIPS.flatMap((fixture, at) => (light.get(fixture) ?? []).map((channel): [string, number] => [`${at + 2}/${channel}`, 255]));
    await afterEngine(lit, { message: why }).toEqual({ ...rest, ...Object.fromEntries(channels) });
    await settled(page);
  };
  const setLight = async (fixture: number, channels: number[]) => {
    await setChannelsOf(ENGINE, fixture, light.get(fixture) ?? [], 0);
    await setChannelsOf(ENGINE, fixture, channels, 255);
    light.set(fixture, channels);
    await expectLight(`the light of strip ${fixture}`);
  };

  // Strip 1 and 3 start with a red segment, strip 2 and 4 with a green one, and then the 2 colours take turns. The strips are 50 cm apart, and strip 1 is the highest.
  for (const [at, fixture] of STRIPS.entries()) {
    await putAt(ENGINE, fixture, [0, 2000 - 500 * at, 2000]);
    await setLight(fixture, Array.from({ length: 80 }, (_, segment) => segment * 4 + ((segment + at) % 2) + 1));
  }
  const inTurns = ["RG", "GR", "RG", "GR"].map((turn) => turn.repeat(40));
  await selectOnly(ENGINE, STRIPS);
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  await editRoom(view);
  const start = await shapes();
  await typeAll(view, "Strip", { Length: ["5m", "5.00 m"], Width: ["10 mm", "0.01 m"] });
  await expect(fieldIn(view, "Strip", "Segment length")).toHaveValue("62.5 mm");
  await checkLayout(page, "Edit room with 4 strips");
  expect(await shapes(), "the 4 strips have their real size").toEqual(start.map((shape) => expect.objectContaining({ fixture: shape.fixture, own: true, segments: 80, rows: 1, length: 5000, width: 10, segment_length: 62_500 })));
  await expectLight("the real size of the 4 strips");
  await pressIn(view, "Front");
  const far = await rowsIn(canvas, "the 4 strips from the front of the room");
  expect(far.map(({ text }) => text), "80 segments in turns on each strip, from the front of the room").toEqual(inTurns);

  // A strip is thin, so a press some px beside it finds it too, also with the Mover behind it. Farther away the press finds the Mover, and also on the strip when the Mover is in front.
  const { patch, room } = await query(ENGINE);
  const mover = patch.find(({ name }) => name === "Mover")!.fixture;
  for (const [where, z, presses] of [
    ["not near", undefined, [[5, 8]]],
    ["behind", 1500, [[0, 8], [5, 8], [15, mover]]],
    ["in front", 2500, [[0, mover], [5, mover]]],
  ] as const) {
    if (z !== undefined) await putAt(ENGINE, mover, [0, 560, z]);
    for (const [under, found] of presses) {
      await selectOnly(ENGINE, []);
      for (const selected of [[found], []]) {
        await page.mouse.click(Math.round((far[2].left + far[2].right) / 2), far[2].y + under);
        await settled(page);
        expect((await query(ENGINE)).programmer.fixtures, `a press ${under} px under strip 3, the Mover ${where}`).toEqual(selected);
      }
    }
  }
  await putAt(ENGINE, mover, room.places.find(({ fixture }) => fixture === mover)!.at);
  await expectLight("the presses at strip 3");

  // Nearer, only White of segment 80 of strip 1. The other strips keep their light.
  await selectOnly(ENGINE, STRIPS);
  await pressIn(view, "Frame");
  await selectOnly(ENGINE, []);
  const near = await rowsIn(canvas, "the 4 strips, near");
  expect(near.map(({ text }) => text), "80 segments in turns on each strip, near").toEqual(inTurns);
  const [line] = near;
  const segment = (line.right - line.left + 1) / 80;
  const expectAlong = async (why: string, ...parts: Array<[letter: string, first: number, last: number]>) => {
    const runs = await runsIn(canvas, line.y, line);
    expect(runs.map(({ letter }) => letter), why).toEqual(parts.map(([letter]) => letter));
    for (const [at, [letter, first, last]] of parts.entries()) {
      expect(Math.abs(runs[at].from - line.left - (first - 1) * segment), `${why}: ${letter} starts at segment ${first}`).toBeLessThanOrEqual(2);
      expect(Math.abs(runs[at].to + 1 - line.left - last * segment), `${why}: ${letter} ends with segment ${last}`).toBeLessThanOrEqual(2);
    }
  };
  await setLight(FIRST, [320]);
  await expectAlong("only White of the last segment", ["K", 1, 79], ["W", 80, 80]);

  // Another direction, and then the next light with no other act.
  await selectOnly(ENGINE, [FIRST]);
  await toggleStrip(view, "Starts right", true);
  await expectLight("Starts right");
  await selectOnly(ENGINE, []);
  await expectAlong("the last segment with Starts right", ["W", 1, 1], ["K", 2, 80]);
  await setLight(FIRST, [1, 320]);
  await expectAlong("the first segment is red too", ["W", 1, 1], ["K", 2, 79], ["R", 80, 80]);
  await setLight(FIRST, [2, 320]);
  await expectAlong("the first segment is green now", ["W", 1, 1], ["K", 2, 79], ["G", 80, 80]);

  // The length of a segment gives the length of the strip. A wrong text and a number that is too high change nothing.
  await selectOnly(ENGINE, [FIRST]);
  await toggleStrip(view, "Starts right", false);
  await typeAll(view, "Strip", { Length: ["4m", "4.00 m"] });
  await expect(fieldIn(view, "Strip", "Segment length")).toHaveValue("50 mm");
  await typeAll(view, "Strip", { "Segment length": ["62.5 mm", "62.5 mm"] });
  await expect(fieldIn(view, "Strip", "Length")).toHaveValue("5.00 m");
  await expectSegments(view, 80, 0, 0);
  const real = await shapeNow();
  for (const [name, wrong, shows] of [["Segments", "0", "80"], ["Segments", "1.5", "80"], ["Rows", "0", "1"], ["Segment length", "0", "62.5 mm"], ["Segment length", "5q", "62.5 mm"], ["Width", "0", "0.01 m"], ["Row spacing", "-1", "0.12 m"]]) {
    const field = fieldIn(view, "Strip", name);
    await field.fill(wrong);
    await field.press("Enter");
    await expect(field, `${name} ${wrong} is refused`).toHaveAttribute("aria-invalid", "true");
    await field.press("Escape");
    await expect(field).toHaveValue(shows);
  }
  await fieldIn(view, "Strip", "Rows").fill("300");
  await fieldIn(view, "Strip", "Rows").press("Enter");
  await expect(view.getByRole("alert"), "80 segments on each of 300 rows are too many").toBeVisible();
  expect(await shapeNow(), "a refused text changes nothing").toEqual(real);

  // Fewer segments than heads, and more. A segment with no head is grey.
  await typeAll(view, "Strip", { Segments: ["70", "70"] });
  await expectSegments(view, 70, 10, 0);
  await expect(fieldIn(view, "Strip", "Length"), "another number of segments keeps the length").toHaveValue("5.00 m");
  await expect(fieldIn(view, "Strip", "Segment length")).toHaveValue("71.429 mm");
  await selectOnly(ENGINE, []);
  await expectAlong("segment 80 is not there", ["G", 1, 80 / 70], ["K", 1 + 80 / 70, 80]);
  await selectOnly(ENGINE, [FIRST]);
  await typeAll(view, "Strip", { Segments: ["90", "90"] });
  await expectSegments(view, 90, 0, 10);
  await selectOnly(ENGINE, []);
  const small = 80 / 90;
  await expectAlong("the last 10 segments have no head", ["G", 1, small], ["K", 1 + small, 79 * small], ["W", 1 + 79 * small, 80 * small], ["X", 1 + 80 * small, 80]);
  await expectLight("each number of segments");

  // Back to general form, and Undo.
  await selectOnly(ENGINE, [FIRST]);
  const last = await shapeNow();
  await strip.getByRole("button", { name: "Back to general form", exact: true }).click();
  await expect(fieldIn(view, "Strip", "Length")).toHaveValue("1.00 m");
  await expectSegments(view, 80, 0, 0);
  expect(await shapeNow(), "the general form").toEqual(start.find(({ fixture }) => fixture === FIRST));
  await pressUndo(page);
  await expect(fieldIn(view, "Strip", "Length")).toHaveValue("5.00 m");
  expect(await shapeNow(), "Undo gives the own form back").toEqual(last);
  await expectLight("Back to general form and Undo");

  // A new length and then a new place: 1 Undo takes back only the place, and the next one the length.
  const [length, x] = [fieldIn(view, "Strip", "Length"), placeXOf(view)];
  await typeAll(view, "Strip", { Segments: ["80", "80"], Length: ["3m", "3.00 m"] });
  await typeX(view, "1", "1.00 m");
  await pressUndo(page);
  await expect(x, "Undo takes the place back").toHaveValue("0.00 m");
  await expect(length, "the length stays").toHaveValue("3.00 m");
  await pressUndo(page);
  await expect(length, "the next Undo takes the length back").toHaveValue("5.00 m");
  await expect(x).toHaveValue("0.00 m");
  await expectLight("a length, a place and 2 presses of Undo");

  // ALL-FADERS: the fader White lights only the white LED of each of the 80 segments, and all of them are white. The Mover stands behind the strips and its red light goes to the front of the room.
  // VISUALIZER-ROOM: a wall between them stops this light, and each segment keeps its own.
  await setLight(FIRST, []);
  await useLayout(page, "Programmer");
  await makeRed("Mover");
  await press(buttonIn(fixtures, "LED Matrix line 1")); // The first press after a value starts a new selection.
  await showAttribute(page, "Colour");
  await setFader("White", 100, "End");
  Object.assign(rest, { "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255 });
  light.set(FIRST, Array.from({ length: 80 }, (_, segment) => 4 * segment + 4));
  await expectLight("White of strip 1 and the red Mover");
  await press(buttonIn(fixtures, "LED Matrix line 2"));
  await putAt(ENGINE, mover, [0, 1000, -1000]);
  const members = [{ Fixture: { fixture: mover } }];
  expect(await send(ENGINE, { Place: { members, act: { AngleTo: { axis: "X", angle: 900 } } } })).toBe("Accepted");
  expect(await send(ENGINE, { SetChannel: { channel: { universe: 1, address: 3 }, value: 128 } })).toBe("Accepted");
  Object.assign(rest, { "1/3": 128 });
  expect(await send(ENGINE, { EditRoom: { Haze: 60 } })).toBe("Accepted");
  await useLayout(page, "Stage");
  await selectOnly(ENGINE, STRIPS);
  await pressIn(view, "Front");
  await pressIn(view, "Frame");
  await selectOnly(ENGINE, []);
  /** The points of the picture that the light of the Mover makes brighter. */
  const moverLight = async () => {
    const pictures = [];
    for (const intensity of [0, 65535]) {
      expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: mover } }, intensity } })).toHaveProperty("Grabbed");
      pictures.push(await drawnAs(canvas, `the Mover at ${intensity}`, () => true));
    }
    return litOn(canvas, pictures[1], pictures[0]);
  };
  expect((await moverLight()).length, "the light of the Mover goes past the strips").toBeGreaterThan(100);
  for (const edit of ["Add", "Size", "At"] as const) {
    const to = edit === "Size" ? { Size: [20_000, 6000, 200] as [number, number, number] } : { At: [0, 500] as [number, number] };
    expect(await send(ENGINE, { EditRoom: edit === "Add" ? { Add: "Wall" } : { Put: { thing: 1, to } } })).toBe("Accepted");
  }
  expect(await moverLight(), "the wall stops the light of the Mover").toEqual([]);
  await expectLight("the wall");
  // Strip 1 has no red and no green, so its line comes from the 3 strips under it.
  const colours = await rowsIn(canvas, "strips 2 to 4 before the wall");
  expect(colours.map(({ text }) => text), "80 segments in turns on strips 2 to 4 before the wall").toEqual(inTurns.slice(1));
  const [left, right] = [colours[0].left + 2, colours[0].right - 2];
  expect(await runsIn(canvas, 2 * colours[0].y - colours[1].y, { left, right }), "strip 1 is white from its first segment to its last one").toEqual([{ letter: "W", from: left, to: right }]);
});

const viewOf = (page: Page) => page.getByRole("region", { name: "Visualizer", exact: true });
/** What the Visualizer of the desk says while another window draws it, and what a second window says. */
const IN_ITS_WINDOW = "The Visualizer is in its own window. Close that window to show it here.";
const IN_ANOTHER_WINDOW = "The Visualizer is open in another window.";

// STRIPS, full screen and the own window: the operator puts the Visualizer on a second display.
// Full screen fills the display with the view and its tools. It ends with a second press, and when the layout has no Visualizer in 3D, the 3D does not work or the engine is lost: else a black page is over the desk.
// Own window opens the view in a window of its own, with the same selection and the same show. Only this window draws, and the desk says where the view is. A third window waits, and draws when the second one closes.
// The view is back on the desk when the window closes, and also when its page ends. The window comes back alone after a reload and after a lost connection.
// The status of each page has the frame of its picture (`data-frame`), also in the own window, where it can be hidden. No press here changes a channel.
test("press Full screen and Own window: the view fills the display, then only its own window draws it with the same selection and show, and it is back on the desk when that window closes. No channel changes", { tag: ["@VIEW-3D"] }, async ({ page, context, reopen, network }, testInfo) => {
  const LINE = 6;
  const file = testInfo.outputPath("own-window.bossylights");
  copyFileSync(GARAGE, file);
  const { engine: ENGINE, clock } = await reopen(file);
  const { address } = await network.plug("Strip");
  await countDraws(context);
  // Each page keeps its connections, so the test can lose one.
  await context.addInitScript(() => {
    const sockets = new Set<WebSocket>();
    (window as unknown as { sockets: Set<WebSocket> }).sockets = sockets;
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
      sockets.add(this);
      send.call(this, data);
    };
  });
  let lights = 0;
  page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => void (lights += Number(payload === '"Lights"'))));
  const { programmer, fixtures, buttonIn, press, makeRed, lit } = await programmerDesk(page, ENGINE, address);
  const [view, canvas] = [viewOf(page), canvasOf3D(viewOf(page))];
  const isRed = (picture: Awaited<ReturnType<typeof pictureOf>>) => redOf(picture) > 0;
  const held = async () => ((await query(ENGINE)) as unknown as { visualizer_window: boolean }).visualizer_window;

  // The red Mover is a cue stack that plays. Then the operator selects the Mover.
  await makeRed("Mover");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await settled(page);
  await press(buttonIn(fixtures, "Mover"));
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  await drawnAs(canvas, "the red Mover on the desk", isRed);
  const rest = await lit();
  const same = (why: string) => afterEngine(lit, { message: `${why} changes no channel` }).toEqual(rest);

  /** Blackout goes on and off: which of `pages` drew the change in 3D. */
  const drawing = async (...pages: Page[]) => {
    const draws = async () => {
      for (const each of pages) await settled(each);
      await page.clock.runFor(1000);
      return Promise.all(pages.map(async (each) => (await drawsOf(each)).calls));
    };
    const before = await draws();
    expect(await send(ENGINE, { Blackout: { on: true } })).toBe("Accepted");
    const dark = await draws();
    expect(await send(ENGINE, { Blackout: { on: false } })).toBe("Accepted");
    await draws();
    await same("Blackout on and off again");
    return dark.map((calls, at) => calls > before[at]);
  };
  expect(await drawing(page), "the desk draws the view").toEqual([true]);

  // Full screen on the desk.
  const full = (of: Page) => of.locator(":fullscreen");
  const fillDisplay = async () => {
    await pressIn(view, "Full screen");
    await expect(roomButtonOf(view, "Full screen")).toHaveAttribute("aria-pressed", "true");
    await expect(full(page), "the view with its tools fills the display").toHaveAccessibleName("Visualizer");
  };
  const showsDesk = async (why: string) => expect(full(page), `full screen ends: ${why}`).toHaveCount(0);
  await fillDisplay();
  await drawnAs(canvas, "the red Mover in full screen", isRed);
  await pressIn(view, "Full screen");
  await showsDesk("a second press");
  await expect(roomButtonOf(view, "Full screen")).toHaveAttribute("aria-pressed", "false");
  await fillDisplay();
  // The bar is behind the view, so the pointer does not get to it. A MIDI controller also selects a layout.
  await barOf(page).getByRole("button", { name: "Programmer", exact: true }).dispatchEvent("click");
  await showsDesk("a layout with no Visualizer");
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  await fillDisplay();
  const stage = (draws: "2D" | "3D"): Command => ({ StoreLayout: { name: "Stage", columns: 12, rows: 8, regions: [{ view: "Visualizer", at: [1, 1, 9, 4], draws }, { view: "Execute", at: [1, 5, 9, 4] }, { view: "Running", at: [10, 1, 3, 8] }] } });
  expect(await send(ENGINE, stage("2D"))).toBe("Accepted");
  await showsDesk("another window stores Stage in 2D");
  for (const name of ["Full screen", "Own window"]) await expect(roomButtonOf(view, name), `2D has no button ${name}`).toHaveCount(0);
  expect(await send(ENGINE, stage("3D"))).toBe("Accepted");
  await expect(canvas).toBeVisible();

  // The computer takes the 3D away, as after a fault of its graphics: the message shows, and full screen ends on the desk, so a press gets to Blackout. When the 3D comes back, the view and full screen work again.
  /** The computer takes the 3D of `shown` away. The answer gives it back. */
  const lose3D = async (shown: Locator) => {
    const lost = await shown.evaluateHandle((element) => {
      const drawn = element instanceof HTMLCanvasElement ? element : element.querySelector("canvas")!;
      const extension = drawn.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
      extension.loseContext();
      return extension;
    });
    return () => lost.evaluate((extension) => extension.restoreContext());
  };
  const noPicture = (of: Locator) => of.getByText("3D does not work on this computer. Select 2D.", { exact: true });
  const blackout = barOf(page).getByRole("button", { name: /^Blackout/ });
  await fillDisplay();
  const giveBack = await lose3D(canvas);
  await expect(noPicture(view)).toBeVisible();
  await showsDesk("the computer took the 3D away");
  await same("the lost 3D");
  await blackout.click();
  await afterEngine(async () => (await lit())["1/6"] ?? 0, { message: "a press on Blackout after the 3D went" }).toBe(0);
  await blackout.click();
  await same("Blackout on and off again");
  await giveBack();
  await expect(canvas, "the view is back with the 3D").toBeVisible();
  await expect(noPicture(view)).toHaveCount(0);
  await drawnAs(canvas, "the red Mover after the 3D is back", isRed);
  await fillDisplay();
  await pressIn(view, "Full screen");
  await showsDesk("a press after the 3D is back");
  await same("full screen");

  // A browser that blocks the window: the desk says what to do and keeps the view.
  await page.evaluate(() => {
    const open = window.open;
    window.open = () => {
      window.open = open;
      return null;
    };
  });
  await pressIn(view, "Own window");
  await expect(view.getByText("The browser did not open the window. Allow pop-up windows for this page.", { exact: true })).toBeVisible();
  expect(await held(), "no window holds the view").toBe(false);

  /** The page `own` draws the view, and the desk says where it is. */
  const expectOwn = async (own: Page) => {
    await expect(canvasOf3D(viewOf(own)), "the own window shows the view").toBeVisible();
    await expect(view.getByText(IN_ITS_WINDOW, { exact: true })).toBeVisible();
    await expect(canvas, "the desk does not show the view").toBeHidden();
    for (const each of [view, viewOf(own)]) await expect(roomButtonOf(each, "Own window"), "the view is in its own window already").toHaveCount(0);
    expect(await held()).toBe(true);
  };
  /** The operator presses Own window, and a window opens with the view. */
  const openOwn = async () => {
    const opens = page.waitForEvent("popup");
    await pressIn(view, "Own window");
    const own = await opens;
    await expectOwn(own);
    return own;
  };
  /** The view is on the desk, and Edit room is off as for each view that was hidden. */
  const expectBack = async (why: string) => {
    await expect(canvas, `the view is on the desk: ${why}`).toBeVisible();
    await expect(view.getByText(IN_ITS_WINDOW, { exact: true })).toHaveCount(0);
    await expect(editRoomOf(view)).toHaveAttribute("aria-pressed", "false");
    expect(await held()).toBe(false);
  };

  // The own window opens from full screen, with Edit room on.
  await editRoom(view);
  await expect(placeXOf(view)).toHaveValue("-4.80 m");
  await fillDisplay();
  const own = await openOwn();
  const ownView = viewOf(own);
  await showsDesk("the view is in its own window");
  await checkLayout(page, "the desk while the view is in its own window");
  await expect(own).toHaveTitle("Visualizer - own-window");
  await expect(barOf(own), "the own window has only the view").toHaveCount(0);
  await drawnAs(canvasOf3D(ownView), "the red Mover in the own window", isRed);
  const asked = lights;
  expect(await drawing(page, own), "only the own window draws").toEqual([false, true]);
  expect(lights, "the desk asks for no light while it does not draw").toBe(asked);

  // The same selection and show: a press on the desk selects for the own window, and an edit in the own window is in the show.
  await editRoom(ownView);
  await expect(placeXOf(ownView), "the Mover is selected in the own window").toHaveValue("-4.80 m");
  await useLayout(page, "Programmer");
  await buttonIn(fixtures, "Mover").click();
  await press(buttonIn(fixtures, `LED Matrix line ${LINE - 5}`));
  await useLayout(page, "Stage");
  await expect(stripLengthOf(ownView), "the strip is selected in the own window").toHaveValue("1.00 m");
  await stripLengthOf(ownView).fill("5m");
  await stripLengthOf(ownView).press("Enter");
  await expect(stripLengthOf(ownView)).toHaveValue("5.00 m");
  expect((await query(ENGINE)).room.shapes.find(({ fixture }) => fixture === LINE)?.length).toBe(5000);
  await same("an edit in the own window");

  /** In ms: `expectPast` reads the last 10 s of the graph. They are steady, and then they have the old and the new value. */
  const [STEADY, CHANGED] = [15_000, 2000];
  /** WHY-SOURCES: Why on the desk follows channel 1/6 of the Mover, which the Grand Master sets to `level` and back to full. Its graph has the 10 s before and the new value. */
  const whyFollows = async (level: number) => {
    await pressChannel(page, "1/6");
    await clock.advance(STEADY);
    await expectPast(page, clock, { lowest: 0, highest: 255, now: 255 }, { lowest: 255, highest: 255 });
    expect(await send(ENGINE, { SetMaster: { level } })).toBe("Accepted");
    await clock.advance(CHANGED);
    await expectPast(page, clock, { lowest: 0, highest: 255, now: level }, { lowest: level, highest: 255 });
    await expectMasters(page, [{ name: "Grand Master", percent: Math.round(level / 2.55), values: [255, level] }], async () => (await lit())["1/6"]);
    expect(await send(ENGINE, { SetMaster: { level: 255 } })).toBe("Accepted");
    await same("the Grand Master down and up again");
  };
  await whyFollows(128);
  expect(await drawing(page, own), "only the own window draws while the desk shows Why").toEqual([false, true]);
  await useLayout(page, "Stage");

  // A reload, and a lost connection in full screen: the own window has the view again with no press.
  await own.reload();
  await expectOwn(own);
  await drawnAs(canvasOf3D(ownView), "the red Mover in the first picture after a reload", isRed);
  expect(await drawing(page, own), "after a reload only the own window draws").toEqual([false, true]);
  const lose = async (of: Page) => {
    await of.evaluate(() => (window as unknown as { sockets: Set<WebSocket> }).sockets.forEach((socket) => socket.close()));
    await expect(of.getByText("Engine not connected", { exact: true })).toBeVisible();
  };
  await own.bringToFront(); // Headless Chromium gives full screen only to the window in front, and a new window is not in front there.
  await pressIn(ownView, "Full screen");
  await expect(own.locator("html:fullscreen"), "the full page of the own window fills the display, with its messages").toHaveCount(1);
  const giveBackOwn = await lose3D(canvasOf3D(ownView));
  await expect(noPicture(ownView)).toBeVisible();
  await expect(own.locator("html:fullscreen"), "full screen stays in the own window while it has no 3D").toHaveCount(1);
  await giveBackOwn();
  await expect(canvasOf3D(ownView)).toBeVisible();
  await expect(own.locator("html:fullscreen"), "full screen stays when the 3D is back").toHaveCount(1);
  await lose(own);
  await expectBack("the own window lost the engine");
  await expect(own.locator("html:fullscreen"), "full screen stays while the window connects again").toHaveCount(1);
  await page.clock.runFor(RETRY_MS);
  await expectOwn(own);
  expect(await drawing(page, own), "after a lost connection only the own window draws").toEqual([false, true]);

  // A third window waits for the second one.
  const third = await context.newPage();
  await third.goto(own.url());
  await expect(third.getByText(IN_ANOTHER_WINDOW, { exact: true })).toBeVisible();
  await expect(canvasOf3D(viewOf(third))).toBeHidden();
  expect(await drawing(page, own, third), "the window that waits draws nothing").toEqual([false, true, false]);
  await own.close();
  await expect(third.getByText(IN_ANOTHER_WINDOW, { exact: true })).toHaveCount(0);
  await expectOwn(third);
  await drawnAs(canvasOf3D(viewOf(third)), "the red Mover in the first picture of the window that waited", isRed);
  expect(await drawing(page, third), "the window that waited draws").toEqual([false, true]);
  await third.close();
  await expectBack("the last window closed");
  await drawnAs(canvas, "the red Mover on the desk again", isRed);
  expect(await drawing(page), "the desk draws again").toEqual([true]);
  await editRoom(view);
  await expect(stripLengthOf(view), "the edit of the own window").toHaveValue("5.00 m");
  await same("the closed window");

  // The page of the own window ends and its window stays, as after a crash. The next press loads the page again in the same window.
  const last = await openOwn();
  await last.evaluate(() => void (location.href = "about:blank"));
  await expectBack("the page of the own window ended");
  await pressIn(view, "Own window");
  await expectOwn(last);
  expect(context.pages().length, "no second own window").toBe(2);
  await last.close();
  await expectBack("the window closed");
  await whyFollows(64);
  await useLayout(page, "Stage");

  // The desk loses the engine in full screen: the desk shows, with its message.
  await fillDisplay();
  await lose(page);
  await showsDesk("the engine is lost");
  await page.clock.runFor(RETRY_MS);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await same("each window");

  // The part that draws the 3D does not load, and full screen is on in that time: the desk shows, with the message.
  let refuses = () => {};
  const refused = new Promise<void>((done) => void (refuses = done));
  await page.route(/stage-3d/, async (route) => {
    await refused;
    await route.abort();
  });
  await page.reload();
  await expect(page.getByTestId("status")).toHaveText("connected");
  await useLayout(page, "Stage");
  await fillDisplay();
  refuses();
  await expect(noPicture(view)).toBeVisible();
  await showsDesk("the 3D part did not load");
  await same("the 3D part that did not load");
});

// VISUALIZER-ROOM: the operator hangs the Mover and looks at it from each side. A cue stack holds the Mover in red, with its tilt in the middle of its travel.
// The gestures of the owner move only the eye: a drag and a swipe with 2 fingers go around, Shift goes to the side, Option looks around, and a pinch goes to the point under the pointer. F and Frame show the selection.
// Edit room has the fields X, Y, Z and Angle X, Y, Z, and Hang, Stand and Back to row. M and R start a shift by the keys, with an axis and a value that is relative, or absolute after "=".
// A drag on a selected fixture moves it over the floor at its height. Escape and another selection stop it. Each act is 1 step of Undo, and no act changes a channel.
test("hang the red Mover, turn it and shift it with the fields, the keys and the pointer: its light goes down from its new place, 1 Undo takes each act back, and no channel changes", { tag: ["@VIEW-3D"] }, async ({ page, reopen, network }, testInfo) => {
  const file = testInfo.outputPath("hang.bossylights");
  copyFileSync(GARAGE, file);
  const { engine: ENGINE } = await reopen(file);
  const { address } = await network.plug("Strip");
  const { programmer, fixtures, buttonIn, press, makeRed, expectOutput } = await programmerDesk(page, ENGINE, address);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const canvas = canvasOf3D(view);
  type Picture = Awaited<ReturnType<typeof pictureOf>>;
  type Three = [number, number, number];
  const same = (as: Picture) => (picture: Picture) => String(picture) === String(as);
  const other = (than: Picture) => (picture: Picture) => String(picture) !== String(than);
  const drawn = (what: string, holds: (picture: Picture) => boolean = () => true) => drawnAs(canvas, what, holds, EDGE_PX);
  const button = (name: string) => roomButtonOf(view, name);
  const roomNow = async () => (await query(ENGINE)).room;
  /** A press on the button of a fixture in another window: all windows have 1 selection. */
  const select = async (fixture: number) => {
    expect(await request(ENGINE, { Select: { press: { Fixture: { fixture } } } })).toBe("Accepted");
    await settled(page);
  };
  const edge = () => edgeOf(canvas, () => select(1));

  await makeRed("Mover");
  expect(await send(ENGINE, { SetChannel: { channel: { universe: 1, address: 3 }, value: 128 } })).toBe("Accepted");
  await expectOutput({ "1/3": 128, "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255 }, "the Mover is red at full, with its tilt in the middle");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await settled(page);
  await press(buttonIn(fixtures, "Mover"));
  await expectOutput({}, "the cue stack holds the red Mover");
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  const start = await roomNow();

  // The eye. Each gesture starts at the Mover, which is far from the middle of the room and near the lower edge of the picture.
  type At = Awaited<ReturnType<typeof edge>>;
  /** Checks that the middle of the Mover is `dx` and `dy` px from where it was in the picture. The room is `near` px. */
  const expectAt = (now: At, was: At, [dx, dy]: [number, number], near: number, why: string) => {
    expect(Math.abs(now.x - was.x - dx), `${why}: ${now.x} px from the left, and ${was.x} before`).toBeLessThanOrEqual(near);
    expect(Math.abs(now.y - was.y - dy), `${why}: ${now.y} px from the top, and ${was.y} before`).toBeLessThanOrEqual(near);
  };
  const drag = async (from: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const part of [0.25, 0.5, 0.75, 1]) await page.mouse.move(from.x + dx * part, from.y + dy * part);
  };
  /** The operator holds `key` during `act`. */
  const holding = async (key: "Shift" | "Alt" | "Control", act: () => Promise<unknown>) => {
    await page.keyboard.down(key);
    await act();
    await page.keyboard.up(key);
  };
  const looks: Record<string, Picture> = {};
  for (const name of ["Front", "Side", "Top"]) {
    await pressIn(view, name);
    looks[name] = await drawn(`the rig from ${name}`, (picture) => Object.values(looks).every((each) => other(each)(picture)));
  }
  const front = async () => {
    await pressIn(view, "Front");
    await drawn("the rig from Front again", same(looks.Front));
  };
  await front();
  const seen = await edge();

  await drag(seen, 200, 30);
  await page.mouse.up();
  await drawn("the room turned with a drag", other(looks.Front));
  expectAt(await edge(), seen, [0, 0], Math.max(seen.wide, seen.high), "a drag goes around the point under the pointer");
  await front();
  await page.mouse.move(seen.x, seen.y);
  await page.mouse.wheel(80, 0);
  await drawn("the room turned with a swipe", other(looks.Front));
  await front();
  await holding("Shift", async () => {
    await drag(seen, 80, -40);
    await page.mouse.up();
  });
  expectAt(await edge(), seen, [80, -40], 4, "with Shift the picture goes with the pointer");
  await front();
  await page.mouse.move(seen.x, seen.y);
  await holding("Shift", () => page.mouse.wheel(60, 0));
  await drawn("the room to the side with Shift and a swipe", other(looks.Front));
  const aside = await edge();
  expect(Math.abs(aside.x - seen.x), "Shift and a swipe go to the side").toBeGreaterThan(10);
  expect(Math.abs(aside.y - seen.y), "Shift and a swipe to the side keep the height").toBeLessThanOrEqual(4);

  // Chromium sends a pinch as the wheel with Control. The app sends the gestures of Safari.
  const pinches: Record<string, () => Promise<unknown>> = {
    "the wheel with Control": () => holding("Control", () => page.mouse.wheel(0, -300)),
    "a gesture of Safari": () =>
      canvas.evaluate((element, at) => {
        for (const [name, scale] of [["gesturestart", 1], ["gesturechange", 1.5], ["gesturechange", 2], ["gestureend", 2]] as const) element.dispatchEvent(Object.assign(new Event(name, { bubbles: true, cancelable: true }), { scale, ...at }));
      }, { clientX: seen.x, clientY: seen.y }),
  };
  for (const [name, pinch] of Object.entries(pinches)) {
    await front();
    await page.mouse.move(seen.x, seen.y);
    await pinch();
    await drawn(`the room nearer with ${name}`, other(looks.Front));
    const nearer = await edge();
    expect(nearer.wide, `${name}: the Mover is larger`).toBeGreaterThan(1.2 * seen.wide);
    expectAt(nearer, seen, [0, 0], seen.wide / 2, `${name} goes to the point under the pointer`);
  }

  await front();
  await canvas.focus();
  await pressKeys(page, "f");
  const framed = await drawn("the Mover with F", other(looks.Front));
  const middle = await edge();
  const box = await boxOf(canvas);
  expect(middle.wide, "F shows the Mover large").toBeGreaterThan(1.5 * seen.wide);
  expect(Math.abs(middle.x - box.x - box.width / 2), "F puts the Mover in the middle").toBeLessThanOrEqual(middle.wide / 2);
  expect(Math.abs(middle.y - box.y - box.height / 2), "F puts the Mover in the middle").toBeLessThanOrEqual(middle.high);
  await holding("Alt", async () => {
    await drag(middle, 40, 0);
    await page.mouse.up();
  });
  await drawn("the room with a look around", other(framed));
  expect(Math.abs((await edge()).x - middle.x), "Option looks around from the place of the eye").toBeGreaterThan(10);
  await front();
  await pressIn(view, "Frame");
  await drawn("the Mover with Frame", same(framed));
  await select(1);
  await pressIn(view, "Frame");
  await drawn("all fixtures with Frame, while none is selected", other(framed));
  await select(1);
  expect(await roomNow(), "no gesture moves a fixture").toEqual(start);
  await expectOutput({}, "each gesture of the eye");

  // The fields. From each side the Mover goes where its new value says.
  await editRoom(view);
  await checkLayout(page, "Edit room");
  /** The room with the Mover at `at` and `turn`, and all else as at the start. */
  const mover = (at: Three, turn: Three = [0, 0, 0]) => ({ ...start, places: start.places.map((each) => (each.fixture === 1 ? { ...each, at, turn, own: true } : each)) });
  for (const [name, value] of Object.entries({ X: "-4.80 m", Y: "0.00 m", Z: "0.00 m", "Angle X": "0°", "Angle Y": "0°", "Angle Z": "0°" })) await expect(roomFieldOf(view, name), name).toHaveValue(value);
  const ways: Array<[look: string, field: string, text: string, shows: string, goes: (dx: number, dy: number) => boolean]> = [
    ["Front", "Y", "2m", "2.00 m", (dx, dy) => dy < -10 && Math.abs(dx) < 10],
    ["Front", "X", "-300cm", "-3.00 m", (dx, dy) => dx > 10 && Math.abs(dy) < 10],
    ["Top", "Z", "1500mm", "1.50 m", (dx, dy) => dy > 10 && Math.abs(dx) < 10],
    ["Side", "Z", "0", "0.00 m", (dx, dy) => Math.abs(dx) > 10 && Math.abs(dy) < 10],
  ];
  for (const [look, field, text, shows, goes] of ways) {
    await pressIn(view, look);
    const was = await edge();
    await typeIn(view, field, text, shows);
    const now = await edge();
    expect(goes(now.x - was.x, now.y - was.y), `${look}, ${field} ${text}: the Mover goes from ${was.x}, ${was.y} to ${now.x}, ${now.y}`).toBe(true);
  }
  expect(await roomNow()).toEqual(mover([-3000, 2000, 0]));
  await pressIn(view, "Front");
  const straight = await drawn("the Mover with no angle");
  for (const [field, text, shows] of [["Angle X", "-12.5", "-12.5°"], ["Angle Z", "-180 °", "-180°"], ["Angle Y", "30°", "30°"]]) await typeIn(view, field, text, shows);
  await drawn("the Mover with its angles", other(straight));
  for (const wrong of ["181", "30q"]) {
    await roomFieldOf(view, "Angle Y").fill(wrong);
    await roomFieldOf(view, "Angle Y").press("Enter");
    await expect(roomFieldOf(view, "Angle Y"), `${wrong} is refused`).toHaveAttribute("aria-invalid", "true");
    await roomFieldOf(view, "Angle Y").press("Escape");
    await expect(roomFieldOf(view, "Angle Y")).toHaveValue("30°");
  }
  expect(await roomNow()).toEqual(mover([-3000, 2000, 0], [-125, 300, -1800]));
  await expectOutput({}, "each field of the place");

  // Stand and Hang: with its tilt in the middle, the light goes straight up from the floor and straight down from the top of the room.
  const expectLight = async (goes: "up" | "down") => {
    const { y } = await edge();
    const reds = (await pointsIn(canvas, await drawn("the red light"), isRedPoint, EDGE_PX)).map(([, at]) => at);
    expect(reds.length, "the light shows").toBeGreaterThan(0);
    const mean = reds.reduce((sum, at) => sum + at, 0) / reds.length;
    if (goes === "up") expect(mean, "the light is over the Mover").toBeLessThan(y);
    else expect(mean, "the light is under the Mover").toBeGreaterThan(y);
  };
  await pressIn(view, "Stand");
  await expect(roomFieldOf(view, "Y")).toHaveValue("0.00 m");
  expect(await roomNow(), "Stand keeps X, Z and Angle Y").toEqual(mover([-3000, 0, 0], [0, 300, 0]));
  await expectLight("up");
  await pressIn(view, "Hang");
  await expect(roomFieldOf(view, "Y")).toHaveValue("4.00 m");
  await expect(roomFieldOf(view, "Angle Z")).toHaveValue("180°");
  expect(await roomNow(), "Hang keeps X, Z and Angle Y").toEqual(mover([-3000, 4000, 0], [0, 300, 1800]));
  await expectLight("down");
  await expectOutput({}, "Stand and Hang");

  // The keys, with the focus in the picture. The picture shows the text before Enter, and the engine does not have it.
  let at: Three = [-3000, 4000, 0];
  let turn: Three = [0, 300, 1800];
  const [shift, angle] = [button("Shift place"), button("Shift angle")];
  /** Only the button of the act that asks for a value is on. */
  const expectAsks = async (act: "Shift place" | "Shift angle" | undefined) => {
    await expect(shift).toHaveAttribute("aria-pressed", String(act === "Shift place"));
    await expect(angle).toHaveAttribute("aria-pressed", String(act === "Shift angle"));
    await expect(editRoomOf(view)).toHaveAttribute("aria-pressed", "true");
  };
  await canvas.focus();
  const hangs = await drawn("the Mover that hangs");
  await pressKeys(page, "M X -25cm");
  await expectAsks("Shift place");
  await expect(view.getByText("Shift place X -25cm", { exact: true })).toBeVisible();
  await drawn("the Mover 25 cm to the left before Enter", other(hangs));
  expect(await roomNow(), "no Enter, so no act").toEqual(mover(at, turn));
  await pressKeys(page, "Escape");
  await expectAsks(undefined);
  await drawn("the Mover as before", same(hangs));
  const typed: Array<[keys: string, at: Three, turn: Three]> = [
    ["M X -25cm Enter", [-3250, 4000, 0], [0, 300, 1800]],
    ["M X =1.2 Enter", [1200, 4000, 0], [0, 300, 1800]],
    ["M Y -500mm Enter", [1200, 3500, 0], [0, 300, 1800]],
    ["M Z 25 Backspace Enter", [1200, 3500, 2000], [0, 300, 1800]],
    ["R Y 15 Enter", [1200, 3500, 2000], [0, 450, 1800]],
    ["R Y =-90 Enter", [1200, 3500, 2000], [0, -900, 1800]],
    // The last act and the last axis count, and an angle goes on over the half turn.
    ["M R X Z 2.5 Enter", [1200, 3500, 2000], [0, -900, -1775]],
  ];
  for (const [keys, to, turned] of typed) {
    await pressKeys(page, keys);
    await expectAsks(undefined);
    [at, turn] = [to, turned];
    expect(await roomNow(), keys).toEqual(mover(at, turn));
  }
  // No axis: Enter does nothing, and the desk still asks.
  await pressKeys(page, "M 1 Enter");
  await expectAsks("Shift place");
  await pressKeys(page, "Escape");
  await expectAsks(undefined);
  await pressKeys(page, "M Z 99m Enter");
  await expect(view.getByRole("alert")).toContainText("100 m");
  expect(await roomNow(), "over the limit").toEqual(mover(at, turn));
  // The button starts it too, and the keys go on from there.
  await shift.click();
  await expectAsks("Shift place");
  await pressKeys(page, "X 1 Enter");
  await expectAsks(undefined);
  at = [2200, 3500, 2000];
  expect(await roomNow(), "Shift place, X 1 and Enter").toEqual(mover(at, turn));
  await expectOutput({}, "each shift by the keys");

  // Another selection from another window ends the question. With 2 fixtures a field is empty while their values are different, and a new value goes to each one.
  await canvas.focus();
  await pressKeys(page, "M X 1");
  await select(4);
  await expectAsks(undefined);
  await pressKeys(page, "1 Enter");
  expect(await roomNow(), "Enter after another selection").toEqual(mover(at, turn));
  await expect(roomFieldOf(view, "Y")).toHaveValue("");
  await expect(roomFieldOf(view, "Y")).toHaveAttribute("placeholder", "Various");
  await typeIn(view, "Y", "1", "1.00 m");
  const both = await roomNow();
  expect(both.places.filter(({ at: [, y] }) => y === 1000).map(({ fixture }) => fixture).sort()).toEqual([1, 4]);
  await pressUndo(page);
  expect(await roomNow(), "1 Undo takes both back").toEqual(mover(at, turn));
  await select(4);
  await select(1);
  await canvas.focus();
  await pressKeys(page, "M");
  await expectAsks(undefined);
  await expect(view).toContainText("Select a fixture");
  await select(1);

  // The pointer, from Top, where the Mover is near the lower edge of the picture: the Mover goes with it over the floor, at its height. The release is 1 act.
  await pressIn(view, "Top");
  const above = await edge();
  const over = await drawn("the room from Top");
  await drag(above, 80, -30);
  await drawn("the Mover under the pointer before the release", other(over));
  expect(await roomNow(), "no release, so no act").toEqual(mover(at, turn));
  await page.mouse.up();
  await settled(page);
  const dragged = (await roomNow()).places.find(({ fixture }) => fixture === 1)!.at;
  expect(dragged[0], "to the right").toBeGreaterThan(at[0]);
  expect(dragged[2], "to the back").toBeLessThan(at[2]);
  expect(await roomNow(), "only X and Z of the Mover").toEqual(mover([dragged[0], at[1], dragged[2]], turn));
  expectAt(await edge(), above, [80, -30], above.wide / 2, "the Mover is under the pointer");
  await pressUndo(page);
  expect(await roomNow(), "1 Undo takes the drag back").toEqual(mover(at, turn));
  await canvas.focus();
  await pressKeys(page, "M X");
  await drag(above, 80, -30);
  await page.mouse.up();
  await settled(page);
  await expectAsks(undefined);
  const along = (await roomNow()).places.find(({ fixture }) => fixture === 1)!.at;
  expect(along[0], "along X").toBeGreaterThan(at[0]);
  expect(await roomNow(), "only X of the Mover").toEqual(mover([along[0], at[1], at[2]], turn));
  await pressUndo(page);
  await canvas.focus();
  await pressKeys(page, "R");
  await expectAsks("Shift angle");
  await drag(above, 60, 0);
  await drawn("the Mover turned before the release", other(over));
  expect(await roomNow(), "no release, so no act").toEqual(mover(at, turn));
  await page.mouse.up();
  await settled(page);
  await expectAsks(undefined);
  const turned = (await roomNow()).places.find(({ fixture }) => fixture === 1)!.turn;
  expect(turned[1], "around Y").not.toBe(turn[1]);
  expect(await roomNow(), "only Angle Y of the Mover").toEqual(mover(at, [turn[0], turned[1], turn[2]]));
  await pressUndo(page);
  expect(await roomNow(), "1 Undo takes the turn back").toEqual(mover(at, turn));

  const stops: Record<string, [stop: () => Promise<unknown>, after: () => Promise<unknown>]> = {
    Escape: [() => page.keyboard.press("Escape"), async () => {}],
    "another selection": [() => select(4), () => select(4)],
  };
  for (const [name, [stop, after]] of Object.entries(stops)) {
    await drag(above, 80, -30);
    await stop();
    await page.mouse.move(above.x + 100, above.y - 40);
    await page.mouse.up();
    await settled(page);
    await after();
    await drawn(`the room after ${name} stopped the drag`, same(over));
    expect(await roomNow(), `${name} stops the drag`).toEqual(mover(at, turn));
    await expectAsks(undefined);
  }
  // Beside the Mover a drag still moves the eye.
  await drag({ x: box.x + 12, y: box.y + 12 }, 60, 20);
  await page.mouse.up();
  await drawn("the room turned with a drag beside the Mover", other(over));
  expect(await roomNow()).toEqual(mover(at, turn));

  await pressIn(view, "Back to row");
  await expect(roomFieldOf(view, "X")).toHaveValue("-4.80 m");
  expect(await roomNow(), "each fixture has its start place").toEqual(start);
  await pressUndo(page);
  expect(await roomNow(), "Undo of Back to row").toEqual(mover(at, turn));
  await pressIn(view, "Hang");
  await expect(roomFieldOf(view, "Y")).toHaveValue("4.00 m");
  await expectOutput({}, "the drags, Back to row and Undo");

  // Escape ends the question first and Edit room next. Another layout ends both, and Enter sends nothing after it.
  const hung = await roomNow();
  await canvas.focus();
  await pressKeys(page, "M X 1 Escape");
  await expectAsks(undefined);
  await pressKeys(page, "Escape");
  await expect(editRoomOf(view)).toHaveAttribute("aria-pressed", "false");
  await pressKeys(page, "M X 1 Enter");
  await expect(editRoomOf(view), "the keys do nothing while Edit room is off").toHaveAttribute("aria-pressed", "false");
  await editRoom(view);
  await canvas.focus();
  await pressKeys(page, "M X 1");
  await expectAsks("Shift place");
  await useLayout(page, "Patch");
  await useLayout(page, "Stage");
  await expect(editRoomOf(view), "Edit room is off after another layout").toHaveAttribute("aria-pressed", "false");
  await canvas.focus();
  await pressKeys(page, "Enter");
  expect(await roomNow(), "no Enter, so no act").toEqual(hung);
});

// VISUALIZER-ROOM: the operator makes the garage to scale, 5 x 12 x 2.6 m, with a booth, and hangs the red Mover in it. A cue stack holds the Mover, and the pump of the hazer at 20%.
// The Mover shines at an angle of 30 degrees, so its light would come out of the right side of the booth: only a light that stops at the top of the booth is dark there from Front and from Side.
// A wall and a side of the room stop the light too. A booth under half of the beam stops only that half.
// Haze is only in the picture. A press selects a side, a wall or a booth, and a drag then moves it. Measure gives the distance between 2 points.
// The 2 pictures are the same after a new address, a save and a restart. No edit of the room, of the camera or of the haze changes a channel.
test("make the garage to scale and move a booth under the light of the Mover: from Front and Side the light stops at the top of the booth, also after a new address and a restart, and no channel changes", { tag: ["@VIEW-3D"] }, async ({ page, reopen, network }, testInfo) => {
  test.slow();
  const file = testInfo.outputPath("garage-to-scale.bossylights");
  copyFileSync(GARAGE, file);
  const { engine: ENGINE } = await reopen(file);
  const { address } = await network.plug("Strip");
  const { programmer, fixtures, buttonIn, press, makeRed, expectOutput, lit } = await programmerDesk(page, ENGINE, address);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const canvas = canvasOf3D(view);
  type Picture = Awaited<ReturnType<typeof pictureOf>>;
  type Point = [number, number];
  const same = (as: Picture) => (picture: Picture) => String(picture) === String(as);
  const other = (than: Picture) => (picture: Picture) => String(picture) !== String(than);
  const drawn = (what: string, holds: (picture: Picture) => boolean = () => true) => drawnAs(canvas, what, holds, EDGE_PX);
  const button = (name: string) => roomButtonOf(view, name);
  const roomNow = async () => (await query(ENGINE)).room;
  /** A press on the button of a fixture in another window: all windows have 1 selection. */
  const select = async (fixture: number) => {
    expect(await request(ENGINE, { Select: { press: { Fixture: { fixture } } } })).toBe("Accepted");
    await settled(page);
  };
  const drag = async ([x, y]: Point, dx: number, dy = 0) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const part of [0.25, 0.5, 0.75, 1]) await page.mouse.move(x + dx * part, y + dy * part);
  };
  const metres = (mm: number) => `${(mm / 1000).toFixed(2)} m`;

  await makeRed("Mover");
  for (const [channel, value] of [[3, 128], [25, 51]]) expect(await send(ENGINE, { SetChannel: { channel: { universe: 1, address: channel }, value } })).toBe("Accepted");
  await expectOutput({ "1/3": 128, "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255, "1/25": 51 }, "the red Mover with its tilt in the middle, and the pump of the hazer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await settled(page);
  const [added] = (await query(ENGINE)).cues.slice(-1);
  await press(buttonIn(fixtures, "Mover"));
  await expectOutput({}, "the cue stack holds the light");
  await page.setViewportSize({ width: 1600, height: 1400 });
  await fitted(page);
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();

  // The room as it starts, and the haze. It is no channel: the picture has the higher one of it and of the real hazer, and it does not fix the size of the room.
  const start = await roomNow();
  await editRoom(view);
  const { sides: [left, right, back, front], height } = start.size;
  for (const [name, value] of Object.entries({ "Left side": metres(left), "Right side": metres(right), "Back side": metres(back), "Front side": metres(front), Height: metres(height), Haze: "0%" })) await expect(fieldIn(view, "Room", name), name).toHaveValue(value);
  const clear = await drawn("the light in the smoke of the hazer");
  await typeAll(view, "Room", { Haze: ["10", "10%"] });
  await drawn("the same light with less haze than the hazer makes", same(clear));
  await typeAll(view, "Room", { Haze: ["60 %", "60%"] });
  await drawn("more light in the beam with more haze", (picture) => rednessOf(picture) > rednessOf(clear));
  expect(await roomNow(), "only the haze").toEqual({ ...start, haze: 60 });

  // A side is where the operator types it. The other sides and all fixtures stay.
  await typeAll(view, "Room", { "Left side": ["-2.5", "-2.50 m"] });
  expect(await roomNow(), "only the left side").toEqual({ ...start, haze: 60, size: { sides: [-2500, right, back, front], height } });
  await typeAll(view, "Room", { "Right side": ["250cm", "2.50 m"], "Back side": ["-6m", "-6.00 m"], "Front side": ["6000 mm", "6.00 m"], Height: ["8", "8.00 m"] });
  expect(await roomNow()).toEqual({ ...start, haze: 60, size: { sides: [-2500, 2500, -6000, 6000], height: 8000 } });
  for (const [name, text, was] of [["Height", "999m", "8.00 m"], ["Haze", "101", "60%"]]) {
    await fieldIn(view, "Room", name).fill(text);
    await fieldIn(view, "Room", name).press("Enter");
    await expect(fieldIn(view, "Room", name), `${name} ${text} is refused`).toHaveAttribute("aria-invalid", "true");
    await fieldIn(view, "Room", name).press("Escape");
    await expect(fieldIn(view, "Room", name)).toHaveValue(was);
  }

  // In a room of 8 m the light goes down farther than half of the room.
  await typeAll(view, "Place", { X: ["-0.3", "-0.30 m"], Z: ["-2.3", "-2.30 m"] });
  await pressIn(view, "Hang");
  await expect(fieldIn(view, "Place", "Y")).toHaveValue("8.00 m");
  await pressIn(view, "Front");
  const { y, height: high } = await boxOf(canvas);
  expect(Math.max(...(await redLight(canvas)).map(([, at]) => at)), "the light goes to the lower part of the room").toBeGreaterThan(y + 0.6 * high);
  await typeAll(view, "Room", { Height: ["2.6", "2.60 m"] });
  await expect(fieldIn(view, "Place", "Y"), "another height moves no fixture").toHaveValue("8.00 m");
  await pressIn(view, "Hang");
  await expect(fieldIn(view, "Place", "Y")).toHaveValue("2.60 m");
  await typeAll(view, "Place", { "Angle Z": ["-150", "-150°"] });
  await expectOutput({}, "the haze, the size of the room and the place of the Mover");

  // Where the floor and the top of the booth, at 1.1 m, are in the 2 pictures: a line of LEDs is there for a moment. Its lower edge is at its place, and its middle 6 cm over it.
  const looks = ["Front", "Side"] as const;
  await select(1);
  await select(6);
  await typeAll(view, "Place", { X: ["0.56", "0.56 m"], Z: ["-2.3", "-2.30 m"] });
  const rows = { Front: { floor: 0, top: 0 }, Side: { floor: 0, top: 0 } };
  for (const [level, text] of [["floor", "0.00"], ["top", "1.04"]] as const) {
    await typeAll(view, "Place", { Y: [text, `${text} m`] });
    for (const look of looks) {
      await pressIn(view, look);
      const line = await edgeOf(canvas, () => select(6));
      rows[look][level] = level === "floor" ? line.top + line.high : line.y;
    }
  }
  await pressIn(view, "Back to row");
  await select(6);
  await select(1);
  /** The points of light from `look`, or from where the eye is when it `stays`, that are under the top of the booth, and those over it. A row of the picture that has the top itself counts as none. */
  const NEAR_PX = 6;
  const lightFrom = async (look: (typeof looks)[number], stays = false) => {
    if (!stays) await pressIn(view, look);
    const all = await redLight(canvas);
    return { under: all.filter(([, at]) => at > rows[look].top + NEAR_PX), over: all.filter(([, at]) => at < rows[look].top - NEAR_PX) };
  };
  const free = { Front: await lightFrom("Front"), Side: await lightFrom("Side") };
  for (const look of looks) {
    expect(free[look].under.length, `${look}: light under 1.1 m`).toBeGreaterThan(0);
    expect(free[look].over.length, `${look}: light over 1.1 m`).toBeGreaterThan(0);
  }
  expect(Math.max(...free.Front.under.map(([, at]) => at)), "the light stops at the floor").toBeLessThanOrEqual(rows.Front.floor + NEAR_PX);

  // A booth comes with its size, and a press on its button takes the mark away and brings it back.
  const room = await roomNow();
  await pressIn(view, "Add booth");
  await expect(button("Booth 1")).toHaveAttribute("aria-pressed", "true");
  for (const [name, value] of Object.entries({ Angle: "0°", Width: "1.80 m", Height: "1.10 m", Depth: "0.70 m" })) await expect(fieldIn(view, "Booth 1", name), name).toHaveValue(value);
  await checkLayout(page, "Edit room with a booth");
  await typeAll(view, "Booth 1", { X: ["0", "0.00 m"], Z: ["-2.3", "-2.30 m"] });
  type Thing = (typeof room.things)[number];
  const BOOTH: Thing = { thing: 1, kind: "Booth", at: [0, -2300], turn: 0, size: [1800, 1100, 700] };
  const withThings = (...things: Thing[]) => ({ ...room, things });
  expect(await roomNow(), "only the booth is new").toEqual(withThings(BOOTH));
  await button("Booth 1").click();
  await expect(button("Booth 1")).toHaveAttribute("aria-pressed", "false");
  await expect(fieldIn(view, "Booth 1", "X")).toHaveCount(0);
  await button("Booth 1").click();
  await expect(button("Booth 1")).toHaveAttribute("aria-pressed", "true");

  // The booth is under the Mover: no light under its top, and all the light over it.
  const expectStopped = async () => {
    for (const look of looks) {
      const now = await lightFrom(look);
      expect(now.under.length, `${look}: no light under the top of the booth`).toBe(0);
      const over = new Set(now.over.map(String));
      expect(free[look].over.filter((point) => !over.has(String(point))), `${look}: the light over the booth stays`).toEqual([]);
    }
  };
  await expectStopped();

  // From Front the operator drags the selected booth away. Before the release, and after Escape, the engine has the old place. The light is back, and 1 Undo brings the booth back.
  await pressIn(view, "Front");
  const box = await boxOf(canvas);
  const [middleX, middleY] = [box.x + box.width / 2, box.y + box.height / 2];
  const metre = (rows.Front.floor - rows.Front.top) / 1.1;
  const onBooth: Point = [middleX - 0.5 * metre, (rows.Front.floor + rows.Front.top) / 2];
  const under = await drawn("the booth under the Mover");
  await drag(onBooth, -1.7 * metre);
  await drawn("the booth under the pointer before the release", other(under));
  expect(await roomNow(), "no release, so no act").toEqual(withThings(BOOTH));
  await page.keyboard.press("Escape");
  await page.mouse.move(onBooth[0] - metre, onBooth[1]);
  await page.mouse.up();
  await drawn("the booth where it was", same(under));
  expect(await roomNow(), "Escape stops the drag").toEqual(withThings(BOOTH));
  await drag(onBooth, -1.7 * metre);
  await page.mouse.up();
  await settled(page);
  const [{ at: [away] }] = (await roomNow()).things;
  expect(away, "the booth went to the left").toBeLessThan(-1200);
  expect(await roomNow(), "only the X of the booth").toEqual(withThings({ ...BOOTH, at: [away, -2300] }));
  for (const look of looks) expect((await lightFrom(look)).under.length, `${look}: the light under 1.1 m is back`).toBeGreaterThan(0);
  await pressUndo(page);
  expect(await roomNow(), "1 Undo takes the drag back").toEqual(withThings(BOOTH));
  await expectStopped();

  // The booth under the back half of the beam, and then under its front half: from Side the light goes on beside it.
  const mean = (points: Point[]) => points.reduce((sum, [x]) => sum + x, 0) / points.length;
  const halves: Point[][] = [];
  for (const [text, shows] of [["-2.65", "-2.65 m"], ["-1.95", "-1.95 m"]] as const) {
    await typeAll(view, "Booth 1", { Z: [text, shows] });
    const half = (await lightFrom("Side")).under;
    expect(half.length, `Z ${text}: light beside the booth`).toBeGreaterThan(0);
    expect(half.length, `Z ${text}: less light than with no booth`).toBeLessThan(free.Side.under.length);
    halves.push(half);
  }
  const all = mean(free.Side.under);
  expect((mean(halves[0]!) - all) * (mean(halves[1]!) - all), "each half of the light is at its own side").toBeLessThan(0);

  // A wall in place of the booth. From Side the light behind it would show.
  await pressIn(view, "Remove booth");
  await expect(button("Booth 1")).toHaveCount(0);
  expect(await roomNow()).toEqual(withThings());
  await pressIn(view, "Add wall");
  for (const [name, value] of Object.entries({ Angle: "0°", Width: "4.00 m", Height: "2.60 m", Depth: "0.10 m" })) await expect(fieldIn(view, "Wall 1", name), name).toHaveValue(value);
  await typeAll(view, "Wall 1", { X: ["30cm", "0.30 m"], Z: ["-2.3", "-2.30 m"], Angle: ["90", "90°"] });
  const WALL: Thing = { thing: 1, kind: "Wall", at: [300, -2300], turn: 900, size: [4000, 2600, 100] };
  expect(await roomNow()).toEqual(withThings(WALL));
  expect((await lightFrom("Side")).under.length, "no light behind the wall").toBe(0);
  expect((await lightFrom("Front")).over.length, "light before the wall").toBeGreaterThan(0);
  await typeAll(view, "Wall 1", { Width: ["3", "3.00 m"], Depth: ["200mm", "0.20 m"] });
  expect(await roomNow()).toEqual(withThings({ ...WALL, size: [3000, 2600, 200] }));
  await fieldIn(view, "Wall 1", "Width").fill("5mm");
  await fieldIn(view, "Wall 1", "Width").press("Enter");
  await expect(fieldIn(view, "Wall 1", "Width"), "a wall of 5 mm is refused").toHaveAttribute("aria-invalid", "true");
  await fieldIn(view, "Wall 1", "Width").press("Escape");
  await pressIn(view, "Remove wall");
  expect(await roomNow()).toEqual(withThings());

  // A side of the room stops the light of a fixture in the room. The eye that the operator chose stays when the room gets another size.
  await lightFrom("Side");
  await typeAll(view, "Room", { "Right side": ["0.3", "0.30 m"] });
  const beside = await lightFrom("Side", true);
  expect(beside.under.length, "no light behind the right side").toBe(0);
  expect(beside.over.length, "light before the right side").toBeGreaterThan(0);
  await pressUndo(page);
  await expect(fieldIn(view, "Room", "Right side")).toHaveValue("2.50 m");
  await typeAll(view, "Room", { "Front side": ["5.5", "5.50 m"] });
  expect(await roomNow(), "3 sides and all places stay").toEqual({ ...room, size: { ...room.size, sides: [-2500, 2500, -6000, 5500] } });
  await pressUndo(page);
  expect(await roomNow()).toEqual(room);

  // The left side, from Front: a drag moves the eye until a press selects the side. Then a drag moves it along X.
  await pressIn(view, "Front");
  const full = await drawn("the room from Front");
  const onLeft: Point = [middleX - 0.47 * box.height, middleY];
  await drag(onLeft, -0.1 * box.height);
  await page.mouse.up();
  await drawn("the room turned with a drag", other(full));
  expect(await roomNow(), "a drag before a press moves the eye").toEqual(room);
  await pressIn(view, "Front");
  await drawn("the room from Front again", same(full));
  await page.mouse.click(...onLeft);
  const marked = await drawn("the left side with its mark", other(full));
  expect((await query(ENGINE)).programmer.fixtures, "the fixtures stay selected").toEqual([1]);
  await drag(onLeft, -0.1 * box.height);
  await drawn("the left side under the pointer before the release", other(marked));
  expect(await roomNow(), "no release, so no act").toEqual(room);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await drawn("the left side where it was", same(marked));
  await drag(onLeft, -0.1 * box.height);
  await page.mouse.up();
  await settled(page);
  const [moved] = (await roomNow()).size.sides;
  expect(moved, "the left side went to the left").toBeLessThan(-2600);
  expect(moved, "and it is under the pointer").toBeGreaterThan(-4000);
  expect(await roomNow(), "only the left side").toEqual({ ...room, size: { ...room.size, sides: [moved, 2500, -6000, 6000] } });
  await pressUndo(page);
  expect(await roomNow(), "1 Undo takes the drag back").toEqual(room);

  // The booth again. A press in the picture selects it while Edit room is on.
  await pressIn(view, "Add booth");
  await typeAll(view, "Booth 1", { X: ["0", "0.00 m"], Z: ["-2.3", "-2.30 m"] });
  await button("Booth 1").click();
  await expect(button("Booth 1")).toHaveAttribute("aria-pressed", "false");
  await pressIn(view, "Front");
  await page.mouse.click(...onBooth);
  await expect(button("Booth 1"), "a press in the picture selects the booth").toHaveAttribute("aria-pressed", "true");
  await expectOutput({}, "each booth, each wall, each side and each Undo");

  // Measure, from Top: a line of LEDs on the floor goes 3 m to the right, and the distance between its 2 places is 3 m.
  await select(1);
  await select(6);
  await pressIn(view, "Top");
  const ends: Point[] = [];
  for (const [text, shows] of [["-1.5", "-1.50 m"], ["1.5", "1.50 m"]] as const) {
    await typeAll(view, "Place", { X: [text, shows], Z: ["3", "3.00 m"] });
    const { x, y: at } = await edgeOf(canvas, () => select(6));
    ends.push([x, at]);
  }
  const measured = await roomNow();
  const says = view.getByText(/^Distance: \d+\.\d\d m$/);
  const measure = async () => {
    await pressIn(view, "Measure");
    await expect(button("Measure")).toHaveAttribute("aria-pressed", "true");
    await page.mouse.click(...ends[0]!);
    await settled(page);
    await expect(says, "1 point has no distance").toHaveCount(0);
    await page.mouse.click(...ends[1]!);
    await expect(says).toBeVisible();
  };
  await measure();
  const distance = Number(/[\d.]+/.exec(await says.innerText())![0]);
  expect(Math.abs(distance - 3), `${distance} m is about 3 m`).toBeLessThan(0.2);
  expect((await query(ENGINE)).programmer.fixtures, "a press on a fixture is a point and selects nothing").toEqual([6]);
  await select(4);
  await expect(says, "another selection keeps the distance").toBeVisible();
  await select(4);
  await page.mouse.click(...ends[0]!);
  await expect(says, "the third press is point 1 again").toHaveCount(0);
  const leaves: Record<string, [leave: () => Promise<unknown>, edits: string, asks: string]> = {
    Measure: [() => button("Measure").click(), "true", "false"],
    Escape: [() => page.keyboard.press("Escape"), "true", "false"],
    M: [() => pressKeys(page, "M"), "true", "true"],
    "Edit room": [() => editRoomOf(view).click(), "false", "false"],
  };
  for (const [name, [leave, edits, asks]] of Object.entries(leaves)) {
    if ((await button("Measure").getAttribute("aria-pressed")) === "true") await button("Measure").click();
    await measure();
    await leave();
    await expect(says, `${name} ends Measure`).toHaveCount(0);
    await expect(editRoomOf(view), `Edit room after ${name}`).toHaveAttribute("aria-pressed", edits);
    if (edits === "true") {
      await expect(button("Measure")).toHaveAttribute("aria-pressed", "false");
      await expect(button("Shift place")).toHaveAttribute("aria-pressed", asks);
    }
  }
  expect(await roomNow(), "Measure changes nothing").toEqual(measured);

  // Edit room is off: a press on the booth selects nothing. The line goes back to its row, and nothing is selected.
  await pressIn(view, "Front");
  await drawn("the room with no mark on the booth");
  await page.mouse.click(...onBooth);
  await settled(page);
  expect((await query(ENGINE)).programmer.fixtures).toEqual([6]);
  await editRoom(view);
  await expect(button("Booth 1"), "Edit room starts with no booth selected").toHaveAttribute("aria-pressed", "false");
  await pressIn(view, "Back to row");
  await select(6);
  await editRoomOf(view).click();
  await expect(editRoomOf(view)).toHaveAttribute("aria-pressed", "false");
  expect(await roomNow()).toEqual(withThings(BOOTH));
  await expectOutput({}, "Measure and the presses in the picture");

  // The 2 pictures of the garage are the same after a new address, and after a restart with the show file.
  const pictures = async () => {
    const seen: Picture[] = [];
    for (const look of looks) {
      await pressIn(view, look);
      seen.push(await drawn(`the garage from ${look}`));
    }
    return seen;
  };
  const expectPictures = async (as: Picture[], why: string) => {
    for (const [at, now] of (await pictures()).entries()) expect(same(as[at]!)(now), `${looks[at]}: the same picture ${why}`).toBe(true);
  };
  const garage = await pictures();
  await expectOutput(await moveMover(page, { 3: 128, 6: 255, 8: 18, 14: 255, 16: 255, 21: 5 }), "the red Mover at its new address");
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  await expectPictures(garage, "after a new address");
  const shows = await lit();
  const last = await roomNow();
  expect(last, "a new address changes nothing in the room").toEqual(withThings(BOOTH));

  const copy = testInfo.outputPath("garage-again.bossylights");
  await afterFile(file, () => JSON.parse(readFileSync(file, "utf8")).room).toEqual({ size: room.size, haze: 60, things: [BOOTH] });
  await afterFile(file, () => JSON.parse(readFileSync(file, "utf8")).patch.find((each: { fixture: number }) => each.fixture === 1).at).toEqual({ universe: 1, address: MOVER_TO });
  copyFileSync(file, copy);
  const { engine: AGAIN } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect((await query(AGAIN)).room, "the same room after a restart").toEqual(last);
  await useLayout(page, "Stage");
  await expect(canvas).toBeVisible();
  await stackOf(page, added.stack).click();
  await afterEngine(async () => litOf(1, (await sent(AGAIN, OUTPUT)).bytes), { message: "the cue stack after a restart" }).toEqual(shows);
  await settled(page);
  await expectPictures(garage, "after a restart");
});

/** The window at `engine` opens while the engine still reads the fixture library: until the returned function runs, each picture says so and the list of failures is empty, as the engine answers then. */
async function readsLibrary(page: Page, engine: string) {
  let reads = true;
  let toDesk: ((text: string) => void) | undefined;
  await page.routeWebSocket(`ws://${engine}/api`, (desk) => {
    toDesk = (text) => desk.send(text);
    desk.connectToServer().onMessage((message) => {
      const reply: unknown = JSON.parse(String(message));
      if (!reads || typeof reply !== "object" || reply === null) return desk.send(message);
      const seen = reply as { Picture?: { library: unknown }; Changed?: { library: unknown }; Failures?: { failures: unknown[] } };
      for (const picture of [seen.Picture, seen.Changed]) if (picture) picture.library = "Reading";
      if (seen.Failures) seen.Failures.failures = [];
      desk.send(JSON.stringify(seen));
    });
  });
  return async () => {
    reads = false;
    toDesk?.(JSON.stringify({ Picture: await query(engine) }));
  };
}

// VISUALIZER-LIVE: Patch lists the files of the fixture library that the desk cannot read, and the modes, each with its reason, because no such fixture can be in the patch and in the Visualizer. The window opens while the engine still reads the library, and the list comes when it is read. It is not there when the desk reads all files.
test("Patch lists the files and the modes that are not in the library, each with its reason, and no list when the desk reads all of them", { tag: ["@VIEW-3D"] }, async ({ page, openShow }, testInfo) => {
  const library = testInfo.outputPath("library");
  const allGood = testInfo.outputPath("all-good");
  for (const folder of [library, allGood]) mkdirSync(folder);
  const good = readFileSync("crates/fixture-library/tests/definitions/Generic-Generic-RGB.qxf", "utf8");
  const noSuchChannel = '<Mode Name="Broken"><Channel Number="0">Red</Channel><Head><Channel>1</Channel></Head></Mode>';
  writeFileSync(`${allGood}/good.qxf`, good);
  writeFileSync(`${library}/cut-off.qxf`, "<FixtureDefinition>");
  writeFileSync(`${library}/mixed.qxf`, good.replace("</FixtureDefinition>", `${noSuchChannel}</FixtureDefinition>`));
  const faults = page.getByRole("region", { name: "Patch", exact: true }).getByRole("list", { name: "Not in the library", exact: true });
  for (const { fixtures, files } of [{ fixtures: library, files: [/cut-off\.qxf.*[a-z]{3}/, /mixed\.qxf.*Broken.*[a-z]{3}/] }, { fixtures: allGood, files: [] }]) {
    const engine = await openShow(GARAGE, { fixtures });
    const read = await readsLibrary(page, engine);
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await useLayout(page, "Patch");
    await settled(page);
    await expect(faults, "the engine still reads the library").toHaveCount(0);
    await read();
    await expect(faults).toHaveCount(files.length > 0 ? 1 : 0);
    if (files.length === 0) continue;
    await expect(faults.getByRole("listitem")).toHaveText(files);
    // The reason is a sentence for the operator, and not the data of the engine.
    for (const text of await faults.getByRole("listitem").allInnerTexts()) expect(text).not.toMatch(/[{}"_]|HeadPastEnd|NotXml|ModeRefused/);
    await checkLayout(page);
  }
});

/**
 * PROGRAMMER-CHANNELS: the faders of Beam for each fixture of the garage rig, with the Focus of the Mover, and one strobe or speed of each at 100%, 0% and 40%. A strobe or a speed is a fader in percent from slow to fast over the values of its capability.
 * - The strobe of the Strobe has the values 9 to 255 of its channel 6, 1/86. The strobe of the Ball has 10 to 255 at 1/37, and the UV wash has all values of its channel 2, 1/28.
 * - The gobo rotation of the Mover to the left goes from fast at 134 to slow at 255 at 1/11, so 100% is 134.
 * `of` is the name of the channel: the fader of a capability is in a group with this name, because two wheels can have a capability with the same name.
 */
const BEAM: Array<{ fixture: string; of: string | null; fader: string; at: string; full: number; least: number; some: number; faders: Faders }> = [
  { fixture: "Strobe", of: "Strobe", fader: "Strobe effect with increasing speed", at: "1/86", full: 255, least: 9, some: 107, faders: { "Strobe effect with increasing speed": 100 } },
  { fixture: "Ball", of: "Strobe", fader: "Strobe effect, slow to fast", at: "1/37", full: 255, least: 10, some: 108, faders: { "Strobe effect, slow to fast": 100, "Pan/Tilt Speed": 100 } },
  { fixture: "UV wash", of: null, fader: "Strobe", at: "1/28", full: 255, least: 0, some: 102, faders: { Strobe: 100 } },
  {
    fixture: "Mover", of: "Gobo rotation", fader: "Gobo 2: Counter-clockwise rotation, speed decreasing", at: "1/11", full: 134, least: 255, some: 207,
    faders: {
      Focus: 100, "Pan/Tilt speed": 100, "Spot: Stroboscope, increasing speed": 100, "Wash: Stroboscope, increasing speed": 100,
      "Counter-clockwise rotation, speed decreasing": 100, "Clockwise rotation, speed increasing": 100,
      "Clockwise rotation, speed decreasing": [100, 100], "Counter-clockwise rotation, speed increasing": [100, 100],
      "Gobo 2: Clockwise rotation, speed increasing": 100, "Gobo 2: Counter-clockwise rotation, speed decreasing": 100, "Prism: Clockwise rotation, speed increasing": 100,
    },
  },
];
/** Each Record option, and the value of the channels that it records. The cue of the last one plays on. */
const RECORDS = [["Full output", 60], ["Touched fixtures", 70], ["Changed attributes", 80]] as const;
/** A cue has room for 64 values of channels: 65 channels with a free channel after each do not fit. */
const ODD = Array.from({ length: 65 }, (_, at) => 2 * at + 1);
/** The channels of `channels` in universe 2, each at `value`. */
const lineAt = (channels: readonly number[], value: number): Lit => Object.fromEntries(channels.map((channel) => [`2/${channel}`, value]));
const PIXEL = [1, 2, 3, 4];
/** The Fade of Release channels and Release, in seconds. */
const FADE = 2;
/** A cue stack and its button as the show file has them from a build with no channel values (c651974a): the Mover at full with Red 100%, which is the red of its Wash and Red on its colour wheel. The operator stored the layout Programmer, which had one view. */
const OLD_SHOW = '{"version":1,"looks":[{"look":1,"name":"Cue stack 1","cue":{"entries":[{"light":1,"count":3,"values":{"intensity":100,"colour":{"red":100,"green":0,"blue":0},"colour_palette":null,"position":null,"position_palette":null,"zoom":null,"gobos":[null,null,null]}}],"fade_in":0,"hold":1,"note":""}}],"execute":[{"look":1,"page":1,"cell":[1,1],"columns":1,"rows":1,"press":"Hybrid","held":"AtOnce","playback":"Button","start":"Now"}],"layouts":[{"name":"Programmer","columns":12,"rows":8,"regions":[{"view":"Programmer","at":[1,1,12,8]}]}]}';
const OLD: Lit = { "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255 };

// PROGRAMMER-CHANNELS (owner, 2026-12-11 and 2026-12-14; desk layout rounds 2 and 3): the attribute Channels has one fader for each channel of the first selected fixture, with the name of the channel,
// its DMX value and the name of the capability at that value. A press on the number of a channel selects it. "Channels" takes a range, "Value" gives a value to each selected channel, and the tools are
// All, None, Full, Zero and Release channels. A selected fader moves each selected channel. A value goes to each selected fixture of the same fixture type, and only to these. It has priority over each other value.
// A fader is pink while the programmer holds its channel, also at 0. The desk reads this from the engine, so it is the same after the page loads again. A text that does not fit changes no channel.
// Release channels and Release give the channels back with the Fade (owner, 2026-12-22): a speed fades, and a wheel or a shutter jumps (M20). The value goes back to the value below, not to 0.
// Beam has a fader for each strobe and each speed. A held value goes with its fixture when it moves, and goes away with a fixture that the operator removes or gives another type.
// Record stores the channels with each Record option, and the output does not change (M12). The level of the cue stack and the intensity of the programmer scale the channels of a strip, which has no dimmer.
// The intensity in the cue does not. More than 64 different values do not fit in a cue: Record says so, and the programmer keeps them.
// Touched fixtures and Full output also store the channels that another cue plays. The Fade in, Go, Back and the Fade out fade the channels of a cue, and a wheel jumps.
// With two modes of one fixture type, a value goes only to the mode of the first selected fixture. The pan and tilt limits hold for the channels of a cue, and not for the channels that the programmer holds.
// A show file from a build with no channel values opens, and its cue stack plays beside a new one with channels.
// The arrow keys go through each value of a speed. A longer name of a capability or a higher percent moves no control under the finger. Another fixture type shows its first channels, and none is selected.
// A layout that the operator stored before the views Attribute and Fixture selection keeps its regions, and the Programmer names the two views. Release is in the bar and beside Record (owner: "a small 2D preview beside Record and Release").
// The test cue-record.spec.ts does this with the 1,280 channels of the 4 lines of the LED Matrix, Blackout, and a start with the show file.
test("press Mover and UV wash, type 6 in Channels and 200 in Value: the output sends 200 at 1/6 and no other channel changes. Then use the faders, the tools, Beam, Release, the Fade, Record and the patch: only the channels of the selected fixtures change, and a recorded cue gives them again", { tag: ["@PROGRAMMER-LAYOUT", "@PROGRAMMER-CHANNELS"] }, async ({ page, engine: ENGINE, network, clock, reopen }, testInfo) => {
  test.slow();
  const { address } = await network.plug("Strip");
  const { programmer, fixtures, buttonIn, press, setFader, expectFaders, expectOutput, lit } = await programmerDesk(page, ENGINE, address);
  const [mover, uv, strobe, line] = ["Mover", "UV wash", "Strobe", "LED Matrix line 1"].map((name) => buttonIn(fixtures, name));
  const bar = await barControls(page);
  const release = bar.getByRole("button", { name: "Release", exact: true });
  const grandMaster = bar.getByRole("slider", { name: "Grand Master", exact: true });
  const tool = (name: string) => programmer.getByRole("button", { name, exact: true });
  const picks = programmer.getByRole("button", { name: /^Select channel \d+$/ });
  const picked = () => picks.and(page.locator('[aria-pressed="true"]')).evaluateAll((all) => all.map((button) => Number(button.getAttribute("aria-label")?.replace("Select channel ", ""))));
  const pick = (channel: number) => channelOf(page, channel).getByRole("button", { name: `Select channel ${channel}`, exact: true });
  /** The channel `channel` shows its name and `value`, and its thumb is pink while the programmer holds it. */
  const expectChannel = async (channel: number, name: string, value: number, held: boolean, why: string) => {
    await settled(page);
    await expect(channelOf(page, channel).getByRole("slider", { name, exact: true }), `channel ${channel} ${why}`).toHaveAttribute("aria-valuenow", String(value));
    await expectHeldThumbs(channelOf(page, channel), { [name]: held }, why);
  };
  const moveChannel = async (channel: number, key: string) => {
    const fader = channelOf(page, channel).getByRole("slider");
    await fader.focus();
    await fader.press(key);
  };

  // Mover, then UV wash, at full. Channels shows the Mover with the values at the output, and the programmer holds no channel.
  await press(mover);
  await press(uv);
  await setFader("Intensity", 100, "End");
  await expectOutput({ "1/6": 255, "1/14": 255, "1/27": 255 }, "the Mover and the UV wash at full");
  await showAttribute(page, "Channels");
  await expectChannel(6, "Spot: Dimmer", 255, false, "before a value by hand");

  // Channel 6 at 200 has priority over the intensity. The UV wash has another fixture type, so it stays. The Grand Master scales the value. Release channels gives 255 back, not 0.
  await setChannels(page, "6", 200);
  await expectOutput({ "1/6": 200 }, "channel 6 of the Mover at 200");
  await expectChannel(6, "Spot: Dimmer", 200, true, "at 200");
  for (let at = 100; at > 50; at -= 10) await grandMaster.press("PageDown");
  await expectOutput({ "1/6": 100, "1/14": 128, "1/27": 128 }, "the Grand Master at 50%");
  await grandMaster.press("End");
  await expectOutput({ "1/6": 200, "1/14": 255, "1/27": 255 }, "the Grand Master at 100%");
  await tool("Release channels").click();
  await expectOutput({ "1/6": 255 }, "Release channels of channel 6");
  await expectChannel(6, "Spot: Dimmer", 255, false, "after Release channels");

  // A selected fader moves each selected channel, and Zero holds both at 0. A fader that is not selected moves only its channel.
  await setChannels(page, "6, 14", 100);
  await expectOutput({ "1/6": 100, "1/14": 100 }, "channels 6 and 14 at 100");
  await moveChannel(6, "End");
  await expectOutput({ "1/6": 255, "1/14": 255 }, "the fader of channel 6 moves channels 6 and 14");
  await moveChannel(5, "End");
  await expectOutput({ "1/5": 255 }, "the fader of channel 5, which is not selected");
  await tool("Zero").click();
  await expectOutput({ "1/6": 0, "1/14": 0 }, "Zero on channels 6 and 14");

  // The name of the capability at the value of the colour wheel: 13 is the last value of White, red.
  await setChannels(page, "8");
  await tool("Full").click();
  await expectOutput({ "1/8": 255 }, "Full on channel 8");
  for (const [value, says] of [[13, "White, red"], [14, "Red"]] as const) {
    await setChannels(page, "8", value);
    await expectOutput({ "1/8": value }, `channel 8 at ${value}`);
    await expect(channelOf(page, 8).getByText(says, { exact: true }), `the capability at ${value}`).toBeVisible();
  }

  // A longer name of a capability moves no fader: the faders of the second row stay where they are.
  const places = () => programmer.getByRole("group", { name: /^Channel \d+$/ }).getByRole("slider").evaluateAll((all) => all.map((fader) => fader.getBoundingClientRect()).map(({ x, y }, _, [first]) => [x - first.x, y - first.y]));
  const placed = await places();
  await setChannels(page, "7, 9", 210);
  await expectOutput({ "1/7": 210, "1/9": 210 }, "channels 7 and 9 at 210");
  await expect(channelOf(page, 9).getByText("Counter-clockwise rotation, speed increasing", { exact: true })).toBeVisible();
  expect(await places(), "the places of the faders with a longer name of a capability").toEqual(placed);
  await tool("Release channels").click();
  await expectOutput({ "1/7": 0, "1/9": 0 }, "Release channels of channels 7 and 9");

  // A held 0 on a channel at 0 changes no channel, and the fader is pink.
  await setChannels(page, "12", 0);
  await expectOutput({}, "channel 12 held at 0");
  await expectChannel(12, "Focus", 0, true, "held at 0");

  // The selected channels: a list of ranges, a press on a number, None. None changes no value.
  await setChannels(page, "1 to 4, 7");
  expect(await picked()).toEqual([1, 2, 3, 4, 7]);
  await pick(3).click();
  await pick(6).click();
  expect(await picked()).toEqual([1, 2, 4, 6, 7]);
  await tool("None").click();
  expect(await picked()).toEqual([]);
  await expectOutput({}, "None");
  await checkLayout(page, "the channels of the Mover");

  // The Mover has 23 channels, and a value is 0 to 255. The engine refuses a channel after the last one and sets none of the others.
  await setChannels(page, "5");
  for (const [name, text] of [["Channels", "24"], ["Channels", "3 to 1"], ["Value", "256"]]) {
    const field = programmer.getByRole("textbox", { name, exact: true });
    await field.fill(text);
    await field.press("Enter");
    await expect(field, `the field ${name} refuses ${text}`).toHaveAttribute("aria-invalid", "true");
  }
  expect(await picked()).toEqual([5]);
  const numberOf = async (name: string) => (await query(ENGINE)).patch.find((each) => each.name === name)!.fixture;
  expect(await send(ENGINE, { SetChannels: { target: { Fixture: { fixture: await numberOf("Mover") } }, channels: [[1, 24]], value: 9 } })).toEqual({ Refused: { reason: expect.anything() } });
  await expectOutput({}, "the values that the desk and the engine refuse");

  // The page loads again: the engine holds the selection, so the Mover and the UV wash stay selected (APC-PROGRAMMER). The faders of the held channels are pink from the first picture, also at 0. Release gives each value back, the intensity and the channels, and the mark goes.
  await page.reload();
  await expect(page.getByTestId("status")).toHaveText("connected");
  await useLayout(page, "Programmer");
  for (const button of [mover, uv]) await expect(button, "the selection stays after the page loads again").toHaveAttribute("aria-pressed", "true");
  await press(mover);
  await press(uv);
  await showAttribute(page, "Channels");
  await expectChannel(6, "Spot: Dimmer", 0, true, "after the page loads again");
  await expectChannel(12, "Focus", 0, true, "after the page loads again");
  await expectChannel(11, "Gobo rotation", 0, false, "after the page loads again");
  await release.click();
  await expectOutput({ "1/5": 0, "1/8": 0, "1/27": 0 }, "Release of the Mover and the UV wash");
  await expectChannel(6, "Spot: Dimmer", 0, false, "after Release");
  await expectHeldMark(mover, false, "after Release");

  // With a Fade, Release channels, Release in the bar and Release beside Record fade the speed at 1/5, and the colour wheel at 1/8 jumps.
  const fade = programmer.getByRole("textbox", { name: "Fade", exact: true });
  await fade.fill(String(FADE));
  await fade.press("Enter");
  for (const [name, button] of [["Release channels", tool("Release channels")], ["Release", release], ["Release beside Record", tool("Release")]] as const) {
    await setChannels(page, "5, 8", 100);
    await expectOutput({ "1/5": 100, "1/8": 100 }, `channels 5 and 8 before ${name}`);
    await expectHeldMark(mover, true, `before ${name}`);
    await button.click();
    await clock.advance((FADE * 1000) / 2);
    const { "1/5": speed = 0, "1/8": wheel = 0 } = await lit();
    expect(wheel, `the colour wheel jumps at ${name}`).toBe(0);
    expect(speed, `the speed in the Fade of ${name}`).toBeGreaterThan(0);
    expect(speed, `the speed in the Fade of ${name}`).toBeLessThan(100);
    await expectChannel(5, "Pan/Tilt speed", speed, false, `in the Fade of ${name}`);
    await clock.advance((FADE * 1000) / 2 + (await framePeriod(ENGINE)));
    await expectOutput({ "1/5": 0, "1/8": 0 }, `the end of the Fade of ${name}`);
  }
  await fade.fill("0");
  await fade.press("Enter");

  // Another fixture: no channel is selected. Beam has each strobe and each speed as a fader, and Release gives it back.
  await press(strobe);
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await expect(channelOf(page, 6).getByRole("slider", { name: "Strobe", exact: true })).toHaveCount(1);
  expect(await picked()).toEqual([]);
  for (const { fixture, of, fader, at, full, least, some, faders } of BEAM) {
    const button = buttonIn(fixtures, fixture);
    if ((await button.getAttribute("aria-pressed")) !== "true") await press(button);
    await showAttribute(page, "Beam");
    await expectFaders(faders);
    await checkLayout(page, `Beam of the ${fixture}`);
    if (of !== null) await expect(programmer.getByRole("group", { name: of, exact: true }).getByRole("slider", { name: fader, exact: true })).toHaveCount(1);
    await expectHeldThumbs(programmer, { [fader]: false }, `of the ${fixture} before a value`);
    await setFader(fader, 100, "End");
    await expectOutput({ [at]: full }, `${fader} of the ${fixture} at 100%`);
    await setFader(fader, 0, "Home");
    await expectOutput({ [at]: least }, `${fader} of the ${fixture} at 0%`);
    await setFader(fader, 40, ...Array.from({ length: 4 }, () => "PageUp"));
    await expectOutput({ [at]: some }, `${fader} of the ${fixture} at 40%`);
    await expectHeldThumbs(programmer, { [fader]: true }, `of the ${fixture} at 40%`);
    await expectHeldMark(button, true, `while the programmer holds ${fader}`);
    await release.click();
    await expectOutput({ [at]: 0 }, `Release of the ${fixture}`);
    await expectHeldMark(button, false, "after Release");
  }

  // The arrow keys go through a fader with a short range of values, 204 to 255, from one end to the other.
  const short = programmer.getByRole("group", { name: "Static gobo", exact: true }).getByRole("slider", { name: "Counter-clockwise rotation, speed increasing", exact: true });
  await short.focus();
  for (const [key, percent, value] of [["ArrowUp", 100, 255], ["ArrowDown", 0, 204]] as const) {
    for (let at = 0; at < 100; at += 1) await short.press(key);
    await expect(short, `100 times ${key}`).toHaveAttribute("aria-valuenow", String(percent));
    await expectOutput({ "1/9": value }, `100 times ${key} on the speed of the static gobo`);
  }
  await release.click();
  await expectOutput({ "1/9": 0 }, "Release of the static gobo");

  // Record with each Record option: channels 2 and 4 of the UV wash and channel 6 of the Strobe. The output does not change, and the programmer holds no channel. The button stops and starts the cue stack.
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const stack = (number: number) => execute.getByRole("button", { name: new RegExp(`^Cue stack ${number}\\b`) });
  const toggle = async (button: Locator, on: boolean) => {
    await useLayout(page, "Show");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", String(on));
  };
  const record = async (number: number) => {
    await useLayout(page, "Programmer");
    await tool("Record").click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput({}, `Record of Cue stack ${number} does not change the output`);
    await useLayout(page, "Show");
    await expect(stack(number)).toHaveAttribute("aria-pressed", "true");
  };
  const choose = async (option: string) => {
    await useLayout(page, "Programmer");
    const radio = programmer.getByRole("radiogroup", { name: "Record option", exact: true }).getByRole("radio", { name: option, exact: true });
    await radio.click();
    await expect(radio).toHaveAttribute("aria-checked", "true");
  };
  for (const [at, [option, value]] of RECORDS.entries()) {
    await choose(option);
    await press(uv);
    await setChannels(page, "2, 4", value);
    await press(strobe);
    await expect(uv).toHaveAttribute("aria-pressed", "false");
    await setChannels(page, "6", value);
    await expectOutput({ "1/28": value, "1/30": value, "1/86": value }, `the channels before Record with ${option}`);
    await record(at + 1);
    await useLayout(page, "Programmer");
    for (const button of [uv, strobe]) await expectHeldMark(button, false, `after Record with ${option}`);
    await toggle(stack(at + 1), false);
    await expectOutput({ "1/28": 0, "1/30": 0, "1/86": 0 }, `Cue stack ${at + 1} stops`);
    await toggle(stack(at + 1), true);
    await expectOutput({ "1/28": value, "1/30": value, "1/86": value }, `Cue stack ${at + 1} gives the channels of ${option}`);
    if (at + 1 === RECORDS.length) break;
    await toggle(stack(at + 1), false);
    await expectOutput({ "1/28": 0, "1/30": 0, "1/86": 0 }, `Cue stack ${at + 1} stops again`);
  }

  // The UV wash moves while the programmer holds its channel 1 and the cue plays: the values go with it, and the old addresses go to rest.
  await useLayout(page, "Programmer");
  await press(uv);
  await setChannels(page, "1", 50);
  await expectOutput({ "1/27": 50 }, "channel 1 of the UV wash at 50");
  expect(await send(ENGINE, { Move: { fixtures: [await numberOf("UV wash")], at: { universe: 1, address: 200 } } })).toBe("Accepted");
  await expectOutput({ "1/27": 0, "1/28": 0, "1/30": 0, "1/200": 50, "1/201": 80, "1/203": 80 }, "the UV wash moves to 1/200");
  await expectChannel(1, "Dimmer", 50, true, "after the UV wash moves");

  // The Strobe gets another fixture type, and the UV wash goes. Their values go too, the held ones and the ones in the cue. A new fixture at the address gets none of them.
  await press(strobe);
  await setChannels(page, "7", 60);
  await expectOutput({ "1/87": 60 }, "channel 7 of the Strobe at 60");
  // The strobe of the new fixture type is its channel 6, open at 7.
  const par = { maker: "MARQ", model: "Colormax Par64", mode: "8-Channel" };
  expect(await send(ENGINE, { ChangeType: { fixtures: [await numberOf("Strobe")], ...par } })).toBe("Accepted");
  await expectOutput({ "1/86": 7, "1/87": 0 }, "the Strobe gets another fixture type, at rest");
  await expectHeldMark(strobe, false, "after the new fixture type");
  expect(await send(ENGINE, { Unpatch: { fixtures: [await numberOf("UV wash")] } })).toBe("Accepted");
  await expectOutput({ "1/200": 0, "1/201": 0, "1/203": 0 }, "the UV wash goes");
  expect(await send(ENGINE, { Patch: { name: "New PAR", ...par, at: { universe: 1, address: 200 } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  await expectOutput({ "1/205": 7 }, "a new fixture at the address of the UV wash is at rest");
  await expectHeldMark(buttonIn(fixtures, "New PAR"), false, "at the address of the UV wash");
  await toggle(stack(3), false);
  await expectOutput({}, "Cue stack 3 stops: it has no channel left");

  // A strip has no dimmer. Record with Intensity 50% and 200 on the 4 channels of the first pixel does not change the output. Over the cue, Intensity 50% in the programmer gives half,
  // and the colour of the programmer has priority over the channels of the cue. The programmer then holds no intensity, so its colour goes to the output unchanged (A 19): 255.
  await useLayout(page, "Programmer");
  await press(line);
  await showAttribute(page, "Intensity");
  await setFader("Intensity", 50, "End", ...Array.from({ length: 5 }, () => "PageDown"));
  await setChannels(page, "1 to 4", 200);
  await expectOutput(lineAt(PIXEL, 200), "the first pixel at 200 with Intensity 50%");
  await record(4);
  await useLayout(page, "Programmer");
  await press(line);
  await showAttribute(page, "Intensity");
  await setFader("Intensity", 50, "End", ...Array.from({ length: 5 }, () => "PageDown"));
  await expectOutput(lineAt(PIXEL, 100), "Intensity 50% in the programmer over Cue stack 4");
  await release.click();
  await expectOutput(lineAt(PIXEL, 200), "Release of the strip");
  await showAttribute(page, "Colour");
  await setFader("Red", 100, "End");
  await expectOutput({ ...lineRed(255), ...lineAt([2, 3, 4], 0) }, "Red 100% in the programmer over Cue stack 4 with its Intensity 50%");
  await release.click();
  await expectOutput({ ...lineRed(0), ...lineAt(PIXEL, 200) }, "Release of Red");

  // The fader of the cue stack at 50% gives half of the channels, and at 0% the cue stack stops.
  await toggle(stack(4), false);
  await expectOutput(lineAt(PIXEL, 0), "Cue stack 4 stops");
  const options = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await toggle(options, true);
  await stack(4).click();
  await page.getByRole("region", { name: "Options of Cue stack 4", exact: true }).getByRole("radiogroup", { name: "Playback", exact: true }).getByRole("radio", { name: "Fader", exact: true }).click();
  await toggle(options, false);
  const level = execute.getByRole("slider", { name: "Cue stack 4", exact: true });
  await level.focus();
  for (let at = 10; at <= 50; at += 10) {
    await level.press("PageUp");
    await expect(level).toHaveAttribute("aria-valuenow", String(at));
  }
  await expectOutput(lineAt(PIXEL, 100), "the fader of Cue stack 4 at 50%");
  await level.press("Home");
  await expectOutput(lineAt(PIXEL, 0), "the fader of Cue stack 4 at 0%");

  // The strip has more channels than one page. The channels that are selected stay selected on another page: channel 1 moves with a fader of the next page.
  await useLayout(page, "Programmer");
  await setChannels(page, "1");
  await checkLayout(page, "the channels of a strip");
  await tool("Channels after").click();
  await expect(channelOf(page, 1)).toHaveCount(0);
  const next = Number((await picks.first().getAttribute("aria-label"))?.replace("Select channel ", ""));
  await pick(next).click();
  await moveChannel(next, "End");
  await expectOutput(lineAt([1, next], 255), `the fader of channel ${next} moves channel 1 on the page before`);
  await tool("Channels before").click();
  await expectChannel(1, "Red", 255, true, "on the first page");
  await tool("Release channels").click();
  await expectOutput(lineAt([1, next], 0), "Release channels of the two channels");

  // 65 values with a free channel after each do not fit in a cue. Record says so, and the programmer keeps each value.
  await setChannels(page, ODD.join(", "), 10);
  await expectOutput(lineAt(ODD, 10), "65 channels at 10");
  await tool("Record").click();
  await expect(programmer.getByRole("alert")).toContainText("too many different values");
  await expectOutput({}, "the Record that does not fit");
  await expectChannel(1, "Red", 10, true, "after the Record that does not fit");
  await release.click();
  await expectOutput(lineAt(ODD, 0), "Release of the 65 channels");

  // Cue stack 5 plays channels 5 and 8 of the Mover and channel 8 of the new PAR. The programmer holds channel 12 of the Mover. Touched fixtures also stores the channels of the Mover that Cue stack 5 plays,
  // and Full output stores the channel of the new PAR too: they stay at the output when Cue stack 5 stops. No attribute gives the channels 5 and 12 of the Mover and 8 of the PAR.
  await press(mover);
  await setChannels(page, "5, 8", 100);
  await press(buttonIn(fixtures, "New PAR"));
  await setChannels(page, "8", 100);
  await expectOutput({ "1/5": 100, "1/8": 100, "1/207": 100 }, "the channels of the Mover and of the new PAR");
  await record(5);
  for (const [number, option, left] of [[6, "Touched fixtures", { "1/207": 0 }], [7, "Full output", {}]] as const) {
    await choose(option);
    await press(mover);
    await setChannels(page, "12", 50);
    await expectOutput({ "1/12": 50 }, `channel 12 of the Mover before Record with ${option}`);
    await record(number);
    await toggle(stack(5), false);
    await expectOutput(left, `Cue stack 5 stops, and Cue stack ${number} keeps the channels that ${option} stored`);
    await toggle(stack(number), false);
    await expectOutput({ "1/5": 0, "1/8": 0, "1/12": 0, ...(option === "Full output" ? { "1/207": 0 } : {}) }, `Cue stack ${number} stops`);
    await toggle(stack(5), true);
    await expectOutput({ "1/5": 100, "1/8": 100, "1/207": 100 }, "Cue stack 5 starts again");
  }
  await toggle(stack(5), false);
  await expectOutput({ "1/5": 0, "1/8": 0, "1/207": 0 }, "Cue stack 5 stops");

  // Cue 2 of Cue stack 5 has channel 5 at 200 and channel 6, a dimmer, at 100. With a Fade in and a Fade out, the start, Go, Back and the stop fade the speed and the dimmer. The colour wheel at 1/8 and the speed of the colour programs of the PAR at 1/207, a macro channel, jump (M20).
  await useLayout(page, "Programmer");
  await press(mover);
  await setChannels(page, "5", 200);
  await setChannels(page, "6", 100);
  await expectOutput({ "1/5": 200, "1/6": 100 }, "channels 5 and 6 of the Mover for Cue 2");
  await toggle(options, true);
  await stack(5).click();
  const cues = page.getByRole("region", { name: "Options of Cue stack 5", exact: true });
  await cues.getByRole("button", { name: "Record Cue 2", exact: true }).click();
  await expect(cues.getByRole("group", { name: /^Cue \d+$/ })).toHaveCount(2);
  const cueTiming = cues.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true });
  await cueTiming.click();
  await expect(cueTiming).toHaveAttribute("aria-checked", "true");
  const fadeIns = [1, 2].map((cue) => cues.getByRole("group", { name: `Cue ${cue}`, exact: true }).getByLabel("Fade in", { exact: true }));
  for (const field of [...fadeIns, cues.getByLabel("Fade out", { exact: true })]) {
    await field.fill(String(FADE));
    await field.press("Enter");
    await expect(field).toHaveValue(String(FADE));
  }
  await toggle(options, false);
  await expectOutput({ "1/5": 0, "1/6": 0 }, "Record in the options of Cue stack 5");
  const cell = execute.getByRole("gridcell").filter({ has: page.getByRole("button", { name: /^Cue stack 5\b/ }) });
  const step = (name: "Go" | "Back") => cell.getByRole("button", { name, exact: true }).click();
  const DARK: Lit = { "1/5": 0, "1/6": 0, "1/8": 0, "1/207": 0 };
  const CUE_ONE: Lit = { "1/5": 100, "1/6": 0, "1/8": 100, "1/207": 100 };
  let from = DARK;
  for (const [name, start, to] of [
    ["the start", () => toggle(stack(5), true), CUE_ONE],
    ["Go", () => step("Go"), { "1/5": 200, "1/6": 100, "1/8": 0, "1/207": 0 }],
    ["Back", () => step("Back"), CUE_ONE],
    ["the stop", () => toggle(stack(5), false), DARK],
  ] as Array<[string, () => Promise<void>, Lit]>) {
    await start();
    await clock.advance((FADE * 1000) / 2);
    const half = await lit();
    for (const at of ["1/8", "1/207"]) expect(half[at] ?? 0, `${at} jumps at ${name}`).toBe(to[at]);
    for (const at of ["1/5", "1/6"].filter((at) => from[at] !== to[at])) {
      expect(half[at] ?? 0, `${at} in the Fade of ${name}`).toBeGreaterThan(Math.min(from[at], to[at]));
      expect(half[at] ?? 0, `${at} in the Fade of ${name}`).toBeLessThan(Math.max(from[at], to[at]));
    }
    await clock.advance((FADE * 1000) / 2 + (await framePeriod(ENGINE)));
    await expectOutput(changes(from, to), `the end of the Fade of ${name}`);
    from = to;
  }

  // The percent in the button of a fixture with a short name moves no button beside it.
  const [first, second] = ["P1", "P2"].map((name) => buttonIn(fixtures, name));
  for (const [at, name] of ["P1", "P2"].entries()) expect(await send(ENGINE, { Patch: { name, ...DIMMER, at: { universe: 1, address: 100 + at } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  await useLayout(page, "Programmer");
  await press(first);
  await showAttribute(page, "Intensity");
  const apart = async () => (await boxOf(second)).x - (await boxOf(first)).x;
  await expect(first).toContainText("0%");
  const beside = await apart();
  await setFader("Intensity", 100, "End");
  await expectOutput({ "1/100": 255 }, "P1 at full");
  await expect(first).toContainText("100%");
  expect(await apart(), "the place of P2 beside P1 at 100%").toBe(beside);
  await release.click();
  await expectOutput({ "1/100": 0 }, "Release of P1");

  // Two modes of one fixture type, with 8 and with 5 channels. The value goes to the mode of the first selected fixture, and the fixture in the other mode has no mark. Channel 7 is not in the small mode, and the engine takes the value.
  const [large, small] = ["New PAR", "Small PAR"].map((name) => buttonIn(fixtures, name));
  expect(await send(ENGINE, { Patch: { name: "Small PAR", ...par, mode: "5-Channel", at: { universe: 1, address: 220 } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  await useLayout(page, "Programmer");
  for (const { chosen, channel, at, other } of [{ chosen: [large, strobe, small], channel: 7, at: ["1/87", "1/206"], other: small }, { chosen: [small, large], channel: 3, at: ["1/222"], other: large }]) {
    for (const button of chosen) await press(button);
    await setChannels(page, String(channel), 90);
    await expectOutput(Object.fromEntries(at.map((each) => [each, 90])), `channel ${channel} of the ${chosen.length} selected fixtures in two modes`);
    await expectHeldMark(chosen[0], true, "while the programmer holds its channel");
    await expectHeldMark(other, false, "in the other mode");
    await tool("Release channels").click();
    await expectOutput(Object.fromEntries(at.map((each) => [each, 0])), "Release channels in two modes");
  }

  // The maximum pan of the Mover is 400°: 189 at 1/1 and 160 at 1/2. The programmer holds 255 on the two channels of Pan and 100 on Tilt, and the output has them. In the cue the pan stays in its limits. The tilt, 74°, is in its limits.
  const { fixture: moverNumber } = (await query(ENGINE)).patch.find(({ name }) => name === "Mover")!;
  const limit = async (option: Extract<Command, { SetOption: unknown }>["SetOption"]["option"]) => expect(await send(ENGINE, { SetOption: { fixtures: [moverNumber], option } })).toBe("Accepted");
  await limit({ MaximumPan: 400 });
  await limit({ MaximumTilt: 150 });
  await choose("Changed attributes");
  await press(mover);
  await setChannels(page, "1, 2", 255);
  await setChannels(page, "3", 100);
  await expectOutput({ "1/1": 255, "1/2": 255, "1/3": 100 }, "Pan and Tilt of the Mover by hand, with limits");
  await tool("Record").click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expectOutput({ "1/1": 189, "1/2": 160 }, "the pan of Cue stack 8 is at its limit, and the tilt does not change");
  // While the cue plays, new limits leave its tilt below the minimum of 100°, 134 at 1/3 and 188 at 1/4, then above the maximum of 50°, 67 and 94, and then in the limits again.
  await limit({ MinimumTilt: 100 });
  await expectOutput({ "1/3": 134, "1/4": 188 }, "the tilt of Cue stack 8 is at its minimum");
  await limit({ MinimumTilt: 0 });
  await limit({ MaximumTilt: 50 });
  await expectOutput({ "1/3": 67, "1/4": 94 }, "the tilt of Cue stack 8 is at its maximum");
  await limit({ MaximumTilt: 150 });
  await expectOutput({ "1/3": 100, "1/4": 0 }, "the tilt of Cue stack 8 is in its limits again");
  await toggle(stack(8), false);
  await expectOutput({ "1/1": 0, "1/2": 0, "1/3": 0 }, "Cue stack 8 stops");

  // Cue stack 9 has Red 100% and channel 8 of the New PAR.
  await useLayout(page, "Programmer");
  await press(large);
  await showAttribute(page, "Colour");
  await setFader("Red", 100, "End");
  await setChannels(page, "8", 60);
  await expectOutput({ "1/201": 255, "1/207": 60 }, "Red 100% and channel 8 of the New PAR");
  await record(9);
  await toggle(stack(9), false);
  await expectOutput({ "1/201": 0, "1/207": 0 }, "Cue stack 9 stops");

  // The Mover gets a fixture type with 8 channels while Channels shows its channel 20, which is selected. Channels then shows the first page, and no channel is selected: a number is another channel in another type.
  await useLayout(page, "Programmer");
  await press(mover);
  await setChannels(page, "20");
  await expect(channelOf(page, 20)).toHaveCount(1);
  expect(await send(ENGINE, { ChangeType: { fixtures: [moverNumber], ...par } })).toBe("Accepted");
  await expect(channelOf(page, 8).getByRole("slider"), "the last channel of the new fixture type").toHaveCount(1);
  await expect(channelOf(page, 1).getByRole("slider"), "the first channel of the new fixture type").toHaveCount(1);
  expect(await picked()).toEqual([]);

  // A show file from a build with no channel values, in a new engine: its cue stack gives the same values as before. Record puts a cue with channel 5 of the Mover beside it, and the old one does not change.
  const old = testInfo.outputPath("old.bossylights");
  writeFileSync(old, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), ...JSON.parse(OLD_SHOW) }));
  const again = await programmerDesk(page, (await reopen(old)).engine, address);
  await toggle(stack(1), true);
  await again.expectOutput(OLD, "the cue stack of the old show file");
  // The old layout Programmer keeps its regions, as the operator stored it. The Programmer names the two views that the operator needs, and Reset layout shows them.
  await useLayout(page, "Programmer");
  for (const view of [again.selection, attributesOf(page)]) await expect(view).toHaveCount(0);
  for (const view of ["Attribute", "Fixture selection"]) await expect(again.programmer, `the Programmer names the view ${view}`).toContainText(view);
  await arranging(page, () => page.getByRole("button", { name: "Reset layout", exact: true }).click());
  await expect(again.selection).toBeVisible();
  await expect(again.programmer).not.toContainText("Fixture selection");
  await press(mover);
  await setChannels(page, "5", 60);
  await again.expectOutput({ "1/5": 60 }, "channel 5 of the Mover over the old cue stack");
  await tool("Record").click();
  await toggle(stack(2), false);
  await again.expectOutput({ "1/5": 0 }, "Cue stack 2 has only channel 5, and the old cue stack plays on");
  await toggle(stack(1), false);
  await again.expectOutput(changes(OLD, {}), "the old cue stack stops");
});

/** The Fade in of each cue of `FADING` and the Fade out of its cue stacks, in seconds. */
const LINE = 2;
/** The Hold of each cue. In a chase a cue plays for its Fade in and its Hold. */
const HOLD = 1;
const STEP_MS = (LINE + HOLD) * 1000;
/** Red 100% with the Intensity 40% of the cue gives 102 at 1/81, because the Strobe has no dimmer. Channel 1 at 102 gives the same light. */
const RED_40 = { entries: [{ light: 17, count: 1, values: { intensity: 40, colour: { red: 100, green: 0, blue: 0 } } }] };
const RED_102 = { channels: [{ fixture: 5, channel: 1, count: 1, value: 102 }] };
/** The place of 1/81 in a frame. */
const RED_AT = 80;
/** The Mover at full with the pan 400°: 255 at 1/6 and 1/14, 189 at 1/1 and 160 at 1/2. The channel values of `CHANNELS_FULL` give the same light. */
const MOVER_FULL = { entries: [{ light: 1, count: 3, values: { intensity: 100, position: { pan: 400, tilt: 0 } } }] };
const channelsAt = (values: Array<[number, number]>) => ({ channels: values.map(([channel, value]) => ({ fixture: 1, channel, count: 1, value })) });
const CHANNELS_FULL = channelsAt([[1, 189], [2, 160], [6, 255], [14, 255]]);
/** The cue stacks of the test. `jumps` is for a cue stack with no Fade times, and a cue stack with no `timing` has Chase timing. */
const FADING: Array<{ look: number; timing?: "Cue"; jumps?: true; cues: object[] }> = [
  { look: 1, jumps: true, cues: [RED_40] },
  { look: 2, cues: [RED_102] },
  { look: 3, cues: [RED_40] },
  { look: 4, timing: "Cue", cues: [RED_40, RED_102] },
  { look: 5, cues: [RED_40, RED_102] },
  { look: 6, timing: "Cue", cues: [MOVER_FULL, CHANNELS_FULL] },
  { look: 7, cues: [MOVER_FULL, CHANNELS_FULL] },
  { look: 8, cues: [{ ...MOVER_FULL, ...channelsAt([[1, 100], [6, 100]]) }] },
  { look: 9, jumps: true, cues: [MOVER_FULL] },
  { look: 10, jumps: true, cues: [channelsAt([[5, 100]])] },
];
/** The cue stacks of `FADING` as the show file has them, each with its button in Execute. */
const FADING_SHOW = {
  looks: FADING.flatMap(({ look, jumps, cues }) => cues.map((cue) => ({ look, name: `Cue stack ${look}`, cue: { entries: [], ...cue, fade_in: jumps ? 0 : LINE, hold: HOLD } }))),
  timings: FADING.flatMap(({ look, timing }) => (timing ? [{ look, timing }] : [])),
  fade_outs: FADING.flatMap(({ look, jumps }) => (jumps ? [] : [{ look, seconds: LINE }])),
  execute: FADING.map(({ look }, at) => ({ look, page: 1, cell: [2 * (at % 4) + 1, 2 * Math.floor(at / 4) + 1], columns: 2, rows: 2, press: "Toggle", held: "AtOnce", playback: "Button", start: "Now" })),
};
/** The value of a channel before a change and at the end of its Fade. */
type Line = { fixture: string; channel: string; start: number; end: number };
const RED: Line = { fixture: "Strobe", channel: "Red", start: 102, end: 102 };
const FULL: Line[] = [["Spot: Dimmer", 255], ["Wash: Dimmer", 255], ["Pan", 189], ["Pan fine", 160]].map(([channel, value]) => ({ fixture: "Mover", channel, start: value, end: value }) as Line);
const spot = (start: number, end: number): Line => ({ fixture: "Mover", channel: "Spot: Dimmer", start, end });
const pan = (start: number, end: number): Line => ({ fixture: "Mover", channel: "Pan", start, end });
/** A press and the line of each channel after it. `to` says that a cue with a colour starts on a light with no dimmer: its intensity and its colour fade on two lines, and no frame is darker than the two ends. */
type Press = { press: "start" | "stop" | "Go" | "Back"; look: number; lines: Line[]; to?: "a colour" };
/** The cue stack that plays first, and then the presses. */
const PRESSES: Array<{ first?: number; presses: Press[] }> = [
  { first: 1, presses: [{ press: "start", look: 2, lines: [RED] }, { press: "stop", look: 2, lines: [RED] }] },
  { first: 2, presses: [{ press: "start", look: 3, lines: [RED], to: "a colour" }] },
  { first: 4, presses: [{ press: "Go", look: 4, lines: [RED] }, { press: "Back", look: 4, lines: [RED], to: "a colour" }] },
  { first: 6, presses: [{ press: "Go", look: 6, lines: FULL }, { press: "Back", look: 6, lines: FULL }] },
  { presses: [{ press: "start", look: 8, lines: [spot(0, 100), pan(0, 100)] }, { press: "stop", look: 8, lines: [spot(100, 0), pan(100, 0)] }] },
  { first: 9, presses: [{ press: "start", look: 8, lines: [spot(255, 255), pan(189, 100)] }, { press: "stop", look: 8, lines: [spot(255, 255), pan(100, 189)] }] },
];
/** The two chases: from Cue 1 to Cue 2, and from Cue 2 to Cue 1. */
const CHASES: Array<{ look: number; steps: Array<Pick<Press, "lines" | "to">> }> = [
  { look: 5, steps: [{ lines: [RED] }, { lines: [RED], to: "a colour" }] },
  { look: 7, steps: [{ lines: FULL }, { lines: FULL }] },
];
/** The cue stacks whose Cue 2 moves and goes while it plays: two with Cue timing and the two chases. The next cue has an intensity, a colour or a position. */
const EDITS: Array<Pick<Press, "look" | "lines" | "to">> = [
  { look: 4, lines: [RED], to: "a colour" },
  { look: 5, lines: [RED], to: "a colour" },
  { look: 6, lines: FULL },
  { look: 7, lines: FULL },
];

// INTENT-ONLY (owner, 2026-12-24: "fully overhaul the parts in the code"): each control of the programmer sends one act with what the hand did, for 1 and for 2 fixtures. The engine finds
// the fixtures, the other parts of a colour or a position, and the values that a store takes. The Mover and the UV wash are selected, the Mover first, and each act has its effect at the output.
test("press Mover and UV wash and use each control of the programmer: the window sends one act for each press, and only the channels of the act change", { tag: ["@INTENT-ONLY"] }, async ({ page, engine: ENGINE, network }) => {
  const { address } = await network.plug("Strip");
  const { programmer, fixtures, groups, buttonIn, press, setFader, expectOutput } = await programmerDesk(page, ENGINE, address);
  await recordCommands(page);
  const button = (name: string) => buttonIn(programmer, name);
  const store = (field: string, name: string, label: string) => async () => {
    await programmer.getByLabel(field, { exact: true }).fill(name);
    await button(label).click();
  };
  const palette = (kind: string, name: string) => () => buttonIn(programmer.getByRole("group", { name: kind, exact: true }), name).click();
  const byte = (value: number) => ({ SetChannels: { channels: [[6, 6]], value } });
  await press(buttonIn(fixtures, "Mover"));
  await press(buttonIn(fixtures, "UV wash"));
  const uses: Array<{ on: (typeof ATTRIBUTES)[number]; hand: () => Promise<unknown>; act: object; lit: Lit; why: string }> = [
    { on: "Intensity", hand: () => setFader("Intensity", 100, "End"), act: { Move: { fader: { Control: 1 }, to: 65535 } }, lit: { "1/6": 255, "1/14": 255, "1/27": 255 }, why: "Intensity 100%" },
    { on: "Colour", hand: () => setFader("Red", 100, "End"), act: { Move: { fader: { Control: 2 }, to: 65535 } }, lit: { "1/8": 18, "1/16": 255 }, why: "Red 100%" },
    { on: "Palettes", hand: store("Palette name", " Warm ", "Store colour palette"), act: { StoreColour: { name: "Warm" } }, lit: {}, why: "the store of Warm" },
    { on: "Colour", hand: () => setFader("Red", 0, "Home"), act: { Move: { fader: { Control: 2 }, to: 0 } }, lit: { "1/16": 0 }, why: "Red 0%" },
    { on: "Palettes", hand: palette("Colour palettes", "Warm"), act: { Apply: { kind: "Colour", name: "Warm", fade: 0 } }, lit: { "1/16": 255 }, why: "Warm" },
    { on: "Position", hand: () => programmer.getByRole("application", { name: /^XY pad/ }).click(), act: { Set: { Position: { pan: expect.any(Number), tilt: expect.any(Number) } } }, lit: { "1/1": 128, "1/3": 128 }, why: "the middle of the XY pad" },
    { on: "Palettes", hand: store("Palette name", " Middle ", "Store position palette"), act: { StorePositions: { name: "Middle" } }, lit: {}, why: "the store of Middle" },
    { on: "Position", hand: () => setFader("Pan", 0, "Home"), act: { Move: { fader: { Control: 5 }, to: 0 } }, lit: { "1/1": 0 }, why: "Pan at 0°" },
    { on: "Palettes", hand: palette("Position palettes", "Middle"), act: { Apply: { kind: "Position", name: "Middle", fade: 0 } }, lit: { "1/1": 128 }, why: "Middle" },
    { on: "Beam", hand: () => programmer.getByRole("radiogroup", { name: "Static gobo", exact: true }).getByRole("radio", { name: "Gobo 3", exact: true }).click(), act: { Set: { Gobo: { wheel: 1, slot: 4 } } }, lit: { "1/9": 27 }, why: "Gobo 3" },
    { on: "Channels", hand: () => setChannels(page, "6", 200), act: byte(200), lit: { "1/6": 200 }, why: "200 on channel 6" },
    { on: "Channels", hand: () => button("Zero").click(), act: byte(0), lit: { "1/6": 0 }, why: "Zero on channel 6" },
    { on: "Channels", hand: () => button("Full").click(), act: byte(255), lit: { "1/6": 255 }, why: "Full on channel 6" },
    { on: "Channels", hand: () => setChannels(page, "6 to 7", 9), act: { SetChannels: { channels: [[6, 7]], value: 9 } }, lit: { "1/6": 9, "1/7": 9 }, why: "9 on the channels 6 and 7" },
    { on: "Channels", hand: () => button("Release channels").click(), act: { ReleaseChannels: { channels: [[6, 7]], fade: 0 } }, lit: { "1/6": 255, "1/7": 0 }, why: "Release channels" },
    { on: "Channels", hand: store("Group name", " Both ", "Store group"), act: { StoreGroup: { name: "Both" } }, lit: {}, why: "the store of Both" },
    { on: "Channels", hand: () => button("Release").click(), act: { Release: { fade: 0 } }, lit: { "1/1": 0, "1/3": 0, "1/6": 0, "1/8": 0, "1/9": 0, "1/14": 0, "1/16": 0, "1/27": 0 }, why: "Release" },
  ];
  for (const { on, hand, act, lit, why } of uses) {
    await showAttribute(page, on);
    expect.soft(await sentBy(page, async () => void (await hand())), `${why} is one act`).toEqual([{ Program: { act } }]);
    await expectOutput(lit, why);
    await expect(programmer.getByRole("alert"), why).toHaveCount(0);
  }
  await expect(buttonIn(groups, "Both")).toHaveCount(1);

  // Update: Cue stack 1 plays the intensity of the 2 fixtures. The programmer holds another one, and Confirm is one act: the engine finds what the cue gets.
  await showAttribute(page, "Intensity");
  for (const name of ["Mover", "UV wash"]) if ((await buttonIn(fixtures, name).getAttribute("aria-pressed")) !== "true") await press(buttonIn(fixtures, name));
  await setFader("Intensity", 100, "End");
  await expectOutput({ "1/6": 255, "1/14": 255, "1/27": 255 }, "Intensity 100% again");
  await button("Record").click();
  await expectOutput({}, "Cue stack 1 plays");
  await press(buttonIn(fixtures, "UV wash"));
  await setFader("Intensity", 90, "PageUp", "End", "PageDown");
  await expectOutput({ "1/27": 230 }, "the UV wash at 90%");
  await button("Update").click();
  const list = programmer.getByRole("region", { name: "Update", exact: true });
  await expect(list.getByRole("listitem")).toHaveText(["Cue stack 1, Cue 1"]);
  expect(await sentBy(page, () => list.getByRole("button", { name: "Confirm", exact: true }).click()), "Confirm is one act").toEqual([{ Program: { act: { Confirm: expect.anything() } } }]);
  await expect(list).toHaveCount(0);
  await button("Release").click();
  await expectOutput({}, "the cue has the 90%");
});

// INTENT-ONLY: 2 hands work faster than the picture. The window does not show yet what the other hand did, so only the engine knows the other parts of a colour and the selection.
// A second hand gives the Mover Red, then the window gives Green: the Mover has both. A press on the Strobe after a value starts a new selection, and the next value goes only to the Strobe.
// The engine refuses a palette that is gone, and the selection stays: the next press on a fixture adds it.
// Each step up on the fader of a strobe with only 32 DMX values gives the next value, also when the window does not show the step before.
test("while the picture is late, Green of the window keeps the Red of another hand, a value goes to the fixture that the hand selected last, a refused value keeps the selection, and each step up of a strobe gives the next DMX value", { tag: ["@INTENT-ONLY"] }, async ({ page, engine: ENGINE, network }) => {
  const { address } = await network.plug("Strip");
  const pictures = await latePictures(page, ENGINE);
  const { programmer, fixtures, buttonIn, press, setFader, lit } = await programmerDesk(page, ENGINE, address);
  const [mover, strobe, uv] = ["Mover", "Strobe", "UV wash"].map((name) => buttonIn(fixtures, name));
  const end = (name: string) => programmer.getByRole("slider", { name, exact: true }).press("End");
  /** Red, Green and Blue of the wash of the Mover, then of the Strobe. */
  const colours = async () => {
    const now = await lit();
    return ["1/16", "1/17", "1/18", "1/81", "1/82", "1/83"].map((channel) => now[channel] ?? 0);
  };
  expect(await send(ENGINE, { SetColourPalette: { name: "Gone", red: 65535, green: 65535, blue: 65535 } })).toBe("Accepted");
  await showAttribute(page, "Colour");
  await press(mover);
  await settled(page);
  expect(await colours()).toEqual([0, 0, 0, 0, 0, 0]);

  pictures.hold();
  expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: 1 } }, red: 65535, green: 0, blue: 0 } })).toEqual({ Grabbed: { grab: expect.anything() } });
  await end("Green");
  await afterRequests(colours, "Red of the other hand and Green of the window on the Mover").toEqual([255, 255, 0, 0, 0, 0]);
  await strobe.click();
  await end("Blue");
  await afterRequests(colours, "Blue goes only to the Strobe, which the hand selected last").toEqual([255, 255, 0, 0, 0, 255]);
  pictures.show();
  await settled(page);
  await expect(strobe).toHaveAttribute("aria-pressed", "true");
  await expect(mover).toHaveAttribute("aria-pressed", "false");

  await press(uv);
  await expect(strobe).toHaveAttribute("aria-pressed", "false");
  await showAttribute(page, "Palettes");
  const gone = buttonIn(programmer.getByRole("group", { name: "Colour palettes", exact: true }), "Gone");
  await expect(gone).toHaveCount(1);
  pictures.hold();
  expect(await send(ENGINE, { RemovePalette: { kind: "Colour", name: "Gone" } })).toBe("Accepted");
  await gone.click();
  await expect(programmer.getByRole("alert"), "the desk refuses the palette that is gone").toHaveCount(1);
  pictures.show();
  await settled(page);
  await press(strobe);
  await expect(uv, "the refused value keeps the UV wash selected").toHaveAttribute("aria-pressed", "true");
  await afterEngine(colours, "the refused palette changes nothing").toEqual([255, 255, 0, 0, 0, 255]);

  expect(await send(ENGINE, { Patch: { name: "Spot", ...SPOT, at: { universe: 1, address: 100 } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  for (const button of [strobe, uv]) {
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
  await press(buttonIn(fixtures, "Spot"));
  await showAttribute(page, "Beam");
  await setFader("Random Strobing Slow-Fast", 39, "Home", "PageUp", "PageUp", "PageUp", "PageUp");
  const strobing = async () => (await lit())["1/107"];
  await afterEngine(strobing, "39% of the values 192 to 223").toBe(204);
  pictures.hold();
  const steps: Array<number | undefined> = [];
  for (let step = 1; step <= 9; step += 1) {
    await programmer.getByRole("slider", { name: "Random Strobing Slow-Fast", exact: true }).press("ArrowUp");
    await afterRequests(async () => steps.push(await strobing()), `step ${step}`).toBe(step);
  }
  expect(steps, "each step up gives the next value").toEqual([205, 206, 207, 208, 209, 210, 211, 212, 213]);
  pictures.show();
  await settled(page);
});

// PROGRAMMER-CHANNELS: a fade of a channel value starts from the value at the output, and goes in a straight line to the value of the cue. So two cues with the same light, one with an intensity, a colour and a position
// and one with channel values, show no flash and no dark frame between them: at a start, a stop, Go, Back and each step of a chase. The Strobe has no dimmer, and the intensity of a cue scales its colour but not a channel value.
// With an intensity and a channel value on one dimmer in a cue, the channel value replaces the intensity of this cue in each frame, and the highest value of the cue stacks still wins (HTP).
// STACK-EDIT: the light also stays when the cue with the channel values moves with Earlier while it plays, and when it goes with Remove and the next cue starts.
// Record with Full output in the Fade of Release channels stores the channel value of the cue stack that plays under it.
test("start, stop, Go, Back and a chase between a cue with an intensity, a colour and a position and a cue with channel values of the same light: the output does not change. Record in the Fade of Release channels keeps the channel value of the cue stack that plays", { tag: ["@PROGRAMMER-CHANNELS", "@STACK-EDIT"] }, async ({ page, network, reopen, check }, testInfo) => {
  test.slow();
  const { address, name: device } = await network.plug("Strip");
  const file = testInfo.outputPath("fading.bossylights");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), ...FADING_SHOW }));
  const { engine, clock, recording } = await reopen(file);
  const { programmer, fixtures, buttonIn, press: select, expectOutput } = await programmerDesk(page, engine, address);
  await recording.mark();
  const act = async ({ press, look }: Pick<Press, "press" | "look">) => {
    if (press === "start" || press === "stop") return toggleStack(page, look, press === "start");
    const cell = executeOf(page).getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^Cue stack ${look}\\b`) }) });
    await cell.getByRole("button", { name: press, exact: true }).click();
  };
  const fadeEnds = async () => clock.advance(LINE * 1000 + 4 * (await framePeriod(engine)));
  /** Release all stops each cue stack at once. */
  const stopAll = async () => {
    await page.getByRole("region", { name: "Running", exact: true }).getByRole("button", { name: "Release all", exact: true }).click();
    await expect(executeOf(page).locator('[aria-pressed="true"]')).toHaveCount(0);
  };
  /** Each channel goes on its line from the frame at `from`. */
  const expectLines = async ({ lines, to }: Pick<Press, "lines" | "to">, from: number, why: string) => {
    const recorded = recording.read();
    const end = from + LINE * 1000;
    for (const line of lines) {
      if (to === undefined) {
        await test.step(why, () => check(expectFade(recorded, { ...line, from, to: end, tolerance: { frames: 1, value: 1 } })));
        continue;
      }
      const values = recorded.frames.filter((frame) => frame.device === device && timeOf(frame) >= from && timeOf(frame) <= end).map((frame) => frame.channels[RED_AT]);
      expect(Math.min(...values), `${why}: the darkest frame of ${line.channel}`).toBeGreaterThanOrEqual(Math.min(line.start, line.end) - 1);
      check(expectValue(recorded, { fixture: line.fixture, channel: line.channel, from: end + 40, to: end + 60, value: line.end }));
    }
  };

  for (const { first, presses } of PRESSES) {
    if (first !== undefined) await act({ press: "start", look: first });
    await fadeEnds();
    for (const press of presses) {
      const before = await clock.now();
      await act(press);
      await fadeEnds();
      await expectLines(press, frameAfter(recording.read().frames, device, before), `${press.press} of Cue stack ${press.look}${first === undefined ? "" : ` after Cue stack ${first}`}`);
    }
    await stopAll();
  }

  // After the Fade in of Cue 1 from dark, each step of a chase goes to the other cue.
  for (const { look, steps } of CHASES) {
    const before = await clock.now();
    await act({ press: "start", look });
    await clock.advance(steps.length * STEP_MS);
    await fadeEnds();
    const start = frameAfter(recording.read().frames, device, before);
    for (const [at, step] of steps.entries()) await expectLines(step, start + (at + 1) * STEP_MS, `step ${at + 1} of the chase in Cue stack ${look}`);
    await stopAll();
  }

  /** Whether each cue of the cue stack has channel values, from Cue 1 on. */
  const channelCues = async (look: number) => (await query(engine)).cues.flatMap((each) => (each.stack === look && "cue" in each ? [(each.cue.channels ?? []).length > 0] : []));
  // Cue 2 plays: a chase is in its Hold, and with Cue timing it started with Go. It moves with Earlier, and then Cue 1, the same cue, goes with Remove: the other cue starts from the light at the output.
  for (const { look, ...light } of EDITS) {
    await act({ press: "start", look });
    await fadeEnds();
    if (FADING.find((each) => each.look === look)?.timing === "Cue") await act({ press: "Go", look });
    else await clock.advance(HOLD * 1000);
    await fadeEnds();
    const moved = await clock.now();
    let gone = moved;
    await inOptions(page, look, async (options) => {
      const cue = (number: number) => options.getByRole("group", { name: `Cue ${number}`, exact: true });
      await cue(2).getByRole("button", { name: "Earlier", exact: true }).click();
      await afterEngine(() => channelCues(look), { message: `the cue with channel values is Cue 1 of Cue stack ${look}` }).toEqual([true, false]);
      await clock.advance((HOLD * 1000) / 5);
      await cue(1).getByRole("button", { name: "Remove", exact: true }).click();
      gone = await clock.now();
      await cue(1).getByRole("button", { name: "Press again to remove Cue 1", exact: true }).click();
      await afterEngine(() => channelCues(look), { message: `Cue stack ${look} keeps the other cue` }).toEqual([false]);
    });
    await fadeEnds();
    const { frames } = recording.read();
    await expectLines(light, frameAfter(frames, device, moved), `Earlier for Cue 2 of Cue stack ${look}, and then Remove`);
    await expectLines(light, frameAfter(frames, device, gone), `Remove for the cue of Cue stack ${look} that plays`);
    await stopAll();
  }

  // Cue stack 10 plays channel 5 of the Mover at 100, and the programmer holds it at 200. In the Fade of Release channels, Record with Full output stores the 100 of Cue stack 10, so the output keeps it when Cue stack 10 stops.
  await expectOutput({}, "all cue stacks stop");
  await act({ press: "start", look: 10 });
  await expectOutput({ "1/5": 100 }, "Cue stack 10 plays channel 5 of the Mover");
  await useLayout(page, "Programmer");
  await select(buttonIn(fixtures, "Mover"));
  await setChannels(page, "5", 200);
  await expectOutput({ "1/5": 200 }, "channel 5 of the Mover at 200 over Cue stack 10");
  const fade = programmer.getByRole("textbox", { name: "Fade", exact: true });
  await fade.fill(String(LINE));
  await fade.press("Enter");
  const option = programmer.getByRole("radio", { name: "Full output", exact: true });
  await option.click();
  await expect(option).toHaveAttribute("aria-checked", "true");
  await programmer.getByRole("button", { name: "Release channels", exact: true }).click();
  await clock.advance(LINE * 500);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await fadeEnds();
  await expectOutput({ "1/5": 100 }, "Record in the Fade of Release channels");
  await act({ press: "stop", look: 10 });
  await expectOutput({}, "Cue stack 10 stops, and Cue stack 11 keeps channel 5 of the Mover");
  await act({ press: "stop", look: 11 });
  await expectOutput({ "1/5": 0 }, "Cue stack 11 stops");

  // The Mover gets another fixture type in the Fade of Release channels. The Fade ends with the old type: Red of the new one, at the address of the released channel, stays at 0.
  await useLayout(page, "Programmer");
  await select(buttonIn(fixtures, "Mover"));
  await setChannels(page, "2", 200);
  await expectOutput({ "1/2": 200 }, "channel 2 of the Mover at 200");
  await programmer.getByRole("button", { name: "Release channels", exact: true }).click();
  expect(await send(engine, { ChangeType: { fixtures: [1], maker: "MARQ", model: "Colormax Par64", mode: "8-Channel" } })).toBe("Accepted");
  await expectOutput({ "1/2": 0, "1/6": 7, "1/21": 0 }, "the new fixture type of the Mover is at rest");
});

// DESIGN-DEBT: the Mover has 2 lights, the Spot and the Wash. A fader is pink while the programmer holds its value for one of them, as the fader Zoom is.
test("the programmer holds the intensity of only the Wash of the Mover: the fader Intensity of the Mover is pink, and Release takes the pink away", { tag: ["@DESIGN-DEBT"] }, async ({ page, engine: ENGINE, network }) => {
  const { address } = await network.plug("Strip");
  const { programmer, fixtures, buttonIn, press, expectOutput } = await programmerDesk(page, ENGINE, address);
  await press(buttonIn(fixtures, "Mover"));
  await showAttribute(page, "Intensity");
  await settled(page);
  await expectHeldThumbs(programmer, { Intensity: false }, "at the start");
  const { first, lights } = (await query(ENGINE)).patch.find(({ name }) => name === "Mover")!;
  expect(await send(ENGINE, { SetIntensity: { target: { Light: { light: first + lights - 1 } }, intensity: 65535 } })).toEqual({ Grabbed: { grab: expect.anything() } });
  await expectOutput({ "1/14": 255 }, "only the Wash is at full");
  await expectHeldThumbs(programmer, { Intensity: true }, "while the programmer holds the Wash");
  await buttonIn(programmer, "Release").click();
  await expectOutput({ "1/14": 0 }, "after Release");
  await expectHeldThumbs(programmer, { Intensity: false }, "after Release");
});

// DESIGN-DEBT: one rule for each name. The engine cuts the spaces at both ends, and it refuses an empty name with one reason for each kind of thing.
// A name of a fixture can have 128 bytes, as each other name. The second row of a case has the name of the first row with a space, so it is the same name.
test("a name with spaces at its ends is the name with no spaces, an empty name is refused, and a fixture takes a name of 110 characters", { tag: ["@DESIGN-DEBT"] }, async ({ page, engine: ENGINE, network }) => {
  const { address } = await network.plug("Strip");
  await programmerDesk(page, ENGINE, address);
  const grabbed = { Grabbed: { grab: expect.anything() } };
  for (const fixture of [1, 2]) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } })).toEqual(grabbed);
    expect(await send(ENGINE, "Record")).toEqual({ Started: { play: expect.anything() } });
  }
  const layout = { columns: 12, rows: 8, regions: [{ view: "Execute" as const, at: [1, 1, 12, 8] as [number, number, number, number] }] };
  const members = [{ Fixture: { fixture: 1 } }];
  const colour = { red: 65535, green: 0, blue: 0 };
  const has = async () => {
    const { layouts, groups, palettes, patch, cues: looks } = await query(ENGINE);
    return { layouts: layouts.map(({ name }) => name), groups: groups.map(({ name }) => name), palettes: palettes.map(({ name }) => name), patch: patch.map(({ name }) => name), looks: looks.map(({ name }) => name) };
  };
  const cases: Array<{ in: keyof Awaited<ReturnType<typeof has>>; name: string; to: (name: string) => Command }> = [
    { in: "layouts", name: "Front", to: (name) => ({ StoreLayout: { name, ...layout } }) },
    { in: "layouts", name: "Back", to: (to) => ({ RenameLayout: { from: "Front", to } }) },
    { in: "groups", name: "Wall", to: (name) => ({ SetGroup: { name, members } }) },
    { in: "groups", name: "Floor", to: (to) => ({ RenameGroup: { from: "Wall", to } }) },
    { in: "palettes", name: "Sea", to: (name) => ({ SetColourPalette: { name, ...colour } }) },
    { in: "palettes", name: "Sky", to: (to) => ({ RenamePalette: { kind: "Colour", from: "Sea", to } }) },
    { in: "looks", name: "Drop", to: (name) => ({ SetName: { stack: 1, name } }) },
    { in: "patch", name: "Left", to: (name) => ({ Rename: { fixtures: [1], name } }) },
  ];
  for (const { in: list, name, to } of cases) {
    const before = (await has())[list];
    for (const empty of ["", "  "]) expect.soft(await send(ENGINE, to(empty)), `an empty name is refused for ${name}`).toEqual({ Refused: { reason: expect.stringMatching(/^Invalid\w*Name$/) } });
    expect.soft((await has())[list], `a refused name changes nothing for ${name}`).toEqual(before);
    expect.soft(await send(ENGINE, to(` ${name} `)), `the name ${name}`).toBe("Accepted");
    expect.soft((await has())[list], `${name} has no spaces`).toContain(name);
  }
  expect.soft(await send(ENGINE, { SetName: { stack: 2, name: "Drop " } }), "Cue stack 1 has this name").toEqual({ Refused: { reason: "InvalidStackName" } });

  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByRole("gridcell", { name: "1/1", exact: true }).click();
  await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
  const field = patch.getByRole("textbox", { name: "Name", exact: true }).last();
  const long = "n".repeat(110);
  await field.fill(long);
  await field.press("Enter");
  await afterEngine(async () => (await has()).patch[0], "the name of 110 characters").toBe(long);
});
