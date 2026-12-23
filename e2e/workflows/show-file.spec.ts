import type { Page } from "@playwright/test";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { framePeriod, query, sent } from "../api";
import type { DdpDevice } from "../ddp";
import { expectShown } from "../delta";
import { expect, GARAGE, start, test as base } from "../engine";
import { barOf, useLayout } from "../layout";
import { afterEngine, afterFile, afterFrames, settled } from "../settled";

const garage: {
  patch: { mode: string; at: { universe: number; address: number } }[];
  modes: Record<string, { maker: string; model: string; mode: { name: string } }>;
} = JSON.parse(readFileSync(GARAGE, "utf8"));

/** The five fixtures of universe 1. Universes 2 to 5 each have one of the four RGBW strips, the LED Matrix lines. */
const FIXTURES = garage.patch.filter(({ at }) => at.universe === 1).map(({ mode, at }) => ({ ...garage.modes[mode], at }));

/** The fixture types of universe 1 come from QLC+. The four LED Matrix lines have no library file: the operator adds them as RGBW pixel panels (PANEL-RGBW). */
function garageLibrary(folder: string) {
  mkdirSync(folder, { recursive: true });
  for (const { maker, model } of FIXTURES) {
    const file = `${maker}-${model.replaceAll(" ", "-")}.qxf`;
    symlinkSync(resolve("fixtures/qlcplus", maker, file), join(folder, file));
  }
}

/** As in the app, the engine gets only its locator at each start. The UI and the step report use the same address again. */
const test = base.extend<{ desk: { address: string; restart: () => Promise<void> } }>({
  desk: async ({ program, adapters, network, clockMode, os2lName, show }, use, info) => {
    const locator = info.outputPath("show-location");
    const fixtures = info.outputPath("fixtures");
    garageLibrary(fixtures);
    writeFileSync(locator, `${show}\n`); // Only the first start names the garage show of this test.
    const launch = (listen?: string) => start(program, { locator }, adapters, network, clockMode, os2lName, { listen, fixtures });
    let running = await launch();
    await use({
      address: running.address,
      restart: async () => {
        await running.stop();
        running = await launch(running.address);
      },
    });
    await running.stop();
  },
  engine: async ({ desk }, use) => use(desk.address),
});

const showFile = (page: Page) => page.getByRole("region", { name: "Show file", exact: true });
const outputs = (page: Page) => page.getByTestId("outputs").getByRole("listitem");
const execute = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid");
const stack = (page: Page, id: number) => execute(page).getByRole("button", { name: new RegExp(`^Cue stack ${id}\\b`) });

/** The pixels of one LED Matrix line of the garage rig (Q58). */
const PIXELS = 80;

/** Patches the garage rig in an empty show, with no file from before: the five fixtures of universe 1 from the library, then the four LED Matrix lines with one press on Add pixel panel (PANEL-RGBW, PATCH-QUANTITY). */
async function patchGarage(page: Page) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch", exact: true });
  const list = patch.getByRole("listitem");
  await expect(list).toHaveCount(0);
  const universe = patch.getByLabel("Universe", { exact: true });
  const address = patch.getByLabel("Address", { exact: true });
  for (const { maker, model, mode, at } of FIXTURES) {
    await patch.getByLabel("Fixture type", { exact: true }).fill(model);
    await patch.getByRole("option", { name: `${maker} ${model}`, exact: true }).click();
    await patch.getByRole("radio", { name: mode.name }).click();
    await universe.fill(String(at.universe));
    await address.fill(String(at.address));
    await patch.getByRole("button", { name: "Add fixture", exact: true }).click();
    await expect(list).toContainText([`${maker} ${model}, ${mode.name}, ${at.universe}/${at.address}`]);
  }

  // Each strip fills more than half of a universe, so each one starts at address 1 of the next universe. The address moves to the next free place after them.
  await settled(page);
  const name = patch.getByLabel("Name", { exact: true });
  const quantity = patch.getByLabel("Quantity", { exact: true });
  await expect(name).toHaveValue("");
  await expect(quantity).toHaveValue("1");
  await name.fill("LED Matrix line");
  await quantity.fill("4");
  await universe.fill("2");
  await address.fill("1");
  await patch.getByLabel("Columns", { exact: true }).fill(String(PIXELS));
  await patch.getByLabel("Rows", { exact: true }).fill("1");
  const pixels = patch.getByRole("radiogroup", { name: "Pixels", exact: true });
  await expect(pixels.getByRole("radio", { name: "RGB", exact: true })).toHaveAttribute("aria-checked", "true");
  await pixels.getByRole("radio", { name: "RGBW", exact: true }).click();
  await patch.getByRole("button", { name: "Add pixel panel", exact: true }).click();
  await expect(list).toHaveCount(9);
  await expect(list).toContainText([1, 2, 3, 4].map((line) => `LED Matrix line ${line}, Generic RGBW pixel panel, ${PIXELS} columns, 1 rows, ${line + 1}/1`));
  await expect(universe).toHaveValue("6");
  await expect(address).toHaveValue("1");
}

