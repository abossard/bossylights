import { copyFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { query, send } from "../api";
import { actionOf, type Area, expectWhole, middleOf, openDesk, showLayout, storeLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterPicture } from "../settled";

const MOVER = 1;
const SONG = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";
const STACK = "Violet Movers slow pulse";
const OWN = "Widths";

test.use({ songData: async ({}, use, info) => use(info.outputPath("support")) });

/** No part of the text of `parts` is cut, neither at the side nor at the bottom. */
async function complete(parts: Locator, why: string) {
  await expect(parts.first(), why).toBeVisible();
  await expect.poll(() => parts.evaluateAll((all) => all.filter((part) => part.scrollWidth > part.clientWidth + 1 || part.scrollHeight > part.clientHeight + 1).map((part) => part.textContent)), why).toEqual([]);
}

/** The rows of Running that are in view from their top to their bottom. */
const completeRows = (running: Locator) => running.getByRole("list", { name: "Running cue stacks" }).getByRole("listitem").evaluateAll((rows) => rows.filter((row) => {
  let list = row.parentElement!;
  while (!/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement!;
  return row.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 0.5;
}).length);

/** With 6 cue stacks that play and 1 that the Programmer overrides, at each window size: a narrow Running shows each name and the word Overridden completely, and in the layout Show 4 cue stacks are in view. */
async function namesAtEachWindow(page: Page, engine: string) {
  const level = (fixture: number) => send(engine, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } });
  for (const [at, name] of ["The Pull 130", "Blue Circle Mover", "Warm wash on all bars", "Intensity Mover", "Haze"].entries()) {
    expect(await level(at + 2)).toHaveProperty("Grabbed");
    expect(await send(engine, "Record")).toHaveProperty("Started");
    expect(await send(engine, { SetName: { stack: at + 2, name } })).toBe("Accepted");
    // The first of these has 5 cues.
    for (let cue = 2; at === 0 && cue <= 5; cue++) {
      expect(await level(at + 2)).toHaveProperty("Grabbed");
      expect(await send(engine, { RecordCue: { stack: 2 } })).not.toHaveProperty("Refused");
    }
    expect(await send(engine, { Release: { target: null, fade: 0 } })).toBe("Accepted");
  }
  expect(await level(3)).toHaveProperty("Grabbed");
  await storeLayout(engine, OWN, [{ widget: "running", at: [0, 0, 4, 11] }]);
  await showLayout(page, OWN);
  const running = widgetOf(page, "Running");
  for (const window of WINDOWS) {
    await page.setViewportSize(window);
    await expect(running.getByRole("list", { name: "Running cue stacks" }).getByRole("listitem")).toHaveCount(8);
    await complete(running.locator(".s-run b"), `the names in Running at ${window.width}`);
    const second = running.getByRole("listitem", { name: "Blue Circle Mover", exact: true }).locator("small");
    await expect(second, `the second line at ${window.width}`).toContainText("Overridden by: the Programmer");
    const cut = await second.evaluate((small) => {
      const brief = small.querySelector<HTMLElement>("[data-says]")!;
      // The short form is a pseudo element, so its words cannot be measured one by one.
      if (brief.offsetParent !== null) return small.scrollWidth > small.clientWidth + 1;
      const text = document.createTreeWalker(small, NodeFilter.SHOW_TEXT, (node) => (node.textContent ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)).nextNode()!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, "Overridden".length);
      const lines = new Set([...range.getClientRects()].map(({ top }) => top)).size;
      return lines !== 1 || range.getBoundingClientRect().right > small.getBoundingClientRect().right + 0.5;
    });
    expect(cut, `the word Overridden is complete at ${window.width}`).toBe(false);
    // A narrow widget has the count of the cues as 2/5.
    const cues = running.getByRole("listitem", { name: "The Pull 130", exact: true }).locator("small > span");
    await expect(cues.first(), `the count of the cues at ${window.width}`).toBeVisible({ visible: window.width === 1728 });
    await expect(cues.first()).toHaveText(/^Cue \d of 5/);
    await expect(cues.last()).toBeVisible({ visible: window.width !== 1728 });
    await expect(cues.last()).toHaveAttribute("data-says", /^\d\/5/);
  }
  await showLayout(page, "Show");
  for (const window of WINDOWS) {
    await page.setViewportSize(window);
    await expect.poll(() => completeRows(running), `the complete rows of Running at ${window.width}`).toBeGreaterThanOrEqual(4);
    await complete(running.locator(".s-run b"), `the names in Running of Show at ${window.width}`);
    await expect(widgetOf(page, "Cue stack").getByRole("button", { name: /^Record as cue/ }), `Record is in view at ${window.width}`).toBeInViewport({ ratio: 1 });
    await expectWhole(page, ["Button settings"]);
    await page.screenshot({ path: resolve("harness/out/ui", `t328-show-${window.width}.png`) });
  }
  await longNamesOnButtons(page, engine);
}

