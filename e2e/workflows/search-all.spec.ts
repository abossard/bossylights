import { expect, test } from "../engine";
import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { framePeriod, query, sent } from "../api";
import { barOf, programmerOf, selectFixture, showFader, useLayout } from "../layout";
import { afterEngine, settled } from "../settled";

// SEARCH-ALL (owner feedback 3, point 9: "as in Rider"; R62, R71): the operator presses Shift 2 times anywhere in the desk, types parts of a song
// title, and opens the song with Enter in the layout Song, with its Playhead at the start. The box takes the keys, and Blackout stays usable.

const OUTPUT = 12;
/** The dimmer channels of the Mover, 1/6 and 1/14. */
const SPOT = 6;
const WASH = 14;

/** The double-click time of macOS with no change by the user. */
const DOUBLE_CLICK_MS = 500;

/** The songs of the show, in the order of the Song list: the title, the grids, and the Tempo that the row of the song shows in Search all. */
const SONGS = [
  { title: "Cola (Extended Remix)", grids: {}, marks: [] },
  { title: "Purple Hat (Extended Remix)", grids: { analysis: 468.75 }, marks: ["Tempo128"] },
  { title: "Purple Rain (Live)", grids: { tag: 500 }, marks: ["Tempo120"] },
  { title: "Purple Hat (Radio Edit)", grids: { virtualdj: 480 }, marks: ["Tempo125"] },
  // More songs with one word than the box has room for.
  ...Array.from({ length: 40 }, (_, index) => ({ title: `Warmup ${index + 1}`, grids: {}, marks: [] })),
];
/** The places of the songs with the word Warmup. */
const WARMUPS = SONGS.flatMap(({ title }, place) => (title.startsWith("Warmup") ? [place] : []));

const levels = async (engine: string) => {
  const { bytes } = await sent(engine, OUTPUT);
  return [bytes[SPOT - 1], bytes[WASH - 1]];
};
const FULL = [255, 255];
const DARK = [0, 0];

const boxOfSearch = (page: Page) => page.getByRole("dialog", { name: "Search all", exact: true });
const fieldOf = (page: Page) => boxOfSearch(page).getByRole("searchbox", { name: "Search all", exact: true });
const rowsOf = (page: Page) => boxOfSearch(page).getByRole("list", { name: "Songs", exact: true }).getByRole("listitem");

async function shiftTwice(page: Page) {
  await page.keyboard.press("Shift");
  await page.keyboard.press("Shift");
}

async function openBox(page: Page, where: string) {
  await shiftTwice(page);
  await expect(boxOfSearch(page), `Shift 2 times opens Search all ${where}`).toBeVisible();
  await expect(fieldOf(page), `the field of Search all has the focus ${where}`).toBeFocused();
}

async function noBox(page: Page, where: string) {
  await settled(page);
  await expect(boxOfSearch(page), where).toHaveCount(0);
}

/** The rows show the songs at `places`, in this order, each with its Tempo and the reason why it has no phases, and the row of `selected` is the selected one. */
async function checkRows(page: Page, places: number[], selected: number, where: string) {
  const rows = rowsOf(page);
  await expect(rows.locator(".k-label"), `the songs of Search all ${where}`).toHaveText(places.map((place) => SONGS[place].title));
  for (const [index, place] of places.entries()) {
    const row = rows.nth(index);
    await expect(row.locator(".k-status"), `the Tempo of ${SONGS[place].title} ${where}`).toHaveText(SONGS[place].marks);
    await expect(row.getByRole("img"), `the phases of ${SONGS[place].title} ${where}`).toHaveAccessibleName("No phases");
    await expect(row.getByRole("button"), `the selection ${where}`).toHaveAttribute("aria-current", String(place === selected));
  }
}

/** The texts of the box that are smaller than the size token `--text-sm`, and the number of texts that it read. */
const smallTexts = (page: Page) =>
  boxOfSearch(page).evaluate((box) => {
    const least = Number.parseFloat(getComputedStyle(box).getPropertyValue("--text-sm"));
    const texts = [...box.querySelectorAll("*")].filter((element) => element.tagName === "INPUT" || [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()));
    return { read: texts.length > 0, least: least > 0, small: texts.filter((element) => !(Number.parseFloat(getComputedStyle(element).fontSize) >= least)).map((element) => element.outerHTML) };
  });

