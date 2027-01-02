import type { Locator, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { query, request, send } from "../api";
import { nameOf, recordCommands, sentBy } from "../commands";
import { type Lit, litAt, litOf } from "../delta";
import { expectFrame, expectNoFrame, openDesk, middleOf, showLayout, spotOf, widgetOf, WINDOWS } from "../desk";
import { expect, start, test as base } from "../engine";
import { afterEngine, afterFile, afterFolder, afterFrames, fitted, settled } from "../settled";

type Desk = { address: string; copies: string; startAgain: () => Promise<void> };

/** As in the app, the engine gets the file with the place of its show, and a folder for the copies. So it also has the recent shows. */
const test = base.extend<{ desk: Desk }>({
  desk: async ({ program, adapters, network, clockMode, os2lName, show }, use, info) => {
    const locator = info.outputPath("show-location");
    const copies = info.outputPath("copies");
    writeFileSync(locator, `${show}\n`); // Only the first start names the garage show of this test.
    const launch = (listen?: string) => start(program, { locator }, adapters, network, clockMode, os2lName, { listen, copies });
    let running = await launch();
    await use({
      address: running.address,
      copies,
      startAgain: async () => {
        await running.stop();
        running = await launch(running.address);
      },
    });
    await running.stop();
  },
  engine: async ({ desk }, use) => use(desk.address),
});

/** The output of the garage rig, and that of the show Friday. */
const [GARAGE_OUTPUT, FRIDAY_OUTPUT] = [12, 3];
const UV_WASH = 3;
/** Its first channel in universe 1. */
const UV_ADDRESS = 27;
const FULL = 65535;
/** The cue stack of a show. Its number is 1. */
const VIOLET = "Violet";

// By hand from the show file: the Color macro of the Mover rests at 5 at 1/21. The UV wash is at 1/27, and its first channel is its dimmer, so at full it gives 255 there. All other channels of universe 1 rest at 0.
const REST: Lit = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
const LIT: Lit = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96, "1/27": 255 };

/** Why New, Open, Save as and a copy do nothing in a browser that is not the app. */
const NO_SELECTOR = "only in the app, on the engine computer";
const NOT_WRITTEN = "Show: not saved · Check: folder, disk space";
const EXISTS = "Name: used by another file";

const contents = (file: string) => readFileSync(file, "utf8");
const patchOf = async (engine: string) => (await query(engine)).patch.map(({ name, universe, address }) => `${name}, ${universe}/${address}`);

/** The part of the top line for the show: its name, which is a button, and whether the show is saved. */
function showOf(page: Page) {
  const show = page.getByRole("group", { name: "Show", exact: true });
  return { show, name: show.getByRole("button"), field: show.getByRole("textbox", { name: "Name of the show", exact: true }), state: show.getByRole("status", { name: "Show file", exact: true }) };
}

async function expectShow(page: Page, name: string, why: string) {
  const { name: button, state } = showOf(page);
  await expect(button, why).toHaveText(name);
  await expect(state, why).toHaveText("saved");
  await expect(page, why).toHaveTitle(`${name} - Bossylights`);
}

/** The menu File: the button at the top, and the dialog that it opens. */
function fileOf(page: Page) {
  const button = page.getByRole("button", { name: "File", exact: true });
  const menu = page.getByRole("dialog", { name: "File", exact: true });
  return {
    button,
    menu,
    entry: (name: string) => menu.getByRole("button", { name, exact: true }),
    recent: menu.getByRole("group", { name: "Recent shows", exact: true }).getByRole("button"),
    copies: menu.getByRole("group", { name: "Backups", exact: true }).getByRole("button"),
    alert: menu.getByRole("alert"),
    open: async () => {
      await expect(button, "the button File at the top").toBeVisible();
      await button.click();
      await expect(menu).toBeVisible();
    },
  };
}

/**
 * The file selector of the app. The app gives the page the function `__BOSSYLIGHTS_PICK_SHOW__(open, title, name, folder)` (shell/src/main.rs): `open` is false for a new file. It answers the path that the operator selected, or null after Cancel. Here the test answers.
 * The window reads the function when he opens the menu, and never the address of the page.
 */
async function giveSelector(page: Page) {
  const asked: Array<{ open: boolean; title: string; name?: string; folder?: string }> = [];
  let answer: string | null = null;
  let heard = () => {};
  let selected = 0;
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SHOW__", (open: boolean, title: string, name?: string, folder?: string) => {
    asked.push({ open, title, ...(name && { name }), ...(folder && { folder }) });
    heard();
    return answer;
  });
  /** Runs `press`, and the operator selects `path` in the selector. Gives how the page asked. With a path, the caller then waits for what the window shows: the engine can still be at work. */
  return async (press: () => Promise<void>, path: string | null) => {
    expect(asked, "the file selector opened 1 time for each press before").toHaveLength(selected);
    selected += 1;
    answer = path;
    const opened = new Promise<void>((done) => { heard = done; });
    await press();
    await opened;
    if (path === null) await settled(page);
    return asked.at(-1)!;
  };
}