/** 2 names that differ only in 1 word near the start, and the name of a cue stack with 5 cues. */
const LONG = [[4, "Dance floor amber for the last long breakdown"], [5, "Dance floor blue for the last long breakdown"], [2, "Dawn cyan heads and red wash with rainbow"]] as const;

/** The window of the app at 1280 x 800 has its title bar, so the page of the desk has 1280 x 772. */
const SMALL = [{ width: 1280, height: 772 }, { width: 1728, height: 1084 }];

/** A long name on a page button that is 1 cell high: its start is in view, on 2 lines at most, the second line of the button is complete, and the picture has a third of the button or more. */
async function longNamesOnButtons(page: Page, engine: string) {
  // A cue stack whose name has its fixture does not say the fixture again in Running, so 4 rows are in view.
  const running = widgetOf(page, "Running");
  for (const [stack, now] of [[3, "Blue Circle Mover"], [4, "Warm wash on all bars"], [5, "Intensity Mover"], [6, "Haze"]] as const) {
    const fixture = await running.getByRole("listitem", { name: now, exact: true }).locator(".s-run i").innerText();
    expect(await send(engine, { SetName: { stack, name: `Cyan ${fixture}` } })).toBe("Accepted");
    const row = running.getByRole("listitem", { name: `Cyan ${fixture}`, exact: true });
    await expect(row.locator(".s-run i"), "the fixture is in the name already").toHaveCount(0);
    await expect(row.locator(".s-run")).toHaveAttribute("title", new RegExp(`^Cyan ${fixture} · ${fixture}`));
  }
  for (const window of SMALL) {
    await page.setViewportSize(window);
    await expect.poll(() => completeRows(running), `the complete rows of Running at ${window.width} x ${window.height}`).toBeGreaterThanOrEqual(4);
    await page.screenshot({ path: resolve("harness/out/ui", `t329-running-${window.width}.png`) });
  }
  for (const [stack, name] of LONG) expect(await send(engine, { SetName: { stack, name } })).toBe("Accepted");
  await widgetOf(page, "Page").locator('.s-cell[data-kind="button"]').first().click({ button: "right" });
  for (const window of SMALL) {
    await page.setViewportSize(window);
    const buttons = widgetOf(page, "Page").locator('.s-cell[data-kind="button"]');
    await expect(buttons.filter({ hasText: LONG[0][1] })).toHaveAttribute("title", LONG[0][1]);
    await expect.poll(() => buttons.evaluateAll((all) => all.flatMap((button) => {
      const [name, says] = [button.querySelector<HTMLElement>(".s-label b")!, button.querySelector<HTMLElement>(".s-label small")!];
      const [cell, label, start, end] = [button, name.parentElement!, name, says].map((part) => part.getBoundingClientRect());
      const line = Number.parseFloat(getComputedStyle(name).lineHeight);
      const wrong = [
        start!.top < cell!.top && "the start of the name is not in view",
        name.clientHeight > 2 * line + 1 && "more than 2 lines",
        says.textContent && (says.scrollWidth > says.clientWidth + 1 || says.scrollHeight > says.clientHeight + 1 || end!.bottom > cell!.bottom) && "the second line is cut",
        label!.top - cell!.top < cell!.height / 3 && `the picture has ${Math.round(label!.top - cell!.top)} of ${Math.round(cell!.height)}`,
      ].filter(Boolean);
      return wrong.length ? [`${name.textContent}: ${wrong.join(", ")} (${Math.round(cell!.width)} x ${Math.round(cell!.height)})`] : [];
    })), `the page buttons at ${window.width}`).toEqual([]);
    await page.screenshot({ path: resolve("harness/out/ui", `t329-names-${window.width}.png`) });
    await expectWhole(page, ["Button settings"]);
  }
}

