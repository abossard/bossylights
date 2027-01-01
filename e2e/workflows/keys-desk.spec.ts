import { readFileSync, writeFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { query, send } from "../api";
import { actionOf, middleOf, openDesk, showLayout, widgetOf } from "../desk";
import { expect, GARAGE, test } from "../engine";
import { settled } from "../settled";

const MOVER = 1;
const SONG = "Dawn";

test.use({
  show: async ({}, use, info) => {
    const path = info.outputPath("keys.bossylights");
    // 120 BPM: a bar has 2 s, and bar 1 is at 1 s.
    const song = { path: "/no/song.mp3", hash: "0a".repeat(32), title: SONG, artist: "ADAPT", length: 200_000, grids: { virtualdj: { bar_1_ms: 1000, period_ms: 500 } } };
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), songs: [song] }));
    await use(path);
  },
});

type Picture = Awaited<ReturnType<typeof query>>;
/** An action of the dock: its name, its key as the dock shows it and as the browser names it, and what it changes in the engine. */
interface Action { name: string; sign: string; key: string; changes: (picture: Picture) => unknown }
const LATER: Action = { name: "1 bar later", sign: "→", key: "ArrowRight", changes: ({ open_song }) => open_song.playhead };
const STOP: Action = { name: "Stop", sign: "X", key: "x", changes: ({ state }) => state.plays };
const TO_CUE: Action = { name: "Go to cue", sign: "⏎", key: "Enter", changes: ({ state }) => state.plays };
const HIGHLIGHT: Action = { name: "Highlight", sign: "H", key: "h", changes: ({ lit }) => lit.highlight.length };

const click = (widget: string, name: string | RegExp, role: "button" | "slider" | "searchbox" | "textbox" | "tab" | "option" = "button") => async (page: Page) => {
  const { x, y } = await middleOf(widgetOf(page, widget).getByRole(role, { name, exact: true }).first());
  await page.mouse.click(x, y);
};
const head = (widget: string) => (page: Page) => widgetOf(page, widget).getByRole("heading").first().click();
const selectRunning = click("Running", /^Select /);
/** Goes with Tab to the part with the widget Actions. */
const tabToDock = async (page: Page) => {
  const isThere = () => page.evaluate(() => document.activeElement?.closest(".f-dock") !== null && document.activeElement !== document.body);
  for (let presses = 0; presses < 20 && !(await isThere()); presses += 1) await page.keyboard.press("Tab");
  expect(await isThere(), "Tab reaches the dock").toBe(true);
};

/** Where the operator is before he presses the key, and whether the key is then for the action. */
const PLACES: readonly { screen: string; where: string; go: (page: Page) => Promise<void>; action: Action; works: boolean }[] = [
  { screen: "Song", where: "after a click on the song", go: click("Song list", SONG), action: LATER, works: true },
  { screen: "Song", where: "after a click on a button of the dock", go: click("Actions", "To the start"), action: LATER, works: true },
  { screen: "Song", where: "after a click on the Grand Master", go: click("Grand Master", "Grand Master", "slider"), action: LATER, works: true },
  { screen: "Song", where: "after a click on Phases", go: head("Phases"), action: LATER, works: true },
  { screen: "Song", where: "after a click on the Timeline", go: head("Timeline"), action: LATER, works: true },
  { screen: "Song", where: "in the search", go: click("Song list", "Search the songs", "searchbox"), action: LATER, works: false },
  { screen: "Song", where: "on a button of the dock, with Tab", go: tabToDock, action: LATER, works: false },
  { screen: "Show", where: "on a button of the dock, with Tab", go: tabToDock, action: TO_CUE, works: false },
  { screen: "Show", where: "in the search", go: async (page) => { await selectRunning(page); await click("Library", "Search the Library", "searchbox")(page); }, action: STOP, works: false },
  { screen: "Show", where: "after a click on the cue stack that plays", go: selectRunning, action: STOP, works: true },
  { screen: "Programmer", where: "after a click on Programmer values", go: head("Programmer values"), action: HIGHLIGHT, works: true },
  { screen: "Programmer", where: "in the search", go: (page) => widgetOf(page, "Selection").getByPlaceholder(/^Numbers/).click(), action: HIGHLIGHT, works: false },
];

