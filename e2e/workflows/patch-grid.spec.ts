import { expect, GARAGE, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { framePeriod, query, send, sent } from "../api";
import { barControls, expectNeutralCells, expectRedButton, expectUnderFinger, pressOn, pressUndo, programmerOf, selectFixture, showAttribute, showFader, undoOf, useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 12;
const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };

type Block = { fixture: string | null; from: number; to: number };

// The universe grid of the Patch (Q10) shows one universe, as in QLC+: the universe in the Universe field, or universe 1 when the field is empty.
// It is a grid with the name of its universe, for example "Universe 1". Each channel is one gridcell, with the name and the data-channel of
// its channel, for example "1/100". A cell of a fixture has the name of that fixture in data-fixture. A free cell has no data-fixture.
// When you select a free cell, the Universe and Address fields get its universe and its channel.
// The blocks of a universe grid from channel 1 to 512: each run of cells of one fixture, and each run of free cells (fixture null).
async function blocksOf(grid: Locator, universe: number) {
  const cells = await grid.getByRole("gridcell").evaluateAll((all) => all.map((cell) => [cell.getAttribute("data-channel"), cell.getAttribute("data-fixture")] as const));
  const fixtures = new Map(cells);
  const blocks: Block[] = [];
  for (let address = 1; address <= 512; address++) {
    const fixture = fixtures.get(`${universe}/${address}`) ?? null;
    const last = blocks.at(-1);
    if (last && last.fixture === fixture) last.to = address;
    else blocks.push({ fixture, from: address, to: address });
  }
  return { cells: cells.length, channels: fixtures.size, blocks };
}

// The garage rig (Q58) in universe 1. Universes 2 to 5 each have one LED Matrix line on channels 1 to 320.
const UNIVERSE_1: Block[] = [
  { fixture: "Mover", from: 1, to: 23 },
  { fixture: null, from: 24, to: 24 },
  { fixture: "Haze", from: 25, to: 26 },
  { fixture: "UV wash", from: 27, to: 30 },
  { fixture: "Ball", from: 31, to: 79 },
  { fixture: null, from: 80, to: 80 },
  { fixture: "Strobe", from: 81, to: 87 },
  { fixture: null, from: 88, to: 512 },
];

// PATCH-ADD-GRID (Q10): the Patch shows the universe grid, with each fixture of the garage rig as a block on its channels.
// The operator selects the free cell 1/100, adds a dimmer from the fixture library there, and sets its intensity to full in the programmer.
// 1/100 is not the first free channel (1/24), so only the press on the cell can give this address.
// The debug mode of the output (Q50) shows 255 at 1/100, the Mover at rest (5 at 1/21), and 0 on each other channel of universe 1.
// PATCH-MOVE (Q10): the operator selects a fixture on the universe grid, selects a free cell, and presses "Move fixture".
// The dimmer goes from 1/100 to 1/200, and the Mover from 1/1 to 1/300: their values go to the new channels at the output.
// A move onto a used channel is refused and names the fixture on that channel. The grid, the patch of the engine and the output do not change.
// FIXTURE-REMOVE-ASKS (owner, 2026-12-22): the first press on "Remove fixture" removes nothing: the button shows the name of the fixture and the number of its cues.
// The second press removes the fixture. A press on another place between them cancels it.
// PIXEL-PANEL (Q12): the operator selects the free cell 1/100, types 4 columns and 3 rows, and presses "Add pixel panel".
// The panel is one fixture with the name "Pixel panel" and a grid of 4 columns and 3 rows. Its 12 RGB pixels use 36 channels, 1/100 to 1/135.
// In the programmer the operator selects the panel and sets a colour with the Red, Green and Blue faders: the output sends that colour at each pixel.
// The decisions for a missing decision, which the build agent adds to DECISIONS.md:
// (A 14) The patch has the button "Add pixel panel", as "Add RGB Panel" in QLC+. The fields "Columns" and "Rows" set the size of the panel.
// The desk patches the panel at the Universe and Address fields as one fixture with the name "Pixel panel".
// Each pixel is a head with a red, a green and a blue channel. QLC+ makes one fixture for each row.
// (A 15) The programmer has a Red, a Green and a Blue fader for a selected fixture with colour mixing, as the colour encoders of MagicQ.
// Each fader goes from 0 to 100%. At the output, 100% gives 255 and 50% gives 128.
// PIXEL-PANEL-GROUP (Q12): the new pixel panel also gives a group with the name "Pixel panel": a grid of 4 columns and 3 rows, with one pixel on each cell, row by row.
// The operator presses its group button in the programmer: the programmer shows its grid. A colour with the Red, Green and Blue faders goes to each pixel at the output.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 16) The desk makes the group when you add the pixel panel, as "Add RGB Panel" in QLC+ makes a fixture group with the grid of the panel.
// The programmer puts its fixture buttons in the group "Fixtures" and its group buttons in the group "Groups", so a fixture and a group can have the same name.
// FIXTURE-TYPE (owner, 2026-12-22): Record stores the values that the operator gave through this group. The operator changes the panel to a PAR with "Change fixture type": the PAR keeps the group and the cue,
// so the output sends the intensity and the colour of the cue at the channels of the PAR, and the group button controls the PAR. A Beam Ball in its place gets the same values on its dimmer and on each of its 10 heads.
// The first press names an attribute also when the new type has channels of it that the desk cannot set: a wash with zoom and then a profile that has only focus and prism.
const ADDRESS = 100;
const MOVED = 200;
const MOVER = 300;
const PANEL = { name: "Pixel panel", columns: 4, rows: 3 };
/** The channels of the pixel panel: 3 for each RGB pixel. */
const PANEL_CHANNELS = PANEL.columns * PANEL.rows * 3;

/** The values of the pixel panel at the output when each pixel has the colour `red`, `green`, `blue`. */
const pixels = (red: number, green: number, blue: number) => Array.from({ length: PANEL.columns * PANEL.rows }, () => [red, green, blue]).flat();

/** Moves the fader `name` of the programmer to 0, 50 or 100%: Home gives 0, End gives 100, and 5 presses of PageDown from 100 give 50. */
async function faderTo(programmer: Locator, name: string, percent: 0 | 50 | 100) {
  await showFader(programmer.page(), name);
  const fader = programmer.getByRole("slider", { name, exact: true });
  await fader.focus();
  await fader.press(percent === 0 ? "Home" : "End");
  if (percent === 50) for (let at = 100; at > 50; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

test("patch a dimmer on the free cell 1/100 of the universe grid, set its intensity to full, then move it and the Mover to free cells: the output sends their values at the new channels; remove them, add a pixel panel on 1/100 and set a colour: the output sends the colour at each pixel; press the group of the panel and set a colour: the output sends the colour at each pixel; record it and change the panel to another fixture type: the output sends the values of the cue at the channels of the new type", { tag: ["@PATCH-ADD-GRID", "@PATCH-MOVE", "@PATCH-REMOVE", "@PIXEL-PANEL", "@PIXEL-PANEL-GROUP", "@TOOL-EDGE", "@OUTPUT-LAMP", "@PATCH-RIG", "@FIXTURE-REMOVE-ASKS", "@FIXTURE-TYPE"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  let output: number | undefined;
  let fixture: number | undefined;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    output = OUTPUT;
    await useLayout(page, "Outputs");
    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.getByTestId(`debug-${OUTPUT}`);
    await expect(debug).toHaveCount(1);

    // The Patch shows the universe grid of universe 1 first. Each fixture of the garage rig is a block on its channels, with its name.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    const universe1 = patch.getByRole("grid", { name: "Universe 1" });
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });
    for (const name of ["Mover", "Haze", "UV wash", "Ball", "Strobe"]) await expect(universe1.getByText(name, { exact: true }).first()).toBeVisible();

    // Type a universe, and the Patch shows its grid: the LED Matrix lines of the garage rig in universes 2 to 5.
    const universe = patch.getByLabel("Universe", { exact: true });
    for (const number of [2, 3, 4, 5]) {
      await universe.fill(String(number));
      const grid = patch.getByRole("grid", { name: `Universe ${number}` });
      const strip = `LED Matrix line ${number - 1}`;
      await afterEngine(() => blocksOf(grid, number)).toEqual({ cells: 512, channels: 512, blocks: [{ fixture: strip, from: 1, to: 320 }, { fixture: null, from: 321, to: 512 }] });
      await expect(grid.getByText(strip, { exact: true }).first()).toBeVisible();
    }
    await universe.fill("1");
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });

    // OUTPUT-LAMP (A 110): no fixture is selected, and each cell of a fixture has a ground with no hue, apart from the ground of a free cell. The cyan of the cells goes.
    await expectNeutralCells(universe1.locator("[data-fixture]"), "the universe grid");

    // Select the free cell 1/100. The Universe and Address fields get its universe and its channel.
    const cell = universe1.getByRole("gridcell", { name: `1/${ADDRESS}`, exact: true });
    await cell.click();
    await expect(cell).toHaveAttribute("aria-selected", "true");
    await expect(universe).toHaveValue("1");
    await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(ADDRESS));

    // Add the dimmer from the fixture library, in its mode with one channel, on the selected cell. Its block is on 1/100, with the model as its name (A 3).
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByRole("button", { name: "Add fixture" }).click();
    const added: Block[] = [...UNIVERSE_1.slice(0, -1), { fixture: null, from: 88, to: ADDRESS - 1 }, { fixture: DIMMER.model, from: ADDRESS, to: ADDRESS }, { fixture: null, from: ADDRESS + 1, to: 512 }];
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: added });
    await expect(universe1.getByText(DIMMER.model, { exact: true }).first()).toBeVisible();

    // The engine has the fixture that the operator added, at 1/100.
    const patched = (await query(ENGINE)).patch.filter((p) => p.maker === DIMMER.maker && p.model === DIMMER.model);
    expect(patched.map(({ name, mode, universe, address, channels }) => ({ name, mode, universe, address, channels }))).toEqual([{ name: DIMMER.model, mode: DIMMER.mode, universe: 1, address: ADDRESS, channels: 1 }]);
    fixture = patched[0].fixture;

    // Programmer: select the fixture, then set its intensity to full.
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    await programmer.getByRole("button", { name: DIMMER.model, exact: true }).click();
    await showFader(programmer.page(), "Intensity");
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    // The debug mode of the output: 255 at 1/100, 5 at 1/21, 0 on each other channel of universe 1.
    await afterEngine(async () => {
        const { first, bytes } = await sent(ENGINE, OUTPUT);
        return { first, full: bytes.length >= 512, at100: bytes[ADDRESS - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at100: 255, at21: 5, lit: 2 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");

    await useLayout(page, "Patch");
    // PATCH-MOVE: select the dimmer on the grid, select the free cell 1/200, and move the dimmer there.
    const at = (channel: number) => universe1.getByRole("gridcell", { name: `1/${channel}`, exact: true });
    const move = patch.getByRole("button", { name: "Move fixture", exact: true });
    await at(ADDRESS).click();
    await at(MOVED).click();
    await expect(at(MOVED)).toHaveAttribute("aria-selected", "true");
    await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(MOVED));
    await move.click();
    const dimmerMoved: Block[] = [...UNIVERSE_1.slice(0, -1), { fixture: null, from: 88, to: MOVED - 1 }, { fixture: DIMMER.model, from: MOVED, to: MOVED }, { fixture: null, from: MOVED + 1, to: 512 }];
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: dimmerMoved });
    await expect(patch.getByRole("alert")).toHaveCount(0);
    const placeOf = async (id: number) => (await query(ENGINE)).patch.filter((p) => p.fixture === id).map(({ universe, address, channels }) => ({ universe, address, channels }));
    expect(await placeOf(fixture)).toEqual([{ universe: 1, address: MOVED, channels: 1 }]);

    // The intensity of the dimmer goes to 1/200 at the output, and 1/100 goes to 0. The Mover stays at rest.
    const output1 = async () => {
      const { first, bytes } = await sent(ENGINE, OUTPUT);
      return { first, full: bytes.length >= 512, at100: bytes[ADDRESS - 1], at200: bytes[MOVED - 1], at21: bytes[20], at320: bytes[MOVER + 19], lit: bytes.filter((value) => value !== 0).length };
    };
    await afterEngine(output1).toEqual({ first: 1, full: true, at100: 0, at200: 255, at21: 5, at320: 0, lit: 2 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${MOVED}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveCount(0);

    // Select the Mover on a cell inside its block, select the free cell 1/300, and move the Mover there.
    // Its 23 channels go from 1/1..1/23 to 1/300..1/322 with the same values: 5 at its channel 21, now 1/320.
    const mover = (await query(ENGINE)).patch.find((p) => p.name === "Mover")!;
    const moverValues = (await sent(ENGINE, OUTPUT)).bytes.slice(0, 23);
    await useLayout(page, "Patch");
    await at(5).click();
    await at(MOVER).click();
    await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(MOVER));
    await move.click();
    const moverMoved: Block[] = [
      { fixture: null, from: 1, to: 24 },
      ...UNIVERSE_1.slice(2, -1),
      { fixture: null, from: 88, to: MOVED - 1 },
      { fixture: DIMMER.model, from: MOVED, to: MOVED },
      { fixture: null, from: MOVED + 1, to: MOVER - 1 },
      { fixture: "Mover", from: MOVER, to: MOVER + 22 },
      { fixture: null, from: MOVER + 23, to: 512 },
    ];
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: moverMoved });
    expect(await placeOf(mover.fixture)).toEqual([{ universe: 1, address: MOVER, channels: 23 }]);
    await afterEngine(output1).toEqual({ first: 1, full: true, at100: 0, at200: 255, at21: 0, at320: 5, lit: 2 });
    const { bytes: afterMove } = await sent(ENGINE, OUTPUT);
    expect(afterMove.slice(MOVER - 1, MOVER + 22)).toEqual(moverValues);
    expect(afterMove.slice(0, 23)).toEqual(Array(23).fill(0));
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${MOVER + 20}"]`)).toHaveAttribute("data-value", "5");

    // A move onto a used channel is refused and names the fixture there. Nothing changes: the grid, the patch of the engine, the 512 values at the output.
    const patchedBefore = (await query(ENGINE)).patch;
    const unchanged = async () => {
      await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: moverMoved });
      expect((await query(ENGINE)).patch).toEqual(patchedBefore);
      await afterEngine(output1).toEqual({ first: 1, full: true, at100: 0, at200: 255, at21: 0, at320: 5, lit: 2 });
      expect((await sent(ENGINE, OUTPUT)).bytes).toEqual(afterMove);
    };

    // Select the Mover and the free cell 1/180: its 23 channels 1/180..1/202 include 1/200 of the dimmer.
    await useLayout(page, "Patch");
    await at(MOVER + 5).click();
    await at(180).click();
    await move.click();
    await expect(patch.getByRole("alert")).toContainText(DIMMER.model);
    await unchanged();

    // Select the dimmer and type the address 25, the first channel of the Haze.
    await at(MOVED).click();
    await patch.getByLabel("Address", { exact: true }).fill("25");
    await move.click();
    await expect(patch.getByRole("alert")).toContainText("Haze");
    await unchanged();

    // PATCH-REMOVE: select the dimmer on the grid and remove it. Its block goes from the grid, and 1/200 goes to 0 at the output.
    // TOOL-EDGE (A 108): Remove fixture is a red button, and its press gives the same output as before.
    // FIXTURE-REMOVE-ASKS: the first press shows the dimmer and its cues on the red button. The grid, the patch of the engine and the 512 values do not change.
    const remove = patch.getByRole("button", { name: "Remove fixture" });
    const removeDimmer = patch.getByRole("button", { name: new RegExp(`^Press again to remove ${DIMMER.model}`) });
    await at(MOVED).click();
    await expectRedButton(remove, "Remove fixture");
    await remove.click();
    await expect(removeDimmer).toContainText("No cue uses it");
    await expect(remove).toHaveCount(0);
    await expectRedButton(removeDimmer, "Remove fixture after the first press");
    await unchanged();

    // A press on the free cell 1/180 cancels it: the next press is a first press again, and it removes nothing. The press after it removes the dimmer.
    await at(180).click();
    await expect(removeDimmer).toHaveCount(0);
    await remove.click();
    await expect(removeDimmer).toHaveCount(1);
    await unchanged();
    await removeDimmer.click();
    await expect(remove).toHaveCount(1);
    const freeAfterDimmer: Block[] = [
      ...moverMoved.slice(0, 6),
      { fixture: null, from: 88, to: MOVER - 1 },
      { fixture: "Mover", from: MOVER, to: MOVER + 22 },
      { fixture: null, from: MOVER + 23, to: 512 },
    ];
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: freeAfterDimmer });
    await expect(universe1.getByText(DIMMER.model, { exact: true })).toHaveCount(0);
    await expect(patch.getByRole("alert")).toHaveCount(0);
    const afterDimmer = (await query(ENGINE)).patch;
    expect(afterDimmer.filter((p) => p.fixture === fixture)).toEqual([]);
    expect(afterDimmer.filter((p) => p.name === "Mover").map(({ universe, address, channels }) => ({ universe, address, channels }))).toEqual([{ universe: 1, address: MOVER, channels: 23 }]);
    await afterEngine(output1).toEqual({ first: 1, full: true, at100: 0, at200: 0, at21: 0, at320: 5, lit: 1 });
    expect((await sent(ENGINE, OUTPUT)).bytes.slice(MOVER - 1, MOVER + 22)).toEqual(moverValues);
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(1);
    await expect(debug.locator(`[data-channel="1/${MOVED}"]`)).toHaveCount(0);

    // Select the Mover on a cell inside its block and remove it. Its 23 channels go to 0: 1/320 goes from 5 to 0, and no channel is lit.
    await useLayout(page, "Patch");
    await at(MOVER + 10).click();
    await remove.click();
    await patch.getByRole("button", { name: /^Press again to remove Mover/ }).click();
    const allFree: Block[] = [...moverMoved.slice(0, 6), { fixture: null, from: 88, to: 512 }];
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: allFree });
    await expect(universe1.getByText("Mover", { exact: true })).toHaveCount(0);
    expect((await query(ENGINE)).patch.filter((p) => p.name === "Mover")).toEqual([]);
    await afterEngine(output1).toEqual({ first: 1, full: true, at100: 0, at200: 0, at21: 0, at320: 0, lit: 0 });
    expect((await sent(ENGINE, OUTPUT)).bytes).toEqual(Array(512).fill(0));
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(0);

    // PIXEL-PANEL: select the free cell 1/100. The Universe and Address fields get its universe and its channel.
    await useLayout(page, "Patch");
    await at(ADDRESS).click();
    await expect(at(ADDRESS)).toHaveAttribute("aria-selected", "true");
    await expect(universe).toHaveValue("1");
    await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(ADDRESS));

    // Type 4 columns and 3 rows, and add the pixel panel. Its block is on 1/100 to 1/135, with the name "Pixel panel".
    const columns = patch.getByLabel("Columns", { exact: true });
    const rows = patch.getByLabel("Rows", { exact: true });
    await expect(columns).toBeVisible();
    await expect(rows).toBeVisible();
    await columns.fill(String(PANEL.columns));
    await rows.fill(String(PANEL.rows));
    await patch.getByRole("button", { name: "Add pixel panel", exact: true }).click();
    const withPanel: Block[] = [
      ...allFree.slice(0, -1),
      { fixture: null, from: 88, to: ADDRESS - 1 },
      { fixture: PANEL.name, from: ADDRESS, to: ADDRESS + PANEL_CHANNELS - 1 },
      { fixture: null, from: ADDRESS + PANEL_CHANNELS, to: 512 },
    ];
    await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: withPanel });
    await expect(universe1.getByText(PANEL.name, { exact: true }).first()).toBeVisible();
    await expect(patch.getByRole("alert")).toHaveCount(0);

    // The engine has one fixture for the panel at 1/100: 36 channels, and a grid of 4 columns and 3 rows.
    const panels = (await query(ENGINE)).patch.filter((p) => p.name === PANEL.name);
    expect(panels.map(({ universe, address, channels, layout }) => ({ universe, address, channels, layout }))).toEqual([
      { universe: 1, address: ADDRESS, channels: PANEL_CHANNELS, layout: { width: PANEL.columns, height: PANEL.rows } },
    ]);

    // PIXEL-PANEL-GROUP: the engine has the group "Pixel panel" with the 12 pixels of the panel, one light for each pixel, on a grid of 4 columns and 3 rows, row by row.
    const [{ first }] = panels;
    expect((await query(ENGINE)).groups.filter(({ name }) => name === PANEL.name)).toEqual([
      {
        name: PANEL.name,
        members: Array.from({ length: PANEL.columns * PANEL.rows }, (_, pixel) => ({ Light: { light: first + pixel } })),
        grid: { columns: PANEL.columns, rows: PANEL.rows, cells: Array.from({ length: PANEL.columns * PANEL.rows }, (_, pixel) => [(pixel % PANEL.columns) + 1, Math.floor(pixel / PANEL.columns) + 1]) },
      },
    ]);

    // The output of the panel, and the channel before it and after it. At rest each channel is 0.
    const panelOutput = async () => {
      const { first, bytes } = await sent(ENGINE, OUTPUT);
      return { first, full: bytes.length >= 512, before: bytes[ADDRESS - 2], panel: bytes.slice(ADDRESS - 1, ADDRESS - 1 + PANEL_CHANNELS), after: bytes[ADDRESS - 1 + PANEL_CHANNELS], lit: bytes.filter((value) => value !== 0).length };
    };
    await afterEngine(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(0, 0, 0), after: 0, lit: 0 });

    // Programmer: select the panel, then set the colour Red 100%, Green 50%, Blue 0%. Each of the 12 pixels sends 255, 128, 0.
    // The fixture and its group have the same name: the fixture button is in the group "Fixtures" of the programmer (A 16).
    await useLayout(page, "Programmer");
    const panelButton = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: PANEL.name, exact: true });
    await panelButton.click();
    await expect(panelButton).toHaveAttribute("aria-pressed", "true");
    await faderTo(programmer, "Red", 100);
    await faderTo(programmer, "Green", 50);
    await faderTo(programmer, "Blue", 0);
    await afterEngine(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(255, 128, 0), after: 0, lit: 24 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(24);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + 1}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + 2}"]`)).toHaveCount(0);
    await expect(debug.locator(`[data-channel="1/${ADDRESS + PANEL_CHANNELS - 3}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + PANEL_CHANNELS - 2}"]`)).toHaveAttribute("data-value", "128");

    // Change the colour: Red 0%, Blue 100%. Each pixel sends 0, 128, 255.
    await useLayout(page, "Programmer");
    await faderTo(programmer, "Red", 0);
    await faderTo(programmer, "Blue", 100);
    await afterEngine(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(0, 128, 255), after: 0, lit: 24 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(24);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveCount(0);
    await expect(debug.locator(`[data-channel="1/${ADDRESS + 1}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + 2}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + PANEL_CHANNELS - 1}"]`)).toHaveAttribute("data-value", "255");

    // PIXEL-PANEL-GROUP: press the group button "Pixel panel" in the group "Groups" of the programmer. The programmer shows the grid of the group:
    // 4 columns and 3 rows, and each of the 12 cells has a pixel of the panel.
    await useLayout(page, "Programmer");
    const panelGroup = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: PANEL.name, exact: true });
    await panelGroup.click();
    await expect(panelGroup).toHaveAttribute("aria-pressed", "true");
    const panelGrid = programmer.getByRole("grid", { name: PANEL.name, exact: true });
    await expect(panelGrid).toBeVisible();
    await expect(programmer.getByLabel("Columns", { exact: true })).toHaveValue(String(PANEL.columns));
    await expect(programmer.getByLabel("Rows", { exact: true })).toHaveValue(String(PANEL.rows));
    await expect(panelGrid.getByRole("gridcell")).toHaveCount(PANEL.columns * PANEL.rows);
    for (let row = 1; row <= PANEL.rows; row++)
      for (let column = 1; column <= PANEL.columns; column++)
        await expect(panelGrid.getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true })).toHaveText(PANEL.name);

    // Set the colour of the group: Red 100%, Green 0%, Blue 50%. Each of the 12 pixels sends 255, 0, 128. The channels before and after the panel stay at 0.
    await faderTo(programmer, "Red", 100);
    await faderTo(programmer, "Green", 0);
    await faderTo(programmer, "Blue", 50);
    await afterEngine(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(255, 0, 128), after: 0, lit: 24 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(24);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + 1}"]`)).toHaveCount(0);
    await expect(debug.locator(`[data-channel="1/${ADDRESS + 2}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + PANEL_CHANNELS - 3}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${ADDRESS + PANEL_CHANNELS - 1}"]`)).toHaveAttribute("data-value", "128");

    // FIXTURE-TYPE: set the intensity of the group to full and press Record. Cue stack 1 starts with the values of the group, and the output does not change.
    await useLayout(page, "Programmer");
    await faderTo(programmer, "Intensity", 100);
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(panelGroup).toHaveAttribute("aria-pressed", "false");
    await afterEngine(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(255, 0, 128), after: 0, lit: 24 });

    // Change the panel to the PAR, which has no heads: the output sends the intensity and the colour of the cue at the dimmer, Red and Blue of the PAR.
    const lit = async () => (await litOf(ENGINE)).lit;
    const par = { [`1/${ADDRESS}`]: 255, [`1/${ADDRESS + 1}`]: 255, [`1/${ADDRESS + 3}`]: 128 };
    await useLayout(page, "Patch");
    await at(ADDRESS).click();
    await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
    await changeTo(patch, PANEL.name, PAR);
    await afterEngine(lit, "Cue stack 1 after the change of the panel to the PAR").toEqual(par);

    // The PAR is in the group of the panel: the group button at 50% gives 128 at its dimmer. Release gives the PAR back to Cue stack 1.
    await useLayout(page, "Programmer");
    await panelGroup.click();
    await faderTo(programmer, "Intensity", 50);
    await afterEngine(lit).toEqual({ ...par, [`1/${ADDRESS}`]: 128 });
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await afterEngine(lit).toEqual(par);

    // Change the PAR to the Beam Ball, with a dimmer and 10 heads: the dimmer gets the intensity, and Red and Blue of each head the colour.
    await useLayout(page, "Patch");
    await changeTo(patch, PANEL.name, BEAM_BALL);
    await afterEngine(lit, "Cue stack 1 after the change of the PAR to the Beam Ball").toEqual({
      [`1/${ADDRESS + 5}`]: 255,
      ...Object.fromEntries(Array.from({ length: 10 }, (_, head) => [[`1/${ADDRESS + 7 + 4 * head}`, 255], [`1/${ADDRESS + 9 + 4 * head}`, 128]]).flat()),
    });

    // Change it to the wash, which has zoom. The profile has focus and prism, but the desk has no value for them. Its file gives both colour wheels as a fine byte, so the desk sends no colour to them. The first press says that colour and beam go.
    await changeTo(patch, PANEL.name, ZOOM_WASH);
    await pickType(patch, PROFILE);
    await patch.getByRole("button", { name: "Change fixture type", exact: true }).click();
    await expect(patch.getByRole("button", { name: `Press again to change ${PANEL.name} to ${PROFILE.maker} ${PROFILE.model}` })).toHaveText(/It has no colour, beam$/);
  } finally {
    if (fixture !== undefined) {
      await send(ENGINE, { ReleaseIntensity: { target: { Fixture: { fixture } } } });
      await send(ENGINE, { Unpatch: { fixture } });
    }
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    udp.close();
  }
});

