import { expect, test } from "../engine";
import type { Locator } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync } from "node:fs";
import { framePeriod, query, send, sent } from "../api";
import { expectNeutralCells, expectRedButton, useLayout } from "../layout";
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
  const fader = programmer.getByRole("slider", { name, exact: true });
  await fader.focus();
  await fader.press(percent === 0 ? "Home" : "End");
  if (percent === 50) for (let at = 100; at > 50; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

test("patch a dimmer on the free cell 1/100 of the universe grid, set its intensity to full, then move it and the Mover to free cells: the output sends their values at the new channels; remove them, add a pixel panel on 1/100 and set a colour: the output sends the colour at each pixel; press the group of the panel and set a colour: the output sends the colour at each pixel", { tag: ["@PATCH-ADD-GRID", "@PATCH-MOVE", "@PATCH-REMOVE", "@PIXEL-PANEL", "@PIXEL-PANEL-GROUP", "@TOOL-EDGE", "@OUTPUT-LAMP"] }, async ({ page, engine: ENGINE }) => {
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
    const programmer = page.getByRole("region", { name: "Programmer" });
    await programmer.getByRole("button", { name: DIMMER.model, exact: true }).click();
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
    const remove = patch.getByRole("button", { name: "Remove fixture" });
    await at(MOVED).click();
    await expectRedButton(remove, "Remove fixture");
    await remove.click();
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
        await expect(panelGrid.getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true })).toHaveAttribute("data-fixture", PANEL.name);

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
    const programmer = page.getByRole("region", { name: "Programmer" });
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    await fixtures.getByRole("button", { name: "UV wash", exact: true }).click();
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
    await fixtures.getByRole("button", { name: DIMMER.model, exact: true }).click();
    await faderTo(programmer, "Intensity", 100);
    const full = { ...rest, "2/400": 255 };
    await expectOutput(full);
    await expectWhy(why, WHY_UV_WASH);

    // Type the universe 1 again: the grid of universe 1 shows 1/27 as the selected cell. The address field still holds 400, but 1/400 is not selected.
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

// FIXTURE-OUT-OF-CUES (FR2.1, DP2.1, DP8): Remove fixture in the Patch removes the fixture from each cue, as the delete of a fixture in MagicQ, also while a cue stack plays.
// The operator records Cue stack 1 with cue timing: Cue 1 holds the Mover, the UV wash and the Ball at full, and Cue 2 holds the Mover and the UV wash at 50%.
// Cue stack 2 holds the UV wash and the Ball at 50%. While Cue stack 1 plays Cue 1, the operator removes the UV wash on the universe grid. The desk does not refuse it.
// Cue stack 1 stays on Cue 1. In each frame from the press, the Mover and the Ball keep the values of Cue 1, and the dimmer of the UV wash at 1/27 goes from 255 to 0 and stays at 0.
// Go gives Cue 2 with only the Mover. Cue stack 2, stopped at the removal, plays only the Ball. A dimmer that the operator then adds on the free address 1/27 gets no value from a cue.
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

test("record cues with the UV wash and other fixtures, then remove the UV wash in the Patch while Cue stack 1 plays: each cue keeps its other fixtures, a cue stack that plays or that was stopped sends the same values for them and nothing at the free address 1/27, also for a dimmer that the operator adds there, and also after the desk opens the show file again", { tag: ["@FIXTURE-OUT-OF-CUES", "@REMOVE-UNDER-PLAY-TESTS"] }, async ({ page, engine: ENGINE, network, frames: allFrames, clock, show, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  /** The channels of each frame that the fake device received, in the order of arrival. */
  const frames = () => allFrames().filter((frame) => frame.device === device.name).map((frame) => frame.channels);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of universes 1 and 2 to the fake device, in debug mode. At rest only the colour macro of the Mover sends: 5 at 1/21.
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 2 }, rate: null } })).toBe("Accepted");
  /** Turns on the debug mode of the output in the output list. */
  const debugOf = async () => {
    await useLayout(page, "Outputs");
    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` });
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.getByTestId(`debug-${OUTPUT}`);
    await expect(debug).toHaveCount(1);
    return debug;
  };
  /** Checks the output at the engine and in the debug mode of the UI: `lit` and no other channel that is not 0. */
  const expectOutput = async (engine: string, debug: Locator, lit: Record<string, number>) => {
    await afterEngine(() => litOf(engine)).toEqual({ first: 1, full: true, lit });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
    for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
  };
  const debug = await debugOf();
  await expectOutput(ENGINE, debug, REST);

  const programmer = page.getByRole("region", { name: "Programmer" });
  const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
  /** In the programmer, selects the fixtures `names` and sets their intensity to `percent`. */
  const program = async (names: string[], percent: 50 | 100) => {
    await useLayout(page, "Programmer");
    for (const name of names) {
      const button = fixtures.getByRole("button", { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
    }
    await faderTo(programmer, "Intensity", percent);
  };
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const stackName = (n: number) => new RegExp(`^Cue stack ${n}\\b`);
  /** The button of Cue stack `n` in Execute, and its cell with Go and the Active cue of a cue stack with cue timing. */
  const stackOf = (n: number) => execute.getByRole("grid").getByRole("button", { name: stackName(n) });
  const cellOf = (n: number) => execute.getByRole("gridcell").filter({ has: page.getByRole("button", { name: stackName(n) }) });
  const activeOf = (n: number) => cellOf(n).getByRole("group", { name: "Active cue", exact: true });
  /** Presses the button of Cue stack `n` in Execute: it then runs (`runs`) or it stops. */
  const press = async (n: number, runs: boolean) => {
    await useLayout(page, "Show");
    await stackOf(n).click();
    await expect(stackOf(n)).toHaveAttribute("aria-pressed", String(runs));
  };
  /** Presses Record in the programmer: the new Cue stack `n` starts and sends `lit`, and the programmer clears the selection. Its button then stops it. */
  const recordNew = async (n: number, lit: Record<string, number>) => {
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(fixtures.getByRole("button", { name: "UV wash", exact: true })).toHaveAttribute("aria-pressed", "false");
    await useLayout(page, "Show");
    await expect(stackOf(n)).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, lit);
    await press(n, false);
    await expectOutput(ENGINE, debug, REST);
  };

  // Cue stack 1, Cue 1: select the Mover, the UV wash and the Ball, set the intensity to full and press Record.
  await program(["Mover", "UV wash", "Ball"], 100);
  await expectOutput(ENGINE, debug, CUE_1);
  await recordNew(1, CUE_1);

  // Cue stack 1, Cue 2: select the Mover and the UV wash and set the intensity to 50%. Record in the options of Cue stack 1 adds Cue 2. Cue timing makes it wait for Go at each cue.
  await program(["Mover", "UV wash"], 50);
  await expectOutput(ENGINE, debug, CUE_2);
  await useLayout(page, "Show");
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await optionsButton.click();
  await expect(optionsButton).toHaveAttribute("aria-pressed", "true");
  await stackOf(1).click();
  const options = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
  await options.getByRole("button", { name: "Record", exact: true }).click();
  await expect(options.getByRole("group", { name: /^Cue \d+$/ })).toHaveCount(2);
  const cueTiming = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true });
  await cueTiming.click();
  await expect(cueTiming).toHaveAttribute("aria-checked", "true");
  await optionsButton.click();
  await expect(optionsButton).toHaveAttribute("aria-pressed", "false");
  await expect(stackOf(1)).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Cue stack 2: select the UV wash and the Ball, set the intensity to 50% and press Record.
  await program(["UV wash", "Ball"], 50);
  await expectOutput(ENGINE, debug, STACK_2);
  await recordNew(2, STACK_2);

  // Cue stack 1 plays Cue 1.
  await press(1, true);
  await expect(activeOf(1)).toHaveText("Cue 1");
  await expectOutput(ENGINE, debug, CUE_1);

  // Select the UV wash on the universe grid and remove it while Cue stack 1 plays. The desk does not refuse it: its block goes from the grid and from the patch of the engine.
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  const universe1 = patch.getByRole("grid", { name: "Universe 1" });
  const at = (channel: number) => universe1.getByRole("gridcell", { name: `1/${channel}`, exact: true });
  await at(27).click();
  await expect(at(27)).toHaveAttribute("aria-selected", "true");
  const atRemove = frames().length;
  await patch.getByRole("button", { name: "Remove fixture", exact: true }).click();
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: NO_UV });
  await expect(patch.getByRole("alert")).toHaveCount(0);
  expect((await query(ENGINE)).patch.filter((p) => p.name === "UV wash")).toEqual([]);

  // DP8: the cues change in the same frame as the Patch. In each frame from the press, the Mover and the Ball keep the values of Cue 1.
  // The dimmer of the UV wash at 1/27 sends 255 until the frame of the removal, then 0 in each frame after it.
  await clock.advance(await framePeriod(ENGINE));
  const removing = frames().slice(atRemove).map((channels) => ({ spot: channels[5], wash: channels[13], at21: channels[20], uv: channels[26], ball: channels[35], lit: channels.filter((value) => value > 0).length }));
  expect(removing.length).toBeGreaterThan(0);
  expect(removing.filter(({ spot, wash, at21, ball }) => spot !== 255 || wash !== 255 || at21 !== 5 || ball !== 255)).toEqual([]);
  const gone = removing.findIndex(({ uv }) => uv === 0);
  expect(gone).toBeGreaterThanOrEqual(0);
  expect(removing.slice(0, gone).filter(({ uv, lit }) => uv !== 255 || lit !== 5)).toEqual([]);
  expect(removing.slice(gone).filter(({ uv, lit }) => uv !== 0 || lit !== 4)).toEqual([]);

  // Cue stack 1 still plays Cue 1: the Mover and the Ball keep their values, and nothing at the free address 1/27.
  await useLayout(page, "Show");
  await expect(stackOf(1)).toHaveAttribute("aria-pressed", "true");
  await expect(activeOf(1)).toHaveText("Cue 1");
  await expectOutput(ENGINE, debug, withoutUv(CUE_1));

  /** Go on Cue stack 1, which plays Cue 1: Cue 2 sends only the Mover. Its button stops it. Then Cue stack 2 sends only the Ball. Nothing at 1/27 at any time. */
  const goAndStack2 = async (engine: string, debug: Locator) => {
    await useLayout(page, "Show");
    await cellOf(1).getByRole("button", { name: "Go", exact: true }).click();
    await expect(activeOf(1)).toHaveText("Cue 2");
    await expectOutput(engine, debug, withoutUv(CUE_2));
    await press(1, false);
    await expectOutput(engine, debug, REST);
    await press(2, true);
    await expectOutput(engine, debug, withoutUv(STACK_2));
    await press(2, false);
    await expectOutput(engine, debug, REST);
  };
  /** Cue stack 1 starts again after a stop: Cue 1 sends the Mover and the Ball, and nothing at 1/27. Then Go and Cue stack 2. */
  const playsAgain = async (engine: string, debug: Locator) => {
    await press(1, true);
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
  await playsAgain(ENGINE, debug);

  // The engine saves each change into the show file: it holds the dimmer at 1/27 and no UV wash. The desk opens a copy of it in a new engine. The output is at rest.
  const saved = () => (JSON.parse(readFileSync(show, "utf8")).patch as Array<{ name: string; at: { universe: number; address: number } }>).map(({ name, at }) => `${name} at ${at.universe}/${at.address}`);
  await afterFile(show, saved).toContain(`${DIMMER.model} at 1/27`);
  expect(saved().filter((fixture) => fixture.startsWith("UV wash"))).toEqual([]);
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf();
  await expectOutput(again.engine, debugAgain, REST);

  // The Patch of the show file has the dimmer on 1/27 and no UV wash. Each cue stack gives the same DMX output as before.
  await useLayout(page, "Patch");
  await afterEngine(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: DIMMER_AT_27 });
  await playsAgain(again.engine, debugAgain);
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

  const programmer = page.getByRole("region", { name: "Programmer", exact: true });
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
  await options.getByRole("button", { name: "Record", exact: true }).click();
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
