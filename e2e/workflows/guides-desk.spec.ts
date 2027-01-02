import type { Page } from "@playwright/test";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { query, request, send } from "../api";
import { lowerKey, padAt, rightKey, type Midi } from "../controller";
import type { Network } from "../ddp";
import { litOf, type Lit } from "../delta";
import { drag, middleOf, showLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test, type Clock } from "../engine";
import { afterEngine, afterFrames } from "../settled";

/** In this time each output sends a frame of the last change. */
const NEXT_FRAMES_MS = 40;
/** The Mover of the garage show. */
const MOVER = 1;
const SONG = "Sofi Tukker - Purple Hat (Adam Sellouk & Doriann Extended Remix) 2025 [125 A Major].mp3";
const OTHER_SONG = "ADAPT - Dawn (Original Mix) 2026 [123 D Major].mp3";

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
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
  await expect(widgetOf(page, "Page").getByRole("option", { name: "Cue stack 1", exact: true })).toBeVisible();
  await expect(start(page), "a show with content opens without the start view").toHaveCount(0);

  const fresh = (name: string) => request(ENGINE, { NewShow: { path: join(dirname(show), `${name}.bossylights`) } });
  expect(await fresh("Skipped")).toBe("Accepted");
  await expect(start(page).getByRole("button", { name: /^(Patch|Program|Connect|Let|Aim|Build|Open) / })).toHaveText([/first fixture/, /without fixtures/, /outputs and controllers/, /a song/, /play a set/, /moving head/, /your own FX/, /import a patch/, /several layers/]);
  await page.keyboard.press("Escape");
  await expect(start(page)).toHaveCount(0);
  await page.reload();
  await expect(widgetOf(page, "Page")).toBeVisible();
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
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
  expect(await send(ENGINE, { PatchStrip: { name: "Wall", pixels: 1, color: "Rgb", at: { universe: 3, address: 1 } } })).toEqual({ Patched: { fixture: 3 } });
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  await expect(guide(page)).toContainText("7 of 7");
  controller.tap(padAt(1, 1));
  await afterEngine(async () => (await query(ENGINE)).state.plays.length, "the pad plays the FX").toBe(1);
  // The pad runs the FX on the PAR, and no output sends the universe of the PAR: the end says it.
  await expect(guide(page)).toContainText("Universes 1, 3 no output");
  await expect(guide(page).getByRole("definition")).toHaveText("Party Par LED PAR 56 and Wall");
  await expect(guide(page)).toContainText("Connect them to an output (I/O)");
  await expect(guide(page)).not.toContainText("A pad that starts an FX");
  // The output is an LED controller: the mark is on the universe of the LED pixels, and not on universe 1 with the PAR.
  await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
  await expect(guide(page)).toContainText("Universe 1 no output");
  await expect(guide(page)).toContainText("Add a DMX node for it (I/O)");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgb" } }, universes: [1] } })).toBe("Accepted");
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
  // The show has a fixture and a cue stack, but he opened no show and imported no patch: the guide stays at step 1 until he does. Here a new fixture comes in as with an import.
  await expect(guide(page)).toContainText("1 of 5");
  await markAt(page, "Click");
  await expect(guide(page)).toContainText("1 of 5");
  expect(await send(ENGINE, { PatchStrip: { name: "Imported", pixels: 1, color: "Rgbw", at: { universe: 1, address: 11 } } })).toHaveProperty("Patched");
  await press(page, "5 of 5");
  await expect(guide(page)).toContainText("Cue stack 1 lights no fixture");
  await expect(guide(page).getByRole("term")).toHaveText("Group Movers");
  await expect(guide(page).getByRole("definition")).toHaveText("empty");
  await expect(guide(page)).not.toContainText("A page of buttons");
  // The marks lead him: the Programmer, the fixture, Save group and the group.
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