// PATCH-CONFLICT (Q10): the operator adds the dimmer on a cell that the Mover uses (1/1 to 1/23): its first channel, a channel inside, its last channel.
// The desk refuses it and names the Mover. The grid, the patch of the engine and the DMX output do not change. The Mover stays at rest (5 at 1/21).
for (const used of [1, 10, 23]) {
  test(`add a fixture on the cell 1/${used} that the Mover uses: the desk refuses it, names the Mover, and nothing changes`, { tag: ["@PATCH-CONFLICT"] }, async ({ page, engine: ENGINE }) => {
    const udp = createSocket("udp4");
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const to = `127.0.0.1:${udp.address().port}`;
    let output: number | undefined;
    try {
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");

      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
      output = OUTPUT;
      await useLayout(page, "Outputs");
      const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
      await line.getByRole("button", { name: "Debug" }).click();
      const debug = line.getByTestId(`debug-${OUTPUT}`);
      await expect(debug).toHaveCount(1);

      await useLayout(page, "Patch");
      const patch = page.getByRole("region", { name: "Patch" });
      const universe1 = patch.getByRole("grid", { name: "Universe 1" });
      await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });

      // The state before: the output at rest, and the patch of the engine.
      const rest = async () => {
        const { first, bytes } = await sent(ENGINE, OUTPUT);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      };
      await afterEngine(rest).toEqual({ first: 1, full: true, at21: 5, lit: 1 });
      const before = (await sent(ENGINE, OUTPUT)).bytes;
      const patched = (await query(ENGINE)).patch;

      // Type the used address and add the dimmer from the fixture library, in its mode with one channel.
      await patch.getByLabel("Universe", { exact: true }).fill("1");
      await patch.getByLabel("Address", { exact: true }).fill(String(used));
      await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
      await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
      await patch.getByRole("radio", { name: DIMMER.mode }).click();
      await patch.getByRole("button", { name: "Add fixture" }).click();

      // The desk refuses it and names the Mover.
      await expect(patch.getByRole("alert")).toContainText("Mover");

      // The grid does not change.
      await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });
      await expect(universe1.getByText(DIMMER.model, { exact: true })).toHaveCount(0);

      // The engine has the same patch, and the DMX output has the same 512 values.
      expect((await query(ENGINE)).patch).toEqual(patched);
      await afterEngine(rest).toEqual({ first: 1, full: true, at21: 5, lit: 1 });
      expect((await sent(ENGINE, OUTPUT)).bytes).toEqual(before);
      await useLayout(page, "Outputs");
      await expect(debug.locator("[data-channel]")).toHaveCount(1);
    } finally {
      for (const p of (await query(ENGINE)).patch.filter((p) => p.model === DIMMER.model)) await send(ENGINE, { Unpatch: { fixture: p.fixture } });
      if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
      udp.close();
    }
  });
}