/**
 * PANEL-RGBW: the LED Matrix line 2 in white. The desk gives the part that red, green and blue share to the white channel, so each of its 80 pixels sends 0, 0, 0, 255 in universe 3.
 * Universe 1, the other 3 strips and the rest of universe 3 do not change. Release gives the frame from before.
 */
async function whiteStrip(page: Page, log: string, device: DdpDevice) {
  /** The channels of each of the 5 universes in the last frame of the device. */
  const universes = () => {
    const channels = device.last()?.channels ?? [];
    return Array.from({ length: Math.ceil(channels.length / 512) }, (_, at) => channels.slice(at * 512, (at + 1) * 512));
  };
  await afterFrames(log, () => universes().map((channels) => channels.filter((value) => value > 0))).toEqual([[5], [], [], [], []]);
  const dark = universes();
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer", exact: true });
  const strip = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "LED Matrix line 2", exact: true });
  await strip.click();
  for (const colour of ["Red", "Green", "Blue"]) {
    const fader = programmer.getByRole("slider", { name: colour, exact: true });
    await fader.press("End");
    await expect(fader).toHaveAttribute("aria-valuenow", "100");
  }
  const white = Array.from({ length: 512 }, (_, at) => (at < PIXELS * 4 && at % 4 === 3 ? 255 : 0));
  await afterFrames(log, universes).toEqual(dark.map((channels, at) => (at === 2 ? white : channels)));
  await barOf(page).getByRole("button", { name: "Release", exact: true }).click();
  await afterFrames(log, universes).toEqual(dark);
}

async function addOutput(page: Page, address: string, universes = 1) {
  await useLayout(page, "Outputs");
  await expect(outputs(page)).toHaveCount(0);
  const add = page.getByRole("button", { name: "Add output" }).locator("..");
  await add.getByRole("radio", { name: "DDP", exact: true }).click();
  await add.getByLabel("IP address", { exact: true }).fill(address);
  await add.getByLabel("First universe", { exact: true }).fill("1");
  await add.getByLabel("Number of universes", { exact: true }).fill(String(universes));
  await add.getByRole("button", { name: "Add output" }).click();
}

/** The two shows use different DDP devices. Check the two dimmers of the Mover, its home value and the UV wash. */
async function levels(page: Page, engine: string, address: string, mover: number, uv: number) {
  await useLayout(page, "Outputs");
  const line = outputs(page);
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(`DDP to ${address}`);
  const button = line.getByRole("button", { name: "Debug" });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  const debug = line.locator('[data-testid^="debug-"]');
  await expectShown(debug, { "1/6": mover, "1/14": mover, "1/21": 5, "1/27": uv });
  const output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
  const { first, bytes } = await sent(engine, output);
  expect([first, bytes[5], bytes[13], bytes[20], bytes[26]]).toEqual([1, mover, mover, 5, uv]);
}

const contents = (file: string) => readFileSync(file, "utf8");

async function record(page: Page, file: string, fixture: string, percent: 50 | 100, id: number) {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer", exact: true });
  await programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true }).click();
  const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
  await intensity.press("End");
  for (let at = 100; at > percent; at -= 10) await intensity.press("PageDown");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(percent));
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(stack(page, id)).toHaveAttribute("aria-pressed", "true");
  await afterFile(file, () => contents(file)).toContain(`"Cue stack ${id}"`);
}

async function toggle(page: Page, id: number, on: boolean) {
  await useLayout(page, "Show");
  const button = stack(page, id);
  await expect(button).toHaveAttribute("aria-pressed", String(!on));
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(on));
}

async function choose(page: Page, action: "New" | "Open", file: string) {
  await useLayout(page, "Outputs");
  const view = showFile(page);
  const button = view.getByRole("button", { name: new RegExp(`^${action}…?$`) });
  await expect(button).toBeVisible();
  await button.click();
  const path = view.getByRole("textbox");
  await path.fill(file);
  await path.press("Enter");
  await expect(path).toHaveCount(0);
  await settled(page);
}