test("Guides: in Program without fixtures a selected fixture goes into the new group, the colour sets its intensity, and the guide goes on to Save as new cue", async ({ page, engine: ENGINE }) => {
  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
  await page.getByRole("button", { name: "Guides", exact: true }).click();
  await start(page).getByRole("button", { name: "Program without fixtures", exact: true }).click();
  await press(page, "1 of 9");
  await widgetOf(page, "Selection").getByRole("listbox", { name: "Fixtures", exact: true }).getByRole("option").first().click();
  await press(page, "2 of 9");
  await expect(guide(page)).toContainText("3 of 9");
  await page.keyboard.press("Enter");
  for (const step of ["4 of 9", "5 of 9"]) await press(page, step);
  // The colour gave the dark fixture an intensity, so no fader is left to drag up.
  await expect(guide(page)).toContainText("7 of 9");
});

test("Guides: in Patch your first fixture the operator stores his own colour in place of Add 10 colours: the mark of the last step is on this colour, and a click on it ends the guide, also when the colour was white before", async ({ page, engine: ENGINE, show }) => {
  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
  expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Club.bossylights") } })).toBe("Accepted");
  await start(page).getByRole("button", { name: "Patch your first fixture", exact: true }).click();
  for (const step of ["1 of 8", "2 of 8"]) await press(page, step);
  await widgetOf(page, "Fixture library").getByRole("button", { name: /^Equinox/ }).click();
  await widgetOf(page, "Fixture library").getByRole("option", { name: /LED PAR 56/ }).click();
  for (const step of ["4 of 8", "5 of 8"]) await press(page, step);
  await expect(guide(page)).toContainText("6 of 8");
  const fader = await markAt(page, "Drag up");
  await drag(page, fader, { x: fader.x, y: fader.y - 500 });
  await expect(guide(page)).toContainText("7 of 8");
  await widgetOf(page, "Palettes").getByRole("button", { name: "Save Colour", exact: true }).click();
  await page.keyboard.press("Enter");
  await expect(guide(page)).toContainText("8 of 8");
  const colour = widgetOf(page, "Palettes").getByRole("button", { name: "Colour 1", exact: true });
  await expect(async () => {
    const [{ x, y }, box] = [await markAt(page, "Click"), (await colour.boundingBox())!];
    expect(x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height, "the mark is on Colour 1").toBe(true);
  }).toPass();
  await press(page, "8 of 8");
  await expect(guide(page)).toContainText("Universe 1 no output");

  // A smoke machine has no intensity, so the step marks and accepts its first fader.
  expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Smoke.bossylights") } })).toBe("Accepted");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Guides", exact: true }).click();
  await start(page).getByRole("button", { name: "Patch your first fixture", exact: true }).click();
  for (const step of ["1 of 8", "2 of 8"]) await press(page, step);
  await widgetOf(page, "Fixture library").getByRole("searchbox", { name: "Search the library" }).fill("generic smoke");
  await widgetOf(page, "Fixture library").getByRole("option", { name: /Smoke/ }).first().click();
  for (const step of ["4 of 8", "5 of 8"]) await press(page, step);
  await expect(guide(page)).toContainText("6 of 8");
  const other = await markAt(page, "Drag up");
  await drag(page, other, { x: other.x, y: other.y - 500 });
  await expect(guide(page)).toContainText("7 of 8");
});

