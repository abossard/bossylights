import type { Locator, Page } from "@playwright/test";
import { mkdirSync, readdirSync, readFileSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { framePeriod, query, request, sent } from "../api";
import { execute, expectPlace, faderTo, inOptions, playAgain, playing, record, recordCue2, showStagePage2, showTab, toggle } from "../cue-stacks";
import type { DdpDevice } from "../ddp";
import { timeOf } from "../checks";
import { expectShown } from "../delta";
import { expect, GARAGE, start, test as base } from "../engine";
import { barOf, expectGreen, LAYOUTS, programmerOf, showFader, showLayout, toolsOf, useLayout } from "../layout";
import { afterEngine, afterFile, afterFolder, afterFrames, settled, untilPage } from "../settled";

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

/** How the engine ends: by force, as after a crash, or with the request Stop, as after a normal quit. */
type End = "force" | "Stop";

/** As in the app, the engine gets only its locator at each start. The UI and the step report use the same address again. */
const test = base.extend<{ desk: { address: string; restart: (end?: End) => Promise<void> } }>({
  desk: async ({ program, adapters, network, clockMode, os2lName, show }, use, info) => {
    const locator = info.outputPath("show-location");
    const fixtures = info.outputPath("fixtures");
    garageLibrary(fixtures);
    writeFileSync(locator, `${show}\n`); // Only the first start names the garage show of this test.
    const launch = (listen?: string) => start(program, { locator }, adapters, network, clockMode, os2lName, { listen, fixtures });
    let running = await launch();
    await use({
      address: running.address,
      restart: async (end = "force") => {
        if (end === "Stop") {
          expect(await request(running.address, "Stop")).toBe("Stopping");
          await running.ended;
        } else await running.stop();
        running = await launch(running.address);
      },
    });
    await running.stop();
  },
  engine: async ({ desk }, use) => use(desk.address),
});

const showFile = (page: Page) => page.getByRole("region", { name: "Show file", exact: true });
const outputs = (page: Page) => page.getByTestId("outputs").getByRole("listitem");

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
  const programmer = programmerOf(page);
  const strip = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "LED Matrix line 2", exact: true });
  await strip.click();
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
  const { first, bytes } = await sent(engine, output);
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

test("New keeps the previous show. Open and Recent files change the show. Each cue gives the same DMX output after the desk starts again", { tag: ["@SHOW-OPEN", "@SHOW-NEW", "@SHOW-RECENT", "@PATCH-RIG", "@PANEL-RGBW", "@PATCH-QUANTITY", "@DESK-STATUS", "@SHOW-NAME"] }, async ({ page, engine, desk, clock, network, frames, show }, info) => {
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
  await levels(page, engine, original, 0, 0);
  await toggle(page, 2, true);
  await levels(page, engine, original, 0, 128);
  expect(contents(saturday), "Edits to the open garage show do not change Saturday").toBe(beforeOpen);

  // The desk keeps Saturday in Recent files across starts. Its second cue must go to Saturday, not the garage show.
  await recent(page, saturday);
  await expectName(page, "Saturday");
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

  // The engine cannot write the show file. Each layout says that changes are unsaved, and the cue plays as before. Then the engine can write it again, and the operator presses Retry save.
  const blocked = `${saturday}.saving`;
  mkdirSync(blocked);
  await useLayout(page, "Show");
  await toolsOf(page).getByRole("button", { name: "Store layout", exact: true }).click();
  await expectName(page, "Saturday", "changes are unsaved");
  await toggle(page, 2, true);
  await levels(page, engine, party, 128, 0);
  rmdirSync(blocked);
  await showFile(page).getByRole("button", { name: "Retry save", exact: true }).click();
  await expectName(page, "Saturday");
  await levels(page, engine, party, 128, 0);
});

/** The window of the app as it opens (`shell/src/main.rs`). */
const APP_WINDOW = { width: 640, height: 420 };

