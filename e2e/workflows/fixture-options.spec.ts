import { expect } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { query, send, sent } from "../api";
import { latePictures, recordCommands, sentBy } from "../commands";
import { changes, expectShown, litOf, type Lit } from "../delta";
import { barControls, programmerOf, setChannels, showFader, useLayout } from "../layout";
import { showUniverse, test, type Level, type Rig } from "../rigs";
import { afterEngine, afterFile, settled } from "../settled";
import { expectMasters, expectSources, HOME_BELOW, type Master, pressChannel, REASON, starting } from "../why";

const OUTPUT = 12;
const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const ADDRESS = 100;
/** The time between two tries of the page to connect again (`ui/src/engine.ts`). */
const RETRY_MS = 1000;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: a full intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;

/** The free place of `rig` for the added dimmer, for example "1/100". */
const placeOf = ({ free }: Rig) => `${free.universe}/${free.address}`;

/** The debug mode of the output (Q50): each channel of the universes of the rig that is not 0. */
async function levels(engine: string, { universes }: Rig) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length === universes.count * 512, lit: litOf(first, bytes) };
}

/** What `levels` gives when the added dimmer is at `dimmer` and the dimmer of the head of the rig is at `head`, its coarse byte. The values of `rest` stay: with Blackout on, `rig.dark`. */
const levelsOf = (rig: Rig, dimmer: number, head: Level, rest = rig.rest) => ({
  first: rig.universes.first,
  full: true,
  lit: { ...rest, ...(dimmer > 0 ? { [placeOf(rig)]: dimmer } : {}), ...rig.head.under(head) } as Lit,
});

