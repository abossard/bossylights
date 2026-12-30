import type { Page } from "@playwright/test";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { query, request, send } from "../api";
import { padAt } from "../controller";
import { litOf } from "../delta";
import { drag, middleOf, showLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterEngine, afterFrames } from "../settled";

/** In this time each output sends a frame of the last change. */
const NEXT_FRAMES_MS = 40;
/** By hand from the garage show: the Mover is at 1/1. Its dimmers are 1/6 and 1/14, and its Color macro at 1/21 rests at 5. */
const MOVER = 1;
const SONG = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";
const MOVER_FULL = { "1/1": 128, "1/3": 128, "1/6": 255, "1/14": 255, "1/21": 5, "1/31": 128, "1/33": 96 };

const start = (page: Page) => page.getByRole("region", { name: "Start", exact: true });
const tour = (page: Page) => page.getByRole("region", { name: "Tour", exact: true });
/** The middle of the mark with `word`: the operator presses where the mark is. The window draws a mark again when its control moves, so this reads until the mark stays. */
async function markAt(page: Page, word: string) {
  let at = { x: 0, y: 0 };
  await expect(async () => { at = await middleOf(page.locator(".t-mark").filter({ hasText: word })); }).toPass();
  return at;
}
/** The tour is at `step`, and the operator presses the control with the mark. */
async function press(page: Page, step: string) {
  await expect(tour(page)).toContainText(step);
  const { x, y } = await markAt(page, "Click");
  await page.mouse.click(x, y);
}

test("Tours: a new show opens with the ways to start, 3 of them end with light or a pad that works, the operator leaves 1 in the middle, and a show with content opens without them", async ({ page, engine: ENGINE, network, midi, clock, frames, show }) => {
  const strip = await network.plug("Strip");
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  // The garage show gets an output and a button for the Mover at full. It is the show file that the operator opens later.
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  expect(await send(ENGINE, { StopStack: { stack: 1 } })).toBe("Accepted");
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SHOW__", () => show);

  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await expect(widgetOf(page, "Page").getByRole("option", { name: "Cue stack 1", exact: true })).toBeVisible();
  await expect(start(page), "a show with content opens without the start view").toHaveCount(0);

  const fresh = (name: string) => request(ENGINE, { NewShow: { path: join(dirname(show), `${name}.bossylights`) } });
  expect(await fresh("Skipped")).toBe("Accepted");
  await expect(start(page).getByRole("button", { name: /^(Patch|Program|Connect|Aim|Build|Open) / })).toHaveText([/first fixture/, /without fixtures/, /outputs and controllers/, /a song/, /moving head/, /your own FX/, /import a patch/]);
  await page.keyboard.press("Escape");
  await expect(start(page)).toHaveCount(0);
  await page.reload();
  await expect(widgetOf(page, "Page")).toBeVisible();
  await expect(page.getByTestId("status")).toHaveText("connected");
  await expect(start(page), "after Skip it does not come back in this show").toHaveCount(0);

  // Patch your first fixture: from the library to the light.
  expect(await fresh("Club")).toBe("Accepted");
  await start(page).getByRole("button", { name: "Patch your first fixture", exact: true }).click();
  for (const step of ["1 of 8", "2 of 8", "3 of 8"]) await press(page, step);
  // He does something else, and the tour pauses.
  await expect(tour(page)).toContainText("4 of 8");
  await widgetOf(page, "DMX map").click({ position: { x: 200, y: 200 } });
  await expect(tour(page)).toContainText("The tour is paused");
  // The LED PAR has red, green and blue on its first channels.
  await widgetOf(page, "Fixture library").getByRole("button", { name: /^Equinox/ }).click();
  await widgetOf(page, "Fixture library").getByRole("option", { name: /LED PAR 56/ }).click();
  for (const step of ["4 of 8", "5 of 8"]) await press(page, step);
  await afterEngine(async () => (await query(ENGINE)).patch.length, "Add").toBe(1);
  await expect(tour(page)).toContainText("6 of 8");
  const fader = await markAt(page, "Drag up");
  await drag(page, fader, { x: fader.x, y: fader.y - 500 });
  // The colours: he adds the 10 colours and presses one. The LED PAR is at 1/391, where he pressed the map.
  await press(page, "7 of 8");
  await afterEngine(async () => (await query(ENGINE)).palettes.length, "Add 10 colours").toBe(10);
  await press(page, "8 of 8");
  await expect(tour(page)).toContainText("A lit fixture.");

  // Connect outputs and controllers: the light goes to a device, and a pad gets an FX.
  await tour(page).getByRole("button", { name: "Connect outputs and controllers", exact: true }).click();
  for (const step of ["1 of 7", "2 of 7"]) await press(page, step);
  await expect(tour(page)).toContainText("3 of 7");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  // A change of an output ends with its next frame.
  await afterEngine(async () => { await clock.advance(NEXT_FRAMES_MS); return (await query(ENGINE)).project.outputs.flatMap((output) => (output && "Kind" in output ? [output.Kind.universes] : [])); }, "the drag").toEqual([[1]]);
  await expect(tour(page)).toContainText("4 of 7");
  await afterFrames(frames.log, () => [391, 392, 393].map((channel) => litOf(1, strip.last()?.channels ?? [])[`1/${channel}`] ?? 0), "the first light at the device: the fixture is red").toEqual([255, 0, 0]);
  await expect(tour(page)).toContainText("Connect a MIDI controller");
  const controller = await midi.connect();
  for (const step of ["4 of 7", "5 of 7"]) await press(page, step);
  await controller.opened;
  await expect(tour(page)).toContainText("6 of 7");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  await expect(tour(page)).toContainText("7 of 7");
  controller.tap(padAt(1, 1));
  await afterEngine(async () => (await query(ENGINE)).state.plays.length, "the pad plays the FX").toBe(1);
  await expect(tour(page)).toContainText("A pad that starts an FX.");

  // He starts again from the line at the top, also in a show with content.
  await page.getByRole("button", { name: "Tours", exact: true }).click();
  await expect(start(page).getByRole("button", { name: "Patch your first fixture", exact: true })).toContainText("Done");
  await expect(start(page).getByRole("button", { name: "Program a song", exact: true })).toContainText("6 steps");
  await start(page).getByRole("button", { name: "Open a show or import a patch", exact: true }).click();
  await tour(page).getByRole("button", { name: "End tour", exact: true }).click();
  await expect(tour(page)).toHaveCount(0);
  await expect(page.locator(".t-mark")).toHaveCount(0);
  await showLayout(page, "Show");

  // Open a show or import a patch: the tour goes on in the show that he opens, and a button there gives light.
  expect(await fresh("Other")).toBe("Accepted");
  await start(page).getByRole("button", { name: "Open a show or import a patch", exact: true }).click();
  for (const step of ["1 of 5", "2 of 5"]) await press(page, step);
  await expect(start(page)).toHaveCount(0);
  await press(page, "5 of 5");
  await expect(tour(page)).toContainText("A page of buttons.");
  await expectStrip(MOVER_FULL, "the button of the show from the file");
});