// PATCH-CHANNEL: the Patch has one selected channel. A press on a cell of the universe grid sets it, and the grid and the Why view show it.
// The Universe and Address fields hold the target of "Add fixture" and "Move fixture". A press on a cell also fills them with its channel.
// Typing in them only sets that target. It does not select a channel, and it does not change the Why view. The Universe field still shows the grid of its universe.
// The operator records the UV wash at 50% as Cue stack 1, so the Why view of 1/27 names that cue stack. The output covers universes 1 and 2.

/** Each channel of the universes of the output that is not 0, with its value, for example { "1/21": 5 }. */
async function litOf(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 1024, lit: Object.fromEntries(bytes.flatMap((value, at): [string, number][] => (value > 0 ? [[`${first + Math.floor(at / 512)}/${(at % 512) + 1}`, value]] : []))) };
}

/** Checks the lines of the Why view: the element with the label of a line has the text of the line. */
async function expectWhy(why: Locator, lines: Record<string, string>) {
  await useLayout(why.page(), "Patch");
  for (const [label, text] of Object.entries(lines)) await expect(why.getByLabel(label, { exact: true })).toHaveText(text);
}

/** The Why view of 1/27: the UV wash gets its value from Cue 1 of Cue stack 1, on the button in column 1, row 1. */
const WHY_UV_WASH = { Channel: "1/27", Fixture: "UV wash", Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" };
const NO_CHANNEL = "Select a channel on the universe grid.";

test("press the cell 1/27 of the universe grid, then type Universe and Address: the typed channel is only the target of Add fixture and Move fixture, and the selected cell and the Why view stay on the pressed channel", { tag: ["@PATCH-CHANNEL", "@WHY-PANE"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of universes 1 and 2, in debug mode. At rest only the colour macro of the Mover sends: 5 at 1/21.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 2 }, rate: null } })).toBe("Accepted");
    await useLayout(page, "Outputs");
    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.getByTestId(`debug-${OUTPUT}`);
    await expect(debug).toHaveCount(1);
    /** Checks the output at the engine and in the debug mode of the UI: `lit` and no other channel that is not 0. */
    const expectOutput = async (lit: Record<string, number>) => {
      await afterEngine(() => litOf(ENGINE)).toEqual({ first: 1, full: true, lit });
      await useLayout(page, "Outputs");
      await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
      for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
    };
    await expectOutput({ "1/21": 5 });

    // Record the UV wash at 50% as Cue stack 1. It runs, and the output sends 128 at 1/27.
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    await selectFixture(fixtures.getByRole("button", { name: "UV wash", exact: true }));
    await faderTo(programmer, "Intensity", 50);
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(fixtures.getByRole("button", { name: "UV wash", exact: true })).toHaveAttribute("aria-pressed", "false");
    const rest = { "1/21": 5, "1/27": 128 };
    await expectOutput(rest);

    // Why is a view of its own at the right of the Patch (WHY-PANE): the Patch has no button Why, and the view asks for a channel with no press on the grid.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    const universe = patch.getByLabel("Universe", { exact: true });
    const address = patch.getByLabel("Address", { exact: true });
    const why = page.getByRole("region", { name: "Why", exact: true });
    const gridOf = (number: number) => patch.getByRole("grid", { name: `Universe ${number}`, exact: true });
    const cellOf = (number: number, channel: number) => gridOf(number).getByRole("gridcell", { name: `${number}/${channel}`, exact: true });
    const selected = (number: number) => gridOf(number).locator('[aria-selected="true"]');
    await expect(patch.getByRole("button", { name: "Why", exact: true }), "the Patch has no button Why: Why is a view of its own").toHaveCount(0);
    await expect(why).toHaveCount(1);
    await expect(why).toContainText(NO_CHANNEL);

    // Type the channel 1/27 into the fields and press Enter. It is only a target: no cell is selected, and the Why view still asks for a channel.
    await universe.fill("1");
    await address.fill("27");
    await address.press("Enter");
    await expect(selected(1)).toHaveCount(0);
    await expect(why).toContainText(NO_CHANNEL);

    // Press the cell 1/27 of the UV wash: it is the selected channel. The Why view names Cue stack 1, and the fields keep the channel.
    await cellOf(1, 27).click();
    await expect(cellOf(1, 27)).toHaveAttribute("aria-selected", "true");
    await expect(universe).toHaveValue("1");
    await expect(address).toHaveValue("27");
    await expectWhy(why, WHY_UV_WASH);

    // Type the address 100 and press Enter: the free cell 1/100 is not selected, 1/27 stays selected, and the Why view stays on 1/27.
    await address.fill("100");
    await address.press("Enter");
    await expect(address).toHaveValue("100");
    await expect(cellOf(1, 100)).not.toHaveAttribute("aria-selected", "true");
    await expect(cellOf(1, 27)).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, WHY_UV_WASH);

    // Type the universe 2 and the address 400. The Universe field shows the grid of universe 2 (its LED Matrix line is on 2/1 to 2/320).
    // The cell 2/27 is not selected, because the selected channel is 1/27. The Why view stays on 1/27.
    await universe.fill("2");
    await expect(gridOf(2)).toBeVisible();
    await address.fill("400");
    await address.press("Enter");
    await expect(cellOf(2, 27)).not.toHaveAttribute("aria-selected", "true");
    await expect(cellOf(2, 400)).not.toHaveAttribute("aria-selected", "true");
    await expectWhy(why, WHY_UV_WASH);

    // Add the dimmer. The typed channel is its target: it goes to 2/400, and not to the selected channel 1/27.
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByRole("button", { name: "Add fixture", exact: true }).click();
    const dimmerAt = (universe: number, address: number): Block[] => [
      ...(universe === 1 ? UNIVERSE_1.slice(0, -1) : [{ fixture: "LED Matrix line 1", from: 1, to: 320 }]),
      { fixture: null, from: universe === 1 ? 88 : 321, to: address - 1 },
      { fixture: DIMMER.model, from: address, to: address },
      { fixture: null, from: address + 1, to: 512 },
    ];
    await afterEngine(() => blocksOf(gridOf(2), 2)).toEqual({ cells: 512, channels: 512, blocks: dimmerAt(2, 400) });
    await expect(patch.getByRole("alert")).toHaveCount(0);
    const placeOf = async () => (await query(ENGINE)).patch.filter((p) => p.model === DIMMER.model).map(({ fixture, universe, address, channels }) => ({ fixture, universe, address, channels }));
    const [{ fixture }] = await placeOf();
    expect(await placeOf()).toEqual([{ fixture, universe: 2, address: 400, channels: 1 }]);
    await expect(cellOf(2, 400)).not.toHaveAttribute("aria-selected", "true");
    await expectWhy(why, WHY_UV_WASH);

    // Set the intensity of the dimmer to full in the programmer: the output sends 255 at 2/400, and the UV wash stays at 128.
    await useLayout(page, "Programmer");
    await selectFixture(fixtures.getByRole("button", { name: DIMMER.model, exact: true }));
    await faderTo(programmer, "Intensity", 100);
    const full = { ...rest, "2/400": 255 };
    await expectOutput(full);
    await expectWhy(why, WHY_UV_WASH);

    // Type the universe 1 again: the grid of universe 1 shows 1/27 as the selected cell. The address field holds 401, the next free place after the dimmer, and 1/400 is not selected.
    await universe.fill("1");
    await expect(gridOf(1)).toBeVisible();
    await expect(cellOf(1, 27)).toHaveAttribute("aria-selected", "true");
    await expect(cellOf(1, 400)).not.toHaveAttribute("aria-selected", "true");
    await expectWhy(why, WHY_UV_WASH);

    // Select the dimmer on the grid of universe 2: its cell 2/400 is the selected channel and the selected fixture. The fields get 2/400.
    await universe.fill("2");
    await cellOf(2, 400).click();
    await expect(cellOf(2, 400)).toHaveAttribute("aria-selected", "true");
    await expect(universe).toHaveValue("2");
    await expect(address).toHaveValue("400");
    await expectWhy(why, { Channel: "2/400", Fixture: DIMMER.model });

    // Type the target 1/200 and press Enter. The grid of universe 1 shows, and 1/200 is not selected. The Why view stays on 2/400.
    await universe.fill("1");
    await expect(gridOf(1)).toBeVisible();
    await address.fill("200");
    await address.press("Enter");
    await expect(cellOf(1, 200)).not.toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: "2/400", Fixture: DIMMER.model });

    // Move the dimmer: it goes to the typed channel 1/200. The output sends 255 at 1/200 and no value at 2/400.
    await patch.getByRole("button", { name: "Move fixture", exact: true }).click();
    await afterEngine(() => blocksOf(gridOf(1), 1)).toEqual({ cells: 512, channels: 512, blocks: dimmerAt(1, 200) });
    await expect(patch.getByRole("alert")).toHaveCount(0);
    expect(await placeOf()).toEqual([{ fixture, universe: 1, address: 200, channels: 1 }]);
    await expectOutput({ ...rest, "1/200": 255 });

    // The selected channel is still 2/400, and no fixture is on it now. The Why view shows that channel.
    await useLayout(page, "Patch");
    await expectWhy(why, { Channel: "2/400" });
    await expect(why.getByLabel("Fixture", { exact: true })).toHaveCount(0);

    // A press on a free cell is the selected channel again, and it fills the fields: the typed target is gone.
    await cellOf(1, 150).click();
    await expect(cellOf(1, 150)).toHaveAttribute("aria-selected", "true");
    await expect(universe).toHaveValue("1");
    await expect(address).toHaveValue("150");
    await expectWhy(why, { Channel: "1/150" });
    await expect(why.getByLabel("Fixture", { exact: true })).toHaveCount(0);
  } finally {
    for (const p of (await query(ENGINE)).patch.filter((p) => p.model === DIMMER.model)) {
      await send(ENGINE, { ReleaseIntensity: { target: { Fixture: { fixture: p.fixture } } } });
      await send(ENGINE, { Unpatch: { fixture: p.fixture } });
    }
    await send(ENGINE, { RemoveOutput: { output: OUTPUT } });
    udp.close();
  }
});