/** Sets up what the operator has in the garage show before a test: an output to `address`, the cue stack Violet with the UV wash at full, and a layout Patch with only the DMX map. */
async function garageShow(engine: string, address: string) {
  expect(await send(engine, { SetOutput: { output: GARAGE_OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  await recordViolet(engine, UV_WASH);
  const data = JSON.stringify({ layout: 1, of: "Patch", columns: 24, rows: 16, widgets: [{ key: 1, widget: "map", at: [0, 0, 24, 16] }] });
  expect(await request(engine, { PutScreen: { screen: null, name: "Patch", data } })).toHaveProperty("Screen");
}

/** Records the cue stack Violet with `fixture` at full. The programmer then holds nothing, and Violet does not play. */
async function recordViolet(engine: string, fixture: number) {
  await holdFull(engine, fixture);
  expect(await send(engine, "Record")).toHaveProperty("Started");
  await stop(engine);
  expect(await send(engine, { Release: { target: null, fade: 0 } })).toBe("Accepted");
  expect(await send(engine, { SetName: { stack: 1, name: VIOLET } })).toBe("Accepted");
}

const holdFull = async (engine: string, fixture: number) => expect(await send(engine, { SetIntensity: { target: { Fixture: { fixture } }, intensity: FULL } })).toHaveProperty("Grabbed");
const play = async (engine: string) => expect(await send(engine, { StartStack: { stack: 1 } })).toHaveProperty("Started");
const stop = async (engine: string) => expect(await send(engine, { StopStack: { stack: 1 } })).toBe("Accepted");
const playsOf = async (engine: string) => (await query(engine)).state.plays.map(({ stack }) => stack);
const expectOutput = (engine: string, output: number, lit: Lit, why: string) => afterEngine(() => litAt(engine, output, [1]), why).toEqual({ first: 1, full: true, lit });

/** All of `part` and each control in it is in the window, and no word of a control is cut. */
async function expectNothingCut(page: Page, part: Locator, why: string) {
  await fitted(page);
  const faults = await part.evaluate((whole) => {
    const ROUNDING = 0.5;
    const outside = (inner: DOMRect, outer: DOMRect) => inner.left < outer.left - ROUNDING || inner.right > outer.right + ROUNDING || inner.top < outer.top - ROUNDING || inner.bottom > outer.bottom + ROUNDING;
    const box = whole.getBoundingClientRect();
    const faults = outside(box, new DOMRect(0, 0, innerWidth, innerHeight)) ? ["it is not in the window"] : [];
    for (const element of whole.querySelectorAll<HTMLElement>("*")) {
      if (!element.checkVisibility()) continue;
      const name = element.textContent?.trim() || element.tagName;
      if (outside(element.getBoundingClientRect(), box)) faults.push(`${name} is not in its box`);
      if (getComputedStyle(element).overflowX !== "visible" && element.scrollWidth > element.clientWidth + ROUNDING) faults.push(`${name} is cut`);
    }
    return faults;
  });
  expect(faults, why).toEqual([]);
}

// What the window must have. `showOf` and `fileOf` have the roles and the names.
// - The top line: the button "File", then the group "Show" with a button that has the name of the show, and the status "Show file": "saved" or "not saved". A narrow window cuts none of them.
// - The dialog "File", from the top to the bottom: "New…", "Open…", "Save as…", the group "Recent shows" with a button for each show, the group "Backups" with a button for each copy, and "Import a patch from a CSV file…" of slice 8.
//   The name of a recent show is its file without the extension, and its full path shows only in the tooltip (`title`). The name of a copy is its date and time.
// - A press on an entry closes the dialog. After a refusal it opens again. A refusal is an alert in the dialog, until the next press there.
// - While a cue stack plays or the programmer has values, the first press on New, Open or a recent show shows only the button "Confirm New" or "Confirm Open", and on Quit "Confirm Quit".
test("New, Open, a recent show and Save as: the operator changes between shows, each show has its patch, its layouts, its light and its tempo, and a second press on the button that names it does it while something plays or the programmer has values", async ({ page, desk, engine: ENGINE, network, frames, show: garage }) => {
  const [garageDevice, fridayDevice] = [await network.plug("Garage"), await network.plug("Friday")];
  const folder = dirname(garage);
  const [friday, saturday] = [join(folder, "Friday.bossylights"), join(folder, "Saturday 1.5.bossylights")];
  const { menu, entry, recent, open, alert } = fileOf(page);
  const map = widgetOf(page, "DMX map");
  const library = widgetOf(page, "Fixture library");
  /** The last frame that a device got. */
  const lastOf = (device: typeof garageDevice, why: string) => afterFrames(frames.log, () => litOf(1, device.last()?.channels ?? []), why);

  await garageShow(ENGINE, garageDevice.address);
  await openDesk(page, ENGINE);
  await expectShow(page, "garage", "at the start");
  await expect(library, "the own layout of the garage show has only the DMX map").toHaveCount(0);
  const garagePatch = await patchOf(ENGINE);

  // 1. In a browser that is not the app, there is no file selector. New, Open and Save as say why, and nothing goes to the engine.
  await open();
  await expect(recent, "no other show was open").toHaveCount(0);
  for (const name of ["New…", "Open…", "Save as…"]) {
    await expect(entry(name)).toHaveAttribute("aria-disabled", "true");
    const { x, y } = await middleOf(entry(name));
    await page.mouse.click(x, y);
    await expect(menu).toContainText(`${name.slice(0, -1)}: ${NO_SELECTOR}`);
  }
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  const select = await giveSelector(page);

  // 2. Violet plays, and he holds a value. New shows Confirm New with the keys on it. Escape takes it back, and Return does it. After Cancel in the selector, nothing is other.
  await play(ENGINE);
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "Violet plays");
  await open();
  await holdFull(ENGINE, UV_WASH);
  await entry("New…").click();
  // A change of the desk while Confirm New shows does not take it back.
  await holdFull(ENGINE, UV_WASH);
  await expect(entry("Confirm New")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(entry("New…"), "Escape takes Confirm New back and leaves the menu open").toBeVisible();
  await entry("New…").click();
  expect(await select(() => page.keyboard.press("Enter"), null)).toEqual({ open: false, title: "Save a new show file", folder });
  await expect(menu, "the press on New closed the menu").toHaveCount(0);
  await expect(alert).toHaveCount(0);
  await expectShow(page, "garage", "after Cancel");
  expect(await patchOf(ENGINE)).toEqual(garagePatch);
  expect(await playsOf(ENGINE)).toEqual([1]);
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "after Cancel");

  // The Garage example proposes its own name, with a number when a file of the folder has it. On this disk, garage.bossylights is also Garage.bossylights.
  await open();
  await entry("Open the Garage example…").click();
  expect(await select(() => entry("Confirm Open").click(), null)).toEqual({ open: false, title: "Save a copy of the example Garage", name: "Garage 2", folder });

  // He taps 2 times, 767 ms apart with the frame of the command: 78 BPM. The show has the tempo, and it is no step of Undo.
  const tempo = async () => { const { bpm, feed } = (await query(ENGINE)).state.clock; return [Math.round(bpm), feed]; };
  // Only the engine goes on: the clock of the page runs in this test.
  const advance = (ms: number) => fetch(`http://${ENGINE}/test/advance`, { method: "POST", body: String(ms) });
  const { undo } = (await query(ENGINE)).steps;
  expect(await send(ENGINE, "TapTempo")).toBe("Accepted");
  await advance(750);
  expect(await send(ENGINE, "TapTempo")).toBe("Accepted");
  await advance(40);
  expect(await tempo()).toEqual([78, 78]);
  await afterFile(garage, () => contents(garage), "the tempo of Tap is in the file").toMatch(/"tempo": ?78\b/);
  expect((await query(ENGINE)).steps.undo).toEqual(undo);

  // 3. New: he selects a name and a folder, and nothing else asks him. The garage show is in its file. The new show has no output, so the last frame for the device of the garage show is the rig at rest in Blackout: the UV wash is at 0, and Pan and Tilt are at their home values.
  await afterFile(garage, () => contents(garage), "the last change is in the file").toContain('"Patch"');
  const before = contents(garage);
  await lastOf(garageDevice, "Violet plays").toEqual(LIT);
  await open();
  await entry("New…").click();
  await select(() => entry("Confirm New").click(), friday);
  await expect(menu).toHaveCount(0);
  await expectShow(page, "Friday", "after New");
  expect(await patchOf(ENGINE), "the new show is empty").toEqual([]);
  expect(await playsOf(ENGINE), "nothing plays in the new show").toEqual([]);
  expect(await tempo(), "the tempo of a new show").toEqual([124, 124]);
  await showLayout(page, "Patch"); // Each show starts in the layout Show.
  await expect(map.getByRole("option")).toHaveCount(0);
  await expect(library, "the new show has the layout of the desk").toBeVisible();
  expect(contents(garage), "the garage show is as it was").toBe(before);
  await lastOf(garageDevice, "the last frame after New").toEqual(REST);

  // 4. Friday gets 1 dimmer, an output and its own Violet. Then 1 press opens the garage show again: its patch, its layout and its light at rest. Violet and the held value are gone from the output.
  expect(await send(ENGINE, { PatchMany: { name: "Bar", maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode", at: { universe: 1, address: 1 }, quantity: 1 } })).toHaveProperty("Patched");
  expect(await send(ENGINE, { SetOutput: { output: FRIDAY_OUTPUT, kind: { Ddp: { address: fridayDevice.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  await recordViolet(ENGINE, 1);
  await play(ENGINE);
  await expectOutput(ENGINE, FRIDAY_OUTPUT, { "1/1": 255 }, "Friday plays");
  await lastOf(fridayDevice, "Friday plays").toEqual({ "1/1": 255 });
  await open();
  await expect(recent).toHaveText(["garage"]);
  await expect(recent.first()).toHaveAttribute("title", garage);
  await expect(menu, "the full path is only in the tooltip").not.toContainText(folder);
  await recent.first().click();
  await recent.first().click();
  await expect(menu).toHaveCount(0);
  await expectShow(page, "garage", "after a press on a recent show");
  expect(await tempo(), "the tempo of Tap").toEqual([78, 78]);
  expect(await patchOf(ENGINE)).toEqual(garagePatch);
  await showLayout(page, "Patch");
  await expect(map.getByRole("option")).toHaveCount(garagePatch.length);
  await expect(library, "the garage show has its own layout again").toHaveCount(0);
  expect(await playsOf(ENGINE)).toEqual([]);
  await expectOutput(ENGINE, GARAGE_OUTPUT, REST, "the garage show at rest");
  await lastOf(fridayDevice, "the last frame after the garage show opens").toEqual({});
  await play(ENGINE);
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "the cue stack of the garage show");

  // 5. Open: he selects Friday in the selector. It rests, and its cue stack gives its own light.
  await open();
  await entry("Open…").click();
  expect(await select(() => entry("Confirm Open").click(), friday)).toEqual({ open: true, title: "Open a show file" });
  await expect(menu).toHaveCount(0);
  await expectShow(page, "Friday", "after Open");
  expect(await patchOf(ENGINE)).toEqual(["Bar, 1/1"]);
  await expectOutput(ENGINE, FRIDAY_OUTPUT, {}, "Friday at rest");
  await play(ENGINE);
  await expectOutput(ENGINE, FRIDAY_OUTPUT, { "1/1": 255 }, "the cue stack of Friday");

  // 6. Save as: the show goes on in the new file, and Violet plays on. The selector can give a name with no extension, also with a dot in it. Then a change goes only into the new file.
  await open();
  expect(await select(() => entry("Save as…").click(), join(folder, "Saturday 1.5"))).toEqual({ open: false, title: "Save Friday as", name: "Friday", folder });
  await expect(menu).toHaveCount(0);
  await expectShow(page, "Saturday 1.5", "after Save as");
  expect(await playsOf(ENGINE), "Violet plays on").toEqual([1]);
  await expectOutput(ENGINE, FRIDAY_OUTPUT, { "1/1": 255 }, "after Save as");
  const kept = contents(friday);
  expect(await send(ENGINE, { Rename: { fixtures: [1], name: "Bar left" } })).toBe("Accepted");
  await afterFile(saturday, () => contents(saturday)).toContain("Bar left");
  expect(contents(friday), "a change after Save as").toBe(kept);

  // 7. The desk starts again with the same show and the same recent shows, the newest first.
  await desk.startAgain();
  await openDesk(page, ENGINE);
  await expectShow(page, "Saturday 1.5", "the next start");
  expect(await patchOf(ENGINE)).toEqual(["Bar left, 1/1"]);
  await open();
  await expect(recent).toHaveText(["Friday", "garage"]);

  // 8. Nothing plays. A value in the programmer is enough for the second press. With the switch in Settings at Off, the first press does it.
  await holdFull(ENGINE, 1);
  await recent.first().click();
  await expect(recent.first()).toHaveText("Confirm Open");
  await expectShow(page, "Saturday 1.5", "after the first press on a recent show");
  await page.keyboard.press("Escape");
  await entry("Quit Bossylights").click();
  await expect(entry("Confirm Quit")).toBeFocused();
  await page.keyboard.press("Escape");
  await entry("Settings…").click();
  await page.getByRole("dialog", { name: "Settings" }).getByRole("radiogroup", { name: "Confirm before New, Open and Quit" }).getByRole("radio", { name: "Off" }).click();
  await page.keyboard.press("Escape");
  await open();
  await recent.first().click();
  await expectShow(page, "Friday", "with the switch at Off");
});

test("a double click on a show file in the Finder opens the show as Open does, also when the app was closed", async ({ page, desk, engine: ENGINE, show: garage }) => {
  const friday = join(dirname(garage), "Friday.bossylights");
  const { menu, entry, alert } = fileOf(page);
  // The app keeps the path, and the page takes it 1 time.
  let given: string | null = null;
  await page.exposeFunction("__BOSSYLIGHTS_TAKE_SHOW__", () => { const path = given; given = null; return path; });
  const doubleClick = async (path: string) => {
    given = path;
    await page.evaluate(() => window.dispatchEvent(new Event("bossylights-show")));
  };
  await openDesk(page, ENGINE);
  expect(await request(ENGINE, { NewShow: { path: friday } })).toBe("Accepted");
  await expectShow(page, "Friday", "the open show");

  await doubleClick(garage);
  await expectShow(page, "garage", "nothing plays");
  await expect(menu).toHaveCount(0);

  // A second double click does not confirm the first one.
  await holdFull(ENGINE, UV_WASH);
  for (const time of ["first", "second"]) {
    await doubleClick(friday);
    await expect.poll(() => given).toBeNull();
    await settled(page);
    await expect(menu.getByRole("group", { name: "Friday.bossylights", exact: true }).getByRole("button"), `the ${time} double click`).toHaveText("Confirm Open");
    await expect(entry("Confirm Open")).toBeFocused();
    await expectShow(page, "garage", `after the ${time} double click`);
  }
  await page.keyboard.press("Enter");
  await expectShow(page, "Friday", "after Confirm Open");

  // The helper file beside a show is no show.
  await doubleClick(join(dirname(garage), ".garage.bossylights.playing"));
  await expect(alert).toContainText("Path: not a .bossylights file");
  await expectShow(page, "Friday", "after the helper file");

  // The app was closed: the file comes before the window and the engine are ready.
  await page.goto("about:blank");
  await desk.startAgain();
  given = garage;
  await openDesk(page, ENGINE);
  await expectShow(page, "garage", "with the app closed before");
});

// The group "Backups" has the last 10 saved states of the show, the newest first. Above its buttons: "A backup opens as a new show. garage stays as it is." When the desk could not write the last copy, the group says "Could not write a backup of the show. The show file is not affected."
test("the copies: the operator removes a fixture by mistake, opens the copy from before it as a new show, and the show of now stays as it is", async ({ page, desk, engine: ENGINE, network, show: garage }) => {
  const device = await network.plug("Garage");
  const folder = dirname(garage);
  const recovered = join(folder, "Recovered.bossylights");
  const history = join(desk.copies, garage);
  const { menu, entry, recent, copies, open } = fileOf(page);
  const uvWash = widgetOf(page, "DMX map").getByRole("option", { name: "UV wash, 1/27, 4 channels", exact: true });
  /** The copies on the disk, the newest first. */
  const kept = () => (existsSync(history) ? readdirSync(history) : []).filter((name) => name.endsWith(".copy")).sort((a, b) => parseInt(b) - parseInt(a)).map((name) => contents(join(history, name)));
  /** The last change is in the show file, and the newest copy has it. */
  const expectCopied = (text: string | RegExp, why: string) => afterFolder(folder, () => { const [newest] = kept(); return newest === contents(garage) ? newest : ""; }, why).toMatch(text);

  await garageShow(ENGINE, device.address);
  await expectCopied(/"Patch"/, "the copy of the garage show");
  await openDesk(page, ENGINE);
  const select = await giveSelector(page);

  // 1. He removes the UV wash with the key. The state from before is the second copy now.
  await uvWash.click();
  await page.keyboard.press("Backspace");
  await expect(uvWash).toHaveCount(0);
  await afterFolder(folder, () => { const [newest] = kept(); return newest === contents(garage) && !(JSON.parse(newest).patch as { name: string }[]).some(({ name }) => name === "UV wash"); }, "the copy with no UV wash in the patch").toBe(true);
  const now = contents(garage);
  await open();
  await expect(copies).toHaveCount(kept().length);
  await expect(menu).toContainText("Opens asnew showgarageno change");
  for (const time of await copies.allInnerTexts()) expect(time, "a date and a time").toMatch(/\d{4}.*\d\d:\d\d:\d\d/);

  // 2. The copy replaces a file that is there: the UV wash is there again, and its cue gives its light. The show of now has its file, with no UV wash, and it is a recent show.
  writeFileSync(recovered, "another file");
  const second = copies.nth(1);
  const time = await second.innerText();
  expect(await select(() => second.click(), recovered)).toEqual({ open: false, title: `Save the backup of ${time} as`, name: "garage 2", folder });
  await expect(menu).toHaveCount(0);
  await expectShow(page, "Recovered", "after the copy opened");
  await showLayout(page, "Patch");
  await expect(uvWash).toBeVisible();
  await expectOutput(ENGINE, GARAGE_OUTPUT, REST, "the copy at rest");
  await play(ENGINE);
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "the cue stack of the copy");
  expect(contents(garage), "the show of now").toBe(now);
  await open();
  await entry("garage").click();
  await entry("Confirm Open").click();
  await expectShow(page, "garage", "back to the show of now");
  await expect(uvWash).toHaveCount(0);
  await expectOutput(ENGINE, GARAGE_OUTPUT, REST, "the show of now at rest");
  await open();
  await expect(recent).toHaveText(["Recovered"]);

  // 4. The desk cannot write a copy: it says so, and the show file has the change.
  const failed = "Backupnot writtenShow filenot changed";
  await expect(menu).not.toContainText(failed);
  execFileSync("chmod", ["+a", "everyone deny add_file", history]);
  try {
    expect(await send(ENGINE, { Rename: { fixtures: [1], name: "Mover left" } })).toBe("Accepted");
    await expect(menu).toContainText(failed);
    expect(contents(garage)).toContain("Mover left");
  } finally {
    execFileSync("chmod", ["-N", history]);
  }
});

// The alert names the file, then has the reason, and says that the show of now stays: "Broken.bossylights did not open. <reason> garage stays open."
test("a show that cannot open, and a show that cannot be saved: the menu says why, and the show, its light and its files stay as they are", async ({ page, engine: ENGINE, network, show: garage }) => {
  const device = await network.plug("Garage");
  const file = (name: string) => join(dirname(garage), `${name}.bossylights`);
  const { menu, entry, recent, open, alert } = fileOf(page);
  const { state } = showOf(page);
  await garageShow(ENGINE, device.address);

  // Violet has a Fade out of −3 seconds in the third file. The desk names the cue stack, because he finds it by its name and not by a line of the file.
  await afterFile(garage, () => contents(garage)).toContain(`"${VIOLET}"`);
  const saved = JSON.parse(contents(garage));
  saved.things.find((thing: { is: { Stack?: object } }) => thing.is.Stack).is.Stack.fade_out = -3;
  const bad: Array<{ name: string; text?: string; reason: string }> = [
    { name: "Gone", reason: "Show file: not readable" },
    { name: "Broken", text: "{\n nonsense", reason: "Show file error · Line: 2 · Column: 2" },
    { name: "Older", text: JSON.stringify({ version: 1, patch: [] }), reason: "Show file: older version" },
    { name: "Wrong", text: JSON.stringify(saved), reason: `Cue stack 1 "${VIOLET}" · Wrong value: Fade out` },
  ];

  // Lost was open before, and somebody removed its file. So it is a recent show.
  expect(await request(ENGINE, { NewShow: { path: file("Lost") } })).toBe("Accepted");
  expect(await request(ENGINE, { OpenShow: { path: garage } })).toBe("Accepted");
  rmSync(file("Lost"));

  await openDesk(page, ENGINE);
  const select = await giveSelector(page);
  await play(ENGINE);
  const now = { patch: await patchOf(ENGINE), show_id: (await query(ENGINE)).show_id, text: contents(garage) };
  const expectSame = async (why: string) => {
    await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, why);
    expect(await playsOf(ENGINE), why).toEqual([1]);
    expect({ patch: await patchOf(ENGINE), show_id: (await query(ENGINE)).show_id, text: contents(garage) }, why).toEqual(now);
    await expect(showOf(page).name, why).toHaveText("garage");
    await expect(recent, why).toHaveText(["Lost"]);
  };

  // 1. The recent show with no file.
  await open();
  await recent.first().click();
  await recent.first().click();
  await expect(alert).toHaveText("Lost.bossylights: not opened · Show file: not readable · Open show: garage");
  await expectSame("a recent show with no file");

  // 2. The desk cannot write the show file. A change says so in the top line. New then does not leave the show, because the change would be lost. Retry save works when the desk can write again.
  const blocked = `${garage}.saving`;
  mkdirSync(blocked);
  expect(await send(ENGINE, { Rename: { fixtures: [1], name: "Mover left" } })).toBe("Accepted");
  await expect(state).toHaveText("not saved");
  await entry("New…").click();
  await select(() => entry("Confirm New").click(), file("Friday"));
  await expect(alert).toContainText(NOT_WRITTEN);
  await expect(showOf(page).name).toHaveText("garage");
  expect(existsSync(file("Friday")), "no new file").toBe(false);
  await entry("Retry save").click();
  await expect(alert).toContainText(NOT_WRITTEN);
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "the show plays on");
  rmdirSync(blocked);
  await entry("Retry save").click();
  await expect(state).toHaveText("saved");
  await expect(alert).toHaveCount(0);
  await open();
  await expect(entry("Retry save")).toHaveCount(0);
  expect(contents(garage)).toContain("Mover left");
  Object.assign(now, { patch: await patchOf(ENGINE), text: contents(garage) });

  // 3. The files that cannot open. The last one waits for the engine: harness/out/b4/slice-files/CONTRACT.md.
  for (const { name, text, reason } of bad) {
    if (text !== undefined) writeFileSync(file(name), text);
    await entry("Open…").click();
    await select(() => entry("Confirm Open").click(), file(name));
    await expect(alert).toHaveText(`${name}.bossylights: not opened · ${reason} · Open show: garage`);
    await expect(menu).toBeVisible();
    await expectSame(name);
  }
});

// The top line says "saving…" as soon as the show has a change that is not in the show file. It says "saved" 1 second after the last save, so it does not change back and forth during a run of changes. The clock of the page stands still here, so only the test ends this second.
test("the top line says saving, and says saved only when a forced end of the engine loses no change. After it, Play again starts what played", async ({ page, desk, clock: _, engine: ENGINE, network, show }) => {
  await openDesk(page, ENGINE);
  const { state } = showOf(page);
  const expectSaved = () => expect.poll(async () => { await page.clock.runFor(1000); return state.textContent(); }).toBe("saved");
  await expectSaved();
  await state.evaluate((line) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => seen.push(line.textContent!)).observe(line, { childList: true, characterData: true, subtree: true });
  });
  for (const name of ["Mover 1", "Mover 2", "Mover 3", "Mover left"]) {
    expect(await send(ENGINE, { Rename: { fixtures: [1], name } })).toBe("Accepted");
    await expect(state).toHaveText("saving…");
    await expect.poll(async () => (await query(ENGINE)).show, `${name} is in the show file`).toBe("Kept");
  }
  await expectSaved();
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen), "1 change of the line each way").toEqual(["saving…", "saved"]);

  await desk.startAgain(); // It ends the engine by force.
  expect((await patchOf(ENGINE))[0]).toContain("Mover left");

  await garageShow(ENGINE, (await network.plug("Garage")).address);
  const isKept = () => existsSync(join(dirname(show), `.${basename(show)}.playing`));
  await afterFile(show, isKept, "Violet does not play").toBe(false);
  await play(ENGINE);
  await afterFile(show, isKept, "Violet plays").toBe(true);
  await expect.poll(async () => (await query(ENGINE)).show, "Violet is in the show file").toBe("Kept");
  await desk.startAgain();
  await expectOutput(ENGINE, GARAGE_OUTPUT, REST, "the engine starts nothing without a press");
  const again = page.getByRole("region", { name: "Play again", exact: true });
  await expect(async () => { await page.clock.runFor(1000); await expect(again).toBeVisible({ timeout: 100 }); }).toPass();
  await again.getByRole("button", { name: `Play again: ${VIOLET}`, exact: true }).click();
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "Play again");
  await expect(again).toHaveCount(0);
});

// 1 press on the name in the top line opens the field "Name of the show" with the name selected. Enter gives the new name, and Escape the old one. The name of the show is the name of its file, so the engine gives the file the new name, in the same folder: harness/out/b4/slice-files/CONTRACT.md.
test("the name of the show: 1 press in the top line changes it, the file gets the same name, the copies stay, and the light does not change. A new name or place in the Finder is the same show, and for a file that is gone the desk asks where to save", async ({ page, desk, engine: ENGINE, network, show: garage }) => {
  const device = await network.plug("Garage");
  const folder = dirname(garage);
  const [club, friday] = [join(folder, "Club night.bossylights"), join(folder, "Friday.bossylights")];
  const { copies, recent, open } = fileOf(page);
  const { show, name, field } = showOf(page);
  await garageShow(ENGINE, device.address);
  writeFileSync(friday, "another file");
  await openDesk(page, ENGINE);
  await play(ENGINE);
  const history = join(desk.copies, garage);
  const kept = () => (existsSync(history) ? readdirSync(history) : []).filter((file) => file.endsWith(".copy"));
  await afterFolder(folder, () => kept().some((file) => contents(join(history, file)).includes('"Patch"')), "the last change has a copy").toBe(true);
  await open();
  await expect(copies).toHaveCount(kept().length);
  const times = await copies.allInnerTexts();
  expect(times.length, "the show has copies").toBeGreaterThan(0);
  await page.keyboard.press("Escape");

  // 1. A name that does not work stays in the field with its reason, and no file is other.
  await name.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("garage");
  /** A file with `.saving` is there only during a write. */
  const names = () => readdirSync(folder).filter((file) => !file.endsWith(".saving")).sort();
  await afterFolder(folder, names, "the files after the first save and the press").toEqual(expect.arrayContaining(["garage.bossylights", ".garage.bossylights.playing"]));
  const files = names();
  for (const [text, reason] of [["Friday", EXISTS], ["Club/night", "Name: no / permitted"], ["", "Name: empty"]] as const) {
    await field.fill(text);
    await page.keyboard.press("Enter");
    await expect(show, `the name "${text}"`).toContainText(reason);
    await expect(field).toHaveValue(text);
  }
  await page.keyboard.press("Escape");
  await expectShow(page, "garage", "after Escape");
  expect(names()).toEqual(files);
  expect(contents(friday)).toBe("another file");

  // 2. A new name, and Violet plays on.
  await name.click();
  await expect(field).toBeFocused();
  await page.keyboard.type("Club night");
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expectShow(page, "Club night", "after the new name");
  expect([existsSync(garage), existsSync(club)], "the file has the new name").toEqual([false, true]);
  expect(await playsOf(ENGINE)).toEqual([1]);
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "after the new name");

  // 3. The copies are those of before, the old name is no recent show, and the next change goes into the file with the new name.
  await open();
  await expect(recent).toHaveCount(0);
  await expect(copies).toHaveText(times);
  expect(await send(ENGINE, { Rename: { fixtures: [1], name: "Mover left" } })).toBe("Accepted");
  await afterFile(club, () => contents(club)).toContain("Mover left");
  expect(existsSync(garage)).toBe(false);
  await page.keyboard.press("Escape");

  // 4. In the Finder he gives the file another name and place, and changes the show at once. The change goes into that file.
  const select = await giveSelector(page);
  const [tour, trash] = [join(folder, "Tour"), join(folder, ".Trash")];
  const [summer, autumn] = [join(tour, "Summer.bossylights"), join(tour, "Autumn.bossylights")];
  mkdirSync(tour);
  mkdirSync(trash);
  renameSync(club, summer);
  expect(await send(ENGINE, { Rename: { fixtures: [1], name: "Mover summer" } })).toBe("Accepted");
  await afterFile(summer, () => contents(summer)).toContain("Mover summer");
  await expectShow(page, "Summer", "after the move");
  renameSync(summer, autumn);
  await expectShow(page, "Autumn", "after a new name with no change of the show");
  expect(names().filter((file) => file.startsWith("Club night")), "no file has an old name").toEqual([]);
  expect(readdirSync(tour).filter((file) => file.startsWith("Summer"))).toEqual([]);
  await open();
  await expect(copies).not.toHaveCount(0);
  // The folder of Autumn has no file with the name of the example.
  await page.getByRole("button", { name: "Open the Garage example…", exact: true }).click();
  expect(await select(() => page.getByRole("button", { name: "Confirm Open", exact: true }).click(), null)).toEqual({ open: false, title: "Save a copy of the example Garage", name: "Garage", folder: tour });

  // 5. The file is gone: the desk says so, writes no file, and asks where to save. A file that comes back from the Trash is the show again.
  const { state } = showOf(page);
  const asks = page.getByRole("region", { name: "Save the show again", exact: true });
  const files5 = () => [folder, tour].flatMap((at) => readdirSync(at).filter((file) => file.endsWith(".bossylights"))).sort();
  const others = files5().filter((file) => file !== "Autumn.bossylights");
  const lose = { "in the Trash": () => renameSync(autumn, join(trash, "Autumn.bossylights")), deleted: () => rmSync(autumn) };
  for (const [how, goes] of Object.entries(lose)) {
    goes();
    await expect(state, how).toHaveText("show file: gone");
    await expect(asks, how).toContainText("Show file gone");
    expect(await send(ENGINE, { Rename: { fixtures: [1], name: `Mover ${how}` } })).toBe("Accepted");
    await settled(page);
    await expect(state, how).toHaveText("show file: gone");
    expect(files5(), how).toEqual(others);
    if (how === "deleted") break;
    renameSync(join(trash, "Autumn.bossylights"), autumn);
    await afterFile(autumn, () => contents(autumn)).toContain(`Mover ${how}`);
    await expectShow(page, "Autumn", "back from the Trash");
    await expect(asks).toHaveCount(0);
  }
  const winter = join(tour, "Winter.bossylights");
  expect(await select(() => asks.getByRole("button", { name: "Save as…", exact: true }).click(), winter)).toEqual({ open: false, title: "Save Autumn as", name: "Autumn", folder: tour });
  await expectShow(page, "Winter", "after Save as");
  await expect(asks).toHaveCount(0);
  expect(contents(winter)).toContain("Mover deleted");
  expect(files5()).toEqual([...others, "Winter.bossylights"].sort());

  // 6. The next start opens the file where he put it last.
  renameSync(winter, summer);
  await expectShow(page, "Summer", "before the next start");
  await desk.startAgain();
  await expectShow(page, "Summer", "after the next start");
});

// Command N, Command O and Shift Command S press New, Open and Save as of the menu, from each place, also from a field. A row that asks stays in the menu with Confirm. The arrows go through all its controls in their order, Enter uses the one with the frame, and Escape gives the frame back. Command B works in it.
test("the menu File with no mouse, and in the 3 sizes of the window: nothing is cut, and no field takes a path", async ({ page, desk, engine: ENGINE, network, show: garage }) => {
  const device = await network.plug("Garage");
  const folder = dirname(garage);
  const file = (name: string) => join(folder, `${name}.bossylights`);
  const { menu, entry, recent, copies, open } = fileOf(page);
  const search = widgetOf(page, "Fixture library").getByRole("searchbox", { name: "Search the library", exact: true });
  const key = (name: string) => page.keyboard.press(name);

  // The longest menu: 5 recent shows and 10 copies.
  const shows = ["Friday", "Saturday at the club", "Sunday", "Summer party", "Open air"];
  for (const name of shows) expect(await request(ENGINE, { NewShow: { path: file(name) } })).toBe("Accepted");
  expect(await request(ENGINE, { OpenShow: { path: garage } })).toBe("Accepted");
  expect(await send(ENGINE, { SetOutput: { output: GARAGE_OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  for (let change = 1; change <= 10; change++) {
    expect(await send(ENGINE, { Rename: { fixtures: [1], name: `Mover ${change}` } })).toBe("Accepted");
    await afterFolder(folder, () => {
      const history = join(desk.copies, garage);
      const newest = readdirSync(history).filter((name) => name.endsWith(".copy")).sort((a, b) => parseInt(b) - parseInt(a))[0]!;
      return contents(join(history, newest));
    }, `the copy of change ${change}`).toContain(`"Mover ${change}"`);
  }
  await holdFull(ENGINE, UV_WASH);
  await openDesk(page, ENGINE);
  await recordCommands(page);

  // 1. No file selector: Enter says why. Escape gives the frame back to the search, with its text.
  await key("Meta+k");
  await page.keyboard.type("led");
  await key("Meta+o");
  await expectFrame(entry("Open…"), "after Command O");
  await expect(menu).toContainText(`Open: ${NO_SELECTOR}`);
  await key("Escape");
  await expect(menu).toHaveCount(0);
  await expectFrame(search, "after Escape");
  await expect(search).toHaveValue("led");

  // 2. The menu in the 3 sizes. There is no field in it, and nothing says that a thing comes later.
  await open();
  await expectNoFrame(page, "after a press with the mouse");
  await expect(recent).toHaveText([...shows].reverse());
  await expect(copies).toHaveCount(10);
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectNothingCut(page, menu, `the menu in a window with a width of ${size.width}`);
    await expectNothingCut(page, showOf(page).show, `the name of the show in a window with a width of ${size.width}`);
    await page.screenshot({ path: `harness/out/b4/desk/file-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]);
  await expect(menu.locator("input:not([type=file]), textarea, [contenteditable]"), "no field").toHaveCount(0);
  await expect(page.getByLabel(/path|folder on the engine/i), "no field for a path").toHaveCount(0);
  await expect(page.getByText(/comes later|not in the mockup|coming soon/i)).toHaveCount(0);
  await key("Escape");
  await expect(menu).toHaveCount(0);

  // The keys of the actions belong to the menu while it is open: the selected fixture stays. Escape gives the frame back to the fixture, also when the library had it before.
  await key("Meta+k");
  const { x, y } = await spotOf(page, 1, UV_ADDRESS);
  await page.mouse.click(x, y);
  const block = widgetOf(page, "DMX map").getByRole("option", { name: `UV wash, 1/${UV_ADDRESS}, 4 channels`, exact: true });
  await expect(block).toHaveAttribute("aria-selected", "true");
  await key("Meta+o");
  const sent = await sentBy(page, async () => {
    for (const name of ["Backspace", "c", "m", "g", "w", "4"]) await key(name);
    await settled(page);
  });
  expect(sent.map(nameOf), "the keys of the actions while the menu is open").toEqual([]);
  await expect(menu).toHaveCount(1);
  await expectFrame(entry("Open…"), "the frame stays in the menu");
  await key("Escape");
  await expectFrame(block, "after Escape with a selected fixture");
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "the UV wash stays");

  // 3. The arrows, and Command B in the menu. Enter opens the selector, and he selects nothing.
  const select = await giveSelector(page);
  await expectOutput(ENGINE, GARAGE_OUTPUT, LIT, "before the keys");
  // The value is held, so New and Open ask: the key shows Confirm with the frame on it, Escape takes it back, and a second Escape closes the menu. The menu shows the keys.
  for (const [press, row, confirm, shows] of [["Meta+n", "New…", "Confirm New", "⌘N"], ["Meta+o", "Open…", "Confirm Open", "⌘O"]] as const) {
    await key(press);
    await expectFrame(entry(confirm), `after ${press}`);
    await key("Escape");
    await expect(entry(row), `Escape takes ${confirm} back`).toContainText(shows);
    await key("Escape");
    await expect(menu).toHaveCount(0);
  }
  await key("Meta+o");
  await key("Escape");
  await expectFrame(entry("Open…"), "after Command O and Escape on its Confirm");
  for (const lit of [REST, LIT]) {
    await key("Meta+b");
    await expectOutput(ENGINE, GARAGE_OUTPUT, lit, "Command B in the menu");
  }
  for (const [arrow, control] of [["ArrowUp", entry("Open the Garage example…")], ["ArrowUp", entry("New…")], ["ArrowDown", entry("Open the Garage example…")], ["ArrowDown", entry("Open…")], ["ArrowDown", entry("Save as…")]] as const) {
    await key(arrow);
    await expectFrame(control, `after ${arrow}`);
  }
  expect((await select(() => key("Enter"), null)).title).toBe("Save garage as");
  await expect(menu, "the press on Save as closed the menu").toHaveCount(0);
  // Save as does not ask: its key opens the selector at once.
  expect((await select(() => key("Shift+Meta+s"), null)).title).toBe("Save garage as");
  await expect(menu).toHaveCount(0);
  await key("Meta+o");
  await expect(entry("Confirm Open")).toBeFocused();
  await key("Escape");
  await expect(entry("Save as…")).toContainText("⇧⌘S");
  await key("ArrowDown");
  await expectFrame(entry("Save as…"), "after an arrow down from Open");

  // 4. The first recent show, with the arrow and Enter. The output of the garage show is not in it.
  await key("ArrowDown");
  await expectFrame(recent.first(), "after an arrow down from Save as");
  await key("Enter");
  await expect(menu, "the held value asks for a second press").toHaveCount(1);
  await key("Enter");
  await expect(menu).toHaveCount(0);
  await expectShow(page, basename(file("Open air"), ".bossylights"), "after Enter on a recent show");
  expect(await patchOf(ENGINE)).toEqual([]);
  // Nothing is held and nothing plays: Command O opens the selector at once. For the recent shows he opens the menu with its button.
  expect((await select(() => key("Meta+o"), null)).title).toBe("Open a show file");
  await expect(menu).toHaveCount(0);
  await page.getByRole("button", { name: "File", exact: true }).focus();
  await key("Enter");
  await expect(recent.first()).toHaveText("garage");
  for (const control of [entry("New…"), entry("Open the Garage example…"), entry("Open…"), entry("Save as…"), recent.first()]) {
    await key("ArrowDown");
    await expectFrame(control, "on the way back to garage");
  }
  await key("Enter");
  await expectShow(page, "garage", "back in the garage show");
  await expectOutput(ENGINE, GARAGE_OUTPUT, REST, "the garage show at rest: the held value is gone");
});
