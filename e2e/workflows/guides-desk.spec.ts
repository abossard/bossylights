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
/** The Mover of the garage show. */
const MOVER = 1;
const SONG = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";

const start = (page: Page) => page.getByRole("region", { name: "Start", exact: true });
const guide = (page: Page) => page.getByRole("region", { name: "Guide", exact: true });
/** The middle of the mark with `word`: the operator presses where the mark is. The window draws a mark again when its control moves, so this reads until the mark stays. */
async function markAt(page: Page, word: string) {
  let at = { x: 0, y: 0 };
  await expect(async () => { at = await middleOf(page.locator(".g-mark").filter({ hasText: word })); }).toPass();
  return at;
}
/** The guide is at `step`, and the operator presses the control with the mark. */
async function press(page: Page, step: string) {
  await expect(guide(page)).toContainText(step);
  const { x, y } = await markAt(page, "Click");
  await page.mouse.click(x, y);
}

test("Guides: a new show opens with the ways to start, 3 of them end with light or a pad that works, the operator leaves 1 in the middle, and a show with content opens without them", async ({ page, engine: ENGINE, network, midi, clock, frames, show }) => {
  const strip = await network.plug("Strip");
  // The garage show gets an output and a button for the Mover at full, so it is a show with content.
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  expect(await send(ENGINE, { StopStack: { stack: 1 } })).toBe("Accepted");
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SHOW__", () => join(dirname(show), "My garage.bossylights"));

  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await expect(widgetOf(page, "Page").getByRole("option", { name: "Cue stack 1", exact: true })).toBeVisible();
  await expect(start(page), "a show with content opens without the start view").toHaveCount(0);

  const fresh = (name: string) => request(ENGINE, { NewShow: { path: join(dirname(show), `${name}.bossylights`) } });
  expect(await fresh("Skipped")).toBe("Accepted");
  await expect(start(page).getByRole("button", { name: /^(Patch|Program|Connect|Let|Aim|Build|Open) / })).toHaveText([/first fixture/, /without fixtures/, /outputs and controllers/, /a song/, /play a set/, /moving head/, /your own FX/, /import a patch/, /several layers/]);
  await page.keyboard.press("Escape");
  await expect(start(page)).toHaveCount(0);
  await page.reload();
  await expect(widgetOf(page, "Page")).toBeVisible();
  await expect(page.getByTestId("status")).toHaveText("connected");
  await expect(start(page), "after Skip it does not come back in this show").toHaveCount(0);

  // Patch your first fixture: from the library to the light.
  expect(await fresh("Club")).toBe("Accepted");
  // With the keys: Tab goes to the first card, and Return starts its guide.
  await page.keyboard.press("Tab");
  await expect(start(page).getByRole("button", { name: "Patch your first fixture", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  for (const step of ["1 of 8", "2 of 8", "3 of 8"]) await press(page, step);
  // He does something else, and the guide pauses.
  await expect(guide(page)).toContainText("4 of 8");
  await widgetOf(page, "DMX map").click({ position: { x: 200, y: 200 } });
  await expect(guide(page)).toContainText("Paused");
  // The LED PAR has red, green and blue on its first channels.
  await widgetOf(page, "Fixture library").getByRole("button", { name: /^Equinox/ }).click();
  await widgetOf(page, "Fixture library").getByRole("option", { name: /LED PAR 56/ }).click();
  for (const step of ["4 of 8", "5 of 8"]) await press(page, step);
  await afterEngine(async () => (await query(ENGINE)).patch.length, "Add").toBe(1);
  await expect(guide(page)).toContainText("6 of 8");
  const fader = await markAt(page, "Drag up");
  await drag(page, fader, { x: fader.x, y: fader.y - 500 });
  // The colours: he adds the 10 colours and presses one. The LED PAR is at 1/391, where he pressed the map.
  await press(page, "7 of 8");
  await afterEngine(async () => (await query(ENGINE)).palettes.length, "Add 10 colours").toBe(10);
  await press(page, "8 of 8");
  // No output sends the universe of the PAR yet, so the end does not say that it is lit.
  await expect(guide(page)).toContainText("Universe 1 no output");
  await expect(guide(page).getByRole("definition")).toHaveText("Party Par LED PAR 56");
  await expect(guide(page)).not.toContainText("A lit fixture");

  // Connect outputs and controllers: the light goes to a device, and a pad gets an FX.
  await guide(page).getByRole("button", { name: "Connect outputs and controllers", exact: true }).click();
  await press(page, "1 of 7");
  await expect(guide(page)).toContainText("Click Add next to your LED controller");
  await press(page, "2 of 7");
  await expect(guide(page)).toContainText("3 of 7");
  // The LED PAR has more channels than its colours, so no universe fits the LED controller until he patches LED pixels.
  await expect(guide(page)).toContainText("Patch an LED pixel fixture first, for example Generic RGB, or select a DMX node.");
  expect(await send(ENGINE, { PatchStrip: { name: "Strip", pixels: 1, color: "Rgb", at: { universe: 2, address: 1 } } })).toEqual({ Patched: { fixture: 2 } });
  const pixel = { Fixture: { fixture: 2 } };
  expect(await send(ENGINE, { SetIntensity: { target: pixel, intensity: 65535 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, { SetColour: { target: pixel, red: 65535, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
  await expect(guide(page)).toContainText("Drag from the connector of universe 2 to the output.");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  // A change of an output ends with its next frame.
  await afterEngine(async () => { await clock.advance(NEXT_FRAMES_MS); return (await query(ENGINE)).project.outputs.flatMap((output) => (output && "Kind" in output ? [output.Kind.universes] : [])); }, "the drag").toEqual([[2]]);
  await expect(guide(page)).toContainText("4 of 7");
  await expect(widgetOf(page, "Connections"), "the universe fits the output").not.toContainText("LED pixel fixture");
  await afterFrames(frames.log, () => [1, 2, 3].map((channel) => litOf(1, strip.last()?.channels ?? [])[`1/${channel}`] ?? 0), "the first light at the device: the pixel is red").toEqual([255, 0, 0]);
  await expect(guide(page)).toContainText("Plug in a MIDI controller");
  const controller = await midi.connect();
  for (const step of ["4 of 7", "5 of 7"]) await press(page, step);
  await controller.opened;
  await expect(guide(page)).toContainText("6 of 7");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  await expect(guide(page)).toContainText("7 of 7");
  controller.tap(padAt(1, 1));
  await afterEngine(async () => (await query(ENGINE)).state.plays.length, "the pad plays the FX").toBe(1);
  // The pad runs the FX on the PAR, and no output sends the universe of the PAR: the end says it.
  await expect(guide(page)).toContainText("Universe 1 no output");
  await expect(guide(page).getByRole("definition")).toHaveText("Party Par LED PAR 56");
  await expect(guide(page)).toContainText("Connect it to an output (I/O)");
  await expect(guide(page)).not.toContainText("A pad that starts an FX");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  await clock.advance(NEXT_FRAMES_MS);
  await expect(guide(page)).toContainText("A pad that starts an FX");

  // He starts again from the line at the top, also in a show with content.
  await page.getByRole("button", { name: "Guides", exact: true }).click();
  await expect(start(page).getByRole("button", { name: "Patch your first fixture", exact: true })).toContainText("Done");
  await expect(start(page).getByRole("button", { name: "Program a song", exact: true })).toContainText("6 steps");
  await start(page).getByRole("button", { name: "Open a show or import a patch", exact: true }).click();
  await guide(page).getByRole("button", { name: "End guide", exact: true }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page.locator(".g-mark")).toHaveCount(0);
  await showLayout(page, "Show");

  // Open a show or import a patch: the guide goes on in the Garage example, and a button there plays.
  await expect.poll(async () => { await clock.advance(NEXT_FRAMES_MS); return fresh("Other"); }).toBe("Accepted");
  await start(page).getByRole("button", { name: "Open a show or import a patch", exact: true }).click();
  for (const step of ["1 of 5", "2 of 5"]) await press(page, step);
  await expect(start(page)).toHaveCount(0);
  await press(page, "5 of 5");
  await afterEngine(async () => (await query(ENGINE)).state.plays.length, "the button of the example plays").toBe(1);
  // The example has no output: the end says it in place of "A page of buttons", with the fixtures of the button that he pressed, and the mark opens I/O.
  await expect(guide(page)).toContainText("Universes 1 to 5 no output");
  await expect(guide(page).getByRole("definition")).toHaveText("Mover, Ball, Strobe and 4 more");
  await expect(guide(page)).toContainText("Add an output (I/O)");
  await expect(guide(page)).not.toContainText("A page of buttons");
  await markAt(page, "Click");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1, 2, 3, 4, 5] } })).toBe("Accepted");
  await clock.advance(NEXT_FRAMES_MS);
  await expect(guide(page)).toContainText("A page of buttons");
  await expect(page.locator(".g-mark")).toHaveCount(0);

  // A button of a group with no fixtures, and a fixture outside of the group: the end names the group, and the mark is on the way to store the fixture in it.
  expect(await fresh("Empty")).toBe("Accepted");
  expect(await send(ENGINE, { SetGroup: { name: "Movers", members: [] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Group: { group: "Movers" } }, intensity: 65535 } })).toBe("Accepted");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  expect(await send(ENGINE, { StopStack: { stack: 1 } })).toBe("Accepted");
  expect(await send(ENGINE, { PatchStrip: { name: "Strip", pixels: 1, color: "Rgbw", at: { universe: 1, address: 1 } } })).toHaveProperty("Patched");
  await page.getByRole("button", { name: "Guides", exact: true }).click();
  await start(page).getByRole("button", { name: "Open a show or import a patch", exact: true }).click();
  await press(page, "5 of 5");
  await expect(guide(page)).toContainText("Cue stack 1 lights no fixture");
  await expect(guide(page).getByRole("term")).toHaveText("Group Movers");
  await expect(guide(page).getByRole("definition")).toHaveText("empty");
  await expect(guide(page)).not.toContainText("A page of buttons");
  // The marks lead him: the Programmer, the fixture, Store group and the group.
  const onMark = async () => { const { x, y } = await markAt(page, "Click"); await page.mouse.click(x, y); };
  await onMark();
  await expect(widgetOf(page, "Selection")).toBeVisible();
  await onMark();
  await onMark();
  await onMark();
  await expect(guide(page)).toContainText("Universe 1 no output");
  await expect(guide(page).getByRole("definition")).toHaveText("Strip");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] } })).toBe("Accepted");
  await clock.advance(NEXT_FRAMES_MS);
  await expect(guide(page)).toContainText("A page of buttons");
});

