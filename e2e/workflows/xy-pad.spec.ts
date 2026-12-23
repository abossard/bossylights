import type { Locator, Page } from "@playwright/test";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { framePeriod, query, send, sent } from "../api";
import { recordCommands, sentBy } from "../commands";
import { changes, expectShown, type Lit } from "../delta";
import { type Clock, expect, test } from "../engine";
import { cellControlsOf, inLayout, useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

// CELL-XY-PAD (A 142): the operator puts an XY pad for a group into a free cell of Execute. A drag on the pad sets Pan and Tilt of each fixture of the group at the DMX output.
// The garage rig has two fixtures with Pan and Tilt, and a UV wash with none. The groups are Back (UV wash, Mover, Ball: the UV wash is first, so the Programmer shows no Pan and no Tilt fader for it) and Spot (the Mover).
// The Mover has 540° of Pan and 190° of Tilt, the Ball 540° of Pan and 360° of Tilt. The pad sets a part of the travel of each fixture, so equal pad values give the same Pan bytes and other Tilt bytes:
// the Mover has the Tilt word at 1/3 and 1/4, and the Ball has 192 coarse bytes for a fixed Tilt, at 1/33 and 1/34. A show file keeps the cell, and the programmer holds no position after Open.

const OUTPUT = 1;
/** The least height of an XY pad in its cell, in px: its height before the rows of the page shared the free space (EXECUTE-FILL). */
const PAD_HEIGHT = 46;
const BACK = "Back";
const SPOT = "Spot";

/** The position bytes of the Mover (Pan at 1/1 and 1/2, Tilt at 1/3 and 1/4) and of the Ball (Pan at 1/31 and 1/32, Tilt at 1/33 and 1/34): coarse byte, then fine byte. */
type Pose = { mover: [number, number, number, number]; ball: [number, number, number, number] };
const AT_REST: Pose = { mover: [0, 0, 0, 0], ball: [0, 0, 0, 0] };

/** One point of a drag: where the pointer is on the pad, in percent from the left and from the bottom, and the pose that the output has there. */
type Point = { at: [across: number, up: number]; pose: Pose; why: string };
/** One drag on the pad of `group`: it presses on the first point, then moves to each point after it. */
type Drag = { group: string; points: Point[] };

/**
 * The pad gives the 16 bit word round(percent × 65535 / 100) to each fixture, and a fixture follows it over its own range:
 * 35% is 22937 (89, 153), 65% is 42598 (166, 102), 75% is 49151 (191, 255), 45% is 29491 (115, 51), 95% is 62258 (243, 50), 55% is 36044 (140, 204), 5% is 3277 (12, 205), 100% is 65535 (255, 255).
 * The Ball has the bytes 0 to 191 for a fixed Tilt: its Tilt word is the word of the pad × 49151 / 65535, rounded half up. 65% gives 31948 (124, 204), 45% gives 22118 (86, 102), 55% gives 27033 (105, 153), 5% gives 2458 (9, 154), 100% gives 49151 (191, 255).
 */
const BACK_35_65: Pose = { mover: [89, 153, 166, 102], ball: [89, 153, 124, 204] };
const BACK_75_45: Pose = { mover: [191, 255, 115, 51], ball: [191, 255, 86, 102] };
const BACK_55_5: Pose = { mover: [140, 204, 12, 205], ball: [140, 204, 9, 154] };
const BACK_100_100: Pose = { mover: [255, 255, 255, 255], ball: [255, 255, 191, 255] };

/** The drags before the desk opens the show file again. */
const BEFORE_OPEN: Drag[] = [
  {
    group: BACK,
    points: [
      { at: [35, 65], pose: BACK_35_65, why: "A press on the pad of Back at 35% and 65% sets Pan and Tilt of the Mover and the Ball. The UV wash has no position channels." },
      { at: [75, 45], pose: BACK_75_45, why: "The pointer moves on to 75% and 45% and the position follows it. The Ball has other Tilt bytes than the Mover." },
    ],
  },
  {
    group: SPOT,
    points: [{ at: [95, 55], pose: { mover: [243, 50, 140, 204], ball: BACK_75_45.ball }, why: "The pad of Spot sets the Mover only. The Ball is not in Spot: it keeps the position of Back, also when the programmer selects it." }],
  },
];

/** The drags after the desk opens the show file again. */
const AFTER_OPEN: Drag[] = [
  {
    group: BACK,
    points: [
      { at: [55, 5], pose: BACK_55_5, why: "After Open the pad of Back sets Pan and Tilt of the Mover and the Ball again." },
      { at: [100, 100], pose: BACK_100_100, why: "At the top right corner of the pad the Mover has the full word and the Ball has the last Tilt byte of its fixed positions." },
    ],
  },
  {
    group: SPOT,
    points: [{ at: [5, 35], pose: { mover: [12, 205, 89, 153], ball: BACK_100_100.ball }, why: "After Open the pad of Spot sets the Mover only. The Ball keeps the corner position of Back." }],
  },
];

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The channels of a pose, also the channels with 0. */
const channelsOf = ({ mover, ball }: Pose): Lit => ({ ...Object.fromEntries(mover.map((value, at) => [`1/${1 + at}`, value])), ...Object.fromEntries(ball.map((value, at) => [`1/${31 + at}`, value])) });

/** The channels of `lit` that are not 0. */
const nonZero = (lit: Lit): Lit => Object.fromEntries(Object.entries(lit).filter(([, value]) => value !== 0));

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string): Promise<Lit> {
  const { first, bytes } = await sent(engine, OUTPUT);
  expect({ first, full: bytes.length >= 512 }).toEqual({ first: 1, full: true });
  return litOf(bytes);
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

async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** The desk of a test: the page, its engine, the engine time, the debug mode in the UI, and the output at rest. */
type Desk = { page: Page; engine: string; clock: Clock; debug: Locator; rest: Lit };

/**
 * Runs `act`, a press or a move in the UI, and waits until the engine has run the frame of each command that the page sent in it.
 * In virtual time each command runs 1 engine frame, so the frame count of the engine shows that it took them all.
 */
async function operate(desk: Desk, act: () => Promise<void>) {
  const before = (await query(desk.engine)).state.frame;
  const commands = await sentBy(desk.page, act);
  await afterEngine(async () => (await query(desk.engine)).state.frame).toBeGreaterThanOrEqual(before + commands.length);
  return commands;
}

/** Checks the output in the debug mode of the engine: only the channels of `pose` differ from the output at rest, each with its value. The UV wash and each other channel stay as they are. */
async function expectPose(desk: Desk, pose: Pose, why: string) {
  await desk.clock.advance(await framePeriod(desk.engine));
  expect(changes(desk.rest, await litAt(desk.engine)), why).toEqual(nonZero(channelsOf(pose)));
}

/** The same check in the debug mode of the UI, in the view Outputs. */
const expectShownPose = (desk: Desk, pose: Pose) => inLayout(desk.page, "Outputs", () => expectShown(desk.debug, channelsOf(pose)));

/** The cell of the grid of Execute at `column` and `row`, for example "Column 1, row 1" (A 22). */
const cellOf = (page: Page, column: number, row: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });

/** The XY pad of `group` in Execute (A 142). Its name starts with "XY pad of" and the group. */
const padOf = (page: Page, group: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("application", { name: new RegExp(`^XY pad of ${group}\\b`) });

/** Programmer: select `fixtures`, store them as the group `name`, then clear the selection. No value is set, so each press adds to the selection. */
async function storeGroup(page: Page, name: string, fixtures: string[]) {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer" });
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), true);
  await programmer.getByLabel("Group name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  await expect(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), false);
}

/** Programmer: select the fixture `fixture` only. A pad sets the group of its cell, and not the selection of the programmer. */
async function select(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  await toggle(page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: fixture, exact: true }), true);
}

/**
 * Execute: press the free cell at `column` and `row`: the cell is selected, and the list "Control in this cell" shows. Press "XY pad of `group`" in the list:
 * the list closes, no cell is selected, and the cell holds the XY pad of the group (A 142).
 */
async function putXyPad(page: Page, group: string, column: number, row: number) {
  await useLayout(page, "Show");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const cell = cellOf(page, column, row);
  await cell.click();
  await expect(cell).toHaveAttribute("aria-selected", "true");
  const list = cellControlsOf(page);
  const choice = list.getByRole("button", { name: `XY pad of ${group}`, exact: true });
  expect(await choice.count(), `the list Control in this cell has the button "XY pad of ${group}"`).toBe(1);
  await choice.click();
  await expect(list).toHaveCount(0);
  await expect(execute.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
  await padOf(page, group).waitFor({ state: "attached" });
  expect(await cell.getByRole("application", { name: new RegExp(`^XY pad of ${group}\\b`) }).count(), `the cell at column ${column}, row ${row} holds the XY pad of ${group}`).toBe(1);
}

/**
 * The operator drags on the pad of `group`: the pointer goes down on the first point, then moves on to each next point and ends there.
 * A point is a part of the width of the pad from the left and a part of its height from the bottom: left to right is Pan, bottom to top is Tilt (A 142).
 * After each point the output has the pose of the point. The pointer stays down, so the check reads the debug mode of the engine.
 * After the last point the pointer goes up, and the debug mode in the UI shows the pose of the last point.
 */
async function drag(desk: Desk, { group, points }: Drag) {
  const { page } = desk;
  await useLayout(page, "Show");
  const pad = padOf(page, group);
  await pad.waitFor({ state: "attached" });
  expect(await pad.count(), `Execute has the XY pad of ${group}`).toBe(1);
  await pad.scrollIntoViewIfNeeded();
  const box = await pad.boundingBox();
  expect(box, `the XY pad of ${group} shows`).not.toBeNull();
  const { x, y, width, height } = box!;
  // EXECUTE-FILL (owner, 2026-12-22): each target stays at least as large as before the rows shared the free space.
  expect(height, `the XY pad of ${group} is at least as high as before`).toBeGreaterThanOrEqual(PAD_HEIGHT);
  const where = ([across, up]: [number, number]) => ({ x: x + (across / 100) * width, y: y + (1 - up / 100) * height });
  for (const [index, { at, pose, why }] of points.entries()) {
    const to = where(at);
    await operate(desk, async () => {
      if (index === 0) {
        await page.mouse.move(to.x, to.y);
        await page.mouse.down();
      } else {
        await page.mouse.move(to.x, to.y, { steps: 5 });
      }
    });
    await expectPose(desk, pose, why);
  }
  await page.mouse.up();
  await expectShownPose(desk, points.at(-1)!.pose);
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

/** The controls of Execute that the file `file` holds, as the picture of the engine has them. A file that is not written yet has none. */
function controlsIn(file: string): unknown {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { controls?: unknown }).controls : undefined;
  } catch {
    return undefined;
  }
}