test("Guides: the guides Aim a moving head, Program a song, Build your own FX and Program without fixtures mark each control in its place, up to an aimed moving head, a phase with an FX, a stored FX and a button that plays", async ({ page, engine: ENGINE, show }, info) => {
  const folder = info.outputPath("songs");
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(resolve(".music"), SONG), join(folder, SONG));
  await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", () => [folder]);
  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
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
  await expect(guide(page)).toContainText("A saved FX");
  await expect(widgetOf(page, "FX library").getByRole("region", { name: "Saved", exact: true }).getByRole("button", { name: "My rain", exact: true })).toBeVisible();

  await guide(page).getByRole("button", { name: "All guides", exact: true }).click();
  await start(page).getByRole("button", { name: "Program without fixtures", exact: true }).click();
  // The guide before left values in the Programmer: step 2 asks him first to release them.
  for (const step of ["1 of 9", "2 of 9"]) await press(page, step);
  // It also left a fixture selected, which New group would take. This walk needs an empty group.
  await page.keyboard.press("Escape");
  await press(page, "2 of 9");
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
  // The show has fixtures and the group has none: the end says it, and it marks the way to store fixtures in the group.
  await expect(guide(page)).toContainText("lights no fixture");
  await expect(guide(page).getByRole("term")).toHaveText("Group Movers");
  await expect(guide(page).getByRole("definition")).toHaveText("empty");
  await expect(guide(page)).toContainText("Select fixtures, Save group, click the group");
  await markAt(page, "Click");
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

  // With no fixture, the end of Program without fixtures names the empty group, and Patch your first fixture is the first guide after Next. Its end names the group again.
  expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Bare.bossylights") } })).toBe("Accepted");
  await start(page).getByRole("button", { name: "Program without fixtures", exact: true }).click();
  for (const step of ["1 of 9", "2 of 9"]) await press(page, step);
  await type("3 of 9", "Movers");
  for (const step of ["4 of 9", "5 of 9"]) await press(page, step);
  await expect(guide(page)).toContainText("6 of 9");
  const first = await markAt(page, "Drag up");
  await drag(page, first, { x: first.x, y: first.y - 500 });
  for (const step of ["7 of 9", "8 of 9", "9 of 9", "9 of 9"]) await press(page, step);
  await expect(guide(page).getByRole("term")).toHaveText(["Group Movers", "Cue stack", "Button"]);
  await expect(guide(page).getByRole("definition")).toHaveText(["empty", "1", "1"]);
  await page.screenshot({ path: "harness/out/b4/guides-idea-end.png" });
  await guide(page).locator(".g-next").getByRole("button").first().click();
  for (const step of ["1 of 8", "2 of 8", "3 of 8"]) await press(page, step);
  await expect(guide(page)).toContainText("4 of 8");
  await widgetOf(page, "Fixture library").getByRole("button", { name: /^Equinox/ }).click();
  await widgetOf(page, "Fixture library").getByRole("option", { name: /LED PAR 56/ }).click();
  for (const step of ["4 of 8", "5 of 8"]) await press(page, step);
  await expect(guide(page)).toContainText("6 of 8");
  const second = await markAt(page, "Drag up");
  await drag(page, second, { x: second.x, y: second.y - 500 });
  await press(page, "8 of 8");
  await expect(guide(page)).toContainText("lights no fixture");
  await expect(guide(page).getByRole("term")).toHaveText("Group Movers");
  await expect(guide(page).getByRole("definition")).toHaveText("empty");
  await page.screenshot({ path: "harness/out/b4/guides-fixtures-end.png" });
  for (let press = 0; press < 2; press += 1) { const { x, y } = await markAt(page, "Click"); await page.mouse.click(x, y); }
  await expect(guide(page)).toContainText("Add an output (I/O)");
});