/** The patch row of the added dimmer in the show file `file`, or `undefined`. A row has `options` when they are not the first values. */
function dimmerIn(file: string, { free }: Rig) {
  const patch = JSON.parse(readFileSync(file, "utf8")).patch as Array<{ at: { universe: number; address: number }; options?: Record<string, boolean> }>;
  return patch.find(({ at }) => at.universe === free.universe && at.address === free.address);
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

/** Programmer: select the fixture, then set its intensity to full. */
async function full(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("button", { name: fixture, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await showFader(programmer.page(), "Intensity");
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", "100");
}

/** Sets the Grand Master fader to `percent`: from 100% down in steps of 10%. */
async function grandMaster(page: Page, percent: number) {
  const fader = page.getByRole("slider", { name: "Grand Master", exact: true });
  await fader.focus();
  await fader.press("End");
  for (let at = 100; at > percent; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

/** Selects the fixture at `channel` of `universe` on the universe grid, and opens its options with "Fixture options" when no options are open: open options follow the selected fixture, and a second press closes them (OPTIONS-FOLLOW). The options have the name of the fixture. */
async function optionsOf(page: Page, channel: number, fixture: string, universe = 1) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await showUniverse(patch, universe);
  await patch.getByRole("grid", { name: `Universe ${universe}` }).getByRole("gridcell", { name: `${universe}/${channel}`, exact: true }).click();
  const button = patch.getByRole("button", { name: "Fixture options", exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  return page.getByLabel(`Options of ${fixture}`, { exact: true });
}

// The comments name the fixtures and the channels of the garage rig. On the theatre rig the Mover is the head of the rig, and the dimmer at 1/100 is at the free place of the rig.

// FIXT-NO-MASTER (Q11): the operator adds a dimmer on the free cell 1/100 of the universe grid, and sets it and the Mover to full in the programmer.
// The Grand Master at 50% (level 128) scales each intensity once: 255 × 128 / 255 = 128 at 1/100, 1/6 and 1/14.
// Then the operator selects the dimmer on the grid, opens its options and excludes it from the Grand Master. The debug mode of the output shows 255 at 1/100,
// and 128 on the dimmer channels of the Mover. At 0% the Mover goes dark, and the dimmer stays at 255.
// The engine saves the option into the show file. A new engine opens that show file: the options of the dimmer show the exclusion,
// and at 50% Grand Master the dimmer gives 255 again, and the Mover 128.
test("exclude the dimmer from the Grand Master in its options: at 50% Grand Master the output sends 255 for the dimmer and 128 for the Mover, also after the desk opens the show file again", { tag: ["@FIXT-NO-MASTER", "@THEATRE-RIG", "@BOTH-RIGS"] }, async ({ page, engine: ENGINE, rig, show, openShow }, testInfo) => {
  const { head, free } = rig;
  const place = placeOf(rig);
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: rig.universes, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);

    await useLayout(page, "Patch");
    // PATCH-ADD-GRID: select the free cell 1/100 and add the dimmer from the fixture library there, in its mode with one channel.
    const patch = page.getByRole("region", { name: "Patch" });
    await showUniverse(patch, free.universe);
    const cell = patch.getByRole("grid", { name: `Universe ${free.universe}` }).getByRole("gridcell", { name: place, exact: true });
    await cell.click();
    await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(free.address));
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(cell).toHaveAttribute("data-fixture", DIMMER.model);

    // Programmer: the dimmer and the Mover at full. The Grand Master is at 100%: 255 on each of their dimmer channels.
    await full(page, DIMMER.model);
    await full(page, head.name);
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 255));

    // The Grand Master at 50% scales the dimmer and the Mover to 128. The colour macro of the Mover stays at 5.
    await grandMaster(page, 50);
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 128, 128));
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="${place}"]`)).toHaveAttribute("data-value", "128");

    // The show file holds the dimmer at 1/100.
    await afterFile(show, () => dimmerIn(show, rig) !== undefined).toBe(true);

    // FIXT-NO-MASTER: select the dimmer on the universe grid and open its options. It is not excluded at first. Exclude it from the Grand Master.
    const options = await optionsOf(page, free.address, DIMMER.model, free.universe);
    const exclude = options.getByRole("button", { name: "Exclude from Grand Master", exact: true });
    await expect(exclude).toHaveAttribute("aria-pressed", "false");
    await exclude.click();
    await expect(exclude).toHaveAttribute("aria-pressed", "true");

    // The Grand Master at 50% does not scale the dimmer: 255 at 1/100. It still scales the Mover: 128 at 1/6 and 1/14.
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 128));
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(levelsOf(rig, 255, 128).lit).length);
    await expectShown(debug, { [place]: 255, ...head.under(128) });

    // The Grand Master at 0%: the Mover goes dark, and the dimmer stays at 255.
    await grandMaster(page, 0);
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 0));
    await expect(debug.locator(`[data-channel="${place}"]`)).toHaveAttribute("data-value", "255");

    // The engine saves the option into the show file. The desk opens a copy of that show file in a new engine.
    await afterFile(show, () => dimmerIn(show, rig)?.options?.exclude_grand_master).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);

    // The options of the dimmer show the exclusion from the Grand Master.
    const kept = await optionsOf(page, free.address, DIMMER.model, free.universe);
    await expect(kept.getByRole("button", { name: "Exclude from Grand Master", exact: true })).toHaveAttribute("aria-pressed", "true");

    // The dimmer and the Mover at full, the Grand Master at 50%: 255 for the dimmer, 128 for the Mover.
    await full(page, DIMMER.model);
    await full(page, head.name);
    await grandMaster(page, 50);
    await afterEngine(() => levels(AGAIN, rig)).toEqual(levelsOf(rig, 255, 128));
    await useLayout(page, "Outputs");
    await expectShown(debugAgain, { [place]: 255, ...head.under(128) });
  } finally {
    udp.close();
  }
});

// FIXT-NO-BLACKOUT (Q11): the operator adds the dimmer at 1/100 and sets it and the Mover to full. Each sends 255.
// The operator opens the options of the dimmer and excludes it from Blackout. A tap on Blackout latches it:
// the debug mode shows 255 at 1/100 and 0 on the dimmer channels of the Mover. A second tap releases it: the Mover returns to 255.
// The Grand Master at 50% still scales the dimmer, because the exclusion from Blackout is not the exclusion from the Grand Master.
// The engine saves the option. A new engine opens that show file: the options show the exclusion, and Blackout gives 255 and 0 again.
test("exclude the dimmer from Blackout in its options: Blackout keeps 255 at the dimmer and sets the Mover to 0, also after the desk opens the show file again", { tag: ["@FIXT-NO-BLACKOUT", "@THEATRE-RIG", "@BOTH-RIGS"] }, async ({ page, engine: ENGINE, rig, show, openShow }, testInfo) => {
  const { head, free } = rig;
  const place = placeOf(rig);
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  const blackout = (on: Page) => on.getByRole("button", { name: /^Blackout/ });
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: rig.universes, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);

    await useLayout(page, "Patch");
    // PATCH-ADD-GRID: add the dimmer at 1/100.
    const patch = page.getByRole("region", { name: "Patch" });
    await showUniverse(patch, free.universe);
    const cell = patch.getByRole("grid", { name: `Universe ${free.universe}` }).getByRole("gridcell", { name: place, exact: true });
    await cell.click();
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(cell).toHaveAttribute("data-fixture", DIMMER.model);

    await full(page, DIMMER.model);
    await full(page, head.name);
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 255));

    // Without the option, Blackout sets all intensities to 0. The colour macro of the Mover stays at 5. A second tap releases it.
    await blackout(page).click();
    await expect(blackout(page)).toHaveAccessibleName("Blackout on");
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 0, 0, rig.dark));
    await blackout(page).click();
    await expect(blackout(page)).toHaveAccessibleName("Blackout");
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 255));

    // FIXT-NO-BLACKOUT: open the options of the dimmer. It is not excluded at first. Exclude it from Blackout.
    const options = await optionsOf(page, free.address, DIMMER.model, free.universe);
    const exclude = options.getByRole("button", { name: "Exclude from Blackout", exact: true });
    await expect(exclude).toHaveAttribute("aria-pressed", "false");
    await exclude.click();
    await expect(exclude).toHaveAttribute("aria-pressed", "true");
    await expect(options.getByRole("button", { name: "Exclude from Grand Master", exact: true })).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 255));

    // Blackout on: 255 at 1/100, 0 at 1/6 and 1/14.
    await blackout(page).click();
    await expect(blackout(page)).toHaveAccessibleName("Blackout on");
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 0, rig.dark));
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(levelsOf(rig, 255, 0, rig.dark).lit).length);
    await expect(debug.locator(`[data-channel="${place}"]`)).toHaveAttribute("data-value", "255");
    for (const channel of Object.keys(head.full)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveCount(0);

    // Blackout off: the Mover returns to 255.
    await blackout(page).click();
    await expect(blackout(page)).toHaveAccessibleName("Blackout");
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 255, 255));

    // The Grand Master at 50% still scales the dimmer to 128. Blackout then keeps that 128 at the dimmer.
    await grandMaster(page, 50);
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 128, 128));
    await blackout(page).click();
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 128, 0, rig.dark));
    await blackout(page).click();
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, 128, 128));

    // The engine saves the option. The desk opens a copy of that show file in a new engine.
    await afterFile(show, () => dimmerIn(show, rig)?.options?.exclude_blackout).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);

    const kept = await optionsOf(page, free.address, DIMMER.model, free.universe);
    await expect(kept.getByRole("button", { name: "Exclude from Blackout", exact: true })).toHaveAttribute("aria-pressed", "true");

    await full(page, DIMMER.model);
    await full(page, head.name);
    await afterEngine(() => levels(AGAIN, rig)).toEqual(levelsOf(rig, 255, 255));
    await blackout(page).click();
    await expect(blackout(page)).toHaveAccessibleName("Blackout on");
    await afterEngine(() => levels(AGAIN, rig)).toEqual(levelsOf(rig, 255, 0, rig.dark));
    await useLayout(page, "Outputs");
    await expect(debugAgain.locator(`[data-channel="${place}"]`)).toHaveAttribute("data-value", "255");
  } finally {
    udp.close();
  }
});

const GIG_BAR = { maker: "Chauvet", model: "GigBAR 2", mode: "11-channel" };

// LASER-BLACKOUT (owner, 2026-12-27): the GigBAR 2 at 1/100 has LEDs and lasers in 1 fixture. The operator sets its LEDs to full: their shutter at 1/104 gives 127.
// He sets the red laser at 1/106 to 30 in Channels, and gives the green laser at 1/107 the home value 30.
// Blackout turns off each laser, also when the fixture is excluded from Blackout: only its LEDs stay on then. The exclusion from the Grand Master is another one: at 0% the lasers stay on.
// WHY-SOURCES: Why has Blackout in the list Masters only for a channel that follows it, and for a laser it says the rule, also when the fixture is excluded from Blackout.
test("exclude a fixture with LEDs and lasers from Blackout: Blackout keeps its LEDs and turns off each laser, and the lasers follow the Grand Master as its other option says", { tag: ["@LASER-BLACKOUT", "@WHY-SOURCES"] }, async ({ page, show, openShow }, testInfo) => {
  const fixtures = testInfo.outputPath("fixtures");
  mkdirSync(fixtures);
  const definition = resolve("fixtures/qlcplus/Chauvet/Chauvet-GigBAR-2.qxf");
  symlinkSync(definition, join(fixtures, basename(definition)));
  const engine = await openShow(show, { fixtures });
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  try {
    const to = `127.0.0.1:${udp.address().port}`;
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    expect(await send(engine, { Patch: { name: GIG_BAR.model, ...GIG_BAR, at: { universe: 1, address: ADDRESS } } })).toHaveProperty("Patched");
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    /** The LEDs, the red laser and the green laser at the output. */
    const lights = async () => {
      const { bytes } = await sent(engine, OUTPUT);
      return { leds: bytes[ADDRESS + 3], red: bytes[ADDRESS + 5], green: bytes[ADDRESS + 6] };
    };
    const button = page.getByRole("button", { name: /^Blackout/ });
    const blackout = async (on: boolean) => {
      await button.click();
      await expect(button).toHaveAccessibleName(on ? "Blackout on" : "Blackout");
    };
    /** Presses the option `name` of the fixture, which was not `on`. */
    const exclude = async (name: "Exclude from Blackout" | "Exclude from Grand Master", on: boolean) => {
      const option = (await optionsOf(page, ADDRESS, GIG_BAR.model)).getByRole("button", { name, exact: true });
      await expect(option).toHaveAttribute("aria-pressed", String(!on));
      await option.click();
      await expect(option).toHaveAttribute("aria-pressed", String(on));
    };
    const ALL = { leds: 127, red: 30, green: 30 };
    const DARK = { leds: 0, red: 0, green: 0 };
    const LEDS = { ...DARK, leds: 127 };
    /** What Why says about the masters of the red laser and of the LEDs. */
    const whyMasters = async (masters: { red: Master[]; leds: Master[] }) => {
      for (const [light, channel] of [["red", ADDRESS + 6], ["leds", ADDRESS + 4]] as const) {
        await pressChannel(page, `1/${channel}`);
        await expectMasters(page, masters[light], async () => (await lights())[light]);
      }
    };
    const grand = (value: number): Master => ({ name: "Grand Master", percent: 100, values: [value, value] });
    const LASER_OFF: Master = { name: "Blackout turns off each laser", values: [30, 0] };

    await home(await optionsOf(page, ADDRESS, GIG_BAR.model), "Green Laser", 30);
    await full(page, GIG_BAR.model);
    await setChannels(page, "7", 30);
    await afterEngine(lights).toEqual(ALL);

    // With no option each light goes dark, and comes back.
    await whyMasters({ red: [grand(30)], leds: [grand(127)] });
    await blackout(true);
    await afterEngine(lights).toEqual(DARK);
    await whyMasters({ red: [grand(30), LASER_OFF], leds: [grand(127), { name: "Blackout", values: [127, 0] }] });
    await blackout(false);
    await afterEngine(lights).toEqual(ALL);

    // Excluded from Blackout: the LEDs stay on, and both lasers go off, also the one that is on by its home value.
    await exclude("Exclude from Blackout", true);
    await afterEngine(lights).toEqual(ALL);
    await blackout(true);
    await afterEngine(lights, "Blackout, and the fixture is excluded from it").toEqual(LEDS);
    await whyMasters({ red: [grand(30), LASER_OFF], leds: [grand(127)] });
    // The operator changes the option while Blackout is on: only the LEDs follow it.
    await exclude("Exclude from Blackout", false);
    await afterEngine(lights).toEqual(DARK);
    await exclude("Exclude from Blackout", true);
    await afterEngine(lights, "the option goes on while Blackout is on").toEqual(LEDS);
    await blackout(false);
    await afterEngine(lights, "each laser comes back with its value").toEqual(ALL);

    // The Grand Master is another option: at 0% it takes the LEDs and the red laser, and it stays so.
    await grandMaster(page, 0);
    await afterEngine(lights).toMatchObject({ leds: 0, red: 0 });
    // Excluded from both: the Grand Master at 0% turns off no light, and Blackout only the lasers.
    await exclude("Exclude from Grand Master", true);
    await afterEngine(lights).toEqual(ALL);
    await blackout(true);
    await afterEngine(lights, "Blackout, and the fixture is excluded from both").toEqual(LEDS);
    await whyMasters({ red: [LASER_OFF], leds: [] });
    await blackout(false);
    await afterEngine(lights).toEqual(ALL);
    // Excluded from the Grand Master only.
    await exclude("Exclude from Blackout", false);
    await afterEngine(lights).toEqual(ALL);
    await blackout(true);
    await afterEngine(lights).toEqual(DARK);
  } finally {
    udp.close();
  }
});

/** The debug mode of the output for FIXT-HOME: the dimmer, the Pan channel of the Mover at 1/1, its two dimmer channels, 1/21, and the number of channels of universe 1 that are not 0. */
async function homes(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, dimmer: bytes[ADDRESS - 1], pan: bytes[0], spot: bytes[SPOT - 1], wash: bytes[WASH - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** Programmer: select the fixture, then press Release. The Fade field is 0 s at first, so the channels jump. */
async function release(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("button", { name: fixture, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
}

/** Types `value` into the Home value field of `channel` in the options, then presses Enter. */
async function home(options: Locator, channel: string, value: number) {
  const field = options.getByLabel(`Home value of ${channel}`, { exact: true });
  await field.fill(String(value));
  await field.press("Enter");
  await expect(field).toHaveValue(String(value));
}

/** The debug mode of the output for FIXT-PAN-TILT-LIMITS: the coarse and the fine channel of Pan (1/1, 1/2) and of Tilt (1/3, 1/4) of the Mover, the dimmer, 1/21, and the number of channels of universe 1 that are not 0. */
async function positions(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, pan: [bytes[0], bytes[1]], tilt: [bytes[2], bytes[3]], dimmer: bytes[ADDRESS - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** Types `degrees` into the field `label` of the options, then presses Enter. */
async function limit(options: Locator, label: string, degrees: number) {
  const field = options.getByLabel(label, { exact: true });
  await field.fill(String(degrees));
  await field.press("Enter");
  await expect(field).toHaveValue(String(degrees));
}

/** The debug mode of the output for FIXT-DIMMER-CURVE: the dimmer, the two dimmer channels of the Mover, and the number of channels of universe 1 that are not 0. */
async function curves(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, dimmer: bytes[ADDRESS - 1], spot: bytes[SPOT - 1], wash: bytes[WASH - 1], lit: bytes.filter((value) => value !== 0).length };
}

/** Programmer: select the fixture if it is not selected, then move its intensity from where it is to `percent` in steps of 10% with PageUp or PageDown. */
async function intensityOf(page: Page, fixture: string, from: number, percent: number) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("button", { name: fixture, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await showFader(programmer.page(), "Intensity");
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await expect(intensity).toHaveAttribute("aria-valuenow", String(from));
  const step = percent > from ? 10 : -10;
  for (let at = from + step; step > 0 ? at <= percent : at >= percent; at += step) await press(intensity, step > 0 ? "PageUp" : "PageDown", at);
}

/** Types `percent` into the Maximum intensity field of the options, then presses Enter. */
async function maximum(options: Locator, percent: number) {
  const field = options.getByLabel("Maximum intensity", { exact: true });
  await field.fill(String(percent));
  await field.press("Enter");
  await expect(field).toHaveValue(String(percent));
}

/** Selects `name` in the Dimmer curve choice of the options. */
async function curve(options: Locator, name: string) {
  const choice = options.getByRole("radiogroup", { name: "Dimmer curve", exact: true }).getByRole("radio", { name, exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "true");
}

/** Presses `key` once on the fader, then waits until it shows `degrees`. The fader shows the value that the engine holds, so the next press starts from it. */
async function press(fader: Locator, key: string, degrees: number) {
  await fader.press(key);
  await expect(fader).toHaveAttribute("aria-valuenow", String(degrees));
}

// FIXT-HOME (Q11, M20): the operator adds the dimmer at 1/100. At rest only 1/21 of the Mover sends a value: 5.
// In the options of the dimmer the operator sets the home value of its channel to 100: the debug mode shows 100 at 1/100 at rest.
// In the options of the Mover the operator sets the home value of Pan to 128: 128 at 1/1 at rest. The Color macro field shows its rest value, 5.
// The programmer sets the dimmer and the Mover to full: 255 on each dimmer channel. Release of the dimmer: 1/100 goes back to 100, not to 0.
// Release of the Mover: 1/6 and 1/14 go back to 0, and Pan stays at 128.
// FIXT-PAN-TILT-LIMITS (Q11, A 9, A 10): the Mover has a pan of 540° and a tilt of 190°. A value in degrees gives the 16-bit value d × 65535 / travel:
// its high byte on the coarse channel, its low byte on the fine channel. The programmer sets pan 540° and tilt 190°: 255 at 1/1 to 1/4.
// In the options of the Mover the operator sets the maximum pan to 400° and the maximum tilt to 150°: the output gives the limits,
// 48544 (189, 160) for pan and 51738 (202, 26) for tilt. With the minimum pan at 100° and the minimum tilt at 50°, pan and tilt at 0° in the programmer
// give 12136 (47, 104) and 17246 (67, 94). Pan 300° and tilt 100° are in the limits: the output gives 36408 (142, 56) and 34492 (134, 188).
// FIXT-DIMMER-CURVE (Q11, A 12): the dimmer and the Mover at full give 255. In the options of the dimmer the curve is Linear and the maximum intensity is 100 at first.
// A maximum intensity of 50% gives 128 at full, and 64 at 50% intensity. Square law gives the square of the intensity: 50% with the maximum at 50% gives 32,
// 50% with the maximum at 100% gives 64, and 80% gives 163. Linear at 80% gives 204. The Mover has no options, so it stays at 255 on 1/6 and 1/14.
// OPTIONS-FOLLOW (owner, 2026-12-22): the options are open and have the name and the address of the dimmer as their title. The operator presses only the cell 1/1: the same options
// show the Mover. The Mover has many more options than the dimmer, but the universe grid stays at its place, so the next press lands on the cell that the operator sees there.
// A maximum intensity of 50% there gives 128 at 1/6 and 1/14, and the dimmer keeps 255. A press on the cell 1/100 shows the options of the dimmer again.
// Then the desk loses its connection to the engine, and the operator presses the cell 1/1 before it comes back: with the connection, the options of the Mover have their home values and their limits.
// At the end a second press on "Fixture options" closes them.
test("set a home value in the options of a fixture, pan and tilt limits in the options of the Mover, and a dimmer curve and a maximum intensity in the options of the dimmer: the output sends the home value at rest, a pan or tilt outside the limits as the limit, and the intensity through the curve and the maximum", { tag: ["@FIXT-HOME", "@FIXT-PAN-TILT-LIMITS", "@FIXT-DIMMER-CURVE", "@CONTROLS-WIRE", "@PATCH-RIG", "@OPTIONS-FOLLOW", "@WHY-SOURCES"] }, async ({ page, engine: ENGINE, clock }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  // While `cut` is true the desk gets no connection to the engine. `lose` ends the connection that it has.
  let cut = false;
  let lose = () => {};
  await page.routeWebSocket(`ws://${ENGINE}/api`, (desk) => {
    if (cut) return void desk.close();
    const engine = desk.connectToServer();
    lose = () => void Promise.all([engine.close(), desk.close()]);
  });
  const status = page.getByTestId("status");
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(status).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);

    await useLayout(page, "Patch");
    // PATCH-ADD-GRID: add the dimmer at 1/100. At rest it sends 0.
    const patch = page.getByRole("region", { name: "Patch" });
    const cell = patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: `1/${ADDRESS}`, exact: true });
    await cell.click();
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(cell).toHaveAttribute("data-fixture", DIMMER.model);
    await afterEngine(() => homes(ENGINE)).toEqual({ first: 1, full: true, dimmer: 0, pan: 0, spot: 0, wash: 0, at21: 5, lit: 1 });

    // FIXT-HOME: in the options of the dimmer, the home value of its channel is 0 at first. Set it to 100.
    const dimmer = await optionsOf(page, ADDRESS, DIMMER.model);
    await expect(dimmer.getByLabel("Home value of Ch1 Dimmer", { exact: true })).toHaveValue("0");
    await home(dimmer, "Ch1 Dimmer", 100);
    await afterEngine(() => homes(ENGINE)).toEqual({ first: 1, full: true, dimmer: 100, pan: 0, spot: 0, wash: 0, at21: 5, lit: 2 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "100");

    // In the options of the Mover, Pan is 0 at first and Color macro shows its value at rest, 5. Set the home value of Pan to 128.
    const mover = await optionsOf(page, 1, "Mover");
    await expect(mover.getByLabel("Home value of Pan", { exact: true })).toHaveValue("0");
    await expect(mover.getByLabel("Home value of Color macro", { exact: true })).toHaveValue("5");
    await home(mover, "Pan", 128);
    await afterEngine(() => homes(ENGINE)).toEqual({ first: 1, full: true, dimmer: 100, pan: 128, spot: 0, wash: 0, at21: 5, lit: 3 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/1"]`)).toHaveAttribute("data-value", "128");

    // Programmer: the dimmer and the Mover at full. The programmer has control: 255 on each dimmer channel.
    await full(page, DIMMER.model);
    await full(page, "Mover");
    await afterEngine(() => homes(ENGINE)).toEqual({ first: 1, full: true, dimmer: 255, pan: 128, spot: 255, wash: 255, at21: 5, lit: 5 });

    // Release of the dimmer: 1/100 goes back to its home value, 100. The Mover stays at full.
    await release(page, DIMMER.model);
    await afterEngine(() => homes(ENGINE)).toEqual({ first: 1, full: true, dimmer: 100, pan: 128, spot: 255, wash: 255, at21: 5, lit: 5 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "100");

    // Release of the Mover: its dimmer channels go back to 0, and Pan stays at its home value, 128.
    await release(page, "Mover");
    await afterEngine(() => homes(ENGINE)).toEqual({ first: 1, full: true, dimmer: 100, pan: 128, spot: 0, wash: 0, at21: 5, lit: 3 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(3);
    await expect(debug.locator(`[data-channel="1/1"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "100");

    // FIXT-PAN-TILT-LIMITS: the Mover stays selected in the programmer after its Release. The Pan and Tilt faders go over its travel in degrees.
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    await expect(programmer.getByRole("button", { name: "Mover", exact: true })).toHaveAttribute("aria-pressed", "true");
    await showFader(programmer.page(), "Pan");
    const pan = programmer.getByRole("slider", { name: "Pan", exact: true });
    const tilt = programmer.getByRole("slider", { name: "Tilt", exact: true });
    await expect(pan).toHaveAttribute("aria-valuemax", "540");
    await expect(tilt).toHaveAttribute("aria-valuemax", "190");

    // With no limits, pan 540° and tilt 190° give 65535: 255 on the coarse and the fine channel. The home value of Pan does not apply while the programmer holds pan.
    const panOn = await starting(clock, () => press(pan, "End", 540));
    await press(tilt, "End", 190);
    await afterEngine(() => positions(ENGINE)).toEqual({ first: 1, full: true, pan: [255, 255], tilt: [255, 255], dimmer: 100, at21: 5, lit: 6 });

    await useLayout(page, "Patch");
    // The options of the Mover show its full travel as the limits at first.
    await expect(mover.getByLabel("Minimum pan", { exact: true })).toHaveValue("0");
    await expect(mover.getByLabel("Maximum pan", { exact: true })).toHaveValue("540");
    await expect(mover.getByLabel("Minimum tilt", { exact: true })).toHaveValue("0");
    await expect(mover.getByLabel("Maximum tilt", { exact: true })).toHaveValue("190");

    // Maximum pan 400°: the programmer still holds 540°, and the output gives 400° = 48544: 189 at 1/1 and 160 at 1/2. Tilt does not change.
    await limit(mover, "Maximum pan", 400);
    await afterEngine(() => positions(ENGINE)).toEqual({ first: 1, full: true, pan: [189, 160], tilt: [255, 255], dimmer: 100, at21: 5, lit: 6 });
    await useLayout(page, "Programmer");
    await expect(pan).toHaveAttribute("aria-valuenow", "540");
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/1"]`)).toHaveAttribute("data-value", "189");
    await expect(debug.locator(`[data-channel="1/2"]`)).toHaveAttribute("data-value", "160");
    // WHY-SOURCES: the limit is no source and no master. The programmer has Pan, which follows no master.
    await pressChannel(page, "1/1");
    await expectSources(page, clock, "Pan", [{ source: "Programmer", reason: REASON.programmer.wins, started: panOn, by: "hand" }, HOME_BELOW]);
    await expectMasters(page, [], async () => 0);

    await useLayout(page, "Patch");
    // Maximum tilt 150°: the output gives 150° = 51738: 202 at 1/3 and 26 at 1/4. Pan stays at its limit.
    await limit(mover, "Maximum tilt", 150);
    await afterEngine(() => positions(ENGINE)).toEqual({ first: 1, full: true, pan: [189, 160], tilt: [202, 26], dimmer: 100, at21: 5, lit: 6 });
    await useLayout(page, "Programmer");
    await expect(tilt).toHaveAttribute("aria-valuenow", "190");
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/3"]`)).toHaveAttribute("data-value", "202");
    await expect(debug.locator(`[data-channel="1/4"]`)).toHaveAttribute("data-value", "26");

    await useLayout(page, "Patch");
    // Minimum pan 100° and minimum tilt 50°: pan and tilt are above them, so the output does not change.
    await limit(mover, "Minimum pan", 100);
    await limit(mover, "Minimum tilt", 50);
    await expect(mover.getByLabel("Maximum pan", { exact: true })).toHaveValue("400");
    await expect(mover.getByLabel("Maximum tilt", { exact: true })).toHaveValue("150");
    await afterEngine(() => positions(ENGINE)).toEqual({ first: 1, full: true, pan: [189, 160], tilt: [202, 26], dimmer: 100, at21: 5, lit: 6 });

    await useLayout(page, "Programmer");
    // Pan 0° in the programmer: the output gives the minimum, 100° = 12136: 47 at 1/1 and 104 at 1/2.
    await press(pan, "Home", 0);
    await afterEngine(() => positions(ENGINE)).toEqual({ first: 1, full: true, pan: [47, 104], tilt: [202, 26], dimmer: 100, at21: 5, lit: 6 });

    // Tilt 0° in the programmer: the output gives the minimum, 50° = 17246: 67 at 1/3 and 94 at 1/4.
    await press(tilt, "Home", 0);
    await afterEngine(() => positions(ENGINE)).toEqual({ first: 1, full: true, pan: [47, 104], tilt: [67, 94], dimmer: 100, at21: 5, lit: 6 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/1"]`)).toHaveAttribute("data-value", "47");
    await expect(debug.locator(`[data-channel="1/2"]`)).toHaveAttribute("data-value", "104");
    await expect(debug.locator(`[data-channel="1/3"]`)).toHaveAttribute("data-value", "67");
    await expect(debug.locator(`[data-channel="1/4"]`)).toHaveAttribute("data-value", "94");

    await useLayout(page, "Programmer");
    // Pan 300° and tilt 100° are in the limits: the output gives them unchanged, 36408 (142, 56) and 34492 (134, 188).
    for (let degrees = 10; degrees <= 300; degrees += 10) await press(pan, "PageUp", degrees);
    for (let degrees = 10; degrees <= 100; degrees += 10) await press(tilt, "PageUp", degrees);
    await afterEngine(() => positions(ENGINE)).toEqual({ first: 1, full: true, pan: [142, 56], tilt: [134, 188], dimmer: 100, at21: 5, lit: 6 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(6);
    await expect(debug.locator(`[data-channel="1/1"]`)).toHaveAttribute("data-value", "142");
    await expect(debug.locator(`[data-channel="1/2"]`)).toHaveAttribute("data-value", "56");
    await expect(debug.locator(`[data-channel="1/3"]`)).toHaveAttribute("data-value", "134");
    await expect(debug.locator(`[data-channel="1/4"]`)).toHaveAttribute("data-value", "188");

    // FIXT-DIMMER-CURVE: the dimmer and the Mover at full. The pan and the tilt of the Mover stay. 255 on the dimmer and on the two dimmer channels of the Mover.
    await full(page, DIMMER.model);
    await full(page, "Mover");
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 255, spot: 255, wash: 255, lit: 8 });

    // OPTIONS-FOLLOW: open the options of the dimmer. Press only the cell 1/1 of the Mover: the options show the Mover, with its name and address as the title and its home value of Pan.
    const curved = await optionsOf(page, ADDRESS, DIMMER.model);
    await expect(curved.getByText(`${DIMMER.model}, 1/${ADDRESS}`, { exact: true })).toBeVisible();
    // The window shows the top of the Patch and the universe grid. The cell stays where the operator presses it, so a second press at that place selects it too.
    const window = page.viewportSize()!;
    await page.setViewportSize({ width: 1440, height: 900 });
    await patch.getByLabel("Fixture type", { exact: true }).scrollIntoViewIfNeeded();
    const moverCell = patch.getByRole("gridcell", { name: "1/1", exact: true });
    const place = (await moverCell.boundingBox())!;
    const pressPlace = () => page.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
    await pressPlace();
    await expect(mover.getByText("Mover, 1/1", { exact: true })).toBeVisible();
    await expect(curved).toHaveCount(0);
    await expect(mover.getByLabel("Home value of Pan", { exact: true })).toHaveValue("128");
    expect(await moverCell.boundingBox(), "the cell 1/1 after its options show").toEqual(place);
    await pressPlace();
    await expect(moverCell).toHaveAttribute("aria-selected", "true");
    await page.setViewportSize(window);

    // Maximum intensity 50%: the Mover gives 128 on its two dimmer channels, and the dimmer keeps 255. At 100% each one gives 255 again.
    await maximum(mover, 50);
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 255, spot: 128, wash: 128, lit: 8 });
    await maximum(mover, 100);
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 255, spot: 255, wash: 255, lit: 8 });

    // Press only the cell 1/100: the options show the dimmer again.
    await cell.click();
    await expect(mover).toHaveCount(0);

    // In the options of the dimmer, the dimmer curve is Linear and the maximum intensity is 100 at first.
    const curveChoice = curved.getByRole("radiogroup", { name: "Dimmer curve", exact: true });
    await expect(curveChoice.getByRole("radio", { name: "Linear", exact: true })).toHaveAttribute("aria-checked", "true");
    await expect(curveChoice.getByRole("radio", { name: "Square law", exact: true })).toHaveAttribute("aria-checked", "false");
    await expect(curved.getByLabel("Maximum intensity", { exact: true })).toHaveValue("100");

    // Maximum intensity 50%: full intensity gives 128 at 1/100. The programmer still holds 100%. The Mover stays at 255.
    await maximum(curved, 50);
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 128, spot: 255, wash: 255, lit: 8 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${SPOT}"]`)).toHaveAttribute("data-value", "255");

    // The dimmer at 50% intensity: 50% of the maximum of 50% gives 64.
    await intensityOf(page, DIMMER.model, 100, 50);
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 64, spot: 255, wash: 255, lit: 8 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "64");

    // Square law: 50% intensity gives 25%, and the maximum of 50% gives 32.
    await useLayout(page, "Patch");
    await curve(curved, "Square law");
    await expect(curveChoice.getByRole("radio", { name: "Linear", exact: true })).toHaveAttribute("aria-checked", "false");
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 32, spot: 255, wash: 255, lit: 8 });

    // Maximum intensity 100%: Square law at 50% gives 64.
    await maximum(curved, 100);
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 64, spot: 255, wash: 255, lit: 8 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "64");

    // The dimmer at 80% intensity: Square law gives 64%, which is 163.
    await intensityOf(page, DIMMER.model, 50, 80);
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 163, spot: 255, wash: 255, lit: 8 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "163");

    // Linear again: 80% gives 204.
    await useLayout(page, "Patch");
    await curve(curved, "Linear");
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 204, spot: 255, wash: 255, lit: 8 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(8);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "204");
    await expect(debug.locator(`[data-channel="1/${WASH}"]`)).toHaveAttribute("data-value", "255");

    // OPTIONS-FOLLOW: the desk loses its connection to the engine. The operator presses the cell 1/1, and the options show the Mover. When the connection is back, they have its home values and its limits.
    await useLayout(page, "Patch");
    cut = true;
    lose();
    await expect(status).toHaveText("disconnected");
    await moverCell.click();
    await expect(mover.getByText("Mover, 1/1", { exact: true })).toBeVisible();
    cut = false;
    await clock.advance(RETRY_MS);
    await expect(status).toHaveText("connected");
    await expect(mover.getByLabel("Home value of Pan", { exact: true })).toHaveValue("128");
    await expect(mover.getByLabel("Maximum pan", { exact: true })).toHaveValue("400");
    await cell.click();
    await expect(mover).toHaveCount(0);

    // A second press on Fixture options closes the options. The output does not change.
    const optionsButton = patch.getByRole("button", { name: "Fixture options", exact: true });
    await expect(optionsButton).toHaveAttribute("aria-pressed", "true");
    await optionsButton.click();
    await expect(optionsButton).toHaveAttribute("aria-pressed", "false");
    await expect(curved).toHaveCount(0);
    await afterEngine(() => curves(ENGINE)).toEqual({ first: 1, full: true, dimmer: 204, spot: 255, wash: 255, lit: 8 });
  } finally {
    udp.close();
  }
});

