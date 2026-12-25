import type { Locator, Page } from "@playwright/test";
import type { Command, StoredLayout } from "../../ui/src/engine-api.ts";
import { expect, GARAGE, test } from "../engine";
import { createSocket } from "node:dgram";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { framePeriod, query, request, send, sent } from "../api";
import { expectFade, expectValue, frameAfter, timeOf } from "../checks";
import { latePictures, recordCommands, sentBy } from "../commands";
import { execute as executeOf, inOptions, stack as stackOf, toggle as toggleStack } from "../cue-stacks";
import { changes, expectShown, type Lit } from "../delta";
import { canvasOf3D, countDraws, drawnAs, drawsOf, pictureOf, redOf } from "../draws-3d";
import { arranging, ATTRIBUTES, attributesOf, averagesOf, barControls, boxOf, channelOf, checkLayout, coloursOf, DRAWING, expectHeldMark, expectHeldThumbs, PAPER_FILL, pixelsAt, programmerOf, setChannels, showAttribute, toolsOf, useLayout } from "../layout";
import { afterEngine, afterFile, afterRequests, settled } from "../settled";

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
// When the desk refuses a press for its address, its universe or its mode, the text says what to do, and nothing changes.
const NAME = "Dimmer";
/** The first address of the 4 dimmers. Dimmer 3 is at 1/90. */
const ROW = 88;
const THIRD = ROW + 2;

/** Presses on Add fixture that the desk refuses, and what the text says. A PAR has one DMX line, so it cannot go from 6/510 to 7/2. The mode of the wash has a colour wheel that the desk cannot set. */
const REFUSED = [
  { type: { maker: "MARQ", model: "Colormax Par64", mode: "5-Channel" }, universe: 6, address: 510, says: "Select another address" },
  { type: { maker: "Stairville", model: "MH-100 Beam 36x3 LED", mode: "14-Ch Mode" }, universe: 6, address: 1, says: "Select another mode" },
];

/** Each channel from universe 1 that is not 0. */
const litOf = (bytes: number[]): Lit => Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`${Math.floor(at / 512) + 1}/${(at % 512) + 1}`, value]] : [])));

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
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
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
        const { first, bytes } = await sent(ENGINE, OUTPUT);
        return { first, full: bytes.length >= 512, at24: bytes[ADDRESS - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at24: 255, at21: 5, lit: 2 });
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");

    // PATCH-QUANTITY: 4 dimmers at 1/80 do not fit, because the Strobe uses 1/81. The desk adds none and names the Strobe. The patch, the 512 values and the address do not change.
    const bytes = async () => (await sent(ENGINE, OUTPUT)).bytes;
    const [rig, alone] = [(await query(ENGINE)).patch, await bytes()];
    await useLayout(page, "Patch");
    const quantity = patch.getByLabel("Quantity", { exact: true });
    const add = patch.getByRole("button", { name: "Add fixture" });
    await patch.getByLabel("Name", { exact: true }).fill(NAME);
    await expect(quantity).toHaveValue("1");
    await quantity.fill("4");
    await add.click();
    await expect(patch.getByRole("alert")).toContainText("Strobe");
    await afterEngine(async () => (await query(ENGINE)).patch).toEqual(rig);
    expect(await bytes()).toEqual(alone);
    await expect(address).toHaveValue("80");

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

    // The same press at 1/88 adds the 4 dimmers one after the other. They are at rest, so no channel changes.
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
    await afterEngine(async () => changes(litOf(alone), litOf(await bytes()))).toEqual({ [`1/${THIRD}`]: 255 });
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
      await send(ENGINE, { Unpatch: { fixture } });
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
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 2 }, rate: null } })).toBe("Accepted");
  const lit = async () => litOf((await sent(engine, OUTPUT)).bytes);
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
  return { programmer, selection, groups, fixtures, search, buttonIn, press, setFader, expectFaders, expectOutput, lit };
}