/** 1 widget at a width at which the operator had it, and what he must read there. */
const WIDTHS: readonly { title: string; widget: string; name: string; at: Area; shows: (page: Page, engine: string) => Promise<void>; after?: (page: Page, engine: string) => Promise<void>; picture: string }[] = [
  {
    title: "Running shows the name and the reason completely", widget: "running", name: "Running", at: [0, 0, 5, 14], picture: "3-running",
    shows: async (page) => {
      const running = widgetOf(page, "Running");
      await expect(running.getByRole("listitem", { name: STACK, exact: true })).toContainText("Group Violet Movers: no fixtures");
      await expect(running.getByRole("listitem", { name: /^Song / })).toBeVisible();
      await complete(running.locator(".s-run :is(b, small)"), "the names and the reasons in Running");
      const column = (await running.locator(".s-level").boundingBox())!;
      const number = (await running.locator(".s-level .k-fader-value").boundingBox())!;
      expect(number.x + number.width, "the intensity is in its column").toBeLessThanOrEqual(column.x + column.width + 0.5);
    },
    after: (page, engine) => namesAtEachWindow(page, engine),
  },
  { title: "FX preview shows its list, Arrange and Stop completely", widget: "fxPreview", name: "FX preview", at: [0, 0, 7, 12], picture: "5-fx-preview", shows: (page) => expectWhole(page, ["FX preview"]) },
  {
    title: "Found has its button over its text", widget: "connections", name: "Connections", at: [0, 0, 16, 7], picture: "7-found",
    shows: async (page, engine) => {
      // The widget gets narrow while it shows, as when Map controls opens.
      await storeLayout(engine, OWN, [{ widget: "connections", at: [0, 0, 8, 7] }]);
      await expect.poll(async () => (await widgetOf(page, "Connections").boundingBox())!.width).toBeLessThan(600);
      const found = widgetOf(page, "Connections").getByRole("region", { name: "Found on the network", exact: true });
      await expect(found).toContainText("No other devices found");
      const button = (await found.getByRole("button", { name: "Search again", exact: true }).boundingBox())!;
      const words = (await found.getByText("No other devices found").boundingBox())!;
      expect(button.y + button.height, "the button ends above the text").toBeLessThanOrEqual(words.y + 0.5);
    },
  },
  {
    title: "Record live says the song first", widget: "timeline", name: "Timeline", at: [0, 0, 13, 10], picture: "6-record-live",
    shows: async (page) => {
      const timeline = widgetOf(page, "Timeline");
      await timeline.getByRole("button", { name: "Record live", exact: true }).click();
      await expect(timeline.getByRole("status")).toHaveText(/^Purple Hat/);
    },
  },
];

