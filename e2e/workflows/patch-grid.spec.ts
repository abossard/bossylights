import { expect, test } from "../engine";
import type { Locator } from "@playwright/test";
import { createSocket } from "node:dgram";
import { query, send, sent } from "../api";
import { useLayout } from "../layout";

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

test("patch a dimmer on the free cell 1/100 of the universe grid, set its intensity to full, then move it and the Mover to free cells: the output sends their values at the new channels; remove them, add a pixel panel on 1/100 and set a colour: the output sends the colour at each pixel; press the group of the panel and set a colour: the output sends the colour at each pixel", { tag: ["@PATCH-ADD-GRID", "@PATCH-MOVE", "@PATCH-REMOVE", "@PIXEL-PANEL", "@PIXEL-PANEL-GROUP"] }, async ({ page, engine: ENGINE }) => {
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
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });
    for (const name of ["Mover", "Haze", "UV wash", "Ball", "Strobe"]) await expect(universe1.getByText(name, { exact: true }).first()).toBeVisible();

    // Type a universe, and the Patch shows its grid: the LED Matrix lines of the garage rig in universes 2 to 5.
    const universe = patch.getByLabel("Universe", { exact: true });
    for (const number of [2, 3, 4, 5]) {
      await universe.fill(String(number));
      const grid = patch.getByRole("grid", { name: `Universe ${number}` });
      const strip = `LED Matrix line ${number - 1}`;
      await expect.poll(() => blocksOf(grid, number)).toEqual({ cells: 512, channels: 512, blocks: [{ fixture: strip, from: 1, to: 320 }, { fixture: null, from: 321, to: 512 }] });
      await expect(grid.getByText(strip, { exact: true }).first()).toBeVisible();
    }
    await universe.fill("1");
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });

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
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: added });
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
    await expect
      .poll(async () => {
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
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: dimmerMoved });
    await expect(patch.getByRole("alert")).toHaveCount(0);
    const placeOf = async (id: number) => (await query(ENGINE)).patch.filter((p) => p.fixture === id).map(({ universe, address, channels }) => ({ universe, address, channels }));
    expect(await placeOf(fixture)).toEqual([{ universe: 1, address: MOVED, channels: 1 }]);

    // The intensity of the dimmer goes to 1/200 at the output, and 1/100 goes to 0. The Mover stays at rest.
    const output1 = async () => {
      const { first, bytes } = await sent(ENGINE, OUTPUT);
      return { first, full: bytes.length >= 512, at100: bytes[ADDRESS - 1], at200: bytes[MOVED - 1], at21: bytes[20], at320: bytes[MOVER + 19], lit: bytes.filter((value) => value !== 0).length };
    };
    await expect.poll(output1).toEqual({ first: 1, full: true, at100: 0, at200: 255, at21: 5, at320: 0, lit: 2 });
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
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: moverMoved });
    expect(await placeOf(mover.fixture)).toEqual([{ universe: 1, address: MOVER, channels: 23 }]);
    await expect.poll(output1).toEqual({ first: 1, full: true, at100: 0, at200: 255, at21: 0, at320: 5, lit: 2 });
    const { bytes: afterMove } = await sent(ENGINE, OUTPUT);
    expect(afterMove.slice(MOVER - 1, MOVER + 22)).toEqual(moverValues);
    expect(afterMove.slice(0, 23)).toEqual(Array(23).fill(0));
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${MOVER + 20}"]`)).toHaveAttribute("data-value", "5");

    // A move onto a used channel is refused and names the fixture there. Nothing changes: the grid, the patch of the engine, the 512 values at the output.
    const patchedBefore = (await query(ENGINE)).patch;
    const unchanged = async () => {
      await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: moverMoved });
      expect((await query(ENGINE)).patch).toEqual(patchedBefore);
      await expect.poll(output1).toEqual({ first: 1, full: true, at100: 0, at200: 255, at21: 0, at320: 5, lit: 2 });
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
    const remove = patch.getByRole("button", { name: "Remove fixture" });
    await at(MOVED).click();
    await remove.click();
    const freeAfterDimmer: Block[] = [
      ...moverMoved.slice(0, 6),
      { fixture: null, from: 88, to: MOVER - 1 },
      { fixture: "Mover", from: MOVER, to: MOVER + 22 },
      { fixture: null, from: MOVER + 23, to: 512 },
    ];
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: freeAfterDimmer });
    await expect(universe1.getByText(DIMMER.model, { exact: true })).toHaveCount(0);
    await expect(patch.getByRole("alert")).toHaveCount(0);
    const afterDimmer = (await query(ENGINE)).patch;
    expect(afterDimmer.filter((p) => p.fixture === fixture)).toEqual([]);
    expect(afterDimmer.filter((p) => p.name === "Mover").map(({ universe, address, channels }) => ({ universe, address, channels }))).toEqual([{ universe: 1, address: MOVER, channels: 23 }]);
    await expect.poll(output1).toEqual({ first: 1, full: true, at100: 0, at200: 0, at21: 0, at320: 5, lit: 1 });
    expect((await sent(ENGINE, OUTPUT)).bytes.slice(MOVER - 1, MOVER + 22)).toEqual(moverValues);
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(1);
    await expect(debug.locator(`[data-channel="1/${MOVED}"]`)).toHaveCount(0);

    // Select the Mover on a cell inside its block and remove it. Its 23 channels go to 0: 1/320 goes from 5 to 0, and no channel is lit.
    await useLayout(page, "Patch");
    await at(MOVER + 10).click();
    await remove.click();
    const allFree: Block[] = [...moverMoved.slice(0, 6), { fixture: null, from: 88, to: 512 }];
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: allFree });
    await expect(universe1.getByText("Mover", { exact: true })).toHaveCount(0);
    expect((await query(ENGINE)).patch.filter((p) => p.name === "Mover")).toEqual([]);
    await expect.poll(output1).toEqual({ first: 1, full: true, at100: 0, at200: 0, at21: 0, at320: 0, lit: 0 });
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
    await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: withPanel });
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
    await expect.poll(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(0, 0, 0), after: 0, lit: 0 });

    // Programmer: select the panel, then set the colour Red 100%, Green 50%, Blue 0%. Each of the 12 pixels sends 255, 128, 0.
    // The fixture and its group have the same name: the fixture button is in the group "Fixtures" of the programmer (A 16).
    await useLayout(page, "Programmer");
    const panelButton = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: PANEL.name, exact: true });
    await panelButton.click();
    await expect(panelButton).toHaveAttribute("aria-pressed", "true");
    await faderTo(programmer, "Red", 100);
    await faderTo(programmer, "Green", 50);
    await faderTo(programmer, "Blue", 0);
    await expect.poll(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(255, 128, 0), after: 0, lit: 24 });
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
    await expect.poll(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(0, 128, 255), after: 0, lit: 24 });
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
    await expect.poll(panelOutput).toEqual({ first: 1, full: true, before: 0, panel: pixels(255, 0, 128), after: 0, lit: 24 });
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
      await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });

      // The state before: the output at rest, and the patch of the engine.
      const rest = async () => {
        const { first, bytes } = await sent(ENGINE, OUTPUT);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      };
      await expect.poll(rest).toEqual({ first: 1, full: true, at21: 5, lit: 1 });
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
      await expect.poll(() => blocksOf(universe1, 1)).toEqual({ cells: 512, channels: 512, blocks: UNIVERSE_1 });
      await expect(universe1.getByText(DIMMER.model, { exact: true })).toHaveCount(0);

      // The engine has the same patch, and the DMX output has the same 512 values.
      expect((await query(ENGINE)).patch).toEqual(patched);
      await expect.poll(rest).toEqual({ first: 1, full: true, at21: 5, lit: 1 });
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