/** A spot with a zoom at its channel 15 and an effect channel at its channel 16. */
const SPOT = { maker: "American DJ", model: "Focus Spot 4Z", mode: "18 Channel" };
/** Its shutter is open at rest. */
const SPOT_AT_REST: Lit = { "1/107": 32 };
/** Its faders in Beam: the zoom, the speed of pan and tilt, and each strobe and each rotation of its wheels and its two prisms, by the name of the capability. */
const SPOT_BEAM: Faders = {
  Zoom: 100, "Pan/Tilt Speed": 100, "Strobing Fast-Slow": 100, "Pulse Strobing Slow-Fast": 100, "Random Strobing Slow-Fast": 100,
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
    await expectFaders({ Red: 100, Green: 100, Blue: 100 });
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
    expect(await send(ENGINE, { PatchPanel: { name: "Panel", columns: 16, rows: 4, color: "Rgb", at: { universe: 2, address: 321 }, quantity: 1 } })).toEqual({ Patched: { fixture: expect.any(Number) } });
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
  // The file of the Ball gives no travel of its pan and its tilt, so the engine takes an estimate.
  const show = JSON.parse(readFileSync(GARAGE, "utf8"));
  const ball = "Stairville / Beam Ball 100 Quad LED / 49-Channel";
  show.modes[ball].mode.degrees = null;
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
// A second press stops it: the output and the picture go back. A Ball and a line of the LED Matrix have their light there too. A panel with a strobe flashes there. A drag turns the picture and the wheel makes it larger, and no channel changes.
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
  const { programmer, fixtures, buttonIn, press, setFader, expectOutput, lit } = await programmerDesk(page, ENGINE, address);
  const view = page.getByRole("region", { name: "Visualizer", exact: true });
  const canvas = canvasOf3D(view);
  const release = (await barControls(page)).getByRole("button", { name: "Release", exact: true });
  const isDark = (picture: Parameters<typeof redOf>[0]) => redOf(picture) === 0;
  const isRed = (picture: Parameters<typeof redOf>[0]) => redOf(picture) > 0;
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

  // The operator records the red Mover as a cue stack and stops it. Record takes the values out of the programmer.
  const rest = await lit();
  await makeRed("Mover");
  const red = changes(rest, await lit());
  expect(red, "the Mover is red at full").toEqual({ "1/6": 255, "1/8": 18, "1/14": 255, "1/16": 255 });
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await settled(page);
  const [added] = (await query(ENGINE)).looks.slice(-1);
  await useLayout(page, "Show");
  const stack = () => stackOf(page, added.look);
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

  // A drag turns the picture, and the wheel makes it larger. The output stays.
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
  await page.mouse.wheel(0, -300);
  await drawnAs(canvas, "larger with the wheel", different(turned));
  await expectOutput({}, "a drag and the wheel on the 3D picture");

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
    await drawnAs(canvas, `${fixture} in red`, isRed);
    await release.click();
    await drawnAs(canvas, `${fixture} dark again`, isDark);
  }
  // A pixel panel with a strobe flashes: with the strobe slow, the red pixels go on and off while no value changes.
  expect(await send(ENGINE, { Patch: { name: "Panel", ...PANEL, at: { universe: 1, address: PANEL_ADDRESS } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  await useLayout(page, "Programmer");
  await makeRed("Panel");
  await useLayout(page, "Stage");
  // The wheel goes back, so that the picture has the end of the row with the Panel.
  await canvas.hover();
  await page.mouse.wheel(0, 300);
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
  const litAgain = async () => litOf((await sent(AGAIN, OUTPUT)).bytes);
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
 * PROGRAMMER-CHANNELS: the faders of Beam for each fixture of the garage rig, and one of them at 100%, 0% and 40%. A strobe or a speed is a fader in percent from slow to fast over the values of its capability.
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
      "Pan/Tilt speed": 100, "Spot: Stroboscope, increasing speed": 100, "Wash: Stroboscope, increasing speed": 100,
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
/** The look number of a Wave. No cue stack of the test has it. */
const WAVE_LOOK = 21;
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
// A Wave that takes its colour from a cue does not give the channels of the cue. A show file from a build with no channel values opens, and its cue stack plays beside a new one with channels.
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
  expect(await send(ENGINE, { Move: { fixture: await numberOf("UV wash"), at: { universe: 1, address: 200 } } })).toBe("Accepted");
  await expectOutput({ "1/27": 0, "1/28": 0, "1/30": 0, "1/200": 50, "1/201": 80, "1/203": 80 }, "the UV wash moves to 1/200");
  await expectChannel(1, "Dimmer", 50, true, "after the UV wash moves");

  // The Strobe gets another fixture type, and the UV wash goes. Their values go too, the held ones and the ones in the cue. A new fixture at the address gets none of them.
  await press(strobe);
  await setChannels(page, "7", 60);
  await expectOutput({ "1/87": 60 }, "channel 7 of the Strobe at 60");
  // The strobe of the new fixture type is its channel 6, open at 7.
  const par = { maker: "MARQ", model: "Colormax Par64", mode: "8-Channel" };
  expect(await send(ENGINE, { ChangeType: { fixture: await numberOf("Strobe"), ...par } })).toBe("Accepted");
  await expectOutput({ "1/86": 7, "1/87": 0 }, "the Strobe gets another fixture type, at rest");
  await expectHeldMark(strobe, false, "after the new fixture type");
  expect(await send(ENGINE, { Unpatch: { fixture: await numberOf("UV wash") } })).toBe("Accepted");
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
  const limit = async (option: Extract<Command, { SetOption: unknown }>["SetOption"]["option"]) => expect(await send(ENGINE, { SetOption: { fixture: moverNumber, option } })).toBe("Accepted");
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

  // Cue stack 9 has Red 100% and channel 8 of the New PAR. A Wave that takes its colour from this cue gives the New PAR only the colour. The desk has no control that makes a Wave, so the test makes it through the engine.
  await useLayout(page, "Programmer");
  await press(large);
  await showAttribute(page, "Colour");
  await setFader("Red", 100, "End");
  await setChannels(page, "8", 60);
  await expectOutput({ "1/201": 255, "1/207": 60 }, "Red 100% and channel 8 of the New PAR");
  await record(9);
  await toggle(stack(9), false);
  await expectOutput({ "1/201": 0, "1/207": 0 }, "Cue stack 9 stops");
  expect(await send(ENGINE, { SetGroup: { name: "Side", members: [{ Fixture: { fixture: await numberOf("New PAR") } }] } })).toBe("Accepted");
  const { look: ninth } = (await query(ENGINE)).looks.find(({ name }) => name === "Cue stack 9")!;
  expect(await send(ENGINE, { PutPattern: { look: WAVE_LOOK, name: "Side wave", pattern: { Wave: { target: { Group: { group: "Side" } }, period: 1, palette: { Cue: { look: ninth } } } } } })).toBe("Accepted");
  const wave = await send(ENGINE, { StartLook: { look: WAVE_LOOK } });
  expect(wave).toHaveProperty("Started");
  await expectOutput({ "1/201": 255 }, "the Wave gives the colour of Cue stack 9 and not its channel 8");
  expect(await send(ENGINE, { StopLook: { play: (wave as Extract<typeof wave, { Started: unknown }>).Started.play } })).toBe("Accepted");
  await expectOutput({ "1/201": 0 }, "the Wave stops");

  // The Mover gets a fixture type with 8 channels while Channels shows its channel 20, which is selected. Channels then shows the first page, and no channel is selected: a number is another channel in another type.
  await useLayout(page, "Programmer");
  await press(mover);
  await setChannels(page, "20");
  await expect(channelOf(page, 20)).toHaveCount(1);
  expect(await send(ENGINE, { ChangeType: { fixture: moverNumber, ...par } })).toBe("Accepted");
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
    { on: "Intensity", hand: () => setFader("Intensity", 100, "End"), act: { Set: { Intensity: 65535 } }, lit: { "1/6": 255, "1/14": 255, "1/27": 255 }, why: "Intensity 100%" },
    { on: "Colour", hand: () => setFader("Red", 100, "End"), act: { Move: { fader: "Red", to: 65535 } }, lit: { "1/8": 18, "1/16": 255 }, why: "Red 100%" },
    { on: "Palettes", hand: store("Palette name", " Warm ", "Store colour palette"), act: { StoreColour: { name: "Warm" } }, lit: {}, why: "the store of Warm" },
    { on: "Colour", hand: () => setFader("Red", 0, "Home"), act: { Move: { fader: "Red", to: 0 } }, lit: { "1/16": 0 }, why: "Red 0%" },
    { on: "Palettes", hand: palette("Colour palettes", "Warm"), act: { Apply: { kind: "Colour", name: "Warm", fade: 0 } }, lit: { "1/16": 255 }, why: "Warm" },
    { on: "Position", hand: () => programmer.getByRole("application", { name: /^XY pad/ }).click(), act: { Set: { Position: { pan: expect.any(Number), tilt: expect.any(Number) } } }, lit: { "1/1": 128, "1/3": 128 }, why: "the middle of the XY pad" },
    { on: "Palettes", hand: store("Palette name", " Middle ", "Store position palette"), act: { StorePositions: { name: "Middle" } }, lit: {}, why: "the store of Middle" },
    { on: "Position", hand: () => setFader("Pan", 0, "Home"), act: { Move: { fader: "Pan", to: 0 } }, lit: { "1/1": 0 }, why: "Pan at 0°" },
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
  const channelCues = async (look: number) => (await query(engine)).looks.flatMap((each) => (each.look === look && "cue" in each ? [(each.cue.channels ?? []).length > 0] : []));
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
  expect(await send(engine, { ChangeType: { fixture: 1, maker: "MARQ", model: "Colormax Par64", mode: "8-Channel" } })).toBe("Accepted");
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
    const { layouts, groups, palettes, patch, looks } = await query(ENGINE);
    return { layouts: layouts.map(({ name }) => name), groups: groups.map(({ name }) => name), palettes: palettes.map(({ name }) => name), patch: patch.map(({ name }) => name), looks: looks.map(({ name }) => name) };
  };
  const cases: Array<{ in: keyof Awaited<ReturnType<typeof has>>; name: string; to: (name: string) => Command }> = [
    { in: "layouts", name: "Front", to: (name) => ({ StoreLayout: { name, ...layout } }) },
    { in: "layouts", name: "Back", to: (to) => ({ RenameLayout: { from: "Front", to } }) },
    { in: "groups", name: "Wall", to: (name) => ({ SetGroup: { name, members } }) },
    { in: "groups", name: "Floor", to: (to) => ({ RenameGroup: { from: "Wall", to } }) },
    { in: "palettes", name: "Sea", to: (name) => ({ SetColourPalette: { name, ...colour } }) },
    { in: "palettes", name: "Sky", to: (to) => ({ RenamePalette: { kind: "Colour", from: "Sea", to } }) },
    { in: "looks", name: "Drop", to: (name) => ({ SetName: { look: 1, name } }) },
    { in: "patch", name: "Left", to: (name) => ({ Rename: { fixture: 1, name } }) },
  ];
  for (const { in: list, name, to } of cases) {
    const before = (await has())[list];
    for (const empty of ["", "  "]) expect.soft(await send(ENGINE, to(empty)), `an empty name is refused for ${name}`).toEqual({ Refused: { reason: expect.stringMatching(/^Invalid\w*Name$/) } });
    expect.soft((await has())[list], `a refused name changes nothing for ${name}`).toEqual(before);
    expect.soft(await send(ENGINE, to(` ${name} `)), `the name ${name}`).toBe("Accepted");
    expect.soft((await has())[list], `${name} has no spaces`).toContain(name);
  }
  expect.soft(await send(ENGINE, { SetName: { look: 2, name: "Drop " } }), "Cue stack 1 has this name").toEqual({ Refused: { reason: "InvalidStackName" } });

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