/** The page tries to connect again after this time (`ui/src/engine.ts`). */
const RETRY_MS = 1000;
/** Cue 2 of Cue stack 1 with the Mover at 50%, and Slow blue with its fader at 50%. The Grand Master is at 80%. */
const [MOVER, BLUE] = [102, 102];
/** The beats for which the chase in beats runs after Play again, and the most that the first frame of a new cue is away from its beat: 2 frames. */
const CHASE_BEATS = 4;
const ON_BEAT_MS = 35;

test("Play again gives the DMX values from before a forced end, and the desk starts nothing without it. A start, Close, a change of show and a normal Stop leave nothing to play again. The desk shows the same layout and page of Execute after a forced end. A chase in beats with Start Beat comes back on the beat", { tag: ["@STAY-LIVE", "@PLAY-AGAIN", "@PAGE-RETURN", "@DESK-STATUS", "@FAULT-LINE", "@TEMPO-LIVE", "@CHASE-BEATS"] }, async ({ page, engine, desk, clock, clockMode, network, frames, show }) => {
  const device = (await network.plug("Garage")).address;
  const folder = dirname(show);
  const status = page.getByTestId("status");
  const again = playAgain(page);
  const fault = page.getByTestId("fault-line");
  const master = barOf(page).getByRole("slider", { name: "Grand Master", exact: true });
  const blue = execute(page).getByRole("slider", { name: "Slow blue", exact: true });
  const cell = execute(page).getByRole("gridcell").filter({ has: page.getByRole("button", { name: /^Cue stack 1\b/ }) });

  /** The engine ends and starts again, with no press. The page stays open and connects again by itself. The fault line says that the engine is not connected, until the page shows the picture of the next engine. */
  const restart = async (end?: End) => {
    // More frames than the next engine has at its start: a lower number on the page is the picture of the next engine.
    await clock.advance(RETRY_MS);
    await settled(page);
    const last = Number(await status.getAttribute("data-frame"));
    await desk.restart(end);
    if (clockMode === "virtual") {
      await expect(status).toHaveText("disconnected");
      await expect(fault).toHaveText("Engine not connected");
      await page.clock.runFor(RETRY_MS);
    }
    await untilPage(page, async () => Number(await status.getAttribute("data-frame")) < last);
    await settled(page);
    await expect(fault).toHaveCount(0);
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
   * The place of each control in the bar and in the line under it, without the 2 buttons of Play again: in the window of the test and in the window of the app.
   * While Play again shows, its 2 buttons are in the window in full, and it is as wide as its close button or wider.
   */
  const places = async () => {
    const now = page.viewportSize()!;
    const found: Record<string, string[]> = {};
    for (const size of [APP_WINDOW, now]) {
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

  await test.step("A normal Stop leaves nothing to play again", async () => {
    await playOne();
    await restart("Stop");
    await expectLevels(0, 0);
    await nothingToPlay();
    await expectPlaying([]);
  });

  // CHASE-BEATS: Play again starts a cue stack as a press on its button does. The operator presses it a quarter beat after a beat of the new engine: from the next beat on, each beat starts 1 new cue.
  await test.step("Cue stack 1 is a chase in beats with Start Beat: after a forced end and Play again between 2 beats, its new cues come on the beats", async () => {
    await inOptions(page, 1, async (options) => {
      await pick(options, "Timing", "Chase timing");
      await pick(options, "Time unit", "Beats");
      await pick(options, "Start", "Beat");
    });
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
    await clock.advance(Math.ceil((CHASE_BEATS + 0.25) * beatMs));
    await clock.now();
    const rows = frames().slice(last);
    const beats = rows
      .filter(({ channels }, at) => at > 0 && channels[5] !== rows[at - 1].channels[5])
      .map((frame) => (timeOf(frame) - next) / beatMs)
      .filter((at) => at > 0.5);
    expect(beats.map(Math.round), `each beat after Play again starts 1 new cue: ${beats}`).toEqual(Array.from({ length: CHASE_BEATS }, (_, n) => n + 1));
    for (const at of beats) expect(Math.abs(at - Math.round(at)) * beatMs, `the new cue at beat ${at} is on its beat`).toBeLessThanOrEqual(ON_BEAT_MS);
  });
});