test("Guides: the end of Connect outputs and controllers checks the cue stack of the pad that the operator pressed, and not an old cue stack for a group with no fixtures on another pad", async ({ page, engine: ENGINE, network, midi, clock, frames, show }) => {
  const strip = await network.plug("Strip");
  await page.setViewportSize(WINDOWS[0]!);
  await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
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

/** What a walk through a guide has. `old`: the show has old cue stacks and an empty group, else it is a new show. */
interface Walk { page: Page; engine: string; midi: Midi; network: Network; clock: Clock; frames: { log: string }; folder: string; old: boolean }

/** The operator presses the marks of the steps `from` to `to` of a guide with `of` steps. */
async function steps(page: Page, of: number, from: number, to = from) {
  for (let step = from; step <= to; step += 1) await press(page, `${step} of ${of}`);
}

/** The DDP device that gets universes 1 to 5, and what it shows. */
async function output({ engine, network, clock, frames }: Walk) {
  const device = await network.plug("Out");
  expect(await send(engine, { AddOutput: { kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1, 2, 3, 4, 5] } })).toBe("Accepted");
  return async (why: string, holds: (lit: Lit) => unknown) => {
    await clock.advance(NEXT_FRAMES_MS);
    await afterFrames(frames.log, () => holds(litOf(1, device.last()?.channels ?? [])), why).toBeTruthy();
  };
}

const WALKS: Record<string, (walk: Walk) => Promise<void>> = {
  "Let the desk play a set": async (walk) => {
    const { page, engine, old } = walk;
    await steps(page, 6, 1, 3);
    // A new show has no cue stack: a click on an FX makes one.
    await expect(guide(page)).toContainText(old ? "Click a cue stack in the Library." : "Click an FX in the Library.");
    await steps(page, 6, 4, 6);
    if (!old) {
      await expect(guide(page)).toContainText("Rainbow lights no fixture");
      await expect(guide(page)).not.toContainText("A set that plays");
      expect(await send(engine, { PatchStrip: { name: "Strip", pixels: 1, color: "Rgb", at: { universe: 1, address: 1 } } })).toHaveProperty("Patched");
    }
    await expect(guide(page)).toContainText("no output");
    const device = await output(walk);
    // The old show: the Mover of Cue stack 2. The new show: the colour of the FX on the strip.
    await device("the cue stack of the rule at the device", (lit) => (old ? lit["1/6"] === 255 : ["1/1", "1/2", "1/3"].some((channel) => channel in lit)));
    await expect(guide(page)).toContainText("A set that plays");
  },
  "Play a show with a MIDI controller": async (walk) => {
    const { page, midi, old } = walk;
    if (!old) for (const step of ["1 of 19", "1 of 19"]) await press(page, step);
    await steps(page, 19, 2);
    await expect(guide(page)).toContainText("Plug in a MIDI controller");
    const controller = await midi.connect();
    await steps(page, 19, 3);
    await controller.opened;
    await steps(page, 19, 4);
    // The old show has a button of the empty group on pad 1, so the guide names the button that lights a fixture.
    await expect(guide(page)).toContainText(old ? "Press the pad of Cue stack 2 (row 1, pad 2)." : "Press the pad of Red (row 1, pad 1).");
    controller.tap(padAt(old ? 2 : 1, 1));
    if (old) {
      await expect(guide(page)).toContainText("Right-click the button Cue stack 2.");
      const button = await markAt(page, "Right-click");
      await page.mouse.click(button.x, button.y, { button: "right" });
      await press(page, "Set Press to Flash.");
      await page.getByRole("option", { name: "Flash", exact: true }).click();
    }
    await expect(guide(page)).toContainText(old ? "Hold the pad of Cue stack 2 (row 1, pad 2), then release." : "Hold the pad of Strobe (row 2, pad 8), then release.");
    const flash = old ? padAt(2, 1) : padAt(8, 2);
    controller.press(flash);
    await afterEngine(async () => (await query(walk.engine)).state.plays.length, "while he holds the pad").toBeGreaterThan(0);
    controller.release(flash);
    // The Programmer screen, a fixture, Save group and New group.
    for (const step of Array<string>(4).fill("7 of 19")) await press(page, step);
    await expect(guide(page)).toContainText("Type a name");
    const name = await markAt(page, "Type");
    await page.mouse.click(name.x, name.y);
    await page.keyboard.type(old ? "Movers 2" : "Movers");
    await page.keyboard.press("Enter");
    await steps(page, 19, 8, 9);
    for (const step of ["10 of 19", "11 of 19"]) {
      await expect(guide(page)).toContainText(step);
      await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
    }
    await expect(guide(page)).toContainText("Move Fader 1 up, then down.");
    controller.move(1, 127);
    controller.move(1, 40);
    await steps(page, 19, 13);
    // The old show has no chase, as a show where Fill the page makes none: Go acts on its cue stacks with 1 cue.
    if (!old) {
      await expect(guide(page)).toContainText("Press the pad of Colour chase (row 2, pad 1).");
      controller.tap(padAt(1, 2));
    }
    await expect(guide(page)).toContainText("Press Below 1 (Go).");
    controller.tap(lowerKey(1));
    await steps(page, 19, 15);
    await expect(guide(page)).toContainText("press Enter");
    await page.keyboard.press("Enter");
    await expect(guide(page)).toContainText("16 of 19");
    await drag(page, await markAt(page, "Drag this"), await markAt(page, "Drop here"));
    await expect(guide(page)).toContainText("Press the first button right of the pads.");
    controller.tap(rightKey(1));
    await expect(guide(page)).toContainText("Press the second button right of the pads.");
    controller.tap(rightKey(2));
    await expect(guide(page)).toContainText(old ? "Press the pad of Cue stack 2 (row 1, pad 1)." : "Press the pad of Red (row 1, pad 1).");
    // In a new show Red plays from the first pad press, so this press stops it. The step is done too.
    controller.tap(padAt(1, 1));
    await expect(guide(page)).toContainText("Press Blackout, last button below the pads.");
    controller.tap(lowerKey(8));
    await expect(guide(page)).toContainText("Press Blackout again.");
    controller.tap(lowerKey(8));
    await expect(guide(page)).toContainText(old ? "Universe 1 no output" : "Universes 1 to 5 no output");
    const device = await output(walk);
    // In the old show Go started Cue stack 2, and the press on page 2 stopped it.
    if (old) controller.tap(padAt(1, 1));
    await device("the Mover, with its group master at 40 of 127", (lit) => lit["1/6"] === 80);
    await expect(guide(page)).toContainText("A controller that plays your show");
    controller.tap(lowerKey(8));
    await device("Blackout", (lit) => !("1/6" in lit));
    controller.tap(lowerKey(8));
    controller.move(1, 127);
    await device("the group master at full", (lit) => lit["1/6"] === 255);
  },
  "Record a DJ set and correct it": async (walk) => {
    const { page, engine, clock, folder, old } = walk;
    // The new show is for VirtualDJ, and the old show for the player of the desk.
    const says = async (...messages: [string, unknown][]) => {
      const body = messages.map(([trigger, value]) => `${JSON.stringify({ evt: "subscribed", trigger, value })}\n`).join("");
      expect((await fetch(`http://${engine}/test/os2l?time=${await clock.now()}`, { method: "POST", body })).ok).toBe(true);
      await clock.advance(NEXT_FRAMES_MS);
    };
    const deck = (number: number, song: string, plays: boolean, elapsed: number) => says(...([["get_filepath", join(folder, song)], ["loaded", "on"], ["play", plays ? "on" : "off"], ["masterdeck", "on"], ["get_pitch_value", 100], ["get_time elapsed absolute", elapsed]] as const).map(([trigger, value]): [string, unknown] => [`deck ${number} ${trigger}`, value]));
    if (!old) for (const step of ["1 of 16", "1 of 16"]) await press(page, step);
    await steps(page, 16, 2, 4);
    await expect(guide(page)).toContainText("6 of 16");
    if (!old) await deck(1, SONG, false, 1000);
    await steps(page, 16, 6);
    if (old) await steps(page, 16, 7);
    else {
      await expect(guide(page)).toContainText("Play your first song in VirtualDJ.");
      await deck(1, SONG, true, 1000);
    }
    for (const at of [0, 1]) {
      await expect(guide(page)).toContainText(`${8 + at} of 16`);
      await clock.advance(4000);
      if (!old) await deck(1, SONG, true, 5000 + 4000 * at);
      await steps(page, 16, 8 + at);
    }
    if (!old) {
      await expect(guide(page)).toContainText("Mix in your next song.");
      await deck(1, SONG, false, 9000);
      await deck(2, OTHER_SONG, true, 1000);
      await says(["crossfader", 1]);
    }
    await steps(page, 16, 11, 12);
    // The other song has no recording and is the first of the list: the mark is on the song with the recording.
    if (!old) await steps(page, 16, 13);
    await expect(guide(page)).toContainText("14 of 16");
    const first = await markAt(page, "Drag");
    await drag(page, first, { x: first.x + 40, y: first.y });
    const moved = widgetOf(page, "Timeline").getByRole("button", { name: old ? /^Cue stack 2, / : /^Red, / });
    const [, minutes, seconds] = /, (\d+):(\d+),/.exec((await moved.getAttribute("aria-label"))!)!;
    const at = 60 * Number(minutes) + Number(seconds);
    expect(at, "the drag moved the recording").toBeGreaterThan(7);
    if (old) await steps(page, 16, 15);
    await steps(page, 16, 16);
    // The song runs: from now on the time of the engine moves its Playhead.
    await expect(guide(page)).toContainText("Look at the rig");
    await clock.advance((at + 1) * 1000);
    await expect(guide(page)).toContainText(old ? "Universe 1 no output" : "Universes 1 to 5 no output");
    const device = await output(walk);
    await expect(guide(page)).toContainText("Songs that play your recording");
    // The song plays what he recorded at the new place, and no longer at the place where he recorded it.
    await page.keyboard.press("Home");
    await device("at the start of the song", (lit) => !("1/6" in lit));
    await clock.advance(7000);
    await device("where he recorded it", (lit) => !("1/6" in lit));
    await clock.advance((at - 7) * 1000 + 1000);
    await device("at the new place", (lit) => lit["1/6"] === 255);
  },
};

for (const [way, walkThrough] of Object.entries(WALKS)) {
  for (const old of [false, true]) {
    test(`Guides: ${way}, in ${old ? "a show with old cue stacks and an empty group" : "a new show"}: each step marks its control, the operator does it, and the end is true at the device`, async ({ page, engine: ENGINE, midi, network, clock, frames, show }, info) => {
      const folder = info.outputPath("songs");
      mkdirSync(folder, { recursive: true });
      for (const song of [SONG, OTHER_SONG]) copyFileSync(join(resolve(".music"), song), join(folder, song));
      await page.exposeFunction("__BOSSYLIGHTS_PICK_SHOW__", () => join(dirname(show), "My garage.bossylights"));
      await page.exposeFunction("__BOSSYLIGHTS_PICK_SONGS__", () => [folder]);
      // A sound runs in real time and this engine has virtual time: the page plays no sound.
      await page.addInitScript(() => { HTMLMediaElement.prototype.play = () => Promise.resolve(); });
      // A cue stack for a group with no fixtures, and then one with the Mover at full.
      if (old) {
        expect(await send(ENGINE, { SetGroup: { name: "Movers", members: [] } })).toBe("Accepted");
        for (const [at, target] of [{ Group: { group: "Movers" } }, { Fixture: { fixture: MOVER } }].entries()) {
          expect(await send(ENGINE, { SetIntensity: { target, intensity: 65535 } })).not.toHaveProperty("Refused");
          expect(await send(ENGINE, "Record")).toHaveProperty("Started");
          expect(await send(ENGINE, { StopStack: { stack: at + 1 } })).toBe("Accepted");
          expect(await send(ENGINE, "ReleaseChannels")).not.toHaveProperty("Refused");
        }
      }
      await page.setViewportSize(WINDOWS[0]!);
      await page.goto(`/desk.html?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
      if (old) await page.getByRole("button", { name: "Guides", exact: true }).click();
      else expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Club.bossylights") } })).toBe("Accepted");
      await start(page).getByRole("button", { name: way, exact: true }).click();
      await walkThrough({ page, engine: ENGINE, midi, network, clock, frames, folder, old });
    });
  }
}