test("Tours: the tours Aim a moving head, Program a song, Build your own FX and Program without fixtures mark each control in its place, up to an aimed moving head, a phase with an FX, a stored FX and a button that plays", async ({ page, engine: ENGINE, show }, info) => {
  const folder = info.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(resolve(".music"), SONG), join(folder, SONG));
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", () => [folder]);
  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Club.bossylights") } })).toBe("Accepted");
  const type = async (step: string, text: string) => {
    await expect(tour(page)).toContainText(step);
    const { x, y } = await markAt(page, "Type");
    await page.mouse.click(x, y);
    await page.keyboard.press("Meta+a");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  await start(page).getByRole("button", { name: "Aim a moving head", exact: true }).click();
  const steps = async (from: number, to: number, of: number) => { for (let step = from; step <= to; step += 1) await press(page, `${step} of ${of}`); };
  await steps(1, 6, 13);
  await expect(tour(page)).toContainText("7 of 13");
  const fader = await markAt(page, "Drag up");
  await drag(page, fader, { x: fader.x, y: fader.y - 500 });
  await steps(8, 13, 13);
  await expect(tour(page)).toContainText("A position palette.");
  await afterEngine(async () => (await query(ENGINE)).position_palettes.length, "Store").toBe(1);

  await tour(page).getByRole("button", { name: "Program a song", exact: true }).click();
  await steps(1, 5, 6);
  await expect(tour(page)).toContainText("6 of 6");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  await expect(tour(page)).toContainText("An FX on your drops.");

  await tour(page).getByRole("button", { name: "Build your own FX", exact: true }).click();
  await steps(1, 3, 5);
  await expect(tour(page)).toContainText("4 of 5");
  const mix = await markAt(page, "Select");
  await page.mouse.click(mix.x, mix.y);
  await page.getByRole("option", { name: "Mask", exact: true }).click();
  await press(page, "5 of 5");
  await expect(tour(page)).toContainText("A stored FX.");
  // The field with the name is open, with its whole text selected.
  await expect(widgetOf(page, "FX preview").getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  await page.keyboard.type("My rain");
  await page.keyboard.press("Enter");
  await expect(widgetOf(page, "FX library").getByRole("region", { name: "Stored", exact: true }).getByRole("button", { name: "My rain", exact: true })).toBeVisible();

  await tour(page).getByRole("button", { name: "All tours", exact: true }).click();
  await start(page).getByRole("button", { name: "Program without fixtures", exact: true }).click();
  for (const step of ["1 of 10", "2 of 10"]) await press(page, step);
  await type("3 of 10", "Movers");
  // The show has its colours already, so the tour goes on after the name.
  await page.screenshot({ path: "harness/out/b4/tours-idea.png" });
  for (const step of ["5 of 10", "6 of 10", "7 of 10", "8 of 10", "9 of 10", "10 of 10"]) await press(page, step);
  await expect(tour(page)).toContainText("A button that plays your FX.");
  await afterEngine(async () => (await query(ENGINE)).state.plays.length, "the button plays").toBe(1);
});