/** The debug mode of the output for OPTIONS-LIVE: each channel of universe 1 that is not 0. */
async function outputOf(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : []))) };
}

/** Waits for the first frame of the output at `engine`. Gives the frame: the base of the next change. */
async function frameOf(engine: string): Promise<Lit> {
  let frame: Lit = {};
  await afterEngine(async () => {
      const { first, full, lit } = await outputOf(engine);
      frame = lit;
      return { first, full };
    })
    .toEqual({ first: 1, full: true });
  return frame;
}

/** Waits until the output at `engine` differs from the frame `before` in the channels of `changed` and in no other channel, with the values of `changed`. Gives the new frame. */
async function frameChanged(engine: string, before: Lit, changed: Lit): Promise<Lit> {
  let frame = before;
  await afterEngine(async () => {
      const { first, full, lit } = await outputOf(engine);
      frame = lit;
      return { first, full, changed: changes(before, lit) };
    })
    .toEqual({ first: 1, full: true, changed });
  return frame;
}

/** The button of Cue stack `n` in Execute. */
function stackButton(page: Page, n: number) {
  return page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: new RegExp(`^Cue stack ${n}\\b`) });
}

/** Programmer: press Record. The desk stores the values as the next cue stack, and that cue stack runs. */
async function record(page: Page, n: number) {
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(stackButton(page, n)).toHaveAttribute("aria-pressed", "true");
}

