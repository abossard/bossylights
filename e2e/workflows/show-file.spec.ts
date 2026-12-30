import type { Locator, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { framePeriod, pictureWhere, query, request, send, sent } from "../api";
import { latePictures, refuseInOrder } from "../commands";
import { execute, expectPlace, faderTo, inOptions, playAgain, playing, record, recordCue2, showStagePage2, showTab, stack, toggle } from "../cue-stacks";
import type { DdpDevice } from "../ddp";
import { timeOf } from "../checks";
import { expectShown } from "../delta";
import { canvasOf3D, DRAWN_MS, drawnAs, pictureOf } from "../draws-3d";
import { expect, GARAGE, start, test as base } from "../engine";
import { attributesOf, barOf, channelOf, expectGreen, expectStill, LAYOUTS, pressUndo, programmerOf, selectFixture, setChannels, showAttribute, showFader, showLayout, showMasters, SMALL_WINDOW, toolsOf, useLayout } from "../layout";
import { afterEmitted, afterEngine, afterFile, afterFolder, afterFrames, afterRequests, settled, untilPage } from "../settled";
import { pressBlackout } from "../person";
import { giveOs2l, reports } from "../virtualdj";
import { plugWidget } from "../widget";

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

const PURPLE_HAT = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";

/** How the engine ends: by force, as after a crash, or with the presses of the operator, which wait for `ended`: it gives the exit code. */
type End = "force" | ((ended: Promise<unknown>) => Promise<void>);

/** As in the app, the engine gets only its locator and its folder of copies at each start. The UI and the step report use the same address again. */
const test = base.extend<{ desk: { address: string; restart: (end?: End, run?: string) => Promise<void> } }>({
  desk: async ({ program, adapters, network, clockMode, os2lName, show }, use, info) => {
    const locator = info.outputPath("show-location");
    const fixtures = info.outputPath("fixtures");
    garageLibrary(fixtures);
    writeFileSync(locator, `${show}\n`); // Only the first start names the garage show of this test.
    const launch = (listen?: string, run = program) => start(run, { locator }, adapters, network, clockMode, os2lName, { listen, fixtures, copies: info.outputPath("copies") });
    let running = await launch();
    await use({
      address: running.address,
      restart: async (end = "force", run) => {
        await (end === "force" ? running.stop() : end(running.ended));
        running = await launch(running.address, run);
      },
    });
    await running.stop();
  },
  engine: async ({ desk }, use) => use(desk.address),
});

const showFile = (page: Page) => page.getByRole("region", { name: "Show file", exact: true });
const outputs = (page: Page) => page.getByTestId("outputs").getByRole("listitem");

/** Presses Quit Bossylights one time, and gives the button of the second press. It says that changes are lost only when they are unsaved. */
async function askQuit(page: Page, unsaved: boolean) {
  await showFile(page).getByRole("button", { name: "Quit Bossylights", exact: true }).click();
  const confirm = showFile(page).getByRole("button", { name: /^Press again to quit: all outputs go dark/ });
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await (unsaved ? expect(confirm) : expect(confirm).not).toContainText("Unsaved changes are lost");
  return confirm;
}

/** The pixels of one LED Matrix line of the garage rig (Q58). */
const PIXELS = 80;

/** Patches the garage rig in an empty show, with no file from before: the five fixtures of universe 1 from the library, then the four LED Matrix lines with one press on Add pixel panel (PANEL-RGBW, PATCH-QUANTITY). */
async function patchGarage(page: Page) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch", exact: true });
  // A line of a fixture starts with its number. The list Not in the library has no such line.
  const list = patch.getByRole("listitem").filter({ hasText: /^\d+: / });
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
  const programmer = programmerOf(page);
  const strip = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "LED Matrix line 2", exact: true });
  await strip.click();
  await expect(strip).toHaveAttribute("aria-pressed", "true");
  for (const colour of ["Red", "Green", "Blue"]) {
    await showFader(programmer.page(), colour);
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
  const { universes: [[first]], bytes } = await sent(engine, output);
  expect([first, bytes[5], bytes[13], bytes[20], bytes[26]]).toEqual([1, mover, mover, 5, uv]);
}

const contents = (file: string) => readFileSync(file, "utf8");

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

/** The line at the bottom has the name and the state of the open show file in each layout, in red when changes are unsaved. The title of the window and Show file have the same name (SHOW-NAME). */
async function expectName(page: Page, name: string, state: "saved" | "changes are unsaved" = "saved") {
  const line = page.getByTestId("show-name");
  for (const layout of LAYOUTS) {
    await showLayout(page, layout);
    await expect(line).toHaveText(`${name}, ${state}`);
    await expect(line).toBeInViewport({ ratio: 1 });
    await expectGreen(line, false, `"${name}, ${state}" in ${layout}`, state !== "saved");
  }
  await expect(page).toHaveTitle(`${name} - Bossylights`);
  await useLayout(page, "Outputs");
  await expect(showFile(page).getByTestId("open-show")).toHaveText(name);
}

