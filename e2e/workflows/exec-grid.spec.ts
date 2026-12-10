import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync } from "node:fs";
import { send, sent } from "../api";

const OUTPUT = 12;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** The UV wash of the garage rig (Q58) has its dimmer at 1/27: full intensity gives 255, 50% gives 128. */
const UV_FULL: Lit = { ...REST, "1/27": 255 };
const UV_HALF: Lit = { ...REST, "1/27": 128 };
/** The Mover of the garage rig at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. */
const MOVER_HALF: Lit = { ...REST, "1/6": 128, "1/14": 128 };
const MOVER_FULL: Lit = { ...REST, "1/6": 255, "1/14": 255 };

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await expect.poll(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/** Moves the Intensity fader to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, percent: number) {
  const intensity = page.getByRole("region", { name: "Programmer" }).getByRole("slider", { name: "Intensity" });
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
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** The name of the button of the cue stack `name`: it starts with the name of the cue stack. */
const named = (name: string) => new RegExp(`^${name}\\b`);

/** The cell of the grid of Execute at `column` and `row`, for example "Column 3, row 2". */
const cellOf = (grid: Locator, column: number, row: number) => grid.getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });

/** Checks the grid of Execute: 64 cells, the button of each cue stack of `placed` on its cell, and no other button on the grid. */
async function expectCells(grid: Locator, placed: Array<[column: number, row: number, name: string]>) {
  await expect(grid.getByRole("gridcell")).toHaveCount(64);
  await expect(grid.getByRole("button")).toHaveCount(placed.length);
  for (const [column, row, name] of placed) await expect(cellOf(grid, column, row).getByRole("button", { name: named(name) })).toHaveCount(1);
}

/** In the programmer, presses the fixture button `fixture`, sets the intensity to `percent` and presses Record. Before Record the output sends `lit`. */
async function recordCue(page: Page, engine: string, debug: Locator, fixture: string, percent: number, lit: Lit) {
  const programmer = page.getByRole("region", { name: "Programmer" });
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await toggle(button, true);
  await intensityTo(page, percent);
  await expectOutput(engine, debug, lit);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
}