/** Presses the button of Cue stack `n` in Execute: it stops a running cue stack, and it starts a stopped one. */
async function pressStack(page: Page, n: number, running: boolean) {
  await useLayout(page, "Show");
  await stackButton(page, n).click();
  await expect(stackButton(page, n)).toHaveAttribute("aria-pressed", String(running));
}

// OPTIONS-LIVE (owner, 2026-12-12): the operator records Cue stack 1 with the UV wash at 50% intensity (128 at 1/27) and Cue stack 2 with the Mover at full intensity
// (255 at 1/6 and 1/14). Both run. In the options of the UV wash the operator selects Square law: the desk does not refuse it, and the running Cue stack 1 sends
// the square of 50%, which is 64 at 1/27. A maximum intensity of 50% then gives 32. In the options of the Mover a maximum intensity of 50% gives 128 at 1/6 and 1/14,
// and the UV wash does not change. Linear at the UV wash gives 64 (50% of the maximum of 50%). The maximum of the Mover at 100% gives 255 again, and the maximum of
// the UV wash at 100% gives 128 again. A change of the options goes to the running cue stacks as a palette store does: no cue stack stops or restarts.
// The operator stops Cue stack 1, selects Square law (the desk does not refuse it either), and starts Cue stack 1: the UV wash sends 64 at 1/27, and the Mover stays at 255.
test("change the dimmer curve and the maximum intensity in the options of a fixture while its cue stack runs: the desk does not refuse it, and the output of the running cue stacks follows at once, as for a palette store", { tag: ["@OPTIONS-LIVE", "@FRAME-DELTA"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  const movers = (value: number): Lit => ({ "1/6": value, "1/14": value });
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    // Each check below compares the output with the frame before the action and lists only the channels that the action changes (FRAME-DELTA).
    let frame = await frameOf(ENGINE);

    // Programmer: the UV wash at 50% intensity. Record stores Cue stack 1, and it runs: 128 at 1/27. The output does not change at Record (M12).
    await full(page, "UV wash");
    await intensityOf(page, "UV wash", 100, 50);
    frame = await frameChanged(ENGINE, frame, { "1/27": 128 });
    await record(page, 1);
    frame = await frameChanged(ENGINE, frame, {});

    // Programmer: the Mover at full intensity. Record stores Cue stack 2, and it runs: 255 at 1/6 and 1/14. Cue stack 1 still runs.
    await full(page, "Mover");
    await record(page, 2);
    frame = await frameChanged(ENGINE, frame, movers(255));
    await useLayout(page, "Outputs");
    await expectShown(debug, { ...movers(255), "1/27": 128 });

    // Patch: in the options of the UV wash, Square law. 50% intensity gives 25%: 64 at 1/27. The desk shows no refusal, and the Mover stays at 255.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    const uvOptions = await optionsOf(page, 27, "UV wash");
    const curves = uvOptions.getByRole("radiogroup", { name: "Dimmer curve", exact: true });
    await curves.getByRole("radio", { name: "Square law", exact: true }).click();
    frame = await frameChanged(ENGINE, frame, { "1/27": 64 });
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await expect(curves.getByRole("radio", { name: "Square law", exact: true })).toHaveAttribute("aria-checked", "true");
    await useLayout(page, "Outputs");
    await expectShown(debug, { "1/27": 64 });

    // Maximum intensity 50%: 50% of the maximum of 50%, squared, gives 32 at 1/27.
    await useLayout(page, "Patch");
    await maximum(uvOptions, 50);
    frame = await frameChanged(ENGINE, frame, { "1/27": 32 });
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await useLayout(page, "Outputs");
    await expectShown(debug, { "1/27": 32 });

    // Patch: in the options of the Mover, the maximum intensity 50%. Full intensity gives 128 at 1/6 and 1/14. The UV wash does not change.
    await useLayout(page, "Patch");
    const moverOptions = await optionsOf(page, 1, "Mover");
    await maximum(moverOptions, 50);
    frame = await frameChanged(ENGINE, frame, movers(128));
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await useLayout(page, "Outputs");
    await expectShown(debug, movers(128));

    // Linear at the UV wash: 50% of the maximum of 50% gives 64 at 1/27.
    await useLayout(page, "Patch");
    const uvAgain = await optionsOf(page, 27, "UV wash");
    await uvAgain.getByRole("radiogroup", { name: "Dimmer curve", exact: true }).getByRole("radio", { name: "Linear", exact: true }).click();
    frame = await frameChanged(ENGINE, frame, { "1/27": 64 });
    await expect(patch.getByRole("alert")).toHaveCount(0);

    // The maximum intensity of the Mover at 100% gives 255 at 1/6 and 1/14. The maximum of the UV wash at 100% gives 128 at 1/27.
    await useLayout(page, "Patch");
    await maximum(await optionsOf(page, 1, "Mover"), 100);
    frame = await frameChanged(ENGINE, frame, movers(255));
    await useLayout(page, "Patch");
    await maximum(await optionsOf(page, 27, "UV wash"), 100);
    frame = await frameChanged(ENGINE, frame, { "1/27": 128 });
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await useLayout(page, "Outputs");
    await expectShown(debug, { ...movers(255), "1/27": 128 });

    // The changes did not stop a cue stack: both buttons in Execute are still pressed.
    await useLayout(page, "Show");
    await expect(stackButton(page, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(stackButton(page, 2)).toHaveAttribute("aria-pressed", "true");

    // Stop Cue stack 1: the UV wash goes dark, and the Mover stays at 255. Select Square law while it is stopped: the desk does not refuse it.
    await pressStack(page, 1, false);
    frame = await frameChanged(ENGINE, frame, { "1/27": 0 });
    await useLayout(page, "Patch");
    await (await optionsOf(page, 27, "UV wash")).getByRole("radiogroup", { name: "Dimmer curve", exact: true }).getByRole("radio", { name: "Square law", exact: true }).click();
    await expect(patch.getByRole("alert")).toHaveCount(0);
    frame = await frameChanged(ENGINE, frame, {});

    // Start Cue stack 1 again: the UV wash sends the square of 50%, 64 at 1/27. The Mover stays at 255.
    await pressStack(page, 1, true);
    await frameChanged(ENGINE, frame, { "1/27": 64 });
    await useLayout(page, "Outputs");
    await expectShown(debug, { "1/27": 64 });
    await useLayout(page, "Show");
    await expect(stackButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  } finally {
    udp.close();
  }
});

// INTENT-ONLY: each control of the options sends the one setting that the hand changed, and the engine keeps the others. The picture is late for the first 3 presses, so the
// window still shows the options from before them. With all 9 options, the Mover at full goes through the curve and the maximum of 50% to 128 at 1/6 and 1/14, and neither the Grand Master nor Blackout
// takes it. Pan is at its home value 128, and a pan and a tilt at the end of the travel go out as the maximum of 400° and of 100°: 189 at 1/1 and 134 at 1/3.
test("press each option of the Mover one time, the first 3 of them while the picture is late: the window sends one setting for each press, and the output has all of them", { tag: ["@INTENT-ONLY"] }, async ({ page, engine, network }) => {
  const { address } = await network.plug("Strip");
  const pictures = await latePictures(page, engine);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
  const options = await optionsOf(page, 1, "Mover");
  const { fixture } = (await query(engine)).patch.find(({ name }) => name === "Mover")!;
  const type = (label: string, value: number) => async () => {
    const field = options.getByLabel(label, { exact: true });
    await field.fill(String(value));
    await field.press("Enter");
  };
  const press = (name: string) => () => options.getByRole("button", { name, exact: true }).click();
  const uses: Array<[hand: () => Promise<void>, option: object]> = [
    [press("Exclude from Grand Master"), { ExcludeGrandMaster: true }],
    [press("Exclude from Blackout"), { ExcludeBlackout: true }],
    [() => options.getByRole("radiogroup", { name: "Dimmer curve", exact: true }).getByRole("radio", { name: "Square law", exact: true }).click(), { DimmerCurve: "SquareLaw" }],
    [type("Maximum intensity", 50), { MaximumIntensity: 50 }],
    [type("Minimum pan", 90), { MinimumPan: 90 }],
    [type("Maximum pan", 400), { MaximumPan: 400 }],
    [type("Minimum tilt", 10), { MinimumTilt: 10 }],
    [type("Maximum tilt", 100), { MaximumTilt: 100 }],
    [type("Home value of Pan", 128), { Home: { channel: 1, value: 128 } }],
  ];
  await recordCommands(page);
  const each = async (some: typeof uses) => {
    for (const [hand, option] of some) expect.soft(await sentBy(page, hand), `${Object.keys(option)[0]} is one setting`).toEqual([{ SetOption: { fixture, option } }]);
  };
  pictures.hold();
  await each(uses.slice(0, 3));
  pictures.show();
  await settled(page);
  for (const use of uses.slice(3)) {
    await each([use]);
    await settled(page);
  }
  await expect(options.getByRole("alert")).toHaveCount(0);

  /** Pan, Tilt and the 2 dimmers of the Mover. */
  const mover = async () => {
    const { first, bytes } = await sent(engine, OUTPUT);
    return [1, 3, SPOT, WASH].map((channel) => bytes[channel - first]);
  };
  await afterEngine(mover, "Pan is at its home value").toEqual([128, expect.any(Number), 0, 0]);
  const target = { Fixture: { fixture } };
  for (const value of [{ Intensity: 65535 }, { Position: { pan: 65535, tilt: 65535 } }]) expect(await send(engine, { SetProperty: { target, value } })).toEqual({ Grabbed: { grab: expect.anything() } });
  await afterEngine(mover, "the Mover at full and at the end of its travel").toEqual([189, 134, 128, 128]);
  expect(await send(engine, { SetMaster: { level: 0 } })).toBe("Accepted");
  expect(await send(engine, { Blackout: { on: true } })).toBe("Accepted");
  await afterEngine(mover, "the Grand Master at 0% and Blackout do not take the Mover").toEqual([189, 134, 128, 128]);
});