test("Guides: the guides Aim a moving head, Program a song, Build your own FX and Program without fixtures mark each control in its place, up to an aimed moving head, a phase with an FX, a stored FX and a button that plays", async ({ page, engine: ENGINE, show }, info) => {
  const folder = info.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(resolve(".music"), SONG), join(folder, SONG));
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", () => [folder]);
  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Club.bossylights") } })).toBe("Accepted");
  const type = async (step: string, text: string) => {
    await expect(guide(page)).toContainText(step);
    const { x, y } = await markAt(page, "Type");
    await page.mouse.click(x, y);
    await page.keyboard.press("Meta+a");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  await start(page).getByRole("button", { name: "Aim a moving head", exact: true }).click();
  const steps = async (from: number, to: number, of: number) => { for (let step = from; step <= to; step += 1) await press(page, `${step} of ${of}`); };
  await steps(1, 6, 13);
  await expect(guide(page)).toContainText("7 of 13");
  const fader = await markAt(page, "Drag up");
  await drag(page, fader, { x: fader.x, y: fader.y - 500 });
  await steps(8, 13, 13);
  await expect(guide(page)).toContainText("A position palette");
  await afterEngine(async () => (await query(ENGINE)).position_palettes.length, "Store").toBe(1);

  await guide(page).getByRole("button", { name: "Program a song", exact: true }).click();
  // Step 4 of 6, "Click a song to open it", is done: the first new song opens by itself.
  await steps(1, 3, 6);
  await steps(5, 5, 6);
  await expect(guide(page)).toContainText("6 of 6");
  // A search hides the FX: the guide says so and marks the search field.
  const found = widgetOf(page, "Library").getByRole("searchbox");
  await found.fill("nothing");
  await expect(guide(page)).toContainText("Delete the search text in Library.");
  await markAt(page, "Delete");
  await found.fill("");
  // An FX on another phase does not end the step.
  await drag(page, await markAt(page, "Drag this"), await middleOf(widgetOf(page, "Phases").getByRole("option", { name: "Intro", exact: true })));
  await expect(widgetOf(page, "Phases").getByRole("group", { name: /^Rainbow/ })).toBeVisible();
  await expect(guide(page)).toContainText("6 of 6");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  // No output sends: the end does not say that the song shows the FX.
  await expect(guide(page)).toContainText("Universe 1 no output");
  await expect(guide(page).getByRole("definition")).toHaveText("Alpha Spot HPE 575");
  await expect(guide(page)).toContainText("Add an output (I/O)");
  await expect(guide(page)).not.toContainText("Play the song to see the FX");

  await guide(page).getByRole("button", { name: "Build your own FX", exact: true }).click();
  await steps(1, 1, 6);
  const search = widgetOf(page, "FX library").getByRole("searchbox");
  await search.fill("digital rain");
  await steps(2, 2, 6);
  await expect(guide(page)).toContainText("3 of 6");
  await expect(search, "the shapes show again").toHaveValue("");
  await steps(3, 3, 6);
  await expect(guide(page)).toContainText("4 of 6");
  await page.getByRole("button", { name: "Remove the layer Rainbow", exact: true }).click();
  await steps(3, 3, 6);
  await expect(guide(page)).toContainText("4 of 6");
  const mix = await markAt(page, "Select");
  await page.mouse.click(mix.x, mix.y);
  await page.getByRole("option", { name: "Mask", exact: true }).click();
  await press(page, "5 of 6");
  await expect(guide(page)).toContainText("6 of 6");
  // The field with the name is open, with its whole text selected.
  await expect(widgetOf(page, "FX preview").getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  await page.keyboard.type("My rain");
  await page.keyboard.press("Enter");
  await expect(guide(page)).toContainText("A stored FX");
  await expect(widgetOf(page, "FX library").getByRole("region", { name: "Stored", exact: true }).getByRole("button", { name: "My rain", exact: true })).toBeVisible();

  await guide(page).getByRole("button", { name: "All guides", exact: true }).click();
  await start(page).getByRole("button", { name: "Program without fixtures", exact: true }).click();
  // The guide before left values in the Programmer: step 2 asks him first to release them.
  for (const step of ["1 of 9", "2 of 9", "2 of 9"]) await press(page, step);
  await type("3 of 9", "Movers");
  // The show has its colours already, so the guide goes on after the name.
  await page.screenshot({ path: "harness/out/b4/guides-idea.png" });
  await press(page, "5 of 9");
  await expect(guide(page)).toContainText("6 of 9");
  const level = await markAt(page, "Drag up");
  await drag(page, level, { x: level.x, y: level.y - 500 });
  for (const step of ["7 of 9", "8 of 9"]) await press(page, step);
  // The page is in another layout: 1 press opens it, and 1 press is on the new button.
  await press(page, "9 of 9");
  await press(page, "9 of 9");
  await expect(guide(page)).toContainText("A button that plays");
  await afterEngine(async () => (await query(ENGINE)).state.plays.length, "a press on the new button stops it").toBe(0);

  // The show has a moving head and no LED matrix: the guide patches a pixel panel first.
  await guide(page).getByRole("button", { name: "All guides", exact: true }).click();
  await start(page).getByRole("button", { name: "Build an FX with several layers", exact: true }).click();
  await expect(guide(page)).toContainText("Open the fixture library.");
  for (const step of ["2 of 15", "3 of 15", "4 of 15", "5 of 15"]) await press(page, step);
  // Add selects the panel, so the step that selects the matrix is done.
  await expect(guide(page)).toContainText("7 of 15");
  await afterEngine(async () => (await query(ENGINE)).patch.map(({ name }) => name).at(-1), "Add").toContain("panel");
  // The panel is on universes that no output sends. The end does not say that the matrix shows the layers, and it marks the way to correct it.
  const skip = guide(page).getByRole("button", { name: "Skip this step", exact: true });
  await expect(async () => { if (await skip.count()) await skip.click(); await expect(skip).toHaveCount(0, { timeout: 100 }); }).toPass();
  await expect(guide(page)).toContainText("Universes 2 to 4 no output");
  await expect(guide(page).getByRole("definition")).toHaveText("Pixel panel");
  await expect(guide(page)).toContainText("Add an output (I/O)");
  await expect(guide(page)).not.toContainText("A matrix that follows the music");
  await markAt(page, "Click");
});

test("Guides: the end of Connect outputs and controllers checks the cue stack of the pad that the operator pressed, and not an old cue stack for a group with no fixtures on another pad", async ({ page, engine: ENGINE, network, midi, clock, frames, show }) => {
  const strip = await network.plug("Strip");
  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Club.bossylights") } })).toBe("Accepted");
  expect(await send(ENGINE, { SetGroup: { name: "Movers", members: [] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Group: { group: "Movers" } }, intensity: 65535 } })).toBe("Accepted");
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  expect(await send(ENGINE, { StopStack: { stack: 1 } })).toBe("Accepted");
  expect(await send(ENGINE, { PatchStrip: { name: "Strip", pixels: 1, color: "Rgb", at: { universe: 1, address: 1 } } })).toHaveProperty("Patched");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgb" } }, universes: [1] } })).toBe("Accepted");
  const controller = await midi.connect();
  await page.getByRole("button", { name: "Guides", exact: true }).click();
  await start(page).getByRole("button", { name: "Connect outputs and controllers", exact: true }).click();
  await press(page, "1 of 7");
  await press(page, "4 of 7");
  await controller.opened;
  await expect(guide(page)).toContainText("5 of 7");
  const inputs = async () => (await query(ENGINE)).controller.devices.map(({ input }) => input);
  await afterEngine(inputs, "the desk uses the controller").toEqual([expect.any(Number)]);
  const input = (await inputs())[0]!;
  expect(await send(ENGINE, { MapControl: { input, control: "Pad 1, 1", shift: false, action: { Stack: { stack: 1 } }, press: null, colour: null, ready: null, running: null } })).toBe("Accepted");
  await press(page, "5 of 7");
  await expect(guide(page)).toContainText("6 of 7");
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  await expect(guide(page)).toContainText("7 of 7");
  controller.tap(padAt(2, 1));
  await afterEngine(async () => (await query(ENGINE)).state.plays.length, "the pad plays the FX").toBe(1);
  await clock.advance(NEXT_FRAMES_MS);
  await afterFrames(frames.log, () => Object.keys(litOf(1, strip.last()?.channels ?? [])).length, "the FX at the device").toBeGreaterThan(0);
  await expect(guide(page)).toContainText("A pad that starts an FX");
  await expect(guide(page)).not.toContainText("lights no fixture");
});
