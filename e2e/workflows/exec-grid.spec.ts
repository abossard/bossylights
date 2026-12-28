import { EventEmitter } from "node:events";
import { expect, test, type Clock } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Command, Reply, Request } from "../../ui/src/engine-api.ts";
import { connect, framePeriod, query, request, send, sent } from "../api";
import { timeOf } from "../checks";
import { commandsOf, latePictures, nameOf, recordCommands, sentBy, type Sent } from "../commands";
import { launchpad, LEDS, lowerKey, padAt, RED, rightKey, SHIFT, WHITE, type Controller } from "../controller";
import { addFxOf, faderTo, inOptions, record } from "../cue-stacks";
import type { Network } from "../ddp";
import { cue, stackOf } from "../devices";
import type { Frame } from "../frames";
import { barControls, barOf, boxOf, cellControlsOf, channelOf, checkLayout, coloursOf, expectDeskEdge, expectPinkFill, expectRings, expectUnderFinger, inStrip, isAt, openTempo, PAPER_FILL, pressInPlace, pressOn, pressUndo, programmerOf, putControl, putTapTempo, type Rgba, showFader, tempoControlsOf, tempoOf, toolsOf, useLayout } from "../layout";
import { readRecording } from "../virtualdj";
import { afterEmitted, afterEngine, afterFile, afterFrames, afterPicture, afterTransitions, failsAtNextPicture, loadedAgain, settled } from "../settled";
import { openTrace } from "../trace";

const OUTPUT = 12;

/** Each channel that is not 0, from universe 1 on, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`${Math.floor(at / 512) + 1}/${(at % 512) + 1}`, value]] : [])));

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** The UV wash of the garage rig (Q58) has its dimmer at 1/27: full intensity gives 255, 50% gives 128. */
const UV_FULL: Lit = { ...REST, "1/27": 255 };
const UV_HALF: Lit = { ...REST, "1/27": 128 };
/** The Mover of the garage rig at 1/1 to 1/23: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. */
const MOVER_HALF: Lit = { ...REST, "1/6": 128, "1/14": 128 };
const MOVER_FULL: Lit = { ...REST, "1/6": 255, "1/14": 255 };
/** The Mover at full with Red 100%: 255 at 1/16. The nearest colour of the wheel is Red: 18 at 1/8. */
const MOVER_RED: Lit = { ...MOVER_FULL, "1/8": 18, "1/16": 255 };
/** The UV wash at full and the Mover at 50% at the same time. */
const UV_FULL_MOVER_HALF: Lit = { ...REST, "1/27": 255, "1/6": 128, "1/14": 128 };

/** The refusals of a size or a move in Execute (A 33). */
const COVERS = "The button covers another control.";
const PAST_EDGE = "The button goes past the edge of the page.";

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  const page = debug.page();
  await useLayout(page, "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
  await useLayout(page, "Show");
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/** Checks the output at `engine` while the operator holds a button. The desk cannot show the debug mode in the UI then, because a press on a layout button ends the hold. */
async function expectHeld(engine: string, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
}

/** Moves the Intensity fader to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, percent: number) {
  await showFader(page, "Intensity");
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
  await useLayout(page, "Show");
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

/** The centre of the cell at `column` and `row`, where the finger of the operator presses. */
async function centreOf(grid: Locator, column: number, row: number) {
  await cellOf(grid, column, row).scrollIntoViewIfNeeded();
  const box = await cellOf(grid, column, row).boundingBox();
  if (box === null) throw new Error(`Column ${column}, row ${row} does not show`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The text of the button that a press at the centre of the cell hits, or "" when the press hits no button. */
async function buttonAt(grid: Locator, column: number, row: number) {
  const { x, y } = await centreOf(grid, column, row);
  return grid.page().evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent?.trim() ?? "", [x, y]);
}

/** Checks which button a press at the centre of each cell hits: the cue stack of `covers`, or no button for "". */
async function expectCovers(grid: Locator, covers: Array<[column: number, row: number, name: string]>) {
  for (const [column, row, name] of covers) {
    if (name === "") await afterEngine(() => buttonAt(grid, column, row)).toBe("");
    else await afterEngine(() => buttonAt(grid, column, row)).toMatch(named(name));
  }
}

/** Presses the centre of the cell at `column` and `row`, as the operator presses there. */
async function pressAt(grid: Locator, column: number, row: number) {
  const { x, y } = await centreOf(grid, column, row);
  await grid.page().mouse.click(x, y);
}

/** Checks the tabs of the pages of Execute, in their order, and the page that shows. */
async function expectPages(pages: Locator, names: string[], shows: string) {
  await expect(pages.getByRole("tab")).toHaveText(names);
  for (const name of names) await expect(pages.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", String(name === shows));
}

/** Presses the tab of the page `name`: that page shows. */
async function showPage(pages: Locator, name: string) {
  const tab = pages.getByRole("tab", { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}

/** What the show has for Execute, the groups and Learn: the cue stacks with their cells and options, the other cells, the pages, the groups and the mappings. */
async function executeOf(engine: string) {
  const { cues: looks, buttons, controls, pages, priorities, fade_outs, solo_groups, chase_orders, timings, speeds, time_units, groups, group_masters, mappings } = await query(engine);
  return { looks, buttons, controls, pages, priorities, fade_outs, solo_groups, chase_orders, timings, speeds, time_units, groups, group_masters, mappings };
}

/** Types `value` in the field `field` and presses Enter. */
async function setField(field: Locator, value: number) {
  await field.fill(String(value));
  await field.press("Enter");
}

/** The setting "Press" of a button (Q27): what a press on the button does. */
type Press = "Hybrid" | "Toggle" | "Flash";

/** Checks the choice "Press" in the options of a cue stack: Hybrid, Toggle and Flash, and only `press` is selected. */
async function expectPress(options: Locator, press: Press) {
  const choice = options.getByRole("radiogroup", { name: "Press", exact: true });
  await expect(choice.getByRole("radio")).toHaveCount(3);
  for (const each of ["Hybrid", "Toggle", "Flash"]) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === press));
}

/** Selects `press` in the choice "Press" in the options of a cue stack. */
async function pressOf(options: Locator, press: Press) {
  await options.getByRole("radiogroup", { name: "Press", exact: true }).getByRole("radio", { name: press, exact: true }).click();
}

/** A press of this time or more is a long press, in milliseconds (A 35). */
const LONG_PRESS_MS = 350;

/**
 * Holds `button` down for a long press: the engine clock and the browser clock move 1 frame period past the long press time. While it is down, the output sends `held`.
 * After the release, the output sends `released`. It gives the commands that the page sent while the operator held the button, and all commands of the press.
 */
async function longPress(button: Locator, clock: Clock, engine: string, debug: Locator, held: Lit, released: Lit): Promise<{ holding: Sent[]; gesture: Sent[] }> {
  const page = button.page();
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (box === null) throw new Error("The button does not show");
  const mouse = page.mouse;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const from = (await commandsOf(page)).length;
  await mouse.down();
  await expectHeld(engine, held);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await clock.advance(LONG_PRESS_MS + (await framePeriod(engine)));
  await expectHeld(engine, held);
  const holding = (await commandsOf(page)).slice(from);
  await mouse.up();
  await expectOutput(engine, debug, released);
  return { holding, gesture: (await commandsOf(page)).slice(from) };
}

/** The button of a cue stack with its setting "Press", the output of its cue, and what stays after a tap and after a long press (Q27). */
type Presses = { name: string; press: Press; lit: Lit; tapStays: boolean; holdStays: boolean };

/**
 * Taps the button of the cue stack of `row`, then holds it down for a long press, and checks the output after each press. At the end the output is at rest.
 * BUTTON-GESTURE: each press sends only the press and the release of the button, and no command while the operator holds it: the page keeps no timer.
 * The press and the release are the same commands for a start and a stop, and for a tap and a long press: the engine applies the setting "Press".
 * It gives the press and the release.
 */
async function expectPresses(execute: Locator, clock: Clock, engine: string, debug: Locator, row: Presses): Promise<Sent[]> {
  const page = execute.page();
  await recordCommands(page);
  const button = execute.getByRole("button", { name: named(row.name) });
  /** The commands that the page sent for each press, in order. */
  const gestures: Sent[][] = [];
  const sentFor = async (press: () => Promise<void>) => {
    const from = (await commandsOf(page)).length;
    await press();
    gestures.push((await commandsOf(page)).slice(from));
  };
  await sentFor(async () => {
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", String(row.tapStays));
    await expectOutput(engine, debug, row.tapStays ? row.lit : REST);
  });
  if (row.tapStays) await sentFor(() => toggle(button, false));
  await expectOutput(engine, debug, REST);
  const { holding, gesture } = await longPress(button, clock, engine, debug, row.lit, row.holdStays ? row.lit : REST);
  gestures.push(gesture);
  await expect(button).toHaveAttribute("aria-pressed", String(row.holdStays));
  if (row.holdStays) await sentFor(() => toggle(button, false));
  await expectOutput(engine, debug, REST);
  const [tap] = gestures;
  expect(tap, `${row.name}: a tap sends the press and the release of the button`).toHaveLength(2);
  expect(tap[0], `${row.name}: the press and the release are two different commands`).not.toEqual(tap[1]);
  expect(holding, `${row.name}: while the operator holds the button, the page sent only the press`).toEqual([tap[0]]);
  for (const each of gestures) expect(each, `${row.name}: each press sends the same press and release, for a start, a stop and a long press`).toEqual(tap);
  return tap;
}

/**
 * In the programmer, presses the fixture button `fixture`, sets the intensity to `percent` and presses Record. Before Record the output sends `lit`.
 * With `red`, the operator moves the Red fader to 100% before Record, and the output goes from `lit` to `red`.
 */
async function recordCue(page: Page, engine: string, debug: Locator, fixture: string, percent: number, lit: Lit, red?: Lit) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await toggle(button, true);
  await intensityTo(page, percent);
  await expectOutput(engine, debug, lit);
  await useLayout(page, "Programmer");
  if (red !== undefined) {
    await showFader(programmer.page(), "Red");
    const fader = programmer.getByRole("slider", { name: "Red", exact: true });
    await fader.focus();
    await fader.press("End");
    await expect(fader).toHaveAttribute("aria-valuenow", "100");
    await expectOutput(engine, debug, red);
    await useLayout(page, "Programmer");
  }
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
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
// EXEC-LAYOUT continues on the reopened show: the operator adds Page 2, moves Cue stack 2 there, plays cue stacks on both pages while the other page shows,
// sets the button of Cue stack 3 to 2 columns and 2 rows, adds the empty Page 3, records Cue stack 5, and opens the show file again.
// The decisions for missing decisions, which the build agent adds to DECISIONS.md:
// (A 32) Execute has the tabs "Page", one tab for each page with the name "Page 1", "Page 2", and the button "Add page" after the last tab,
// as the pages of the Execute window of MagicQ. "Add page" adds an empty page after the last page and shows it. A press on a tab shows that page.
// Only the controls of the page that shows are on the grid, and each cue stack keeps its output on each page. The show file keeps each page, also an empty page.
// When the desk opens a show file, Page 1 shows.
// (A 33) The options of a cue stack have the fields "Columns" and "Rows" for the size of its button, as the size of an item in the Execute window of MagicQ.
// A new button has 1 column and 1 row. The button fills its cell and the cells to its right and below it, and a press on each of these cells hits it.
// A filled cell is not free for Record or Move. The desk refuses a size or a move that covers another control, with "The button covers another control.",
// and one that goes past column 8 or row 8, with "The button goes past the edge of the page." After a refusal the button keeps its cell and its size,
// and the fields show its size. A move that the desk refuses also ends Move.
// (A 34) Move a button to another page as with MOVE in MagicQ: press Move and the button, press the tab of the other page, then a free cell.
// A press on a tab does not end Move. The button keeps its size on the new page.
test("Execute is a grid of 8 columns and 8 rows, and each new cue stack puts its button in the next free cell. Move a button to another cell and press it there: the output sends the values of the cue. The show file keeps the cell of each button", { tag: ["@EXEC-CELLS", "@EXEC-LAYOUT", "@EXEC-BUTTON-MODES", "@LONG-PRESS-VIRTUAL", "@BUTTON-GESTURE", "@TOOL-EDGE"] }, async ({ page, engine: ENGINE, show, openShow, reopen }, testInfo) => {
  test.slow();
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
    // TOOL-EDGE (A 108): the edge of the desk is paper while Move is on, and it has no colour when Move ends.
    const move = execute.getByRole("button", { name: "Move", exact: true });
    await toggle(move, true);
    await expectDeskEdge(page, "paper", "while Move is on");
    await first.click();
    await expect(cellOf(grid, 1, 1)).toHaveAttribute("aria-selected", "true");
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expectDeskEdge(page, "paper", "while Move has a button selected");

    // Press the free cell on column 3, row 2: the button of Cue stack 1 goes there, and column 1, row 1 is free. Move ends, and no cell is selected.
    // The press after Move did not start Cue stack 1: the output is at rest.
    await cellOf(grid, 3, 2).click();
    await expectCells(grid, [[2, 1, "Cue stack 2"], [3, 2, "Cue stack 1"]]);
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await expectDeskEdge(page, "none", "after Move ends");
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
    await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 4"')).toBe(true);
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

    // EXEC-LAYOUT (Q23, Q32): pages and the size of a button. Execute has the tabs "Page" with one tab for each page, and "Add page" after the last tab (A 32).
    // The show file has one page, Page 1, and it shows.
    const pages = execute.getByRole("tablist", { name: "Page", exact: true });
    const addPage = execute.getByRole("button", { name: "Add page", exact: true });
    await expectPages(pages, ["Page 1"], "Page 1");

    // Press "Add page": Page 2 is the new last page, and it shows. Page 2 is empty: its 64 cells are free.
    await addPage.click();
    await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
    await expectCells(grid, []);

    // Press the tab of Page 1: the buttons of Page 1 show again. Start Cue stack 1: the output sends 255 at 1/27.
    await showPage(pages, "Page 1");
    await expectCells(grid, [[1, 1, "Cue stack 3"], [2, 1, "Cue stack 2"], [3, 1, "Cue stack 4"], [3, 2, "Cue stack 1"]]);
    await toggle(moved, true);
    await expectOutput(AGAIN, debugAgain, UV_FULL);

    // Press the tab of Page 2: no button shows, but Cue stack 1 on Page 1 keeps its output.
    await showPage(pages, "Page 2");
    await expectCells(grid, []);
    await expectOutput(AGAIN, debugAgain, UV_FULL);

    // Move the button of Cue stack 2 to Page 2 (A 34): on Page 1 press Move and the button. Press the tab of Page 2: Move stays on.
    // Press the free cell on column 5, row 4: the button goes there. Move ends, and the move does not start Cue stack 2.
    await showPage(pages, "Page 1");
    await expect(moved).toHaveAttribute("aria-pressed", "true");
    await toggle(move, true);
    await second.click();
    await expect(cellOf(grid, 2, 1)).toHaveAttribute("aria-selected", "true");
    await showPage(pages, "Page 2");
    await expect(move).toHaveAttribute("aria-pressed", "true");
    await cellOf(grid, 5, 4).click();
    await expectCells(grid, [[5, 4, "Cue stack 2"]]);
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await expect(grid.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await expectOutput(AGAIN, debugAgain, UV_FULL);

    // Press the button of Cue stack 2 on Page 2: both cue stacks send their values, 255 at 1/27 and 128 at 1/6 and 1/14.
    await toggle(second, true);
    await expectOutput(AGAIN, debugAgain, UV_FULL_MOVER_HALF);

    // Press the tab of Page 1: column 2, row 1 is free, and the button of Cue stack 1 is pressed. Both cue stacks keep their output.
    await showPage(pages, "Page 1");
    await expectCells(grid, [[1, 1, "Cue stack 3"], [3, 1, "Cue stack 4"], [3, 2, "Cue stack 1"]]);
    await expect(moved).toHaveAttribute("aria-pressed", "true");
    await expectOutput(AGAIN, debugAgain, UV_FULL_MOVER_HALF);

    // Stop Cue stack 1: Cue stack 2 on Page 2 keeps its output. Show Page 2 and stop Cue stack 2: the output is at rest.
    await toggle(moved, false);
    await expectOutput(AGAIN, debugAgain, MOVER_HALF);
    await showPage(pages, "Page 2");
    await toggle(second, false);
    await expectOutput(AGAIN, debugAgain, REST);

    // Set the size of the button of Cue stack 3 (A 33): on Page 1 press "Cue stack options" and the button. The fields "Columns" and "Rows" show 1.
    // Set 2 columns and 2 rows: the button fills column 1 and 2 of row 1 and row 2. The desk accepts each size, so no refusal shows.
    await showPage(pages, "Page 1");
    const options = execute.getByRole("button", { name: "Cue stack options", exact: true });
    await toggle(options, true);
    await third.click();
    const optionsOf = page.getByRole("region", { name: "Options of Cue stack 3", exact: true });
    const columns = optionsOf.getByLabel("Columns", { exact: true });
    const rows = optionsOf.getByLabel("Rows", { exact: true });
    await expect(columns).toHaveValue("1");
    await expect(rows).toHaveValue("1");
    await setField(columns, 2);
    await expect(columns).toHaveValue("2");
    await setField(rows, 2);
    await expect(rows).toHaveValue("2");
    await expect(execute.getByRole("alert")).toHaveCount(0);
    await toggle(options, false);
    await expect(third).toHaveAttribute("aria-pressed", "false");
    await expectOutput(AGAIN, debugAgain, REST);

    // A press on each of the 4 cells hits the button of Cue stack 3. The cells next to it keep their own control or are free.
    const SIZED: Array<[number, number, string]> = [[1, 1, "Cue stack 3"], [2, 1, "Cue stack 3"], [1, 2, "Cue stack 3"], [2, 2, "Cue stack 3"], [3, 1, "Cue stack 4"], [3, 2, "Cue stack 1"], [1, 3, ""], [2, 3, ""]];
    await expectCovers(grid, SIZED);

    // Press column 2, row 2: Cue stack 3 starts, and the output sends 128 at 1/27. Press column 2, row 1: it stops, and the output is at rest.
    await pressAt(grid, 2, 2);
    await expect(third).toHaveAttribute("aria-pressed", "true");
    await expectOutput(AGAIN, debugAgain, UV_HALF);
    await pressAt(grid, 2, 1);
    await expect(third).toHaveAttribute("aria-pressed", "false");
    await expectOutput(AGAIN, debugAgain, REST);

    // Press "Add page" again: Page 3 is the new last page, it shows, and it is empty. Show Page 1 again.
    await addPage.click();
    await expectPages(pages, ["Page 1", "Page 2", "Page 3"], "Page 3");
    await expectCells(grid, []);
    await showPage(pages, "Page 1");

    // Record the UV wash at full. Column 2, row 1 has no button, but the button of Cue stack 3 fills it (Q32),
    // so Cue stack 5 puts its button in the next free cell, column 4, row 1 (A 22). Press its button to stop it.
    await recordCue(page, AGAIN, debugAgain, "UV wash", 100, UV_FULL);
    const fifth = execute.getByRole("button", { name: named("Cue stack 5") });
    const PAGE_1: Array<[number, number, string]> = [[1, 1, "Cue stack 3"], [3, 1, "Cue stack 4"], [4, 1, "Cue stack 5"], [3, 2, "Cue stack 1"]];
    await expectCells(grid, PAGE_1);
    await expect(fifth).toHaveAttribute("aria-pressed", "true");
    await toggle(fifth, false);
    await expectOutput(AGAIN, debugAgain, REST);

    // The show file that holds Cue stack 5 holds each change before it. The desk opens a copy of that show file in a new engine. The output is at rest.
    await afterFile(copy, () => readFileSync(copy, "utf8").includes('"Cue stack 5"')).toBe(true);
    const copyAgain = testInfo.outputPath("reopened-again.bossylights");
    copyFileSync(copy, copyAgain);
    const { engine: THIRD, clock: clockThird } = await reopen(copyAgain);
    await page.goto(`/?engine=ws://${THIRD}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugThird = await debugOf(page, to);
    await expectOutput(THIRD, debugThird, REST);

    // The show file keeps each page, also the empty Page 3, and Page 1 shows. It keeps the cell of each button and the size of the button of Cue stack 3.
    await expectPages(pages, ["Page 1", "Page 2", "Page 3"], "Page 1");
    await expectCells(grid, PAGE_1);
    await grid.scrollIntoViewIfNeeded();
    await expectCovers(grid, SIZED);

    // Press column 2, row 2: Cue stack 3 sends 128 at 1/27. Press column 1, row 2: the output is at rest.
    await pressAt(grid, 2, 2);
    await expectOutput(THIRD, debugThird, UV_HALF);
    await pressAt(grid, 1, 2);
    await expectOutput(THIRD, debugThird, REST);

    // Page 2 keeps the button of Cue stack 2 on column 5, row 4. Start it: 128 at 1/6 and 1/14. Show the empty Page 3: Cue stack 2 keeps its output.
    await showPage(pages, "Page 2");
    await expectCells(grid, [[5, 4, "Cue stack 2"]]);
    await toggle(second, true);
    await expectOutput(THIRD, debugThird, MOVER_HALF);
    await showPage(pages, "Page 3");
    await expectCells(grid, []);
    await expectOutput(THIRD, debugThird, MOVER_HALF);

    // Show Page 2 and stop Cue stack 2: the output is at rest.
    await showPage(pages, "Page 2");
    await toggle(second, false);
    await expectOutput(THIRD, debugThird, REST);

    // EXEC-BUTTON-MODES (Q27): each button has the setting "Press": Hybrid, Toggle or Flash. The default is Hybrid.
    // On Page 1 the operator keeps Hybrid on Cue stack 3, sets Toggle on Cue stack 1 and Flash on Cue stack 4, and presses each button.
    // Then the operator records Cue stack 6, and a new engine opens the show file: each button keeps its setting.
    // The decision for a missing decision, which the build agent adds to DECISIONS.md:
    // (A 35) The options of a cue stack have the choice "Press" with Hybrid, Toggle and Flash, after "Priority level", as the button setting
    // of an item in the Execute window of MagicQ. A press on a setting sets it on the button at once. A new button has Hybrid.
    // A tap is a press shorter than 350 ms, and a long press is a press of 350 ms or more. Hybrid: a tap starts or stops the cue stack,
    // and a long press plays it only while you hold the button. Toggle: each press starts or stops the cue stack. Flash: each press plays it only while you hold the button.
    // The show file keeps the setting of each button. A show file with no setting gives Hybrid.
    // BUTTON-GESTURE (FR9.2, DP9.2): the engine does the press and the release of each button with the rules of its setting "Press" and its setting "Held press",
    // and the long press of 350 ms runs on the engine clock. The page sends only the press and the release, the same for each setting, and keeps no timer.
    const PRESSES: Presses[] = [
      { name: "Cue stack 3", press: "Hybrid", lit: UV_HALF, tapStays: true, holdStays: false },
      { name: "Cue stack 1", press: "Toggle", lit: UV_FULL, tapStays: true, holdStays: true },
      { name: "Cue stack 4", press: "Flash", lit: MOVER_FULL, tapStays: false, holdStays: false },
    ];

    // On Page 1 open the options of each button. Each button has Hybrid. Set the setting of the row. The press on the button only opens
    // the options, so the output stays at rest.
    await showPage(pages, "Page 1");
    for (const row of PRESSES) {
      await toggle(options, true);
      await execute.getByRole("button", { name: named(row.name) }).click();
      const optionsOfRow = page.getByRole("region", { name: `Options of ${row.name}`, exact: true });
      await expectPress(optionsOfRow, "Hybrid");
      await pressOf(optionsOfRow, row.press);
      await expectPress(optionsOfRow, row.press);
      await expect(execute.getByRole("alert")).toHaveCount(0);
      await toggle(options, false);
    }
    await expectOutput(THIRD, debugThird, REST);

    // Tap each button, then hold it down for a long press. Hybrid: the tap starts and the next tap stops, the long press plays only while held.
    // Toggle: the tap and the long press start the cue stack, and it continues after the release. Flash: each press plays only while held.
    // BUTTON-GESTURE: the page sends the press and the release with the same commands for each setting "Press". The engine applies the setting.
    const gestures: Sent[][] = [];
    for (const row of PRESSES) gestures.push(await expectPresses(execute, clockThird, THIRD, debugThird, row));
    for (const gesture of gestures) expect(gesture.map(nameOf)).toEqual(gestures[0].map(nameOf));

    // Record the UV wash at 50%. Cue stack 6 puts its button in the next free cell, column 5, row 1. Press its button to stop it.
    // Its options show that the new button has Hybrid.
    await recordCue(page, THIRD, debugThird, "UV wash", 50, UV_HALF);
    const sixth = execute.getByRole("button", { name: named("Cue stack 6") });
    const PAGE_1_AGAIN: Array<[number, number, string]> = [...PAGE_1, [5, 1, "Cue stack 6"]];
    await expectCells(grid, PAGE_1_AGAIN);
    await expect(sixth).toHaveAttribute("aria-pressed", "true");
    await toggle(sixth, false);
    await expectOutput(THIRD, debugThird, REST);
    const NEW_BUTTON: Presses = { name: "Cue stack 6", press: "Hybrid", lit: UV_HALF, tapStays: true, holdStays: false };
    await toggle(options, true);
    await sixth.click();
    await expectPress(page.getByRole("region", { name: "Options of Cue stack 6", exact: true }), "Hybrid");
    await toggle(options, false);
    await expectPresses(execute, clockThird, THIRD, debugThird, NEW_BUTTON);

    // The show file that holds Cue stack 6 holds each setting before it. The desk opens a copy of that show file in a new engine. The output is at rest.
    await afterFile(copyAgain, () => readFileSync(copyAgain, "utf8").includes('"Cue stack 6"')).toBe(true);
    const copyFourth = testInfo.outputPath("reopened-presses.bossylights");
    copyFileSync(copyAgain, copyFourth);
    const { engine: FOURTH, clock: clockFourth } = await reopen(copyFourth);
    await page.goto(`/?engine=ws://${FOURTH}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugFourth = await debugOf(page, to);
    await expectOutput(FOURTH, debugFourth, REST);
    await expectCells(grid, PAGE_1_AGAIN);

    // The show file keeps the setting of each button: the options show it, and each press gives the same output as before.
    for (const row of [...PRESSES, NEW_BUTTON]) {
      await toggle(options, true);
      await execute.getByRole("button", { name: named(row.name) }).click();
      await expectPress(page.getByRole("region", { name: `Options of ${row.name}`, exact: true }), row.press);
      await toggle(options, false);
    }
    await expectOutput(FOURTH, debugFourth, REST);
    for (const row of [...PRESSES, NEW_BUTTON]) await expectPresses(execute, clockFourth, FOURTH, debugFourth, row);
  } finally {
    udp.close();
  }
});

/** One refusal of a size or a move in Execute: the place of the two buttons before it, the step that the desk refuses, and what stays. */
type Refusal = {
  what: string;
  /** Moves before the refused step: the cue stack and the free cell on Page 1. */
  moves: Array<[name: string, column: number, row: number]>;
  /** The size of the button of Cue stack 1 before the refused step, in columns and rows. */
  size: [columns: number, rows: number];
  /** The refused step: a size of the button of Cue stack 1, or a move of it to a free cell. */
  refused: { field: "Columns" | "Rows"; value: number } | { moveTo: [column: number, row: number] };
  reason: string;
  /** The button of each cue stack on its cell after the refusal. */
  placed: Array<[column: number, row: number, name: string]>;
  /** What a press at the centre of each cell hits after the refusal: the button of a cue stack, or no button for "". */
  covers: Array<[column: number, row: number, name: string]>;
};

const REFUSALS: Refusal[] = [
  {
    what: "2 columns cover the button of Cue stack 2 on its right",
    moves: [],
    size: [1, 1],
    refused: { field: "Columns", value: 2 },
    reason: COVERS,
    placed: [[1, 1, "Cue stack 1"], [2, 1, "Cue stack 2"]],
    covers: [[1, 1, "Cue stack 1"], [2, 1, "Cue stack 2"], [1, 2, ""]],
  },
  {
    what: "2 rows cover the button of Cue stack 2 below it",
    moves: [["Cue stack 2", 1, 2]],
    size: [1, 1],
    refused: { field: "Rows", value: 2 },
    reason: COVERS,
    placed: [[1, 1, "Cue stack 1"], [1, 2, "Cue stack 2"]],
    covers: [[1, 1, "Cue stack 1"], [1, 2, "Cue stack 2"], [2, 1, ""]],
  },
  {
    what: "a move of a button of 2 columns and 2 rows covers the button of Cue stack 2",
    moves: [["Cue stack 2", 5, 5]],
    size: [2, 2],
    refused: { moveTo: [4, 4] },
    reason: COVERS,
    placed: [[1, 1, "Cue stack 1"], [5, 5, "Cue stack 2"]],
    covers: [[1, 1, "Cue stack 1"], [2, 2, "Cue stack 1"], [4, 4, ""], [5, 4, ""], [4, 5, ""], [5, 5, "Cue stack 2"]],
  },
  {
    what: "2 columns on column 8 go past the edge of the page",
    moves: [["Cue stack 1", 8, 1]],
    size: [1, 1],
    refused: { field: "Columns", value: 2 },
    reason: PAST_EDGE,
    placed: [[8, 1, "Cue stack 1"], [2, 1, "Cue stack 2"]],
    covers: [[8, 1, "Cue stack 1"], [7, 1, ""], [8, 2, ""]],
  },
];

// EXEC-LAYOUT (Q32, A 33): the desk refuses a size or a move that covers another control or goes past the edge of the page.
// The operator records Cue stack 1 (the UV wash at full) on column 1, row 1 and Cue stack 2 (the Mover at 50%) on column 2, row 1, and moves and sizes them.
// After the refusal each button keeps its cell and its size, and a press on each button sends the values of its cue.
for (const refusal of REFUSALS) {
  test(`the desk refuses a size or a move when ${refusal.what}, and each button keeps its cell and size`, { tag: ["@EXEC-LAYOUT"] }, async ({ page, engine: ENGINE }) => {
    const udp = createSocket("udp4");
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const to = `127.0.0.1:${udp.address().port}`;
    try {
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
      const debug = await debugOf(page, to);
      await expectOutput(ENGINE, debug, REST);

      // Record Cue stack 1 and Cue stack 2, and stop each.
      const execute = page.getByRole("region", { name: "Execute", exact: true });
      const grid = execute.getByRole("grid");
      await recordCue(page, ENGINE, debug, "UV wash", 100, UV_FULL);
      const first = execute.getByRole("button", { name: named("Cue stack 1") });
      await toggle(first, false);
      await recordCue(page, ENGINE, debug, "Mover", 50, MOVER_HALF);
      const second = execute.getByRole("button", { name: named("Cue stack 2") });
      await toggle(second, false);
      await expectCells(grid, [[1, 1, "Cue stack 1"], [2, 1, "Cue stack 2"]]);
      await expectOutput(ENGINE, debug, REST);

      // Move the buttons to their cells for this case.
      const move = execute.getByRole("button", { name: "Move", exact: true });
      for (const [name, column, row] of refusal.moves) {
        await toggle(move, true);
        await execute.getByRole("button", { name: named(name) }).click();
        await cellOf(grid, column, row).click();
        await expect(move).toHaveAttribute("aria-pressed", "false");
        await expect(cellOf(grid, column, row).getByRole("button", { name: named(name) })).toHaveCount(1);
      }

      // Open the options of Cue stack 1 and set the size of its button for this case. The desk accepts it.
      const options = execute.getByRole("button", { name: "Cue stack options", exact: true });
      const optionsOf = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
      const fields = { Columns: optionsOf.getByLabel("Columns", { exact: true }), Rows: optionsOf.getByLabel("Rows", { exact: true }) };
      const [columns, rows] = refusal.size;
      await toggle(options, true);
      await first.click();
      if (columns !== 1) await setField(fields.Columns, columns);
      if (rows !== 1) await setField(fields.Rows, rows);
      await expect(fields.Columns).toHaveValue(String(columns));
      await expect(fields.Rows).toHaveValue(String(rows));
      await expect(execute.getByRole("alert")).toHaveCount(0);

      // The refused step. The desk names the reason. The fields show the size that the button has, and Move ends.
      const refused = refusal.refused;
      if ("field" in refused) {
        await setField(fields[refused.field], refused.value);
        await expect(execute.getByRole("alert")).toHaveText(refusal.reason);
        await expect(fields.Columns).toHaveValue(String(columns));
        await expect(fields.Rows).toHaveValue(String(rows));
        await toggle(options, false);
      } else {
        await toggle(options, false);
        await toggle(move, true);
        await first.click();
        await cellOf(grid, ...refused.moveTo).click();
        await expect(execute.getByRole("alert")).toHaveText(refusal.reason);
        await expect(move).toHaveAttribute("aria-pressed", "false");
      }

      // Each button keeps its cell and its size. The refusal started no cue stack: the output is at rest.
      await expectCells(grid, refusal.placed);
      await expectCovers(grid, refusal.covers);
      await expectOutput(ENGINE, debug, REST);

      // Press each button: Cue stack 1 sends 255 at 1/27, and then Cue stack 2 adds 128 at 1/6 and 1/14. Press each again: the output is at rest.
      await toggle(first, true);
      await expectOutput(ENGINE, debug, UV_FULL);
      await toggle(second, true);
      await expectOutput(ENGINE, debug, UV_FULL_MOVER_HALF);
      await toggle(first, false);
      await toggle(second, false);
      await expectOutput(ENGINE, debug, REST);
    } finally {
      udp.close();
    }
  });
}

/** The refusal of a change of the layout while Lock is on (A 36). */
const LOCKED = "Execute is locked.";

/** The setting "Held press" of a button (A 42), and the choice "Playback" of a cue stack (A 44). */
type Held = "At once" | "Fade times";
type Playback = "Button" | "Fader";

/** One change of the layout that Lock refuses (Q23), and the layout after the same change when Lock is off. */
type Locked = {
  /** The control of the change: Move, Add page, the field Columns or Rows, Flash in the choice "Press", Fade times in the choice "Held press", or Fader in the choice "Playback" of Cue stack 1, or Remove and the button of Cue stack 1. */
  control: "Move" | "Add page" | "Columns" | "Rows" | "Press" | "Held press" | "Playback" | "Remove";
  /** The tabs of the pages and the page that shows after the change. */
  pages: string[];
  shows: string;
  /** The button of Cue stack 1 on its cell after the change, and what a press at the centre of each cell hits. */
  placed: Array<[column: number, row: number, name: string]>;
  covers: Array<[column: number, row: number, name: string]>;
  /** The settings "Press" and "Held press" and the choice "Playback" of Cue stack 1 after the change. */
  press: Press;
  held: Held;
  playback: Playback;
};

const LOCKS: Locked[] = [
  { control: "Move", pages: ["Page 1"], shows: "Page 1", placed: [[3, 2, "Cue stack 1"]], covers: [[3, 2, "Cue stack 1"], [1, 1, ""]], press: "Hybrid", held: "At once", playback: "Button" },
  { control: "Add page", pages: ["Page 1", "Page 2"], shows: "Page 2", placed: [[1, 1, "Cue stack 1"]], covers: [[1, 1, "Cue stack 1"], [2, 1, ""], [1, 2, ""]], press: "Hybrid", held: "At once", playback: "Button" },
  { control: "Columns", pages: ["Page 1"], shows: "Page 1", placed: [[1, 1, "Cue stack 1"]], covers: [[1, 1, "Cue stack 1"], [2, 1, "Cue stack 1"], [1, 2, ""]], press: "Hybrid", held: "At once", playback: "Button" },
  { control: "Rows", pages: ["Page 1"], shows: "Page 1", placed: [[1, 1, "Cue stack 1"]], covers: [[1, 1, "Cue stack 1"], [2, 1, ""], [1, 2, "Cue stack 1"]], press: "Hybrid", held: "At once", playback: "Button" },
  { control: "Press", pages: ["Page 1"], shows: "Page 1", placed: [[1, 1, "Cue stack 1"]], covers: [[1, 1, "Cue stack 1"], [2, 1, ""], [1, 2, ""]], press: "Flash", held: "At once", playback: "Button" },
  { control: "Held press", pages: ["Page 1"], shows: "Page 1", placed: [[1, 1, "Cue stack 1"]], covers: [[1, 1, "Cue stack 1"], [2, 1, ""], [1, 2, ""]], press: "Hybrid", held: "Fade times", playback: "Button" },
  { control: "Playback", pages: ["Page 1"], shows: "Page 1", placed: [], covers: [[2, 1, ""], [1, 2, ""]], press: "Hybrid", held: "At once", playback: "Fader" },
  { control: "Remove", pages: ["Page 1"], shows: "Page 1", placed: [], covers: [[1, 1, ""], [2, 1, ""], [1, 2, ""]], press: "Hybrid", held: "At once", playback: "Button" },
];

/** Checks the choice `name` in the options of a cue stack: each of `all`, and only `picked` is selected. */
async function expectChoice(options: Locator, name: string, all: string[], picked: string) {
  const choice = options.getByRole("radiogroup", { name, exact: true });
  await expect(choice.getByRole("radio")).toHaveCount(all.length);
  for (const each of all) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === picked));
}

/** Selects `picked` in the choice `name` in the options of a cue stack. */
async function choose(options: Locator, name: string, picked: string) {
  await options.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { name: picked, exact: true }).click();
}

/** Sets Press of a mapping, and waits until the desk has it: the settings show the picture of the engine, and the controller reads the same picture. The window sends only this setting (INTENT-ONLY). */
async function setPress(options: Locator, picked: string) {
  const [profile, control] = [expect.any(String), expect.any(String)];
  const change = { Press: picked === FROM_PROFILE ? null : picked };
  expect(await sentBy(options.page(), () => choose(options, "Press", picked)), `Press ${picked} is one setting`).toEqual([{ SetMapping: { profile, control, shift: expect.any(Boolean), change } }]);
  await expect(options.getByRole("radiogroup", { name: "Press", exact: true }).getByRole("radio", { name: picked, exact: true })).toBeChecked();
}

/** The fader of Cue stack 1 on column 1, row 1 starts at 0%. At 100% the output sends the UV wash at full, and at 0% the output is at rest (A 44). */
async function expectFader(grid: Locator, engine: string, debug: Locator) {
  const fader = cellOf(grid, 1, 1).getByRole("slider", { name: "Cue stack 1", exact: true });
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  for (const [key, percent, lit] of [["End", 100, UV_FULL], ["Home", 0, REST]] as const) {
    await fader.focus();
    await fader.press(key);
    await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
    await expectOutput(engine, debug, lit);
  }
}

type Changed = Extract<Reply, { Changed: unknown }>["Changed"];

/** The fields of `Changed` that hold a part of the show only when it changed since the last message, else null. */
const PARTS = ["patch", "groups", "group_masters", "palettes", "position_palettes", "cues", "buttons", "pages", "locked", "priorities", "fade_outs", "solo_groups", "chase_orders", "timings", "default_fade_out", "layouts"] as const;

/** Subscribes to the engine at `engine`, as the UI does. `changes` gets each `Changed` that comes after the first picture. */
async function subscribe(engine: string) {
  const socket = new WebSocket(`ws://${engine}/api`);
  await new Promise((opened, failed) => {
    socket.onopen = opened;
    socket.onerror = failed;
  });
  const changes = Object.assign([] as Changed[], { arrived: new EventEmitter() });
  const pictured = new Promise<void>((pictured) => {
    socket.onmessage = (event) => {
      const reply: Reply = JSON.parse(String(event.data));
      if (typeof reply === "object" && "Picture" in reply) pictured();
      if (typeof reply === "object" && "Changed" in reply) {
        changes.push(reply.Changed);
        changes.arrived.emit("change");
      }
    };
  });
  socket.send(JSON.stringify("Subscribe"));
  await pictured;
  return { changes, close: () => socket.close() };
}

/** The parts that the first `Changed` of `changes` from `from` on with `locked` at `on` sends: each field of `PARTS` that is not null, with its value. */
async function lockChange(changes: Changed[] & { arrived: EventEmitter }, from: number, on: boolean) {
  await afterEmitted(changes.arrived, "change", () => changes.slice(from).some((change) => change.locked === on)).toBe(true);
  const change = changes.slice(from).find((change) => change.locked === on)!;
  return Object.fromEntries(PARTS.flatMap((part) => (change[part] === null ? [] : [[part, change[part]]])));
}

/** The show file at `show`: the file on the disk and its text. Each save writes a new file and puts it in the place of the old file. */
const fileAt = (show: string) => ({ file: statSync(show).ino, text: readFileSync(show, "utf8") });

/** The presses on the button of Cue stack 1 (the UV wash at full) for each setting (Q27). */
const PRESSES_OF_FIRST: Record<Press, Presses> = {
  Hybrid: { name: "Cue stack 1", press: "Hybrid", lit: UV_FULL, tapStays: true, holdStays: false },
  Toggle: { name: "Cue stack 1", press: "Toggle", lit: UV_FULL, tapStays: true, holdStays: true },
  Flash: { name: "Cue stack 1", press: "Flash", lit: UV_FULL, tapStays: false, holdStays: false },
};

/** The movement shapes of an FX, by their names in the list Shape. */
const SHAPES = ["Circle", "Eight", "Line", "Line 2", "Diamond", "Square", "Square choppy", "Square true", "Leaf"];

// RIG-VARIETY: Execute offers a control only to a group that can take it. 1 light of the group that can take it is enough.
// Washes has the UV wash, with no colour and no pan. Strobes has the Strobe, with a colour and no pan. Movers has the Mover, and Mixed has the UV wash and the Mover.
test("the list Control in this cell offers the XY pad and the colour palettes only for a group with a light that can take them, and the list Shape of an FX offers the movement shapes only for a group with a light that turns", { tag: ["@CELL-XY-PAD", "@CELL-COLOUR-PALETTES", "@FX-MOVE", "@RIG-VARIETY"] }, async ({ page, engine, show }) => {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  for (const [name, fixtures] of Object.entries({ Washes: [3], Strobes: [5], Movers: [1], Mixed: [3, 1] })) expect(await send(engine, { SetGroup: { name, members: fixtures.map((fixture) => ({ Fixture: { fixture } })) } })).toBe("Accepted");
  await record(page, show, "UV wash", 100, 1);

  const free = cellOf(page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid"), 8, 8);
  await free.click();
  const list = cellControlsOf(page);
  await expect(list.getByRole("button", { name: /^XY pad of / })).toHaveText(["XY pad of Movers", "XY pad of Mixed"]);
  await expect(list.getByRole("button", { name: /^Colour palettes of / })).toHaveText(["Colour palettes of Strobes", "Colour palettes of Movers", "Colour palettes of Mixed"]);
  await free.click();
  await expect(list).toHaveCount(0);

  for (const [at, group] of ["Washes", "Mixed"].entries()) await addFxOf(engine, group, { stack: 1, cue: 1, at: at + 1 });
  await inOptions(page, 1, async (options) => {
    await options.getByRole("button", { name: /^FX\b/ }).click();
    const part = options.getByRole("region", { name: "FX of Cue 1", exact: true });
    for (const [at, shapes] of [[], SHAPES].entries()) {
      const shape = part.getByRole("group", { name: `FX ${at + 1}`, exact: true }).getByRole("combobox", { name: /^Shape\b/ });
      await shape.click();
      await expect(part.getByRole("option", { name: "Script", exact: true }), "the list is open").toHaveCount(1);
      await expect(part.getByRole("option", { name: new RegExp(`^(?:${SHAPES.join("|")})$`) }), `the shapes of FX ${at + 1}`).toHaveText(shapes);
      await shape.click();
      await expect(part.getByRole("option")).toHaveCount(0);
    }
  });
});

/** CELL-REMOVE: one control of each kind, by its name in the list "Control in this cell", and its cell. A part of the control that takes a press is at the centre of the cell. */
const CONTROLS: Array<{ name: string; at: [column: number, row: number] }> = [
  { name: "Tap tempo", at: [4, 4] },
  { name: "Group master of Front", at: [5, 4] },
  { name: "XY pad of Front", at: [6, 4] },
  { name: "Colour palettes of Front", at: [7, 4] },
  { name: "Speed of Cue stack 1", at: [8, 4] },
];

/** CELL-REMOVE: presses Remove, then the centre of `cell`, where its control is. The press only takes the control off: the page sends one command, and Remove is off again. */
async function removeControl(execute: Locator, cell: Locator) {
  const remove = execute.getByRole("button", { name: "Remove", exact: true });
  const commands = await sentBy(execute.page(), async () => {
    await toggle(remove, true);
    await pressInPlace(cell);
    await expect(remove).toHaveAttribute("aria-pressed", "false");
  });
  expect(commands.map(nameOf), "a press on a control while Remove is on only takes it off its cell").toEqual(["RemoveControl"]);
}

/** Does the change of `control` on Cue stack 1: presses Move or Add page, presses Remove and then the button of Cue stack 1, or opens the options of Cue stack 1 and sets 2 columns, 2 rows, Flash, Fade times or Fader. */
async function changeLayout(execute: Locator, control: Locked["control"]) {
  if (control === "Move" || control === "Add page") return execute.getByRole("button", { name: control, exact: true }).click();
  if (control === "Remove") {
    await toggle(execute.getByRole("button", { name: control, exact: true }), true);
    return execute.getByRole("button", { name: named("Cue stack 1") }).click();
  }
  await toggle(execute.getByRole("button", { name: "Cue stack options", exact: true }), true);
  await execute.getByRole("button", { name: named("Cue stack 1") }).click();
  const optionsOf = execute.page().getByRole("region", { name: "Options of Cue stack 1", exact: true });
  if (control === "Press") await pressOf(optionsOf, "Flash");
  else if (control === "Held press") await choose(optionsOf, control, "Fade times");
  else if (control === "Playback") await choose(optionsOf, control, "Fader");
  else await setField(optionsOf.getByLabel(control, { exact: true }), 2);
}

// EXEC-BUTTON-MODES (Q23, Q27): the desk is always live, and one Lock control protects the layout of Execute (Q23).
// While Lock is on, the desk refuses each move, page, size and press setting change, but a press on a button still plays its cue stack.
// The operator records Cue stack 1 (the UV wash at full) on column 1, row 1, presses Lock and tries the change of the row: the desk refuses it.
// Then the operator presses Lock again and does the same change: the desk accepts it.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 36) Execute has the toggle button "Lock", as the lock of the Execute window in MagicQ. While Lock is on, the desk refuses each change
// of the layout with "Execute is locked.": a press on Move or Add page, a change of Columns or Rows, and a change of the setting "Press".
// After the refusal Move is not on, and the button keeps its page, cell, size and setting. A press on a button, on a tab of a page
// and on "Cue stack options" still works. Press Lock again to end the lock.
// LOCK-LIVE (FR9.1): Lock is live state, as the lock of the Execute window in MagicQ: the show file does not keep it.
// A press on Lock in the bar does not write the show file, and the engine sends only "locked" for it.
// While Lock is on, the desk refuses each of the 6 changes of the layout: also the setting "Held press" and the choice "Playback".
// A move that the operator started before Lock gets the refusal too. Cue stack 1 plays on with the same output while the operator presses Lock.
// LOCK-REMOVE (owner, 2026-12-22; product audit): Lock also refuses Remove. The operator presses Remove, then the button of Cue stack 1: the desk refuses it with the same text, the button stays, and its presses give the same output as before.
// The engine refuses the command of another client too. With Lock off, the same presses remove Cue stack 1.
for (const locked of LOCKS) {
  test(`Lock refuses a change with ${locked.control}, and a press on a button still plays its cue stack`, { tag: ["@EXEC-BUTTON-MODES", "@DESK-BAR", "@LONG-PRESS-VIRTUAL", "@LOCK-LIVE", "@BUTTON-GESTURE", "@TOOL-EDGE", "@EXECUTE-LOOK", "@EXECUTE-FILL", ...(locked.control === "Remove" ? ["@LOCK-REMOVE", "@STACK-EDIT", "@CUE-REMOVE"] : [])] }, async ({ page, engine: ENGINE, show, clock }) => {
    const udp = createSocket("udp4");
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    const to = `127.0.0.1:${udp.address().port}`;
    const changed = await subscribe(ENGINE);
    try {
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
      const debug = await debugOf(page, to);
      await expectOutput(ENGINE, debug, REST);

      // Record Cue stack 1. It plays: the UV wash is at full.
      const execute = page.getByRole("region", { name: "Execute", exact: true });
      const grid = execute.getByRole("grid");
      const pages = execute.getByRole("tablist", { name: "Page", exact: true });
      const options = execute.getByRole("button", { name: "Cue stack options", exact: true });
      const optionsOf = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
      const move = execute.getByRole("button", { name: "Move", exact: true });
      await recordCue(page, ENGINE, debug, "UV wash", 100, UV_FULL);
      const first = execute.getByRole("button", { name: named("Cue stack 1") });
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await expectOutput(ENGINE, debug, UV_FULL);

      // The engine saves the show now. Then the show file holds each change before, and the test keeps the file and its text.
      expect(await request(ENGINE, "RetrySave")).toBe("Accepted");
      const saved = fileAt(show);

      // Start a move before Lock: press Move, then the button of Cue stack 1. Its cell is selected, and Cue stack 1 plays on.
      await toggle(move, true);
      await first.click();
      await expect(cellOf(grid, 1, 1)).toHaveAttribute("aria-selected", "true");
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await expectDeskEdge(page, "paper", "while Move is on");

      // Press Lock. The engine sends only "locked" for it. No refusal shows, and Cue stack 1 plays on with the same output.
      // The test reads the output at the engine here: a press on a layout button for the debug mode in the UI can end the move.
      const lock = toolsOf(page).getByRole("button", { name: "Lock", exact: true });
      expect(await lock.count(), "Lock is in the line under the bar").toBe(1);
      const beforeLock = changed.changes.length;
      await toggle(lock, true);
      expect(await lockChange(changed.changes, beforeLock, true)).toEqual({ locked: true });
      await expect(execute.getByRole("alert")).toHaveCount(0);
      await afterEngine(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: UV_FULL });

      // Press the free cell on column 3, row 2 to end the move. The desk refuses it, because Lock is on. Move is not on, and the button keeps its cell.
      await cellOf(grid, 3, 2).click();
      await expect(execute.getByRole("alert")).toHaveText(LOCKED);
      await expect(move).toHaveAttribute("aria-pressed", "false");
      await expectDeskEdge(page, "none", "after the refusal ends Move while Lock is on");
      await expectCells(grid, [[1, 1, "Cue stack 1"]]);
      await expectOutput(ENGINE, debug, UV_FULL);

      // Press the button of Cue stack 1: it stops, and the output is at rest. The press works, so the refusal goes.
      await toggle(first, false);
      await expectOutput(ENGINE, debug, REST);
      await expect(execute.getByRole("alert")).toHaveCount(0);

      // Do the change of the row while Lock is on. The desk refuses it and names the reason. Move is not on.
      await changeLayout(execute, locked.control);
      await expect(execute.getByRole("alert")).toHaveText(LOCKED);
      await expect(move).toHaveAttribute("aria-pressed", "false");
      // TOOL-EDGE (A 108): a refused Move or Add page turns no tool on, and Remove ends with its press, so the edge has no colour. The other changes open Cue stack options, a tool that Lock does not refuse: the edge is paper.
      await expectDeskEdge(page, ["Move", "Add page", "Remove"].includes(locked.control) ? "none" : "paper", `after ${locked.control} while Lock is on`);

      // LOCK-REMOVE: the engine refuses the removal of Cue stack 1, and of its cue, from another client too.
      if (locked.control === "Remove") {
        const { stack: look } = (await query(ENGINE)).cues.find(({ name }) => name === "Cue stack 1")!;
        expect(await send(ENGINE, { RemoveStack: { stack: look } }), "the engine refuses the removal from another client while Lock is on").toEqual({ Refused: { reason: "Locked" } });
        expect(await send(ENGINE, { RemoveCue: { stack: look, cue: 1 } }), "the engine refuses the removal of a cue from another client while Lock is on").toEqual({ Refused: { reason: "Locked" } });
      }

      // In the options the fields show 1 column and 1 row, the button keeps Hybrid and At once, and Cue stack 1 keeps its button. Close the options.
      if (await options.getAttribute("aria-pressed") === "true") {
        await expect(optionsOf.getByLabel("Columns", { exact: true })).toHaveValue("1");
        await expect(optionsOf.getByLabel("Rows", { exact: true })).toHaveValue("1");
        await expectPress(optionsOf, "Hybrid");
        await expectChoice(optionsOf, "Held press", ["At once", "Fade times"], "At once");
        await expectChoice(optionsOf, "Playback", ["Button", "Fader"], "Button");
        await toggle(options, false);
      }

      // The button keeps its page, cell and size. The refusal started no cue stack: the output is at rest.
      await expectPages(pages, ["Page 1"], "Page 1");
      await expectCells(grid, [[1, 1, "Cue stack 1"]]);
      await expectCovers(grid, [[1, 1, "Cue stack 1"], [2, 1, ""], [1, 2, ""]]);
      await expectOutput(ENGINE, debug, REST);

      // A press on a free cell while Lock is on: the engine refuses each control of the list "Control in this cell", so the list does not show, and each cell keeps its place under the finger.
      const cells = await cellBoxes(grid);
      await pressInPlace(cellOf(grid, 2, 8));
      expect(await cellControlsOf(page).count(), "a press on a free cell shows no list while Lock is on").toBe(0);
      expect(await cellBoxes(grid), "a press on a free cell moves no cell while Lock is on").toEqual(cells);

      // While Lock is on, presses on the button still play Cue stack 1 as Hybrid: a tap starts and stops it, and a long press plays it only while held.
      await expect(lock).toHaveAttribute("aria-pressed", "true");
      await expectPresses(execute, clock, ENGINE, debug, PRESSES_OF_FIRST.Hybrid);

      // Press Lock again. The engine sends only "locked" for it.
      const beforeUnlock = changed.changes.length;
      await toggle(lock, false);
      expect(await lockChange(changed.changes, beforeUnlock, false)).toEqual({ locked: false });

      // The presses on Lock and the refused changes did not write the show file: it is the same file with the same text.
      expect(fileAt(show)).toEqual(saved);

      // Do the same change. The desk accepts it, so no refusal shows. A move ends with a press on column 3, row 2.
      await changeLayout(execute, locked.control);
      if (locked.control === "Move") {
        await expect(move).toHaveAttribute("aria-pressed", "true");
        await first.click();
        await cellOf(grid, 3, 2).click();
        await expect(move).toHaveAttribute("aria-pressed", "false");
      }
      await expect(execute.getByRole("alert")).toHaveCount(0);
      if (await options.getAttribute("aria-pressed") === "true") {
        await expectPress(optionsOf, locked.press);
        await expectChoice(optionsOf, "Held press", ["At once", "Fade times"], locked.held);
        await expectChoice(optionsOf, "Playback", ["Button", "Fader"], locked.playback);
        await toggle(options, false);
      }

      // The layout has the change. On Page 1 each press on the button gives the output of its setting, and at the end the output is at rest.
      // With Fader, the fader of Cue stack 1 is in the cell of its button and plays it. After Remove, Cue stack 1 is not in the show: no button, no cue stack in Running, and the output is at rest.
      await expectPages(pages, locked.pages, locked.shows);
      await showPage(pages, "Page 1");
      await expectCells(grid, locked.placed);
      await expectCovers(grid, locked.covers);
      if (locked.playback === "Fader") await expectFader(grid, ENGINE, debug);
      else if (locked.control === "Remove") {
        await expect(page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem")).toHaveCount(0);
        expect((await query(ENGINE)).cues, "the show has no cue stack").toEqual([]);
        await expectOutput(ENGINE, debug, REST);
      } else await expectPresses(execute, clock, ENGINE, debug, PRESSES_OF_FIRST[locked.press]);
    } finally {
      changed.close();
      udp.close();
    }
  });
}

// CELL-REMOVE and CELL-SPEED (Q33; owner, 2026-12-22; product audit): the operator puts one control of each kind in a cell while Cue stack 1 (the UV wash at full) plays. Lock refuses Remove for a control, also from another client.
// With Lock off, the operator presses Remove and then a control: the control goes, the press does nothing else, and the output stays. The group master goes off its cell only: it stays in Masters, at 50%.
// Then Cue stack 1 moves to the cell where Tap was, and a press there gives its DMX values. The speed of a cue stack goes off its cell when the cue stack goes, and the desk opens the show file.
test("put Tap, a group master, an XY pad, colour palettes and the speed of a cue stack in cells of Execute, and take each of them off its cell with Remove while the cue stack plays: Lock refuses it, the press does nothing else at the output, and the free cell takes the cue stack and plays it at the DMX output", { tag: ["@STACK-EDIT", "@CELL-REMOVE", "@CELL-SPEED"] }, async ({ page, engine, show, network, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const members = [{ Fixture: { fixture: 1 } }, { Fixture: { fixture: 3 } }];
  for (const command of [
    { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } },
    // The group Front: the Mover and the UV wash.
    { SetGroup: { name: "Front", members } },
    { AddGroupMaster: { group: "Front" } },
    { SetColourPalette: { name: "Warm", red: 65535, green: 32768, blue: 0 } },
  ] satisfies Command[]) expect(await send(engine, command)).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const grid = execute.getByRole("grid");
  const first = execute.getByRole("button", { name: named("Cue stack 1") });
  await expect(first).toHaveAttribute("aria-pressed", "true");

  // Put one control of each kind in a cell. The output does not change.
  for (const { name, at } of CONTROLS) await putControl(page, ...at, name);
  await expectOutput(engine, debug, UV_FULL);

  // Press Lock. The desk refuses Remove for Tap, and the engine refuses it from another client. Each control stays on its cell.
  const [tap, master] = CONTROLS;
  const { controls } = await query(engine);
  const lock = toolsOf(page).getByRole("button", { name: "Lock", exact: true });
  await toggle(lock, true);
  await removeControl(execute, cellOf(grid, ...tap.at));
  await expect(execute.getByRole("alert")).toHaveText(LOCKED);
  await expect(cellOf(grid, ...tap.at).getByRole("button", { name: "Tap", exact: true })).toHaveCount(1);
  expect(await send(engine, { RemoveControl: { page: controls[0].page, cell: controls[0].cell } }), "the engine refuses the removal from another client while Lock is on").toEqual({ Refused: { reason: "Locked" } });
  expect((await query(engine)).controls, "Lock keeps each control on its cell").toEqual(controls);
  await toggle(lock, false);

  // The group master of Front in its cell goes to 50%. Take each control off its cell: the cell is free, and the output stays the same.
  await faderTo(cellOf(grid, ...master.at).getByRole("slider"), 50);
  await expectOutput(engine, debug, UV_HALF);
  for (const { name, at } of CONTROLS) {
    await removeControl(execute, cellOf(grid, ...at));
    await expect(execute.getByRole("alert")).toHaveCount(0);
    await expect(cellOf(grid, ...at).locator("> *"), `the cell of ${name} is free`).toHaveCount(0);
    await expectOutput(engine, debug, UV_HALF);
  }
  expect((await query(engine)).controls, "no control has a cell").toEqual([]);

  // The free cell takes Cue stack 1. Press it there: the output is at rest, and after the next press it has the values of the cue.
  const move = execute.getByRole("button", { name: "Move", exact: true });
  await toggle(move, true);
  await first.click();
  await cellOf(grid, ...tap.at).click();
  await expect(move).toHaveAttribute("aria-pressed", "false");
  await expectCells(grid, [[...tap.at, "Cue stack 1"]]);
  for (const [on, lit] of [[false, REST], [true, UV_HALF]] as const) {
    await pressAt(grid, ...tap.at);
    await expect(first).toHaveAttribute("aria-pressed", String(on));
    await expectOutput(engine, debug, lit);
  }

  // Put the speed of Cue stack 1 in a cell again, and take Cue stack 1 out of the show: its speed goes with it, and the output is at rest. The desk opens the show file: it has the group and no control.
  await putControl(page, ...master.at, "Speed of Cue stack 1");
  await changeLayout(execute, "Remove");
  await expectCells(grid, []);
  await expect(cellOf(grid, ...master.at).locator("> *")).toHaveCount(0);
  await expectOutput(engine, debug, REST);
  expect(await request(engine, "RetrySave")).toBe("Accepted");
  const copy = testInfo.outputPath("no-controls.bossylights");
  copyFileSync(show, copy);
  const opened = await query((await reopen(copy)).engine);
  expect({ controls: opened.controls, groups: opened.groups.map(({ name }) => name) }).toEqual({ controls: [], groups: ["Front"] });
});

/** The setting "Start" of a button (M10): when its cue stack starts after a press. */
type Start = "Now" | "Beat" | "Bar";
const STARTS: Start[] = ["Now", "Beat", "Bar"];
/** The beats from one moment that a Start waits for to the next: each beat for Beat, each 4th beat for Bar. A press for Now also comes between beats. */
const BEATS_BETWEEN: Record<Start, number> = { Now: 1, Beat: 1, Bar: 4 };
/** The output sends 60 frames a second, one frame each 1000 / 60 ms of engine time. */
const FRAME_MS = 1000 / 60;
/** The time between the 2 taps of the operator: 25 frames, which is 144 beats a minute. */
const TAP_GAP_MS = 400;

/** The desk of a Start check: the page, its engine and engine time, the debug mode of its output in the UI, and the frames that the output sent. */
type StartDesk = { page: Page; engine: string; clock: Clock; debug: Locator; output: () => Frame[] };

/** The beat grid of the clock: at the engine time `t` it is at `beat` beats, and it goes on at `bpm` beats a minute. */
type Grid = { t: number; beat: number; bpm: number };

/** The choice "Tempo source" beside "Tempo" in Execute (M29). Number is the first value. */
type Source = "Number" | "Audio" | "VirtualDJ";
const SOURCES: Source[] = ["Number", "Audio", "VirtualDJ"];

/** Runs `act`, a press in the UI, and gives the commands that the page sent. It waits until the engine has run the frame of each command: in virtual time each command runs 1 engine frame. */
async function operated(desk: StartDesk, act: () => Promise<void>) {
  const frames = (await query(desk.engine)).state.frame;
  const commands = await sentBy(desk.page, act);
  await afterEngine(async () => (await query(desk.engine)).state.frame).toBeGreaterThanOrEqual(frames + commands.length);
  return commands;
}

/** Checks that Execute has the choice "Tempo source". A choice that is not there fails the test at once. */
async function hasSourceChoice(execute: Locator) {
  expect(await tempoControlsOf(execute.page()).getByRole("radiogroup", { name: "Tempo source", exact: true }).count(), "Execute has the choice Tempo source").toBe(1);
}

/** Checks the choice "Tempo source" in Execute: Number, Audio and VirtualDJ, and only `source` is selected. */
async function expectSource(execute: Locator, source: Source) {
  await hasSourceChoice(execute);
  await expectChoice(tempoControlsOf(execute.page()), "Tempo source", SOURCES, source);
}

/** The operator presses `source` in the choice "Tempo source". The choice shows it. */
async function selectSource(desk: StartDesk, execute: Locator, source: Source) {
  await hasSourceChoice(execute);
  await operated(desk, () => choose(tempoControlsOf(execute.page()), "Tempo source", source));
  await expectSource(execute, source);
}

/** START-AUDIO-SWITCH: the switch "Start on audio beats" beside the Tempo source in Execute. It is a button that is pressed while the switch is on, and it is off at first. */
const startOnAudio = (execute: Locator) => tempoControlsOf(execute.page()).getByRole("button", { name: "Start on audio beats", exact: true });

/** Checks that Execute has the switch Start on audio beats, and that it is on or off. */
async function expectStartOnAudio(execute: Locator, on: boolean) {
  expect(await startOnAudio(execute).count(), "Execute has the switch Start on audio beats").toBe(1);
  await expect(startOnAudio(execute)).toHaveAttribute("aria-pressed", String(on));
}

/** START-AUDIO-SWITCH: the operator turns the switch on. With it off, a button with Start Beat or Bar starts at once while the Tempo source is Audio, and these tests press such buttons. */
async function turnOnStartOnAudio(desk: StartDesk, execute: Locator) {
  await expectStartOnAudio(execute, false);
  await operated(desk, () => startOnAudio(execute).click());
  await expectStartOnAudio(execute, true);
}

/** The operator presses Tap twice, with 400 ms of engine time between the frame of the first and the second press. The taps are 25 frames apart: 416.67 ms, which is 144 beats a minute. */
async function tapTwice(desk: StartDesk, tap: Locator) {
  expect(await operated(desk, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
  await desk.clock.advance(TAP_GAP_MS);
  expect(await operated(desk, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
}

/** Moves the engine time on to a quarter beat after a beat of `grid`: no tap of the test comes on a beat of the grid. */
async function toQuarterBeat(clock: Clock, grid: Grid) {
  const beats = grid.beat + (((await clock.now()) - grid.t) * grid.bpm) / 60_000;
  await clock.advance(Math.ceil(((Math.floor(beats) + 1.25 - beats) * 60_000) / grid.bpm));
}

/** The first engine time at or after `after` at which `grid` is `part` of a beat after a beat, for example 0.4. */
function offBeat(grid: Grid, after: number, part: number) {
  const beats = grid.beat + ((after - grid.t) * grid.bpm) / 60_000;
  return grid.t + ((Math.ceil(beats - part) + part - grid.beat) * 60_000) / grid.bpm;
}

/**
 * A beat that a tempo source sends to the clock: the source, the engine time of the beat in ms (it can have a fraction and be below 0), and the tempo of the source in beats a minute, or null.
 * A beat of VirtualDJ also has its place `pos` in the song, and `change` on the first beat after a change of track or of tempo (VDJ-BEATS).
 */
type SourceBeat = { source: Exclude<Source, "Number">; time: number; bpm: number | null; pos?: number; change?: boolean };

/** The tempo of the song that VirtualDJ sends as a command of its own, with no beat: the engine time in ms and the tempo in beats a minute (VDJ-BEATS). */
type SongTempo = { source: "VirtualDJ"; time: number; tempo: number };

/**
 * Gives `beats` to the engine as their source sends them: `POST /test/beats` with the beats as JSON, a debug route of virtual time. A beat can also be a tempo of the song from VirtualDJ.
 * The route runs no engine frame: the frame count and the clock stay. Before each wake, of an advance or of a command, the engine gives the clock each beat up to the time of the wake.
 */
async function giveBeats(desk: StartDesk, beats: (SourceBeat | SongTempo)[]) {
  const before = (await query(desk.engine)).state;
  const reply = await fetch(`http://${desk.engine}/test/beats`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(beats) });
  const answer = await reply.text();
  expect(reply.status, `the debug route takes the beats ${JSON.stringify(beats)}: ${answer}`).toBe(200);
  const after = (await query(desk.engine)).state;
  expect(after.frame, "the route runs no engine frame").toBe(before.frame);
  expect(after.clock, "the clock applies a beat at a wake, and not before").toEqual(before.clock);
}

/** The grid of the engine and the engine time `t`. After a press the last frame is at `t`. After an advance it can be up to 1 frame before `t`. */
type Beats = { t: number; beat: number; bpm: number };

async function beatsNow(desk: StartDesk): Promise<Beats> {
  const t = await desk.clock.now();
  const { beat, bpm } = (await query(desk.engine)).state.clock;
  return { t, beat, bpm };
}

/** The operator presses Tap. While the source is Audio the clock drops the tap, but the command runs 1 engine frame: a wake of a client. It gives the grid at the time of that frame. */
async function tapped(desk: StartDesk, tap: Locator): Promise<Beats> {
  expect(await operated(desk, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
  return beatsNow(desk);
}

/**
 * Checks the grid `now` after the wake that applied a beat of the source, and gives the grid that has a beat at the engine time `time`:
 * the grid has a beat at `time`, and the tempo is `bpm` beats a minute, 60 if not given. `lag` is the engine time from the last frame to `now.t`: 0 after a press, 1 frame after an advance.
 */
function expectGridAt(now: Beats, time: number, lag: number, bpm = 60): Grid {
  expect(now.bpm, `the tempo stays ${bpm} beats a minute`).toBeCloseTo(bpm, 6);
  const beat = now.beat - ((now.t - time) * bpm) / 60_000;
  expect(Math.abs(beat - Math.round(beat)), `the grid has a beat at ${time} ms`).toBeLessThanOrEqual((lag * bpm) / 60_000 + 1e-5);
  return { t: time, beat: Math.round(beat), bpm };
}

/** The grid of `now` at the engine time `time`, in beats. */
const gridAt = (now: Beats, time: number) => now.beat - ((now.t - time) * now.bpm) / 60_000;

/** The engine time from `time` to the nearest beat of the grid of `now`, in ms: above 0 when the beat of the grid comes later. */
function lagOf(now: Beats, time: number) {
  const beat = gridAt(now, time);
  return ((Math.round(beat) - beat) * 60_000) / now.bpm;
}

/** Moves the engine time on to `time`. It does nothing when the engine time is later. */
async function toTime(clock: Clock, time: number) {
  const now = await clock.now();
  if (time > now) await clock.advance(Math.ceil(time - now));
}

/** AUDIO-LOCK: a song at 126 beats a minute. Audio sends each kick of it with the tempo number 128.5, which is wrong by 2 %. */
const SONG_BPM = 126;
const SONG_NUMBER = 128.5;

/** A beat of the grid in 35 ms of a beat of the song is locked to it, as the spike clock measures it. */
const LOCKED_MS = 35;

/** The engine time of the beat `n` of the song that starts at `first`. A beat between two beats has a fraction, for example 15.5. */
const songBeat = (first: number, n: number) => first + (n * 60_000) / SONG_BPM;

/**
 * The engine time of the kick that Audio sends for the beat `n` of the song from `first`. The analysis finds a kick in blocks of 1/60 s, and the first kick ends a block.
 * So each kick comes at the end of its block, 0 to 1/60 s after its beat, as the kicks of music come at different times on the beat.
 */
const songKick = (first: number, n: number) => first + Math.ceil((n * 3600) / SONG_BPM - 1e-9) * (1000 / 60);

/** The kicks of the song from `first`: one on each beat from 0 to `last`, and one half a beat after each beat of `between`. */
function songKicks(first: number, last: number, between: number[]): SourceBeat[] {
  const beats = Array.from({ length: last + 1 }, (_, n) => (between.includes(n) ? [n, n + 0.5] : [n])).flat();
  return beats.map((n) => ({ source: "Audio", time: songKick(first, n), bpm: SONG_NUMBER }));
}

/**
 * The operator taps `button`, which has Start Beat, a quarter beat after the beat of the song at `beat`, while the output sends `from` and Audio sends the kicks of the song.
 * The cue stack starts at the DMX output on the next beat of the song: 40 ms before it the output still sends `from`. The first frame that is not `from` sends `to` in all channels,
 * in 35 ms of the beat of the song, or in the frame after.
 */
async function expectStartOnSong(desk: StartDesk, button: Locator, beat: number, from: Lit, to: Lit) {
  const period = 60_000 / SONG_BPM;
  const next = beat + period;
  await toTime(desk.clock, beat + period / 4);
  expect((await litAt(desk.engine)).lit, "the output before the press").toEqual(from);
  const first = desk.output().length;
  await operated(desk, () => button.click());
  await toTime(desk.clock, next - 40);
  expect((await litAt(desk.engine)).lit, "the output 40 ms before the next beat of the song").toEqual(from);
  await toTime(desk.clock, next + 60);
  expect((await litAt(desk.engine)).lit, "the output after the next beat of the song").toEqual(to);
  const rows = desk.output().slice(first).map((frame) => ({ t: timeOf(frame), lit: litOf(frame.channels) }));
  const at = rows.findIndex((row) => !isDeepStrictEqual(row.lit, from));
  expect(at, "the output waited for the next beat of the song").toBeGreaterThan(0);
  expect(rows.slice(at).every((row) => isDeepStrictEqual(row.lit, to)), `the first frame that is not ${JSON.stringify(from)} and each frame after it send ${JSON.stringify(to)}`).toBe(true);
  expect(rows[at].t - next, "the first frame of the cue stack is not more than 35 ms before the beat of the song").toBeGreaterThanOrEqual(-LOCKED_MS);
  expect(rows[at].t - next, "the first frame of the cue stack is in 35 ms after the beat of the song, or in the frame after").toBeLessThan(LOCKED_MS + FRAME_MS);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expectLit(desk.debug, to);
}

/** The engine time of the next beat of the grid of `now`, after the time `now.t`. */
const nextBeat = (now: Beats) => now.t + ((Math.floor(now.beat) + 1 - now.beat) * 60_000) / now.bpm;

/**
 * VDJ-BEATS: the output sends `from` from its frame `first` on, until a cue stack starts in the first frame at or after an engine time from `earliest` to `latest`. 40 ms before `earliest` the output
 * still sends `from`, and 60 ms after `latest` it sends `to`. The first frame that is not `from` sends `to` in all channels, and each frame after it too. This frame is not before `earliest`,
 * and it is not later than the first frame at or after `latest`. It gives the count of the frames of the output until now, for the next check.
 */
async function expectStartIn(desk: StartDesk, first: number, earliest: number, latest: number, from: Lit, to: Lit) {
  await toTime(desk.clock, earliest - 40);
  expect((await litAt(desk.engine)).lit, "the output 40 ms before the beat").toEqual(from);
  await toTime(desk.clock, latest + 60);
  expect((await litAt(desk.engine)).lit, "the output after the beat").toEqual(to);
  const rows = desk.output().slice(first).map((frame) => ({ t: timeOf(frame), lit: litOf(frame.channels) }));
  const at = rows.findIndex((row) => !isDeepStrictEqual(row.lit, from));
  expect(at, "the output waited for the beat").toBeGreaterThan(0);
  expect(rows.slice(at).every((row) => isDeepStrictEqual(row.lit, to)), `the first frame that is not ${JSON.stringify(from)} and each frame after it send ${JSON.stringify(to)}`).toBe(true);
  expect(rows[at].t, "the first frame of the cue stack is not before the beat").toBeGreaterThanOrEqual(earliest - 0.01);
  expect(rows[at].t - latest, "the first frame of the cue stack is on the beat, or in the frame after").toBeLessThan(FRAME_MS + 0.01);
  return desk.output().length;
}

/**
 * VDJ-BEATS: the 2 changes in the recording of VirtualDJ. `line` is the line of the beat with `change`, and `pos` is its place in the song. `songLine` is the line of the tempo of the song
 * before it. `bpm` is the tempo of the beats after the change, and `bar` is the pos of the next first beat of a bar: the next multiple of 4.
 * `atOnce`: the next beat of the grid before the change comes more than 1 frame after the beat with `change`, so the DMX frame in which a cue stack starts on the beat shows that the grid moved at once.
 * At the change of track the next beat of the grid before it comes a few ms before the beat with `change`, and the cue stack can start on it.
 */
type VdjChange = { what: string; line: number; pos: number; songLine: number; bpm: number; bar: number; atOnce: boolean };

const VDJ_CHANGES: VdjChange[] = [
  { what: "the change of track", line: 165, pos: 1, songLine: 163, bpm: 126, bar: 4, atOnce: false },
  { what: "the change of tempo", line: 324, pos: 54, songLine: 322, bpm: 135.84, bar: 56, atOnce: true },
];

/** The first beat of a cue stack: its engine time, and the count of beats since the engine started (the elapsed count) at that time. */
type Started = { t: number; count: number };

/**
 * The first beat of the cue stack that runs now. `grid` is the grid at the press on its button with Start Beat, as `expectStartAt` gives it: the cue stack started on the next beat of it.
 * The picture gives the elapsed count at the first beat as the start of the play.
 */
async function startedOn(desk: StartDesk, grid: Grid): Promise<Started> {
  const running = (await query(desk.engine)).state.plays.filter((play) => !play.waits);
  expect(running.length, "one cue stack runs").toBe(1);
  return { t: grid.t + ((Math.ceil(grid.beat) - grid.beat) * 60_000) / grid.bpm, count: running[0].start };
}

/** Checks that the elapsed count went on from the first beat `from` to the first beat `to` at 60 beats a minute: it does not jump on and it does not go back. */
function expectCountOn(from: Started, to: Started) {
  expect(Math.abs(to.count - from.count - ((to.t - from.t) * 60) / 60_000), "the count of beats since the engine started goes on at the tempo, also when a beat moves the grid").toBeLessThanOrEqual(1e-5);
}

/** The operator saves the show as the file `file` with "Save as…" in Show file. */
async function saveAs(page: Page, file: string) {
  await useLayout(page, "Outputs");
  const showFile = page.getByRole("region", { name: "Show file", exact: true });
  await showFile.getByRole("button", { name: "Save as…", exact: true }).click();
  await showFile.getByRole("textbox", { name: "New file on the engine", exact: true }).fill(file);
  await showFile.getByRole("button", { name: "Save here", exact: true }).click();
  await expect(showFile.getByRole("textbox", { name: "New file on the engine", exact: true })).toHaveCount(0);
  await expect(showFile.getByRole("alert")).toHaveCount(0);
  await expect(showFile.getByRole("status")).toHaveText("Autosave on");
}

/** Checks that the options of a cue stack have the choice "Start". A choice that is not there fails the test at once. */
async function hasStartChoice(options: Locator) {
  expect(await options.getByRole("radiogroup", { name: "Start", exact: true }).count(), "the options of the cue stack have the choice Start").toBe(1);
}

/** Checks the choice "Start" in the options of a cue stack: Now, Beat and Bar, and only `start` is selected. */
async function expectStartChoice(options: Locator, start: Start) {
  await hasStartChoice(options);
  await expectChoice(options, "Start", STARTS, start);
}

/** Presses "Cue stack options", then the button of the cue stack `name`: its options show. The press on the button does not start the cue stack. */
async function optionsOfButton(execute: Locator, name: string) {
  await toggle(execute.getByRole("button", { name: "Cue stack options", exact: true }), true);
  await execute.getByRole("button", { name: named(name) }).click();
  const options = execute.page().getByRole("region", { name: `Options of ${name}`, exact: true });
  await expect(options).toBeVisible();
  return options;
}

/** Ends "Cue stack options". */
const closeOptions = (execute: Locator) => toggle(execute.getByRole("button", { name: "Cue stack options", exact: true }), false);

/** The item of the cue stack `name` in the list Running. Its mark is before the name (WAIT-LOOK). */
const runningItem = (page: Page, name: string) => page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem").filter({ hasText: name });

/** The buttons on the grid of Execute. */
const gridButtons = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button");

/** The ground of each button on the grid of Execute. */
const groundsOf = async (page: Page) => (await coloursOf(gridButtons(page))).map(({ ground }) => ground);

/** The mark of the cue stack in the item `item` of Running shows. */
const markShows = (item: Locator) => item.evaluate((node) => getComputedStyle(node, "::before").display !== "none");

/**
 * WAIT-LOOK: the cue stack `name` of `button` waits for its beat or its bar. Its button is pressed, and each button on the grid has the ground that it had before the press, `grounds`: the button is not filled, and no other button changed.
 * The mark in Running is not filled too, and the item says that the cue stack waits. The edges of the button and of the mark are paper in the first half of each beat (`bright`), and not in the second half.
 */
async function expectWaits(button: Locator, name: string, grounds: Rgba[], bright: boolean, where: string) {
  const page = button.page();
  const item = runningItem(page, name);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(item).toHaveCount(1);
  const isPaper = (colour: Rgba) => isDeepStrictEqual(colour, PAPER_FILL);
  expect(await markShows(item), `${where}: the mark of ${name} shows in Running`).toBe(true);
  await afterTransitions(
    page,
    async () => {
      const [[own], [mark]] = [await coloursOf(button), await coloursOf(item, "::before")];
      return { grounds: await groundsOf(page), edge: isPaper(own.edge), mark: { filled: isPaper(mark.ground), edge: isPaper(mark.edge) } };
    },
    `${where}: the button of ${name} is not filled, and its edge is ${bright ? "bright" : "dark"}`,
  ).toEqual({ grounds, edge: bright, mark: { filled: false, edge: bright } });
  expect(await item.getByText("Waits", { exact: true }).isVisible(), `${where}: Running shows that ${name} waits`).toBe(true);
}

/** WAIT-LOOK, STACK-COLOUR: the cue stack `name` of `button` runs. Its button and its mark in Running are filled with `colour`, and its item does not say that it waits. */
async function expectFilled(button: Locator, name: string, colour: Rgba, where: string) {
  const page = button.page();
  const item = runningItem(page, name);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(item).toHaveCount(1);
  await afterTransitions(
    page,
    async () => {
      const [[own], [mark]] = [await coloursOf(button), await coloursOf(item, "::before")];
      return { button: own.ground, mark: mark.ground };
    },
    `${where}: the button of ${name} and its mark in Running are filled`,
  ).toEqual({ button: colour, mark: colour });
  await expect(item).not.toContainText("Waits");
}

/** The operator presses `start` in the choice "Start" in the options of the cue stack `name`. The choice shows it. */
async function setStart(execute: Locator, name: string, start: Start) {
  const options = await optionsOfButton(execute, name);
  await hasStartChoice(options);
  await choose(options, "Start", start);
  await expectStartChoice(options, start);
  await closeOptions(execute);
}

/** The operator types the solo group `group` in the options of the cue stack `name`. */
async function setSoloGroup(execute: Locator, name: string, group: string) {
  const options = await optionsOfButton(execute, name);
  const field = options.getByLabel("Solo group", { exact: true });
  await field.fill(group);
  await field.press("Enter");
  await expect(field).toHaveValue(group);
  await closeOptions(execute);
}

/**
 * The operator taps `button` a quarter beat after a beat, for Bar a quarter beat after a bar, while the output sends `from`. Then the output sends `to`:
 * - Now: in the first frame after the press.
 * - Beat or Bar: in the first frame on the next beat or the next bar, and not before. Each frame before it sends `from`, also on each beat before the bar. The first frame that is not `from` is `to`
 *   in all channels, so a cue stack that the start stops in a solo group stops in the same frame. A bar has 4 beats.
 * The time is the engine time: the test moves it on with the clock, and compares the time of the frames with the time of the beat.
 * The beat is the beat of the grid that the engine reports. With `held` it is the beat of the grid `held`, which the test marked before, and the engine must report this grid:
 * the frame is then on the beat of a grid that nothing moved in between. It gives the grid at the press: its engine time and its beat.
 * WAIT-LOOK: while the cue stack waits, its button is not filled and its edge blinks on the beat: bright after each beat, dark before the next. The button is filled when the cue stack starts. Running shows the same.
 * Its item in Running is as high while it waits as while it runs, so the start moves no Stop below it.
 */
async function expectStartAt(desk: StartDesk, button: Locator, start: Start, from: Lit, to: Lit, held?: Grid): Promise<Grid> {
  const { page, engine, clock, debug, output } = desk;
  const unit = BEATS_BETWEEN[start];
  const gridNow = async (): Promise<Grid> => {
    const t = await clock.now();
    const reading = (await query(engine)).state.clock;
    if (held === undefined) return { t, beat: reading.beat, bpm: reading.bpm };
    const beat = held.beat + ((t - held.t) * held.bpm) / 60_000;
    expect(reading.bpm, `${start}: the tempo stays ${held.bpm} beats a minute`).toBeCloseTo(held.bpm, 6);
    expect(Math.abs(reading.beat - beat), `${start}: the beat grid of the engine does not move`).toBeLessThanOrEqual((FRAME_MS * held.bpm) / 60_000 + 1e-6);
    return { t, beat, bpm: held.bpm };
  };
  const place = await gridNow();
  await clock.advance(Math.ceil((((Math.floor(place.beat / unit) + 1) * unit + 0.25 - place.beat) * 60_000) / place.bpm));
  const { beat: before, bpm } = await gridNow();
  expect(before % unit, `${start}: the press comes a quarter beat after a beat`).toBeGreaterThan(0.2);
  expect(before % unit, `${start}: the press comes a quarter beat after a beat`).toBeLessThan(0.3);
  expect((await litAt(engine)).lit, `${start}: the output before the press`).toEqual(from);
  await expectLit(debug, from);
  const name = (await button.innerText()).trim();
  await afterTransitions(page, async () => (await coloursOf(button))[0].ground, `${start}: the button of ${name} is not filled before the press`).not.toEqual(PAPER_FILL);
  const grounds = await groundsOf(page);

  // The tap sends the press and the release of the button. In virtual time each command runs 1 engine frame, so the engine has run them when its frame count shows it.
  const first = output().length;
  await operated(desk, () => button.click());
  const { t: pressed, beat: now } = await gridNow();
  const target = Math.ceil(before / unit) * unit;
  const wait = ((target - now) * 60_000) / bpm;
  let moved = 0;
  const goTo = async (ms: number) => {
    await clock.advance(Math.floor(ms) - moved);
    moved = Math.floor(ms);
  };
  const itemHeight = async () => (await boxOf(runningItem(page, name))).height;
  let waiting: number | undefined;

  if (start !== "Now") {
    expect((await litAt(engine)).lit, `${start}: the output after the press`).toEqual(from);
    await expectWaits(button, name, grounds, true, `${start}, after the press`);
    waiting = await itemHeight();
    // Each beat before the crossing: the output stays `from`. 60 ms before the crossing it is still `from`.
    for (let beat = Math.ceil(now); beat < target; beat += 1) {
      await goTo(((beat - now) * 60_000) / bpm + 60);
      expect((await litAt(engine)).lit, `${start}: the output after beat ${beat}, before beat ${target}`).toEqual(from);
      await expectWaits(button, name, grounds, true, `${start}, after beat ${beat}, before beat ${target}`);
    }
    await goTo(wait - 60);
    expect((await litAt(engine)).lit, `${start}: the output 60 ms before beat ${target}`).toEqual(from);
    await expectWaits(button, name, grounds, false, `${start}, 60 ms before beat ${target}`);
  }
  await goTo(start === "Now" ? 50 : wait + 60);
  expect((await litAt(engine)).lit, `${start}: the output after the start`).toEqual(to);

  const rows = output().slice(first).map((frame) => ({ t: timeOf(frame), lit: litOf(frame.channels) }));
  const at = rows.findIndex((row) => !isDeepStrictEqual(row.lit, from));
  expect(rows.slice(at).every((row) => isDeepStrictEqual(row.lit, to)), `${start}: the first frame that is not ${JSON.stringify(from)} and each frame after it send ${JSON.stringify(to)}`).toBe(true);
  if (start === "Now") expect(at, "Now: the first frame after the press sends the output of the cue stack").toBe(0);
  else {
    const crossing = pressed + wait;
    expect(at, `${start}: the output waited for beat ${target}`).toBeGreaterThan(0);
    expect(rows[at].t, `${start}: the first frame of the cue stack is not before beat ${target}`).toBeGreaterThanOrEqual(crossing - 0.01);
    expect(rows[at].t - crossing, `${start}: the first frame of the cue stack is on beat ${target}`).toBeLessThan(FRAME_MS + 0.01);
  }
  await expectFilled(button, name, PAPER_FILL, `${start}, after the start`);
  if (waiting !== undefined) expect(await itemHeight(), `${start}: the item of ${name} in Running is as high after the start as before it`).toBe(waiting);
  await expectLit(debug, to);
  return { t: pressed, beat: now, bpm };
}

// BUTTON-START (M10, Q30, Q33, Q40): each button has the setting "Start": Now, Beat or Bar. A new button has Now.
// The operator records two cue stacks as in EXEC-CELLS: Cue stack 1 is the UV wash at full, and Cue stack 2 is the Mover at 50%. The tempo is 60 beats a minute, so a beat takes 1 s and a bar takes 4 s of engine time.
// The operator sets Start in the options of Cue stack 1, one choice after the other, and taps the button a quarter beat after a beat, or after a bar for Bar:
// Now starts at once, Beat on the next beat, and Bar on the next bar, with no frame of the cue stack before. The output stays at rest on each beat before the bar.
// Then the operator sets Beat and Toggle on Cue stack 2, and puts both cue stacks in the solo group Front. Cue stack 1 runs. A tap on Cue stack 2 changes the output on the next beat:
// the UV wash goes to 0 in the same frame in which the Mover gets 128. The show file keeps the Start of each button: a new engine opens it, and each button has its Start and gives the same output.
// WAIT-LOOK (owner, 2026-12-22; product audit): while a cue stack waits for its beat or its bar, the edge of its button blinks on the beat and the button is not filled. Running shows the same with its mark, and says "Waits",
// also in a region with 1 row and in a narrow region, and its item keeps its height at the start.
// The button and the mark fill at the start. The blink comes from the beat of the picture, so each state has one look. A second tap while the cue stack waits cancels the start: each frame of the next bar is at rest.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 134) The options of a cue stack have the choice "Start" with Now, Beat and Bar, as the choice "Press" (A 35). A new button has Now. A tap on a button with Beat or Bar starts its cue stack on the next beat or bar of the tempo, and not before.
// SOURCE-CHOICE (M29) continues with Cue stack 2 (Beat, Toggle). Execute has the choice "Tempo source" beside the field Tempo, with Number, Audio and VirtualDJ. A new desk has Number.
// The operator selects Audio, and then VirtualDJ. No beat of a source comes, so the beat grid of the clock goes on at 60 beats a minute, where it was.
// The operator taps twice a quarter beat after a beat. The taps change nothing: the choice stays on the source, the tempo stays 60, and Cue stack 2 starts at the DMX output in the first frame on the next beat of the grid from before the taps.
// Then the operator selects Number. The tempo is still 60, and the same two taps give 144 beats a minute (A 131). Cue stack 2 starts on the next beat of the new grid.
// The operator types 60, selects Audio and saves the show with "Save as…". A new engine opens it. The choice shows Audio, the starts of the buttons give the same output as before, and the same two taps again change nothing.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 136) Execute has the choice "Tempo source" beside the field "Tempo": the group of buttons "Tempo source" with Number, Audio and VirtualDJ, as the choice "Start" (A 134). A new desk has Number.
// The button "Tap" stays on with each source and sends its tap. The clock drops the tap while the source is not Number. A dropped tap does not align the beat grid, does not change the tempo and leaves nothing for a later tap.
// A source that has sent no beat yet leaves the beat grid and the tempo as they are. The show file keeps the source and the tempo of the number.
// SOURCE-BEATS (M29) continues in the new engine: Audio is selected, and Cue stack 2 (Beat, Toggle) does not run. A tempo source sends the clock each beat with its source, its engine time and its tempo.
// In virtual time the test gives these beats to a debug route of the engine. The route runs no engine frame. Before each wake, of an advance or of a command of a client, the engine gives the clock each beat up to the time of the wake.
// The clock applies a beat of the selected source at the first wake after the time of the beat, also when this time is before the start of the grid or before 0.
// The clock drops a beat of VirtualDJ while the source is Audio. A beat marks no change, so the clock also applies the next beat in the same wake. The elapsed count goes on at the tempo and never jumps.
// AUDIO-LOCK (owner, 2026-12-17: the beats of Audio are for FX and other helpers, not for the song position) changes the rule for Audio to rule E of the spike clock. A beat of Audio does not put a beat of the grid on its time:
// - Each of the first 4 beats of Audio after a selection of a tempo source moves the grid by half of its distance to the nearest beat, at each distance. The grid up to the beat keeps its old tempo.
// - After them, a beat in 1/4 beat of the grid moves it by half of the distance, and a beat farther off moves nothing. But 4 such beats in a row, each in 1/4 beat of the first on the circle of 1 beat,
//   move the grid to the fourth beat at once.
// - Before 4 beat lengths the tempo is the tempo number of the beat. A gap of 0.2 s to 2 s in 1/4 beat of a whole count of beats gives a beat length. From 4 lengths on, the tempo is the mean of the last 8 lengths that are in 10 % of their median.
// - Audio sends each beat with the delay of the kick and the known error of its tempo number taken off, so the clock takes the time and the tempo number as they come.
// The beats of Audio have the tempo 60, as the number, so the tempo stays 60. Each time Cue stack 2 starts at the DMX output in the first frame on the next beat of the grid, and not before.
// Then the operator selects Number and Audio again, and Audio sends the kicks of a song at 126 beats a minute with the tempo number 128.5, which is wrong by 2 %.
// The grid follows the kicks and not the tempo number. Cue stack 2 starts on the beat of the song, and a kick between beats does not move the grid.
// VDJ-BEATS (FR5, DP5) continues in the new engine. The operator selects Number, types the tempo 60, puts Cue stack 2 in the solo group Side, and selects VirtualDJ.
// The test reads the recording of the real VirtualDJ (`e2e/recordings/virtualdj-os2l.tsv`) with the reader in `e2e/virtualdj.ts`. The tempo of the song is the get_bpm value of the deck
// with masterdeck on, in the subscribed lines. The test gives each beat, with bpm, pos and change, and each tempo of the song, as a command of its own, to the debug route.
// - Before the first beat the tempo of the song is the start value: 125.996948 beats a minute, not 60. Cue stack 2 (Beat) starts in the first frame on the next beat of the grid at this tempo.
// - The first beat has change: the grid has a beat at its time at once, and the tempo is its bpm, 126. The second beat comes 470 ms later, but the tempo stays the bpm of the beat: 126.
// - A tempo of the song after 2 beats changes nothing: 126 for deck 2 at the change of track, 135.837051 before the first beat at 135.84, and 102.091019 when deck 2 stops.
// - At the change of track (pos starts again at 1) and at the change of tempo (from 126 to 135.84, pos goes on at 54), the operator taps Cue stack 2 (Beat, Toggle) and Cue stack 1 (Bar)
//   between the last beat before the change and the beat with change. Cue stack 2 starts in the first DMX frame on the next beat. After the change of tempo this beat is the beat with change,
//   1 frame or more before the next beat of the grid before it: the grid moved to the beat with change at once. Then the grid has a beat at the time of the beat with change.
// - Cue stack 1 starts on the next beat with a pos that is a multiple of 4: pos 4 after the change of track, and pos 56 after the change of tempo. It does not start on pos 3 or pos 55.
//   Its first DMX frame is the first frame on the beat of the grid at that pos, or on the beat of VirtualDJ, and the grid is in 35 ms of the beat of VirtualDJ.
test("Each button has the choice Start in the options of its cue stack: Now, Beat or Bar. A tap between beats starts the cue stack at the DMX output on the next beat or bar, and not before. Execute has the choice Tempo source: while it is Audio or VirtualDJ, two taps do not move the DMX frame in which a button starts on the beat, and with Number they do. The show file keeps the Start of each button and the Tempo source. A beat of Audio moves the grid at the next wake by half of its distance to the nearest beat, also before the time 0, and a button starts in the DMX frame on the next beat of that grid. A beat of VirtualDJ changes nothing while the source is Audio. With the kicks of a song and a wrong tempo number, a button starts on the beat of the song, and a kick between beats does not move the grid. With the Tempo source VirtualDJ and the beats of a recording of VirtualDJ, the tempo of the song is the start value until 2 beats came, the tempo is the bpm of each beat and not the time between the beats, a beat with change moves the grid at once, and a button starts in the DMX frame on the beat and on the bar of pos, across a change of track and a change of tempo", { tag: ["@BUTTON-START", "@SOURCE-CHOICE", "@SOURCE-BEATS", "@AUDIO-LOCK", "@VDJ-BEATS", "@START-AUDIO-SWITCH", "@EXECUTE-LOOK", "@WAIT-LOOK", "@EXECUTE-FILL"] }, async ({ page, engine, clock, frames, network, reopen }, testInfo) => {
  test.slow();
  const device = await network.plug("Strip");
  const output = () => frames().filter((frame) => frame.device === device.name);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP at 60 frames a second, in debug mode. The output is at rest.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);

  // Record the UV wash at full and the Mover at 50%: each new cue stack runs. Press its button to stop it.
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  const first = execute.getByRole("button", { name: named("Cue stack 1") });
  await toggle(first, false);
  await expectOutput(engine, debug, REST);
  await recordCue(page, engine, debug, "Mover", 50, MOVER_HALF);
  const second = execute.getByRole("button", { name: named("Cue stack 2") });
  await toggle(second, false);
  await expectOutput(engine, debug, REST);

  // The operator shows the controls of the tempo with "Tempo" and types the tempo 60 in the field Tempo.
  await openTempo(page);
  const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
  expect(await tempo.count(), "Execute has the number field Tempo").toBe(1);
  await setField(tempo, 60);
  await expect(tempo).toHaveValue("60");
  await afterEngine(async () => (await query(engine)).state.clock.bpm).toBe(60);

  // Each new button has Start Now.
  for (const name of ["Cue stack 1", "Cue stack 2"]) {
    await expectStartChoice(await optionsOfButton(execute, name), "Now");
    await closeOptions(execute);
  }

  // Each Start of Cue stack 1, with the press Hybrid: a tap starts the cue stack at the output as the Start says. After Now and Beat the next tap stops it. After Bar it keeps running.
  const desk: StartDesk = { page, engine, clock, debug, output };
  // WAIT-LOOK: with Bar, a second tap while Cue stack 1 waits cancels the start: the button is not pressed, Running is empty, and each frame of the next bar is at rest.
  // Running shows the wait and the start also in a region with 1 row (Beat), and in the narrow region that it has while Page options is on (Bar).
  const pageOptions = execute.getByRole("button", { name: "Page options", exact: true });
  for (const start of STARTS) {
    await setStart(execute, "Cue stack 1", start);
    if (start === "Bar") {
      const place = await beatsNow(desk);
      await toQuarterBeat(clock, place);
      const from = output().length;
      await operated(desk, () => toggle(first, true));
      await expect(runningItem(page, "Cue stack 1")).toContainText("Waits");
      await operated(desk, () => toggle(first, false));
      await expect(runningItem(page, "Cue stack 1")).toHaveCount(0);
      await clock.advance(Math.ceil((BEATS_BETWEEN.Bar * 60_000) / place.bpm));
      await expectOutput(engine, debug, REST);
      const after = output().slice(from).map((frame) => litOf(frame.channels));
      expect(after.length, "the output sent frames after the first tap").toBeGreaterThan(0);
      expect(after.filter((lit) => !isDeepStrictEqual(lit, REST)), "each frame from the first tap to the end of the next bar is at rest").toEqual([]);
    }
    const starts = async () => void (await expectStartAt(desk, first, start, REST, UV_FULL));
    if (start === "Beat") {
      // Without the controls of the tempo at the right edge, the row has room for Release all and Cue stack 1.
      await toggle(tempoOf(page), false);
      await inStrip(page, "Running", { rows: 4, columns: 0 }, starts);
      await openTempo(page);
    } else {
      if (start === "Bar") await toggle(pageOptions, true);
      await starts();
      if (start === "Bar") await toggle(pageOptions, false);
    }
    if (start !== "Bar") {
      await toggle(first, false);
      await expectOutput(engine, debug, REST);
    }
  }

  // Cue stack 2 has Beat and the press Toggle, and both cue stacks are in the solo group Front. Cue stack 1 runs with its Start Bar.
  await setStart(execute, "Cue stack 2", "Beat");
  const optionsOfSecond = await optionsOfButton(execute, "Cue stack 2");
  await pressOf(optionsOfSecond, "Toggle");
  await expectPress(optionsOfSecond, "Toggle");
  await closeOptions(execute);
  await setSoloGroup(execute, "Cue stack 1", "Front");
  await setSoloGroup(execute, "Cue stack 2", "Front");
  await expectOutput(engine, debug, UV_FULL);

  // A tap on Cue stack 2 a quarter beat after a beat: the UV wash stays at 255 until the next beat, and the button of Cue stack 1 stays filled. On the beat the first frame that is not UV_FULL has the Mover at 128 and the UV wash at 0.
  const grid = await expectStartAt(desk, second, "Beat", UV_FULL, MOVER_HALF);
  await expect(first).toHaveAttribute("aria-pressed", "false");

  // Execute has the choice "Tempo source": Number is selected. Cue stack 2 stops, and the output is at rest.
  const tap = tempoControlsOf(page).getByRole("button", { name: "Tap", exact: true });
  await expectSource(execute, "Number");
  await toggle(second, false);
  await expectOutput(engine, debug, REST);

  // Audio and VirtualDJ, one after the other: the tempo stays 60 and the grid does not move, also with two taps a quarter beat after a beat. The taps do not select Number.
  // Cue stack 2 starts in the first frame on the next beat of the grid from before the taps, and not before.
  // START-AUDIO-SWITCH: the operator turns on the switch Start on audio beats after the first selection of Audio: with it off, Cue stack 2 would start at once while the source is Audio. The show file keeps the switch.
  for (const source of ["Audio", "VirtualDJ"] as const) {
    await selectSource(desk, execute, source);
    if (source === "Audio") await turnOnStartOnAudio(desk, execute);
    await toQuarterBeat(clock, grid);
    await tapTwice(desk, tap);
    await expectSource(execute, source);
    await expectStartAt(desk, second, "Beat", REST, MOVER_HALF, grid);
    await toggle(second, false);
    await expectOutput(engine, debug, REST);
  }

  // Number: the tempo is still 60, as the taps before left nothing. Two taps now give 144 beats a minute, as in TEMPO-TAP, and the field shows it.
  // Cue stack 2 starts in the first frame on the next beat of the grid of 144 beats a minute.
  await selectSource(desk, execute, "Number");
  expect((await query(engine)).state.clock.bpm, "the taps while the source was not Number left no tempo").toBeCloseTo(60, 6);
  await tapTwice(desk, tap);
  await expectSource(execute, "Number");
  expect((await query(engine)).state.clock.bpm, "two taps 25 frames apart with Number give 144 beats a minute").toBeCloseTo(144, 0);
  await afterEngine(async () => Number(await tempo.inputValue())).toBeCloseTo(144, 0);
  await expectStartAt(desk, second, "Beat", REST, MOVER_HALF);
  await toggle(second, false);
  await expectOutput(engine, debug, REST);

  // The operator types 60: this ends the taps (A 131). Then the operator selects Audio. The show file keeps it.
  await setField(tempo, 60);
  await expect(tempo).toHaveValue("60");
  await afterEngine(async () => (await query(engine)).state.clock.bpm).toBe(60);
  await selectSource(desk, execute, "Audio");

  // The operator saves the show with "Save as…": the file holds each change before. The last change is the Tempo source, and the one before is the solo group of Cue stack 2.
  // The desk opens a copy of the show file in a new engine. The output is at rest, and Cue stack 1 and Cue stack 2 do not run.
  const saved = testInfo.outputPath("starts.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => (readFileSync(saved, "utf8").match(/"Front"/g) ?? []).length).toBeGreaterThanOrEqual(2);
  const copy = testInfo.outputPath("reopened-starts.bossylights");
  copyFileSync(saved, copy);
  const { engine: AGAIN, clock: clockAgain } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(AGAIN, debugAgain, REST);
  const opened: StartDesk = { page, engine: AGAIN, clock: clockAgain, debug: debugAgain, output };
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(second).toHaveAttribute("aria-pressed", "false");

  // The show file keeps the Start of each button: Cue stack 1 has Bar, and Cue stack 2 has Beat.
  await expectStartChoice(await optionsOfButton(execute, "Cue stack 1"), "Bar");
  await closeOptions(execute);
  await expectStartChoice(await optionsOfButton(execute, "Cue stack 2"), "Beat");
  await closeOptions(execute);

  // The show file keeps the Tempo source: Audio. The tempo is 60. It keeps the switch Start on audio beats: on.
  await openTempo(page);
  await expectSource(execute, "Audio");
  await expectStartOnAudio(execute, true);
  await afterEngine(async () => (await query(AGAIN)).state.clock.bpm).toBe(60);

  // The same taps give the same output as before the save: Cue stack 1 starts on the next bar, and then Cue stack 2 takes its place on the next beat.
  await expectStartAt(opened, first, "Bar", REST, UV_FULL);
  const gridAgain = await expectStartAt(opened, second, "Beat", UV_FULL, MOVER_HALF);
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // With Audio two taps change nothing in the new engine too: Cue stack 2 starts on the next beat of the grid from before the taps, and the choice stays on Audio.
  await toQuarterBeat(clockAgain, gridAgain);
  await tapTwice(opened, tap);
  await expectSource(execute, "Audio");
  await expectStartAt(opened, second, "Beat", REST, MOVER_HALF, gridAgain);
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // SOURCE-BEATS: a beat of VirtualDJ while the source is Audio, 0.4 beat after a beat, with the tempo 120. The clock drops it: the grid does not move, the tempo stays 60,
  // and Cue stack 2 starts in the first frame on the next beat of the grid from before.
  await giveBeats(opened, [{ source: "VirtualDJ", time: offBeat(gridAgain, (await clockAgain.now()) - 1000, 0.4), bpm: 120 }]);
  const onOld = await startedOn(opened, await expectStartAt(opened, second, "Beat", REST, MOVER_HALF, gridAgain));
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // A beat of Audio at an engine time before 0, so also before the start of the grid of this engine, 0.6 beat after a beat. The next wake is the frame of a press on Tap, a command of a client.
  // The clock drops the tap and applies the beat there. It is the first beat of Audio in this engine, so it moves the grid by half of its distance to the nearest beat, also at more than 1/4 beat:
  // the grid has a beat 0.2 beat (200 ms) after the engine time of the beat, which is not cut to 0. Cue stack 2 starts in the first frame on the next beat of this grid.
  // The elapsed count at the first beat of Cue stack 2 is the count at its first beat before, plus 1 beat for each second between them: the grid moved, and the elapsed count did not jump.
  const early = offBeat(gridAgain, -1000, 0.6);
  expect(early, "the beat is before the engine time 0").toBeLessThan(0);
  await giveBeats(opened, [{ source: "Audio", time: early, bpm: 60 }]);
  const gridEarly = expectGridAt(await tapped(opened, tap), early + 200, 0);
  expectCountOn(onOld, await startedOn(opened, await expectStartAt(opened, second, "Beat", REST, MOVER_HALF, gridEarly)));
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // Five beats of Audio, 1 s apart, from a time after now that is 0.3 beat after a beat. An advance gives the clock the beats up to the time of each wake, and no later beat:
  // 100 ms before the first beat the grid has not moved. After it the grid moved by half of the distance: it has a beat 150 ms before the first beat.
  // Each next beat moves the grid by half of the distance that is left: after the fifth beat the grid has a beat 150 / 16 = 9.375 ms before it.
  // The 4 gaps of 1 s give 4 beat lengths of 1 s, so the tempo stays 60. Cue stack 2 starts in the first frame on the next beat of this grid, and the elapsed count did not jump.
  const beforeFirst = await clockAgain.now();
  /** The beats of Audio are 1 s apart. The first read is 100 ms before the first beat, and the second 100 ms after it. */
  const BEAT_MS = 1000;
  const READ_GAP_MS = 100;
  const firstBeat = offBeat(gridEarly, beforeFirst + 400, 0.3);
  await giveBeats(opened, [0, 1, 2, 3, 4].map((n): SourceBeat => ({ source: "Audio", time: firstBeat + n * BEAT_MS, bpm: 60 })));
  await clockAgain.advance(Math.floor(firstBeat - beforeFirst) - READ_GAP_MS);
  expectGridAt(await beatsNow(opened), early + 200, FRAME_MS);
  await clockAgain.advance(2 * READ_GAP_MS);
  expectGridAt(await beatsNow(opened), firstBeat - 150, FRAME_MS);
  await clockAgain.advance(4 * BEAT_MS);
  const gridFirst = expectGridAt(await tapped(opened, tap), firstBeat + 4000 - 9.375, 0);
  expectCountOn(onOld, await startedOn(opened, await expectStartAt(opened, second, "Beat", REST, MOVER_HALF, gridFirst)));
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // Two beats of Audio in one request, both before now and before the last beat of Audio. The next wake of an advance applies both, in their order.
  // The first beat is 0.2 beat after a beat: the grid moves by half of it, and has a beat 100 ms before the first beat. The second beat is on the next beat of the grid before, so 0.1 beat before a beat of the new grid:
  // the grid moves by half of it, and has a beat 50 ms after the second beat. A beat marks no change, so the clock does not drop the second beat for its time.
  // Without the first beat the grid has a beat on the second beat. Without the second beat, or in the other order, it has a beat 100 ms after it.
  // Cue stack 2 starts in the first frame on the next beat of this grid, and the elapsed count did not jump.
  const one = offBeat(gridFirst, firstBeat + 2000, 0.2);
  const two = offBeat(gridFirst, one, 0);
  expect(two, "the two beats are before the last beat of Audio").toBeLessThan(firstBeat + 4000);
  await giveBeats(opened, [{ source: "Audio", time: one, bpm: 60 }, { source: "Audio", time: two, bpm: 60 }]);
  await clockAgain.advance(await framePeriod(AGAIN));
  const gridTwo = expectGridAt(await beatsNow(opened), two + 50, FRAME_MS);
  expectCountOn(onOld, await startedOn(opened, await expectStartAt(opened, second, "Beat", REST, MOVER_HALF, gridTwo)));
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // AUDIO-LOCK: the operator selects Number, then Audio again. A selection of a tempo source starts the rule again: the beats and the beat lengths of before count no more.
  // The grid and the tempo stay as they are (A 136).
  await selectSource(opened, execute, "Number");
  await selectSource(opened, execute, "Audio");
  const gridSelected = expectGridAt(await tapped(opened, tap), two + 50, 0);

  // Audio sends the kicks of a song at 126 beats a minute, from a time after now that is 0.4 beat after a beat of the grid. Each kick has the tempo number 128.5, which is wrong by 2 %.
  // Half a beat after the beats 9, 15 and 17 the song has a kick between beats. The kicks come up to 1/60 s after the beats of the song.
  // The first kick moves the grid by half of 0.4 beat, so the kick is 0.2 beat after a beat. Without the new start of the rule, the grid has 4 beats that moved it before, and a kick 0.4 beat off moves nothing.
  // Before 4 beat lengths the tempo is the tempo number 128.5. Without the new start of the rule, it is the tempo of the 4 lengths of 1 s from before: 60.
  const songFirst = offBeat(gridSelected, (await clockAgain.now()) + 500, 0.4);
  await giveBeats(opened, songKicks(songFirst, 23, [9, 15, 17]));
  await toTime(clockAgain, songFirst + 20);
  const onFirst = await tapped(opened, tap);
  const firstKick = gridAt(onFirst, songFirst);
  expect(firstKick - Math.floor(firstKick), "the first kick moves the grid by half of its distance: the kick is now 0.2 beat after a beat").toBeCloseTo(0.2, 5);
  expect(onFirst.bpm, "before 4 beat lengths the tempo is the tempo number of the kick").toBeCloseTo(SONG_NUMBER, 6);

  // 30 ms before the kick between beat 15 and beat 16, the grid is locked to the song: it has a beat in 35 ms of beat 15. The tempo comes from the gaps between the kicks:
  // it is in 1 % of 126 beats a minute, not the tempo number 128.5. The kick between beats is more than 1/4 beat off the grid, so it moves nothing and the tempo stays.
  const between = songKick(songFirst, 15.5);
  await toTime(clockAgain, between - 30);
  const beforeBetween = await tapped(opened, tap);
  expect(Math.abs(lagOf(beforeBetween, songBeat(songFirst, 15))), "a beat of the grid is in 35 ms of beat 15 of the song").toBeLessThanOrEqual(LOCKED_MS);
  expect(Math.abs(beforeBetween.bpm - SONG_BPM), "the tempo of the gaps between the kicks: 126 beats a minute, and not the tempo number 128.5").toBeLessThanOrEqual(SONG_BPM / 100);
  await toTime(clockAgain, between + 30);
  const afterBetween = await tapped(opened, tap);
  expect(afterBetween.bpm, "the kick between beats does not change the tempo").toBeCloseTo(beforeBetween.bpm, 6);
  expect(Math.abs(gridAt(afterBetween, between) - gridAt(beforeBetween, between)), "the kick between beats does not move the grid").toBeLessThanOrEqual(1e-5);

  // The operator taps Cue stack 2 a quarter beat after beat 16 of the song. It starts at the DMX output on beat 17 of the song.
  await expectStartOnSong(opened, second, songBeat(songFirst, 16), REST, MOVER_HALF);

  // After the last kick, on beat 23, the grid is still locked to the song, and the tempo is the tempo of the gaps.
  await toTime(clockAgain, songKick(songFirst, 23) + 100);
  const afterSong = await tapped(opened, tap);
  expect(Math.abs(lagOf(afterSong, songBeat(songFirst, 23))), "a beat of the grid is in 35 ms of beat 23 of the song").toBeLessThanOrEqual(LOCKED_MS);
  expect(Math.abs(afterSong.bpm - SONG_BPM), "the tempo of the gaps between the kicks: 126 beats a minute, and not the tempo number 128.5").toBeLessThanOrEqual(SONG_BPM / 100);
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // The song jumps by half a beat, as at a cut. Four kicks, each more than 2 s after the kick before, so no gap gives a beat length and the tempo stays.
  // The first and the third kick are 0.52 beat after a beat of the grid, and the second and the fourth 0.49 beat. Each is more than 1/4 beat off the grid, so the first three kicks move nothing.
  // On the circle of 1 beat the four kicks are in 0.03 beat of each other: the fourth kick moves the grid to it at once, and the grid has a beat at the fourth kick.
  // Cue stack 2 starts in the first frame on the next beat of this grid.
  const cut: number[] = [];
  for (const part of [0.52, 0.49, 0.52, 0.49]) cut.push(offBeat(afterSong, (cut.at(-1) ?? afterSong.t) + 2100, part));
  await giveBeats(opened, cut.map((time): SourceBeat => ({ source: "Audio", time, bpm: SONG_NUMBER })));
  await toTime(clockAgain, cut[2] + 100);
  const beforeCut = await tapped(opened, tap);
  expect(beforeCut.bpm, "a gap of more than 2 s gives no beat length: the tempo stays").toBeCloseTo(afterSong.bpm, 6);
  expect(Math.abs(gridAt(beforeCut, afterSong.t) - afterSong.beat), "three kicks more than 1/4 beat off the grid move nothing").toBeLessThanOrEqual(1e-5);
  await toTime(clockAgain, cut[3] + 100);
  const gridCut = expectGridAt(await tapped(opened, tap), cut[3], 0, afterSong.bpm);
  await expectStartAt(opened, second, "Beat", REST, MOVER_HALF, gridCut);
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // VDJ-BEATS: the operator selects Number and types the tempo 60. Cue stack 2 goes to the solo group Side, so that Cue stack 1 and Cue stack 2 can run at the same time.
  // Then the operator selects VirtualDJ. VirtualDJ sent nothing yet, so the tempo stays 60.
  await selectSource(opened, execute, "Number");
  await setField(tempo, 60);
  await expect(tempo).toHaveValue("60");
  await afterEngine(async () => (await query(AGAIN)).state.clock.bpm).toBe(60);
  await setSoloGroup(execute, "Cue stack 2", "Side");
  await selectSource(opened, execute, "VirtualDJ");
  const ready = await tapped(opened, tap);
  expect(ready.bpm, "VirtualDJ sent nothing yet: the tempo stays 60").toBeCloseTo(60, 6);

  // The recording of the real VirtualDJ: 164 beats. The tempo of the song is the get_bpm value of the master deck: deck 1 at the start, deck 2 from the change of track on,
  // the new value of deck 2 at the change of tempo, and its last value when deck 2 stops. VirtualDJ sets change on the first beat, on the first beat after the change of track
  // (pos starts again at 1), and on the first beat after the change of tempo (pos goes on). The second beat comes 470 ms after the first.
  const { beats, tempos } = readRecording();
  expect(beats).toHaveLength(164);
  expect(tempos.map(({ line, deck, bpm }) => [line, deck, bpm])).toEqual([[1, "1", 125.996948], [163, "2", 125.996948], [322, "2", 135.837051], [493, "2", 102.091019]]);
  expect(beats.filter(({ change }) => change).map(({ line, pos, bpm }) => [line, pos, bpm])).toEqual([[3, 0, 126], [165, 1, 126], [324, 54, 135.84]]);
  expect(beats[1].time - beats[0].time).toBe(470);

  // VirtualDJ sends the recording from now on: the first tempo of the song comes 500 ms after now. Each beat has its bpm, pos and change, and each tempo of the song is a command of its own.
  const shift = ready.t + 500 - tempos[0].time;
  const vdj = beats.map((beat) => ({ ...beat, time: beat.time + shift }));
  const songs = tempos.map((song) => ({ ...song, time: song.time + shift }));
  await giveBeats(opened, [
    ...vdj.map(({ time, bpm, pos, change }): SourceBeat => ({ source: "VirtualDJ", time, bpm, pos, change })),
    ...songs.map(({ time, bpm }): SongTempo => ({ source: "VirtualDJ", time, tempo: bpm })),
  ].sort((a, b) => a.time - b.time));

  // Before the first beat the tempo of the song is the start value: 125.996948 beats a minute, and not 60. Cue stack 2 (Beat) starts in the first frame on the next beat of the grid at this tempo.
  await toTime(clockAgain, songs[0].time + 20);
  const songStart = await tapped(opened, tap);
  expect(songStart.bpm, "the tempo of the song of the master deck is the start value").toBeCloseTo(tempos[0].bpm, 3);
  await expectStartAt(opened, second, "Beat", REST, MOVER_HALF, songStart);
  await toggle(second, false);
  await expectOutput(AGAIN, debugAgain, REST);
  expect(await clockAgain.now(), "Cue stack 2 stopped before the first beat of VirtualDJ").toBeLessThan(vdj[0].time - 100);

  // The first beat has change: the grid has a beat at its time at once, and the tempo is its bpm, 126. The second beat comes 470 ms later, which is 127.66 beats a minute:
  // the tempo stays the bpm of the beat, 126.
  await toTime(clockAgain, vdj[0].time + 35);
  expectGridAt(await tapped(opened, tap), vdj[0].time, 0, 126);
  await toTime(clockAgain, vdj[1].time + 35);
  expect((await tapped(opened, tap)).bpm, "the tempo is the bpm of the beat, and not the time between the beats").toBeCloseTo(126, 6);

  for (const row of VDJ_CHANGES) {
    const at = vdj.findIndex(({ line }) => line === row.line);
    const change = vdj[at];
    const bar = vdj.slice(at).find(({ pos }) => pos % 4 === 0)!;
    const beforeBar = vdj[vdj.indexOf(bar) - 1];
    const song = songs.find(({ line }) => line === row.songLine)!;
    expect([change.change, change.pos, change.bpm, bar.pos, beforeBar.pos], `${row.what} in the recording`).toEqual([true, row.pos, row.bpm, row.bar, row.bar - 1]);
    expect(song.time, `${row.what}: the tempo of the song comes after the beat before the change, and before the beat with change`).toBeGreaterThan(vdj[at - 1].time);
    expect(song.time).toBeLessThan(change.time - 100);

    // The tempo of the song before the change comes after 2 beats, so it changes nothing: the tempo stays the bpm of the beats, 126.
    await toTime(clockAgain, song.time + 20);
    const old = await tapped(opened, tap);
    expect(old.bpm, `${row.what}: the tempo of the song after 2 beats changes nothing`).toBeCloseTo(126, 6);
    const next = nextBeat(old);
    expect(change.time - next, `${row.what}: the next beat of the grid is not more than 35 ms before the beat with change`).toBeLessThanOrEqual(LOCKED_MS);
    if (row.atOnce) expect(next - change.time, `${row.what}: the next beat of the grid before the change comes more than 1 frame after the beat with change`).toBeGreaterThan(FRAME_MS);

    // The operator taps Cue stack 2 (Beat) and Cue stack 1 (Bar) before the beat with change. Cue stack 2 starts in the first frame on the next beat: the beat of the grid before the change,
    // or the beat with change if it comes first. Then the grid has a beat at the time of the beat with change, and the tempo is its bpm.
    const pressed = output().length;
    await operated(opened, () => second.click());
    await operated(opened, () => first.click());
    const onBeat = Math.min(next, change.time);
    const counted = await expectStartIn(opened, pressed, onBeat, onBeat, REST, MOVER_HALF);
    expectGridAt(await tapped(opened, tap), change.time, 0, row.bpm);

    // On the beat before the bar Cue stack 1 does not start: its pos is not a multiple of 4. After it the tempo is the bpm of the beats, and not the time between them,
    // and a beat of the grid is in 35 ms of the beat at the next multiple of 4. Cue stack 1 starts in the first frame on this beat of the grid, or on the beat of VirtualDJ if it comes first.
    await toTime(clockAgain, beforeBar.time + 60);
    const onBefore = await tapped(opened, tap);
    expect((await litAt(AGAIN)).lit, `${row.what}: pos ${beforeBar.pos} is not the first beat of a bar`).toEqual(MOVER_HALF);
    expect(onBefore.bpm, `${row.what}: the tempo is the bpm of the beats`).toBeCloseTo(row.bpm, 6);
    const crossing = nextBeat(onBefore);
    expect(Math.abs(crossing - bar.time), `${row.what}: a beat of the grid is in 35 ms of pos ${bar.pos}`).toBeLessThanOrEqual(LOCKED_MS);
    await expectStartIn(opened, counted, Math.min(crossing, bar.time), Math.max(crossing, bar.time), MOVER_HALF, UV_FULL_MOVER_HALF);
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expectLit(debugAgain, UV_FULL_MOVER_HALF);
    await toggle(first, false);
    await toggle(second, false);
    await expectOutput(AGAIN, debugAgain, REST);
  }

  // The last tempo of the song, 102.091019 when deck 2 stops, has no beat after it. It comes after 2 beats, so the tempo stays the bpm of the last beats: 135.84.
  await toTime(clockAgain, songs.at(-1)!.time + 100);
  expect((await tapped(opened, tap)).bpm, "the last tempo of the song changes nothing").toBeCloseTo(135.84, 6);
});

/** The refusals of Page options (PAGE-SIZE, A 149): a step past a limit of the page, and a step that leaves a control in a column or row that goes. */
const COLUMNS_LIMIT = "A page has 4 to 12 columns.";
const ROWS_LIMIT = "A page has 4 to 12 rows.";
const LAST_COLUMN = "A control is in the last column. Move it first.";
const LAST_ROW = "A control is in the last row. Move it first.";

/** PAGE-NAMES: the names that the operator gives Page 2 and, later, the page after it. The desk refuses a name that another page shows, also the name "Page 1" of a page that has no name of its own. */
const STROBES = "Strobes";
const MOVERS = "Movers";
const PAGE_NAME_TAKEN = "Type a name that no other page has.";
/** CELL-REMOVE: why Remove page is off while Execute has only one page. */
const ONLY_PAGE = "A show keeps its last page.";

/** The columns and the rows of a page. */
type Size = [columns: number, rows: number];

/** One step button in the Page options: "More" or "Fewer", for the columns or the rows. */
type Step = { step: "More" | "Fewer"; axis: "columns" | "rows" };

/**
 * `times` presses of one step button. Each press that the desk accepts changes the page by 1 column or 1 row. A press that the desk refuses gives `refusal`, and the page stays as it was.
 * `grid` is the size of the page after the last press. `read` has the test read the layout of the desk with that page.
 */
type Walk = Step & { times: number; grid: Size; refusal?: string; read?: true };

/** Page 2 goes from 8 by 8 to 4 columns, to 12 columns, to 12 rows, to 4 rows, and back to 8 rows: it meets each limit once from each side. */
const WALK: Walk[] = [
  { step: "Fewer", axis: "columns", times: 4, grid: [4, 8] },
  { step: "Fewer", axis: "columns", times: 1, grid: [4, 8], refusal: COLUMNS_LIMIT },
  { step: "More", axis: "columns", times: 8, grid: [12, 8] },
  { step: "More", axis: "columns", times: 1, grid: [12, 8], refusal: COLUMNS_LIMIT },
  { step: "More", axis: "rows", times: 4, grid: [12, 12], read: true },
  { step: "More", axis: "rows", times: 1, grid: [12, 12], refusal: ROWS_LIMIT },
  { step: "Fewer", axis: "rows", times: 8, grid: [12, 4] },
  { step: "Fewer", axis: "rows", times: 1, grid: [12, 4], refusal: ROWS_LIMIT },
  { step: "More", axis: "rows", times: 4, grid: [12, 8] },
];

/** A button of Cue stack 1 on Page 2, with 12 columns and 8 rows, and the step of Page options that it cuts. A button cuts a step when it fills a cell in the last column or row, not only when its first cell is there. */
type Cut = { what: string; at: Size; size: Size; step: Step["axis"]; refusal: string; then: Size };

const CUTS: Cut[] = [
  { what: "1 column and 1 row in column 12", at: [12, 8], size: [1, 1], step: "columns", refusal: LAST_COLUMN, then: [11, 8] },
  { what: "1 column and 1 row in row 8", at: [12, 8], size: [1, 1], step: "rows", refusal: LAST_ROW, then: [12, 7] },
  { what: "2 columns from column 11", at: [11, 1], size: [2, 1], step: "columns", refusal: LAST_COLUMN, then: [11, 8] },
  { what: "2 rows from row 7", at: [1, 7], size: [1, 2], step: "rows", refusal: LAST_ROW, then: [12, 7] },
];

/** Checks the grid of Execute: `rows` rows, `columns` cells in total in each row, and the last cell of the grid is "Column `columns`, row `rows`". */
async function expectGrid(grid: Locator, columns: number, rows: number) {
  await expect(grid.getByRole("row")).toHaveCount(rows);
  await expect(grid.getByRole("gridcell")).toHaveCount(columns * rows);
  await expect(cellOf(grid, columns, rows)).toHaveCount(1);
  await expect(cellOf(grid, columns + 1, 1)).toHaveCount(0);
  await expect(cellOf(grid, 1, rows + 1)).toHaveCount(0);
}

// PAGE-SIZE (FR9.1, DP9.1): the tool Page options of Execute gives the page that shows 4 to 12 columns and 4 to 12 rows, 8 by 8 at first.
// The operator records Cue stack 1 (the UV wash at full), and it plays on Page 1 during the whole test. Page options show in the region at the right edge, with
// "Columns" and "Rows" of the page that shows. Page 1 and the new Page 2 have 8 columns and 8 rows. The operator walks Page 2 to each limit and back, and the desk refuses
// each step past a limit. Then the operator moves Cue stack 1 to column 12, row 8 of Page 2: a new column. Four steps of Page options cut it, as a control in the last
// column or row, and as a control that fills the last column or row from the cell before. The desk refuses each of them. After the operator moves the control, the step works.
// The operator saves the show with "Save as…" and a new engine opens it: Page 1 and Page 3 have 8 by 8, Page 2 has 12 by 8, and a press on column 12, row 8 of Page 2 plays
// Cue stack 1 at the DMX output. Only a page of 8 by 8 mirrors the MIDI controller one to one (FR9.3, DP9.3, APC-MINI): the hardware behaviour is not a part of this test.
// EXECUTE-FILL: with 3 pages, a second press at the place of a tool turns it off and no other tool on, also when the region at the right edge makes Execute narrower.
// PAGE-NAMES (owner, 2026-12-22; product audit): the Page options have the field Name. The operator names Page 2 while Lock is on and Cue stack 1 plays: the tab and the options show the name, and the
// output stays. The show file keeps the name: after save and open, a press on this tab and on its cue stack gives the DMX values of the cue. With an empty name the tab shows "Page 2" again.
// CELL-REMOVE (owner, 2026-12-22; product audit): the Page options have Remove page. Lock refuses it. The second press says what goes with the page. While a cue on another page refers to a cue stack of
// the page, the desk refuses it. Then the page goes with its 2 cue stacks: the one that plays stops at the DMX output, and a cue stack on the next page plays on. The next page keeps its size, its controls
// and its name at its new place. A page with nothing on it goes with one press. The last page cannot go. The desk opens the show file, and the cue stack that stays gives its DMX values.
test("Page options in Execute give the page that shows 4 to 12 columns and 4 to 12 rows, 8 by 8 at first: the desk refuses a step past a limit and a step that cuts a control, and a cue stack in a new column plays at the DMX output after save and open. A page takes a name, which the show file keeps, and Remove page takes a page and its cue stacks out of the show and off the DMX output", { tag: ["@PAGE-SIZE", "@STACK-EDIT", "@CELL-SPEED", "@CELL-REMOVE", "@PAGE-NAMES", "@EXECUTE-LOOK", "@EXECUTE-FILL", "@UNDO"] }, async ({ page, engine, network, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP in debug mode. The output is at rest. Record the UV wash at full: Cue stack 1 is on column 1, row 1 of Page 1, and the output sends 255 at 1/27.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);

  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const grid = execute.getByRole("grid");
  const pages = execute.getByRole("tablist", { name: "Page", exact: true });
  const addPage = execute.getByRole("button", { name: "Add page", exact: true });
  const pageTool = execute.getByRole("button", { name: "Page options", exact: true });
  const move = execute.getByRole("button", { name: "Move", exact: true });
  const options = execute.getByRole("button", { name: "Cue stack options", exact: true });
  const edge = page.getByTestId("options-edge");
  const alerts = page.getByRole("alert");
  const first = execute.getByRole("button", { name: named("Cue stack 1") });
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(cellOf(grid, 1, 1).getByRole("button", { name: named("Cue stack 1") })).toHaveCount(1);

  /** The region of the Page options of the page `name`, in the region at the right edge. */
  const optionsOfPage = (name: string) => edge.getByRole("region", { name: `Options of ${name}`, exact: true });
  /** The button of one step in the Page options of the page `name`. */
  const buttonOf = (name: string, { step, axis }: Step) => optionsOfPage(name).getByRole("button", { name: `${step} ${axis} of ${name}`, exact: true });
  /** Page options are on for the page `name`: the tool is pressed, and the region shows "Columns" and "Rows" and one button for each step. */
  const expectPageOptions = async (name: string) => {
    await expect(pageTool).toHaveAttribute("aria-pressed", "true");
    await expect(edge).toBeVisible();
    await expect(optionsOfPage(name)).toBeVisible();
    for (const word of ["Columns", "Rows"]) await expect(optionsOfPage(name).getByText(word, { exact: true }).or(optionsOfPage(name).getByLabel(word, { exact: true })).first(), `the Page options of ${name} show ${word}`).toBeVisible();
    for (const step of ["More", "Fewer"] as const) for (const axis of ["columns", "rows"] as const) await expect(buttonOf(name, { step, axis })).toBeVisible();
  };
  /** The desk refuses the last step with `text`: one alert shows, the operator can see it, and no other alert shows. */
  const expectRefusal = async (text: string) => {
    await expect(alerts).toHaveCount(1);
    await expect(alerts).toHaveText(text);
    await expect(alerts).toBeVisible();
    await expect(alerts).toBeInViewport();
  };
  /** The output at the engine, while a tool is on. */
  const sends = (lit: Lit) => expectHeld(engine, lit);
  /** The field Name in the Page options of the page `name`. */
  const nameField = (name: string) => optionsOfPage(name).getByLabel("Name", { exact: true });
  /** Types `text` in the field Name of the page `name`, then presses `key`: Enter, or Tab to leave the field. */
  const typeName = async (name: string, text: string, key: "Enter" | "Tab" = "Enter") => {
    await nameField(name).fill(text);
    await nameField(name).press(key);
  };
  /** Remove page in the Page options of the page `name`, and the same button after its first press. */
  const removePage = (name: string) => optionsOfPage(name).getByRole("button", { name: "Remove page", exact: true });
  const removeAgain = (name: string) => optionsOfPage(name).getByRole("button", { name: new RegExp(`^Press again to remove ${name}\\b`) });
  /** Presses Remove page of the page `name`, then the same place again: the button says that `goes` goes with the page. The 2 presses send one command. */
  const removeWith = async (name: string, goes: string) => {
    const commands = await sentBy(page, async () => {
      const place = await pressOn(removePage(name), 0.5);
      await expect(removeAgain(name)).toContainText(goes);
      expect(await isAt(removeAgain(name), place), "the second press is at the place of the first").toBe(true);
      await page.mouse.click(place.x, place.y);
      await expect(removeAgain(name)).toHaveCount(0);
    });
    expect(commands.map(nameOf), `Remove page of ${name}`).toEqual(["RemovePage"]);
  };

  // Page 1 has 8 columns and 8 rows. Execute has the tool Page options, and no region shows at the right edge.
  await expectPages(pages, ["Page 1"], "Page 1");
  await expectGrid(grid, 8, 8);
  expect(await pageTool.count(), "Execute has the tool Page options").toBe(1);
  await expect(pageTool).toHaveAttribute("aria-pressed", "false");
  await expect(edge).toBeHidden();

  // Press Page options: the region at the right edge shows the Page options of Page 1, and the desk has no fault. Page 1 has 8 columns and 8 rows. Press it again: the region goes.
  await toggle(pageTool, true);
  await expectPageOptions("Page 1");
  await checkLayout(page, "the Page options of Page 1");
  await expectGrid(grid, 8, 8);
  await toggle(pageTool, false);
  await expect(edge).toBeHidden();

  // Press "Add page": Page 2 shows with 8 columns and 8 rows, and it is empty. Its Page options show Page 2.
  await addPage.click();
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  await expectGrid(grid, 8, 8);
  await expect(grid.getByRole("button")).toHaveCount(0);
  await toggle(pageTool, true);
  await expectPageOptions("Page 2");

  // Walk Page 2 to each limit. Each press that works changes the grid by 1 column or 1 row. A press past a limit gives its refusal and changes nothing.
  // The next press that works removes the refusal. Cue stack 1 on Page 1 keeps its output: 255 at 1/27.
  let size: Size = [8, 8];
  for (const run of WALK) {
    for (let press = 1; press <= run.times; press += 1) {
      await buttonOf("Page 2", run).click();
      if (run.refusal === undefined) {
        size = run.axis === "columns" ? [size[0] + (run.step === "More" ? 1 : -1), size[1]] : [size[0], size[1] + (run.step === "More" ? 1 : -1)];
        await expect(alerts).toHaveCount(0);
      } else await expectRefusal(run.refusal);
      await expectGrid(grid, ...size);
    }
    expect(size, `${run.times} presses of ${run.step} ${run.axis} give ${run.grid.join(" by ")}`).toEqual(run.grid);
    if (run.read) await checkLayout(page, `the Page options of Page 2 with ${run.grid[0]} columns and ${run.grid[1]} rows`);
    await sends(UV_FULL);
  }

  // The page that shows has the options: press the tab of Page 1, and the region shows the Page options of Page 1 with 8 columns and 8 rows. Cue stack 1 is on its cell.
  // Press the tab of Page 2: its Page options show, and the grid has 12 columns and 8 rows.
  await showPage(pages, "Page 1");
  await expectPageOptions("Page 1");
  await expect(optionsOfPage("Page 2")).toHaveCount(0);
  await expectGrid(grid, 8, 8);
  await expect(cellOf(grid, 1, 1).getByRole("button", { name: named("Cue stack 1") })).toHaveCount(1);
  await showPage(pages, "Page 2");
  await expectPageOptions("Page 2");
  await expectGrid(grid, 12, 8);

  // Move Cue stack 1 to column 12, row 8 of Page 2, a new column. Move is another tool: the region of the Page options goes. The move does not stop Cue stack 1.
  await showPage(pages, "Page 1");
  await toggle(move, true);
  await expect(pageTool).toHaveAttribute("aria-pressed", "false");
  await expect(edge).toBeHidden();
  await first.click();
  await expect(cellOf(grid, 1, 1)).toHaveAttribute("aria-selected", "true");
  await showPage(pages, "Page 2");
  await cellOf(grid, 12, 8).click();
  await expect(move).toHaveAttribute("aria-pressed", "false");
  await expectGrid(grid, 12, 8);
  await expect(grid.getByRole("button")).toHaveCount(1);
  await expect(cellOf(grid, 12, 8).getByRole("button", { name: named("Cue stack 1") })).toHaveCount(1);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await sends(UV_FULL);
  await showPage(pages, "Page 1");
  await expectGrid(grid, 8, 8);
  await expect(grid.getByRole("button")).toHaveCount(0);
  await showPage(pages, "Page 2");

  // Where Cue stack 1 is on Page 2, and the size of its button.
  let at: Size = [12, 8];
  let sized: Size = [1, 1];
  /** Sets the size of the button of Cue stack 1 in its options: only the field that changes gets the new value. */
  const resize = async (to: Size) => {
    await toggle(options, true);
    await first.click();
    const optionsOfStack = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
    if (to[0] !== sized[0]) await setField(optionsOfStack.getByLabel("Columns", { exact: true }), to[0]);
    if (to[1] !== sized[1]) await setField(optionsOfStack.getByLabel("Rows", { exact: true }), to[1]);
    await expect(optionsOfStack.getByLabel("Columns", { exact: true })).toHaveValue(String(to[0]));
    await expect(optionsOfStack.getByLabel("Rows", { exact: true })).toHaveValue(String(to[1]));
    await expect(alerts).toHaveCount(0);
    sized = to;
    await toggle(options, false);
  };
  /** Moves the button of Cue stack 1 to the free cell `to` of Page 2. */
  const moveTo = async (to: Size) => {
    await toggle(move, true);
    await first.click();
    await cellOf(grid, ...to).click();
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await expect(cellOf(grid, ...to).getByRole("button", { name: named("Cue stack 1") })).toHaveCount(1);
    at = to;
  };
  /** Puts the button of Cue stack 1 on the cell `to` with the size `by`: it gets smaller first, so that the move has room. */
  const place = async (to: Size, by: Size) => {
    if (sized[0] > 1 || sized[1] > 1) await resize([1, 1]);
    if (at[0] !== to[0] || at[1] !== to[1]) await moveTo(to);
    await resize(by);
  };

  // A step of the Page options cuts Cue stack 1 when its button fills a cell in the last column or row, also when its first cell is not there. The desk refuses the step, and the page,
  // the button and the output stay as they are. After the operator moves the button, the same step works, and the operator steps back.
  for (const cut of CUTS) {
    await place(cut.at, cut.size);
    await toggle(pageTool, true);
    await expectPageOptions("Page 2");
    await buttonOf("Page 2", { step: "Fewer", axis: cut.step }).click();
    await expectRefusal(cut.refusal);
    await expectGrid(grid, 12, 8);
    await expect(grid.getByRole("button")).toHaveCount(1);
    await expect(cellOf(grid, ...cut.at).getByRole("button", { name: named("Cue stack 1") }), `${cut.what}: the button keeps its cell`).toHaveCount(1);
    await sends(UV_FULL);
    await moveTo([1, 1]);
    await toggle(pageTool, true);
    await buttonOf("Page 2", { step: "Fewer", axis: cut.step }).click();
    await expect(alerts, `${cut.what}: the same step works after the move`).toHaveCount(0);
    await expectGrid(grid, ...cut.then);
    await buttonOf("Page 2", { step: "More", axis: cut.step }).click();
    await expect(alerts).toHaveCount(0);
    await expectGrid(grid, 12, 8);
    await toggle(pageTool, false);
  }

  // Put the button of Cue stack 1 on column 12, row 8 of Page 2 with 1 column and 1 row. Cue stack 1 plays: the output sends 255 at 1/27. Add Page 3: it has 8 columns and 8 rows.
  await place([12, 8], [1, 1]);
  await expect(grid.getByRole("button")).toHaveCount(1);
  await expectOutput(engine, debug, UV_FULL);
  await addPage.click();
  await expectPages(pages, ["Page 1", "Page 2", "Page 3"], "Page 3");
  await expectGrid(grid, 8, 8);
  await showPage(pages, "Page 2");
  await expectGrid(grid, 12, 8);
  await expectSecondPressEnds(execute, "with 3 pages");
  await sends(UV_FULL);

  // PAGE-NAMES: the field Name of Page 2 is empty. Press Lock, type a name and press Enter: Lock does not refuse it. The tab and the options show the name, and Cue stack 1 plays on.
  const lock = toolsOf(page).getByRole("button", { name: "Lock", exact: true });
  await toggle(lock, true);
  await toggle(pageTool, true);
  await expectPageOptions("Page 2");
  expect(await nameField("Page 2").count(), "the Page options have the field Name").toBe(1);
  await expect(nameField("Page 2")).toHaveValue("");
  await typeName("Page 2", STROBES);
  await expectPages(pages, ["Page 1", STROBES, "Page 3"], STROBES);
  await expectPageOptions(STROBES);
  await expect(optionsOfPage("Page 2")).toHaveCount(0);
  await expect(nameField(STROBES)).toHaveValue(STROBES);
  await expect(alerts).toHaveCount(0);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await sends(UV_FULL);

  // The desk refuses a name for Page 3 that another tab shows. CELL-REMOVE: Lock refuses Remove page for the empty Page 3, and the engine refuses it from another client.
  await showPage(pages, "Page 3");
  for (const taken of [STROBES, "Page 1"]) {
    await typeName("Page 3", taken);
    await expectRefusal(PAGE_NAME_TAKEN);
    await expect(nameField("Page 3")).toHaveValue("");
    await expectPages(pages, ["Page 1", STROBES, "Page 3"], "Page 3");
  }
  expect(await removePage("Page 3").count(), "the Page options have Remove page").toBe(1);
  await removePage("Page 3").click();
  await expectRefusal(LOCKED);
  expect(await send(engine, { RemovePage: { page: 2 } }), "the engine refuses the removal of a page from another client while Lock is on").toEqual({ Refused: { reason: "Locked" } });
  await expectPages(pages, ["Page 1", STROBES, "Page 3"], "Page 3");
  await sends(UV_FULL);
  await toggle(lock, false);
  await showPage(pages, STROBES);
  await toggle(pageTool, false);

  // The operator saves the show with "Save as…". The desk opens a copy of the file in a new engine. The output is at rest, and Cue stack 1 does not run.
  const saved = testInfo.outputPath("page-size.bossylights");
  await saveAs(page, saved);
  const copy = testInfo.outputPath("reopened-page-size.bossylights");
  copyFileSync(saved, copy);
  const { engine: AGAIN } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(AGAIN, debugAgain, REST);

  // The show file keeps the size of each page: Page 1 and Page 3 have 8 columns and 8 rows, and Page 2 has 12 columns and 8 rows, with Cue stack 1 on column 12, row 8. It also keeps the name of Page 2.
  await expectPages(pages, ["Page 1", STROBES, "Page 3"], "Page 1");
  await expectGrid(grid, 8, 8);
  await expect(grid.getByRole("button")).toHaveCount(0);
  await showPage(pages, "Page 3");
  await expectGrid(grid, 8, 8);
  await showPage(pages, STROBES);
  await expectGrid(grid, 12, 8);
  await expect(grid.getByRole("button")).toHaveCount(1);
  await expect(cellOf(grid, 12, 8).getByRole("button", { name: named("Cue stack 1") })).toHaveCount(1);
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expectCovers(grid, [[12, 8, "Cue stack 1"], [11, 8, ""], [12, 7, ""]]);

  // Press column 12, row 8 of Page 2: Cue stack 1 plays, and the output sends 255 at 1/27, in the debug mode of the engine and in the UI. Press it again: the output is at rest.
  await pressAt(grid, 12, 8);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expectOutput(AGAIN, debugAgain, UV_FULL);
  await toggle(first, false);
  await expectOutput(AGAIN, debugAgain, REST);

  // The opened Page 2 has the same refusals: its button is in the last column and in the last row. The grid stays, and the output is at rest.
  await toggle(pageTool, true);
  await expectPageOptions(STROBES);
  await expect(nameField(STROBES)).toHaveValue(STROBES);
  await buttonOf(STROBES, { step: "Fewer", axis: "columns" }).click();
  await expectRefusal(LAST_COLUMN);
  await expectGrid(grid, 12, 8);
  await buttonOf(STROBES, { step: "Fewer", axis: "rows" }).click();
  await expectRefusal(LAST_ROW);
  await expectGrid(grid, 12, 8);
  await expectHeld(AGAIN, REST);

  // PAGE-NAMES: with an empty name, and with a name of spaces, the tab shows "Page 2" and the field is empty. Then the operator types the name again.
  for (const [empty, key] of [["", "Enter"], ["  ", "Tab"]] as const) {
    await typeName(STROBES, empty, key);
    await expectPages(pages, ["Page 1", "Page 2", "Page 3"], "Page 2");
    await expect(nameField("Page 2")).toHaveValue("");
    await typeName("Page 2", STROBES, key);
    await expectPages(pages, ["Page 1", STROBES, "Page 3"], STROBES);
  }
  await expect(alerts).toHaveCount(0);
  await toggle(pageTool, false);
  await expect(edge).toBeHidden();

  // CELL-SPEED: the speed of Cue stack 1 also fits a cell of a page with 12 columns.
  await putControl(page, 1, 1, "Speed of Cue stack 1");
  await checkLayout(page, "the speed cell on a page with 12 columns");

  // CELL-REMOVE: record Cue stack 2, the UV wash at 50%, and stop it. Record Cue stack 3, the Mover at 50%: it plays. Page 3 gets 9 columns, Cue stack 3 on column 9, row 2, Tap and the speed of Cue stack 2.
  // Cue 2 of Cue stack 2, on Page 1, refers to Cue stack 1 on the page Strobes.
  await recordCommands(page);
  await showPage(pages, "Page 1");
  await recordCue(page, AGAIN, debugAgain, "UV wash", 50, UV_HALF);
  await toggle(execute.getByRole("button", { name: named("Cue stack 2") }), false);
  await expectOutput(AGAIN, debugAgain, REST);
  await recordCue(page, AGAIN, debugAgain, "Mover", 50, MOVER_HALF);
  const { cues: looks } = await query(AGAIN);
  const [look1, look2, look3] = [1, 2, 3].map((n) => looks.find(({ name }) => name === `Cue stack ${n}`)!.stack);
  for (const command of [
    { SetPageSize: { page: 3, columns: 9, rows: 8 } },
    { MoveButton: { stack: look3, page: 3, cell: [9, 2] } },
    { PutControl: { page: 3, cell: [1, 1], control: "TapTempo" } },
    { PutControl: { page: 3, cell: [2, 1], control: { Speed: { stack: look2 } } } },
    { ReferCue: { stack: look2, to: look1 } },
    { SetPriorityLevel: { stack: look1, priority: "High" } },
  ] satisfies Command[]) expect(await send(AGAIN, command)).toBe("Accepted");

  // Cue stack 1 and Cue stack 3 play. In the Page options of Strobes the second press on Remove page is at the place of the first, and a press on another place cancels it, also a press on the tab of Page 3.
  await showPage(pages, STROBES);
  await pressAt(grid, 12, 8);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expectOutput(AGAIN, debugAgain, UV_FULL_MOVER_HALF);
  await toggle(pageTool, true);
  await expectUnderFinger(removePage(STROBES), removeAgain(STROBES), pages.getByRole("tab", { name: STROBES, exact: true }), [1280]);
  await removePage(STROBES).click();
  await expect(removeAgain(STROBES)).toContainText("1 cue stack and 1 control go with it");
  await checkLayout(page, "the second press on Remove page");
  await showPage(pages, "Page 3");
  await expect(removePage("Page 3")).toBeVisible();
  await expect(removeAgain("Page 3")).toHaveCount(0);
  await showPage(pages, STROBES);

  // Cue stack 2 on Page 1 refers to Cue stack 1, so the desk refuses Remove page for Strobes. The page stays, and the output stays the same. The engine also refuses a page that is not there.
  await removeWith(STROBES, "1 cue stack and 1 control go with it");
  await expectRefusal("Cue stack 2 refers to Cue stack 1.");
  await expectPages(pages, ["Page 1", STROBES, "Page 3"], STROBES);
  expect(await send(AGAIN, { RemovePage: { page: 4 } }), "the engine refuses the removal of a page that is not there").toEqual({ Refused: { reason: "OutsideGrid" } });
  await expectHeld(AGAIN, UV_FULL_MOVER_HALF);

  // Cue stack 2 moves to Strobes. Now 2 cue stacks go with the page, and 2 controls: the speed of Cue stack 1 on Strobes and the speed of Cue stack 2 on Page 3. Cue stack 1 stops, and Cue stack 3 plays on.
  // Page 3 is now Page 2, with 9 columns, Cue stack 3 and Tap on their cells.
  expect(await send(AGAIN, { MoveButton: { stack: look2, page: 2, cell: [2, 1] } })).toBe("Accepted");
  await expect(cellOf(grid, 2, 1).getByRole("button", { name: named("Cue stack 2") })).toHaveCount(1);
  const removeStrobes = async () => {
    await removeWith(STROBES, "2 cue stacks and 2 controls go with it");
    await expect(alerts).toHaveCount(0);
    await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
    await expectHeld(AGAIN, MOVER_HALF);
    await expect(page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem")).toHaveCount(1);
  };
  const withStrobes = await executeOf(AGAIN);
  await removeStrobes();
  // UNDO: Undo gives the page back with its name, its size, its 2 cue stacks and the 2 controls. Cue stack 1 played before the removal, and it does not play now: the output stays. A press on its cell plays it again. Then the operator removes the page again.
  await pressUndo(page);
  await expect(pages.getByRole("tab")).toHaveText(["Page 1", STROBES, "Page 3"]);
  await showPage(pages, STROBES);
  await afterEngine(() => executeOf(AGAIN), "Undo gives back each part of the page").toEqual(withStrobes);
  await toggle(pageTool, false);
  await expect(first, "a cue stack that Undo gives back does not play").toHaveAttribute("aria-pressed", "false");
  await expectHeld(AGAIN, MOVER_HALF);
  await pressAt(grid, 12, 8);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expectOutput(AGAIN, debugAgain, UV_FULL_MOVER_HALF);
  await toggle(pageTool, true);
  await removeStrobes();
  const third = execute.getByRole("button", { name: named("Cue stack 3") });
  /** The page of Cue stack 3 shows: 9 columns, Cue stack 3 on column 9, row 2, Tap on column 1, row 1, and no speed. A press on the cell of Cue stack 3 gives the values of its cue, and the next press gives the output at rest. */
  const playsThird = async (engine: string, debug: Locator) => {
    await expectGrid(grid, 9, 8);
    await expect(cellOf(grid, 9, 2).getByRole("button", { name: named("Cue stack 3") })).toHaveCount(1);
    await expect(cellOf(grid, 1, 1).getByRole("button", { name: "Tap", exact: true })).toHaveCount(1);
    await expect(cellOf(grid, 2, 1).locator("> *")).toHaveCount(0);
    for (const [on, lit] of [[true, MOVER_HALF], [false, REST]] as const) {
      await pressAt(grid, 9, 2);
      await expect(third).toHaveAttribute("aria-pressed", String(on));
      await expectOutput(engine, debug, lit);
    }
  };

  // Name this page, and remove Page 1, which has nothing on it: it goes with one press. The named page is now the only page, with its name, and Cue stack 3 plays on.
  await typeName("Page 2", MOVERS);
  await expectPages(pages, ["Page 1", MOVERS], MOVERS);
  await showPage(pages, "Page 1");
  const commands = await sentBy(page, async () => {
    await removePage("Page 1").click();
    await expectPages(pages, [MOVERS], MOVERS);
  });
  expect(commands.map(nameOf), "a page with nothing on it goes with one press").toEqual(["RemovePage"]);
  await expectHeld(AGAIN, MOVER_HALF);
  await expect(third).toHaveAttribute("aria-pressed", "true");

  // The only page cannot go: Remove page is off and says why, and the engine refuses it from another client.
  await expect(removePage(MOVERS), "Remove page is off for the only page").toHaveAttribute("aria-disabled", "true");
  await expect(removePage(MOVERS)).toHaveAccessibleDescription(ONLY_PAGE);
  await checkLayout(page, "the Page options of the only page");
  expect(await send(AGAIN, { RemovePage: { page: 1 } }), "the engine refuses the removal of the only page").toEqual({ Refused: { reason: "LastPage" } });
  await expectPages(pages, [MOVERS], MOVERS);
  await toggle(pageTool, false);
  await toggle(third, false);
  await expectOutput(AGAIN, debugAgain, REST);
  await playsThird(AGAIN, debugAgain);

  // The desk opens the show file in a new engine: it has the one page with its name, its size and its cells, and only Cue stack 3.
  expect(await request(AGAIN, "RetrySave")).toBe("Accepted");
  const left = testInfo.outputPath("one-page.bossylights");
  copyFileSync(copy, left);
  const { engine: LEFT } = await reopen(left);
  await page.goto(`/?engine=ws://${LEFT}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugLeft = await debugOf(page, device.address);
  await expectPages(pages, [MOVERS], MOVERS);
  expect((await query(LEFT)).cues.map(({ name }) => name), "the show has only Cue stack 3").toEqual(["Cue stack 3"]);
  await playsThird(LEFT, debugLeft);
});

/** The name of each page of the show of STATE-DESIGN with the value of its cue stack at 1/27: 255, 204, 153 and 102. */
const PAGE_LIGHT = { One: 255, Two: 204, Three: 153, Four: 102 } as const;
type LitPage = keyof typeof PAGE_LIGHT;
const LIT_PAGES = Object.keys(PAGE_LIGHT) as LitPage[];
/** The parts of a show file for the pages `names`: each one has its cue stack, the UV wash at its own intensity, on column 1, row 1. */
const pagesShow = (names: LitPage[]) => ({
  looks: names.flatMap((name, at) => stackOf(at + 1, cue(5, 1, [100, 80, 60, 40][LIT_PAGES.indexOf(name)]))),
  execute: names.map((_, at) => ({ look: at + 1, page: at + 1, cell: [1, 1], columns: 1, rows: 1, press: "Toggle", held: "AtOnce", playback: "Button", start: "Now" })),
  pages: names.map((name) => [8, 8, name]),
});

test.describe(() => {
  test.use({
    show: async ({ show }, use) => {
      writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(show, "utf8")), ...pagesShow(LIT_PAGES) }));
      await use(show);
    },
  });
  // STATE-DESIGN (owner, 2026-12-26): the window and the controller keep the page that they show, and not its number. The page has an id, and another client or window can remove and add pages before it.
  // When the page that shows goes, the last page before it shows, else the first page. Undo in the other window shows the page again. A page that comes after an Undo is another page.
  // Each step presses cell 1 1 on the screen and stops the cue stack with the pad at the top left: both have the page that shows, and the DMX has the value of its cue stack.
  test("The window shows page Three and another client removes page Two: page Three stays, a press on cell 1 1 and the pad of the controller play its cue stack at the DMX output, and a page that is added, removed or taken back in another window, or a new engine, changes no page that shows", { tag: ["@STATE-DESIGN"] }, async ({ page, engine, own, show, network, midi }) => {
    const device = await network.plug("Strip");
    await page.goto(`/?engine=ws://${engine}/api`);
    const status = page.getByTestId("status");
    await expect(status).toHaveText("connected");
    expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
    const controller = await midi.plug();
    const execute = page.getByRole("region", { name: "Execute", exact: true });
    const grid = execute.getByRole("grid");
    const pages = execute.getByRole("tablist", { name: "Page", exact: true });
    const addPage = execute.getByRole("button", { name: "Add page", exact: true });
    const pageTool = execute.getByRole("button", { name: "Page options", exact: true });
    const lock = toolsOf(page).getByRole("button", { name: "Lock", exact: true });
    const first = padAt(1, 1);
    /** Another client sends `command`: it is no press in this window. */
    const other = async (command: Command) => expect(await send(engine, command), JSON.stringify(command)).toBe("Accepted");
    /** Execute has the pages `names`, and `name` shows on the screen and on the controller. Cell 1 1 and the pad play and stop its cue stack. */
    const plays = async (names: string[], name: LitPage, where: string) => {
      const [on, key] = [{ ...REST, "1/27": PAGE_LIGHT[name] }, rightKey(names.indexOf(name) + 1)];
      await test.step(where, async () => {
        await expectPages(pages, names, name);
        await expectLeds(controller, { [first]: WHITE_OFF, [key]: "on" }, `${where}: the controller shows page ${name}`);
        await expectHeld(engine, REST);
        await pressAt(grid, 1, 1);
        await expectHeld(engine, on);
        await expectLeds(controller, { [first]: WHITE_RUNS, [key]: "on" }, `${where}: the cue stack of page ${name} plays`);
        controller.tap(first);
        await expectLeds(controller, { [first]: WHITE_OFF, [key]: "on" }, `${where}: the pad stops the cue stack of page ${name}`);
        await expectHeld(engine, REST);
      });
    };
    /** The id of each page in the picture. It is after the columns and the rows, and the type comes from the engine. */
    const ids = async () => (await query(engine)).pages.map((each) => (each as unknown as unknown[])[2]);

    await expectPages(pages, LIT_PAGES, "One");
    await showPage(pages, "Three");
    await other({ RemovePage: { page: 2 } });
    await plays(["One", "Three", "Four"], "Three", "another client removes page Two");
    await other("Undo");
    await plays(LIT_PAGES, "Three", "Undo in the other window");
    expect(await ids(), "a show that opens numbers its pages, and Undo gives a page its old id").toEqual([1, 2, 3, 4]);

    // The controller holds the page too: its button 4 shows page Four, and page Two goes.
    controller.tap(rightKey(4));
    await plays(LIT_PAGES, "Four", "the button 4 of the controller");
    await other({ RemovePage: { page: 2 } });
    await plays(["One", "Three", "Four"], "Four", "page Two goes after a press on the controller");
    await other("Undo");

    // The page that shows goes: the last page before it shows, also when a new page comes. 2 Undo give page Four back, and it shows again.
    await other({ RemovePage: { page: 4 } });
    await plays(["One", "Two", "Three"], "Three", "another client removes page Four, which shows");
    await other("AddPage");
    await plays(["One", "Two", "Three", "Page 4"], "Three", "another client adds a page");
    await other("Undo");
    await other("Undo");
    await plays(LIT_PAGES, "Four", "Undo gives page Four back");

    // Undo of Add page takes the page that shows away. The next Add page makes another page, with an id that no page had.
    await other("AddPage");
    await showPage(pages, "Page 5");
    const before = await ids();
    await other("Undo");
    await plays(LIT_PAGES, "Four", "Undo of Add page");
    await other("AddPage");
    await plays([...LIT_PAGES, "Page 5"], "Four", "another client adds a page after the Undo");
    const after = await ids();
    expect(after.slice(0, 4), "the other pages keep their ids").toEqual(before.slice(0, 4));
    expect(Number(after[4]), "the new page has a new id").toBeGreaterThan(Number(before[4]));
    await other("Undo");

    // Add page in this window: the desk refuses it while Lock is on, and then a page of another client does not show. With Lock off the new page shows, and it stays when another client adds one more.
    await toggle(lock, true);
    await addPage.click();
    await expect(page.getByRole("alert")).toHaveText(LOCKED);
    await toggle(lock, false);
    await other("AddPage");
    await plays([...LIT_PAGES, "Page 5"], "Four", "another client adds a page after a refused Add page here");
    await addPage.click();
    await expectPages(pages, [...LIT_PAGES, "Page 5", "Page 6"], "Page 6");
    await other("AddPage");
    await expectPages(pages, [...LIT_PAGES, "Page 5", "Page 6", "Page 7"], "Page 6");
    for (const _ of [7, 6, 5]) await other("Undo");
    await plays(LIT_PAGES, "Four", "3 Undo of Add page");

    // Remove page in this window shows the page after it, and it stays after Undo in the other window. For the last page the page before it shows.
    /** Presses Remove page of the page `name`, then the same place again. */
    const removeHere = async (name: LitPage) => {
      await showPage(pages, name);
      await toggle(pageTool, true);
      const options = page.getByRole("region", { name: `Options of ${name}`, exact: true });
      await options.getByRole("button", { name: "Remove page", exact: true }).click();
      await options.getByRole("button", { name: `Press again to remove ${name}` }).click();
      await expect(options).toHaveCount(0);
      await toggle(pageTool, false);
    };
    await removeHere("Two");
    await plays(["One", "Three", "Four"], "Three", "this window removes page Two");
    await other("Undo");
    await plays(LIT_PAGES, "Three", "Undo of the removal of this window");
    await removeHere("Four");
    await plays(["One", "Two", "Three"], "Three", "this window removes the last page");
    await other("Undo");

    // A second window shows page Two when it goes. No hand is on that window: it shows page One, and the controller keeps the page of the window where the operator is, also after Undo.
    const second = await page.context().newPage();
    await second.goto(`/?engine=ws://${engine}/api`);
    const there = second.getByRole("region", { name: "Execute", exact: true });
    const pagesThere = there.getByRole("tablist", { name: "Page", exact: true });
    await expectPages(pagesThere, LIT_PAGES, "One");
    /** The second window shows `name`, and the controller has page Three. A press in the second window comes after each message that it sent before, so the engine has them all when the cue stack of `name` plays. */
    const keeps = async (names: string[], name: LitPage, where: string) => {
      await expectPages(pagesThere, names, name);
      for (const on of [{ ...REST, "1/27": PAGE_LIGHT[name] }, REST]) {
        await pressAt(there.getByRole("grid"), 1, 1);
        await expectHeld(engine, on);
      }
      await plays(names, "Three", where);
    };
    await showPage(pagesThere, "Two");
    await showPage(pages, "Three");
    await other({ RemovePage: { page: 2 } });
    await keeps(["One", "Three", "Four"], "One", "another client removes page Two, which the second window shows");
    await other("Undo");
    await keeps(LIT_PAGES, "Two", "Undo gives the second window page Two back");
    await removeHere("Two");
    await keeps(["One", "Three", "Four"], "One", "this window removes page Two, which the second window shows too");
    await other("Undo");
    await keeps(LIT_PAGES, "Two", "Undo of the removal gives the second window page Two back");
    await second.close();

    // The free cell for a new control belongs to its page: it stays selected when page Two goes, and the control comes on page Three. When page Three goes, no cell is selected.
    const free = cellOf(grid, 2, 1);
    const selected = grid.locator('[role="gridcell"][aria-selected="true"]');
    await showPage(pages, "Three");
    await free.click();
    await expect(free).toHaveAttribute("aria-selected", "true");
    await other({ RemovePage: { page: 2 } });
    await expectPages(pages, ["One", "Three", "Four"], "Three");
    await expect(free, "the free cell of page Three stays selected").toHaveAttribute("aria-selected", "true");
    await cellControlsOf(page).getByRole("button", { name: "Tap tempo", exact: true }).click();
    await expect(selected).toHaveCount(0);
    expect((await query(engine)).controls, "Tap is on page Three").toMatchObject([{ page: 2, cell: [2, 1] }]);
    await cellOf(grid, 3, 1).click();
    await expect(selected).toHaveCount(1);
    await other({ RemovePage: { page: 2 } });
    await plays(["One", "Four"], "One", "page Three goes, and the last page before it shows");
    await expect(selected).toHaveCount(0);
    await expect(cellControlsOf(page)).toHaveCount(0);
    await other({ RemovePage: { page: 1 } });
    await plays(["Four"], "Four", "the page that shows goes, and no page is before it");
    for (const _ of [1, 2, 3, 4]) await other("Undo");
    await plays(LIT_PAGES, "Three", "Undo gives page Three back, and it shows again");

    // A new engine at the same address gives the pages the ids 1, 2 and 3 again. The window comes back to the page with its number, and it holds the new id.
    /** The engine ends, `change` runs, and the engine starts again with the show file. The window connects again. */
    const restart = async (change: () => void) => {
      await own.end();
      await expect(status).toHaveText("disconnected");
      change();
      await own.startAgain();
      await page.clock.runFor(RETRY_MS);
      await expect(status).toHaveText("connected");
    };
    await showPage(pages, "Three");
    await other({ RemovePage: { page: 2 } });
    await expectPages(pages, ["One", "Three", "Four"], "Three");
    await afterFile(show, () => JSON.parse(readFileSync(show, "utf8")).pages).toEqual([[8, 8, "One"], [8, 8, "Three"], [8, 8, "Four"]]);
    await restart(() => {});
    expect(await ids(), "the new engine numbers the pages again").toEqual([1, 2, 3]);
    await plays(["One", "Three", "Four"], "Three", "a new engine at the same address");
    await other({ RemovePage: { page: 1 } });
    await plays(["Three", "Four"], "Three", "page One goes in the new engine");

    // The show of the new engine has fewer pages than the number that showed: its last page shows.
    await showPage(pages, "Four");
    await restart(() => writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(show, "utf8")), ...pagesShow(["One"]) })));
    await plays(["One"], "One", "a new engine with 1 page");
  });
});

/** Cue 2 of Cue stack 1 in STACK-NAME: the UV wash at 40%, 102 at 1/27. */
const UV_40: Lit = { ...REST, "1/27": 102 };
/** The new names of Cue stack 1 and Cue stack 2 in STACK-NAME. */
const FRONT = "Front wash";
const BACK = "Mover half";

/** The desk of STACK-NAME: the page, its engine and the debug mode of its output in the UI. */
type NamedDesk = { page: Page; engine: string; debug: Locator };

/**
 * The operator plays the two cue stacks of STACK-NAME from their cells: the cue stack `front` on column 1, row 1 (2 cues, Cue timing), and the cue stack `back` on column 2, row 1.
 * A press on `front` plays Cue 1 (255 at 1/27). Go plays Cue 2 (102 at 1/27). A press on `back` stops `front` and plays its cue, the Mover at 50%. At the end the output is at rest.
 * The list Running shows each cue stack that plays with its name, and no other name.
 */
async function playsNamed({ page, engine, debug }: NamedDesk, front: string, back: string) {
  const grid = page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid");
  const running = page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem");
  const button = (column: number, name: string) => cellOf(grid, column, 1).getByRole("button", { name: named(name) });
  const active = cellOf(grid, 1, 1).getByRole("group", { name: "Active cue", exact: true });
  await expect(running).toHaveCount(0);
  await toggle(button(1, front), true);
  await expect(active).toHaveText("Cue 1");
  await expectOutput(engine, debug, UV_FULL);
  await expect(running).toHaveCount(1);
  await expect(running.filter({ hasText: front })).toHaveCount(1);
  await cellOf(grid, 1, 1).getByRole("button", { name: "Go", exact: true }).click();
  await expect(active).toHaveText("Cue 2");
  await expectOutput(engine, debug, UV_40);
  await toggle(button(1, front), false);
  await expectOutput(engine, debug, REST);
  await toggle(button(2, back), true);
  await expectOutput(engine, debug, MOVER_HALF);
  await expect(running).toHaveCount(1);
  await expect(running.filter({ hasText: back })).toHaveCount(1);
  await toggle(button(2, back), false);
  await expectOutput(engine, debug, REST);
}

// STACK-NAME (FR9.1, DP9.1; reads FR8.1, DP8.1 cues): the Cue stack options have the field "Name". The operator records Cue stack 1 with 2 cues, the UV wash at full and at 40%, and
// sets Cue timing. Then the operator records Cue stack 2, the Mover at 50%. Cue stack 1 plays on Cue 2, and the operator types a new name in the field Name and presses Enter:
// the button, the list Running and the name of the options show the new name, and the cue stack keeps its cue and its output. The operator types a new name for Cue stack 2 and leaves the field.
// Each cell plays the same DMX output as before. The operator saves the show with "Save as…", and a new engine opens a copy of the file: each button is on its cell with its new name,
// and each cell plays the same DMX output as before the save, Cue 1 and Cue 2 of the first cue stack, and the cue of the second.
// The decision for a missing decision, which the test agent adds to DECISIONS.md:
// (A 151) The options of a cue stack have the field "Name", as in the Lab. Type a new name, then press Enter or leave the field, as in each other field of the options.
test("The Cue stack options have the field Name: a new name shows in the cell, in Running and in the options of the cue stack, a new name keeps the output of a cue stack that plays, and each cell plays the same DMX output after save and open. Save as writes a version number. The desk plays the same cues with or without it", { tag: ["@STACK-NAME", "@SHOW-VERSION"] }, async ({ page, engine, clock, network, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP in debug mode. The output is at rest.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);

  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const grid = execute.getByRole("grid");
  const running = page.getByRole("region", { name: "Running", exact: true }).getByRole("listitem");
  /** The button of the cue stack `name` on the cell of `column`, row 1. */
  const button = (column: number, name: string) => cellOf(grid, column, 1).getByRole("button", { name: named(name) });
  const active = cellOf(grid, 1, 1).getByRole("group", { name: "Active cue", exact: true });
  /** The options of the cue stack `name`, in the region at the right edge. */
  const optionsRegion = (name: string) => page.getByRole("region", { name: `Options of ${name}`, exact: true });

  // Record the UV wash at full: Cue stack 1 is on column 1, row 1. Stop it. Then set the UV wash to 40% and press Record in the options of Cue stack 1: it has Cue 2. Set Cue timing.
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  await toggle(button(1, "Cue stack 1"), false);
  await expectOutput(engine, debug, REST);
  await useLayout(page, "Programmer");
  await toggle(programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "UV wash", exact: true }), true);
  await intensityTo(page, 40);
  await expectOutput(engine, debug, UV_40);
  const recording = await optionsOfButton(execute, "Cue stack 1");
  await recording.getByRole("button", { name: "Record Cue 2", exact: true }).click();
  await expect(recording.getByRole("group", { name: "Cue 2", exact: true })).toBeVisible();
  await choose(recording, "Timing", "Cue timing");
  await expectChoice(recording, "Timing", ["Chase timing", "Cue timing"], "Cue timing");
  await closeOptions(execute);
  await expectOutput(engine, debug, REST);

  // Record the Mover at 50%: Cue stack 2 is on column 2, row 1. Stop it.
  await recordCue(page, engine, debug, "Mover", 50, MOVER_HALF);
  await toggle(button(2, "Cue stack 2"), false);
  await expectOutput(engine, debug, REST);

  // Start Cue stack 1 and press Go: Cue 2 plays, and the output sends 102 at 1/27.
  await toggle(button(1, "Cue stack 1"), true);
  await expect(active).toHaveText("Cue 1");
  await cellOf(grid, 1, 1).getByRole("button", { name: "Go", exact: true }).click();
  await expect(active).toHaveText("Cue 2");
  await expectOutput(engine, debug, UV_40);

  // The options of Cue stack 1 have the field Name with its name. The operator types a new name and presses Enter: the options, the button and the list Running show the new name, and the old name is gone.
  const options = await optionsOfButton(execute, "Cue stack 1");
  expect(await options.getByLabel("Name", { exact: true }).count(), "the options of the cue stack have the field Name").toBe(1);
  await expect(options.getByLabel("Name", { exact: true })).toHaveValue("Cue stack 1");
  await options.getByLabel("Name", { exact: true }).fill(FRONT);
  await options.getByLabel("Name", { exact: true }).press("Enter");
  await expect(optionsRegion(FRONT)).toBeVisible();
  await expect(optionsRegion("Cue stack 1")).toHaveCount(0);
  await expect(optionsRegion(FRONT).getByLabel("Name", { exact: true })).toHaveValue(FRONT);
  await expect(button(1, FRONT)).toHaveCount(1);
  await expect(grid.getByRole("button", { name: named("Cue stack 1") })).toHaveCount(0);
  await expect(running).toHaveCount(1);
  await expect(running.filter({ hasText: FRONT })).toHaveCount(1);

  // The new name does not stop or restart the cue stack: its button stays pressed, Cue 2 stays active, and the output keeps 102 at 1/27 after frames of the new name.
  await expect(button(1, FRONT)).toHaveAttribute("aria-pressed", "true");
  await expect(active).toHaveText("Cue 2");
  await clock.advance(await framePeriod(engine));
  await expectOutput(engine, debug, UV_40);
  await expect(active).toHaveText("Cue 2");

  // The options show Cue stack 2 after a press on its button. The operator types a new name and leaves the field: the button and the options show it. Cue stack 1 keeps its new name and its play.
  await button(2, "Cue stack 2").click();
  await expect(optionsRegion("Cue stack 2")).toBeVisible();
  const second = optionsRegion("Cue stack 2").getByLabel("Name", { exact: true });
  await expect(second).toHaveValue("Cue stack 2");
  await second.fill(BACK);
  await second.press("Tab");
  await expect(optionsRegion(BACK)).toBeVisible();
  await expect(optionsRegion("Cue stack 2")).toHaveCount(0);
  await expect(button(2, BACK)).toHaveCount(1);
  await expect(grid.getByRole("button", { name: named("Cue stack 2") })).toHaveCount(0);
  await expect(button(1, FRONT)).toHaveAttribute("aria-pressed", "true");
  await expect(button(2, BACK)).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, UV_40);

  // Stop Cue stack 1. Each cell plays the same DMX output as before the new names: Cue 1 and Cue 2 of the first cue stack, and the cue of the second.
  await closeOptions(execute);
  await toggle(button(1, FRONT), false);
  await expectOutput(engine, debug, REST);
  await playsNamed({ page, engine, debug }, FRONT, BACK);

  // The operator saves the show with "Save as…": the show file gives each cue of a cue stack the new name of its cue stack.
  const saved = testInfo.outputPath("stack-name.bossylights");
  await saveAs(page, saved);
  const { version, ...show } = JSON.parse(readFileSync(saved, "utf8")) as { version?: number; looks: Array<{ look: number; name: string }> };
  expect.soft(Number.isSafeInteger(version), "Save as writes a version number in the show file").toBe(true);
  const rows = show.looks.map(({ look, name }) => `${look} ${name}`).sort();
  expect(rows, "the show file gives each cue its cue stack and its name").toEqual([`1 ${FRONT}`, `1 ${FRONT}`, `2 ${BACK}`]);

  // The desk opens a copy of the show file in a new engine. The output is at rest, and no cue stack runs.
  const copy = testInfo.outputPath("reopened-stack-name.bossylights");
  copyFileSync(saved, copy);
  const { engine: AGAIN } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(AGAIN, debugAgain, REST);
  await expect(running).toHaveCount(0);

  // Each button is on its cell with its new name, and no button has an old name. The options of the first cue stack show its name, Cue 1, Cue 2 and Cue timing.
  await expect(button(1, FRONT)).toHaveCount(1);
  await expect(button(2, BACK)).toHaveCount(1);
  await expect(grid.getByRole("button", { name: /^Cue stack \d/ })).toHaveCount(0);
  await expect(button(1, FRONT)).toHaveAttribute("aria-pressed", "false");
  await expect(button(2, BACK)).toHaveAttribute("aria-pressed", "false");
  const opened = await optionsOfButton(execute, FRONT);
  await expect(opened.getByLabel("Name", { exact: true })).toHaveValue(FRONT);
  for (const cue of ["Cue 1", "Cue 2"]) await expect(opened.getByRole("group", { name: cue, exact: true })).toHaveCount(1);
  await expectChoice(opened, "Timing", ["Chase timing", "Cue timing"], "Cue timing");
  await closeOptions(execute);

  // Each cell plays the same DMX output as before the save.
  await playsNamed({ page, engine: AGAIN, debug: debugAgain }, FRONT, BACK);

  // SHOW-VERSION: open the same show without the version number. Each cue must give the same DMX values again.
  const legacy = testInfo.outputPath("stack-name-without-version.bossylights");
  writeFileSync(legacy, JSON.stringify(show));
  const { engine: OLD } = await reopen(legacy);
  await page.goto(`/?engine=ws://${OLD}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugOld = await debugOf(page, device.address);
  await expectOutput(OLD, debugOld, REST);
  await playsNamed({ page, engine: OLD, debug: debugOld }, FRONT, BACK);
});

/** BEAT-OFFSET: Audio sends kicks 1 s apart, with the tempo number 60. */
const KICK_GAP = 1000;

/** BEAT-OFFSET: 5 kicks, each 0.3 beat after a beat of the grid with no offset, move the grid by half of the distance each: 150, 75, 37.5, 18.75 and 9.375 ms. So after the fifth kick the grid has a beat 300 / 32 ms before the kick. */
const LAST_LEAD = 300 / 32;

/** BEAT-OFFSET: 5 kicks of Audio, 1 s apart, from `first`. */
const kicksFrom = (first: number, count = 5): SourceBeat[] => Array.from({ length: count }, (_, n): SourceBeat => ({ source: "Audio", time: first + n * KICK_GAP, bpm: 60 }));

/**
 * BEAT-OFFSET: Audio sends 5 kicks and then none: a break of 2.7 s after the last kick. `offset` is the Beat offset in ms that the desk has now. The first kick is 0.3 beat after a beat of the grid with no offset,
 * which is the grid that the engine reports, `offset` ms earlier. Rule E reads each kick with no offset: it moves that grid by half of the distance at each kick.
 * In the break the grid that the engine reports has a beat 9.375 ms before the last kick, plus `offset`, and the tempo is 60. It gives the engine time of the last kick.
 */
async function kicksThenBreak(desk: StartDesk, tap: Locator, offset: number): Promise<number> {
  const base = await tapped(desk, tap);
  const first = base.t + ((Math.floor(base.beat) + 2 - base.beat) * 60_000) / base.bpm - offset + 300;
  await giveBeats(desk, kicksFrom(first));
  const last = first + 4 * KICK_GAP;
  await toTime(desk.clock, last + 2700);
  expectGridAt(await tapped(desk, tap), last - LAST_LEAD + offset, 0);
  return last;
}

/**
 * BEAT-OFFSET: the operator taps `button`, which has Start Beat, a quarter beat after a beat of the grid that the engine reports, while Audio sends no kick. `beat` is the engine time of one beat of that grid,
 * and the beats are 1 s apart. The output sends REST until 45 ms before the next beat. The first frame that is not REST sends UV_FULL in all channels, on the next beat or in the frame after, and not before.
 * `during` is an action of the operator while the button waits for its beat. It gives the ms that it moved the grid: the beat that the button waits for moves with the grid.
 */
async function expectStartOnBeat(desk: StartDesk, button: Locator, beat: number, during?: () => Promise<number>) {
  const { engine, clock } = desk;
  const quarter = beat + Math.ceil(((await clock.now()) - beat - KICK_GAP / 4) / KICK_GAP) * KICK_GAP + KICK_GAP / 4;
  await toTime(clock, quarter);
  expect((await litAt(engine)).lit, "the output before the press").toEqual(REST);
  const first = desk.output().length;
  await operated(desk, () => button.click());
  let target = quarter + (3 * KICK_GAP) / 4;
  if (during !== undefined) {
    await toTime(clock, quarter + 100);
    target += await during();
    expect(target, "the beat that the button waits for is still after the press").toBeGreaterThan((await clock.now()) + 100);
  }
  await toTime(clock, target - 45);
  expect((await litAt(engine)).lit, "the output 45 ms before the beat").toEqual(REST);
  await toTime(clock, target + 60);
  expect((await litAt(engine)).lit, "the output after the beat").toEqual(UV_FULL);
  const rows = desk.output().slice(first).map((frame) => ({ t: timeOf(frame), lit: litOf(frame.channels) }));
  const at = rows.findIndex((row) => !isDeepStrictEqual(row.lit, REST));
  expect(at, "the output waited for the beat").toBeGreaterThan(0);
  expect(rows.slice(at).every((row) => isDeepStrictEqual(row.lit, UV_FULL)), "the first frame that is not REST and each frame after it send UV_FULL").toBe(true);
  expect(rows[at].t, "the first frame of the cue stack is not before the beat").toBeGreaterThanOrEqual(target - 0.01);
  expect(rows[at].t - target, "the first frame of the cue stack is on the beat or in the frame after").toBeLessThan(FRAME_MS + 0.01);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expectLit(desk.debug, UV_FULL);
}

/** A Beat offset that the operator types, the offset that the field shows after it, and when the operator types it: before the press on the button, or while the button waits for its beat. */
type OffsetRow = { typed: number; shows: number; when: "before" | "while waiting" };

/** The new offset is a move in ms from the offset before: 0 to 137, 137 to -83, -83 to 200 and so on. A number outside the range takes the nearest end, as in the field Tempo (A 153). */
const OFFSETS: OffsetRow[] = [
  { typed: 137, shows: 137, when: "before" },
  { typed: -83, shows: -83, when: "before" },
  { typed: 250, shows: 200, when: "before" },
  { typed: -250, shows: -200, when: "before" },
  { typed: 1, shows: 1, when: "before" },
  { typed: 150, shows: 150, when: "while waiting" },
  { typed: -150, shows: -150, when: "while waiting" },
  { typed: 137, shows: 137, when: "before" },
];

// BEAT-OFFSET (FR5, DP5 grid; DP9.1 Execute): Execute has the field "Beat offset" beside the choice "Tempo source": in ms from -200 to 200 in steps of 1 ms, 0 at first. A positive value moves the beat grid of the source Audio later.
// Rule E reads each kick with no offset, so a change moves the grid at once, also in a break with no kick, and it changes no tempo.
// The operator records the UV wash at full as Cue stack 1, sets its Start to Beat, types the tempo 60 and selects Audio. Audio sends 5 kicks 1 s apart, each 0.3 beat after a beat of the grid: the grid has a beat 9.375 ms before the last kick.
// Then Audio sends no kick (a break). The operator types a Beat offset, one value after the other: 137, -83, 250 (the field takes 200), -250 (the field takes -200), 1, and then 150 and -150 while Cue stack 1 waits for its beat, and 137 again.
// After each one the grid of the engine has a beat at the beat of the break moved by the offset, with the tempo 60, in the frame of the press. A tap on Cue stack 1 a quarter beat after a beat starts it at the DMX output in the first frame on the next beat
// of the moved grid, and not before. With an offset that the operator types while the button waits, the start moves with the grid.
// With the offset 137, Audio sends 2 more kicks exactly 9.375 ms after a beat of the grid with no offset: rule E moves that grid by half of the distance, and the grid of the engine stays 137 ms later than it. The start of Cue stack 1 follows it.
// The operator saves the show with "Save as…", and a new engine opens it: the field shows 137, the tempo is 60 and the source is Audio. Audio sends 5 kicks and then none, as before: the grid, and the DMX frame in which Cue stack 1 starts, are 137 ms later than the grid with no offset.
// The decision for a missing decision, which the test agent adds to DECISIONS.md:
// (A 153) The field "Beat offset" is a number field as the field "Tempo" (A 131): a whole number of ms from -200 to 200, 0 at first. A number outside the range, or with a fraction, takes the nearest whole number inside the range.
test("Execute has the field Beat offset beside the Tempo source, from -200 ms to 200 ms with the start value 0: a positive value moves the grid of the source Audio later at once, also in a break with no kick, the tempo stays, a button with Start Beat starts in the DMX frame on the next beat of the moved grid, also when the operator types the offset while it waits, and the show file keeps the offset", { tag: ["@BEAT-OFFSET", "@START-AUDIO-SWITCH", "@EXECUTE-LOOK", "@EXECUTE-FILL"] }, async ({ page, engine, clock, frames, network, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  const output = () => frames().filter((frame) => frame.device === device.name);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP in debug mode. The output is at rest. Record the UV wash at full as Cue stack 1, stop it, and set its Start to Beat.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  const stack = execute.getByRole("button", { name: named("Cue stack 1") });
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);
  await setStart(execute, "Cue stack 1", "Beat");

  // The tempo is 60, and the source is Audio.
  const desk: StartDesk = { page, engine, clock, debug, output };
  await openTempo(page);
  const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
  await setField(tempo, 60);
  await afterEngine(async () => (await query(engine)).state.clock.bpm).toBe(60);
  await selectSource(desk, execute, "Audio");
  const tap = tempoControlsOf(page).getByRole("button", { name: "Tap", exact: true });

  // START-AUDIO-SWITCH: the operator turns on the switch Start on audio beats: with it off, Cue stack 1 would start at once while the source is Audio. The show file keeps the switch.
  await turnOnStartOnAudio(desk, execute);

  // Execute has the field Beat offset: its start value is 0, and it has the range from -200 to 200.
  const offset = tempoControlsOf(page).getByRole("spinbutton", { name: "Beat offset", exact: true });
  expect(await offset.count(), "Execute has the field Beat offset").toBe(1);
  await expect(offset).toHaveValue("0");
  await expect(offset).toHaveAttribute("min", "-200");
  await expect(offset).toHaveAttribute("max", "200");

  // Audio sends 5 kicks and then no kick. In the break the grid has a beat 9.375 ms before the last kick, and the tempo is 60. A beat of this grid is `lattice`.
  const last = await kicksThenBreak(desk, tap, 0);
  const lattice = last - LAST_LEAD;

  // With the offset 0 Cue stack 1 starts on the next beat of this grid.
  await expectStartOnBeat(desk, stack, lattice);
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);

  // Each offset: the field shows it, and in the frame of the typing the grid has a beat at `lattice` plus the offset, in the break, with the tempo 60. Cue stack 1 starts on the next beat of that grid.
  let shown = 0;
  for (const row of OFFSETS) {
    const type = async () => {
      await operated(desk, () => setField(offset, row.typed));
      await expect(offset).toHaveValue(String(row.shows));
      expectGridAt(await beatsNow(desk), lattice + row.shows, 0);
      const moved = row.shows - shown;
      shown = row.shows;
      return moved;
    };
    if (row.when === "before") {
      await type();
      await expectStartOnBeat(desk, stack, lattice + shown);
    } else {
      await expectStartOnBeat(desk, stack, lattice + shown, type);
    }
    await toggle(stack, false);
    await expectOutput(engine, debug, REST);
  }
  await expect(tempo).toHaveValue("60");

  // Rule E reads each kick with no offset. The offset is 137. Audio sends 2 more kicks, 1 s apart, 9.375 ms after a beat of the grid with no offset: the first moves that grid by 9.375 / 2 ms, and the second by 9.375 / 4 ms.
  // The grid of the engine stays 137 ms later than it, and the tempo stays 60. Cue stack 1 starts on the next beat of this grid.
  expect(shown, "the offset is 137").toBe(137);
  const sixth = last + Math.ceil(((await clock.now()) + 300 - last) / KICK_GAP) * KICK_GAP;
  await giveBeats(desk, kicksFrom(sixth, 2));
  await toTime(clock, sixth + KICK_GAP + 100);
  const heard = sixth + KICK_GAP - LAST_LEAD / 4 + shown;
  expectGridAt(await tapped(desk, tap), heard, 0);
  await expectStartOnBeat(desk, stack, heard);
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);

  // The operator saves the show with "Save as…". The desk opens a copy of the show file in a new engine. The output is at rest, and Cue stack 1 does not run.
  const saved = testInfo.outputPath("beat-offset.bossylights");
  await saveAs(page, saved);
  const copy = testInfo.outputPath("reopened-beat-offset.bossylights");
  copyFileSync(saved, copy);
  const { engine: AGAIN, clock: clockAgain } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(AGAIN, debugAgain, REST);
  const opened: StartDesk = { page, engine: AGAIN, clock: clockAgain, debug: debugAgain, output };
  await expect(stack).toHaveAttribute("aria-pressed", "false");

  // The show file keeps the Beat offset 137, the source Audio, the tempo 60 and the Start Beat of Cue stack 1.
  await openTempo(page);
  await expect(offset).toHaveValue("137");
  await expectSource(execute, "Audio");
  await expectStartOnAudio(execute, true);
  await expect(tempo).toHaveValue("60");
  await afterEngine(async () => (await query(AGAIN)).state.clock.bpm).toBe(60);
  await expectStartChoice(await optionsOfButton(execute, "Cue stack 1"), "Beat");
  await closeOptions(execute);

  // Audio sends 5 kicks and then none, as before, each 0.3 beat after a beat of the grid with no offset. The grid in the break is 137 ms later than the grid with no offset, with the tempo 60,
  // and Cue stack 1 starts in the first frame on the next beat of that grid: the same DMX output as before the save, relative to the kicks.
  const lastAgain = await kicksThenBreak(opened, tap, 137);
  await expectStartOnBeat(opened, stack, lastAgain - LAST_LEAD + 137);
  await toggle(stack, false);
  await expectOutput(AGAIN, debugAgain, REST);
});

/** The list "Colour" in the Cue stack options: the colour of Cue 1, or one of these names. */
const FROM_CUE = "From Cue 1";
const COLOURS = ["Red", "Orange", "Yellow", "Green", "Cyan", "Blue", "Violet", "Pink", "White"];
const RED_FILL: Rgba = [255, 0, 0, 255];
const BLUE_FILL: Rgba = [0, 0, 255, 255];

/** The list "Colour" in the options of a cue stack. Its name starts with "Colour" and ends with the colour that it shows. A list that is not there fails the test at once. */
async function colourList(options: Locator) {
  const list = options.getByRole("combobox", { name: /^Colour\b/ });
  expect(await list.count(), "the options of the cue stack have the list Colour").toBe(1);
  return list;
}

/** The operator picks `name` in the list "Colour" in the options of a cue stack, or of a mapping, where the first entry is `own`. The list shows it. */
async function pickColour(options: Locator, name: string, own = FROM_CUE) {
  const list = await colourList(options);
  await list.click();
  await expect(options.getByRole("option")).toHaveText([own, ...COLOURS]);
  await options.getByRole("option", { name, exact: true }).click();
  await expect(options.getByRole("option")).toHaveCount(0);
  await expect(list).toContainText(name);
}

/** STACK-COLOUR: the button of a cue stack that is off has the ground of each button that is off, as `Move`, and an edge in the colour of its cue stack. It gives the edge. */
async function edgeOff(button: Locator, where: string): Promise<Rgba> {
  const page = button.page();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const [move] = await coloursOf(page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Move", exact: true }));
  await afterTransitions(page, async () => (await coloursOf(button))[0].ground, `${where}: the button is not filled`).toEqual(move.ground);
  return (await coloursOf(button))[0].edge;
}

/** The edge is blue: the desk can mix blue with white, because blue is dark on the ground of the desk. Its blue part is full and at least 2 times each other part. */
function expectBlueEdge([red, green, blue, alpha]: Rgba, where: string) {
  expect({ blue, alpha }, `${where}: the edge is blue`).toEqual({ blue: 255, alpha: 255 });
  expect(Math.max(red, green) * 2, `${where}: the edge is blue`).toBeLessThanOrEqual(blue);
}

/** The tools of Execute. They are in one line above the grid (EXECUTE-FILL). */
const EXECUTE_TOOLS = ["Move", "Cue stack options", "Page options", "Remove", "Used by"];
/** The least height of a part that the operator presses, in px: the target of the kit. */
const TARGET = 44;

/** The least height of the track of a fader in a cell of 1 by 1, in px, while Cue stack options is on: its height before the rows shared the free space. The owner asks that each target stays at least as large. */
const TRACK = 46;

/** The box of each cell of the grid in the window, row by row. */
const cellBoxes = (grid: Locator) =>
  grid.getByRole("gridcell").evaluateAll((cells) => cells.map((cell) => {
    const { x, y, width, height } = cell.getBoundingClientRect();
    return { x, y, width, height };
  }));

/**
 * EXECUTE-FILL: the operator sees the whole page of Execute, and nothing scrolls: each cell shows in full in the view and in the window, and a press on the centre of a cell hits it.
 * The 5 tools and Tempo are in one line above row 1, and each of them is a full target. It gives the boxes of the cells, row by row.
 */
async function expectWholePage(execute: Locator, where: string) {
  const grid = execute.getByRole("grid");
  const faults = await grid.evaluate((grid) => {
    const SLACK = 1;
    const view = grid.closest("[data-view]")!;
    const pane = view.getBoundingClientRect();
    const faults: string[] = [];
    for (let part: Element = grid; view.contains(part); part = part.parentElement!)
      if (/auto|scroll/.test(getComputedStyle(part).overflowY) && part.scrollHeight > part.clientHeight + SLACK) faults.push(`${part.classList[0]} scrolls`);
    for (const cell of grid.querySelectorAll('[role="gridcell"]')) {
      const { left, top, right, bottom } = cell.getBoundingClientRect();
      const shows = left >= pane.left - SLACK && right <= Math.min(pane.right, window.innerWidth) + SLACK && top >= pane.top - SLACK && bottom <= Math.min(pane.bottom, window.innerHeight) + SLACK;
      if (!shows || !cell.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))) faults.push(`${cell.getAttribute("aria-label")} does not show in full`);
    }
    return faults;
  });
  expect(faults, `${where}: each cell of the page shows in full with no scroll`).toEqual([]);
  const cells = await cellBoxes(grid);
  const tools = await Promise.all([...EXECUTE_TOOLS.map((name) => execute.getByRole("button", { name, exact: true })), tempoOf(execute.page())].map(boxOf));
  const [tops, ends] = [tools.map(({ y }) => y), tools.map(({ y, height }) => y + height)];
  expect(Math.max(...tops), `${where}: the 5 tools and Tempo are in one line`).toBeLessThan(Math.min(...ends));
  expect(Math.max(...ends), `${where}: the tools are above row 1`).toBeLessThanOrEqual(cells[0].y);
  expect(Math.min(...tools.map(({ height }) => height)), `${where}: each tool is a full target`).toBeGreaterThanOrEqual(TARGET);
  return cells;
}

/**
 * EXECUTE-FILL: the operator presses each tool of Execute two times at the same place of the window. The first press turns it on, and the second press turns it off and no other tool on.
 * So the tool stays under the finger, also when the region at the right edge shows its options and makes Execute narrower.
 */
async function expectSecondPressEnds(execute: Locator, where: string) {
  const page = execute.page();
  const tools = [...EXECUTE_TOOLS.map((name) => execute.getByRole("button", { name, exact: true })), tempoOf(page)];
  for (const [at, tool] of tools.entries()) {
    const name = EXECUTE_TOOLS[at] ?? "Tempo";
    const { x, y, width, height } = await boxOf(tool);
    for (const on of [true, false]) {
      await page.mouse.click(x + width / 2, y + height / 2);
      const pressed = await Promise.all(tools.map((each) => each.getAttribute("aria-pressed")));
      expect(pressed, `${where}: the ${on ? "first" : "second"} press at the place of ${name} turns ${on ? "only it on" : "it off, and no other tool on"}`).toEqual(tools.map((_, each) => String(on && each === at)));
    }
  }
}

// STACK-COLOUR (owner, 2026-12-22; product audit): a cue stack has a colour. Its first value comes from the colour in Cue 1, so the operator does nothing.
// The operator records the Mover at full with Red 100% as Cue stack 1. It runs: its button and its mark in Running are filled with red, and the output sends the red of the cue. Off, its button has a red edge.
// Then the operator records the UV wash at full as Cue stack 2. It has no colour in Cue 1: its button is filled with paper, as before.
// In the options of Cue stack 2 the list Colour shows From Cue 1. The operator picks each colour, one after the other: each one fills the button with a colour of its own, the text on it is easy to read, and the output keeps the UV wash at full.
// With From Cue 1 the button is paper again. With Blue the button, the mark in Running and the fader of the cue stack are blue.
// EXECUTE-FILL (owner, 2026-12-22; product audit): the cells of the page share the free space of the view. All 8 rows show with no scroll in the layout Show, also with the region at the right edge open, and the tools are in one line above them.
// The operator moves Cue stack 1 to row 8 and presses it there: the output sends the red of the cue. The controls of the tempo, the list "Control in this cell" and the list of Used by show in the region at the right edge and cover no cell. A second press at the place of a tool turns it off. In a larger window each cell is larger.
// The operator saves the show with "Save as…". The file has only the colour that the operator picked, so Cue stack 1 is in it as in a show from before this item. A new engine opens it: Cue stack 1 is red and Cue stack 2 is blue, and each press gives the same output, also the press in row 8.
test("A cue stack has the colour of its Cue 1: its button has an edge in this colour while it is off, and the button, the mark in Running and the fader are filled with it while it runs. The Cue stack options can change the colour, the text on each colour is easy to read, the DMX output stays, and the show file keeps the colour. All 8 rows of the page show with no scroll, a press on the cue stack in row 8 plays it at the DMX output, and the controls of the tempo cover no cell", { tag: ["@UI-BASE", "@EXECUTE-LOOK", "@STACK-COLOUR", "@EXECUTE-FILL"] }, async ({ page, engine, network, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP in debug mode. The output is at rest.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);

  // Record the Mover at full with Red 100%: Cue stack 1 runs, and its button and its mark in Running are filled with red. Stop it: the output is at rest, and the button has a red edge. Press it: it is filled with red again.
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const grid = execute.getByRole("grid");
  const first = cellOf(grid, 1, 1).getByRole("button", { name: named("Cue stack 1") });
  await recordCue(page, engine, debug, "Mover", 100, MOVER_FULL, MOVER_RED);
  await expectFilled(first, "Cue stack 1", RED_FILL, "after Record");
  await expectOutput(engine, debug, MOVER_RED);
  await toggle(first, false);
  await expectOutput(engine, debug, REST);
  expect(await edgeOff(first, "Cue stack 1 is off"), "the button of Cue stack 1 has a red edge").toEqual(RED_FILL);
  await toggle(first, true);
  await expectFilled(first, "Cue stack 1", RED_FILL, "after a press on the button");
  await expectOutput(engine, debug, MOVER_RED);
  await toggle(first, false);
  await expectOutput(engine, debug, REST);

  // Record the UV wash at full: Cue 1 of Cue stack 2 has no colour, so its button and its mark in Running are filled with paper.
  const second = cellOf(grid, 2, 1).getByRole("button", { name: named("Cue stack 2") });
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  await expectFilled(second, "Cue stack 2", PAPER_FILL, "with no colour in Cue 1");
  await expectOutput(engine, debug, UV_FULL);

  // The list Colour in the options of Cue stack 2 shows From Cue 1. Pick each colour: the button has a colour of its own for each, the check of the layout reads the text on it, and the output does not change.
  const options = await optionsOfButton(execute, "Cue stack 2");
  await expect(await colourList(options)).toContainText(FROM_CUE);
  const fills = [PAPER_FILL];
  for (const name of COLOURS) {
    await pickColour(options, name);
    await afterTransitions(page, async () => (await coloursOf(second))[0].ground, `the button changes with the colour ${name}`).not.toEqual(fills.at(-1));
    fills.push((await coloursOf(second))[0].ground);
    await checkLayout(page, `the colour ${name}`);
    await expectHeld(engine, UV_FULL);
  }
  expect(new Set(fills.map(String)).size, "each colour of the list fills the button with a colour of its own").toBe(fills.length);

  // From Cue 1 gives paper again, and Blue gives blue.
  await pickColour(options, FROM_CUE);
  await expectFilled(second, "Cue stack 2", PAPER_FILL, "with From Cue 1 again");
  await pickColour(options, "Blue");
  await expectFilled(second, "Cue stack 2", BLUE_FILL, "with Blue");
  await expectHeld(engine, UV_FULL);

  // Set Playback to Fader while Cue stack 2 runs: the fader is at 100%, its track is filled with blue and has a blue edge. Set it back to Button.
  await choose(options, "Playback", "Fader");
  const fader = cellOf(grid, 2, 1).getByRole("slider", { name: "Cue stack 2", exact: true });
  await expect(fader).toHaveAttribute("aria-valuenow", "100");
  await afterTransitions(page, async () => (await coloursOf(fader.locator(".k-fader-fill")))[0].ground, "the fader is filled with blue").toEqual(BLUE_FILL);
  const track = (await coloursOf(fader))[0].edge;
  expectBlueEdge(track, "the track of the fader");
  expect((await boxOf(fader)).height, "EXECUTE-FILL: the track of a fader in 1 cell is at least as high as before").toBeGreaterThanOrEqual(TRACK);
  await checkLayout(page, "the fader in blue");
  await expectHeld(engine, UV_FULL);
  await choose(options, "Playback", "Button");
  await expectFilled(second, "Cue stack 2", BLUE_FILL, "as a button again");
  await closeOptions(execute);
  await expectOutput(engine, debug, UV_FULL);

  // Stop Cue stack 2: the output is at rest, and its button has the same blue edge as the track of the fader.
  await toggle(second, false);
  await expectOutput(engine, debug, REST);
  expect(await edgeOff(second, "Cue stack 2 is off"), "the button of Cue stack 2 has the edge of the track of its fader").toEqual(track);

  // EXECUTE-FILL: all 8 rows show with no scroll, and the tools are in one line above them. It is the same with Cue stack options on: the region at the right edge makes Execute narrower.
  const cells = await expectWholePage(execute, "with no tool on");
  await toggle(execute.getByRole("button", { name: "Cue stack options", exact: true }), true);
  await expectWholePage(execute, "with Cue stack options on");
  await closeOptions(execute);
  expect((await boxOf(first)).height, "the button of a cue stack is a full target").toBeGreaterThanOrEqual(TARGET);

  // The operator moves Cue stack 1 to column 1, row 8, and presses it there. Nothing scrolls before a press. The output is at rest before the press and sends the red of the cue after it. A second press stops the cue stack.
  const corner = cellOf(grid, 1, 8);
  const lowest = corner.getByRole("button", { name: named("Cue stack 1") });
  const move = execute.getByRole("button", { name: "Move", exact: true });
  await toggle(move, true);
  await pressInPlace(first);
  await expect(cellOf(grid, 1, 1)).toHaveAttribute("aria-selected", "true");
  await pressInPlace(corner);
  await expect(lowest).toHaveCount(1);
  await expect(move).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
  await pressInPlace(corner);
  await expectFilled(lowest, "Cue stack 1", RED_FILL, "in row 8");
  await expectOutput(engine, debug, MOVER_RED);
  await pressInPlace(corner);
  await expect(lowest).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);

  // Tempo shows the tempo in charge. A press on it shows the controls of the tempo, a press on a free cell in row 8 shows the list "Control in this cell", and Used by shows the cues that refer to a cue stack.
  // Each of them shows in the region at the right edge, because options never open on the grid (rule 6 of the desk, DECISIONS.md): each cell still shows in full and takes its press. The next press closes them, and each cell has its place again. The output does not change.
  await expect(tempoOf(page)).toHaveAccessibleName(new RegExp(`^Tempo\\W*${Math.round((await query(engine)).state.clock.bpm)}$`));
  const usedBy = execute.getByRole("button", { name: "Used by", exact: true });
  for (const { what, panel, opens, closes } of [
    { what: "the controls of the tempo", panel: tempoControlsOf(page), opens: [tempoOf(page)], closes: tempoOf(page) },
    { what: "the list Control in this cell", panel: cellControlsOf(page), opens: [cellOf(grid, 2, 8)], closes: cellOf(grid, 2, 8) },
    { what: "the list of Used by", panel: page.getByRole("region", { name: "Used by Cue stack 2", exact: true }), opens: [usedBy, second], closes: usedBy },
  ]) {
    await expect(panel, `${what}: closed before the press`).toBeHidden();
    for (const press of opens) await pressInPlace(press);
    await expect(panel, `${what}: open after the press`).toBeVisible();
    await expectWholePage(execute, `with ${what}`);
    expect(await page.getByTestId("options-edge").filter({ has: panel }).count(), `${what}: in the region at the right edge`).toBe(1);
    await checkLayout(page, what);
    await pressInPlace(closes);
    await expect(panel, `${what}: closed after the next press`).toBeHidden();
    expect(await cellBoxes(grid), `${what}: each cell has its place again`).toEqual(cells);
  }
  await expectSecondPressEnds(execute, "with 1 page");
  await expectOutput(engine, debug, REST);

  // In a larger window each cell is wider and higher, and all rows show with no scroll. Then the window has its first size again.
  const small = page.viewportSize()!;
  await page.setViewportSize({ width: 1600, height: 1000 });
  const large = await expectWholePage(execute, "in a larger window");
  expect(large.every(({ width, height }, at) => width > cells[at].width && height > cells[at].height), "each cell is wider and higher in a larger window").toBe(true);
  await checkLayout(page, "a larger window");
  await page.setViewportSize(small);

  // The operator saves the show with "Save as…". The show file has one colour: the Blue that the operator picked for Cue stack 2.
  const saved = testInfo.outputPath("stack-colour.bossylights");
  await saveAs(page, saved);
  expect((JSON.parse(readFileSync(saved, "utf8")) as { colours?: unknown }).colours, "the show file has the colour that the operator picked, and no other").toEqual([{ look: 2, colour: { red: 0, green: 0, blue: 65535 } }]);

  // The desk opens a copy of the show file in a new engine. The output is at rest. Cue stack 1 has a red edge, as a cue stack of a show from before this item, and Cue stack 2 has the blue edge.
  const copy = testInfo.outputPath("reopened-stack-colour.bossylights");
  copyFileSync(saved, copy);
  const { engine: AGAIN } = await reopen(copy);
  await page.goto(`/?engine=ws://${AGAIN}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(AGAIN, debugAgain, REST);
  expect(await edgeOff(lowest, "Cue stack 1 after the open"), "the button of Cue stack 1 has a red edge").toEqual(RED_FILL);
  expect(await edgeOff(second, "Cue stack 2 after the open"), "the button of Cue stack 2 has the blue edge").toEqual(track);
  await expect(await colourList(await optionsOfButton(execute, "Cue stack 1"))).toContainText(FROM_CUE);
  await closeOptions(execute);
  await expect(await colourList(await optionsOfButton(execute, "Cue stack 2"))).toContainText("Blue");
  await closeOptions(execute);

  // Each press gives the same output and the same colour as before the save. Cue stack 1 is in row 8.
  for (const [button, name, fill, lit] of [[lowest, "Cue stack 1", RED_FILL, MOVER_RED], [second, "Cue stack 2", BLUE_FILL, UV_FULL]] as const) {
    await toggle(button, true);
    await expectFilled(button, name, fill, "after the open");
    await expectOutput(AGAIN, debugAgain, lit);
    await toggle(button, false);
    await expectOutput(AGAIN, debugAgain, REST);
  }
});

/** The Mover at full with Red 100% under Blackout: its two dimmers are at 0, and its colour stays. */
const MOVER_DARK: Lit = { ...REST, "1/8": 18, "1/16": 255 };
/** The Mover with Red 100% and its two dimmers at `level`. */
const moverAt = (level: number): Lit => ({ ...MOVER_DARK, "1/6": level, "1/14": level });

/** The LED of a pad: the colour of its cue stack at 50% while the cue stack is off, and at 100% while it runs. */
const RED_OFF = `${RED} at 50%`;
const RED_RUNS = `${RED} at 100%`;
const WHITE_OFF = `${WHITE} at 50%`;
const WHITE_RUNS = `${WHITE} at 100%`;

/** Blackout is the button 8 below the pads. */
const BLACKOUT_KEY = lowerKey(8);

/** How long the UI waits before it connects again (`RETRY_MS` in `ui/src/engine.ts`). */
const RETRY_MS = 1000;

/** Checks the LEDs of the controller that are on, by note. Each other LED is off. */
const expectLeds = (controller: Controller, lit: Record<number, string>, where: string) => afterEmitted(controller.leds, "led", controller.lit, where).toEqual(lit);

/** The operator does `act` on the controller, which sends `commands` commands. In virtual time each command runs 1 engine frame, so the engine has run them when its frame count shows it. */
async function onController(engine: string, commands: number, act: () => void) {
  const { frame } = (await query(engine)).state;
  act();
  await afterPicture(engine, ({ state }) => state.frame).toBeGreaterThanOrEqual(frame + commands);
}

/** Checks who holds Blackout in the engine, and then the output `lit`. */
async function expectBlackout(engine: string, latched: boolean, holders: number, lit: Lit) {
  await afterPicture(engine, ({ state }) => state.blackout_hold).toEqual({ latched, holders });
  await expectHeld(engine, lit);
}

/** CONTROLLER-LOAD: how many reads of bytes from the controller the load report has for the midi thread (`GET /load`, field `controller`), or `null` before the first one. */
async function controllerReads(engine: string) {
  const { Load } = (await (await fetch(`http://${engine}/load`)).json()) as { Load: { controller: { count: number } | null } };
  return Load.controller && Load.controller.count;
}

/** The show of the APC-MINI tests: Page 1 has Cue stack 1, the Mover at full with Red 100%, on 2 cells, and Tap. Page 2 has Cue stack 2, the UV wash at full, which has no colour. The output has `universes` universes from universe 1 on. It is at rest, and Page 1 shows. */
async function openForController(page: Page, engine: string, network: Network, universes = 1) {
  const device = await network.plug("Strip");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP at 60 frames a second, in debug mode. The output is at rest.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: universes }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);

  // Record Cue stack 1 and Cue stack 2, and stop each. Put Tap on column 3, row 1 of Page 1. Cue stack 2 goes to column 1, row 1 of the new Page 2, and Cue stack 1 gets 2 columns.
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const grid = execute.getByRole("grid");
  const pages = execute.getByRole("tablist", { name: "Page", exact: true });
  const [mover, uv] = ["Cue stack 1", "Cue stack 2"].map((name) => execute.getByRole("button", { name: named(name) }));
  await recordCue(page, engine, debug, "Mover", 100, MOVER_FULL, MOVER_RED);
  await toggle(mover, false);
  await expectOutput(engine, debug, REST);
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  await toggle(uv, false);
  await putTapTempo(page, 3, 1);
  await execute.getByRole("button", { name: "Add page", exact: true }).click();
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  const [red, plain] = (await query(engine)).buttons.map(({ stack: look }) => look);
  const accepted = async (command: Command) => expect(await send(engine, command), JSON.stringify(command)).toBe("Accepted");
  await accepted({ MoveButton: { stack: plain, page: 2, cell: [1, 1] } });
  await accepted({ SetButtonSize: { stack: red, columns: 2, rows: null } });
  await showPage(pages, "Page 1");
  await expectCells(grid, [[1, 1, "Cue stack 1"], [3, 1, "Tap"]]);
  await expectOutput(engine, debug, REST);
  return { device, debug, execute, grid, pages, mover, red, plain, accepted };
}

// APC-MINI (Q37, Q38, Q39; owner, 2026-12-14 and 2026-12-21): the APC mini mk2 mirrors the page of Execute that shows, and its LEDs follow the desk. The controller of the test is a fake MIDI device (`controller.ts`).
// Page 1 has Cue stack 1, the Mover at full with Red 100%, on 2 cells, and Tap. Page 2 has Cue stack 2, the UV wash at full, which has no colour.
// The operator plugs the controller: the engine sets each LED. A pad shows the colour of its cue stack at 50%, white for a cell with no colour, and the button at the right of Page 1 is on.
// - Pad: a tap on a pad of Cue stack 1 sends the red of the cue to the output, and its 2 pads are at 100%. The other messages of the controller do nothing: a system message, and a note of the drum channel. The next tap stops it.
// - Page: the button 2 at the right shows Page 2 on the screen, and the output stays. The same pad plays Cue stack 2 there. A press on the tab of Page 1 on the screen shows Page 1 on the pads. The pads of a page that is not 8 by 8 are off and do nothing, as the pads on a fader, on an XY pad, on colour palettes and on the speed of a cue stack.
//   A button at the right with no page does nothing. With 7 pages, Shift and the button 6 or 7 at the right change the controller itself, so the page stays. The button 6 without Shift shows Page 6.
// - Layout: the screen shows the layout Outputs. The controller still changes the page and plays Cue stack 2, and the layout Show then has the page of the controller.
// - Windows: a second window of the desk opens on Page 1: the pads show Page 1, and the first window stays on Page 6. The button 2 at the right shows Page 2 in each window.
//   Two presses, on the button 2 and then on the button 1: the engine gets the answer of the second window to the first press only after the second press. Page 1 stays, and the pad plays Cue stack 1 of Page 1.
//   The second window fails on Page 1 and loads itself again. In that time the button 2 at the right shows Page 2: the pads stay on Page 2, the second window comes back with Page 2, and the pad plays Cue stack 2.
// - Beat: two taps on the pad of Tap set the tempo. Cue stack 1 with Start on Beat waits after a press: the output stays at rest, and its LED is bright in the first half of the beat and off in the second half. It starts on the beat of the taps.
// - Blackout: a tap on the button 8 below latches Blackout, and its LED blinks. The next tap ends it. A long press holds Blackout only while the finger is down, and ends a latch.
// - Two pads of one button: the first press starts Cue stack 1 with Flash, and the last release ends it, also when another page shows at that time.
// - Cable: the operator holds the pad and Blackout, and another desk holds Cue stack 2. The USB cable goes: the engine lets go of the pad and of Blackout, and the other desk keeps its hold.
//   The cable comes back: the engine sets each LED again, a release of a press from before does nothing, Shift is not down any more, and a new press works.
// - Faders: Page 3 has Cue stack 1 with a fader of 2 columns and 4 rows, the group master of the UV wash below it, and the group master of the Mover on column 5. The pads of the fader show its level from the bottom.
//   The fader 1 of the controller moves the topmost fader with its left column on column 1: Cue stack 1. The fader 2 does nothing. A position from 0 to 127 is a level from 0 to 255: 64 is 129.
//   Pickup: a fader moves its value only after it got to the value or past it. Until then the output stays, and the guide is on the pads of its column: white at 50% for the position of the fader, and the colour at 100% for the value.
//   A fader at its end stop sends no message for the end stop. After the plug the first messages of the fader 9 from the top are 126 and 125, and it has the Grand Master at 100%.
//   The guide ends when the fader gets to the value, with another fader, with a press and with another page. A change of the value on the screen, another page and the loss of the cable end the pickup.
//   The fader 5 is the group master of the Mover, and the fader 9 is the Grand Master, with its guide on column 8.
//   The faders 2, 3, 4, 6, 7 and 8 each move the same group master after it goes to their column.
//   Page 3 with 9 columns has no pads, but its faders work, with the guide.
// - Trace: `npm run trace` starts while the controller works. From then on it writes each message from the controller with its control, its command and the first DMX frame that has the change, and after it each message to an LED.
//   The test compares it with the messages at the controller and with the frames at the DDP device. The messages from before the trace are not in it.
//   The trace stands still while the controller sends 20000 messages: after that it writes how many messages it missed.
// - Cable: the level of a fader stays at the output while the controller has no cable. After the return the engine does not know the position of the fader: it moves nothing before the pickup.
// - The engine stops: each LED is off. It starts again while the controller has its cable, and with a folder that has a changed MIDI profile: the pad at the top left and the pad at the bottom right have changed places. The pads show Page 1.
//   Then the desk connects again and still shows Page 2: the pads show Page 2, and a press on the pad at the bottom right gives the same output as the pad at the top left did.
// The controller of the test refuses a message that sets an LED to what it shows, so the engine sends only the LEDs that changed.
// CONTROLLER-LOAD: the load report has the work of the midi thread. It is null before the first message of the controller, and its count grows with the presses.
test("The APC mini mk2 mirrors the page of Execute that shows: a pad plays its cue stack at the DMX output and its LED shows the colour of the cue stack, off, waiting on the beat and running. The buttons at the right change the page on the screen, a button below is Blackout, and when the USB cable goes the engine lets go of each held button and sets each LED again after its return. The faders move a cue stack, a group master and the Grand Master after the pickup, with a guide on the pads. The trace follows a press and a move to the LED and to the first DMX frame, and a changed MIDI profile moves a pad", { tag: ["@APC-MINI", "@SMALL-REST", "@CONTROLLER-LOAD"] }, async ({ page, engine, own, network, clock, frames, midi }, testInfo) => {
  const { device, debug, execute, pages, mover, red, plain, accepted } = await openForController(page, engine, network);
  const output = () => frames().filter((frame) => frame.device === device.name);

  // Plug the controller: the engine sets each LED. Page 1 shows on the pads.
  const [first, second, tap] = [padAt(1, 1), padAt(2, 1), padAt(3, 1)];
  const page1 = (stack: string, pad = first) => ({ [pad]: stack, [second]: stack, [tap]: WHITE_OFF, [rightKey(1)]: "on" });
  const page2 = (stack: string, pad = first) => ({ [pad]: stack, [rightKey(2)]: "on" });
  const controller = await midi.plug();
  await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED").toBe(LEDS);
  await expectLeds(controller, page1(RED_OFF), "after the plug");
  await afterEngine(() => controllerReads(engine), "the load report before the first message of the controller").toBeNull();

  // Pad: one write has a system message, a press on the drum channel and the press on the pad, and the release comes in two writes. The output goes from rest to the red of the cue. A tap on the other pad stops it.
  await expectHeld(engine, REST);
  controller.send(0xf0, 0x47, 0x7f, 0x4f, 0x62, 0x00, 0x01, 0x00, 0xf7, 0x99, first, 0x7f, 0x90, first, 0x7f);
  controller.send(0x80, first);
  controller.send(0x00);
  await expectLeds(controller, page1(RED_RUNS), "Cue stack 1 runs");
  await expectFilled(mover, "Cue stack 1", RED_FILL, "after a press on the pad");
  await expectOutput(engine, debug, MOVER_RED);
  controller.tap(second);
  await expectLeds(controller, page1(RED_OFF), "Cue stack 1 is off");
  await expectOutput(engine, debug, REST);
  controller.tap(second);
  await expectLeds(controller, page1(RED_RUNS), "Cue stack 1 runs again");
  await expectOutput(engine, debug, MOVER_RED);
  // The midi thread counts a read after it told the engine each message of it. So a read is in the count for sure only when the engine has done a later press.
  const reads = await controllerReads(engine);
  expect(reads, "the count has the reads of the presses").toBeGreaterThan(0);

  // Page: the button 2 at the right shows Page 2 on the screen and on the pads, and the output stays. The same pad starts and stops Cue stack 2.
  controller.tap(rightKey(2));
  await expectLeds(controller, page2(WHITE_OFF), "Page 2 shows");
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  await expectOutput(engine, debug, MOVER_RED);
  controller.tap(first);
  await expectLeds(controller, page2(WHITE_RUNS), "Cue stack 2 runs");
  await expectOutput(engine, debug, { ...MOVER_RED, ...UV_FULL });
  controller.tap(first);
  await expectLeds(controller, page2(WHITE_OFF), "Cue stack 2 is off");
  await expectOutput(engine, debug, MOVER_RED);
  expect(await controllerReads(engine), "3 more presses give a higher count").toBeGreaterThan(reads!);

  // The operator shows Page 1 on the screen: the pads show it. A page of 9 columns has no pads: each pad is off, and a press on it does nothing before the next press on a button at the right.
  await showPage(pages, "Page 1");
  await expectLeds(controller, page1(RED_RUNS), "Page 1 shows from the screen");
  await accepted({ SetPageSize: { page: 1, columns: 9, rows: 8 } });
  await expectLeds(controller, { [rightKey(1)]: "on" }, "Page 1 has 9 columns");
  controller.tap(first);
  controller.tap(rightKey(2));
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  await expectOutput(engine, debug, MOVER_RED);
  await accepted({ SetPageSize: { page: 1, columns: 8, rows: 8 } });
  controller.tap(rightKey(1));
  await expectLeds(controller, page1(RED_RUNS), "Page 1 has 8 columns again");
  await expectPages(pages, ["Page 1", "Page 2"], "Page 1");
  controller.tap(rightKey(3));
  controller.tap(first);
  await expectLeds(controller, page1(RED_OFF), "Page 1 stays, and Cue stack 1 is off");
  await expectPages(pages, ["Page 1", "Page 2"], "Page 1");
  await expectOutput(engine, debug, REST);

  // Fader, XY pad, colour palettes and the speed of a cue stack: their pads are off, and a press on them does nothing before the next press on a button at the right.
  const { fixture } = (await query(engine)).patch.find(({ name }) => name === "Mover")!;
  await accepted({ SetGroup: { name: "Mover", members: [{ Fixture: { fixture } }] } });
  await accepted({ PutControl: { page: 1, cell: [5, 5], control: { XyPad: { group: "Mover" } } } });
  await accepted({ PutControl: { page: 1, cell: [1, 8], control: { ColourPalettes: { group: "Mover" } } } });
  await accepted({ PutControl: { page: 1, cell: [5, 8], control: { Speed: { stack: red } } } });
  await accepted({ SetPlayback: { stack: red, playback: "Fader" } });
  await expectLeds(controller, { [tap]: WHITE_OFF, [rightKey(1)]: "on" }, "Cue stack 1 has a fader");
  for (const pad of [first, padAt(5, 5), padAt(1, 8), padAt(5, 8)]) controller.tap(pad);
  controller.tap(rightKey(2));
  await expectLeds(controller, page2(WHITE_OFF), "Page 2 shows after the presses on the fader, the XY pad, the colour palettes and the speed");
  await expectOutput(engine, debug, REST);
  controller.tap(rightKey(1));
  await accepted({ SetPlayback: { stack: red, playback: "Button" } });
  await expectLeds(controller, page1(RED_OFF), "Cue stack 1 has a button again");

  // Layout: the screen shows the layout Outputs, which has no Execute. The button 2 at the right shows Page 2 on the pads, and the pad plays Cue stack 2. The layout Show then has Page 2.
  await useLayout(page, "Outputs");
  await afterPicture(engine, (picture) => picture.controller).toMatchObject({ layout: "Outputs", page: 1 });
  controller.tap(rightKey(2));
  await expectLeds(controller, page2(WHITE_OFF), "Page 2 shows while the screen shows Outputs");
  await expectHeld(engine, REST);
  controller.tap(first);
  await expectLeds(controller, page2(WHITE_RUNS), "Cue stack 2 runs while the screen shows Outputs");
  await expectHeld(engine, UV_FULL);
  controller.tap(first);
  await expectLeds(controller, page2(WHITE_OFF), "Cue stack 2 is off while the screen shows Outputs");
  await expectHeld(engine, REST);
  await useLayout(page, "Show");
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  controller.tap(rightKey(1));
  await expectLeds(controller, page1(RED_OFF), "Page 1 shows in the layout Show");

  // Shift: the show gets 7 pages. With Shift down, the buttons 6 and 7 at the right do not change the page, and the pad of Page 1 plays Cue stack 1. Without Shift, the button 6 shows Page 6.
  const seven = Array.from({ length: 7 }, (_, at) => `Page ${at + 1}`);
  for (const _ of seven.slice(2)) await accepted("AddPage");
  controller.press(SHIFT);
  for (const n of [6, 7]) controller.tap(rightKey(n));
  controller.tap(first);
  controller.release(SHIFT);
  await expectLeds(controller, page1(RED_RUNS), "Page 1 stays with Shift down, and Cue stack 1 runs");
  await expectPages(pages, seven, "Page 1");
  await expectOutput(engine, debug, MOVER_RED);
  controller.tap(rightKey(6));
  await expectLeds(controller, { [rightKey(6)]: "on" }, "Page 6 shows");
  await expectPages(pages, seven, "Page 6");

  // Windows: a second window opens on Page 1, and the pads show it. The first window stays on Page 6. A press on the controller shows Page 2 in each window.
  const newWindow = await page.context().newPage();
  /** Once `holds` is on, the messages of the second window wait in `late` and do not go to the engine. */
  const [late, answers]: [Request[], EventEmitter] = [[], new EventEmitter()];
  let holds = false;
  /** The second window connects to the engine after this. */
  let connects = Promise.resolve();
  await newWindow.routeWebSocket(`ws://${engine}/api`, async (client) => {
    await connects;
    const server = client.connectToServer();
    client.onMessage((message) => {
      if (!holds) return server.send(message);
      late.push(JSON.parse(String(message)));
      answers.emit("answer");
    });
  });
  await newWindow.goto(`/?engine=ws://${engine}/api`);
  const newPages = newWindow.getByRole("region", { name: "Execute", exact: true }).getByRole("tablist", { name: "Page", exact: true });
  await expectPages(newPages, seven, "Page 1");
  await expectLeds(controller, page1(RED_RUNS), "the second window shows Page 1");
  await expectPages(pages, seven, "Page 6");
  holds = true;
  controller.tap(rightKey(2));
  for (const each of [pages, newPages]) await expectPages(each, seven, "Page 2");
  await afterEmitted(answers, "answer", () => late, "the second window tells that it shows Page 2").toMatchObject([{ ShowPlace: { page: 2 } }]);

  // The next press shows Page 1. The answer to the press before it comes to the engine now: Page 1 stays, and the pad stops Cue stack 1.
  controller.tap(rightKey(1));
  for (const each of [pages, newPages]) await expectPages(each, seven, "Page 1");
  await expectOutput(engine, debug, MOVER_RED);
  expect(await request(engine, late[0])).toBe("Accepted");

  // The second window fails on Page 1 and loads itself again. Before it connects, the button 2 at the right shows Page 2. The second window comes back with Page 2, and the pad plays Cue stack 2.
  holds = false;
  let goOn = () => {};
  connects = new Promise((resolve) => (goOn = resolve));
  await loadedAgain(newWindow, () => failsAtNextPicture(newWindow, engine));
  controller.tap(rightKey(2));
  await expectPages(pages, seven, "Page 2");
  await expectLeds(controller, page2(WHITE_OFF), "Page 2 shows while the second window loads");
  goOn();
  await expectPages(newPages, seven, "Page 2");
  controller.tap(first);
  await expectLeds(controller, page2(WHITE_RUNS), "Page 2 stays after the second window came back, and Cue stack 2 runs");
  await expectOutput(engine, debug, { ...MOVER_RED, ...UV_FULL });
  controller.tap(first);
  controller.tap(rightKey(1));
  for (const each of [pages, newPages]) await expectPages(each, seven, "Page 1");
  await expectOutput(engine, debug, MOVER_RED);
  await newWindow.close();
  controller.tap(first);
  await expectLeds(controller, page1(RED_OFF), "Cue stack 1 is off again");
  await expectOutput(engine, debug, REST);

  // Beat: two taps on the pad of Tap give 144 beats a minute. Cue stack 1 starts on the next beat after the press, and its LED shows that it waits: bright in the first half of the beat, off in the second half.
  const desk: StartDesk = { page, engine, clock, debug, output };
  await setStart(execute, "Cue stack 1", "Beat");
  await onController(engine, 1, () => controller.tap(tap));
  await clock.advance(TAP_GAP_MS);
  await onController(engine, 1, () => controller.tap(tap));
  const tapped = await beatsNow(desk);
  expect(tapped.bpm, "two taps 25 frames apart on the pad give 144 beats a minute").toBeCloseTo(144, 0);
  await toQuarterBeat(clock, tapped);
  const count = output().length;
  await onController(engine, 2, () => controller.tap(first));
  await expectLeds(controller, page1(RED_RUNS), "Cue stack 1 waits, in the first half of the beat");
  await expectHeld(engine, REST);
  const waits = await beatsNow(desk);
  const beat = nextBeat(waits);
  await toTime(clock, beat - 15_000 / waits.bpm);
  await expectLeds(controller, { [tap]: WHITE_OFF, [rightKey(1)]: "on" }, "Cue stack 1 waits, in the second half of the beat");
  await expectHeld(engine, REST);
  await expectStartIn(desk, count, beat, beat, REST, MOVER_RED);
  await toTime(clock, beat + 45_000 / waits.bpm);
  await expectLeds(controller, page1(RED_RUNS), "Cue stack 1 runs, also in the second half of a beat");
  await expectOutput(engine, debug, MOVER_RED);

  // Blackout: a tap latches it, and the next tap ends it. A long press holds it only while the finger is down, and ends a latch.
  controller.tap(BLACKOUT_KEY);
  await expectBlackout(engine, true, 0, MOVER_DARK);
  await expectLeds(controller, { ...page1(RED_RUNS), [BLACKOUT_KEY]: "blinks" }, "Blackout is latched");
  controller.tap(BLACKOUT_KEY);
  await expectBlackout(engine, false, 0, MOVER_RED);
  await expectLeds(controller, page1(RED_RUNS), "Blackout is off");
  controller.press(BLACKOUT_KEY);
  await expectBlackout(engine, false, 1, MOVER_DARK);
  await clock.advance(LONG_PRESS_MS);
  controller.release(BLACKOUT_KEY);
  await expectBlackout(engine, false, 0, MOVER_RED);
  controller.tap(BLACKOUT_KEY);
  await expectBlackout(engine, true, 0, MOVER_DARK);
  controller.press(BLACKOUT_KEY);
  await expectBlackout(engine, true, 1, MOVER_DARK);
  await clock.advance(LONG_PRESS_MS);
  controller.release(BLACKOUT_KEY);
  await expectBlackout(engine, false, 0, MOVER_RED);
  controller.tap(first);
  await expectLeds(controller, page1(RED_OFF), "Cue stack 1 is off");
  await expectOutput(engine, debug, REST);

  // Two pads: Cue stack 1 has Flash and starts at once. The release of the first pad keeps it, and Page 2 shows. The release of the second pad ends it, and it does not press the pad of Page 2.
  for (const look of [red, plain]) await accepted({ SetButtonPress: { stack: look, press: "Flash" } });
  await accepted({ SetButtonStart: { stack: red, start: "Now" } });
  await onController(engine, 1, () => controller.press(first));
  await expectHeld(engine, MOVER_RED);
  controller.press(second);
  controller.release(first);
  controller.tap(rightKey(2));
  await expectLeds(controller, page2(WHITE_OFF), "Page 2 shows while the pad is held");
  await expectHeld(engine, MOVER_RED);
  await onController(engine, 1, () => controller.release(second));
  await expectHeld(engine, REST);
  controller.tap(rightKey(1));
  await expectLeds(controller, page1(RED_OFF), "Page 1 shows, and Cue stack 1 is off");

  // Cable: the pad of Cue stack 1 and Blackout are held on the controller, and another desk holds Cue stack 2. The cable goes: only Cue stack 2 stays at the output.
  const other = await connect(engine);
  expect(await send(other, { PressButton: { stack: plain } })).toHaveProperty("Started");
  await expectHeld(engine, UV_FULL);
  await onController(engine, 1, () => controller.press(first));
  await expectHeld(engine, { ...MOVER_RED, ...UV_FULL });
  controller.press(BLACKOUT_KEY);
  await expectBlackout(engine, false, 1, MOVER_DARK);
  controller.press(SHIFT);
  await controller.unplug();
  await afterPicture(engine, ({ state }) => ({ holders: state.blackout_hold.holders, plays: state.plays.length })).toEqual({ holders: 0, plays: 1 });
  await expectHeld(engine, UV_FULL);

  // The cable comes back: the engine sets each LED. The releases of the presses from before do nothing. Page 2 shows Cue stack 2, which runs.
  const again = await midi.plug();
  await afterEmitted(again.leds, "led", again.told, "the engine sets each LED again").toBe(LEDS);
  await expectLeds(again, page1(RED_OFF), "after the return of the cable");
  again.release(first);
  again.release(BLACKOUT_KEY);
  again.tap(rightKey(6));
  await expectLeds(again, { [rightKey(6)]: "on" }, "Page 6 shows, because Shift is not down any more");
  again.tap(rightKey(2));
  await expectLeds(again, page2(WHITE_RUNS), "Cue stack 2 runs on Page 2");
  await expectHeld(engine, UV_FULL);
  again.tap(rightKey(1));
  again.press(first);
  await expectLeds(again, page1(RED_RUNS), "a new press works");
  await expectHeld(engine, { ...MOVER_RED, ...UV_FULL });
  again.release(first);
  await expectLeds(again, page1(RED_OFF), "the release ends the new press");
  await expectHeld(engine, UV_FULL);
  other.close();
  await afterPicture(engine, ({ state }) => state.plays.length).toBe(0);
  await expectHeld(engine, REST);

  // Faders: Page 3 gets the fader of Cue stack 1, the group master of the UV wash below it, and the group master of the Mover. The pads show Page 3, with Cue stack 1 at 0%.
  const uvWash = (await query(engine)).patch.find(({ name }) => name === "UV wash")!.fixture;
  await accepted({ SetGroup: { name: "UV", members: [{ Fixture: { fixture: uvWash } }] } });
  for (const [group, cell] of [["UV", [1, 6]], ["Mover", [5, 1]]] as [string, [number, number]][]) {
    await accepted({ AddGroupMaster: { group } });
    await accepted({ PutControl: { page: 3, cell, control: { GroupMaster: { group } } } });
  }
  await accepted({ MoveButton: { stack: red, page: 3, cell: [1, 1] } });
  await accepted({ SetButtonSize: { stack: red, columns: null, rows: 4 } });
  await accepted({ SetPlayback: { stack: red, playback: "Fader" } });
  /** The LEDs of Page 3 with the lower `rows` rows of the fader of Cue stack 1 on. The guide is on column 1 in place of the page. */
  const page3 = (rows: number, guide?: Record<number, string>) => ({
    ...Object.fromEntries((guide === undefined ? [1, 2] : [2]).flatMap((column) => [4, 3, 2, 1].slice(0, rows).map((row) => [padAt(column, row), RED_RUNS]))),
    ...(guide ?? { [padAt(1, 6)]: WHITE_RUNS }),
    [padAt(5, 1)]: WHITE_RUNS,
    [rightKey(3)]: "on",
  });
  again.tap(rightKey(3));
  await expectLeds(again, page3(0), "Page 3 shows, and Cue stack 1 is at 0%");
  await expectPages(pages, seven, "Page 3");

  // Trace: it starts now. The line "start" says that it sees each message from now on.
  const trace = openTrace(engine);
  await trace.written(/ start engine=/);
  const before = { in: again.log.in.length, out: again.log.out.length };
  const traceOfMidi = () => trace.lines().flatMap((line) => line.match(/ (midi .*)$/)?.[1] ?? []);
  /** Waits until the trace has each message of the controller since its start, and checks that it has no other message. */
  const expectAllTraced = async () => {
    for (const way of ["in", "out"] as const) {
      const messages = () => traceOfMidi().flatMap((line) => line.match(new RegExp(`^midi ${way} (\\S+) `))?.[1] ?? []);
      await afterEmitted(trace.changes, "change", messages, `each message ${way} in the trace`).toEqual(again.log[way].slice(before[way]));
    }
  };
  /** Does one press or one move, which gives the LEDs `leds` and the output `lit`. The trace has one line for it, with the number of the first engine frame that has `lit` at the DDP device, and then one line for each message to an LED. */
  const expectTraced = async (act: () => void, bytes: string, control: string, command: string, leds: Record<number, string>, lit: Lit) => {
    await expectAllTraced();
    await clock.now();
    const [{ frame }, frameCount, lineCount, ledCount] = [(await query(engine)).state, output().length, traceOfMidi().length, again.log.out.length];
    act();
    await expectLeds(again, leds, `after ${command}`);
    await expectHeld(engine, lit);
    await clock.now();
    // The device gets one frame for each engine frame.
    const first = output().slice(frameCount).findIndex(({ channels }) => isDeepStrictEqual(litOf(channels), lit));
    expect(first, `a frame with ${JSON.stringify(lit)} after ${command}`).toBeGreaterThanOrEqual(0);
    await afterEmitted(trace.changes, "change", () => traceOfMidi().slice(lineCount).map((line) => line.replace(/^(midi out \S+) control=".+"$/, "$1")), `the trace of ${command}`).toEqual([
      `midi in ${bytes} control="${control}" command=${command} dmx=${frame + 1 + first}`,
      ...again.log.out.slice(ledCount).map((message) => `midi out ${message}`),
    ]);
  };

  // Pickup: the engine does not know the position of the fader before its first move. At 50% it is not at the value 0%: the guide shows, and the output stays at rest. Down to 0% and up to 50% in one write: Cue stack 1 starts.
  const slider = execute.getByRole("slider", { name: "Cue stack 1", exact: true });
  again.move(1, 64);
  await expectLeds(again, page3(0, { [padAt(1, 4)]: WHITE_OFF, [padAt(1, 8)]: RED_RUNS }), "the fader 1 is at 50%, and Cue stack 1 is at 0%");
  await expectOutput(engine, debug, REST);
  again.move(1, 0, 32, 64);
  await expectLeds(again, page3(2), "the fader 1 has Cue stack 1 at 50%");
  await expectOutput(engine, debug, moverAt(129));
  await expect(slider).toHaveAttribute("aria-valuenow", "51");

  // The fader 2 has no fader with its left column on column 2: it does nothing. The fader 1 goes up to 100%.
  again.move(2, 0, 127);
  await expectTraced(() => again.move(1, 127), "b0307f", "Fader 1", `SetFader(stack=${red},level=255)`, page3(4), MOVER_RED);
  again.move(1, 64);
  await expectLeds(again, page3(2), "the fader 1 has Cue stack 1 at 50% again");
  await expectOutput(engine, debug, moverAt(129));

  // The operator moves the fader on the screen to 100%: the fader 1 has it no more. At 63% it does nothing, and from 100% it has Cue stack 1 again.
  await slider.focus();
  await slider.press("End");
  await expectLeds(again, page3(4), "Cue stack 1 is at 100% from the screen");
  await expectOutput(engine, debug, MOVER_RED);
  again.move(1, 80);
  await expectLeds(again, page3(4, { [padAt(1, 3)]: WHITE_OFF, [padAt(1, 1)]: RED_RUNS }), "the fader 1 is at 63%, and Cue stack 1 is at 100%");
  await expectOutput(engine, debug, MOVER_RED);
  again.move(1, 127);
  await expectLeds(again, page3(4), "the fader 1 is at the value of Cue stack 1");
  again.move(1, 64);
  await expectLeds(again, page3(2), "the fader 1 has Cue stack 1 after the change on the screen");
  await expectOutput(engine, debug, moverAt(129));
  again.move(1, 127);
  await expectLeds(again, page3(4), "Cue stack 1 is at 100%");
  await expectOutput(engine, debug, MOVER_RED);

  // Group master and Grand Master: each one is at 100%, and its fader is at 79%. The guide of the fader 9 ends the guide of the fader 5, and a press on a pad of the fader of Cue stack 1 ends it and does nothing else.
  again.move(5, 100);
  await expectLeds(again, { ...page3(4), [padAt(5, 2)]: WHITE_OFF }, "the fader 5 is at 79%, and the group master is at 100%");
  await expectOutput(engine, debug, MOVER_RED);
  again.move(9, 100);
  await expectLeds(again, { ...page3(4), [padAt(8, 1)]: WHITE_RUNS, [padAt(8, 2)]: WHITE_OFF }, "the fader 9 is at 79%, and the Grand Master is at 100%");
  await expectOutput(engine, debug, MOVER_RED);
  again.tap(first);
  await expectLeds(again, page3(4), "a press ends the guide");
  await expectOutput(engine, debug, MOVER_RED);
  again.move(5, 127, 64);
  await expectOutput(engine, debug, moverAt(129));
  again.move(9, 127, 64);
  await expectOutput(engine, debug, moverAt(65));
  for (const n of [5, 9]) again.move(n, 127);
  await expectOutput(engine, debug, MOVER_RED);
  // The group master of the Mover goes to the column of each other fader. The fader of that column gets past its value, and gives it a level of its own.
  for (const n of [2, 3, 4, 6, 7, 8]) {
    await accepted({ PutControl: { page: 3, cell: [n, 8], control: { GroupMaster: { group: "Mover" } } } });
    again.move(n, 0, 127, 10 * n);
    await expectOutput(engine, debug, moverAt(Math.round((10 * n * 255) / 127)));
  }
  await accepted({ PutControl: { page: 3, cell: [5, 1], control: { GroupMaster: { group: "Mover" } } } });
  again.move(5, 0, 127);
  await expectOutput(engine, debug, MOVER_RED);

  // Page: Page 2 has no fader, so the fader 1 does nothing. A pad plays Cue stack 2 there. Back on Page 3 the fader 1 does nothing before it is at 100% again, and Page 1 on the screen ends its guide.
  again.tap(rightKey(2));
  await expectLeds(again, page2(WHITE_OFF), "Page 2 shows while Cue stack 1 is at 100%");
  again.move(1, 20);
  await expectTraced(() => again.press(first), "90387f", "Pad 1, 1", `PressButton(stack=${plain})`, page2(WHITE_RUNS), { ...MOVER_RED, ...UV_FULL });
  again.release(first);
  await expectLeds(again, page2(WHITE_OFF), "Cue stack 2 is off on Page 2");
  await expectOutput(engine, debug, MOVER_RED);
  again.tap(rightKey(3));
  await expectLeds(again, page3(4), "Page 3 shows again");
  again.move(1, 40);
  await expectLeds(again, page3(4, { [padAt(1, 6)]: WHITE_OFF, [padAt(1, 1)]: RED_RUNS }), "the fader 1 is at 31%, and Cue stack 1 is at 100%");
  await expectOutput(engine, debug, MOVER_RED);
  await showPage(pages, "Page 1");
  await expectLeds(again, { [tap]: WHITE_OFF, [rightKey(1)]: "on" }, "Page 1 on the screen ends the guide");
  again.tap(rightKey(3));

  // Page 3 gets 9 columns: its pads are off, and the fader 1 works as before, with its guide.
  await accepted({ SetPageSize: { page: 3, columns: 9, rows: 8 } });
  again.move(1, 64);
  await expectLeds(again, { [padAt(1, 4)]: WHITE_OFF, [padAt(1, 1)]: RED_RUNS, [rightKey(3)]: "on" }, "the fader 1 is at 50%, and Cue stack 1 is at 100% on a page of 9 columns");
  await expectOutput(engine, debug, MOVER_RED);
  again.move(1, 127, 64);
  await expectLeds(again, { [rightKey(3)]: "on" }, "the fader 1 has Cue stack 1 on a page of 9 columns");
  await expectOutput(engine, debug, moverAt(129));
  await accepted({ SetPageSize: { page: 3, columns: 8, rows: 8 } });
  await expectLeds(again, page3(2), "the fader 1 has Cue stack 1 after the change of the page");
  await expectOutput(engine, debug, moverAt(129));

  // Trace: it has each message of the controller since its start, and no other message.
  await expectAllTraced();

  // The trace stands still while the operator presses Shift 10000 times and then shows Page 2. After that each message is in the trace, or in the number of the messages that it missed.
  const [lineCount, ledCount] = [traceOfMidi().length, again.log.out.length];
  const missed = () => traceOfMidi().slice(lineCount).flatMap((line) => line.match(/^midi missed=(\d+) messages$/)?.[1] ?? []).map(Number);
  await trace.late(async () => {
    for (let press = 0; press < 10_000; press += 1) again.send(0x90, SHIFT, 0x7f, 0x80, SHIFT, 0);
    again.tap(rightKey(2));
    await expectLeds(again, page2(WHITE_OFF), "Page 2 shows while the trace stands still");
  });
  again.tap(rightKey(3));
  await expectLeds(again, page3(2), "Page 3 shows while the trace writes again");
  await expectOutput(engine, debug, moverAt(129));
  await afterEmitted(trace.changes, "change", () => traceOfMidi().slice(lineCount).length - missed().length + missed().reduce((sum, count) => sum + count, 0), "the messages in the trace and the messages that it missed").toBe(20_000 + 4 + again.log.out.length - ledCount);
  expect(missed().length, "the lines with the messages that the trace missed").toBeGreaterThan(0);
  expect(await trace.stop()).toBe(0);

  // Cable: it goes, and Cue stack 1 stays at 50%. It comes back: the fader 1 at 16% does nothing, also because its position from before does not count. At 50% it has Cue stack 1 again, and at 0% it stops it.
  await again.unplug();
  await afterPicture(engine, (picture) => picture.controller).toMatchObject({ name: null });
  await expectOutput(engine, debug, moverAt(129));
  const last = await midi.plug();
  await afterEmitted(last.leds, "led", last.told, "the engine sets each LED after the second return").toBe(LEDS);
  await expectLeds(last, page3(2), "Page 3 after the return of the cable");
  last.move(1, 20);
  await expectLeds(last, page3(2, { [padAt(1, 7)]: WHITE_OFF, [padAt(1, 4)]: RED_RUNS }), "the fader 1 is at 16%, and Cue stack 1 is at 50%");
  await expectOutput(engine, debug, moverAt(129));
  last.move(1, 64);
  await expectLeds(last, page3(2), "the fader 1 is at the value of Cue stack 1 after the return");
  last.move(1, 127);
  await expectOutput(engine, debug, MOVER_RED);

  // End stop: the fader 9 is at the top and the Grand Master is at 100%. The operator pulls the fader down: it sends 126 first and never 127, and the output follows.
  last.move(9, 126, 125);
  await expectOutput(engine, debug, moverAt(251));
  await expectLeds(last, page3(4), "the fader 9 has the Grand Master from its end stop");
  last.move(9, 120);
  await expectOutput(engine, debug, moverAt(241));
  last.move(9, 127);
  await expectOutput(engine, debug, MOVER_RED);
  last.move(1, 0);
  await expectLeds(last, page3(0), "Cue stack 1 is at 0%");
  await expectOutput(engine, debug, REST);

  // Cue stack 1 gets its button on Page 1 again.
  await accepted({ SetPlayback: { stack: red, playback: "Button" } });
  await accepted({ SetButtonSize: { stack: red, columns: null, rows: 1 } });
  await accepted({ MoveButton: { stack: red, page: 1, cell: [1, 1] } });

  // The engine stops with Page 2 on the screen: each LED is off.
  last.tap(rightKey(2));
  await expectLeds(last, page2(WHITE_OFF), "Page 2 shows before the engine stops");
  await expectPages(pages, seven, "Page 2");
  expect(await request(engine, "Stop")).toBe("Stopping");
  await expectLeds(last, {}, "the engine stopped");

  // The MIDI profile of the operator: the built-in profile with the pad at the top left and the pad at the bottom right in each other's place.
  const profile: { controls: { name: string; place: [column: number, row: number] }[] } = JSON.parse(readFileSync("crates/midi/profiles/apc-mini-mk2.json", "utf8"));
  const [topLeft, bottomRight] = ["Pad 1, 1", "Pad 8, 8"].map((name) => profile.controls.find((control) => control.name === name)!);
  [topLeft.place, bottomRight.place] = [bottomRight.place, topLeft.place];
  const folder = testInfo.outputPath("midi-profiles");
  mkdirSync(folder);
  writeFileSync(join(folder, "changed.json"), JSON.stringify(profile));
  const moved = padAt(8, 8);

  // The engine starts again with this profile: it finds the controller, and with no desk the pads show Page 1. The desk connects again with Page 2, and the pads follow it.
  // The pad at the top left does nothing. The pad at the bottom right plays Cue stack 2, and its LED shows it.
  const status = page.getByTestId("status");
  await expect(status).toHaveText("disconnected");
  await own.startAgain(folder);
  await afterEmitted(last.leds, "led", last.told, "the new engine sets each LED").toBe(LEDS);
  await expectLeds(last, page1(RED_OFF, moved), "the engine started, and no desk is connected");
  await page.clock.runFor(RETRY_MS);
  await expect(status).toHaveText("connected");
  await expectLeds(last, page2(WHITE_OFF, moved), "the desk is connected again");
  await expectPages(pages, seven, "Page 2");
  await expectHeld(engine, REST);
  last.tap(first);
  last.press(moved);
  await expectLeds(last, page2(WHITE_RUNS, moved), "Cue stack 2 runs in the new engine");
  await expectHeld(engine, UV_FULL);
  last.release(moved);
  await expectLeds(last, page2(WHITE_OFF, moved), "Cue stack 2 is off in the new engine");
  await expectHeld(engine, REST);
});

/** The operator presses `button` with the pointer of its window and holds it. */
async function holdOnScreen(button: Locator) {
  await button.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await boxOf(button);
  await button.page().mouse.move(x + width / 2, y + height / 2);
  await button.page().mouse.down();
}

// REPAIR-PRESSES, Flash stays on: the operator holds Cue stack 1 with Flash on the screen, and the controller shows Page 2 in that time. The release ends what the press began: Cue stack 1, and not the cue stack that is now in this cell.
// - The window loses its engine: the light goes, because the desk lets go. Then the pad holds Cue stack 1, and the old pointer comes up in the new connection: it does not end the hold of the pad.
// - Page 2 has Cue stack 2 in the same cell: Cue stack 1 stays on while the pointer is down, and goes off at the release. It goes off also when the window loses the pointer.
// - Page 2 has nothing in this cell, so the button goes: Cue stack 1 is off after the release, and the desk has no error.
test("hold a Flash button on the screen while the controller shows another page: the release ends the cue stack of the press, also when its cell has another cue stack or none, and an old press ends no new hold after a lost connection", { tag: ["@APC-MINI"] }, async ({ page, engine, network, midi }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let loseEngine = () => {};
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    loseEngine = () => {
      void server.close();
      void client.close();
    };
  });
  const { mover, pages, red, plain, accepted } = await openForController(page, engine, network);
  await accepted({ SetButtonPress: { stack: red, press: "Flash" } });
  const controller = await midi.plug();
  await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED").toBe(LEDS);
  const first = padAt(1, 1);

  await holdOnScreen(mover);
  await expectHeld(engine, MOVER_RED);
  loseEngine();
  await expect(page.getByTestId("status")).not.toHaveText("connected");
  await expectHeld(engine, REST);
  controller.press(first);
  await expectHeld(engine, MOVER_RED);
  await page.clock.runFor(RETRY_MS);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await page.mouse.up();
  await settled(page);
  await expectHeld(engine, MOVER_RED);
  controller.release(first);
  await expectHeld(engine, REST);

  const cases = [
    { has: "Cue stack 2", cell: [1, 1], letsGo: () => page.mouse.up() },
    { has: "Cue stack 2", cell: [1, 1], letsGo: () => page.evaluate(() => void window.dispatchEvent(new Event("blur"))) },
    { has: "nothing", cell: [2, 2], letsGo: () => page.mouse.up() },
  ] as const;
  for (const { has, cell, letsGo } of cases) {
    await accepted({ MoveButton: { stack: plain, page: 2, cell: [...cell] } });
    await holdOnScreen(mover);
    await expectHeld(engine, MOVER_RED);
    controller.tap(rightKey(2));
    await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
    await settled(page);
    if (has !== "nothing") await expectHeld(engine, MOVER_RED);
    await letsGo();
    await settled(page);
    await expectHeld(engine, REST);
    expect(errors, `Page 2 has ${has} in the cell of the button`).toEqual([]);
    await page.mouse.up();
    controller.tap(rightKey(1));
    await expectPages(pages, ["Page 1", "Page 2"], "Page 1");
  }
});

// REPAIR-PRESSES, First release wins: each control that holds Cue stack 1 with Flash is a hand, on the screen, on the controller and in a second window. The Mover is red until the last hand lets go, in each order of the releases.
// - A tap on Blackout and the next one show that the engine did the release of the pad before them.
// - The USB cable goes: the controller lets go only its own hold. It also holds Blackout, which goes at the same moment.
test("hold a Flash cue stack with the screen and with a pad, or in 2 windows: the light stays on until the last control lets go, also when the first one is the controller that loses its cable", { tag: ["@APC-MINI"] }, async ({ page, engine, network, midi }) => {
  const { mover, red, accepted } = await openForController(page, engine, network);
  await accepted({ SetButtonPress: { stack: red, press: "Flash" } });
  const controller = await midi.plug();
  await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED").toBe(LEDS);
  const first = padAt(1, 1);
  const expectHolds = (latched: boolean, holders: number) => afterPicture(engine, ({ state }) => state.blackout_hold).toEqual({ latched, holders });
  /** The engine did all that the controller sent before. */
  const heard = async () => {
    for (const latched of [true, false]) {
      controller.tap(BLACKOUT_KEY);
      await expectHolds(latched, 0);
    }
  };
  const [screenDown, screenUp] = [() => holdOnScreen(mover), () => page.mouse.up().then(() => settled(page))];
  const padDown = () => onController(engine, 1, () => controller.press(first));
  const padUp = async () => {
    controller.release(first);
    await heard();
  };
  const unplug = async () => {
    controller.press(BLACKOUT_KEY);
    await expectHolds(false, 1);
    await controller.unplug();
    await expectHolds(false, 0);
  };
  const second = await page.context().newPage();
  await second.goto(`/?engine=ws://${engine}/api`);
  await expect(second.getByTestId("status")).toHaveText("connected");
  const moverInSecond = second.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: named("Cue stack 1") });
  const [secondDown, secondUp] = [() => holdOnScreen(moverInSecond), () => second.mouse.up().then(() => settled(second))];

  // The 2 presses, and then the 2 releases.
  const orders = [
    [screenDown, padDown, padUp, screenUp],
    [screenDown, padDown, screenUp, padUp],
    [padDown, screenDown, padUp, screenUp],
    [screenDown, secondDown, secondUp, screenUp],
    [screenDown, secondDown, screenUp, secondUp],
    [screenDown, padDown, unplug, screenUp],
  ];
  for (const [down, downToo, up, lastUp] of orders) {
    await down();
    await expectHeld(engine, MOVER_RED);
    await downToo();
    await Promise.all([settled(page), settled(second)]);
    await expectHeld(engine, MOVER_RED);
    await up();
    await expectHeld(engine, MOVER_RED);
    await lastUp();
    await expectHeld(engine, REST);
  }
});

/** The colour Blue of a mapping on the controller. */
const BLUE_OFF = "45 at 50%";
const BLUE_RUNS = "45 at 100%";

/** The settings of a mapping. The first value of each one takes what the MIDI profile, or the function, says. */
const FROM_PROFILE = "From the profile";
const FROM_FUNCTION = "From the function";
const PRESSES = [FROM_PROFILE, "Hybrid", "Toggle", "Flash"];
const READY_LED = [FROM_PROFILE, "Off", "Dim", "Bright"];
const RUNNING_LED = [FROM_PROFILE, "Bright", "Blink"];

/** The region Learn at the right edge. It shows while Learn is on. */
const learnOf = (page: Page) => page.getByRole("region", { name: "Learn", exact: true });

/** The button of a mapping in the list Mappings, for example "Outputs on Below 1" or "Blackout on Shift and Below 1". */
const mappingOf = (page: Page, mapping: string) => learnOf(page).getByRole("list", { name: "Mappings", exact: true }).getByRole("button", { name: mapping, exact: true });

/** With Learn on, the operator presses `target` on the screen: it sends no command, and Learn says what it waits for: a fader for a level, and a button or a pad for the rest. Then the operator does `act` on the controller: the list has `mapping`, and its settings show. */
async function learnOn(target: Locator, mapping: string, act: () => void) {
  const page = target.page();
  const [name, control] = mapping.split(" on ");
  const waits = `${control.startsWith("Fader") ? "Move a fader" : "Press a button or a pad"} on the MIDI controller for ${name}.`;
  const sends = await sentBy(page, async () => {
    await target.click();
    await expect(learnOf(page).getByRole("status")).toHaveText(waits);
  });
  expect(sends, `Learn takes the press for ${mapping}`).toEqual([]);
  act();
  await expect(mappingOf(page, mapping)).toHaveAttribute("aria-pressed", "true");
}

/** Shows the settings of `mapping` in the region Learn. */
async function settingsOf(page: Page, mapping: string) {
  const button = mappingOf(page, mapping);
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  return learnOf(page);
}

// APC-MINI, Learn (Q37; owner, 2026-12-14 and 2026-12-21): the operator gives a control of the MIDI controller another function: press Learn, press the control on the screen, then press or move the control on the controller.
// While Learn is on, a press on a control on the screen that Learn can map does nothing else. The next key or fader that fits gets the mapping, and that press or move does nothing else.
// Without a picked control, the controller works as before. While no controller is connected, the region Learn says so. The show is the show of the test above. Page 2 also has the fader of Cue stack 2 and the group master of the UV wash.
// - Layout: Outputs on the button 1 below. A fader that moves first does not fit. The button shows the layout Outputs, its LED is on while the layout shows, and the output stays.
//   Outputs on the pad 7, 7 is white, or blue with the colour Blue: at 50% while another layout shows, and at 100% while Outputs shows. Shift and the button 6 at the right get no mapping, because they change the controller itself.
// - Cue stack: Cue stack 1 on the pads 5, 5 and 6, 6: the same DMX values as with its button on the screen, on each page, and each LED in the colour of the cue stack.
// - Colour: Blue on the pad 5, 5 changes only its LED. A new colour of the cue stack changes the other pads and not this one. From the function gives the colour of the cue stack again.
// - Ready LED and Running LED: Off, Dim and Bright while the cue stack is off, and Bright and Blink on the beat while it runs. The output stays.
// - Press: each mapping has its own: Hybrid, Toggle or Flash, or the one of the MIDI profile, which is Hybrid. The button of the cue stack keeps its own. Blackout has the same values: a tap latches it with Hybrid and with Toggle, and a long press holds it with Hybrid and with Flash.
// - The other functions: Blackout with Shift, Page 2, Tap, the Grand Master, the fader of Cue stack 2 and the group master of the UV wash. The LED of a control shows what a press on it does at that time, so also with Shift.
//   A mapping replaces the default function of its control on each page: the button 8 below shows Page 2 and is not Blackout. After Remove it is Blackout again. A fader keeps the pickup, with the guide on its column in the colour of the mapping.
// - Held: the release of a control ends its press, also when Shift goes up first and when Remove takes the mapping away. When the cable goes, the engine lets go of each control with a mapping.
//   After the return each mapping has its LED and works, and a fader needs the pickup again. The fader 4 is at its end stop at the bottom: its first messages are 1 and 2, and it starts Cue stack 2.
// - Page: a mapping has the name on the tab of its page: Page 4 has the name Strobes. The operator takes Page 3 out on the screen while the controller shows it: its mapping goes, and Strobes, now the third page, shows on the desk and on the controller.
//   The mapping of Strobes still shows Strobes, and the fader 1 of the controller plays its Cue stack 2. When another desk takes a page out while Learn waits with a page, Learn waits no more, and the next press makes no mapping.
//   When another desk gives a group a new name while Learn waits with its group master, Learn waits no more. The mapping that the group master has follows the new name.
// - One control has one mapping without Shift and one with Shift: a new one replaces the old one. A mapping follows the new name of its layout, and it goes with its layout, its cue stack or its group.
// - Lock: the desk refuses Learn and Remove, and the mappings work. A press on a pad plays its cue stack, also when Learn waits for a control.
// - A picked control goes when Learn goes off, when Arrange or a tool of Execute goes on, which ends Learn, and when the page loads again: the next press on a pad plays its cue stack.
// - The desk keeps at most 128 mappings. Then it refuses the next pick, and each mapping still works and still changes.
// - The engine stops and starts again with a changed MIDI profile: its press is Flash, Ready is bright on a pad, and the pads 6, 6 and 7, 7 have each other's address. The show file has each mapping.
//   The pad 5, 5 has its own settings and keeps them. The mapping of the pad 6, 6 has none, so it takes the ones of the profile, at the new address. The DMX values are the same.
test("Learn gives a control of the APC mini mk2 a function: a layout button, a cue stack, a page, Blackout, Tap, the Grand Master, a fader of a cue stack and a group master. A mapping plays the same DMX values as the control on the screen, and it has its own Press, Colour, Ready LED and Running LED, which change only the LED or the press. The show file keeps the mappings, and a mapping with no settings of its own takes them from the MIDI profile", { tag: ["@APC-MINI", "@UNDO"] }, async ({ page, engine, own, network, clock, frames, midi }, testInfo) => {
  const { device, debug, grid, pages, mover, red, plain, accepted } = await openForController(page, engine, network);
  const uvWash = (await query(engine)).patch.find(({ name }) => name === "UV wash")!.fixture;
  await accepted({ SetGroup: { name: "UV", members: [{ Fixture: { fixture: uvWash } }] } });
  await accepted({ AddGroupMaster: { group: "UV" } });
  await accepted({ PutControl: { page: 2, cell: [3, 1], control: { GroupMaster: { group: "UV" } } } });
  await accepted({ SetPlayback: { stack: plain, playback: "Fader" } });

  const [bar, tools, region] = [barOf(page), toolsOf(page), learnOf(page)];
  const learn = tools.getByRole("button", { name: "Learn", exact: true });
  const layoutButton = (name: string) => bar.getByRole("button", { name, exact: true });
  expect(await learn.count(), "the line under the bar has the button Learn").toBe(1);

  // Learn says that no controller is connected, and after the plug it says what to do.
  await toggle(learn, true);
  await expect(region.getByRole("status")).toHaveText("No MIDI controller is connected.");
  let controller = await midi.plug();
  await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED").toBe(LEDS);
  await expect(region.getByRole("status")).toHaveText("Press a control on the screen.");
  await toggle(learn, false);
  const [first, pad5, pad6, pad7] = [[1, 1], [5, 5], [6, 6], [7, 7]].map(([column, row]) => padAt(column, row));
  const [below1, below2, below7, below8] = [1, 2, 7, 8].map(lowerKey);
  const [ON_PAD_5, ON_PAD_6] = ["Cue stack 1 on Pad 5, 5", "Cue stack 1 on Pad 6, 6"];
  /** The LEDs of Page 1, with the LED `stack` on the 2 pads of Cue stack 1, and `more`. */
  const page1 = (stack: string, more: Record<number, string> = {}) => ({ [first]: stack, [padAt(2, 1)]: stack, [padAt(3, 1)]: WHITE_OFF, [rightKey(1)]: "on", ...more });
  await expectLeds(controller, page1(RED_OFF), "after the plug");
  await recordCommands(page);

  // Layout: Cue stack 1 runs. Learn takes the press on Outputs, and the fader 2 does not fit. The button 1 below gets the mapping, and the layout stays.
  await toggle(mover, true);
  await expectOutput(engine, debug, MOVER_RED);
  await toggle(learn, true);
  await learnOn(layoutButton("Outputs"), "Outputs on Below 1", () => {
    controller.move(2, 10);
    controller.tap(below1);
  });
  await expect(region.getByRole("list", { name: "Mappings", exact: true }).getByRole("button")).toHaveCount(1);
  await expect(layoutButton("Show")).toHaveAttribute("aria-pressed", "true");
  await expectLeds(controller, page1(RED_RUNS), "the layout Show still shows");
  await expect(region.getByRole("radiogroup", { name: "Press", exact: true }), "a layout has no Press").toHaveCount(0);
  await expectChoice(region, "Ready LED", READY_LED, FROM_PROFILE);
  await expectChoice(region, "Running LED", RUNNING_LED, FROM_PROFILE);
  await checkLayout(page, "Learn");

  // The button 1 below shows the layout Outputs, and its LED is on, or it blinks with Blink, while the layout shows. The output stays. This LED has one colour, so Blue does not change it.
  await pickColour(region, "Blue", FROM_FUNCTION);
  for (const [running, led] of [["Bright", "on"], ["Blink", "blinks"]]) {
    await choose(region, "Running LED", running);
    controller.tap(below1);
    await expect(layoutButton("Outputs")).toHaveAttribute("aria-pressed", "true");
    await expectLeds(controller, page1(RED_RUNS, { [below1]: led }), `the layout Outputs shows, with ${running}`);
    await expectHeld(engine, MOVER_RED);
    await toggle(learn, false);
    await expect(region).toHaveCount(0);
    await layoutButton("Show").click();
    await expectLeds(controller, page1(RED_RUNS), "the layout Show shows again");
    await toggle(learn, true);
    await settingsOf(page, "Outputs on Below 1");
  }

  // Ready LED of the button 1 below, while the layout Show shows. This LED has one brightness, so it is on with Dim and with Bright.
  for (const [ready, more] of [["Dim", { [below1]: "on" }], ["Bright", { [below1]: "on" }], ["Off", {}], [FROM_PROFILE, {}]] as const) {
    await choose(region, "Ready LED", ready);
    await expectLeds(controller, page1(RED_RUNS, more), `the layout Show shows, with the Ready LED ${ready}`);
  }

  // Outputs on the pad 7, 7 too: Shift and the button 6 at the right change the controller itself, so Learn still waits after them. A layout has no colour, so the pad is white. Blue changes only its LED.
  await learnOn(layoutButton("Outputs"), "Outputs on Pad 7, 7", () => {
    controller.press(SHIFT);
    controller.tap(rightKey(6));
    controller.release(SHIFT);
    controller.tap(pad7);
  });
  await expectLeds(controller, page1(RED_RUNS, { [pad7]: WHITE_OFF }), "the pad 7, 7 has the layout Outputs");
  await pickColour(region, "Blue", FROM_FUNCTION);
  await expectLeds(controller, page1(RED_RUNS, { [pad7]: BLUE_OFF }), "the pad 7, 7 has the colour Blue");
  await toggle(learn, false);
  controller.tap(pad7);
  await expect(layoutButton("Outputs")).toHaveAttribute("aria-pressed", "true");
  await expectLeds(controller, page1(RED_RUNS, { [pad7]: BLUE_RUNS, [below1]: "blinks" }), "the layout Outputs shows after a press on the pad 7, 7");
  await expectHeld(engine, MOVER_RED);
  await layoutButton("Show").click();
  await toggle(learn, true);
  await settingsOf(page, "Outputs on Pad 7, 7");
  await region.getByRole("button", { name: "Remove", exact: true }).click();
  await expectLeds(controller, page1(RED_RUNS), "the pad 7, 7 has no mapping");

  // Cue stack: Learn takes the press on its button, so it still runs. The pads 5, 5 and 6, 6 show its red.
  await learnOn(mover, ON_PAD_5, () => controller.tap(pad5));
  await learnOn(mover, ON_PAD_6, () => controller.tap(pad6));
  await expectHeld(engine, MOVER_RED);
  await expectLeds(controller, page1(RED_RUNS, { [pad5]: RED_RUNS, [pad6]: RED_RUNS }), "Cue stack 1 runs, and 2 pads have a mapping");
  // UNDO: Undo takes the last mapping away and ends Learn, and the output stays. Then the operator learns it again.
  await pressUndo(page);
  await expect(region).toHaveCount(0);
  await expect(learn).toHaveAttribute("aria-pressed", "false");
  await expectLeds(controller, page1(RED_RUNS, { [pad5]: RED_RUNS }), "Undo took the mapping of the pad 6, 6 back");
  await expectHeld(engine, MOVER_RED);
  await toggle(learn, true);
  await learnOn(mover, ON_PAD_6, () => controller.tap(pad6));
  await toggle(learn, false);
  controller.tap(pad5);
  await expectLeds(controller, page1(RED_OFF, { [pad5]: RED_OFF, [pad6]: RED_OFF }), "Cue stack 1 is off after a press on the pad 5, 5");
  await expect(mover).toHaveAttribute("aria-pressed", "false");
  await expectOutput(engine, debug, REST);
  controller.tap(pad6);
  await expectLeds(controller, page1(RED_RUNS, { [pad5]: RED_RUNS, [pad6]: RED_RUNS }), "Cue stack 1 runs after a press on the pad 6, 6");
  await expectOutput(engine, debug, MOVER_RED);

  // The pads keep their mapping on Page 2.
  const page2 = (stack: string, more: Record<number, string> = {}) => ({ [padAt(3, 1)]: WHITE_RUNS, [rightKey(2)]: "on", [pad5]: stack, [pad6]: stack, ...more });
  controller.tap(rightKey(2));
  await expectLeds(controller, page2(RED_RUNS), "Page 2 shows");
  controller.tap(pad5);
  await expectLeds(controller, page2(RED_OFF), "Cue stack 1 is off, from Page 2");
  await expectOutput(engine, debug, REST);
  controller.tap(rightKey(1));
  await expectPages(pages, ["Page 1", "Page 2"], "Page 1");

  // Colour: Blue on the pad 5, 5. The other pads stay red, and the same press gives the same DMX values. With Learn on and no picked control, the controller works.
  await toggle(learn, true);
  const pads = (stack: string, own: string | undefined) => page1(stack, { ...(own !== undefined && { [pad5]: own }), [pad6]: stack });
  await settingsOf(page, ON_PAD_5);
  await pickColour(region, "Blue", FROM_FUNCTION);
  await expectLeds(controller, pads(RED_OFF, BLUE_OFF), "the pad 5, 5 has the colour Blue");
  await expectHeld(engine, REST);
  controller.tap(pad5);
  await expectLeds(controller, pads(RED_RUNS, BLUE_RUNS), "Cue stack 1 runs, and the pad 5, 5 is blue");
  await expectHeld(engine, MOVER_RED);

  // The cue stack gets the colour Green: the pads with the inherited colour follow it. From the function gives this colour to the pad 5, 5 too.
  const [GREEN_RUNS, green] = ["21 at 100%", { red: 0, green: 65535, blue: 0 }];
  await accepted({ SetStackColour: { stack: red, colour: green } });
  await expectLeds(controller, pads(GREEN_RUNS, BLUE_RUNS), "Cue stack 1 has the colour Green");
  await pickColour(region, FROM_FUNCTION, FROM_FUNCTION);
  await expectLeds(controller, pads(GREEN_RUNS, GREEN_RUNS), "the pad 5, 5 has the colour of Cue stack 1 again");
  await pickColour(region, "Blue", FROM_FUNCTION);
  await accepted({ SetStackColour: { stack: red, colour: null } });
  await expectLeds(controller, pads(RED_RUNS, BLUE_RUNS), "Cue stack 1 has the colour of its Cue 1 again");
  await expectHeld(engine, MOVER_RED);

  // Running LED: with Blink, the pad 5, 5 is bright in the first half of each beat and off in the second half while the cue stack runs. The other pads stay bright, and the output stays.
  const desk: StartDesk = { page, engine, clock, debug, output: () => frames().filter((frame) => frame.device === device.name) };
  await choose(region, "Running LED", "Blink");
  await toQuarterBeat(clock, await beatsNow(desk));
  await expectLeds(controller, pads(RED_RUNS, BLUE_RUNS), "Blink, in the first half of the beat");
  await expectHeld(engine, MOVER_RED);
  const now = await beatsNow(desk);
  await toTime(clock, nextBeat(now) - 15_000 / now.bpm);
  await expectLeds(controller, pads(RED_RUNS, undefined), "Blink, in the second half of the beat");
  await expectHeld(engine, MOVER_RED);
  await choose(region, "Running LED", "Bright");
  await expectLeds(controller, pads(RED_RUNS, BLUE_RUNS), "Bright, in the second half of the beat");
  controller.tap(pad5);
  await expectHeld(engine, REST);

  // Ready LED: only the pad 5, 5 changes while the cue stack is off.
  for (const [ready, led] of [["Off", undefined], ["Bright", BLUE_RUNS], ["Dim", BLUE_OFF]] as const) {
    await choose(region, "Ready LED", ready);
    await expectLeds(controller, pads(RED_OFF, led), `the Ready LED ${ready}`);
    await expectHeld(engine, REST);
  }

  // Press: a tap and a long press on the pad 5, 5 for each value. The profile says Hybrid.
  await expectChoice(region, "Press", PRESSES, FROM_PROFILE);
  const longMs = LONG_PRESS_MS + (await framePeriod(engine));
  const presses = [[FROM_PROFILE, true, false], ["Hybrid", true, false], ["Flash", false, false], ["Toggle", true, true]] as const;
  for (const [press, tapStays, holdStays] of presses) {
    await setPress(region, press);
    await expectChoice(region, "Press", PRESSES, press);
    const stop = async () => {
      controller.tap(pad5);
      await expectHeld(engine, REST);
    };
    await onController(engine, tapStays ? 1 : 2, () => controller.tap(pad5));
    await expectHeld(engine, tapStays ? MOVER_RED : REST);
    if (tapStays) await stop();
    controller.press(pad5);
    await expectHeld(engine, MOVER_RED);
    await clock.advance(longMs);
    controller.release(pad5);
    await expectHeld(engine, holdStays ? MOVER_RED : REST);
    if (holdStays) await stop();
    // The button of the cue stack keeps its Hybrid: a tap on its pad of the page starts it, and the next tap stops it.
    for (const lit of [MOVER_RED, REST]) {
      controller.tap(first);
      await expectHeld(engine, lit);
    }
  }

  // The other functions, while Cue stack 1 runs: each press on the screen and each press or move on the controller only makes the mapping.
  controller.tap(pad5);
  await expectHeld(engine, MOVER_RED);
  await learnOn(bar.getByRole("button", { name: /^Blackout/ }), "Blackout on Shift and Below 1", () => {
    controller.press(SHIFT);
    controller.tap(below1);
    controller.release(SHIFT);
  });
  await learnOn(pages.getByRole("tab", { name: "Page 2", exact: true }), "Page 2 on Below 8", () => controller.tap(below8));
  await learnOn(cellOf(grid, 3, 1).getByRole("button", { name: "Tap", exact: true }), "Tap on Below 2", () => controller.tap(below2));
  await learnOn(bar.getByRole("slider", { name: "Grand Master", exact: true }), "Grand Master on Fader 3", () => {
    controller.tap(below8);
    controller.move(3, 0);
  });
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  await expectBlackout(engine, false, 0, MOVER_RED);
  await learnOn(cellOf(grid, 1, 1).getByRole("slider", { name: "Cue stack 2", exact: true }), "Cue stack 2 on Fader 4", () => controller.move(4, 0));
  await learnOn(cellOf(grid, 3, 1).getByRole("slider", { name: "Group master of UV", exact: true }), "Group master of UV on Fader 5", () => controller.move(5, 0));
  // Learn waits with the group master of UV, and another desk gives UV the name Wash and then UV again.
  await cellOf(grid, 3, 1).getByRole("slider", { name: "Group master of UV", exact: true }).click();
  await expect(region.getByRole("status")).toContainText("Group master of UV");
  await accepted({ RenameGroup: { from: "UV", to: "Wash" } });
  await expect(region.getByRole("status")).toHaveText("Press a control on the screen.");
  await expect(mappingOf(page, "Group master of Wash on Fader 5")).toHaveCount(1);
  await accepted({ RenameGroup: { from: "Wash", to: "UV" } });
  await expectLeds(controller, page2(RED_RUNS, { [pad5]: BLUE_RUNS, [below8]: "on" }), "Page 2 shows, and the button 8 below shows it");
  await expectHeld(engine, MOVER_RED);

  // The Grand Master on the fader 3: before the pickup the guide is on column 3, with the value in the colour of the mapping.
  await settingsOf(page, "Grand Master on Fader 3");
  await pickColour(region, "Blue", FROM_FUNCTION);
  await toggle(learn, false);
  controller.tap(rightKey(1));
  const all1 = (more: Record<number, string> = {}) => ({ ...pads(RED_RUNS, BLUE_RUNS), ...more });
  await expectLeds(controller, all1(), "Page 1 shows");
  controller.move(3, 100);
  await expectLeds(controller, all1({ [padAt(3, 1)]: BLUE_RUNS, [padAt(3, 2)]: WHITE_OFF }), "the fader 3 is at 79%, and the Grand Master is at 100%");
  await expectOutput(engine, debug, MOVER_RED);
  controller.move(3, 127, 64);
  await expectLeds(controller, all1(), "the fader 3 has the Grand Master");
  await expectOutput(engine, debug, moverAt(129));
  controller.move(3, 127);
  await expectOutput(engine, debug, MOVER_RED);

  // The fader 4 is the fader of Cue stack 2, and the fader 5 is the group master of the UV wash, also while Page 1 shows.
  controller.move(4, 0, 127);
  await expectOutput(engine, debug, { ...MOVER_RED, ...UV_FULL });
  controller.move(5, 127, 64);
  await expectOutput(engine, debug, { ...MOVER_RED, "1/27": 129 });
  controller.move(5, 127);
  controller.move(4, 32);
  await expectOutput(engine, debug, { ...MOVER_RED, "1/27": 64 });
  controller.move(4, 0);
  await expectOutput(engine, debug, MOVER_RED);

  // Blackout with Shift: a tap latches it, and its LED blinks while Shift is down. Without Shift the button 1 below shows the layout Outputs.
  controller.press(SHIFT);
  controller.tap(below1);
  await expectBlackout(engine, true, 0, MOVER_DARK);
  await expectLeds(controller, all1({ [below1]: "blinks" }), "Blackout is latched, and Shift is down");
  controller.release(SHIFT);
  await expectLeds(controller, all1(), "Blackout is latched, and Shift is up");
  await expect(layoutButton("Show")).toHaveAttribute("aria-pressed", "true");
  controller.press(SHIFT);
  controller.tap(below1);
  controller.release(SHIFT);
  await expectBlackout(engine, false, 0, MOVER_RED);

  // Tap: two taps on the button 2 below give 144 beats a minute.
  await onController(engine, 1, () => controller.tap(below2));
  await clock.advance(TAP_GAP_MS);
  await onController(engine, 1, () => controller.tap(below2));
  expect((await beatsNow(desk)).bpm, "two taps 25 frames apart on the button 2 below give 144 beats a minute").toBeCloseTo(144, 0);

  // Press of Blackout: a tap and a long press with Shift for each value. The LED blinks while Blackout is on.
  await toggle(learn, true);
  await settingsOf(page, "Blackout on Shift and Below 1");
  await expectChoice(region, "Press", PRESSES, FROM_PROFILE);
  controller.press(SHIFT);
  for (const [press, tapStays, holdStays] of presses) {
    await setPress(region, press);
    await expectChoice(region, "Press", PRESSES, press);
    const stop = async () => {
      controller.tap(below1);
      await expectBlackout(engine, false, 0, MOVER_RED);
    };
    await onController(engine, tapStays ? 1 : 2, () => controller.tap(below1));
    await expectBlackout(engine, tapStays, 0, tapStays ? MOVER_DARK : MOVER_RED);
    if (tapStays) await stop();
    controller.press(below1);
    await expectBlackout(engine, holdStays, holdStays ? 0 : 1, MOVER_DARK);
    await expectLeds(controller, all1({ [below1]: "blinks" }), `the button 1 below holds Blackout with ${press}`);
    await clock.advance(longMs);
    controller.release(SHIFT);
    controller.release(below1);
    await expectBlackout(engine, holdStays, 0, holdStays ? MOVER_DARK : MOVER_RED);
    controller.press(SHIFT);
    if (holdStays) await stop();
    await expectLeds(controller, all1(), `Blackout is off with ${press}`);
  }

  // Cable: the operator holds Blackout with Flash and the pad 5, 5 with Flash. The cable goes: the engine lets go of both.
  await setPress(region, "Flash");
  await settingsOf(page, ON_PAD_5);
  controller.tap(pad5);
  await expectHeld(engine, REST);
  await setPress(region, "Flash");
  controller.press(pad5);
  await expectHeld(engine, MOVER_RED);
  controller.press(below1);
  await expectBlackout(engine, false, 1, MOVER_DARK);
  await controller.unplug();
  await expectBlackout(engine, false, 0, REST);

  // The cable comes back: each mapping has its LED, and the releases from before do nothing. The fader 3 needs the pickup again.
  controller = await midi.plug();
  await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED after the return of the cable").toBe(LEDS);
  await expectLeds(controller, pads(RED_OFF, BLUE_OFF), "after the return of the cable");
  controller.release(below1);
  controller.release(pad5);
  await setPress(region, "Toggle");
  controller.tap(pad5);
  await expectLeds(controller, all1(), "Cue stack 1 runs after the return of the cable");
  await expectBlackout(engine, false, 0, MOVER_RED);
  controller.move(3, 100);
  await expectLeds(controller, all1({ [padAt(3, 1)]: BLUE_RUNS, [padAt(3, 2)]: WHITE_OFF }), "the fader 3 has no pickup after the return of the cable");
  await expectHeld(engine, MOVER_RED);
  controller.move(3, 127, 64);
  await expectHeld(engine, moverAt(129));
  controller.move(3, 127);
  await expectHeld(engine, MOVER_RED);
  controller.move(4, 1, 2, 10);
  await expectHeld(engine, { ...MOVER_RED, "1/27": 20 });
  controller.move(4, 0);
  await expectHeld(engine, MOVER_RED);

  // The operator holds the pad 6, 6 with Flash, and Remove takes its mapping away. The release still ends the press. Then the pad gets its mapping again.
  controller.tap(pad5);
  await expectHeld(engine, REST);
  await settingsOf(page, ON_PAD_6);
  await setPress(region, "Flash");
  controller.press(pad6);
  await expectHeld(engine, MOVER_RED);
  await region.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(mappingOf(page, ON_PAD_6)).toHaveCount(0);
  await expectHeld(engine, MOVER_RED);
  controller.release(pad6);
  await expectLeds(controller, page1(RED_OFF, { [pad5]: BLUE_OFF }), "the pad 6, 6 has no mapping");
  await expectHeld(engine, REST);
  await learnOn(mover, ON_PAD_6, () => controller.tap(pad6));
  controller.tap(pad5);
  await expectHeld(engine, MOVER_RED);

  // Remove: the button 8 below is Blackout again, and it does not show Page 2.
  await settingsOf(page, "Page 2 on Below 8");
  await region.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(mappingOf(page, "Page 2 on Below 8")).toHaveCount(0);
  controller.tap(below8);
  await expectBlackout(engine, true, 0, MOVER_DARK);
  await expectLeds(controller, all1({ [below8]: "blinks" }), "the button 8 below is Blackout again");
  controller.tap(below8);
  await expectBlackout(engine, false, 0, MOVER_RED);
  await expectPages(pages, ["Page 1", "Page 2"], "Page 1");

  // Page: Page 4 has the name Strobes and the fader of Cue stack 2, and 3 pages have a mapping with the name on their tab. Page 3 goes on the screen while the controller shows it: Strobes shows on the desk and on the controller, and the output stays.
  for (const _ of ["Page 3", "Page 4"]) await accepted("AddPage");
  await accepted({ SetPageName: { page: 4, name: "Strobes" } });
  await accepted({ MoveButton: { stack: plain, page: 4, cell: [1, 1] } });
  for (const [name, control, key] of [["Page 2", "Below 7", below7], ["Page 3", "Pad 7, 7", pad7], ["Strobes", "Below 8", below8]] as const) {
    await learnOn(pages.getByRole("tab", { name, exact: true }), `${name} on ${control}`, () => controller.tap(key));
  }
  controller.tap(pad7);
  await expectPages(pages, ["Page 1", "Page 2", "Page 3", "Strobes"], "Page 3");
  await toggle(page.getByRole("button", { name: "Page options", exact: true }), true);
  await page.getByRole("region", { name: "Options of Page 3", exact: true }).getByRole("button", { name: "Remove page", exact: true }).click();
  const left = ["Page 1", "Page 2", "Strobes"];
  await expectPages(pages, left, "Strobes");
  const strobes = { [pad5]: BLUE_RUNS, [pad6]: RED_RUNS, [below8]: "on", [rightKey(3)]: "on" };
  await expectLeds(controller, strobes, "Page 3 went, and Strobes shows");
  await expectHeld(engine, MOVER_RED);

  // The buttons 7 and 8 below show Page 2 and Strobes, and the fader 1 plays Cue stack 2 there. The pad 7, 7 has no mapping.
  for (const [key, name] of [[below7, "Page 2"], [below8, "Strobes"]] as const) {
    controller.tap(key);
    await expectPages(pages, left, name);
  }
  controller.move(1, 0, 127);
  await expectOutput(engine, debug, { ...MOVER_RED, ...UV_FULL });
  controller.move(1, 0);
  await expectOutput(engine, debug, MOVER_RED);
  await toggle(learn, true);
  for (const [mapping, count] of [["Page 2 on Below 7", 1], ["Strobes on Below 8", 1], ["Strobes on Pad 7, 7", 0]] as const) await expect(mappingOf(page, mapping)).toHaveCount(count);

  // Learn waits with Strobes, and another desk takes Page 2 out: two presses on the pad 5, 5 stop and start Cue stack 1, and make no mapping.
  await pages.getByRole("tab", { name: "Strobes", exact: true }).click();
  await expect(region.getByRole("status")).toContainText("Strobes");
  await accepted({ RemovePage: { page: 2 } });
  await expectPages(pages, ["Page 1", "Strobes"], "Strobes");
  await expect(region.getByRole("status")).toHaveText("Press a control on the screen.");
  for (const lit of [REST, MOVER_RED]) {
    controller.tap(pad5);
    await expectHeld(engine, lit);
  }
  await expect(mappingOf(page, "Page 2 on Below 7")).toHaveCount(0);
  controller.tap(rightKey(1));
  await expectPages(pages, ["Page 1", "Strobes"], "Page 1");

  // The stored layout Band takes the button 1 below from Outputs, and Blackout with Shift stays. The mapping follows the new name Club, and it goes with the layout.
  await accepted({ StoreLayout: { name: "Band", columns: 12, rows: 8, regions: [{ view: "Execute", at: [1, 1, 9, 8] }, { view: "Running", at: [10, 1, 3, 8] }] } });
  await learnOn(layoutButton("Band"), "Band on Below 1", () => controller.tap(below1));
  await expect(mappingOf(page, "Outputs on Below 1")).toHaveCount(0);
  await expect(mappingOf(page, "Blackout on Shift and Below 1")).toHaveCount(1);
  await accepted({ RenameLayout: { from: "Band", to: "Club" } });
  await expect(mappingOf(page, "Club on Below 1")).toHaveCount(1);
  await toggle(learn, false);
  controller.tap(below1);
  await expect(layoutButton("Club")).toHaveAttribute("aria-pressed", "true");
  await expectLeds(controller, all1({ [below1]: "on" }), "the layout Club shows");
  await expectHeld(engine, MOVER_RED);
  await layoutButton("Show").click();
  await accepted({ RemoveLayout: { name: "Club" } });

  // Cue stack 2 and the group go, with their mappings, while the fader 4 plays Cue stack 2. The Mover stays.
  // UNDO: Undo gives the group back, and then Cue stack 2 with its cell, its fader and its mapping. It does not play, so the output stays, and the fader 4 plays it again. Then both go again.
  const before = await executeOf(engine);
  const removeBoth = async () => {
    controller.move(4, 0, 127);
    await expectOutput(engine, debug, { ...MOVER_RED, ...UV_FULL });
    await accepted({ RemoveStack: { stack: plain } });
    await accepted({ RemoveGroup: { name: "UV" } });
    await expectOutput(engine, debug, MOVER_RED);
  };
  await removeBoth();
  for (const _ of ["the group", "Cue stack 2"]) await pressUndo(page);
  await afterEngine(() => executeOf(engine), "Undo gives back Cue stack 2 and the group, with their mappings").toEqual(before);
  await expectHeld(engine, MOVER_RED);
  await removeBoth();
  await toggle(learn, true);
  const kept = [ON_PAD_5, ON_PAD_6, "Blackout on Shift and Below 1", "Tap on Below 2", "Grand Master on Fader 3", "Strobes on Below 8"];
  await expect(region.getByRole("list", { name: "Mappings", exact: true }).getByRole("button")).toHaveCount(kept.length);
  for (const mapping of kept) await expect(mappingOf(page, mapping)).toHaveCount(1);
  await expectHeld(engine, MOVER_RED);

  // Lock while Learn waits for a control: two presses on the pad 1, 1 stop and start Cue stack 1, and make no mapping.
  const lock = tools.getByRole("button", { name: "Lock", exact: true });
  await layoutButton("Patch").click();
  await expect(region.getByRole("status")).toContainText("Patch");
  await toggle(lock, true);
  for (const lit of [REST, MOVER_RED]) {
    controller.tap(first);
    await expectHeld(engine, lit);
  }

  // The desk refuses Remove and Learn, and a mapping still plays its cue stack.
  await settingsOf(page, ON_PAD_6);
  await region.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(region.getByRole("alert")).toContainText("locked");
  await expect(mappingOf(page, ON_PAD_6)).toHaveCount(1);
  await toggle(learn, false);
  await learn.click();
  await expect(tools.getByRole("alert")).toContainText("locked");
  await expect(learn).toHaveAttribute("aria-pressed", "false");
  controller.tap(pad6);
  await expectLeds(controller, pads(RED_OFF, BLUE_OFF), "a press on the pad 6, 6 while Lock is on");
  await expectOutput(engine, debug, REST);
  await toggle(lock, false);

  // A picked control goes when Learn goes off, when another tool ends Learn, and when the page loads again. The next press on a pad of Cue stack 1 plays it, and makes no mapping.
  const { mappings } = await query(engine);
  expect(mappings).toHaveLength(kept.length);
  /** The other tool goes on, and Learn goes off. Then the other tool goes off. */
  const other = async (tool: Locator) => {
    await toggle(tool, true);
    await expect(learn).toHaveAttribute("aria-pressed", "false");
    await toggle(tool, false);
  };
  const [runs, isOff] = [[MOVER_RED, [RED_RUNS, BLUE_RUNS]], [REST, [RED_OFF, BLUE_OFF]]] as const;
  for (const [how, leave, [lit, led]] of [
    ["Learn goes off", () => toggle(learn, false), runs],
    ["Arrange goes on", () => other(tools.getByRole("button", { name: "Arrange", exact: true })), isOff],
    ["Move goes on", () => other(page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Move", exact: true })), runs],
    ["the page loads again", async () => void (await page.reload()), isOff],
  ] as const) {
    await toggle(learn, true);
    await layoutButton("Patch").click();
    await expect(region.getByRole("status")).toContainText("Patch");
    await leave();
    await expect(page.getByTestId("status")).toHaveText("connected");
    controller.tap(first);
    await expectLeds(controller, pads(led[0], led[1]), `a press on the pad 1, 1 after ${how}`);
    await expectHeld(engine, lit);
    expect((await query(engine)).mappings, `the mappings after ${how}`).toEqual(mappings);
  }

  // The desk has 128 mappings, with the ones of another controller: it refuses the next pick, so a press on the pad 1, 1 plays Cue stack 1. A mapping that the desk has still changes.
  for (let n = mappings.length + 1; n <= 128; n += 1) await accepted({ MapControl: { profile: "Another controller", control: `Key ${n}`, shift: false, action: "TapTempo", press: null, colour: null, ready: null, running: null } });
  const { mappings: all } = await query(engine);
  expect(all).toHaveLength(128);
  await toggle(learn, true);
  await layoutButton("Patch").click();
  await expect(region.getByRole("alert")).toHaveText("The desk has at most 128 mappings.");
  for (const [lit, led] of [runs, isOff]) {
    controller.tap(first);
    await expectLeds(controller, pads(led[0], led[1]), "a press on the pad 1, 1 while the desk has 128 mappings");
    await expectHeld(engine, lit);
  }
  await settingsOf(page, ON_PAD_5);
  for (const [ready, led] of [["Bright", BLUE_RUNS], ["Dim", BLUE_OFF]] as const) {
    await choose(region, "Ready LED", ready);
    await expectLeds(controller, pads(RED_OFF, led), `the Ready LED ${ready} while the desk has 128 mappings`);
  }
  expect((await query(engine)).mappings, "the mappings after the refused pick").toEqual(all);
  await toggle(learn, false);

  // The engine stops and starts again with the changed MIDI profile. The show file has each mapping.
  const profile: { press: string; pad_led: { states: { ready: string } }; controls: { name: string; address: unknown }[] } = JSON.parse(readFileSync("crates/midi/profiles/apc-mini-mk2.json", "utf8"));
  expect(profile.press, "the press of the built-in profile").toBe("Hybrid");
  profile.press = "Flash";
  profile.pad_led.states.ready = "Bright";
  const [six, seven] = ["Pad 6, 6", "Pad 7, 7"].map((name) => profile.controls.find((control) => control.name === name)!);
  [six.address, seven.address] = [seven.address, six.address];
  const folder = testInfo.outputPath("midi-profiles");
  mkdirSync(folder);
  writeFileSync(join(folder, "changed.json"), JSON.stringify(profile));
  expect(await request(engine, "Stop")).toBe("Stopping");
  await expectLeds(controller, {}, "the engine stopped");
  await own.startAgain(folder);
  await afterEmitted(controller.leds, "led", controller.told, "the new engine sets each LED").toBe(LEDS);
  expect((await query(engine)).mappings, "the mappings of the show file").toEqual(all);
  const again = (own: string) => ({ ...page1(RED_RUNS), [padAt(3, 1)]: WHITE_RUNS, [pad5]: own, [pad7]: RED_RUNS });
  await expectLeds(controller, again(BLUE_OFF), "Ready of the changed profile, and the pad 5, 5 with its own Ready LED");
  await expectHeld(engine, REST);

  // The pad at the new address has the press Flash of the profile. The pad 5, 5 keeps its Toggle. Both play the same DMX values as before.
  controller.press(pad7);
  await expectHeld(engine, MOVER_RED);
  controller.release(pad7);
  await expectHeld(engine, REST);
  controller.tap(pad5);
  await expectLeds(controller, again(BLUE_RUNS), "Cue stack 1 runs in the new engine");
  await expectHeld(engine, MOVER_RED);
  controller.tap(pad5);
  await expectHeld(engine, REST);

  // The desk connects again: the region Learn shows the settings of each mapping.
  await page.clock.runFor(RETRY_MS);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await toggle(learn, true);
  for (const [mapping, press, ready, running, colour] of [
    [ON_PAD_5, "Toggle", "Dim", "Bright", "Blue"],
    [ON_PAD_6, FROM_PROFILE, FROM_PROFILE, FROM_PROFILE, FROM_FUNCTION],
  ]) {
    await settingsOf(page, mapping);
    await expectChoice(region, "Press", PRESSES, press);
    await expectChoice(region, "Ready LED", READY_LED, ready);
    await expectChoice(region, "Running LED", RUNNING_LED, running);
    await expect(await colourList(region)).toContainText(colour);
  }
});

// APC-PROGRAMMER (owner, 2026-12-11 and 2026-12-14; desk layout rounds 2 and 3): while the layout Programmer shows, the whole APC mini mk2 is a control surface for it. The engine holds the selection and the attribute, so the screen and the controller show the same ones, and a press on either follows the same rules.
// The show is the one of the APC-MINI tests, with the group Matrix of the 4 lines of the LED Matrix. The buttons of the Fixture selection are the group and then the fixtures: 1 Matrix, 2 Mover, 3 Haze, 4 UV wash, 5 Ball, 6 Strobe, 7 to 10 the lines.
// The button 1 below has the layout Outputs from Learn, and with Shift the button 2 at the right has the layout Show.
// - The layout Programmer shows: only the button 1 at the right is on, because Intensity shows. A press on a pad starts no cue stack, and the button 1 below does not show Outputs.
// - Group: the button 1 below selects the 4 lines on the screen, and the button of each selected fixture is on. With Shift down, the buttons below are the buttons 9 to 16. A press on the line 4 takes it out, and then Matrix is not selected any more. A second press on Matrix clears the selection.
// - Mover: the operator selects it on the controller and sets its intensity on the screen. The LED of Record is on while the programmer holds a value.
// - Attribute: the button 2 at the right shows Colour on the screen, and a press on Position on the screen puts the button 3 on.
// - After a value, the next press selects only its own fixture. A press on the screen adds to the selection of the controller.
// - Record: the new cue stack plays the Mover at full, the output stays, and nothing is selected or held.
// - The group goes: its lines stay selected, and each button below moves one place. A line that goes leaves the selection.
// - Shift and the button 2 at the right show the layout Show: the pads and the buttons have the page of Execute and the functions from Learn again.
/** The LEDs of the buttons with these notes are on. */
const on = (...notes: number[]) => Object.fromEntries(notes.map((note) => [note, "on"]));

/** Makes the group Matrix of the 4 lines of the LED Matrix. */
async function matrixOf(engine: string, accepted: (command: Command) => Promise<void>) {
  const lines = [1, 2, 3, 4].map((n) => `LED Matrix line ${n}`);
  const numbers = (await query(engine)).patch.filter(({ name }) => lines.includes(name)).map(({ fixture }) => fixture);
  await accepted({ SetGroup: { name: "Matrix", members: numbers.map((fixture) => ({ Fixture: { fixture } })) } });
  return { lines, numbers };
}

test("While the layout Programmer shows, the buttons at the right of the APC mini mk2 select the attribute and press Record, and the buttons below select the groups and the fixtures of the Fixture selection, with Shift for the next 8. The screen and the LEDs show the same selection and the same attribute, and the cue stack that Record makes keeps the DMX values. Each window shows the new cue stack until the programmer holds a value again", { tag: ["@APC-MINI", "@APC-PROGRAMMER", "@SMALL-REST", "@RECORD-RESULT-ALL"] }, async ({ page, engine, network, midi }) => {
  const { debug, execute, pages, accepted } = await openForController(page, engine, network);
  const { lines, numbers } = await matrixOf(engine, accepted);
  const profile = { profile: "APC mini mk2", press: null, colour: null, ready: null, running: null };
  await accepted({ MapControl: { ...profile, control: "Below 1", shift: false, action: { Layout: { name: "Outputs" } } } });
  await accepted({ MapControl: { ...profile, control: "Right 2", shift: true, action: { Layout: { name: "Show" } } } });

  const buttons = page.getByRole("region", { name: "Fixture selection", exact: true });
  const button = (name: string) => buttons.getByRole("button", { name, exact: true });
  /** The groups and the fixtures `names` are selected on the screen, and no other. */
  const expectSelected = async (names: string[], where: string) => {
    for (const name of names) await expect(button(name), `${name} is selected ${where}`).toHaveAttribute("aria-pressed", "true");
    await expect(buttons.locator('[aria-pressed="true"]'), `only ${names.join(", ") || "nothing"} is selected ${where}`).toHaveCount(names.length);
  };
  const expectShown = (layout: string) => expect(barOf(page).getByRole("button", { name: layout, exact: true })).toHaveAttribute("aria-pressed", "true");
  const [first, matrix, two, four, record] = [padAt(1, 1), lowerKey(1), lowerKey(2), lowerKey(4), rightKey(8)];
  const page1 = { [first]: RED_OFF, [padAt(2, 1)]: RED_OFF, [padAt(3, 1)]: WHITE_OFF, ...on(rightKey(1)) };

  const controller = await midi.plug();
  await expectLeds(controller, page1, "the layout Show shows");
  await useLayout(page, "Programmer");
  await expectLeds(controller, on(rightKey(1)), "the layout Programmer shows Intensity");

  // Group: the pad does nothing. The button of the group selects its 4 lines: the lines 1 and 2 are the buttons 7 and 8, and with Shift the lines 3 and 4 are the buttons 1 and 2.
  controller.tap(first);
  controller.tap(matrix);
  await expectSelected(["Matrix", ...lines], "after a press on its button of the controller");
  await expectLeds(controller, on(rightKey(1), matrix, lowerKey(7), lowerKey(8)), "Matrix is selected");
  await expectHeld(engine, REST);
  controller.press(SHIFT);
  await expectLeds(controller, on(matrix, two), "Matrix is selected and Shift is down");
  controller.tap(two);
  await expectLeds(controller, on(matrix), "the line 4 is not selected and Shift is down");
  controller.release(SHIFT);
  await expectLeds(controller, on(rightKey(1), lowerKey(7), lowerKey(8)), "the lines 1 to 3 are selected");
  await expectSelected(lines.slice(0, 3), "after a press on the line 4");
  controller.tap(matrix);
  await expectSelected(["Matrix", ...lines], "after a press on Matrix again");
  controller.tap(matrix);
  await expectLeds(controller, on(rightKey(1)), "the second press on Matrix clears the selection");
  await expectSelected([], "after the second press on Matrix");

  // Mover: the controller selects it, and its fader on the screen sets it to full.
  controller.tap(two);
  await expectSelected(["Mover"], "after a press on its button of the controller");
  await expectLeds(controller, on(rightKey(1), two), "the Mover is selected");
  await intensityTo(page, 100);
  await expectHeld(engine, MOVER_FULL);
  await expectLeds(controller, on(rightKey(1), record, two), "the programmer holds a value");

  // Blackout: Shift and the button 1 at the right. Its LED blinks while Shift is down, and the next press ends Blackout.
  controller.press(SHIFT);
  controller.tap(rightKey(1));
  await expectBlackout(engine, true, 0, REST);
  await expectLeds(controller, { ...on(record), [rightKey(1)]: "blinks" }, "Blackout is latched and Shift is down");
  controller.tap(rightKey(1));
  await expectBlackout(engine, false, 0, MOVER_FULL);
  controller.release(SHIFT);
  await expectLeds(controller, on(rightKey(1), record, two), "Blackout is off");

  // Attribute: the button 2 at the right shows Colour, and a press on the screen shows Position.
  controller.tap(rightKey(2));
  await expect(programmerOf(page).getByRole("slider", { name: "Red", exact: true })).toHaveCount(1);
  await expect(programmerOf(page).getByRole("slider", { name: "Intensity", exact: true })).toHaveCount(0);
  await showFader(page, "Pan");
  await expectLeds(controller, on(rightKey(3), record, two), "the screen shows Position");

  // The next press after a value starts a new selection. The screen adds the Ball, and Shift and the button 2 add the line 4.
  await afterPicture(engine, ({ programmer }) => programmer).toMatchObject({ applied: true });
  controller.tap(four);
  await expectSelected(["UV wash"], "after the value of the Mover");
  await toggle(button("Ball"), true);
  await expectLeds(controller, on(rightKey(3), record, four, lowerKey(5)), "the screen selects the Ball");
  controller.press(SHIFT);
  controller.tap(two);
  controller.release(SHIFT);
  await expectSelected(["UV wash", "Ball", lines[3]], "after a press on the line 4 with Shift");

  // Record: the cue stack plays the value, and the programmer holds nothing. A second window shows the programmer too: each window has the line of the new cue stack (RECORD-RESULT-ALL).
  const other = await page.context().newPage();
  await other.goto(`/?engine=ws://${engine}/api`);
  await useLayout(other, "Programmer");
  const newStacks = ([[page, "first"], [other, "second"]] as const).map(([each, where]) => ({ where, line: programmerOf(each).getByRole("group", { name: "New cue stack", exact: true }) }));
  const expectNoLine = async (when: string) => {
    for (const { where, line } of newStacks) await expect(line, `the ${where} window has no line New cue stack ${when}`).toHaveCount(0);
  };
  await expectNoLine("before Record");
  controller.tap(record);
  await expectLeds(controller, on(rightKey(3)), "Record clears the selection and the programmer");
  await expectSelected([], "after Record on the controller");
  await expectHeld(engine, MOVER_FULL);
  for (const { where, line } of newStacks) {
    await expect(line, `the ${where} window shows the new cue stack after Record on the controller`).toHaveCount(1);
    await expect(line.getByLabel("Name", { exact: true })).toHaveValue("Cue stack 3");
    await expect(line).toContainText("Page 1, column 4, row 1");
  }

  // A value in the second window takes the line away in both windows. It does not come back when the programmer releases the value.
  controller.tap(two);
  await expectSelected(["Mover"], "for a value in the second window");
  await showFader(other, "Pan");
  await programmerOf(other).getByRole("slider", { name: "Pan", exact: true }).press("End");
  await expectLeds(controller, on(rightKey(3), record, two), "the programmer holds the value of the second window");
  await expectNoLine("while the programmer holds a value");
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expectHeld(engine, MOVER_FULL);
  await expectNoLine("after Release");
  await other.close();
  await expectLeds(controller, on(rightKey(3), two), "Release keeps the selection, and the next press starts a new one");

  // The group goes: its lines are the buttons 6 to 9 now. The line 1 goes: the lines 2 to 4 are the buttons 6 to 8, and a press on the button 6 takes the line 2 out.
  controller.tap(matrix);
  await expectSelected(["Matrix", ...lines], "before the group goes");
  await accepted({ RemoveGroup: { name: "Matrix" } });
  await expectLeds(controller, on(rightKey(3), ...[6, 7, 8].map(lowerKey)), "the group goes and its lines stay selected");
  await expectSelected(lines, "after the group goes");
  await accepted({ Unpatch: { fixture: numbers[0] } });
  await expectSelected(lines.slice(1), "after the line 1 goes");
  controller.tap(lowerKey(6));
  await expectLeds(controller, on(rightKey(3), lowerKey(7), lowerKey(8)), "the line 2 is not selected");

  // Shift and the button 2 at the right show the layout Show, with Cue stack 3 on the next free cell. It plays the values of Record: a press on its pad stops it, and the next press starts it.
  controller.press(SHIFT);
  controller.tap(rightKey(2));
  controller.release(SHIFT);
  await expectShown("Show");
  const pad = padAt(4, 1);
  await expectLeds(controller, { ...page1, [pad]: WHITE_RUNS }, "Cue stack 3 runs in the layout Show");
  await expect(execute.getByRole("button", { name: named("Cue stack 3") })).toHaveAttribute("aria-pressed", "true");
  for (const [led, lit] of [[WHITE_OFF, REST], [WHITE_RUNS, MOVER_FULL]] as const) {
    controller.tap(pad);
    await expectLeds(controller, { ...page1, [pad]: led }, "a press on the pad of Cue stack 3");
    await expectOutput(engine, debug, lit);
  }
  controller.tap(rightKey(2));
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  controller.tap(matrix);
  await expectShown("Outputs");
});

/**
 * The number of the colour of each pad in Colour, from the top left. The columns are the hues from red at 0° in steps of 45°. The row 1 has each hue in full colour, the row 8 is white, and the saturation gets 1/7 less from row to row.
 * Each number is the nearest colour of the profile to the colour of the pad, with its red, green and blue rounded to a byte.
 */
const FIELD = [
  [RED, 109, 98, 29, 90, 41, 81, 53],
  [60, 109, 110, 29, 90, 41, 48, 53],
  [4, 109, 16, 89, 90, 40, 48, 52],
  [56, 8, 113, 28, 36, 91, 116, 52],
  [8, 8, 113, 114, 114, 115, 115, 52],
  [8, WHITE, 119, 114, 119, 115, 115, WHITE],
  [WHITE, WHITE, 119, 119, 119, 119, 119, WHITE],
  Array(8).fill(WHITE),
];
/** The LEDs of the pads in Colour: at 100% while a fixture is selected, else at 50%. */
const fieldAt = (brightness: "50%" | "100%") => Object.fromEntries(FIELD.flatMap((row, at) => row.map((colour, column) => [padAt(column + 1, at + 1), `${colour} at ${brightness}`])));

/** The colour of each of the 4 lines of the LED Matrix in a frame from universe 1 on, as the red, green, blue and white that the output sends, for example "255 0 0 0". A line with more than one colour has each of them. */
const linesIn = (channels: number[]) => [1, 2, 3, 4].map((universe) => [...new Set(Array.from({ length: 80 }, (_, pixel) => channels.slice(512 * universe + 4 * pixel, 512 * universe + 4 * pixel + 4).join(" ")))].join(", "));

const [DARK, FULL_RED, FULL_WHITE] = ["0 0 0 0", "255 0 0 0", "0 0 0 255"];
/** The 4 lines of the LED Matrix with red on the first one, white on the last one and the colours between on the 2 others. */
const SPREAD = [FULL_RED, "170 0 0 85", "85 0 0 170", FULL_WHITE];
const allLines = (colour: string) => [colour, colour, colour, colour];

/** The check of the 4 lines of the LED Matrix at the DDP device `device`: the operator does `act`, and then the lines have the colours `want`. No frame at the device has the new colours on only some of the lines. */
function linesAt(frames: (() => Frame[]) & { log: string }, device: { name: string }) {
  const output = () => frames().filter((frame) => frame.device === device.name).map(({ channels }) => linesIn(channels));
  const expectLines = async (act: () => unknown, want: string[], where: string) => {
    const before = output();
    await act();
    await afterFrames(frames.log, () => output().at(-1), `the lines ${where}`).toEqual(want);
    const steps = new Set(output().slice(before.length - 1).map((lines) => lines.join(" | ")));
    expect([...steps], `the frames ${where}`).toEqual([...new Set([before.at(-1)!, want].map((lines) => lines.join(" | ")))]);
  };
  return { output, expectLines };
}

// APC-PROGRAMMER, the field of colours (owner, 2026-12-11 and 2026-12-14; desk layout rounds 2 and 3): in Colour, the pads are a field with the hue in the columns and the saturation in the rows, so the full colours and white are each one press away.
// The show is the one of the APC-MINI tests, with the group Matrix of the 4 lines of the LED Matrix on the universes 2 to 5. A line has red, green, blue and white: white gets the part that the 3 colours share.
// - No selection: each pad shows its colour at 50%, and a press does nothing. Matrix is selected: each pad is at 100%.
// - One pad: each line gets its colour in one DDP frame. The ring is on Red, Green and Blue on the screen, and no fader changes its size.
// - Two pads: the second pad goes down while the first one is down. The first line gets the colour of the first pad, the last line gets the colour of the second pad, and the 2 lines between get the colours between, all in one DDP frame. The release of the pads changes nothing.
//   Fixtures that the operator selects one by one get the colours in the order of selection: the line 2 before the line 1.
// - Record: the new cue stack plays the 4 colours. Another colour goes over it, and Release gives the 4 colours back. A stop and a new start of the cue stack give them again, each in one DDP frame.
test("While the Programmer shows Colour, the pads of the APC mini mk2 are the field of colours: one pad gives its colour to each selected fixture, and 2 pads spread the colours between them over the 4 lines of the LED Matrix in one DDP frame. The ring on the screen marks Red, Green and Blue. Record, Release and a new start of the cue stack send the same bytes", { tag: ["@APC-MINI", "@APC-PROGRAMMER"] }, async ({ page, engine, network, frames, midi }) => {
  const { device, execute, accepted } = await openForController(page, engine, network, 5);
  await matrixOf(engine, accepted);
  const { output, expectLines } = linesAt(frames, device);
  const all = allLines;
  const BACK = [...SPREAD].reverse();
  const [red, white, cyan, matrix, line1, line2, record] = [padAt(1, 1), padAt(1, 8), padAt(5, 1), lowerKey(1), lowerKey(7), lowerKey(8), rightKey(8)];
  const button = page.getByRole("region", { name: "Fixture selection", exact: true }).getByRole("button", { name: "Matrix", exact: true });
  const colourFaders = ["Red", "Green", "Blue"];
  const boxes = () => Promise.all(colourFaders.map((name) => boxOf(programmerOf(page).getByRole("slider", { name, exact: true }))));

  // The field without a selection and with Matrix. The pad of red does nothing before the selection.
  const controller = await midi.plug();
  await useLayout(page, "Programmer");
  controller.tap(rightKey(2));
  await expectLeds(controller, { ...fieldAt("50%"), ...on(rightKey(2)) }, "Colour shows and nothing is selected");
  controller.tap(red);
  controller.tap(matrix);
  await expectLeds(controller, { ...fieldAt("100%"), ...on(rightKey(2), matrix, line1, line2) }, "Matrix is selected");
  expect(output().at(-1), "the lines after a pad with no selection").toEqual(all(DARK));

  // One pad: the full red, then white.
  await expectRings(page, [], "before the first pad");
  const placed = await boxes();
  await expectLines(() => controller.tap(red), all(FULL_RED), "after the pad of red");
  await expectLeds(controller, { ...fieldAt("100%"), ...on(rightKey(2), record, matrix, line1, line2) }, "the programmer holds red");
  await expectRings(page, colourFaders, "after the pad of red");
  expect(await boxes(), "the places of the faders with the ring").toEqual(placed);
  await expectLines(() => controller.tap(white), all(FULL_WHITE), "after the pad of white");
  for (const name of colourFaders) await expect(programmerOf(page).getByRole("slider", { name, exact: true }), `${name} after the pad of white`).toHaveAttribute("aria-valuenow", "100");

  // Two pads: white is down first, and then red.
  await expectLines(() => controller.press(white), all(FULL_WHITE), "while the pad of white is down");
  await expectLines(() => controller.press(red), BACK, "while the pads of white and red are down");
  await expectLines(() => [white, red].forEach(controller.release), BACK, "after the release of white and red");

  // The next press on a fixture starts a new selection: the line 2 and then the line 1. The lines 3 and 4 keep their colours.
  for (const line of [line2, line1]) controller.tap(line);
  await expectLeds(controller, { ...fieldAt("100%"), ...on(rightKey(2), record, line1, line2) }, "the lines 2 and 1 are selected");
  await expectRings(page, [], "after a press on a fixture");
  await expectLines(() => controller.press(red), [FULL_RED, FULL_RED, SPREAD[1], FULL_RED], "while the pad of red is down for the lines 2 and 1");
  await expectLines(() => controller.press(white), [FULL_WHITE, FULL_RED, SPREAD[1], FULL_RED], "while the pads of red and white are down for the lines 2 and 1");
  await expectLines(() => [red, white].forEach(controller.release), [FULL_WHITE, FULL_RED, SPREAD[1], FULL_RED], "after the release for the lines 2 and 1");

  // Matrix with red and then white.
  controller.tap(matrix);
  await expectLines(() => controller.press(red), all(FULL_RED), "while the pad of red is down");
  await expectLines(() => controller.press(white), SPREAD, "while the pads of red and white are down");
  await expectLines(() => [red, white].forEach(controller.release), SPREAD, "after the release of red and white");

  // Record: the cue stack plays the 4 colours, and the programmer holds nothing. Cyan goes over them, and Release gives them back.
  await expectLines(
    async () => {
      controller.tap(record);
      await expectLeds(controller, { ...fieldAt("50%"), ...on(rightKey(2)) }, "Record clears the selection and the programmer");
    },
    SPREAD,
    "after Record",
  );
  controller.tap(matrix);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expectLines(() => controller.tap(cyan), all("0 255 255 0"), "with cyan over the cue stack");
  await expectLines(async () => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click(), SPREAD, "after Release");

  // The cue stack stops and starts again.
  await useLayout(page, "Show");
  const stack = execute.getByRole("button", { name: named("Cue stack 3") });
  await expectLines(() => toggle(stack, false), all(DARK), "after the stop of the cue stack");
  await expectLines(() => toggle(stack, true), SPREAD, "after the new start of the cue stack");
});

/** The LEDs of the Launchpad Mini MK3: red and white at its dim and at its full brightness. */
const [RED_DIM, RED_FULL_LED, WHITE_DIM, WHITE_FULL_LED] = ["20 00 00", "7f 00 00", "20 20 20", "7f 7f 7f"];

// LAUNCHPAD (owner, 2026-12-11): the Launchpad Mini MK3 has a built-in profile with Learn and LED feedback. The desk has no code for one device: the controller of the test is the fake of its programmer mode (`controller.ts`).
// The show is the one of the APC-MINI tests, with the group Matrix of the 4 lines of the LED Matrix on the universes 2 to 5. The buttons at the right are Page 1 to Page 8, and the button 8 at the top is Blackout.
// A pad has the colour of its cue stack, dim while the cue stack is off. A button that does something is dim white, and full while its function runs. Blackout is on the beat.
// - Plug: the engine opens the programmer mode and sets each LED. A press on a pad plays its cue stack at the DMX output, and the next press stops it.
// - Page and Blackout: the button 2 at the right shows Page 2 on the screen and on the pads. The button 8 at the top is Blackout, and its LED is full in the first half of the beat and off in the second half.
// - Learn: the button 7 at the top gets the layout Outputs.
// - Programmer: the button 1 at the top selects Matrix, the button 2 at the right shows Colour, and the pads are the field of colours. The pads of red and white send the bytes of the APC mini mk2. The button 8 at the right is Record.
//   The controller has no Shift, so the button 8 at the top is Blackout there too, and the button 7 at the top shows the layout Outputs.
// - Cable: the APC mini mk2 takes the place of the Launchpad and gets its LEDs, and then the Launchpad comes back. The engine stops: each LED is off, and then the controller is in the live mode again.
test("The Launchpad Mini MK3 plays a cue stack at the DMX output, changes the page, gives Blackout, learns a layout button and works in the Programmer with the field of colours, and each LED follows", { tag: "@LAUNCHPAD" }, async ({ page, engine, network, clock, frames, midi }) => {
  const { device, debug, pages, accepted } = await openForController(page, engine, network, 5);
  await matrixOf(engine, accepted);
  const { expectLines } = linesAt(frames, device);
  const { padAt: pad, topKey, rightKey: sideKey } = launchpad;
  const [first, second, tap, page1Key, page2Key, blackout] = [pad(1, 1), pad(2, 1), pad(3, 1), sideKey(1), sideKey(2), topKey(8)];
  const page1 = (stack: string, more: Record<number, string> = {}) => ({ [first]: stack, [second]: stack, [tap]: WHITE_DIM, [page1Key]: WHITE_FULL_LED, [page2Key]: WHITE_DIM, [blackout]: WHITE_DIM, ...more });
  const page2 = (stack: string) => ({ [first]: stack, [page1Key]: WHITE_DIM, [page2Key]: WHITE_FULL_LED, [blackout]: WHITE_DIM });

  // Plug: each of the 80 LEDs gets its message. A press on a pad plays Cue stack 1, and the next press stops it.
  const controller = await midi.plug("Launchpad Mini MK3");
  await afterEmitted(controller.leds, "led", controller.told, "the engine sets each LED").toBe(LEDS);
  await expectLeds(controller, page1(RED_DIM), "after the plug");
  controller.tap(first);
  await expectLeds(controller, page1(RED_FULL_LED), "Cue stack 1 runs");
  await expectOutput(engine, debug, MOVER_RED);
  controller.tap(first);
  await expectLeds(controller, page1(RED_DIM), "Cue stack 1 is off");
  await expectOutput(engine, debug, REST);

  // Page: Page 2 has Cue stack 2 with no colour.
  controller.tap(page2Key);
  await expectLeds(controller, page2(WHITE_DIM), "Page 2 shows");
  await expectPages(pages, ["Page 1", "Page 2"], "Page 2");
  controller.tap(first);
  await expectLeds(controller, page2(WHITE_FULL_LED), "Cue stack 2 runs");
  await expectOutput(engine, debug, UV_FULL);
  controller.tap(first);
  await expectOutput(engine, debug, REST);
  controller.tap(page1Key);
  await expectLeds(controller, page1(RED_DIM), "Page 1 shows again");

  // Blackout over Cue stack 1: its LED is on the beat.
  controller.tap(first);
  await expectOutput(engine, debug, MOVER_RED);
  controller.tap(blackout);
  await expectBlackout(engine, true, 0, MOVER_DARK);
  const beats = await beatsNow({ page, engine, clock, debug, output: () => [] });
  await toQuarterBeat(clock, beats);
  await expectLeds(controller, page1(RED_FULL_LED, { [blackout]: WHITE_FULL_LED }), "Blackout is latched, in the first half of the beat");
  await clock.advance(Math.ceil(30_000 / beats.bpm));
  await expectLeds(controller, Object.fromEntries(Object.entries(page1(RED_FULL_LED)).filter(([led]) => Number(led) !== blackout)), "Blackout is latched, in the second half of the beat");
  controller.tap(blackout);
  await expectBlackout(engine, false, 0, MOVER_RED);
  await expectLeds(controller, page1(RED_FULL_LED), "Blackout is off");
  controller.tap(first);
  await expectOutput(engine, debug, REST);

  // Learn: the button 7 at the top gets the layout Outputs. It has its LED, dim while another layout shows.
  await recordCommands(page);
  const learn = toolsOf(page).getByRole("button", { name: "Learn", exact: true });
  const outputs = barOf(page).getByRole("button", { name: "Outputs", exact: true });
  await toggle(learn, true);
  await learnOn(outputs, "Outputs on Top 7", () => controller.tap(topKey(7)));
  await toggle(learn, false);
  await expectLeds(controller, page1(RED_DIM, { [topKey(7)]: WHITE_DIM }), "the button 7 at the top has the layout Outputs");
  controller.tap(topKey(7));
  await expect(outputs).toHaveAttribute("aria-pressed", "true");
  await expectLeds(controller, page1(RED_DIM, { [topKey(7)]: WHITE_FULL_LED }), "the layout Outputs shows");

  // Programmer: each button does something, and the buttons `full` are on.
  const EIGHT_KEYS = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [topKey(n), sideKey(n)]);
  const keys = (...full: number[]) => Object.fromEntries(EIGHT_KEYS.map((key) => [key, full.includes(key) ? WHITE_FULL_LED : WHITE_DIM]));
  /** Each pad is on in the field of colours, with `red` and `cyan` in the row at the top and `white` in the whole row at the bottom, and the buttons `full` are on. */
  const expectField = (shown: Controller, [red, cyan, white]: string[], full: number[], where: string) => {
    const columns = [1, 2, 3, 4, 5, 6, 7, 8];
    const pads = Object.fromEntries(columns.flatMap((row) => columns.map((column) => [pad(column, row), expect.any(String)])));
    const bottom = Object.fromEntries(columns.map((column) => [pad(column, 8), white]));
    return afterEmitted(shown.leds, "led", shown.lit, where).toEqual({ ...pads, [pad(1, 1)]: red, [pad(5, 1)]: cyan, ...bottom, ...keys(...full) });
  };
  const bright = [RED_FULL_LED, "00 7f 7f", WHITE_FULL_LED];
  const dim = [RED_DIM, "00 20 20", WHITE_DIM];
  // Matrix is the button 1 of the Fixture selection. The buttons 7 and 8 at the top keep the layout Outputs and Blackout, so they are not the lines 1 and 2.
  const [colour, record, matrix] = [sideKey(2), sideKey(8), topKey(1)];
  const [red, white] = [pad(1, 1), pad(1, 8)];

  await useLayout(page, "Programmer");
  await expectLeds(controller, keys(sideKey(1)), "the layout Programmer shows Intensity");
  controller.tap(matrix);
  await expect(page.getByRole("region", { name: "Fixture selection", exact: true }).getByRole("button", { name: "Matrix", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expectLeds(controller, keys(sideKey(1), matrix), "Matrix is selected");
  controller.tap(colour);
  await expectField(controller, bright, [colour, matrix], "Colour shows and Matrix is selected");
  await expectLines(() => controller.tap(red), allLines(FULL_RED), "after the pad of red");
  await expectField(controller, bright, [colour, record, matrix], "the programmer holds red");
  await expectLines(() => controller.tap(white), allLines(FULL_WHITE), "after the pad of white");
  await expectLines(() => controller.press(red), allLines(FULL_RED), "while the pad of red is down");
  await expectLines(() => controller.press(white), SPREAD, "while the pads of red and white are down");
  await expectLines(() => [red, white].forEach(controller.release), SPREAD, "after the release of red and white");

  // Blackout and the layout from Learn work in the Programmer too.
  await expectLines(() => controller.tap(blackout), allLines(DARK), "while Blackout is latched");
  await expectLines(() => controller.tap(blackout), SPREAD, "after Blackout");
  controller.tap(topKey(7));
  await expect(outputs).toHaveAttribute("aria-pressed", "true");
  await expectLeds(controller, page1(RED_DIM, { [topKey(7)]: WHITE_FULL_LED }), "the button 7 at the top shows the layout Outputs from the Programmer");
  await useLayout(page, "Programmer");
  await expectField(controller, bright, [colour, record, matrix], "the Programmer shows again");
  await expectLines(
    async () => {
      controller.tap(record);
      await expectField(controller, dim, [colour], "Record clears the selection and the programmer");
    },
    SPREAD,
    "after Record",
  );

  // Cable: the APC mini mk2 takes the place of the Launchpad, and then the Launchpad comes back.
  await controller.unplug();
  const apc = await midi.plug();
  await afterEmitted(apc.leds, "led", apc.told, "the engine sets each LED of the APC mini mk2").toBe(LEDS);
  await expectLeds(apc, { ...fieldAt("50%"), ...on(rightKey(2)) }, "the APC mini mk2 takes the place of the Launchpad");
  await apc.unplug();
  const again = await midi.plug("Launchpad Mini MK3");
  await afterEmitted(again.leds, "led", again.told, "the engine sets each LED of the Launchpad again").toBe(LEDS);
  await expectField(again, dim, [colour], "the Launchpad comes back");
  expect(await request(engine, "Stop")).toBe("Stopping");
  await expectLeds(again, {}, "the engine stopped");
  await afterEmitted(again.leds, "led", () => again.log.out.at(-1), "the live mode after the last LED").toBe(launchpad.close);
});

/** A spot with its zoom at channel 15 and its shutter open at rest, 32 at channel 8. The test patches it at 1/100. */
const SPOT: Command = { Patch: { name: "Spot", maker: "American DJ", model: "Focus Spot 4Z", mode: "18 Channel", at: { universe: 1, address: 100 } } };

// APC-PROGRAMMER, the faders (owner, 2026-12-11 and 2026-12-14; desk layout rounds 2 and 3): the faders 1 to 8 of the APC mini mk2 set the linear values of the attribute that shows, from left to right as on the screen, with the pickup and the guide of the APC-MINI tests. The fader 9 stays the Grand Master.
// The ring on the screen marks the fader of the last change on the controller, also the Grand Master, and the next press on the controller clears it. A position from 0 to 127 is a level from 0 to 255: 64 is 129, which is 51%.
// The buttons of the Fixture selection are the fixtures: 1 Mover, 3 UV wash, 6 LED Matrix line 1, and with Shift 2 Spot.
// - Intensity: the fader 1 is at 50% and the Mover at 0%, so the guide shows and the output stays. From 0% the fader has the intensity.
//   Release lets go of the value while the fader is in the hand. The fader that moves on shows the guide, and from 0% it has the intensity again.
// - FX and Palettes have no linear value: the fader 1 does nothing. The Grand Master at 50% gives half of the intensity. Back in Intensity, the fader 1 needs the pickup again.
// - Colour: Green moves, and Red and Blue stay. Red and Green come in one write, and both arrive. After the pad of white, the fader 3 does nothing until it gets to the 100% of Blue. The fader 4 is White, the next fader on the screen.
// - Position: Pan, then Tilt. Each one keeps the other.
// - Beam: the speed of pan and tilt of the Mover goes from fast at 0 to slow at 255, so a fader at 0% sends 255. Its strobe has the values 10 to 250. The fader 1 of the Spot is its zoom.
// - Channels: the screen shows the page 2, so the fader 1 is the channel 13. A second window opens and shows the page 2 too. The Mover and the UV wash are selected, and the value goes only to the Mover, as the first selected fixture.
//   Then no window is open. Record puts each value in a new cue stack. The next press on the UV wash selects only it, with its first page, so the fader 1 is its channel 1.
// - Update: no cue controls the value of the UV wash, so the operator adds it to the cue of Record. Release with no selection lets go of it, and the output stays.
test("While the layout Programmer shows, the faders 1 to 8 of the APC mini mk2 set the values of the attribute that shows at the DMX output, with the pickup and the guide: the intensity, red, green and blue, pan and tilt, the zoom, the speeds and the channels of the page on the screen. The ring on the screen marks the fader of the last change, and the fader 9 is the Grand Master", { tag: ["@APC-MINI", "@APC-PROGRAMMER"] }, async ({ page, engine, network, frames, midi }) => {
  const { device } = await openForController(page, engine, network, 5);
  expect(await send(engine, SPOT)).toEqual({ Patched: { fixture: expect.any(Number) } });
  let lit: Lit = { ...REST, "1/107": 32 };
  const expectFrame = (want: Lit) => afterFrames(frames.log, () => litOf(frames().filter((frame) => frame.device === device.name).at(-1)!.channels)).toEqual(want);
  /** The channels of `change` have a new value at the DDP device, and no other channel changes. */
  const expectChange = async (change: Lit) => {
    lit = Object.fromEntries(Object.entries({ ...lit, ...change }).filter(([, value]) => value > 0));
    await expectFrame(lit);
  };
  /** The LED Matrix line 1 has this red, green, blue and white in each of its 80 pixels. */
  const expectLine = (...colour: [number, number, number, number]) => expectChange(Object.fromEntries(Array.from({ length: 320 }, (_, at) => [`2/${at + 1}`, colour[at % 4]])));
  const sliders = programmerOf(page).getByRole("slider");
  const slider = (name: string) => programmerOf(page).getByRole("slider", { name, exact: true });
  /** The fader of the controller for the fader `name` on the screen: its place from the left. */
  const faderOf = async (name: string) => {
    await expect(slider(name)).toHaveCount(1);
    return (await sliders.evaluateAll((all) => all.map((each) => each.getAttribute("aria-label")))).indexOf(name) + 1;
  };
  const [mover, spot, uv, line, record] = [lowerKey(1), lowerKey(2), lowerKey(3), lowerKey(6), rightKey(8)];
  const [intensity, colour, position, beam, fx, channels, palettes] = [1, 2, 3, 4, 5, 6, 7].map(rightKey);

  // Intensity: at 50% the fader 1 is not at the value 0%. Down to 0% and up to 50% in one write, it has the value.
  const controller = await midi.plug();
  await useLayout(page, "Programmer");
  controller.tap(mover);
  controller.move(1, 64);
  await expectLeds(controller, { ...on(intensity, mover), [padAt(1, 4)]: WHITE_OFF, [padAt(1, 8)]: WHITE_RUNS }, "the fader 1 is at 50%, and the intensity is at 0%");
  await expectChange({});
  controller.move(1, 0, 64);
  await expectChange({ "1/6": 129, "1/14": 129 });
  await expectLeds(controller, on(intensity, record, mover), "the fader 1 has the intensity");
  await expect(slider("Intensity")).toHaveAttribute("aria-valuenow", "51");
  await expectRings(page, ["Intensity"], "after the fader 1");

  // The fader 9 is the Grand Master: at 50% it gives half of the intensity, and the ring goes to it. Shift and the button 1 at the right is Blackout, and this press ends the ring.
  controller.move(9, 127, 64);
  await expectFrame({ ...lit, "1/6": 65, "1/14": 65 });
  await expectRings(page, ["Grand Master"], "after the fader 9");
  controller.press(SHIFT);
  controller.tap(intensity);
  await afterPicture(engine, ({ state }) => state.blackout_hold).toEqual({ latched: true, holders: 0 });
  await expectRings(page, [], "after Blackout");
  controller.tap(intensity);
  controller.release(SHIFT);
  controller.move(9, 127);
  await expectChange({});

  // FX and Palettes: the fader 1 does nothing, and the fader 9 is the Grand Master.
  controller.tap(fx);
  controller.move(1, 127, 0);
  controller.tap(palettes);
  controller.move(1, 127);
  controller.move(9, 127, 64);
  await expectFrame({ ...lit, "1/6": 65, "1/14": 65 });
  controller.move(9, 127);
  await expectChange({});

  // Intensity again: the fader 1 is at 79%, and the intensity is at 51%. The fader has it when it moves past it.
  controller.tap(intensity);
  controller.move(1, 100);
  await expectLeds(controller, { ...on(intensity, record, mover), [padAt(1, 2)]: WHITE_OFF, [padAt(1, 4)]: WHITE_RUNS }, "the fader 1 is at 79%, and the intensity is at 51%");
  await expectChange({});
  await expect(slider("Intensity")).toHaveAttribute("aria-valuenow", "51");
  await expectRings(page, [], "after a press on an attribute");
  controller.move(1, 20);
  await expectChange({ "1/6": 40, "1/14": 40 });

  // Release while the fader 1 is in the hand at 40. It moves on to 44, and then down to 0 and up to 40 in one write.
  const release = (await barControls(page)).getByRole("button", { name: "Release", exact: true });
  await expectPinkFill(release, true, "while the programmer holds the value of the fader 1");
  await release.click();
  await expectChange({ "1/6": 0, "1/14": 0 });
  await expectPinkFill(release, false, "after Release");
  controller.move(1, 22);
  await expectLeds(controller, { ...on(intensity, mover), [padAt(1, 7)]: WHITE_OFF, [padAt(1, 8)]: WHITE_RUNS }, "the fader 1 is at 17%, and Release set the intensity to 0%");
  await expectChange({});
  controller.move(1, 0, 20);
  await expectChange({ "1/6": 40, "1/14": 40 });

  // Colour: the value of the fader 1 ended the selection of the Mover. Green moves on the line 1, and then Red and Green go to 100% in one write.
  controller.tap(line);
  controller.tap(colour);
  await expectLeds(controller, { ...fieldAt("100%"), ...on(colour, record, line) }, "the line 1 is selected and Colour shows");
  controller.move(2, 0, 127, 64);
  await expectLine(0, 129, 0, 0);
  await expectRings(page, ["Green"], "after the fader 2");
  for (const [name, percent] of [["Red", "0"], ["Green", "51"], ["Blue", "0"]]) await expect(slider(name), `${name} after the fader 2`).toHaveAttribute("aria-valuenow", percent);
  controller.move(1, 0);
  controller.send(0xb0, 0x30, 127, 0xb0, 0x31, 127);
  await expectLine(255, 255, 0, 0);
  controller.tap(padAt(1, 8));
  await expectLine(0, 0, 0, 255);
  controller.move(3, 64);
  await afterEmitted(controller.leds, "led", () => controller.lit()[padAt(3, 4)], "the guide of the fader 3 at 50%").toBe(WHITE_OFF);
  await expectChange({});
  controller.move(3, 127, 64);
  await expectLine(126, 126, 0, 129);
  await expectRings(page, ["Blue"], "after the fader 3");
  // The faders of the controller are the faders of the screen: the fader 4 is White, which has the shared part of the colour until the hand moves it.
  expect(await faderOf("White")).toBe(4);
  controller.move(4, 0, 127, 32);
  await expectLine(126, 126, 0, 64);
  await expectRings(page, ["White"], "after the fader 4");

  // Position: a word of 16 bits has the level in both of its bytes.
  controller.tap(mover);
  controller.tap(position);
  await expectLeds(controller, on(position, record, mover), "the Mover is selected and Position shows");
  controller.move(1, 0, 64);
  await expectChange({ "1/1": 129, "1/2": 129 });
  controller.move(2, 0, 32);
  await expectChange({ "1/3": 64, "1/4": 64 });
  await expectRings(page, ["Tilt"], "after the fader 2 in Position");

  // Beam: the speed of pan and tilt and the strobe of the Mover, and the zoom of the Spot.
  controller.tap(beam);
  const [speed, strobe] = ["Pan/Tilt speed", "Spot: Stroboscope, increasing speed"];
  const [speedFader, strobeFader] = [await faderOf(speed), await faderOf(strobe)];
  expect(speedFader, "the strobes come before the other speeds").toBeGreaterThan(strobeFader);
  controller.move(speedFader, 0, 127, 0);
  await expectChange({ "1/5": 255 });
  await expectRings(page, [speed], "after the fader of the speed");
  controller.move(strobeFader, 0, 127);
  await expectChange({ "1/7": 250 });
  controller.move(strobeFader, 0);
  await expectChange({ "1/7": 10 });
  await expectRings(page, [strobe], "after the fader of the strobe");
  controller.press(SHIFT);
  controller.tap(spot);
  controller.release(SHIFT);
  expect(await faderOf("Zoom")).toBe(1);
  controller.move(1, 0, 127);
  await expectChange({ "1/114": 255 });
  await expectRings(page, ["Zoom"], "after the fader of the zoom");

  // Channels: the fader 1 is the first channel of the page 2.
  for (const key of [mover, uv, channels]) controller.tap(key);
  await expectLeds(controller, on(channels, record, mover, uv), "the Mover and the UV wash are selected and Channels shows");
  await programmerOf(page).getByRole("button", { name: "Channels after", exact: true }).click();
  await settled(page);
  const other = await page.context().newPage();
  await other.goto(`/?engine=ws://${engine}/api`);
  await useLayout(other, "Programmer");
  for (const [each, where] of [[page, "first"], [other, "second"]] as const) {
    await expect(channelOf(each, 13), `the ${where} window shows the page 2`).toHaveCount(1);
    await expect(channelOf(each, 1), `the ${where} window does not show the page 1`).toHaveCount(0);
  }
  controller.move(1, 0, 64);
  await expectChange({ "1/13": 129 });
  const prism = channelOf(page, 13).getByRole("slider");
  await expect(prism).toHaveAttribute("aria-valuenow", "129");
  await expectRings(page, [(await prism.getAttribute("aria-label"))!], "after the fader 1 in Channels");

  // No window: Record, and then the UV wash. It has fewer channels than the first one of the page 2, and a new selection has its first page.
  await other.close();
  await page.goto("about:blank");
  controller.tap(record);
  await expectLeds(controller, on(channels), "Record clears the selection and the programmer");
  await expectChange({});
  controller.tap(uv);
  controller.move(1, 0, 64);
  await expectChange({ "1/27": 129 });

  // Update: the value goes in the cue of Record. A second press on the UV wash clears the selection, because the value ended the first one, and Release lets go of each value.
  await page.goto(`/?engine=ws://${engine}/api`);
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Update", exact: true }).click();
  const update = page.getByRole("region", { name: "Update", exact: true });
  const loose = update.getByRole("listitem");
  await expect(loose).toHaveCount(1);
  await expect(loose).toContainText("UV wash");
  await loose.getByRole("combobox", { name: /^Add to cue/ }).click();
  await page.getByRole("option", { name: "Cue stack 3, Cue 1", exact: true }).click();
  await update.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(update).toHaveCount(0);
  for (const pressed of [true, false]) {
    controller.tap(uv);
    await expect(programmerOf(page).getByRole("button", { name: "UV wash", exact: true })).toHaveAttribute("aria-pressed", String(pressed));
  }
  await expectPinkFill(release, true, "while the programmer holds the value of the UV wash");
  await release.click();
  await expectPinkFill(release, false, "after Release with no selection");
  await expectChange({});
});

// DESIGN-DEBT: Learn waits with the name of a layout or the number of a cue stack. When it goes or gets another name, Learn waits for nothing, as with a page and a group, so the next press on the controller makes no mapping that the desk refuses.
// INTENT-ONLY: another window removes a mapping while the picture is late. The desk refuses the new Press of the mapping and says that the show changed.
test("Learn waits for a layout or a cue stack that goes or gets a new name: Learn then waits for nothing. A change of a mapping that is gone says that the show changed", { tag: ["@DESIGN-DEBT", "@INTENT-ONLY"] }, async ({ page, engine, midi }) => {
  const pictures = await latePictures(page, engine);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetIntensity: { target: { Fixture: { fixture: 1 } }, intensity: 65535 } })).toEqual({ Grabbed: { grab: expect.anything() } });
  expect(await send(engine, "Record")).toEqual({ Started: { play: expect.anything() } });
  expect(await send(engine, { StoreLayout: { name: "Band", columns: 12, rows: 8, regions: [{ view: "Execute", at: [1, 1, 12, 8] }] } })).toBe("Accepted");
  await midi.plug();
  await toolsOf(page).getByRole("button", { name: "Learn", exact: true }).click();
  const says = learnOf(page).getByRole("status");
  const layoutButton = (name: string) => barOf(page).getByRole("button", { name, exact: true });
  const stack = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
  const cases: Array<{ on: Locator; waits: string; change: Command }> = [
    { on: layoutButton("Band"), waits: "Band", change: { RenameLayout: { from: "Band", to: "Drums" } } },
    { on: layoutButton("Drums"), waits: "Drums", change: { RemoveLayout: { name: "Drums" } } },
    { on: stack, waits: "Cue stack 1", change: { RemoveStack: { stack: 1 } } },
  ];
  for (const { on, waits, change } of cases) {
    await on.click();
    await expect(says).toHaveText(`Press a button or a pad on the MIDI controller for ${waits}.`);
    expect(await send(engine, change)).toBe("Accepted");
    await expect.soft(says, `after ${nameOf(change)}`).toHaveText("Press a control on the screen.");
  }

  const below1 = { profile: "APC mini mk2", control: "Below 1", shift: false };
  expect(await send(engine, { MapControl: { ...below1, action: "Blackout", press: null, colour: null, ready: null, running: null } })).toBe("Accepted");
  const region = await settingsOf(page, "Blackout on Below 1");
  pictures.hold();
  expect(await send(engine, { UnmapControl: below1 })).toBe("Accepted");
  await choose(region, "Press", "Flash");
  await expect(region.getByRole("alert"), "the mapping is gone").toHaveText("The show changed. Try again.");
  pictures.show();
  await expect(mappingOf(page, "Blackout on Below 1")).toHaveCount(0);
});