// EXEC-CELLS (Q23, Q32): Execute is a grid of cells (Q32), and each new cue stack puts its button in the next free cell.
// The operator records cue stacks in the programmer, as in CUE-RECORD: Cue stack 1 is the UV wash at full, and Cue stack 2 is the Mover at 50%.
// Their buttons go to column 1, row 1 and column 2, row 1. The operator moves the button of Cue stack 1 to column 3, row 2 and presses it there:
// the output sends the values of its cue. Then Cue stack 3 (the UV wash at 50%) gets the free cell column 1, row 1. Cue stack 4 (the Mover at full)
// gets column 3, row 1, because Cue stack 2 is on column 2, row 1. A new engine opens the show file: each button is on its cell,
// and the button of Cue stack 1 plays its cue from column 3, row 2.
// The decisions for missing decisions, which the build agent adds to DECISIONS.md:
// (A 22) A page of Execute is a grid of 8 columns and 8 rows, as the 64 pads of the APC mini mk2, so that a page can mirror the controller (Q32, Q37).
// Each cell is a gridcell with the name "Column 3, row 2", as in the group grid, and a control is in its cell. The next free cell is the first cell
// with no control, row by row: row 1 from column 1 to column 8, then row 2. Record puts the button of the new cue stack in that cell in the same change,
// so a show file that holds a cue stack also holds the cell of its button.
// (A 23) Move a control as with the MOVE key of MagicQ: press Move in Execute, press the control, then press a free cell. The desk stays live (Q23),
// but the press on a button after Move only selects its cell: its cue stack does not start or stop. After the move, Move is not pressed and no cell is selected.
// Move is a button of Execute, so the older test in cue-record.spec.ts now counts only the buttons on the grid of Execute.
test("Execute is a grid of 8 columns and 8 rows, and each new cue stack puts its button in the next free cell. Move a button to another cell and press it there: the output sends the values of the cue. The show file keeps the cell of each button", { tag: ["@EXEC-CELLS"] }, async ({ page, engine: ENGINE, show, openShow }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expectOutput(ENGINE, debug, REST);

    // Execute is a grid of 8 rows with 8 cells each (A 22). The garage rig has no cue stack, so each cell is free.
    const execute = page.getByRole("region", { name: "Execute", exact: true });
    const grid = execute.getByRole("grid");
    await expect(grid).toHaveCount(1);
    await expect(grid.getByRole("row")).toHaveCount(8);
    for (const row of await grid.getByRole("row").all()) await expect(row.getByRole("gridcell")).toHaveCount(8);
    await expect(cellOf(grid, 8, 8)).toHaveCount(1);
    await expectCells(grid, []);

    // Record the UV wash at full. The new cue stack "Cue stack 1" puts its button in the first free cell, column 1, row 1.
    // The cue stack runs, so its button is pressed, and the output sends 255 at 1/27.
    await recordCue(page, ENGINE, debug, "UV wash", 100, UV_FULL);
    const first = execute.getByRole("button", { name: named("Cue stack 1") });
    await expectCells(grid, [[1, 1, "Cue stack 1"]]);
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, UV_FULL);

    // Press the button: Cue stack 1 stops, and the output is at rest.
    await toggle(first, false);
    await expectOutput(ENGINE, debug, REST);

    // Record the Mover at 50%. Cue stack 2 puts its button in the next free cell, column 2, row 1, and runs: 128 at 1/6 and 1/14. Press its button to stop it.
    await recordCue(page, ENGINE, debug, "Mover", 50, MOVER_HALF);
    const second = execute.getByRole("button", { name: named("Cue stack 2") });
    await expectCells(grid, [[1, 1, "Cue stack 1"], [2, 1, "Cue stack 2"]]);
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await toggle(second, false);
    await expectOutput(ENGINE, debug, REST);

    // Press Move, then the button of Cue stack 1 (A 23). Its cell is selected, and the cue stack does not start.
    const move = execute.getByRole("button", { name: "Move", exact: true });
    await toggle(move, true);
    await first.click();
    await expect(cellOf(grid, 1, 1)).toHaveAttribute("aria-selected", "true");
    await expect(first).toHaveAttribute("aria-pressed", "false");

    // Press the free cell on column 3, row 2: the button of Cue stack 1 goes there, and column 1, row 1 is free. Move ends, and no cell is selected.
    // The press after Move did not start Cue stack 1: the output is at rest.
    await cellOf(grid, 3, 2).click();
    await expectCells(grid, [[2, 1, "Cue stack 2"], [3, 2, "Cue stack 1"]]);
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await expect(grid.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expectOutput(ENGINE, debug, REST);

    // Press the button of Cue stack 1 on its new cell: the cue stack starts, and the output sends the values of its cue, 255 at 1/27.
    const moved = cellOf(grid, 3, 2).getByRole("button", { name: named("Cue stack 1") });
    await toggle(moved, true);
    await expectOutput(ENGINE, debug, UV_FULL);

    // Press it again: the cue stack stops, and the output is at rest.
    await toggle(moved, false);
    await expectOutput(ENGINE, debug, REST);

    // Record the UV wash at 50%. Column 1, row 1 is free again, so Cue stack 3 puts its button there. Press its button to stop it.
    await recordCue(page, ENGINE, debug, "UV wash", 50, UV_HALF);
    const third = execute.getByRole("button", { name: named("Cue stack 3") });
    await expectCells(grid, [[1, 1, "Cue stack 3"], [2, 1, "Cue stack 2"], [3, 2, "Cue stack 1"]]);
    await expect(third).toHaveAttribute("aria-pressed", "true");
    await toggle(third, false);
    await expectOutput(ENGINE, debug, REST);

    // Record the Mover at full. Column 2, row 1 holds Cue stack 2, so Cue stack 4 puts its button in the next free cell, column 3, row 1. Press its button to stop it.
    await recordCue(page, ENGINE, debug, "Mover", 100, MOVER_FULL);
    const fourth = execute.getByRole("button", { name: named("Cue stack 4") });
    await expectCells(grid, [[1, 1, "Cue stack 3"], [2, 1, "Cue stack 2"], [3, 1, "Cue stack 4"], [3, 2, "Cue stack 1"]]);
    await expect(fourth).toHaveAttribute("aria-pressed", "true");
    await toggle(fourth, false);
    await expectOutput(ENGINE, debug, REST);

    // The engine saves in the background, and each save holds each change before it. Record puts the button in its cell in the same change (A 22),
    // so the show file that holds Cue stack 4 holds the cell of each button. The desk opens a copy of that show file in a new engine. The output is at rest.
    await expect.poll(() => readFileSync(show, "utf8").includes('"Cue stack 4"')).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await expectOutput(AGAIN, debugAgain, REST);

    // The show file keeps the cell of each button: Cue stack 3 on column 1, row 1, Cue stack 2 on column 2, row 1, Cue stack 4 on column 3, row 1, and Cue stack 1 on column 3, row 2.
    await expectCells(grid, [[1, 1, "Cue stack 3"], [2, 1, "Cue stack 2"], [3, 1, "Cue stack 4"], [3, 2, "Cue stack 1"]]);

    // Press the button of Cue stack 1 on column 3, row 2: the output sends the values of its cue, 255 at 1/27. Press it again: the output is at rest.
    await toggle(moved, true);
    await expectOutput(AGAIN, debugAgain, UV_FULL);
    await toggle(moved, false);
    await expectOutput(AGAIN, debugAgain, REST);
  } finally {
    udp.close();
  }
});