async function recent(page: Page, file: string) {
  await useLayout(page, "Outputs");
  const files = showFile(page).getByLabel("Recent files", { exact: true });
  await files.getByRole("button", { name: basename(file) }).click();
  await settled(page);
}

test("New keeps the previous show. Open and Recent files change the show. Each cue gives the same DMX output after the desk starts again", { tag: ["@SHOW-OPEN", "@SHOW-NEW", "@SHOW-RECENT", "@PATCH-RIG", "@PANEL-RGBW", "@PATCH-QUANTITY"] }, async ({ page, engine, desk, clock, network, frames, show }, info) => {
  const original = (await network.plug("Garage")).address;
  const partyDevice = await network.plug("Party");
  const party = partyDevice.address;
  const folder = info.outputPath("Weekend");
  mkdirSync(folder);
  const saturday = join(folder, "Saturday.bossylights");
  const restart = async () => {
    await desk.restart();
    await page.reload();
    await expect(page.getByTestId("status")).toHaveText("connected");
    await clock.advance(await framePeriod(engine));
  };

  // The garage show has a cue in play when the operator presses New.
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await addOutput(page, original);
  await levels(page, engine, original, 0, 0);
  await record(page, show, "Mover", 100, 1);
  await levels(page, engine, original, 255, 0);
  const beforeNew = contents(show);

  // New gives an empty file and an empty desk. Patch the garage rig with its 4 RGBW strips, set one strip to white and release it. Then record a different Cue stack 1.
  await choose(page, "New", saturday);
  await afterFile(saturday, () => JSON.parse(contents(saturday))).toMatchObject({ patch: [], looks: [], outputs: [] });
  expect(contents(show), "New keeps the garage show intact").toBe(beforeNew);
  await useLayout(page, "Show");
  await expect(execute(page).getByRole("button", { name: /^Cue stack / })).toHaveCount(0);
  await patchGarage(page);
  await addOutput(page, party, 5);
  await levels(page, engine, party, 0, 0);
  await whiteStrip(page, frames.log, partyDevice);
  await record(page, saturday, "Thunderwash 600 UV", 100, 1);
  await levels(page, engine, party, 0, 255);
  const beforeOpen = contents(saturday);
  const patched = (await query(engine)).patch;
  await restart();
  await afterEngine(async () => (await query(engine)).patch, "the show file keeps the 9 fixtures").toEqual(patched);
  await levels(page, engine, party, 0, 0);
  await toggle(page, 1, true);
  await levels(page, engine, party, 0, 255);
  expect(contents(show), "Edits to Saturday do not change the garage show").toBe(beforeNew);

  // Open replaces Saturday while its cue plays. No restart or page load. Record a second cue in the garage show.
  await choose(page, "Open", show);
  await levels(page, engine, original, 0, 0);
  await toggle(page, 1, true);
  await levels(page, engine, original, 255, 0);
  await toggle(page, 1, false);
  await levels(page, engine, original, 0, 0);
  await record(page, show, "UV wash", 50, 2);
  await levels(page, engine, original, 0, 128);
  const garageEdited = contents(show);
  await restart();
  await levels(page, engine, original, 0, 0);
  await toggle(page, 2, true);
  await levels(page, engine, original, 0, 128);
  expect(contents(saturday), "Edits to the open garage show do not change Saturday").toBe(beforeOpen);

  // The desk keeps Saturday in Recent files across starts. Its second cue must go to Saturday, not the garage show.
  await recent(page, saturday);
  await levels(page, engine, party, 0, 0);
  await toggle(page, 1, true);
  await levels(page, engine, party, 0, 255);
  await toggle(page, 1, false);
  await levels(page, engine, party, 0, 0);
  await record(page, saturday, "Hero Spot Wash 140 2in1 RGBW+W", 50, 2);
  await levels(page, engine, party, 128, 0);
  await restart();
  await levels(page, engine, party, 0, 0);
  await toggle(page, 2, true);
  await levels(page, engine, party, 128, 0);
  expect(contents(show), "The garage show stays intact after a change to a recent show").toBe(garageEdited);

  // Both files now have a Cue stack 2. Press each file in Recent files and play its cue alone.
  await recent(page, show);
  await levels(page, engine, original, 0, 0);
  await toggle(page, 2, true);
  await levels(page, engine, original, 0, 128);
  await recent(page, saturday);
  await levels(page, engine, party, 0, 0);
  await toggle(page, 2, true);
  await levels(page, engine, party, 128, 0);
});