// The steps that FIXTURE-OUT-OF-CUES, FIXTURE-MODE and FIXTURE-TYPE share: the output list, the programmer, Record, Update and Undo, the buttons of Execute, and a fixture type in the Patch.

/** Turns on the debug mode of the DDP output to `address` in the output list. */
async function debugOf(page: Page, address: string) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${address}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** Checks the output at the engine and in the debug mode of the UI: `lit` and no other channel that is not 0. */
async function expectOutput(engine: string, debug: Locator, lit: Record<string, number>) {
  await afterEngine(() => litOf(engine)).toEqual({ first: 1, full: true, lit });
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** The fixture buttons of the programmer. */
const fixturesOf = (page: Page) => programmerOf(page).getByRole("group", { name: "Fixtures", exact: true });

/** In the programmer, selects the fixtures `names` in their order. */
async function select(page: Page, names: string[]) {
  await useLayout(page, "Programmer");
  for (const name of names) {
    const button = fixturesOf(page).getByRole("button", { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
}

/** In the programmer, selects the fixtures `names` and sets their intensity to `percent`. */
async function program(page: Page, names: string[], percent: 50 | 100) {
  await select(page, names);
  await faderTo(programmerOf(page), "Intensity", percent);
}

const executeOf = (page: Page) => page.getByRole("region", { name: "Execute", exact: true });
const stackName = (n: number) => new RegExp(`^Cue stack ${n}\\b`);
/** The button of Cue stack `n` in Execute. */
const stackOf = (page: Page, n: number) => executeOf(page).getByRole("grid").getByRole("button", { name: stackName(n) });

/** Presses the button of Cue stack `n` in Execute: it then runs (`runs`) or it stops. */
async function press(page: Page, n: number, runs: boolean) {
  await useLayout(page, "Show");
  await stackOf(page, n).click();
  await expect(stackOf(page, n)).toHaveAttribute("aria-pressed", String(runs));
}

/** Presses Record in the programmer: the new Cue stack `n` starts and sends `lit`, and the programmer clears the selection. Its button then stops it, and the output is at `rest`. */
async function recordNew(engine: string, debug: Locator, n: number, lit: Record<string, number>, rest: Record<string, number> = REST) {
  const page = debug.page();
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await expect(fixturesOf(page).locator('[aria-pressed="true"]')).toHaveCount(0);
  await useLayout(page, "Show");
  await expect(stackOf(page, n)).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
  await press(page, n, false);
  await expectOutput(engine, debug, rest);
}

/** In the programmer, holds the intensity of the fixture `name` at `percent`, then presses Update and Confirm: the cue below gets it, and Undo is on. Release in the bar gives the fixture back to its cue. */
async function updateIntensity(page: Page, name: string, percent: 50 | 100) {
  await program(page, [name], percent);
  await programmerOf(page).getByRole("button", { name: "Update", exact: true }).click();
  const list = programmerOf(page).getByRole("region", { name: "Update", exact: true });
  await list.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(undoOf(page)).not.toHaveAttribute("aria-disabled", "true");
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
}

/** Finds the fixture type `type` in the library of the Patch `patch` and picks its mode. */
async function pickType(patch: Locator, type: typeof DIMMER) {
  await patch.getByLabel("Fixture type", { exact: true }).fill(type.model);
  await patch.getByRole("option", { name: `${type.maker} ${type.model}` }).click();
  await patch.getByRole("radiogroup", { name: "Mode", exact: true }).first().getByRole("radio", { name: new RegExp(`^${type.mode}`) }).click();
}

/** Changes the fixture `name`, whose options are open in the Patch `patch`, to the type and the mode `type`: the first press on "Change fixture type" shows the new type, and the second press changes the fixture. */
async function changeTo(patch: Locator, name: string, type: typeof DIMMER) {
  await pickType(patch, type);
  await patch.getByRole("button", { name: "Change fixture type", exact: true }).click();
  await patch.getByRole("button", { name: `Press again to change ${name} to ${type.maker} ${type.model}` }).click();
  await expect(patch.getByRole("listitem").filter({ hasText: `${name}, ${type.maker} ${type.model}, ${type.mode}` })).toHaveCount(1);
  await expect(patch.getByRole("alert")).toHaveCount(0);
}

// FIXTURE-OUT-OF-CUES (FR2.1, DP2.1, DP8): Remove fixture in the Patch removes the fixture from each cue, as the delete of a fixture in MagicQ, also while a cue stack plays.
// The operator records Cue stack 1 with cue timing: Cue 1 holds the Mover, the UV wash and the Ball at full, and Cue 2 holds the Mover and the UV wash at 50%.
// Cue stack 2 holds the UV wash and the Ball at 50%. While Cue stack 1 plays Cue 1, the operator removes the UV wash on the universe grid. The desk does not refuse it.
// Cue stack 1 stays on Cue 1. In each frame from the press, the Mover and the Ball keep the values of Cue 1, and the dimmer of the UV wash at 1/27 goes from 255 to 0 and stays at 0.
// Go gives Cue 2 with only the Mover. Cue stack 2, stopped at the removal, plays only the Ball. A dimmer that the operator then adds on the free address 1/27 gets no value from a cue.
// Before the removal an Update sets the UV wash in Cue stack 2 to full.
// UNDO: after the copy of the show file, Cue stack 1 plays Cue 1 again and Undo takes the changes back, the last one first: the dimmer goes, then the UV wash comes back and Cue 1 gives it its light, and then the Update goes.
// In each frame of these presses, the Mover and the Ball keep the values of Cue 1.
// The engine saves the show file. A new engine opens a copy of it, and each cue stack gives the same DMX output.

/** The cues of FIXTURE-OUT-OF-CUES at the output: the dimmers of the Mover at 1/6 and 1/14, its colour macro at 5 at 1/21, the dimmer of the UV wash at 1/27 and the master dimmer of the Ball at 1/36. */
const CUE_1 = { "1/6": 255, "1/14": 255, "1/21": 5, "1/27": 255, "1/36": 255 };
const CUE_2 = { "1/6": 128, "1/14": 128, "1/21": 5, "1/27": 128 };
const STACK_2 = { "1/21": 5, "1/27": 128, "1/36": 128 };
const REST = { "1/21": 5 };
/** The same output with nothing at the address of the UV wash, 1/27. */
const withoutUv = (lit: Record<string, number>) => Object.fromEntries(Object.entries(lit).filter(([channel]) => channel !== "1/27"));
/** The universe grid of universe 1 with the UV wash removed: 1/27 to 1/30 are free. */
const NO_UV: Block[] = [...UNIVERSE_1.slice(0, 3), { fixture: null, from: 27, to: 30 }, ...UNIVERSE_1.slice(4)];
/** The universe grid of universe 1 with the dimmer on the free address 1/27. */
const DIMMER_AT_27: Block[] = [...UNIVERSE_1.slice(0, 3), { fixture: DIMMER.model, from: 27, to: 27 }, { fixture: null, from: 28, to: 30 }, ...UNIVERSE_1.slice(4)];

test("record cues with the UV wash and other fixtures, then remove the UV wash in the Patch while Cue stack 1 plays: each cue keeps its other fixtures, a cue stack that plays or that was stopped sends the same values for them and nothing at the free address 1/27, also for a dimmer that the operator adds there, and also after the desk opens the show file again", { tag: ["@FIXTURE-OUT-OF-CUES", "@REMOVE-UNDER-PLAY-TESTS", "@PATCH-RIG", "@FIXTURE-REMOVE-ASKS", "@UNDO"] }, async ({ page, engine: ENGINE, network, frames: allFrames, clock, show, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  /** The channels of each frame that the fake device received, in the order of arrival. */
  const frames = () => allFrames().filter((frame) => frame.device === device.name).map((frame) => frame.channels);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of universes 1 and 2 to the fake device, in debug mode. At rest only the colour macro of the Mover sends: 5 at 1/21.
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 2 }, rate: null } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);

  const execute = executeOf(page);
  /** The cell of Cue stack `n` in Execute, with Go and the Active cue of a cue stack with cue timing. */
  const cellOf = (n: number) => execute.getByRole("gridcell").filter({ has: page.getByRole("button", { name: stackName(n) }) });
  const activeOf = (n: number) => cellOf(n).getByRole("group", { name: "Active cue", exact: true });

  // Cue stack 1, Cue 1: select the Mover, the UV wash and the Ball, set the intensity to full and press Record.
  await program(page, ["Mover", "UV wash", "Ball"], 100);
  await expectOutput(ENGINE, debug, CUE_1);
  await recordNew(ENGINE, debug, 1, CUE_1);

  // Cue stack 1, Cue 2: select the Mover and the UV wash and set the intensity to 50%. Record in the options of Cue stack 1 adds Cue 2. Cue timing makes it wait for Go at each cue.
  await program(page, ["Mover", "UV wash"], 50);
  await expectOutput(ENGINE, debug, CUE_2);
  await useLayout(page, "Show");
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await optionsButton.click();
  await expect(optionsButton).toHaveAttribute("aria-pressed", "true");
  await stackOf(page, 1).click();
  const options = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
  await options.getByRole("button", { name: "Record Cue 2", exact: true }).click();
  await expect(options.getByRole("group", { name: /^Cue \d+$/ })).toHaveCount(2);
  const cueTiming = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true });
  await cueTiming.click();
  await expect(cueTiming).toHaveAttribute("aria-checked", "true");
  await optionsButton.click();
  await expect(optionsButton).toHaveAttribute("aria-pressed", "false");
  await expect(stackOf(page, 1)).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Cue stack 2: select the UV wash and the Ball, set the intensity to 50% and press Record.
  await program(page, ["UV wash", "Ball"], 50);
  await expectOutput(ENGINE, debug, STACK_2);
  await recordNew(ENGINE, debug, 2, STACK_2);

  // Cue stack 2 plays. Update stores the UV wash at full into its cue, and Undo can take it back.
  await press(page, 2, true);
  await updateIntensity(page, "UV wash", 100);
  await expectOutput(ENGINE, debug, { ...STACK_2, "1/27": 255 });
  await press(page, 2, false);

  // Cue stack 1 plays Cue 1.
  await press(page, 1, true);
  await expect(activeOf(1)).toHaveText("Cue 1");
  await expectOutput(ENGINE, debug, CUE_1);

  // Select the UV wash on the universe grid and remove it while Cue stack 1 plays. The desk does not refuse it: its block goes from the grid and from the patch of the engine.
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  const universe1 = patch.getByRole("grid", { name: "Universe 1" });
  const at = (channel: number) => universe1.getByRole("gridcell", { name: `1/${channel}`, exact: true });
  await at(27).click();
  await expect(at(27)).toHaveAttribute("aria-selected", "true");
  // FIXTURE-REMOVE-ASKS: the first press shows the UV wash and its 3 cues, and it removes nothing: Cue stack 1 still sends Cue 1.
  await patch.getByRole("button", { name: "Remove fixture", exact: true }).click();
  const removeUv = patch.getByRole("button", { name: /^Press again to remove UV wash/ });
  await expect(removeUv).toContainText("3 cues use it");
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });
  await afterEngine(() => litOf(ENGINE)).toEqual({ first: 1, full: true, lit: CUE_1 });
  const atRemove = frames().length;
  await removeUv.click();
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: NO_UV });
  await expect(patch.getByRole("alert")).toHaveCount(0);
  expect((await query(ENGINE)).patch.filter((p) => p.name === "UV wash")).toEqual([]);

  /** The lights of Cue 1 in each frame from the frame `from`: the two dimmers of the Mover and its colour macro, the UV wash and the Ball, and the number of channels that are not 0. */
  const lightsFrom = (from: number) => frames().slice(from).map((channels) => ({ spot: channels[5], wash: channels[13], at21: channels[20], uv: channels[26], ball: channels[35], lit: channels.filter((value) => value > 0).length }));
  /** The frames that change a light other than the UV wash. */
  const otherLightChanged = ({ spot, wash, at21, ball }: ReturnType<typeof lightsFrom>[number]) => spot !== 255 || wash !== 255 || at21 !== 5 || ball !== 255;
  // DP8: the cues change in the same frame as the Patch. In each frame from the press, the Mover and the Ball keep the values of Cue 1.
  // The dimmer of the UV wash at 1/27 sends 255 until the frame of the removal, then 0 in each frame after it.
  await clock.advance(await framePeriod(ENGINE));
  const removing = lightsFrom(atRemove);
  expect(removing.length).toBeGreaterThan(0);
  expect(removing.filter(otherLightChanged)).toEqual([]);
  const gone = removing.findIndex(({ uv }) => uv === 0);
  expect(gone).toBeGreaterThanOrEqual(0);
  expect(removing.slice(0, gone).filter(({ uv, lit }) => uv !== 255 || lit !== 5)).toEqual([]);
  expect(removing.slice(gone).filter(({ uv, lit }) => uv !== 0 || lit !== 4)).toEqual([]);

  // Cue stack 1 still plays Cue 1: the Mover and the Ball keep their values, and nothing at the free address 1/27.
  await useLayout(page, "Show");
  await expect(stackOf(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(activeOf(1)).toHaveText("Cue 1");
  await expectOutput(ENGINE, debug, withoutUv(CUE_1));

  /** Go on Cue stack 1, which plays Cue 1: Cue 2 sends only the Mover. Its button stops it. Then Cue stack 2 sends only the Ball. Nothing at 1/27 at any time. */
  const goAndStack2 = async (engine: string, debug: Locator) => {
    await useLayout(page, "Show");
    await cellOf(1).getByRole("button", { name: "Go", exact: true }).click();
    await expect(activeOf(1)).toHaveText("Cue 2");
    await expectOutput(engine, debug, withoutUv(CUE_2));
    await press(page, 1, false);
    await expectOutput(engine, debug, REST);
    await press(page, 2, true);
    await expectOutput(engine, debug, withoutUv(STACK_2));
    await press(page, 2, false);
    await expectOutput(engine, debug, REST);
  };
  /** Cue stack 1 starts again after a stop: Cue 1 sends the Mover and the Ball, and nothing at 1/27. Then Go and Cue stack 2. */
  const playsAgain = async (engine: string, debug: Locator) => {
    await press(page, 1, true);
    await expect(activeOf(1)).toHaveText("Cue 1");
    await expectOutput(engine, debug, withoutUv(CUE_1));
    await goAndStack2(engine, debug);
  };

  // Go: Cue 2 holds only the Mover now. Stop Cue stack 1. Cue stack 2 was stopped at the removal: it plays only the Ball.
  await goAndStack2(ENGINE, debug);

  // Add the dimmer on the free cell 1/27. No cue holds the UV wash, so no cue sends a value to the dimmer.
  await useLayout(page, "Patch");
  await at(27).click();
  await expect(patch.getByLabel("Address", { exact: true })).toHaveValue("27");
  await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
  await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
  await patch.getByRole("radio", { name: DIMMER.mode }).click();
  await patch.getByRole("button", { name: "Add fixture", exact: true }).click();
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: DIMMER_AT_27 });
  await expect(patch.getByRole("alert")).toHaveCount(0);
  await expectOutput(ENGINE, debug, REST);

  // Each cue stack sends nothing to the dimmer.
  await playsAgain(ENGINE, debug);

  // The engine saves each change into the show file: it holds the dimmer at 1/27 and no UV wash. The desk opens a copy of it in a new engine. The output is at rest.
  const saved = () => (JSON.parse(readFileSync(show, "utf8")).patch as Array<{ name: string; at: { universe: number; address: number } }>).map(({ name, at }) => `${name} at ${at.universe}/${at.address}`);
  await afterFile(show, saved).toContain(`${DIMMER.model} at 1/27`);
  expect(saved().filter((fixture) => fixture.startsWith("UV wash"))).toEqual([]);
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);

  // UNDO while Cue stack 1 plays Cue 1. The first press takes the dimmer out again: 1/27 is free, and the output stays.
  await press(page, 1, true);
  await expectOutput(ENGINE, debug, withoutUv(CUE_1));
  const atUndo = frames().length;
  await pressUndo(page);
  await useLayout(page, "Patch");
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: NO_UV });
  await expectOutput(ENGINE, debug, withoutUv(CUE_1));
  // The second press gives the UV wash back to the Patch and to its cues: Cue 1 gives it its 255 at 1/27. The Mover and the Ball keep their values in each frame, and Cue stack 1 stays on Cue 1.
  await pressUndo(page);
  await expectOutput(ENGINE, debug, CUE_1);
  await clock.advance(await framePeriod(ENGINE));
  const undoing = lightsFrom(atUndo);
  expect(undoing.filter(otherLightChanged)).toEqual([]);
  const back = undoing.findIndex(({ uv }) => uv > 0);
  expect(back).toBeGreaterThanOrEqual(0);
  expect(undoing.slice(back).filter(({ uv, lit }) => uv !== 255 || lit !== 5)).toEqual([]);
  await useLayout(page, "Patch");
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });
  await useLayout(page, "Show");
  await expect(activeOf(1)).toHaveText("Cue 1");
  await press(page, 1, false);
  // Cue stack 2 gives the UV wash the value of the Update. The third press takes back the Update, while Cue stack 2 plays.
  await press(page, 2, true);
  await expectOutput(ENGINE, debug, { ...STACK_2, "1/27": 255 });
  await pressUndo(page);
  await expectOutput(ENGINE, debug, STACK_2);

  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(again.engine, debugAgain, REST);

  // The Patch of the show file has the dimmer on 1/27 and no UV wash. Each cue stack gives the same DMX output as before.
  await useLayout(page, "Patch");
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: DIMMER_AT_27 });
  await playsAgain(again.engine, debugAgain);
});