test("the keys of the dock: a key that the dock shows works, at each place of the screen, and the dock does not show a key that the place uses itself", async ({ page, engine: ENGINE }) => {
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  await openDesk(page, ENGINE, "Song");
  await click("Song list", SONG)(page);
  for (const { screen, where, go, action, works } of PLACES) {
    await test.step(`${screen}, ${where}: ${action.name}`, async () => {
      await showLayout(page, screen);
      await go(page);
      await settled(page);
      const now = async () => action.changes(await query(ENGINE));
      const before = await now();
      const line = actionOf(page, action.name).getByText(new RegExp(`^${action.sign}( ·|$)`));
      await expect.soft(line, `${screen}, ${where}: the dock ${works ? "shows" : "does not show"} ${action.sign}`).toBeVisible({ visible: works, timeout: 2000 });
      await page.keyboard.press(action.key);
      await settled(page);
      if (works) expect.soft(await now(), `${screen}, ${where}: ${action.sign} works`).not.toEqual(before);
      else expect.soft(await now(), `${screen}, ${where}: ${action.sign} does nothing in the engine`).toEqual(before);
    });
  }
});

const intensityTab = (page: Page) => widgetOf(page, "Channels").getByRole("tab", { name: "Intensity", exact: true });
const inOrder = (...steps: readonly ((page: Page) => Promise<void>)[]) => async (page: Page) => { for (const step of steps) await step(page); };

/** What the operator does before he types into a value field, and what has the frame after Enter. Left out: nothing has it. */
const FIELDS: readonly { field: string; screen: string; go: (page: Page) => Promise<void>; text: string; frame?: (page: Page) => Locator; stays?: (page: Page) => Locator }[] = [
  { field: "Type a value, after a press on a tab of Channels", screen: "Programmer", go: inOrder(click("Selection", "Mover", "option"), click("Channels", "Intensity", "tab")), text: "20", stays: intensityTab },
  { field: "Type a value, with the keys on a fixture", screen: "Programmer", go: inOrder(click("Selection", "Haze", "option"), (page) => page.keyboard.press("ArrowLeft")), text: "30", frame: (page) => widgetOf(page, "Selection").getByRole("option", { name: "Mover", exact: true }) },
  { field: "Select fixtures by their numbers", screen: "Programmer", go: click("Selection", "Select fixtures by their numbers", "textbox"), text: "1" },
  { field: "New address", screen: "Patch", go: inOrder(click("DMX map", /^UV wash/, "option"), click("Actions", "Move")), text: "1/200" },
  { field: "Address in the list of the DMX map", screen: "Patch", go: inOrder((page) => widgetOf(page, "DMX map").getByRole("radio", { name: "List", exact: true }).click(), (page) => widgetOf(page, "DMX map").getByTitle("1/1", { exact: true }).dblclick()), text: "1/300" },
  { field: "Address in Fixture details", screen: "Patch", go: click("Fixture details", "Address", "textbox"), text: "1/400" },
];

test("after Enter in a value field the frame is on the thing that had it before the field, and after a press with the mouse nothing has it: a second Enter opens nothing", async ({ page, engine: ENGINE }) => {
  // With an intensity from the start, no tab gets a new mark, so no tab is made again under the frame.
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  await openDesk(page, ENGINE, "Programmer");
  for (const { field, screen, go, text, frame, stays } of FIELDS) {
    await test.step(field, async () => {
      await showLayout(page, screen);
      await go(page);
      await settled(page);
      await page.keyboard.type(text);
      await expect(page.locator("input:focus"), `${field}: the field has the text`).toHaveValue(text);
      for (const enter of ["Enter", "a second Enter"]) {
        await page.keyboard.press("Enter");
        await settled(page);
        if (frame) await expect.soft(frame(page), `${field}: the frame after ${enter}`).toBeFocused({ timeout: 500 });
        else await expect.soft(page.locator(":focus-visible"), `${field}: no frame after ${enter}`).toHaveCount(0, { timeout: 500 });
        if (stays) await expect.soft(stays(page), `${field}: the tab after ${enter}`).toHaveAttribute("aria-selected", "true", { timeout: 500 });
      }
    });
  }
});
