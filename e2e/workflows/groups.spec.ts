import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync } from "node:fs";
import { send, sent } from "../api";
import { expectNeutralCells, programmerOf, useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58) at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;
/** The UV wash of the garage rig at 1/27 to 1/30: its dimmer is at 1/27. */
const UV = 27;
const GROUP = "Stage";
/** The second group of GROUP-GRID-LAYOUT. */
const SECOND = "Front";

/** The debug mode of the output (Q50): the dimmer channels of the Mover and the UV wash, 1/21, and the number of channels of universe 1 that are not 0. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, spot: bytes[SPOT - 1], wash: bytes[WASH - 1], uv: bytes[UV - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** Moves the Intensity fader to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, percent: number) {
  await useLayout(page, "Programmer");
  const intensity = programmerOf(page).getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  for (let at = 100; at > percent; at -= 10) await intensity.press("PageDown");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(percent));
}

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** The cell of a group grid at `column` and `row`, for example "Column 2, row 1". */
const cellOf = (grid: Locator, column: number, row: number) => grid.getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });

/**
 * Checks the grid of the group `name` in the programmer and gives it: the Columns and Rows fields, and the fixture on each cell, row by row.
 * A cell of a fixture has the name of that fixture in data-fixture. `null` is a free cell, with no data-fixture.
 */
async function expectGrid(page: Page, name: string, rows: Array<Array<string | null>>) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const grid = programmer.getByRole("grid", { name, exact: true });
  await expect(grid).toBeVisible();
  await expect(programmer.getByLabel("Columns", { exact: true })).toHaveValue(String(rows[0].length));
  await expect(programmer.getByLabel("Rows", { exact: true })).toHaveValue(String(rows.length));
  await expect(grid.getByRole("gridcell")).toHaveCount(rows.length * rows[0].length);
  // OUTPUT-LAMP (A 110): each cell of a fixture that is not selected has a ground with no hue, apart from the ground of a free cell. The cyan of the cells goes.
  await expectNeutralCells(grid.locator('[data-fixture]:not([aria-selected="true"])'), `the group grid ${name}`);
  for (const [row, fixtures] of rows.entries())
    for (const [column, fixture] of fixtures.entries()) {
      const cell = cellOf(grid, column + 1, row + 1);
      if (fixture === null) await expect(cell).not.toHaveAttribute("data-fixture");
      else await expect(cell).toHaveAttribute("data-fixture", fixture);
    }
  return grid;
}

/** Types `value` into the field `label` of the group grid and presses Enter. */
async function setField(page: Page, label: string, value: number) {
  await useLayout(page, "Programmer");
  const field = programmerOf(page).getByLabel(label, { exact: true });
  await field.fill(String(value));
  await field.press("Enter");
  await expect(field).toHaveValue(String(value));
}

/** Presses the cell at `column` and `row` of `grid`: it selects `fixture`. Then sets the intensity to `percent`. A value was set before, or no fixture is selected, so the press selects this fixture only. */
async function cellTo(page: Page, grid: Locator, column: number, row: number, fixture: string, percent: number) {
  await useLayout(page, "Programmer");
  await cellOf(grid, column, row).click();
  await expect(programmerOf(page).getByRole("button", { name: fixture, exact: true })).toHaveAttribute("aria-pressed", "true");
  await intensityTo(page, percent);
}

/**
 * The group Stage after GROUP-GRID-LAYOUT: 3 columns and 2 rows, the UV wash on column 2, row 1 and the Mover on column 3, row 2.
 * The group button and full intensity give 255 at each fixture. Column 3, row 2 at 0% gives 0 at the Mover only. Column 2, row 1 at 50% gives 128 at the UV wash only.
 */
async function stageGrid(page: Page, engine: string) {
  await useLayout(page, "Programmer");
  await toggle(programmerOf(page).getByRole("button", { name: GROUP, exact: true }), true);
  const grid = await expectGrid(page, GROUP, [[null, "UV wash", null], [null, null, "Mover"]]);
  await intensityTo(page, 100);
  await afterEngine(() => levels(engine)).toEqual({ first: 1, full: true, spot: 255, wash: 255, uv: 255, at21: 5, lit: 4 });
  await cellTo(page, grid, 3, 2, "Mover", 0);
  await afterEngine(() => levels(engine)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 255, at21: 5, lit: 2 });
  await cellTo(page, grid, 2, 1, "UV wash", 50);
  await afterEngine(() => levels(engine)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 128, at21: 5, lit: 2 });
}