// FIXTURE-MODE (owner, 2026-12-22): the Fixture options show the modes of the fixture type. A press on a mode changes the mode and keeps the fixture: its name, its number, its address, its groups, its options and its cues.
// A cue stores values by attribute, so the values go to the channels of the new mode. When the new mode needs a channel that another fixture uses, the desk refuses it as for Add fixture, and nothing changes.
// The operator sets the home value of Tilt of the Ball to 64. Cue stack 1 holds the Ball in its 49-Channel mode, a dimmer and 10 heads with a colour each, at full with Red 100% and Green 50%.
// Cue stack 2 holds the group Front, the Ball and the Mover, at 50% with Pan at its end, and the position palette Center has the same position. While Cue stack 1 plays, the operator presses 11-Channel, a mode with
// one colour for all heads: the output sends the same intensity, colour and home value at the channels of that mode. The programmer holds Blue for the Ball at that press and lets go of it (A 227). Undo gives the Ball
// its 49-Channel mode back, with the output of the cue as it was, and the operator presses 11-Channel again. A dimmer at 1/50 stops the way back to 49-Channel until the operator moves it. Then the output is as before.
// FIXTURE-TYPE (owner, 2026-12-22): "Change fixture type" changes the Ball to the fixture type and the mode that the operator picked in the library. The first press changes nothing: the button shows the new type and the
// attributes that it does not have, also when the type has channels of the attribute and the desk cannot set them. A press on another place cancels it. The second press at the same place changes the fixture: the attributes that both types have keep their values, and the output sends them at the channels of the new type.
// The PAR has no pan and tilt, so Cue stack 2 sends the position only to the Mover. The desk opens a copy of the show file in a new engine, and each cue stack gives the same DMX output.
// FIXTURE-REMOVE-ASKS: the operator removes the Ball there. Its 2 cues are one with the fixture and one with the group. The show file without it opens again, and Cue stack 2 sends only the Mover.
// At the end the desk opens a show with a cue that has no room for the values of another mode: it refuses the mode and says why.