for (const { title, widget, name, at, shows, after, picture } of WIDTHS) test(`at a width that the operator had, ${title}`, async ({ page, engine: ENGINE, clock }, info) => {
  const group = { Group: { group: "Violet Movers" } };
  // A cue stack on a group that has no fixtures any more.
  expect(await send(ENGINE, { SetGroup: { name: "Violet Movers", members: [{ Fixture: { fixture: MOVER } }] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: group, intensity: 65535 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  expect(await send(ENGINE, { SetName: { stack: 1, name: STACK } })).toBe("Accepted");
  expect(await send(ENGINE, { RemoveFromGroup: { group: "Violet Movers", fixtures: [MOVER] } })).toBe("Accepted");
  expect(await send(ENGINE, { Release: { target: null, fade: 0 } })).toBe("Accepted");
  expect(await send(ENGINE, { StopStack: { stack: 1 } })).toBe("Accepted");

  // A song with 1 take: while it plays, it starts the cue stack.
  const folder = info.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(resolve(".music"), SONG), join(folder, SONG));
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", () => [folder]);
  await page.addInitScript(() => { HTMLMediaElement.prototype.play = () => Promise.resolve(); });
  await openDesk(page, ENGINE, "Song");
  const [list, timeline] = [widgetOf(page, "Song list"), widgetOf(page, "Timeline")];
  await list.getByRole("button", { name: "Add songs", exact: true }).click();
  await list.getByRole("button", { name: "Select a folder…", exact: true }).click();
  await list.getByRole("group", { name: "Songs" }).getByRole("button").click();
  await timeline.getByRole("button", { name: "Record live", exact: true }).click();
  await actionOf(page, "To the start").click();
  await actionOf(page, "Play").click();
  await clock.advance(2000);
  await widgetOf(page, "Page").getByRole("option", { name: STACK, exact: true }).click();
  await clock.advance(4000);
  await actionOf(page, "Pause").click();
  await timeline.getByRole("button", { name: "Record live", exact: true }).click();
  expect(await send(ENGINE, "StopAll")).toBe("Accepted");
  await actionOf(page, "Play").click();
  await clock.advance(2000);
  expect(await send(ENGINE, { StartStack: { stack: 1, when: "Now", at_once: true, level: 255 } })).toHaveProperty("Started");
  await afterPicture(ENGINE, (picture) => picture.open_song?.runs, "the song plays").toBe(true);

  await storeLayout(ENGINE, OWN, [{ widget, at }]);
  await showLayout(page, OWN);
  await expect(widgetOf(page, name)).toBeVisible();
  await page.screenshot({ path: `harness/out/ui/t288/${picture}.png` });
  await shows(page, ENGINE);
  await after?.(page, ENGINE);
  await widgetOf(page, name).screenshot({ path: `harness/out/ui/t288/${picture}.png` });
});

test("a guide marks a free pad, the top bar says nothing while the engine answers, Escape closes an empty address field, and the dock says No beat", async ({ page, engine: ENGINE, midi, clock }) => {
  // A button on the page, at the place of the first pad.
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  expect(await send(ENGINE, { StopStack: { stack: 1 } })).toBe("Accepted");
  await openDesk(page, ENGINE, "I/O");

  await expect(page.getByText("connected", { exact: true }), "the top bar says nothing about a healthy engine").toBeHidden();
  await page.screenshot({ path: "harness/out/ui/t288/8-top-bar.png", clip: { x: 0, y: 0, width: 1440, height: 60 } });

  await actionOf(page, "Add network output").click();
  const title = page.getByRole("heading", { name: "New network output", exact: true });
  const address = page.getByRole("textbox", { name: "IP address", exact: true });
  await address.fill("12");
  await page.keyboard.press("Escape");
  await expect(address, "Escape takes a change back").toHaveValue("");
  await expect(title).toBeVisible();
  await address.click();
  await page.screenshot({ path: "harness/out/ui/t288/10-address.png" });
  await page.keyboard.press("Escape");
  await expect(title, "Escape in an empty field closes the form").toHaveCount(0);

  await midi.plug();
  await widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true }).click();
  await page.getByRole("button", { name: "Guides", exact: true }).click();
  await page.getByRole("button", { name: "Connect outputs and controllers", exact: true }).click();
  const guide = page.getByRole("region", { name: "Guide", exact: true });
  // The desk passes the steps that are done already. He skips the others up to the step of the FX.
  await expect(async () => {
    if (!(await guide.textContent())!.includes("6 of 7")) await guide.getByRole("button", { name: "Skip this step", exact: true }).click();
    await expect(guide).toContainText("6 of 7", { timeout: 1000 });
  }).toPass();
  // The Library and the Controller start closed in this layout.
  for (const part of ["Library", "Controller"]) {
    await expect(guide).toContainText(`(${part})`);
    await guide.getByRole("button", { name: "Show me", exact: true }).click();
  }
  await expect(guide).toContainText("Drag an FX from the Library onto a pad.");
  await expect(page.locator(".g-mark").filter({ hasText: "Drop here" })).toBeVisible();
  const taken = widgetOf(page, "Controller").getByRole("option").filter({ hasText: "Cue stack 1" });
  await expect.poll(async () => {
    const [mark, pad] = [await middleOf(page.locator(".g-mark").filter({ hasText: "Drop here" })), (await taken.boundingBox())!];
    return Math.abs(mark.x - (pad.x + pad.width / 2)) < pad.width / 2 && Math.abs(mark.y - (pad.y + pad.height)) < pad.height;
  }, "the mark is not on the pad that plays a button of the page").toBe(false);
  await page.screenshot({ path: "harness/out/ui/t288/4-free-pad.png" });
  await guide.getByRole("button", { name: "End guide", exact: true }).click();

  const dock = page.getByRole("button", { name: "Tap", exact: true });
  expect((await fetch(`http://${ENGINE}/test/os2l?time=${await clock.now()}`, { method: "POST", body: "\n" })).ok).toBe(true);
  await clock.advance(2300);
  await expect(dock, "with no beat").toContainText("No beat");
  await expect(dock).toContainText("VirtualDJ");
  await expect(dock, "no number of a tempo").not.toContainText(/\d/);
  // In the small window of the app, the words stay left of the arrow that selects the source.
  for (const window of SMALL) {
    await page.setViewportSize(window);
    const arrow = page.getByRole("button", { name: "Tempo source", exact: true });
    for (const words of ["No beat", "VirtualDJ"]) {
      const part = dock.getByText(words, { exact: true });
      await expect.poll(async () => (await part.boundingBox())!.x + (await part.boundingBox())!.width, `${words} at ${window.width}`).toBeLessThanOrEqual((await arrow.boundingBox())!.x + 0.5);
      await complete(part, `${words} at ${window.width}`);
    }
    await page.screenshot({ path: resolve("harness/out/ui", `t329-dock-${window.width}.png`) });
  }
  await dock.screenshot({ path: "harness/out/ui/t288/579-dock.png" });
  expect((await query(ENGINE)).state.clock.bpm_state).toBe("NoBeat");
});