test("put the XY pad of a group in a free cell of Execute: a drag on the pad sets Pan and Tilt of each fixture of the group at the DMX output, each fixture over its own range, and not the fixtures that the programmer selects. The show file keeps the pads, and after the desk opens it a drag on a pad sets Pan and Tilt again", { tag: ["@CELL-XY-PAD", "@EXECUTE-LOOK", "@EXECUTE-FILL"] }, async ({ page, engine, network, clock, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  const to = device.address;
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP at 60 frames a second, in debug mode. The output is at rest: Pan and Tilt of the Mover and the Ball are 0.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, to);
  await clock.advance(await framePeriod(engine));
  const rest = await litAt(engine);
  expect(rest).toEqual({ "1/21": 5 });
  const desk: Desk = { page, engine, clock, debug, rest };

  // GROUP-MAKE: the groups Back, with the UV wash first, and Spot, with the Mover only.
  await storeGroup(page, BACK, ["UV wash", "Mover", "Ball"]);
  await storeGroup(page, SPOT, ["Mover"]);

  // The operator puts the XY pad of Back on column 1, row 1 and the XY pad of Spot on column 2, row 1. The output does not change.
  await putXyPad(page, BACK, 1, 1);
  await putXyPad(page, SPOT, 2, 1);
  await expectPose(desk, AT_REST, "A pad in a cell sets no position");
  const placed = (await query(engine)).controls;
  expect(placed, "the engine has one control for each pad").toHaveLength(2);

  // The programmer selects the Ball. A pad sets the group of its cell, and not this selection.
  await select(page, "Ball");
  for (const each of BEFORE_OPEN) await drag(desk, each);

  // The operator saves the show with "Save as…" while the pads hold their positions. The file keeps the two cells, and it keeps no position.
  const saved = testInfo.outputPath("xy-pad.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => controlsIn(saved)).toEqual(placed);
  const copy = testInfo.outputPath("xy-pad-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const opened: Desk = { page, engine: again.engine, clock: again.clock, debug: await debugOf(page, to), rest };

  // After Open the output is at rest: the programmer holds no position. Each pad is in its cell, and the engine has the same controls.
  await opened.clock.advance(await framePeriod(opened.engine));
  expect(await query(again.engine).then((picture) => picture.controls)).toEqual(placed);
  await useLayout(page, "Show");
  await expect(page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid")).toHaveCount(1);
  for (const [group, column] of [[BACK, 1], [SPOT, 2]] as const) {
    await padOf(page, group).waitFor({ state: "attached" });
    expect(await cellOf(page, column, 1).getByRole("application", { name: new RegExp(`^XY pad of ${group}\\b`) }).count(), `after Open the cell at column ${column}, row 1 holds the XY pad of ${group}`).toBe(1);
  }
  await expectPose(opened, AT_REST, "After Open the output is at rest: the file keeps no position");

  // A pad that the file kept sets Pan and Tilt of its group again.
  await select(page, "Ball");
  for (const each of AFTER_OPEN) await drag(opened, each);

  // Release all gives back each value of the programmer: Pan and Tilt of the Mover and the Ball go to 0, as before the first drag.
  await useLayout(page, "Show");
  await operate(opened, () => page.getByRole("button", { name: "Release all", exact: true }).click());
  await expectPose(opened, AT_REST, "Release all returns Pan and Tilt of the Mover and the Ball to rest");
  await expectShownPose(opened, AT_REST);
});