/** The PAR that takes the place of the Ball: a dimmer, red, green, blue and strobe, and no position. */
const PAR = { maker: "MARQ", model: "Colormax Par64", mode: "5-Channel" };
/** The type of the Ball: 49-Channel has a dimmer and 10 heads. */
const BEAM_BALL = { maker: "Stairville", model: "Beam Ball 100 Quad LED", mode: "49-Channel" };
/** A wash with zoom, and a profile with focus and prism and no zoom. Zoom is the only value of beam that the desk sends. */
const ZOOM_WASH = { maker: "Martin", model: "Rush MH6 Wash", mode: "Standard" };
const PROFILE = { maker: "Martin", model: "Rush MH5 Profile", mode: "Mode 1" };
/** Types with hue and saturation and no red, green and blue: the desk sends no colour to them. `lost` is what the first press says for the Ball. */
const NO_COLOUR = [
  { type: { maker: "Briteq", model: "BT-Theatre 261FC", mode: "6 Channel HSI" }, lost: "colour, position" },
  { type: { maker: "Chauvet", model: "Ovation CYC 1 FC", mode: "HSV" }, lost: "intensity, colour, position" },
];
/** The output at rest with the home value 64 of Tilt of the Ball at 1/33, the third channel of its 49-Channel mode. */
const TILT_REST = { "1/21": 5, "1/33": 64 };
/** Cue stack 1 with the Ball in its 49-Channel mode: the dimmer at 1/36, and Red and Green of each of its 10 heads from 1/38, with 4 channels for each head. */
const BALL_49 = { ...TILT_REST, "1/36": 255, ...Object.fromEntries(Array.from({ length: 10 }, (_, head) => [[`1/${38 + 4 * head}`, 255], [`1/${39 + 4 * head}`, 128]]).flat()) };
/** Cue stack 1 with the Ball in its 11-Channel mode: Tilt at 1/32, the dimmer at 1/34, Red at 1/36 and Green at 1/37. */
const BALL_11 = { "1/21": 5, "1/32": 64, "1/34": 255, "1/36": 255, "1/37": 128 };
/** Cue stack 1 with the PAR on the address of the Ball: the dimmer at 1/31, Red at 1/32 and Green at 1/33. */
const PAR_FULL = { "1/21": 5, "1/31": 255, "1/32": 255, "1/33": 128 };
/**
 * A cue with 64 entries, the most that a cue can have. The first one has the UV wash, the Ball and the Strobe, which have the heads 5 to 17, at full. Each other one has a pixel of the LED Matrix lines, and its neighbours have another intensity.
 * In 11-Channel the Ball has 1 head and not 11, so the first entry becomes 2 entries.
 */
const FULL_CUE = Array.from({ length: 64 }, (_, at) => ({
  ...(at === 0 ? { light: 5, count: 13 } : { light: 17 + at, count: 1 }),
  values: { intensity: at === 0 ? 100 : 10 + (at % 2) * 10, colour: null, colour_palette: null, position: null, position_palette: null, zoom: null, gobos: [null, null, null] },
}));
/** The Mover in Cue stack 2: the 16 bits of Pan at 1/1 and 1/2, and its two dimmers at 50%. */
const MOVER_HALF = { "1/1": 255, "1/2": 255, "1/6": 128, "1/14": 128, "1/21": 5 };