// GROUP-MAKE (Q12, Q15): in the programmer the operator selects the Mover and the UV wash, types the name "Stage" and stores the two fixtures as a group.
// As in MagicQ, a press on a fixture button adds the fixture to the selection, and a second press removes it.
// After a value is set, the next press on a fixture starts a new selection, so the older tests that select one fixture after another stay true.
// The operator clears the selection: the output stays dark, with only the colour macro of the Mover at 5 on 1/21.
// Then the operator presses the group button "Stage" and sets the intensity to full: 255 at 1/6 and 1/14 (the Mover) and at 1/27 (the UV wash).
// At 50% intensity each fixture of the group gets 128. The Ball and the Strobe are not in the group: they stay at 0.
// GROUP-GRID-LAYOUT (Q12): when the operator presses a group button, the programmer shows the grid of that group, with the fields "Columns" and "Rows".
// The grid stays until the operator presses another group button. Each cell is a gridcell with the name "Column 2, row 1", and the name of its fixture in data-fixture.
// A new group is a list, a grid with one row, with its fixtures in the order of selection, as a MagicQ group keeps the order of its heads.
// A press on the cell of a fixture selects that fixture, as its fixture button does (Q15). A press on a free cell selects that cell,
// and "Move fixture" moves the selected fixture there, as on the universe grid (PATCH-MOVE). These rules are the MagicQ behaviour for a missing decision.
// Stage is a list: the Mover on column 1 and the UV wash on column 2. A press on a cell and an intensity give the value at its fixture only.
// The operator sets 3 columns and 2 rows and moves the Mover to column 3, row 2: a press on that cell gives the value at the Mover.
// A second group, Front, of the UV wash and then the Mover, is a new list in that order. A new engine opens the show file: it keeps both grids.
test("store the Mover and the UV wash as the group Stage: the group button and the intensity give the value at each fixture; arrange Stage as a grid of 3 columns and 2 rows: a press on a cell gives the value at its fixture, also after the desk opens the show file again", { tag: ["@GROUP-MAKE", "@GROUP-GRID-LAYOUT", "@OUTPUT-LAMP", "@PROGRAMMER-FLOW", "@STORE-REPLACES"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 0, at21: 5, lit: 1 });

    // Programmer: select the Mover and the UV wash. Both stay selected.
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    const uv = programmer.getByRole("button", { name: "UV wash", exact: true });
    await toggle(mover, true);
    await toggle(uv, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");

    // Store the two fixtures as a group with the name "Stage". The programmer shows a group button with that name.
    await programmer.getByLabel("Group name", { exact: true }).fill(GROUP);
    await programmer.getByRole("button", { name: "Store group", exact: true }).click();
    const group = programmer.getByRole("button", { name: GROUP, exact: true });
    await expect(group).toHaveCount(1);

    // Clear the selection. No intensity is set: the output stays dark.
    await toggle(mover, false);
    await toggle(uv, false);
    await expect(group).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 0, at21: 5, lit: 1 });

    // Press the group button and set the intensity to full: 255 at each fixture of the group, at 1/6, 1/14 and 1/27.
    await toggle(group, true);
    await intensityTo(page, 100);
    await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 255, wash: 255, uv: 255, at21: 5, lit: 4 });
    await useLayout(page, "Outputs");
    await expect(debug.locator("[data-channel]")).toHaveCount(4);
    await expect(debug.locator(`[data-channel="1/${SPOT}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${WASH}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator(`[data-channel="1/${UV}"]`)).toHaveAttribute("data-value", "255");

    // The intensity at 50%: 128 at each fixture of the group. The fixtures outside the group stay at 0.
    await intensityTo(page, 50);
    await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 128, wash: 128, uv: 128, at21: 5, lit: 4 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${SPOT}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${WASH}"]`)).toHaveAttribute("data-value", "128");
    await expect(debug.locator(`[data-channel="1/${UV}"]`)).toHaveAttribute("data-value", "128");

    // GROUP-GRID-LAYOUT: the new group is a list, a grid with one row, in the order of selection: the Mover on column 1, the UV wash on column 2.
    const list = await expectGrid(page, GROUP, [["Mover", "UV wash"]]);

    // A press on column 2 selects the UV wash only. Full intensity: 255 at 1/27. The Mover stays at 128.
    await cellTo(page, list, 2, 1, "UV wash", 100);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await expect(group).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 128, wash: 128, uv: 255, at21: 5, lit: 4 });
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${UV}"]`)).toHaveAttribute("data-value", "255");

    // A press on column 1 selects the Mover only. Intensity 0: 0 at 1/6 and 1/14. The UV wash stays at 255.
    await cellTo(page, list, 1, 1, "Mover", 0);
    await expect(uv).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => levels(ENGINE)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 255, at21: 5, lit: 2 });

    // Set 3 columns and 2 rows. Each fixture keeps its cell, and the new cells are free.
    await setField(page, "Columns", 3);
    await setField(page, "Rows", 2);
    const grid = await expectGrid(page, GROUP, [["Mover", "UV wash", null], [null, null, null]]);

    // Select the Mover on its cell, select the free cell on column 3, row 2, and move the Mover there. Column 1, row 1 is then free.
    await cellOf(grid, 1, 1).click();
    await cellOf(grid, 3, 2).click();
    await expect(cellOf(grid, 3, 2)).toHaveAttribute("aria-selected", "true");
    await programmer.getByRole("button", { name: "Move fixture", exact: true }).click();
    await expectGrid(page, GROUP, [[null, "UV wash", null], [null, null, "Mover"]]);

    // The output follows the new cells: column 3, row 2 gives the Mover, column 2, row 1 the UV wash.
    await stageGrid(page, ENGINE);
    await useLayout(page, "Outputs");
    await expect(debug.locator(`[data-channel="1/${UV}"]`)).toHaveAttribute("data-value", "128");

    // A second group: select the UV wash, then the Mover, and store them as Front. Its grid is a new list in that order. Stage keeps its grid.
    await useLayout(page, "Programmer");
    await toggle(uv, true);
    await toggle(mover, true);
    await programmer.getByLabel("Group name", { exact: true }).fill(SECOND);
    await programmer.getByRole("button", { name: "Store group", exact: true }).click();
    const front = programmer.getByRole("button", { name: SECOND, exact: true });
    await toggle(front, true);
    await expectGrid(page, SECOND, [["UV wash", "Mover"]]);

    // The engine saves in the background, and each save holds each change before it. When the show file holds Front, it also holds the grid of Stage.
    // The desk opens a copy of that show file in a new engine. The output is at rest.
    await afterFile(show, () => (JSON.parse(readFileSync(show, "utf8")).groups as Array<{ name: string }>).map(({ name }) => name)).toContain(SECOND);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await afterEngine(() => levels(AGAIN)).toEqual({ first: 1, full: true, spot: 0, wash: 0, uv: 0, at21: 5, lit: 1 });

    // The show file keeps the grid of Stage: the same cells give the same fixtures at the output.
    await stageGrid(page, AGAIN);
    await useLayout(page, "Outputs");
    await expect(debugAgain.locator(`[data-channel="1/${UV}"]`)).toHaveAttribute("data-value", "128");

    // The show file keeps the grid of Front: a list with the UV wash on column 1 and the Mover on column 2.
    await useLayout(page, "Programmer");
    await toggle(front, true);
    await expectGrid(page, SECOND, [["UV wash", "Mover"]]);

    // STORE-REPLACES: the Ball joins the UV wash and the Mover in the selection. The button says that it replaces Stage, which no cue uses. The UV wash and the Mover keep their cells,
    // and the Ball gets the first free cell. The same fixtures on Front, which has no free cell: the Ball gets a new row. A store that works clears the name, and it does not change the output.
    const stored = await levels(AGAIN);
    await toggle(programmer.getByRole("button", { name: "Ball", exact: true }), true);
    for (const [name, rows] of [
      [GROUP, [["Ball", "UV wash", null], [null, null, "Mover"]]],
      [SECOND, [["UV wash", "Mover"], ["Ball", null]]],
    ] as const) {
      await programmer.getByLabel("Group name", { exact: true }).fill(name);
      const replace = programmer.getByRole("button", { name: `Replace ${name}, in no cue`, exact: true });
      await expect(replace, "the button says what it replaces and that no cue uses it").toHaveCount(1);
      await replace.click();
      await expect(programmer.getByRole("alert")).toHaveCount(0);
      await expect(programmer.getByLabel("Group name", { exact: true })).toHaveValue("");
      await toggle(programmer.getByRole("button", { name, exact: true }), true);
      await expectGrid(page, name, rows.map((row) => [...row]));
    }
    await afterEngine(() => levels(AGAIN)).toEqual(stored);
    // A second press on the button of Front clears the selection, and the grid of Front stays. The cell of the Ball gives its intensity, and the Mover keeps the 0 and the UV wash the 128 of before.
    await toggle(front, false);
    await cellTo(page, programmer.getByRole("grid", { name: SECOND, exact: true }), 1, 2, "Ball", 100);
    await afterEngine(() => levels(AGAIN)).toEqual({ ...stored, lit: stored.lit + 1 });
  } finally {
    udp.close();
  }
});