/** The engine takes no request of the page from `hold` to `free`, as when it adds a large folder: it opens a song after that. Its pictures go on. */
async function busyEngine(page: Page, engine: string) {
  let busy = false;
  const waiting: Array<() => void> = [];
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    client.onMessage((message) => {
      if (busy) waiting.push(() => server.send(message));
      else server.send(message);
    });
  });
  return {
    hold: () => { busy = true; },
    free: () => {
      busy = false;
      waiting.splice(0).forEach((send) => send());
    },
  };
}

const openSongNow = async (engine: string) => {
  const { song, playhead, runs } = (await query(engine)).open_song;
  return { song, playhead, runs };
};

test.describe("Search all", () => {
  test.use({
    show: async ({ show, network }, use) => {
      const device = await network.plug("LED Matrix line 1");
      const rig = JSON.parse(readFileSync(show, "utf8"));
      rig.outputs = [{ id: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, rate: "30", universes: { first: 1, count: 1 } }];
      rig.songs = SONGS.map(({ title, grids }, place) => ({
        path: `/music/${place}.mp3`,
        hash: String(place + 1).padStart(64, "0"),
        title,
        length: 180,
        grids: Object.fromEntries(Object.entries(grids).map(([source, period_ms]) => [source, { bar_1_ms: 0, period_ms }])),
      }));
      writeFileSync(show, JSON.stringify(rig));
      await use(show);
    },
  });

  // The clock stops the page time, so 2 presses of Shift are inside the double-click time under each load.
  test("Shift 2 times finds a song by parts of its title and opens it in Song, while the lights stay and Blackout stays usable", { tag: ["@SEARCH-ALL"] }, async ({ page, engine, clock }) => {
    const requests = await busyEngine(page, engine);
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect((await query(engine)).show, "the engine opens the show with the songs").toBe("Kept");
    await useLayout(page, "Programmer");
    await afterEngine(() => levels(engine), { message: "The Mover before the programmer" }).toEqual(DARK);
    const programmer = programmerOf(page);
    await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
    await showFader(page, "Intensity");
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await afterEngine(() => levels(engine), { message: "The Mover at full in the programmer" }).toEqual(FULL);

    await openBox(page, "in Programmer");
    await expect(boxOfSearch(page)).toContainText("Type a part of a song title.");
    await page.keyboard.press("Enter");
    await settled(page);
    await expect(boxOfSearch(page), "Enter with no word keeps the box").toBeVisible();
    await expect(rowsOf(page), "the box with no word shows no song").toHaveCount(0);
    expect((await openSongNow(engine)).song, "Enter with no word opens no song").toBeNull();

    await page.keyboard.down("Space");
    await settled(page);
    expect(await levels(engine), "Space in the field of Search all is no Blackout").toEqual(FULL);
    await page.keyboard.up("Space");
    await boxOfSearch(page).getByText("Type a part of a song title.").click();
    await page.keyboard.down("Space");
    await settled(page);
    expect(await levels(engine), "Space after a press on the text of Search all is no Blackout").toEqual(FULL);
    await page.keyboard.up("Space");
    await page.keyboard.type("rain");
    await checkRows(page, [2], 2, "for a word after a press on the text of the box");
    await page.keyboard.press("Escape");
    await noBox(page, "Escape closes the box");
    await expect(barOf(page).getByRole("button", { name: "Programmer", exact: true }), "Escape keeps the view").toHaveAttribute("aria-pressed", "true");

    await openBox(page, "after Escape");
    const blackout = barOf(page).getByRole("button", { name: /^Blackout/ });
    await blackout.click();
    await noBox(page, "a press outside the box closes it");
    await afterEngine(() => levels(engine), { message: "The press on Blackout outside the box also does its work" }).toEqual(DARK);
    await blackout.click();
    await afterEngine(() => levels(engine), { message: "Blackout off" }).toEqual(FULL);

    requests.hold();
    await openBox(page, "while the engine adds a large folder");
    await page.keyboard.type("rain");
    await checkRows(page, [2], 2, "while the engine adds a large folder");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(boxOfSearch(page), "Escape closes the box before the song opens").toHaveCount(0);
    await openBox(page, "before the song opens");
    await page.keyboard.type("hat");
    requests.free();
    await settled(page);
    expect(await openSongNow(engine), "the engine opens the song after the folder").toEqual({ song: 2, playhead: 0, runs: false });
    await expect(barOf(page).getByRole("button", { name: "Programmer", exact: true }), "a song that opens after Escape keeps the view").toHaveAttribute("aria-pressed", "true");
    await checkRows(page, [1, 3], 1, "after the song of the box before it opened");
    await expect(fieldOf(page), "the open box keeps the keys").toBeFocused();
    await page.keyboard.press("Escape");
    await noBox(page, "Escape closes the box");

    await openBox(page, "after Blackout");
    await page.keyboard.type("hat purple");
    await checkRows(page, [1, 3], 1, "for the words hat purple");
    await fieldOf(page).fill("purple");
    await checkRows(page, [1, 2, 3], 1, "for the word purple");
    for (const [key, selected] of [["ArrowDown", 2], ["ArrowUp", 1], ["ArrowDown", 2], ["ArrowDown", 3]] as const) {
      await page.keyboard.press(key);
      await checkRows(page, [1, 2, 3], selected, `after ${key}`);
    }
    expect(await smallTexts(page), "no text of the box is below --text-sm").toEqual({ read: true, least: true, small: [] });
    await page.keyboard.press("Enter");
    await noBox(page, "Enter closes the box");
    await expect(barOf(page).getByRole("button", { name: "Song", exact: true }), "Enter shows the layout Song").toHaveAttribute("aria-pressed", "true");
    const opened = page.getByLabel("Open song", { exact: true });
    await expect(opened).toContainText(SONGS[3].title);
    await expect(opened.getByRole("timer", { name: "Playhead", exact: true }), "the Playhead is at the start").toHaveText(/^\s*0:00(\.0+)?\s*$/);
    expect(await openSongNow(engine)).toEqual({ song: 3, playhead: 0, runs: false });
    expect(await levels(engine), "opening a song keeps the lights").toEqual(FULL);

    await page.keyboard.press("Shift");
    await page.keyboard.press("Shift+Q");
    await page.keyboard.press("Shift");
    await noBox(page, "Shift, Shift+Q, Shift keeps the box closed");
    await page.keyboard.press("Shift");
    await expect(boxOfSearch(page), "one more Shift opens the box").toBeVisible();
    await page.keyboard.press("Escape");
    await noBox(page, "Escape closes the box");

    await page.keyboard.press("Shift");
    await clock.advance(2 * DOUBLE_CLICK_MS);
    await page.keyboard.press("Shift");
    await noBox(page, "2 presses of Shift that are far apart keep the box closed");
    await page.keyboard.press("Escape");

    await openBox(page, "in Song");
    await page.keyboard.type("warmup");
    await expect(rowsOf(page)).toHaveCount(WARMUPS.length);
    await page.keyboard.press("ArrowUp");
    await expect(rowsOf(page).last().getByRole("img"), "Up on the first song selects the last one, and its phases show too").toBeInViewport();
    await expect(rowsOf(page).first(), "the box has less room than the songs with the word warmup").not.toBeInViewport();
    const place = (await rowsOf(page).last().boundingBox())!;
    await clock.advance(await framePeriod(engine));
    await settled(page);
    expect(await rowsOf(page).last().boundingBox(), "a new engine frame keeps the scrolled songs at their place").toEqual(place);
    await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
    await noBox(page, "a press on the last song closes the box");
    await expect(opened).toContainText(SONGS[WARMUPS.at(-1)!].title);

    await openBox(page, "after a press on the last song");
    await page.keyboard.type("rain");
    await checkRows(page, [2], 2, "for the word rain");
    await rowsOf(page).getByRole("button").click();
    await noBox(page, "a press on a song closes the box");
    await expect(opened).toContainText(SONGS[2].title);
    expect((await openSongNow(engine)).song).toBe(2);

    await openBox(page, "after a press on a song");
    await page.keyboard.type("zebra");
    await expect(boxOfSearch(page)).toContainText("No song has these words in its title.");
    await expect(rowsOf(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await settled(page);
    await expect(boxOfSearch(page), "Enter with no match keeps the box").toBeVisible();
    expect((await openSongNow(engine)).song, "Enter with no match changes nothing").toBe(2);
    expect(await levels(engine), "the lights are as before the search").toEqual(FULL);
  });
});