test("record a cue stack with the Ball and one with a group of the Ball and the Mover, then change the mode of the Ball in its options while the first cue stack plays, and then its fixture type: the output sends the same intensity and colour at the channels of the new mode and of the new type, a mode that needs the channel of another fixture changes nothing, and the show file opens with the same output, also after the operator removes the Ball", { tag: ["@PATCH-RIG", "@FIXTURE-MODE", "@FIXTURE-TYPE", "@FIXTURE-REMOVE-ASKS", "@UNDO"] }, async ({ page, engine: ENGINE, network, show, reopen, openShow }, testInfo) => {
  const device = await network.plug("Strip");
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of universes 1 and 2 to the fake device, in debug mode.
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 2 }, rate: null } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);

  const patch = page.getByRole("region", { name: "Patch" });
  const universe1 = patch.getByRole("grid", { name: "Universe 1" });
  const at = (channel: number) => universe1.getByRole("gridcell", { name: `1/${channel}`, exact: true });
  const address = patch.getByLabel("Address", { exact: true });
  const alert = patch.getByRole("alert");
  const optionsButton = patch.getByRole("button", { name: "Fixture options", exact: true });
  const optionsOf = (name: string) => patch.getByRole("region", { name: `Options of ${name}`, exact: true });
  const ball = optionsOf("Ball");
  const tilt = ball.getByLabel("Home value of Tilt", { exact: true });
  /** The modes in the options of the Ball. Each one has its name and its number of channels. */
  const modes = ball.getByRole("radiogroup", { name: "Mode", exact: true }).getByRole("radio");
  const mode = (channels: 11 | 49) => ball.getByRole("radiogroup", { name: "Mode", exact: true }).getByRole("radio", { name: new RegExp(`^${channels}-Channel`) });
  /** Shows the Patch, and selects the Ball on its first cell. "Fixture options" opens its options when none are open, because open options follow the selected fixture. Its title has its name and its address. */
  const openBall = async () => {
    await useLayout(page, "Patch");
    await at(31).click();
    if ((await optionsButton.getAttribute("aria-pressed")) !== "true") await optionsButton.click();
    await expect(ball.getByText("Ball, 1/31", { exact: true })).toBeVisible();
  };
  /** Checks that the Ball has the channels 1/31 to 1/`to`, and that the list of the Patch shows it with `type`, its fixture type and its mode. */
  const expectBall = async (to: number, type: string) => {
    await expect(alert).toHaveCount(0);
    await afterEngine(async () => (await blocksOf(universe1, 1)).blocks.filter(({ fixture }) => fixture === "Ball")).toEqual([{ fixture: "Ball", from: 31, to }]);
    await expect(patch.getByRole("listitem").filter({ hasText: /^4: / })).toHaveText(`4: Ball, ${type}, 1/31`);
  };
  /** The patch of the engine and the output. */
  const rig = async () => ({ patch: (await query(ENGINE)).patch, output: await litOf(ENGINE) });

  // The options of the Ball: set the home value of Tilt to 64. The output sends it at 1/33.
  await openBall();
  await tilt.fill("64");
  await tilt.press("Enter");
  await expect(tilt).toHaveValue("64");
  await expectOutput(ENGINE, debug, TILT_REST);

  // Cue stack 1: the Ball at 50% with Red 100% and Green 50%.
  const ballHalf = { ...BALL_49, "1/36": 128 };
  await program(page, ["Ball"], 50);
  await faderTo(programmerOf(page), "Red", 100);
  await faderTo(programmerOf(page), "Green", 50);
  await expectOutput(ENGINE, debug, ballHalf);
  await recordNew(ENGINE, debug, 1, ballHalf, TILT_REST);

  // Cue stack 2: the group Front of the Ball and the Mover at 50%, with Pan at its end. The position palette Center gets the same position of both fixtures.
  await select(page, ["Ball", "Mover"]);
  const programmer = programmerOf(page);
  await programmer.getByLabel("Group name", { exact: true }).fill("Front");
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  const front = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: "Front", exact: true });
  await front.click();
  await expect(front).toHaveAttribute("aria-pressed", "true");
  await faderTo(programmer, "Intensity", 50);
  await showFader(programmer.page(), "Pan");
  const pan = programmer.getByRole("slider", { name: "Pan", exact: true });
  await pan.focus();
  await pan.press("End");
  await expect(pan).toHaveAttribute("aria-valuenow", "540");
  await showAttribute(page, "Palettes");
  await programmer.getByLabel("Palette name", { exact: true }).fill("Center");
  await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
  await expect(programmer.getByRole("group", { name: "Position palettes", exact: true }).getByRole("button", { name: "Center", exact: true })).toHaveCount(1);
  const frontHalf = { ...MOVER_HALF, "1/31": 255, "1/32": 255, "1/36": 128 };
  await expectOutput(ENGINE, debug, frontHalf);
  await recordNew(ENGINE, debug, 2, frontHalf, TILT_REST);

  // Cue stack 1 plays. Update stores the Ball at full into its cue. Then the programmer holds Blue 100% for the Ball, over the cue.
  await press(page, 1, true);
  await expectOutput(ENGINE, debug, ballHalf);
  await updateIntensity(page, "Ball", 100);
  await expectOutput(ENGINE, debug, BALL_49);
  await useLayout(page, "Programmer");
  await faderTo(programmer, "Blue", 100);
  await afterEngine(async () => (await litOf(ENGINE)).lit).toMatchObject(Object.fromEntries(Array.from({ length: 10 }, (_, head) => [`1/${40 + 4 * head}`, 255])));

  // FIXTURE-MODE: the options of the Ball show the 4 modes of its fixture type, and 49-Channel is the mode in use. No type is picked in the library, so Change fixture type is off.
  await openBall();
  await expect(modes).toHaveText([/^7-Channel/, /^11-Channel/, /^15-Channel/, /^49-Channel/]);
  await expect(mode(49)).toHaveAttribute("aria-checked", "true");
  const changeType = ball.getByRole("button", { name: "Change fixture type", exact: true });
  await expect(changeType).toHaveAccessibleDescription("Select a fixture type");

  // A press on a mode changes the fixture at once, so no other control touches a mode: 8 px or more are between them.
  const cards = (await ball.getByRole("radiogroup", { name: "Mode", exact: true }).boundingBox())!;
  for (const name of ["Change fixture type", "Exclude from Grand Master", "Exclude from Blackout"]) {
    const box = (await ball.getByRole("button", { name, exact: true }).boundingBox())!;
    expect(Math.round(Math.max(box.x - cards.x - cards.width, cards.x - box.x - box.width, box.y - cards.y - cards.height, cards.y - box.y - box.height)), `the space between the modes and ${name}`).toBeGreaterThanOrEqual(8);
  }

  // The Strobe has a fixture type that is not in the library of this desk: its options show only the mode in use, and the choice is off.
  await at(81).click();
  const strobeMode = optionsOf("Strobe").getByRole("radiogroup", { name: "Mode", exact: true }).getByRole("radio");
  await expect(strobeMode).toHaveText([/^7 Channel/]);
  await expect(strobeMode).toHaveAccessibleDescription("This fixture type is not in the library");

  // Press 11-Channel: the Ball has 1/31 to 1/41, and Cue stack 1 still plays with the same intensity and colour at the channels of that mode. The home value of Tilt goes with its channel to 1/32.
  // The programmer lets go of the Ball: its Blue goes.
  await openBall();
  await mode(11).click();
  await expect(mode(11)).toHaveAttribute("aria-checked", "true");
  await expectBall(41, "Stairville Beam Ball 100 Quad LED, 11-Channel");
  await expect(tilt).toHaveValue("64");
  await expectOutput(ENGINE, debug, BALL_11);
  await useLayout(page, "Show");
  await expect(stackOf(page, 1)).toHaveAttribute("aria-pressed", "true");

  // UNDO: the Ball has its 49-Channel mode and its channels again, and Cue stack 1, which still plays, sends the values of the Update to them. Then press 11-Channel again.
  await pressUndo(page);
  await expectOutput(ENGINE, debug, BALL_49);
  await openBall();
  await expect(mode(49)).toHaveAttribute("aria-checked", "true");
  await expectBall(79, "Stairville Beam Ball 100 Quad LED, 49-Channel");
  await mode(11).click();
  await expectBall(41, "Stairville Beam Ball 100 Quad LED, 11-Channel");
  await expectOutput(ENGINE, debug, BALL_11);

  // Add a dimmer at 1/50, which 49-Channel needs. The desk refuses that mode and names the dimmer. The Ball keeps its mode, and the patch and the output do not change.
  await openBall();
  await pickType(patch, DIMMER);
  await address.fill("50");
  await address.press("Enter");
  await patch.getByRole("button", { name: "Add fixture", exact: true }).click();
  await expect(at(50)).toHaveAttribute("data-fixture", DIMMER.model);
  const beside = await rig();
  await mode(49).click();
  await expect(alert).toHaveText(`${DIMMER.model} uses these channels`);
  await afterEngine(rig).toEqual(beside);
  await expect(mode(11)).toHaveAttribute("aria-checked", "true");

  // Move the dimmer to 1/200 and press 49-Channel again: the output is as before the first change of the mode, and nothing goes to the dimmer.
  await at(50).click();
  await address.fill("200");
  await address.press("Enter");
  await patch.getByRole("button", { name: "Move fixture", exact: true }).click();
  await expect(at(200)).toHaveAttribute("data-fixture", DIMMER.model);
  await openBall();
  await mode(49).click();
  await expect(mode(49)).toHaveAttribute("aria-checked", "true");
  await expectBall(79, "Stairville Beam Ball 100 Quad LED, 49-Channel");
  await expect(tilt).toHaveValue("64");
  await expectOutput(ENGINE, debug, BALL_49);

  // FIXTURE-TYPE: the desk sends no colour to a type with only hue and saturation. The first press on Change fixture type says that colour goes. A press on the free cell 1/300 cancels it.
  await openBall();
  const before = await rig();
  for (const { type, lost } of NO_COLOUR) {
    await pickType(patch, type);
    await changeType.click();
    await expect(ball.getByRole("button", { name: `Press again to change Ball to ${type.maker} ${type.model}` })).toHaveText(new RegExp(`It has no ${lost}$`));
    await at(300).click();
  }

  // Pick the PAR in the library. The first press shows the PAR and the attribute that it does not have. The patch and the output do not change.
  await pickType(patch, PAR);
  const confirmType = ball.getByRole("button", { name: new RegExp(`^Press again to change Ball to ${PAR.maker} ${PAR.model}`) });
  await changeType.click();
  await expect(confirmType).toHaveText(/It has no position$/);
  await afterEngine(rig).toEqual(before);

  // A press on the free cell 1/300 cancels it: the next press is a first press again. The press after it, at the same place, changes the Ball to the PAR on the same address, with the same name.
  await at(300).click();
  await expect(confirmType).toHaveCount(0);
  await expectUnderFinger(changeType, confirmType, at(300));
  const place = await pressOn(changeType, 0.1);
  await expect(confirmType).toHaveCount(1);
  await afterEngine(rig).toEqual(before);
  await page.mouse.click(place.x, place.y);
  await expect(changeType).toHaveCount(1);
  await expectBall(35, `${PAR.maker} ${PAR.model}, ${PAR.mode}`);
  await expect(ball.getByText("Ball, 1/31", { exact: true })).toBeVisible();
  await expect(ball.getByLabel("Home value of Red Dimmer", { exact: true })).toHaveValue("0");
  await expect(tilt).toHaveCount(0);

  // Cue stack 1 still plays: the PAR has the same intensity and colour. Cue stack 2 gives the group Front its intensity, and the position goes only to the Mover.
  const playsPar = async (engine: string, debug: Locator) => {
    await expectOutput(engine, debug, PAR_FULL);
    await press(page, 1, false);
    await expectOutput(engine, debug, REST);
    await press(page, 2, true);
    await expectOutput(engine, debug, { ...MOVER_HALF, "1/31": 128 });
    await press(page, 2, false);
    await expectOutput(engine, debug, REST);
  };
  await playsPar(ENGINE, debug);

  /** The mode of the Ball in the show file `file`, with its maker and its model, or undefined when the file has no Ball. */
  const ballIn = (file: string) => (JSON.parse(readFileSync(file, "utf8")).patch as Array<{ name: string; mode: string }>).find(({ name }) => name === "Ball")?.mode;
  /** Shows the desk of `engine` in the page, with the debug mode of the output. The output is at rest. */
  const showDesk = async (engine: string) => {
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debug = await debugOf(page, device.address);
    await expectOutput(engine, debug, REST);
    return debug;
  };

  // The engine saves the change into the show file. The desk opens a copy of it in a new engine: the Ball is the PAR, and each cue stack gives the same DMX output.
  await afterFile(show, () => ballIn(show)).toBe(`${PAR.maker} / ${PAR.model} / ${PAR.mode}`);
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  const debugAgain = await showDesk(again.engine);
  await useLayout(page, "Patch");
  await expectBall(35, `${PAR.maker} ${PAR.model}, ${PAR.mode}`);
  await press(page, 1, true);
  await playsPar(again.engine, debugAgain);

  // FIXTURE-REMOVE-ASKS: remove the Ball there. The first press counts the cue with the fixture and the cue with the group Front. The second press at the same place removes the Ball.
  await useLayout(page, "Patch");
  await at(31).click();
  const remove = patch.getByRole("button", { name: "Remove fixture", exact: true });
  const removeBall = patch.getByRole("button", { name: /^Press again to remove Ball/ });
  await expectUnderFinger(remove, removeBall, at(300));
  const removePlace = await pressOn(remove, 0.1);
  await expect(removeBall).toContainText("2 cues use it");
  await page.mouse.click(removePlace.x, removePlace.y);
  await expect(at(31)).not.toHaveAttribute("data-fixture");
  await expect(alert).toHaveCount(0);

  // The show file without the Ball opens in a new engine. Cue stack 2 sends only the Mover. Cue stack 1 has nothing more to send: it starts, and the output does not change.
  await afterFile(copy, () => ballIn(copy)).toBeUndefined();
  const last = testInfo.outputPath("removed.bossylights");
  copyFileSync(copy, last);
  const LAST = await openShow(last);
  const debugLast = await showDesk(LAST);
  await press(page, 2, true);
  await expectOutput(LAST, debugLast, MOVER_HALF);
  await press(page, 2, false);
  await press(page, 1, true);
  await expectOutput(LAST, debugLast, REST);

  // The garage rig with a full cue: the desk refuses 11-Channel, because the cue would get 65 entries. The text says so of the cue and not of the programmer, which holds nothing. The Ball keeps its mode.
  const full = testInfo.outputPath("full.bossylights");
  writeFileSync(full, JSON.stringify({ ...JSON.parse(readFileSync(GARAGE, "utf8")), looks: [{ look: 1, name: "Cue stack 1", cue: { entries: FULL_CUE, fade_in: 0, hold: 1, note: "" } }] }));
  await page.goto(`/?engine=ws://${await openShow(full)}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await openBall();
  await mode(11).click();
  await expect(alert).toContainText("too many different values");
  await expect(alert).not.toContainText("programmer");
  await expect(mode(49)).toHaveAttribute("aria-checked", "true");
});

// MOVE-DURING-FADE (FR2.1, DP2.1, DP4.3): when the operator moves a fixture in the Patch while a fade of a cue stack runs, the fade continues at the new address
// from the value that it had at the old address, in the same frame as the move. The other fixtures of the cue keep their fade.
// The operator records Cue stack 1 with cue timing: Cue 1 holds the Mover and the UV wash at full, and Cue 2 holds them at 50% with a Fade in of 2 s. Its Fade out is 2 s.
// The Mover and the UV wash have the same intensity in each cue, so they have the same value in each frame, and the Mover is the reference: it stays at 1/6 and 1/14.
// The UV wash goes between 1/27 and 2/400, and the test reads each frame at the fake device from the last frame before the press on "Move fixture":
// the dimmer of the UV wash is at the old address in that frame, and in each frame from the press it is at the new address and nothing is at the old address.
// The move comes in 4 fades: a Fade in that Go starts, a move back during the same Fade in, a Fade out that Stop interrupts in a Fade in, and a step of chase timing.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 118) The fade of each fade type follows the fixture: a Fade in (Go, Back, a step of chase timing) and a Fade out after Stop. The fixture continues the fade at the new address.

/** The dimmers of the output, as the index in the channels of a frame of universes 1 and 2: the Spot dimmer of the Mover at 1/6, its Wash dimmer at 1/14, and the UV wash at 1/27 or at 2/400. */
const SPOT = 5;
const WASH = 13;
const UV_WASH = { "1/27": { universe: 1, address: 27, index: 26 }, "2/400": { universe: 2, address: 400, index: 512 + 399 } } as const;
type Place = keyof typeof UV_WASH;
/** The output when Cue stack 1 holds its cue: the Mover and the UV wash at full (255) or at 50% (128), with the UV wash at `place`. */
const holds = (place: Place, level: 128 | 255): Record<string, number> => ({ "1/6": level, "1/14": level, "1/21": 5, [place]: level });

/** The Fade in of Cue 2 and the Fade out of Cue stack 1 in MOVE-DURING-FADE, in seconds, and in milliseconds. The Hold of a cue is 1 s (A 49). */
const FADE_S = 2;
const FADE_MS = FADE_S * 1000;
const HOLD_MS = 1000;

test("record Cue stack 1 with cue timing and a Fade in of 2 s, then move the UV wash in the Patch during a Fade in, back during the same Fade in, during a Fade out that Stop starts in a Fade in, and during a step of chase timing: the UV wash goes on at the new address in the same frame with the value of the Mover, and the Mover keeps its fade", { tag: ["@MOVE-DURING-FADE"] }, async ({ page, engine: ENGINE, network, frames: allFrames, clock }) => {
  const device = await network.plug("Strip");
  /** The channels of each frame that the fake device received, in the order of arrival. */
  const frames = () => allFrames().filter((frame) => frame.device === device.name).map((frame) => frame.channels);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of universes 1 and 2 to the fake device, in debug mode. At rest only the colour macro of the Mover sends: 5 at 1/21.
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 2 }, rate: "60" } })).toBe("Accepted");
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` });
  await line.getByRole("button", { name: "Debug", exact: true }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  /** Checks the output at the engine and in the debug mode of the UI: `lit` and no other channel that is not 0. */
  const expectOutput = async (lit: Record<string, number>) => {
    await afterEngine(() => litOf(ENGINE)).toEqual({ first: 1, full: true, lit });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
    for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
  };
  await expectOutput(REST);

  const programmer = programmerOf(page);
  const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const stackName = /^Cue stack 1\b/;
  const stack = execute.getByRole("grid").getByRole("button", { name: stackName });
  const cell = execute.getByRole("gridcell").filter({ has: page.getByRole("button", { name: stackName }) });
  const running = page.getByRole("region", { name: "Running", exact: true });
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  /** Presses the button `name` of Cue stack 1 in Execute: Go or Back. */
  const step = async (name: "Go" | "Back") => {
    await useLayout(page, "Show");
    await cell.getByRole("button", { name, exact: true }).click();
  };
  /** Presses the button of Cue stack 1 in Execute: it then runs (`runs`) or it stops. */
  const press = async (runs: boolean) => {
    await useLayout(page, "Show");
    await stack.click();
    await expect(stack).toHaveAttribute("aria-pressed", String(runs));
  };
  /** In the programmer, selects the Mover and the UV wash and sets their intensity to `percent`. */
  const program = async (percent: 50 | 100) => {
    await useLayout(page, "Programmer");
    for (const name of ["Mover", "UV wash"]) {
      const button = fixtures.getByRole("button", { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    await faderTo(programmer, "Intensity", percent);
  };

  // Cue 1: the Mover and the UV wash at full. Record starts Cue stack 1, and its button stops it.
  await program(100);
  await expectOutput(holds("1/27", 255));
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectOutput(holds("1/27", 255));
  await press(false);
  await expectOutput(REST);

  // Cue 2: the Mover and the UV wash at 50%. Record in the options of Cue stack 1 adds it. Cue 2 gets the Fade in 2 s, and Cue stack 1 the Fade out 2 s.
  // Cue 1 holds 1 s and Cue 2 holds 4 s, for the step of chase timing at the end. Cue timing makes the cue stack wait for Go at each cue.
  await program(50);
  await expectOutput({ "1/6": 128, "1/14": 128, "1/21": 5, "1/27": 128 });
  await useLayout(page, "Show");
  await optionsButton.click();
  await expect(optionsButton).toHaveAttribute("aria-pressed", "true");
  await stack.click();
  const options = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
  await options.getByRole("button", { name: "Record Cue 2", exact: true }).click();
  await expect(options.getByRole("group", { name: /^Cue \d+$/ })).toHaveCount(2);
  const cue = (n: 1 | 2) => options.getByRole("group", { name: `Cue ${n}`, exact: true });
  /** Types `seconds` in the field `field` and presses Enter. */
  const time = async (field: Locator, seconds: number) => {
    await field.fill(String(seconds));
    await field.press("Enter");
    await expect(field).toHaveValue(String(seconds));
  };
  await time(cue(2).getByLabel("Fade in", { exact: true }), FADE_S);
  await time(cue(1).getByLabel("Hold", { exact: true }), 1);
  await time(cue(2).getByLabel("Hold", { exact: true }), 4);
  await time(options.getByLabel("Fade out", { exact: true }), FADE_S);
  /** Selects the Timing `timing` in the options of Cue stack 1, then closes the options. */
  const timing = async (name: "Cue timing" | "Chase timing") => {
    const choice = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name, exact: true });
    await choice.click();
    await expect(choice).toHaveAttribute("aria-checked", "true");
    await optionsButton.click();
    await expect(optionsButton).toHaveAttribute("aria-pressed", "false");
  };
  await timing("Cue timing");
  await expectOutput(REST);

  // The Patch: select the UV wash on its place, type the new place, and press "Move fixture".
  const patch = page.getByRole("region", { name: "Patch", exact: true });
  const universe = patch.getByLabel("Universe", { exact: true });
  const address = patch.getByLabel("Address", { exact: true });
  const cellAt = (place: Place) => patch.getByRole("gridcell", { name: place, exact: true });
  const fixture = (await query(ENGINE)).patch.find((p) => p.name === "UV wash")!.fixture;
  let uv: Place = "1/27";
  /**
   * Moves the UV wash to `to`. It gives the channels of each frame of the fake device from the last frame before the press, with the frames that
   * the clock then runs: the first has the UV wash at its old place, and each next frame is from the press or after it.
   */
  const move = async (to: Place) => {
    const from = uv;
    await useLayout(page, "Patch");
    await universe.fill(String(UV_WASH[from].universe));
    await expect(cellAt(from)).toHaveAttribute("data-fixture", "UV wash");
    await cellAt(from).click();
    await universe.fill(String(UV_WASH[to].universe));
    await address.fill(String(UV_WASH[to].address));
    await address.press("Enter");
    await clock.now();
    const before = frames().length;
    await patch.getByRole("button", { name: "Move fixture", exact: true }).click();
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await expect(cellAt(to)).toHaveAttribute("data-fixture", "UV wash");
    const moved = (await query(ENGINE)).patch.find((p) => p.fixture === fixture)!;
    expect({ universe: moved.universe, address: moved.address }).toEqual({ universe: UV_WASH[to].universe, address: UV_WASH[to].address });
    await clock.advance(await framePeriod(ENGINE));
    uv = to;
    return frames().slice(before - 1);
  };
  /**
   * Checks the frames of one move from `from` to `to`. The Mover keeps its fade: in each frame its dimmers go down, with one straight line, so no step is more than 1 from another step.
   * The UV wash has the intensity of the Mover: in the last frame before the press its dimmer is at `from` with the value of the Spot dimmer, and in each frame from the press
   * it is at `to` with that value, and `from` is 0. So its fade goes on with no jump, and no frame has the UV wash at both places or at none.
   */
  const expectFollows = (seen: number[][], from: Place, to: Place) => {
    expect(seen.length, "the clock ran frames after the press").toBeGreaterThan(1);
    const spot = seen.map((channels) => channels[SPOT]);
    const steps = spot.slice(1).map((value, at) => value - spot[at]);
    expect(Math.max(...steps), "the Mover goes down in each frame").toBeLessThan(0);
    expect(Math.max(...steps) - Math.min(...steps), "the Mover keeps one straight fade").toBeLessThanOrEqual(1);
    expect(seen.map((channels) => channels[WASH]), "the Wash dimmer of the Mover has the value of its Spot dimmer").toEqual(spot);
    expect(
      seen.map((channels) => [channels[UV_WASH[from].index], channels[UV_WASH[to].index]]),
      `the UV wash has the value of the Mover at ${from} before the press and at ${to} from the press`,
    ).toEqual(spot.map((value, at) => (at === 0 ? [value, 0] : [0, value])));
  };

  // Go from Cue 1 to Cue 2: the Fade in of 2 s starts from full. After 0.5 s the operator moves the UV wash from 1/27 to 2/400.
  await press(true);
  await expectOutput(holds("1/27", 255));
  await step("Go");
  await clock.advance(FADE_MS / 4);
  expectFollows(await move("2/400"), "1/27", "2/400");

  // In the same Fade in the operator moves the UV wash back to 1/27: the fade goes on at 1/27 from the value at 2/400, and not from the value that 1/27 had at Go.
  expectFollows(await move("1/27"), "2/400", "1/27");

  // The Fade in ends on its time. Cue 2 has the Mover and the UV wash at 50%.
  await clock.advance(FADE_MS - FADE_MS / 4 + (await framePeriod(ENGINE)));
  await expectOutput(holds("1/27", 128));

  // Back gives Cue 1 with its Fade in of 0 s, and Go starts the Fade in of 2 s again. After 0.5 s Stop starts the Fade out of 2 s from the value of the Fade in.
  // 0.3 s later the operator moves the UV wash to 2/400: the Fade out goes on at 2/400 from the value at 1/27.
  await step("Back");
  await expectOutput(holds("1/27", 255));
  await step("Go");
  await clock.advance(FADE_MS / 4);
  await useLayout(page, "Show");
  await running.getByRole("button", { name: "Stop", exact: true }).click();
  await clock.advance(FADE_MS * 0.15);
  expectFollows(await move("2/400"), "1/27", "2/400");
  await clock.advance(FADE_MS + (await framePeriod(ENGINE)));
  await expectOutput(REST);

  // Chase timing: Cue stack 1 starts on Cue 1 with the UV wash at 2/400. After 1 s of Hold the Fade in of Cue 2 starts. After 0.5 s of it the operator moves the UV wash to 1/27.
  await useLayout(page, "Show");
  await optionsButton.click();
  await expect(optionsButton).toHaveAttribute("aria-pressed", "true");
  await stack.click();
  await timing("Chase timing");
  await press(true);
  await expectOutput(holds("2/400", 255));
  await clock.advance(HOLD_MS + FADE_MS / 4);
  expectFollows(await move("1/27"), "2/400", "1/27");
  await clock.advance(FADE_MS - FADE_MS / 4 + (await framePeriod(ENGINE)));
  await expectOutput(holds("1/27", 128));
});