test("New keeps the previous show. Open and Recent files change the show. Each cue gives the same DMX output after the desk starts again. A press in a window that still shows the old show selects nothing in the new one", { tag: ["@SHOW-OPEN", "@SHOW-NEW", "@SHOW-RECENT", "@PATCH-RIG", "@PANEL-RGBW", "@PATCH-QUANTITY", "@DESK-STATUS", "@SHOW-NAME", "@DARK-QUIT", "@SMALL-REST", "@SELECT-OLD-SHOW", "@RECORD-RESULT-ALL"] }, async ({ page, context, engine, desk, clock, network, frames, show }, info) => {
  const garageDevice = await network.plug("Garage");
  const original = garageDevice.address;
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
  await expectName(page, "garage");
  await addOutput(page, original);
  await levels(page, engine, original, 0, 0);
  await record(page, show, "Mover", 100, 1);
  await levels(page, engine, original, 255, 0);
  const beforeNew = contents(show);

  // New gives an empty file and an empty desk. Patch the garage rig with its 4 RGBW strips, set one strip to white and release it. Then record a different Cue stack 1.
  await choose(page, "New", saturday);
  await afterFile(saturday, () => JSON.parse(contents(saturday))).toMatchObject({ patch: [], looks: [], outputs: [] });
  expect(contents(show), "New keeps the garage show intact").toBe(beforeNew);
  await expectName(page, "Saturday");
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
  expect(garageDevice.last()?.channels[5], "New sent no dark frame: the light of the show before stayed on").toBe(255);
  await afterEngine(async () => (await query(engine)).patch, "the show file keeps the 9 fixtures").toEqual(patched);
  await levels(page, engine, party, 0, 0);
  await toggle(page, 1, true);
  await levels(page, engine, party, 0, 255);
  expect(contents(show), "Edits to Saturday do not change the garage show").toBe(beforeNew);

  // Open replaces Saturday while its cue plays. No restart or page load. Record a second cue in the garage show.
  await choose(page, "Open", show);
  await expectName(page, "garage");
  await levels(page, engine, original, 0, 0);
  await toggle(page, 1, true);
  await levels(page, engine, original, 255, 0);
  await toggle(page, 1, false);
  await levels(page, engine, original, 0, 0);
  await record(page, show, "UV wash", 50, 2);
  await levels(page, engine, original, 0, 128);
  const garageEdited = contents(show);
  await restart();
  expect(partyDevice.last()?.channels[26], "Open sent no dark frame: the light of the show before stayed on").toBe(255);
  await levels(page, engine, original, 0, 0);
  await toggle(page, 2, true);
  await levels(page, engine, original, 0, 128);
  expect(contents(saturday), "Edits to the open garage show do not change Saturday").toBe(beforeOpen);

  // The Mover is selected and Position shows. The selection does not go to the first fixture of Saturday, and Intensity shows there.
  const fixtures = programmerOf(page).getByRole("group", { name: "Fixtures", exact: true });
  const attribute = attributesOf(page).and(page.getByRole("tab", { selected: true }));
  await useLayout(page, "Programmer");
  const mover = fixtures.getByRole("button", { name: "Mover", exact: true });
  await mover.click();
  await expect(mover).toHaveAttribute("aria-pressed", "true");
  await showAttribute(page, "Position");

  // The desk keeps Saturday in Recent files across starts. Its second cue must go to Saturday, not the garage show.
  await recent(page, saturday);
  await expectName(page, "Saturday");
  await useLayout(page, "Programmer");
  await expect(fixtures.getByRole("button", { name: "Hero Spot Wash 140 2in1 RGBW+W", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(fixtures.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(attribute).toHaveText("Intensity");
  await levels(page, engine, party, 0, 0);
  await toggle(page, 1, true);
  await levels(page, engine, party, 0, 255);
  await toggle(page, 1, false);
  await levels(page, engine, party, 0, 0);
  await record(page, saturday, "Hero Spot Wash 140 2in1 RGBW+W", 50, 2);
  await levels(page, engine, party, 128, 0);
  // RECORD-RESULT-ALL: the garage show has a Cue stack 2 too, and Record did not make it.
  const newStack = programmerOf(page).getByRole("group", { name: "New cue stack", exact: true });
  await useLayout(page, "Programmer");
  await expect(newStack, "Saturday has the new cue stack").toHaveCount(1);
  for (const [file, name] of [[show, "the garage show"], [saturday, "Saturday, opened again,"]]) {
    await recent(page, file);
    await useLayout(page, "Programmer");
    await expect(newStack, `${name} has no new cue stack`).toHaveCount(0);
  }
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

  // SELECT-OLD-SHOW: a second window shows Saturday, and its pictures are late. The first window opens the garage show, which also has fixture 1: the Mover, under another name.
  const old = await context.newPage();
  const pictures = await latePictures(old, engine);
  await old.goto(`/?engine=ws://${engine}/api`);
  await expect(old.getByTestId("status")).toHaveText("connected");
  await useLayout(old, "Programmer");
  const fixtureOne = (name: string) => programmerOf(old).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name, exact: true });
  await expect(fixtureOne("Hero Spot Wash 140 2in1 RGBW+W")).toHaveAttribute("aria-pressed", "false");
  const selection = async () => (await query(engine)).programmer.fixtures;
  const full = () => request(engine, { Program: { act: { Set: { Intensity: 65535 } } } });
  const dimmer = async () => (await sent(engine, 1)).bytes[5];
  pictures.hold();
  await recent(page, show);
  await levels(page, engine, original, 0, 0);
  await fixtureOne("Hero Spot Wash 140 2in1 RGBW+W").click();
  await afterRequests(selection, "a press in the window of the old show selects nothing").toEqual([]);
  await full();
  expect(await dimmer(), "a value from the Programmer changes no DMX value").toBe(0);
  pictures.show();
  await settled(old);
  // The new show brings the window to the layout Show.
  await useLayout(old, "Programmer");
  await selectFixture(fixtureOne("Mover"));
  expect(await selection(), "the same press selects fixture 1 of the show that the window now shows").toEqual([1]);
  await full();
  expect(await dimmer(), "the value goes to the Mover").toBe(255);
  await old.close();
  await recent(page, saturday);
  await levels(page, engine, party, 0, 0);

  // The engine cannot write the show file. Each layout says that changes are unsaved, and the cue plays as before. Then the engine can write it again, and the operator presses Retry save.
  const blocked = `${saturday}.saving`;
  mkdirSync(blocked);
  await useLayout(page, "Show");
  await toolsOf(page).getByRole("button", { name: "Store layout", exact: true }).click();
  await expectName(page, "Saturday", "changes are unsaved");
  await toggle(page, 2, true);
  await levels(page, engine, party, 128, 0);
  await askQuit(page, true);
  rmdirSync(blocked);
  await showFile(page).getByRole("button", { name: "Retry save", exact: true }).click();
  await expectName(page, "Saturday");
  await levels(page, engine, party, 128, 0);
});

/** The page tries to connect again after this time (`ui/src/engine.ts`). */
const RETRY_MS = 1000;
/** What the page says after a quit, in place of "Engine not connected". A log out, a restart and a shutdown give it too, so it does not name the operator. */
const QUIT = "Bossylights quit: all outputs are dark";
/** Cue 2 of Cue stack 1 with the Mover at 50%, and Slow blue with its fader at 50%. The Grand Master is at 80%. */
const [MOVER, BLUE] = [102, 102];
/** The beats for which the chase in beats runs after Play again, and the most that the first frame of a new cue is away from its beat: 2 frames. */
const CHASE_BEATS = 4;
const ON_BEAT_MS = 35;

test("Play again gives the DMX values from before a forced end, and the desk starts nothing without it. A start, Close, a change of show and a quit leave nothing to play again. A quit makes each device dark, and the page says that Bossylights quit and shows no old DMX value. The desk shows the same layout and page of Execute after a forced end. A chase in beats with Start Beat comes back on the beat", { tag: ["@STAY-LIVE", "@PLAY-AGAIN", "@PAGE-RETURN", "@DESK-STATUS", "@FAULT-LINE", "@TEMPO-LIVE", "@CHASE-BEATS", "@DARK-QUIT", "@SMALL-REST"] }, async ({ page, engine, desk, clock, clockMode, network, adapters, frames, show }) => {
  const strips = await network.plug("Garage");
  const device = strips.address;
  const folder = dirname(show);
  const status = page.getByTestId("status");
  const again = playAgain(page);
  const fault = page.getByTestId("fault-line");
  const master = barOf(page).getByRole("slider", { name: "Grand Master", exact: true });
  const blue = execute(page).getByRole("slider", { name: "Slow blue", exact: true });
  const cell = execute(page).getByRole("gridcell").filter({ has: page.getByRole("button", { name: /^Cue stack 1\b/ }) });

  /** The engine ends and starts again, with no press. `gone` is a device that gets no frame (`clock.advance`). The page stays open and connects again by itself. The fault line says `says`, until the page shows the picture of the next engine. */
  const restart = async (end?: End, gone?: string, says = "Engine not connected") => {
    // More frames than the next engine has at its start: a lower number on the page is the picture of the next engine.
    await clock.advance(RETRY_MS, gone);
    await settled(page);
    const last = Number(await status.getAttribute("data-frame"));
    await desk.restart(end);
    if (clockMode === "virtual") {
      await expect(status).toHaveText("disconnected");
      await expect(fault).toHaveText(says);
      await page.clock.runFor(RETRY_MS);
    }
    await untilPage(page, async () => Number(await status.getAttribute("data-frame")) < last);
    await settled(page);
    // With the real-time clock the next engine already says that it does not find `gone`.
    await expect(gone ? fault.filter({ hasText: says }) : fault).toHaveCount(0);
  };
  const expectLevels = (mover: number, uv: number) => levels(page, engine, device, mover, uv);
  const expectPlaying = async (names: string[]) => {
    await useLayout(page, "Show");
    await expect(playing(page)).toHaveCount(names.length);
    for (const name of names) await expect(playing(page).filter({ hasText: name })).toHaveCount(1);
  };
  /** What plays is in its file beside the show: a forced end after this keeps it. */
  const plays = (stacks: Array<{ look: number; level: number; cues: number[] }>, level: number) =>
    afterFile(`${show}.playing`, () => JSON.parse(contents(`${show}.playing`))).toEqual({ stacks, master: level });
  /**
   * The place of each control in the bar and in the line under it, without the 2 buttons of Play again: in the window of the test and in a small window.
   * While Play again shows, its 2 buttons are in the window in full, and it is as wide as its close button or wider.
   */
  const places = async () => {
    const now = page.viewportSize()!;
    const found: Record<string, string[]> = {};
    for (const size of [SMALL_WINDOW, now]) {
      await page.setViewportSize(size);
      const buttons = await toolsOf(page).getByRole("button", { name: /Play again/ }).all();
      for (const button of buttons) await expect(button, `${size.width} x ${size.height}`).toBeInViewport({ ratio: 1 });
      const [play, close] = await Promise.all(buttons.map(async (button) => (await button.boundingBox())!.width));
      if (close) expect(play, `the width of Play again at ${size.width} x ${size.height}`).toBeGreaterThanOrEqual(close);
      found[`${size.width} x ${size.height}`] = await barOf(page).or(toolsOf(page)).locator('button, [role="slider"]').evaluateAll((controls) =>
        controls
          .map((control) => ({ name: control.getAttribute("aria-label") ?? control.textContent, at: control.getBoundingClientRect() }))
          .filter(({ name }) => !name?.includes("Play again"))
          .map(({ name, at }) => `${name}: ${[at.left, at.top, at.right, at.bottom].map(Math.round).join(", ")}`),
      );
    }
    return found;
  };
  const nothingToPlay = async () => {
    await expect(again).toHaveCount(0);
    await afterFolder(folder, () => readdirSync(folder).filter((name) => name.endsWith(".playing"))).toEqual([]);
  };
  const pick = async (options: Locator, setting: string, value: string) => {
    const choice = options.getByRole("radiogroup", { name: setting, exact: true }).getByRole("radio", { name: value, exact: true });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-checked", "true");
  };

  // Cue stack 1 has 2 cues with Cue timing. Cue stack 2 has a fader and the name Slow blue. The show file holds the last change.
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(status).toHaveText("connected");
  await addOutput(page, device);
  await record(page, show, "Mover", 100, 1);
  await toggle(page, 1, false);
  await recordCue2(page, "Mover", 50, 1);
  await inOptions(page, 1, (options) => pick(options, "Timing", "Cue timing"));
  await record(page, show, "UV wash", 100, 2);
  await toggle(page, 2, false);
  await inOptions(page, 2, async (options) => {
    await pick(options, "Playback", "Fader");
    const name = options.getByLabel("Name", { exact: true });
    await name.fill("Slow blue");
    await name.press("Enter");
    await expect(blue).toHaveCount(1);
  });
  await afterFile(show, () => contents(show)).toContain('"Slow blue"');
  await expectLevels(0, 0);

  /** The order of the starts: Slow blue, then Cue stack 1. */
  const bothPlay = () => plays([{ look: 2, level: 128, cues: [] }, { look: 1, level: 255, cues: [2] }], 204);
  await test.step("Slow blue plays at 50%, then Cue stack 1 plays Cue 2, with the Grand Master at 80%", async () => {
    await useLayout(page, "Show");
    await faderTo(blue, 50);
    await toggle(page, 1, true);
    await cell.getByRole("button", { name: "Go", exact: true }).click();
    await expect(cell.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 2");
    await faderTo(master, 80);
    await expectLevels(MOVER, BLUE);
    await bothPlay();
  });

  const both = "Play again: Slow blue, Cue stack 1";
  await test.step("The engine ends by force 2 times with no press between: the output is at rest, and the names stay", async () => {
    for (const end of ["first", "second"]) {
      await restart();
      await expectLevels(0, 0);
      await expect(again, `after the ${end} end`).toHaveCount(1);
      await expect(again).toHaveText(both);
    }
    await expect(master).toHaveAttribute("aria-valuenow", "100");
    for (const layout of LAYOUTS) {
      await useLayout(page, layout);
      await expect(again).toHaveAccessibleName(both);
    }
    await expectPlaying([]);
  });

  await test.step("One press on Play again gives the values from before", async () => {
    await clock.now();
    const before = frames().length;
    // The operator presses two times. The button goes after the first press, and the second press takes no tool that is there then.
    const { x, y, width, height } = (await again.boundingBox())!;
    const middle = [x + width / 2, y + height / 2] as const;
    await page.mouse.click(...middle);
    await expect(again).toHaveCount(0);
    await page.mouse.click(...middle);
    await settled(page);
    for (const tool of ["Arrange", "Lock"]) await expect(toolsOf(page).getByRole("button", { name: tool, exact: true })).toHaveAttribute("aria-pressed", "false");
    await expectLevels(MOVER, BLUE);
    // Each light goes from rest to its value from before: no frame has Cue 1, or a value without the fader or the Grand Master.
    await clock.now();
    const sent = frames().slice(before).map(({ channels }) => ({ mover: channels[5], blue: channels[26] }));
    expect(sent.at(-1)).toEqual({ mover: MOVER, blue: BLUE });
    expect(sent.filter(({ mover, blue }) => ![0, MOVER].includes(mover) || ![0, BLUE].includes(blue))).toEqual([]);
    await expectPlaying(["Slow blue", "Cue stack 1"]);
    await expect(cell.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 2");
    await expect(blue).toHaveAttribute("aria-valuenow", "50");
    await expect(master).toHaveAttribute("aria-valuenow", "80");
    await bothPlay();
  });

  await test.step("The operator starts Slow blue in place of Play again: the button goes, and it does not come back", async () => {
    await restart();
    await expectLevels(0, 0);
    await expect(again).toHaveText(both);
    await useLayout(page, "Show");
    await faderTo(blue, 50);
    await expectLevels(0, 128);
    await expect(again).toHaveCount(0);
    await useLayout(page, "Show");
    await playing(page).getByRole("button", { name: "Stop", exact: true }).click();
    await expectLevels(0, 0);
    await nothingToPlay();
  });

  /** Cue stack 1 plays Cue 1 at full. */
  const playOne = async () => {
    await toggle(page, 1, true);
    await expectLevels(255, 0);
    await plays([{ look: 1, level: 255, cues: [1] }], 255);
  };
  const endOne = async () => {
    await playOne();
    await restart();
    await expectLevels(0, 0);
    await expect(again).toHaveText("Play again: Cue stack 1");
  };

  await test.step("Close Play again starts nothing, and the button does not come back. The button moves no other control", async () => {
    await expectLevels(0, 0);
    const before = await places();
    await endOne();
    expect(await places(), "each control stays in its place while Play again shows").toEqual(before);
    await page.getByRole("button", { name: "Close Play again", exact: true }).click();
    await expectLevels(0, 0);
    await nothingToPlay();
    expect(await places(), "each control stays in its place after Close Play again").toEqual(before);
    await restart();
    await expectLevels(0, 0);
    await nothingToPlay();
  });

  await test.step("New and Open leave nothing to play again in both shows", async () => {
    await endOne();
    await choose(page, "New", join(folder, "Second.bossylights"));
    await nothingToPlay();
    await choose(page, "Open", show);
    await expectLevels(0, 0);
    await nothingToPlay();
  });

  await test.step("The engine ends by force after New and Open: the desk still shows the layout Stage and Page 2 of Execute", async () => {
    await playOne();
    await showStagePage2(page);
    await afterFile(show, () => JSON.parse(contents(show)).pages).toBe(2);
    await restart();
    await expect(again).toHaveText("Play again: Cue stack 1");
    await expectPlace(page, "Stage", "Page 2");
    await showTab(page, "Page 1");
    await again.click();
    await expectLevels(255, 0);
    await toggle(page, 1, false);
  });

  // CHASE-BEATS: Play again starts a cue stack as a press on its button does. The operator presses it a quarter beat after a beat of the new engine. The first cue starts at once, and it is on the beat at the latest after 1.5 beats. From there on, each beat starts 1 new cue.
  await test.step("Cue stack 1 is a chase in beats with Start Beat: after a forced end and Play again between 2 beats, its new cues come on the beats", async () => {
    await inOptions(page, 1, async (options) => {
      await pick(options, "Timing", "Chase timing");
      await pick(options, "Time unit", "Beats");
      await pick(options, "Start", "Beat");
    });
    // The next engine opens the show file, so the forced end waits until the file has the last change.
    await afterFile(show, () => contents(show)).toMatch(/"start":\s*"Beat"/);
    await toggle(page, 1, true);
    await clock.advance(2 * RETRY_MS);
    await afterFile(`${show}.playing`, () => JSON.parse(contents(`${show}.playing`)).stacks.map(({ look }: { look: number }) => look)).toEqual([1]);
    await restart();
    await expect(again).toHaveText("Play again: Cue stack 1");

    await clock.advance(await framePeriod(engine));
    const now = await clock.now();
    const { beat, bpm } = (await query(engine)).state.clock;
    const beatMs = 60_000 / bpm;
    const next = now + (Math.ceil(beat) - beat) * beatMs;
    await clock.advance(Math.ceil(next + beatMs / 4 - now));
    const last = frames().length - 1;
    await again.click();
    await expect(again).toHaveCount(0);
    // The first new cue comes 0.5 to 1.5 beats after the press.
    await clock.advance(Math.ceil((CHASE_BEATS + 0.75) * beatMs));
    await clock.now();
    const rows = frames().slice(last);
    const [start, ...cues] = rows
      .filter(({ channels }, at) => at > 0 && channels[5] !== rows[at - 1].channels[5])
      .map((frame) => (timeOf(frame) - next) / beatMs);
    const beats = cues.slice(0, CHASE_BEATS);
    const first = Math.round(beats[0]);
    expect(Math.abs(first - start - 1) * beatMs, `the first new cue is on the beat 0.5 to 1.5 beats after the start at beat ${start}: ${beats}`).toBeLessThanOrEqual(beatMs / 2 + ON_BEAT_MS);
    expect(beats.map(Math.round), `each beat after Play again starts 1 new cue: ${beats}`).toEqual(Array.from({ length: CHASE_BEATS }, (_, n) => first + n));
    for (const at of beats) expect(Math.abs(at - Math.round(at)) * beatMs, `the new cue at beat ${at} is on its beat`).toBeLessThanOrEqual(ON_BEAT_MS);
  });

  /** Each time that the page tries to connect to the engine, after the step below. */
  const tries = new EventEmitter();
  let tried = 0;
  page.on("websocket", (socket) => socket.url() === `ws://${engine}/api` && tries.emit("try", (tried += 1)));
  // UI-FRAME: a refusal of Play again lies in the line under the bar and moves no control. It goes with the 2 buttons.
  await test.step("The engine refuses Play again, and then the connection ends before the answer: no control moves, and no old refusal shows while the desk is connected", async () => {
    let instead: "refuse" | "end" | undefined;
    // With the real-time clock the page falls behind when each picture takes the way through the test, so this way ends with this step.
    let through = true;
    await page.routeWebSocket(({ href }) => through && href === `ws://${engine}/api`, (client) => {
      const server = client.connectToServer();
      refuseInOrder(client, server, (request) => {
        const act = "PlayAgain" in Object(request) ? instead : undefined;
        if (!act) return;
        instead = undefined;
        if (act === "refuse") return "refuse";
        through = false;
        void server.close();
        void client.close();
        return "drop";
      });
    });
    await afterFile(`${show}.playing`, () => JSON.parse(contents(`${show}.playing`)).stacks.map(({ look }: { look: number }) => look)).toEqual([1]);
    await restart();
    await expect(again).toHaveText("Play again: Cue stack 1");
    const refusal = toolsOf(page).getByRole("alert");
    const size = page.viewportSize()!;
    await expectStill(
      page,
      async () => {
        instead = "refuse";
        await again.click();
        await expect(refusal).toHaveText("The engine's command queue is full.");
      },
      "the engine refuses Play again",
      [size, SMALL_WINDOW],
    );
    await page.setViewportSize(SMALL_WINDOW);
    await expect(refusal, "the refusal shows in a small window").toBeInViewport({ ratio: 0.99 });
    await page.setViewportSize(size);

    instead = "end";
    await again.click();
    await expect(status).toHaveText("disconnected");
    if (clockMode === "virtual") await page.clock.runFor(RETRY_MS);
    await expect(status).toHaveText("connected");
    await expect(again, "the engine did not get the press, so the desk offers Play again").toHaveCount(1);
    await expect(refusal, "no refusal of the press before the new connection").toHaveCount(0);
    await expectLevels(0, 0);
    await again.click();
    await expectPlaying(["Cue stack 1"]);
  });

  // DARK-QUIT: each device gets the rig at rest in Blackout as its last frame. The DMX USB Pro that does not answer gets no frame, and the engine still ends.
  await test.step("The operator quits with 2 presses: each device that is there goes dark, a DMX USB Pro that does not answer does not hold up the quit, and nothing is left to play again", async () => {
    await toggle(page, 1, false);
    await useLayout(page, "Show");
    await faderTo(blue, 100);
    await expectLevels(0, 255);
    const [silent, usb] = [await plugWidget(adapters, "EN000001", { answers: false }), await plugWidget(adapters, "EN000002")];
    const added = [silent, usb].map((_, at) => ({ output: at + 2, kind: { DmxUsbPro: { adapter: at + 1 } } }));
    for (const output of added) expect(await send(engine, { SetOutput: { ...output, universes: [1], rate: null } })).toBe("Accepted");
    await afterEmitted(silent.messages, "message", () => silent.count(3), "the desk opened the adapter that does not answer").toBeGreaterThan(0);
    await afterEmitted(usb.messages, "message", () => usb.count(3), "the desk opened the adapter that answers").toBeGreaterThan(0);
    /** The channels above 0 in the last frame of the DDP device and of the DMX USB Pro. */
    const lit = () => [strips.last()?.channels, usb.last(6)?.slice(1)].map((channels) => channels?.flatMap((value, at) => (value > 0 ? [`${at + 1}: ${value}`] : [])));
    const visualizer = page.getByRole("region", { name: "Visualizer", exact: true });
    const pictures = visualizer.locator("[data-fixture]");
    const canvas = canvasOf3D(visualizer);
    const frame = page.getByTestId("frame");
    /** How many points of the 3D picture have the light of the UV wash, which is white here: a fixture with no light is dark grey. */
    const uvOf = (picture: Awaited<ReturnType<typeof pictureOf>>) => picture.filter((colour) => Math.min(...colour.slice(0, 3)) > 150).length;
    const debug = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device}` });
    /** The dimmer of the UV wash in Channels: the value that the outputs send. */
    const dimmer = channelOf(page, 1).getByRole("slider");
    const [on, atRest] = [["21: 5", "27: 255"], ["21: 5"]].map((channels) => [channels, channels]);

    await restart(async (ended) => {
      await afterFrames(frames.log, lit).toEqual(on);
      await useLayout(page, "Show");
      await expect(pictures, "the Visualizer has the light of each fixture").not.toHaveCount(0);
      if (clockMode === "virtual") {
        await useLayout(page, "Stage");
        await expect(canvas).toBeVisible();
        await drawnAs(canvas, "the light of the UV wash", (picture) => uvOf(picture) > 0);
      }
      await showAttribute(page, "Channels");
      await selectFixture(programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "UV wash", exact: true }));
      await expect(dimmer).toHaveAttribute("aria-valuenow", "255");
      await useLayout(page, "Outputs");
      await expect(frame.locator("[data-channel]")).not.toHaveCount(0);
      await expect(debug.locator('[data-channel="1/27"]'), "Debug, which the checks before left on, has the light of the UV wash").toHaveAttribute("data-value", "255");
      const confirm = await askQuit(page, false);
      await clock.advance(await framePeriod(engine), silent.name);
      expect(lit(), "one press changes no light").toEqual(on);
      await confirm.click();
      expect(await ended, "the engine ends as after a normal quit").toBe(0);
      await afterFrames(frames.log, lit).toEqual(atRest);
      expect(silent.count(6), "an adapter that does not answer gets no frame").toBe(0);

      // The page knows that the engine ended because of the quit, also after a try to connect that finds no engine. It shows no light of the last frame.
      await expect(status).toHaveText("disconnected");
      await expect(fault).toHaveText(QUIT);
      if (clockMode === "virtual") {
        const before = tried;
        await page.clock.runFor(RETRY_MS);
        await afterEmitted(tries, "try", () => tried, "the page tries to connect again").toBeGreaterThan(before);
        await expect(status).toHaveText("disconnected");
        await expect(fault, "after a try with no engine").toHaveText(QUIT);
      }
      await expect(frame).toHaveText(QUIT);
      await expect(frame.locator("[data-channel]"), "the Frame view has no cell").toHaveCount(0);
      await expect(debug.locator("[data-channel]"), "Debug has no DMX value of the last frame").toHaveCount(0);
      await showAttribute(page, "Channels");
      await expect(dimmer, "Channels has no DMX value of the last frame").toHaveAttribute("aria-valuenow", "0");
      await useLayout(page, "Show");
      await expect(pictures, "the Visualizer has no light").toHaveCount(0);
      if (clockMode === "virtual") {
        await useLayout(page, "Stage");
        await expect(canvas).toBeVisible();
        await page.clock.runFor(DRAWN_MS);
        const dark = await pictureOf(canvas);
        expect(new Set(dark.map(String)).size, "the 3D picture shows the rig").toBeGreaterThan(1);
        expect(uvOf(dark), "the 3D picture has no light").toBe(0);
      }
    }, silent.name, QUIT);
    for (const { output } of added) expect(await send(engine, { RemoveOutput: { output } })).toBe("Accepted");
    await expectLevels(0, 0);
    await expect(fault).toHaveCount(0);
    await nothingToPlay();
    await expectPlaying([]);
  });
});

/** The contents of the copies in `history`, the folder of the copies of one show: the newest first. The name of a copy is its time. */
const copiesIn = (history: string) =>
  readdirSync(history)
    .filter((name) => name.endsWith(".copy"))
    .sort((a, b) => parseInt(b) - parseInt(a))
    .map((name) => contents(join(history, name)));

/** Presses the copy `copy` in Copies, names the new file `file` and presses Open copy. Gives the field with the name of the new file. */
async function openCopy(page: Page, copy: Locator, file: string) {
  await useLayout(page, "Outputs");
  await expect(copy).toBeVisible();
  const time = await copy.innerText();
  await copy.click();
  const path = showFile(page).getByRole("textbox", { name: `New file for the copy of ${time}`, exact: true });
  await openIn(page, path, file);
  return path;
}

/** Names the new file `file` in the open form and presses Open copy. */
async function openIn(page: Page, path: Locator, file: string) {
  await path.fill(file);
  await showFile(page).getByRole("button", { name: "Open copy", exact: true }).click();
}

/** Runs `then` while no new file can go into `folder`. A file in it can still go away, as on a full disk. */
async function withoutNewFiles(folder: string, then: () => Promise<void>) {
  execFileSync("chmod", ["+a", "everyone deny add_file", folder]);
  try {
    await then();
  } finally {
    execFileSync("chmod", ["-N", folder]);
  }
}

/** Writes the program `file`: the engine `program` with a log that has no reader, as after its terminal closed. Each write to the log fails. */
function withoutLog(program: string, file: string) {
  writeFileSync(file, `#!/bin/bash\nexec "${resolve(program)}" "$@" 2> >(exec true)\n`, { mode: 0o755 });
  return file;
}

/** The fixtures of the old show that the library of today has with other data. The names of the 2 others have a degree sign, and an "&" that their file has as "&amp;". */
const CHANGED = [
  { type: { maker: "Laserworld", model: "DS-1000RGB", mode: "Professional" }, file: "Laserworld/Laserworld-DS-1000RGB.qxf", address: 100 },
  { type: { maker: "Eurolite", model: "LED Bar 2 RGBA 252/10 40° Indoor", mode: "4 channel" }, file: "Eurolite/Eurolite-LED-Bar-2-RGBA-252_10_40__Indoor.qxf", address: 130 },
  { type: { maker: "Shehds", model: "GalaxyJet LED Beam 300W Beam&Spot&Wash 3in1", mode: "16 channel" }, file: "Shehds/Shehds-GalaxyJet-LED-Beam-300W-Beam&Spot&Wash-3in1.qxf", address: 140 },
];

/** Puts the files of `CHANGED` into the library `folder`. */
const addChanged = (folder: string) => CHANGED.forEach(({ file }) => symlinkSync(resolve("fixtures/qlcplus", file), join(folder, basename(file))));

// OLD-PATCH: the show file keeps the data of each fixture. A show of an older desk does not say that the channels of the Laserworld DS-1000RGB turn a laser on, so a brightness moved its laser and Blackout did not turn it off.
// The first library here does not have this fixture: the show opens with its saved data, as in the older desk. The operator records the brightness of the laser and of the Mover, and the channel value 60 on channel 2 of the laser.
// With the library of today, the same cue stack moves no laser, and Blackout turns off each channel of it. The channel value and the maximum intensity stay, and the Mover gives the same light.
// The home value 9 of channel 9 goes, because this channel did not turn a laser on before: channel 9 is at its dark value 0 (REPAIR-COLOUR).
// It is the same for each way to open a show: the start of the desk, Open and a copy. To open a show writes nothing. After the next edit the file has the data of today, and the rows of the operator are equal.
test("A show of an older desk opens with the fixture data of the library of today: a brightness in a cue moves no laser, Blackout turns it off, and the values of the operator stay", { tag: ["@OLD-PATCH"] }, async ({ page, engine, desk, network, openShow }, info) => {
  const OUTPUT = 12;
  const address = (await network.plug("Garage")).address;
  const accepted = async (...commands: Parameters<typeof send>[1][]) => {
    for (const command of commands) expect(JSON.stringify(await send(engine, command)), JSON.stringify(command)).not.toMatch(/Refused|Invalid|Malformed|Failed/);
  };

  // The file of the older desk: the data of today with no "dimming" for the laser, and with another name for the first channel of the 2 other fixtures.
  const today = info.outputPath("today");
  garageLibrary(today);
  addChanged(today);
  const drawn = info.outputPath("Drawn.bossylights");
  copyFileSync(GARAGE, drawn);
  const other = await openShow(drawn, { fixtures: today });
  const numbers: number[] = [];
  for (const { type, address } of CHANGED) {
    const reply = await send(other, { Patch: { name: type.model, ...type, at: { universe: 1, address } } });
    if (typeof reply === "string" || !("Patched" in reply)) throw new Error(`${type.model}: ${JSON.stringify(reply)}`);
    numbers.push(reply.Patched.fixture);
  }
  await afterFile(drawn, () => contents(drawn)).toContain(`"${CHANGED[2].type.model}"`);
  const modes: Record<string, { model: string; mode: { channels: { name: string; declared?: { dimming?: string } }[] } }> = JSON.parse(contents(drawn)).modes;
  const before = JSON.parse(contents(drawn));
  for (const { model, mode } of Object.values(before.modes as typeof modes)) {
    if (model === CHANGED[0].type.model) for (const { declared } of mode.channels) delete declared?.dimming;
    else if (CHANGED.some(({ type }) => type.model === model)) mode.channels[0].name = "Name of before";
  }
  expect(before.modes, "the data of the show is not that of today").not.toEqual(modes);
  const old = info.outputPath("Old.bossylights");
  writeFileSync(old, JSON.stringify(before));

  const target = { Fixture: { fixture: numbers[0] } };
  const mover = { Fixture: { fixture: 1 } };
  /** Channel 1, 2 and 9 of the laser, and the 2 dimmers of the Mover. */
  const values = async () => {
    const { bytes } = await sent(engine, OUTPUT);
    return { laser: [bytes[99], bytes[100], bytes[107]], mover: [bytes[5], bytes[13]] };
  };
  const button = page.getByRole("button", { name: /^Blackout/ });
  /** The cue stack gives `on` for the laser, and Blackout `off`. Then the cue stack is off. */
  const plays = async (on: number[], off: number[]) => {
    await toggle(page, 1, true);
    await afterEngine(values).toEqual({ laser: on, mover: [255, 255] });
    await button.click();
    await expect(button).toHaveAccessibleName("Blackout on");
    await afterEngine(values, "Blackout").toEqual({ laser: off, mover: [0, 0] });
    await button.click();
    await expect(button).toHaveAccessibleName("Blackout");
    await afterEngine(values).toEqual({ laser: on, mover: [255, 255] });
    await toggle(page, 1, false);
  };

  // As in the older desk: the brightness moves the laser, and Blackout leaves 2 of its channels.
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await choose(page, "Open", old);
  await accepted(
    { SetOutput: { output: OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes: [1], rate: null } },
    { SetOption: { fixtures: [numbers[0]], option: { MaximumIntensity: 80 } } },
    { SetOption: { fixtures: [numbers[0]], option: { Home: { channel: 9, value: 9 } } } },
    { SetGroup: { name: "Both", members: [target, mover] } },
    { SetIntensity: { target, intensity: 65535 } },
    { SetIntensity: { target: mover, intensity: 65535 } },
    { SetChannels: { target, channels: [[2, 2]], value: 60 } },
    "Record",
    { AddFx: { stack: 1, cue: 1, group: "Both" } },
    "ReleaseAll",
    { Place: { members: [target, mover], act: { To: { axis: "X", mm: 1500 } } } },
    { EditRoom: { Haze: 60 } },
  );
  const { room } = await query(engine);
  await plays([204, 60, 9], [0, 60, 9]);
  await pictureWhere(engine, ({ show }) => show === "Kept");
  const saved = contents(old);
  const second = info.outputPath("Second.bossylights");
  writeFileSync(second, saved);

  // The desk starts with the library of today.
  addChanged(info.outputPath("fixtures"));
  await desk.restart();
  await page.reload();
  await expect(page.getByTestId("status")).toHaveText("connected");
  await plays([0, 60, 0], [0, 0, 0]);
  expect((await query(engine)).room, "each fixture keeps its place after the start").toEqual(room);
  expect(contents(old), "to open and play the show writes nothing").toBe(saved);

  // The next edit writes the data of today. What the operator set is equal, without the home value of the laser.
  await accepted({ SetColourPalette: { name: "Red", red: 65535, green: 0, blue: 0 } });
  await afterFile(old, () => contents(old)).toContain('"colour_palettes"');
  const rows = (text: string) => {
    const { patch, groups, looks, execute, outputs, room, places } = JSON.parse(text);
    return { patch, groups, looks, execute, outputs, room, places };
  };
  expect(JSON.parse(contents(old)).modes, "the file has the data of today").toEqual(modes);
  const kept = rows(saved);
  const { options } = kept.patch.find(({ fixture }: { fixture: number }) => fixture === numbers[0]);
  expect(options.home).toEqual([{ channel: 9, value: 9 }]);
  options.home = [];
  expect(rows(contents(old)), "the rows of the operator stay").toEqual(kept);

  // Open, with the same old show in another file.
  await choose(page, "Open", second);
  await plays([0, 60, 0], [0, 0, 0]);
  expect((await query(engine)).room, "each fixture keeps its place after Open").toEqual(room);
  expect(contents(second), "Open writes nothing").toBe(saved);

  // A copy with the old data, in a new file.
  const third = info.outputPath("Third.bossylights");
  const copies = showFile(page).getByRole("group", { name: "Copies", exact: true }).getByRole("button");
  await useLayout(page, "Outputs");
  await expect(copies).toHaveCount(1);
  await expect(await openCopy(page, copies.first(), third)).toHaveCount(0);
  await settled(page);
  await plays([0, 60, 0], [0, 0, 0]);
  expect((await query(engine)).room, "each fixture keeps its place after a copy").toEqual(room);
  expect(contents(third), "the new file has the state of the copy").toBe(saved);
});

// REPAIR-COLOUR: channel 16 of the GLP YPOC 575 is its laser: 0 is off, and 240 to 255 is on. The show of an older desk has a dimmer there. Its home value was that of a dimmer, so a cue at 0% turned the channel off.
// With the data of today no laser comes on, at the start, after the next edit and after Open, and the engine log names the cue. A home value that the operator gave to the laser stays, because the role of the channel did not change.
for (const { was, home, old, now } of [
  { was: "a dimmer with the home value 255", home: 255, old: { rest: 255, cue: 0 }, now: { rest: 0, cue: 0 } },
  { was: "a dimmer with no home value", home: undefined, old: { rest: 0, cue: 0 }, now: { rest: 0, cue: 0 } },
  { was: "a laser with the home value 255", home: 255, old: { rest: 255, cue: 255 }, now: { rest: 255, cue: 255 } },
]) {
  const LASER = 16;
  const YPOC = { maker: "GLP", model: "YPOC 575", mode: "Mode 1" };
  test(`Open a show in which the laser channel was ${was}: a cue at 0% turns no laser on that was off`, { tag: ["@REPAIR-COLOUR"] }, async ({ page, engine, desk, network, openShow }, info) => {
    const OUTPUT = 12;
    const addType = (folder: string) => symlinkSync(resolve("fixtures/qlcplus/GLP/GLP-YPOC575.qxf"), join(folder, "GLP-YPOC575.qxf"));
    const today = info.outputPath("today");
    garageLibrary(today);
    addType(today);
    const drawn = info.outputPath("Drawn.bossylights");
    copyFileSync(GARAGE, drawn);
    const other = await openShow(drawn, { fixtures: today });
    const patched = await send(other, { Patch: { name: "YPOC", ...YPOC, at: { universe: 1, address: 200 } } });
    if (typeof patched === "string" || !("Patched" in patched)) throw new Error(JSON.stringify(patched));
    const { fixture } = patched.Patched;
    if (home !== undefined) expect(await send(other, { SetOption: { fixtures: [fixture], option: { Home: { channel: LASER, value: home } } } })).toBe("Accepted");
    expect(await send(other, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 0 } })).not.toHaveProperty("Refused");
    expect(await send(other, "Record")).toHaveProperty("Started");
    await afterFile(drawn, () => contents(drawn)).toContain('"Cue stack 1"');

    const file = JSON.parse(contents(drawn));
    const saved = Object.values<{ model: string; mode: { channels: object[] } }>(file.modes).find(({ model }) => model === YPOC.model)!;
    if (was.startsWith("a dimmer")) saved.mode.channels[LASER - 1] = { name: "Lamp", declared: { preset: "IntensityDimmer" }, byte: "Coarse", default: null, direction: null, ranges: [] };
    else saved.mode.channels[0] = { ...saved.mode.channels[0], name: "Name of before" };
    const [first, second] = ["First", "Second"].map((name) => info.outputPath(`${name}.bossylights`));
    for (const show of [first, second]) writeFileSync(show, JSON.stringify(file));

    /** The DMX value of the laser channel, after the page has the answer to each press. */
    const laser = async () => {
      await settled(page);
      return (await sent(engine, OUTPUT)).bytes[200 + LASER - 2];
    };
    /** The laser channel at rest, in the cue at 0% and in Blackout, which turns it off. */
    const plays = async (to: typeof now, when: string) => {
      const rest = await laser();
      await toggle(page, 1, true);
      const cue = await laser();
      await pressBlackout(page, true);
      const blackout = await laser();
      await pressBlackout(page, false);
      await toggle(page, 1, false);
      expect.soft({ rest, cue, blackout }, when).toEqual({ ...to, blackout: 0 });
    };
    const restart = async () => {
      await desk.restart();
      await page.reload();
      await expect(page.getByTestId("status")).toHaveText("connected");
    };

    // This library does not have the fixture, so the show opens with its saved data, as in the older desk.
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await choose(page, "Open", first);
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: (await network.plug("Garage")).address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
    await afterFile(first, () => contents(first)).toContain('"Ddp"');
    writeFileSync(second, contents(first));
    await plays(old, "the saved data");

    addType(info.outputPath("fixtures"));
    await restart();
    await plays(now, "the start with the library of today");
    // The next edit writes the data of today, and the desk starts from this file.
    expect(await send(engine, { SetColourPalette: { name: "Red", red: 65535, green: 0, blue: 0 } })).toBe("Accepted");
    await afterFile(first, () => contents(first)).toContain('"colour_palettes"');
    await restart();
    await plays(now, "the start after an edit");
    const log = info.outputPath("engine.log");
    await openShow(second, { fixtures: today, log });
    const named = contents(log).split("\n").filter((line) => line.includes("YPOC") && line.includes("Cue stack 1") && line.includes("Cue 1"));
    expect.soft(named.length, `the engine log names the cue and the fixture: ${contents(log)}`).toBe(old.rest === now.rest ? 0 : 1);
    await choose(page, "Open", second);
    await plays(now, "Open");
  });
}

// REPAIR-COLOUR: channel 1 of these 2 lasers selects who has the control: Auto at 0, and DMX from 240 on. Channel 3 is the colour, and it is dark from 0 to 24.
// So the desk keeps channel 1 on DMX when it makes the laser dark: at 0 the laser goes to its automatic program, and nobody knows that the colour still counts there.
for (const { file, ...type } of [
  { maker: "Stairville", model: "DJ Lase 150-RGY MkII", mode: "DMX", file: "Stairville/Stairville-DJ-Lase-150-RGY-MkII.qxf" },
  { maker: "Kam", model: "iLink - All Colour Models", mode: "Multi-colour - red, blue, purple (RBP)", file: "Kam/Kam-iLink-All-Colour-Models.qxf" },
])
  test(`The ${type.maker} ${type.model} stays on DMX and dark at rest, in Blackout, with the Grand Master at 0% and after Quit`, { tag: ["@REPAIR-COLOUR"] }, async ({ page, engine, desk, network, frames, clock }, info) => {
    symlinkSync(resolve("fixtures/qlcplus", file), join(info.outputPath("fixtures"), basename(file)));
    await desk.restart();
    const device = await network.plug("Garage");
    expect(await send(engine, { SetOutput: { output: 1, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
    expect(await send(engine, { Patch: { name: "Laser", ...type, at: { universe: 1, address: 200 } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const [DARK, RED] = [{ mode: 240, colour: 0 }, { mode: 240, colour: 60 }];
    const of = (bytes: ArrayLike<number>) => ({ mode: bytes[199], colour: bytes[201] });
    const laser = async () => of((await sent(engine, 1)).bytes);
    const expectLaser = async (why: string, to: typeof DARK) => {
      await clock.advance(2 * (await framePeriod(engine)));
      expect.soft(await laser(), why).toEqual(to);
    };
    await expectLaser("at rest", DARK);

    await useLayout(page, "Programmer");
    await selectFixture(programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Laser", exact: true }));
    await setChannels(page, "1", 240);
    await setChannels(page, "3", 60);
    await expectLaser("the operator turns the laser on", RED);
    await pressBlackout(page, true);
    await expectLaser("Blackout", DARK);
    await pressBlackout(page, false);
    await expectLaser("Blackout is off again", RED);
    const master = barOf(page).getByRole("slider", { name: "Grand Master", exact: true });
    await master.press("Home");
    await expect(master).toHaveAttribute("aria-valuenow", "0");
    await expectLaser("the Grand Master at 0%", DARK);
    await master.press("End");
    await expect(master).toHaveAttribute("aria-valuenow", "100");
    await expectLaser("the Grand Master at 100%", RED);
    await desk.restart(async (ended) => {
      await useLayout(page, "Outputs");
      await (await askQuit(page, false)).click();
      expect(await ended, "the engine ends as after a normal quit").toBe(0);
      await afterFrames(frames.log, () => device.last()!.channels[201], "the last frame is dark").toBe(DARK.colour);
      expect.soft(of(device.last()!.channels), "after Quit").toEqual(DARK);
    });
  });

test("The desk keeps the last 10 saved states of a show. The operator removes Cue stack 1 by mistake, opens the oldest copy in a new file and plays it. The show and its copies stay, and a damaged show still shows its copies", { tag: ["@SHOW-COPIES", "@VDJ-DECKS", "@UNDO", "@DARK-QUIT"] }, async ({ page, engine, desk, clock, clockMode, network, program, show }, info) => {
  const original = (await network.plug("Garage")).address;
  const root = info.outputPath("copies");
  const history = join(root, show);
  const locator = info.outputPath("show-location");
  const copies = showFile(page).getByRole("group", { name: "Copies", exact: true }).getByRole("button");
  const line = page.getByTestId("show-name");
  /** The window says "saving…" until 1 second after the last save, on the clock of the page. */
  const expectSaved = (name: string) =>
    expect.poll(async () => {
      if (clockMode === "virtual") await page.clock.runFor(1000);
      return line.textContent();
    }).toBe(`${name}, saved`);
  const alert = showFile(page).getByRole("alert");
  const songs = page.getByRole("region", { name: "Song list", exact: true }).getByRole("listitem");

  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // `text` is the last saved state of the show file, and `kept` has each state that has a copy, the newest first. The desk keeps the state that it opened.
  let text = contents(show);
  let kept = [text];
  const keeps = (of = history, expected = kept) => afterFolder(info.outputPath(), () => copiesIn(of)).toEqual(expected);
  const saved = async () => {
    await afterFile(show, () => contents(show)).not.toBe(text);
    text = contents(show);
  };
  const edited = async () => {
    await saved();
    kept = [text, ...kept.filter((state) => state !== text)].slice(0, 10);
    await keeps();
  };
  /** Gives Cue stack 1 the name of each take in turn, in its options, and runs `then` after each name. */
  const takes = (numbers: number[], then: () => Promise<void>) =>
    inOptions(page, 1, async () => {
      const name = page.getByRole("region", { name: /^Options of Cue stack 1\b/ }).getByLabel("Name", { exact: true });
      for (const number of numbers) {
        await name.fill(`Cue stack 1 Take ${number}`);
        await name.press("Enter");
        await then();
      }
    });
  await keeps();

  // Each change makes a copy of the saved state: the desk has the last 10. A state that comes back moves to the top. A retry with no change makes no copy.
  await addOutput(page, original);
  await edited();
  const added = await fetch(`http://${engine}/test/add-folder`, { method: "POST", body: resolve(".music", PURPLE_HAT) });
  expect(added.ok, `the debug route /test/add-folder answered ${added.status}`).toBe(true);
  await edited();
  expect(await send(engine, { SetAudioInput: { input: "BlackHole 2ch" } })).toBe("Accepted");
  await edited();
  const mover = (await query(engine)).patch.find(({ name }) => name === "Mover")!.fixture;
  expect(await send(engine, { SetGroup: { name: "Stage", members: [{ Fixture: { fixture: mover } }] } })).toBe("Accepted");
  await edited();
  expect(await send(engine, { AddGroupMaster: { group: "Stage" } })).toBe("Accepted");
  await edited();
  await record(page, show, "Mover", 100, 1);
  await edited();
  // Each Drop of a song plays Cue stack 1 (SONG-SHOW): that is an edit too.
  expect(await send(engine, { PutPhaseStack: { cell: { Show: { label: "Drop", hit: false } }, stack: 1, alone: true } })).toBe("Accepted");
  await edited();
  await takes([1, 2, 3, 4, 5, 6, 7, 8, 7], edited);
  expect(kept, "the desk has 16 saved states and keeps 10").toHaveLength(10);
  expect(kept[0], "the name from before is the newest state, and it has one copy").toContain(`"Cue stack 1 Take 7"`);
  expect(await request(engine, "RetrySave")).toBe("Accepted");
  await keeps();

  // The desk cannot write a copy: it saves the show, says so, and the copies from before stay. The next save makes a copy again.
  const noCopy = showFile(page).getByText("Could not write a copy of the show. The show file is not affected.", { exact: true });
  await withoutNewFiles(history, async () => {
    await takes([9], saved);
    expect(await send(engine, { SetAudioInput: { input: null } })).toBe("Accepted");
    await saved();
    await useLayout(page, "Outputs");
    await expect(noCopy).toBeInViewport({ ratio: 1 });
    await expectSaved("garage");
    await keeps();
    // Then the save of the show file fails too: the desk does not say that the show file is saved.
    mkdirSync(`${show}.saving`);
    await takes([10], () => expect(line).toHaveText("garage, changes are unsaved"));
    await useLayout(page, "Outputs");
    await expect(showFile(page)).not.toContainText("The show file is not affected.");
    await keeps();
    rmdirSync(`${show}.saving`);
  });
  expect(await request(engine, "RetrySave")).toBe("Accepted");
  await edited();
  await useLayout(page, "Outputs");
  await expect(noCopy).toHaveCount(0);

  // The operator removes Cue stack 1 by mistake.
  await levels(page, engine, original, 255, 0);
  await useLayout(page, "Show");
  await page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Remove", exact: true }).click();
  await stack(page, 1).click();
  await expect(stack(page, 1)).toHaveCount(0);
  await edited();
  await levels(page, engine, original, 0, 0);
  await expect(copies).toHaveCount(10);

  // A move of a group master is no edit: the show file keeps the level, and the copies stay, also after a retry.
  await showMasters(page);
  await faderTo(page.getByRole("region", { name: "Masters", exact: true }).getByRole("slider", { name: "Group master of Stage", exact: true }), 60);
  await afterFile(show, () => JSON.parse(contents(show)).group_masters).toEqual([{ group: "Stage", level: 153 }]);
  // Undo takes back the view Masters in Show, so the next Undo takes back the press on Remove.
  await pressUndo(page);
  text = contents(show);
  expect(await request(engine, "RetrySave")).toBe("Accepted");
  await keeps();

  // VDJ-DECKS: a deck of VirtualDJ gives the song of the show its grid. That is no edit too: the show file keeps the grid, and the copies stay.
  // Then the deck loads a file that is not in the Song list, so it gives the song of an opened copy no grid.
  const deckLoads = async (path: string) => {
    const frame = Math.ceil(await framePeriod(engine));
    await giveOs2l(engine, reports({ "deck 1 get_filepath": path, "deck 1 loaded": "on", "deck 1 get_firstbeat": 8, "deck 1 get_bpm": 125, "deck 1 get_pitch_value": 100 }), (await clock.now()) + frame);
    await clock.advance(2 * frame);
  };
  await deckLoads(resolve(".music", PURPLE_HAT));
  await afterFile(show, () => JSON.parse(contents(show)).songs[0].grids?.virtualdj).toEqual({ bar_1_ms: 8, period_ms: 480 });
  text = contents(show);
  await deckLoads("/Music/video.mp4");
  await showLayout(page, "Song");
  await expect(page.getByRole("region", { name: "Song list", exact: true }).getByText("Not in the Song list", { exact: true })).toBeVisible();
  expect(await request(engine, "RetrySave")).toBe("Accepted");
  await keeps();

  // UNDO: the level of the master and the grid of the deck are no change for Undo. It takes back the last edit, Remove of Cue stack 1, and both stay. The state after it has a copy.
  await pressUndo(page);
  await edited();
  expect(JSON.parse(text)).toMatchObject({ group_masters: [{ group: "Stage", level: 153 }], songs: [{ grids: { virtualdj: { bar_1_ms: 8, period_ms: 480 } } }] });
  expect(text, "Undo gave Cue stack 1 back").toContain(`"Cue stack 1 Take 10"`);
  const oldest = kept[9];
  expect(oldest, "the oldest copy is from the second name").toContain(`"Cue stack 1 Take 2"`);

  // A copy opens only in a new file. A refusal, also when the desk cannot keep the new file as its show, changes no file.
  const before = contents(locator);
  const recovered = join(info.outputPath("Recovered"), "garage.bossylights");
  mkdirSync(dirname(recovered));
  const path = await openCopy(page, copies.last(), show);
  await expect(alert).toHaveText("A file already exists there. Choose a new name.");
  mkdirSync(`${locator}.saving`);
  await openIn(page, path, recovered);
  await expect(alert).toHaveText("Could not write the show. Choose a writable folder or check the disk space.");
  rmdirSync(`${locator}.saving`);
  expect([existsSync(recovered), contents(locator), contents(show)]).toEqual([false, before, text]);
  await keeps();
  await path.press("Escape");
  await expect(copies).toHaveCount(10);

  // In the app a chooser of macOS takes the place of the form: it names the copy, and the operator sees the reason of a refusal with no scroll.
  const asked: unknown[] = [];
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SHOW__", (...words: unknown[]) => {
    asked.push(...words);
    return show;
  });
  const browser = page.url();
  await page.evaluate(() => window.history.replaceState(null, "", "/")); // An address with an engine shows the form.
  const chosen = await copies.last().innerText();
  await copies.last().click();
  await expect(alert).toHaveText("A file already exists there. Choose a new name.");
  await expect(alert).toBeInViewport({ ratio: 1 });
  expect(asked, "the chooser names the copy").toContain(`New file for the copy of ${chosen}`);
  await page.evaluate((address) => window.history.replaceState(null, "", address), browser);
  await keeps();

  // The operator hears the song of the show, and it goes on while the desk refuses a name for the copy.
  await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
  await songs.click();
  await page.getByLabel("Open song", { exact: true }).getByRole("button", { name: "Play", exact: true }).click();
  await clock.advance(await framePeriod(engine));
  const sound = (await page.locator("audio").elementHandle())!;
  const silent = () => sound.evaluate((audio: HTMLAudioElement) => audio.paused);

  // The Mover is selected and Position shows. A refused copy changes neither, and the show of the copy has no selection.
  await useLayout(page, "Programmer");
  await selectFixture(programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true }));
  await showAttribute(page, "Position");

  // The programmer holds the position of the Mover, and the Update list is open. Both are of the show that goes: Open copy ends them.
  const updates = programmerOf(page).getByRole("region", { name: "Update", exact: true });
  await programmerOf(page).getByRole("slider", { name: "Pan", exact: true }).press("End");
  await programmerOf(page).getByRole("button", { name: "Update", exact: true }).click();
  await expect(updates).toContainText("Mover");

  // A change that the desk could not save yet makes no copy. Then the operator opens the oldest copy: the desk saves the change first,
  // which takes the place of that copy, and still opens it, also after a refusal of the first name.
  mkdirSync(`${show}.saving`);
  await useLayout(page, "Show");
  await page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Add page", exact: true }).click();
  await expect(line).toHaveText("garage, changes are unsaved");
  await keeps();
  rmdirSync(`${show}.saving`);
  const again = await openCopy(page, copies.last(), show);
  await expect(alert).toHaveText("A file already exists there. Choose a new name.");
  expect(await silent(), "the page plays the sound of the song").toBe(false);
  expect((await query(engine)).programmer, "a refused copy keeps the selection").toMatchObject({ fixtures: [mover], attribute: "Position" });
  await openIn(page, again, recovered);
  await expect(again).toHaveCount(0);
  await settled(page);
  await edited();
  expect(kept, "the chosen copy made room for the change").not.toContain(oldest);
  expect(contents(recovered), "the new file has the state of the copy").toBe(oldest);
  expect(contents(locator)).toContain(recovered);
  const newHistory = join(root, recovered);
  await keeps(newHistory, [oldest]);
  await useLayout(page, "Outputs");
  await expect(copies).toHaveCount(1);

  // The copy brings back its Song list, its audio input and the cue stacks of the phases. No song is open, and the sound of the song from before ends.
  await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
  await expect(songs).toHaveCount(1);
  await expect(page.getByLabel("Open song", { exact: true }).getByText("No song is open. Press a song of the Song list.", { exact: true })).toBeVisible();
  expect(await silent(), "the page plays no sound").toBe(true);
  const { audio_input, open_song, programmer, phase_stacks } = await query(engine);
  expect(phase_stacks.show, "Remove took Cue stack 1 out of the phases").toEqual([{ label: "Drop", cue_stacks: [1], hit: [] }]);
  expect(programmer, "the show of the copy has no selection").toMatchObject({ fixtures: [], group: null, attribute: "Intensity" });
  expect(audio_input.chosen).toBe("BlackHole 2ch");
  expect(open_song).toEqual({ song: null, playhead: 0, runs: false, perform: false, follows: null });
  await useLayout(page, "Programmer");
  await expect(updates).toHaveCount(0);
  await useLayout(page, "Show");

  // The cue of the removed stack plays again. A change to the new file goes into its own copies.
  await levels(page, engine, original, 0, 0);
  await toggle(page, 1, true);
  await expect(stack(page, 1)).toContainText("Cue stack 1 Take 2");
  await levels(page, engine, original, 255, 0);
  await record(page, recovered, "UV wash", 50, 2);
  await levels(page, engine, original, 255, 128);
  await keeps(newHistory, [contents(recovered), oldest]);
  expect(contents(show), "the old show file stays").toBe(text);
  await keeps();

  // The show file is damaged at the next start: the desk still shows its copies, and the newest one opens and plays.
  writeFileSync(recovered, "{");
  await desk.restart();
  await page.reload();
  await expect(page.getByTestId("status")).toHaveText("connected");
  await expect(line).toHaveText("No show file, changes are unsaved");
  await useLayout(page, "Outputs");
  await askQuit(page, true);
  await expect(copies).toHaveCount(2);
  const third = info.outputPath("Third.bossylights");
  await expect(await openCopy(page, copies.first(), third)).toHaveCount(0);
  await settled(page);
  await levels(page, engine, original, 0, 0);
  await toggle(page, 2, true);
  await levels(page, engine, original, 0, 128);
  expect(contents(recovered), "the damaged file stays").toBe("{");

  // The log of the engine has no reader, and a file is in the place of the folder for the copies of the next show. New and the next change still go into the new
  // show file only: the show file from before stays.
  await desk.restart("force", withoutLog(program, info.outputPath("engine-without-log")));
  await page.reload();
  await expectSaved("Third");
  const previous = contents(third);
  const fourth = info.outputPath("Fourth.bossylights");
  writeFileSync(join(root, fourth), "");
  await choose(page, "New", fourth);
  await expectSaved("Fourth");
  await useLayout(page, "Outputs");
  await expect(noCopy).toBeVisible();
  await addOutput(page, original);
  await afterFile(fourth, () => contents(fourth)).toContain(original);
  await expectSaved("Fourth");
  expect(contents(third), "the show file from before stays").toBe(previous);
});