// DESIGN-DEBT: the desk has one answer to which fixture is on a channel, to the next free place and to what a fixture type can do. The engine gives it, and each view shows it.
// A panel of 20 by 10 RGB pixels has 600 channels: from 6/1 to 7/88. The universe grid and Why name it on 7/50, and a press on 7/50 selects it.
test("press a channel of a pixel panel in its second universe: the grid and Why name the panel", { tag: ["@DESIGN-DEBT"] }, async ({ page, engine, network }) => {
  const { address: to } = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 6, count: 2 }, rate: null } })).toBe("Accepted");
  expect(await send(engine, { PatchPanel: { name: "Wall", columns: 20, rows: 10, color: "Rgb", at: { universe: 6, address: 1 }, quantity: 1 } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByLabel("Universe", { exact: true }).fill("7");
  const grid = patch.getByRole("grid", { name: "Universe 7", exact: true });
  await afterEngine(() => blocksOf(grid, 7)).toEqual({ cells: 512, channels: 512, blocks: [{ fixture: "Wall", from: 1, to: 88 }, { fixture: null, from: 89, to: 512 }] });
  await grid.getByRole("gridcell", { name: "7/50", exact: true }).click();
  await expectWhy(page.getByRole("region", { name: "Why", exact: true }), { Channel: "7/50", Fixture: "Wall" });
});

// An RGB output of universe 6 sends 510 channels, because 511 and 512 make no whole pixel. After a dimmer on 6/510 the next free place is 7/1, and the desk takes the next dimmer there with one more press.
test("add a dimmer on the last channel that an RGB output sends: the fields show the next place that the desk takes, and one more press adds a dimmer there", { tag: ["@DESIGN-DEBT"] }, async ({ page, engine, network }) => {
  const { address: to } = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgb" } }, universes: { first: 6, count: 1 }, rate: null } })).toBe("Accepted");
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  const [universe, address] = ["Universe", "Address"].map((name) => patch.getByLabel(name, { exact: true }));
  await pickType(patch, DIMMER);
  await universe.fill("6");
  await address.fill("510");
  const dimmers = async () => (await query(engine)).patch.filter(({ model }) => model === DIMMER.model).map((each) => `${each.universe}/${each.address}`);
  const add = patch.getByRole("button", { name: "Add fixture", exact: true });
  await add.click();
  await afterEngine(dimmers).toEqual(["6/510"]);
  await expect(universe).toHaveValue("7");
  await expect(address).toHaveValue("1");
  await add.click();
  await afterEngine(dimmers).toEqual(["6/510", "7/1"]);
  await expect(patch.getByRole("alert")).toHaveCount(0);
});

// The dimmer "Falling dimmer" gives full light at 0 and none at 255. Its picture in the Fixture selection shows the light, and not the DMX value.
// "Amber and UV" has no channel that takes a colour, so the Programmer has no colour for it, as for a fixture with only a dimmer.
// Each gobo of "Shaking gobos" shakes, and a cue has no value for that. So the change of the Mover to it loses the static gobo.
test("a falling dimmer shows its light, a fixture with only amber and UV takes no colour, and a change to a type with only shaking gobos says that the gobo goes", { tag: ["@DESIGN-DEBT"] }, async ({ page, engine, network }) => {
  const { address: to } = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 6, count: 1 }, rate: null } })).toBe("Accepted");
  for (const [model, channel] of [["Falling dimmer", 1], ["Amber and UV", 2]] as const) {
    expect(await send(engine, { Patch: { name: model, maker: "Test", model, mode: "Default", at: { universe: 6, address: channel } } })).toEqual({ Patched: { fixture: expect.any(Number) } });
  }
  const falling = async () => (await sent(engine, OUTPUT)).bytes[0];

  await useLayout(page, "Programmer");
  const fixtures = page.getByRole("region", { name: "Fixture selection", exact: true }).getByRole("group", { name: "Fixtures", exact: true });
  const dimmer = fixtures.getByRole("button", { name: "Falling dimmer", exact: true });
  await afterEngine(falling, "the dimmer gives no light at 255").toBe(255);
  await expect.soft(dimmer).toHaveText(/^Falling dimmer0%$/);
  await selectFixture(dimmer);
  await faderTo(programmerOf(page), "Intensity", 100);
  await afterEngine(falling, "the dimmer gives full light at 0").toBe(0);
  await expect.soft(dimmer).toHaveText(/^Falling dimmer100%$/);

  await selectFixture(fixtures.getByRole("button", { name: "Amber and UV", exact: true }));
  await showAttribute(page, "Colour");
  await expect.soft(programmerOf(page).getByRole("slider", { name: /^(Red|Green|Blue)$/ })).toHaveCount(0);

  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByLabel("Universe", { exact: true }).fill("1");
  await patch.getByRole("gridcell", { name: "1/1", exact: true }).click();
  await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
  await pickType(patch, { maker: "Test", model: "Shaking gobos", mode: "Default" });
  await patch.getByRole("button", { name: "Change fixture type", exact: true }).click();
  await expect(patch.getByRole("button", { name: "Press again to change Mover to Test Shaking gobos" })).toHaveText(/It has no .*\bgobo$/);
});
