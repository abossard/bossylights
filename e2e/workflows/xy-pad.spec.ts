import type { Locator, Page } from "@playwright/test";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { framePeriod, query, request, send, sent } from "../api";
import { recordCommands, sentBy } from "../commands";
import { execute, faderTo, inOptions, record, recordCue2, stack, toggle as pressStack } from "../cue-stacks";
import { changes, expectShown, type Lit } from "../delta";
import { type Clock, expect, test } from "../engine";
import { barControls, cellControlsOf, expectStill, inLayout, openTempo, programmerOf, pressUndo, showFader, showLayout, tempoControlsOf, useLayout } from "../layout";
import { afterEngine, afterFile, settled } from "../settled";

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

/** Each channel of the output that is not 0, with its universe and value, for example { "1/21": 5 }. */
const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`${Math.floor(at / 512) + 1}/${(at % 512) + 1}`, value]] : [])));

/** The channels of a pose, also the channels with 0. */
const channelsOf = ({ mover, ball }: Pose): Lit => ({ ...Object.fromEntries(mover.map((value, at) => [`1/${1 + at}`, value])), ...Object.fromEntries(ball.map((value, at) => [`1/${31 + at}`, value])) });

/** The channels of `lit` that are not 0. */
const nonZero = (lit: Lit): Lit => Object.fromEntries(Object.entries(lit).filter(([, value]) => value !== 0));

/** The debug mode of the output (Q50): each channel of the output that is not 0. */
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

/** Checks the output in the debug mode of the engine after one more frame: only the channels of `wanted` that are not 0 differ from the output at rest, each with its value. */
async function expectLit(desk: Pick<Desk, "engine" | "clock" | "rest">, wanted: Lit, why: string) {
  await desk.clock.advance(await framePeriod(desk.engine));
  expect(changes(desk.rest, await litAt(desk.engine)), why).toEqual(nonZero(wanted));
}

/** The same check for the channels of `pose`. The UV wash and each other channel stay as they are. */
const expectPose = (desk: Desk, pose: Pose, why: string) => expectLit(desk, channelsOf(pose), why);

/** The same check in the debug mode of the UI, in the view Outputs. */
const expectShownPose = (desk: Desk, pose: Pose) => inLayout(desk.page, "Outputs", () => expectShown(desk.debug, channelsOf(pose)));

/** The cell of the grid of Execute at `column` and `row`, for example "Column 1, row 1" (A 22). */
const cellOf = (page: Page, column: number, row: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });

/** The XY pad of `group` in Execute (A 142). Its name starts with "XY pad of" and the group. */
const padOf = (page: Page, group: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("application", { name: new RegExp(`^XY pad of ${group}\\b`) });

/** Programmer: select `fixtures`, store them as the group `name`, then clear the selection. No value is set, so each press adds to the selection. */
async function storeGroup(page: Page, name: string, fixtures: string[]) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), true);
  await programmer.getByLabel("Group name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  await expect(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), false);
}

/** Programmer: select the fixture `fixture` only. A pad sets the group of its cell, and not the selection of the programmer. */
async function select(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  await toggle(programmerOf(page).getByRole("button", { name: fixture, exact: true }), true);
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

/** The content of the show file `file`. A file that is not written yet has none. */
function showIn(file: string): { controls?: unknown } | undefined {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { controls?: unknown }) : undefined;
  } catch {
    return undefined;
  }
}

/** The controls of Execute that the file `file` holds, as the picture of the engine has them. */
const controlsIn = (file: string): unknown => showIn(file)?.controls;

/** Each list of FX in `value`, a part of a show file. */
const fxIn = (value: unknown): unknown[] => (typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, part]) => (key === "fx" ? [part] : fxIn(part))) : []);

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

// FX-ITEM: a colour FX is an item of a cue. It gives each light of its group one colour at the level of its size fader, through the fades and the levels of its cue stack.
// 8 FX run at the same time: a press or a Go that needs one more shows a fault and changes nothing. With Chase timing the press books the most places of all cues of
// the cue stack, a fade between 2 cues included. With Cue timing the press and each Go book the places of their own cue, with the cue that fades out.
// An FX that fades out keeps its place until its fade ends, in the Fade in of the next cue and in the Fade out of its cue stack.
// Back is here the UV wash, the Mover, the Ball and LED Matrix line 1. The line has no dimmer channel, so its intensity scales its colour (A 19).

const FADE_MS = 2000;
const NO_FREE_PLACE = "8 FX run at the same time. Stop a cue stack first.";

/**
 * Each channel of a colour: the value of the colour wheel of the Mover at 1/8, then the channel of the colour of the Mover, of the first of the 10 pixels of the Ball
 * and of the first of the 80 pixels of LED Matrix line 1. Each next pixel is 4 channels further.
 */
const HUES = { Red: { wheel: 18, mover: 16, ball: 38, line: 1 }, White: { wheel: 2, mover: 19, ball: 41, line: 4 }, Blue: { wheel: 72, mover: 18, ball: 40, line: 3 } };

/**
 * Back in one colour: `dimmer` at the dimmers of the Mover (1/6, 1/14) and of the Ball (1/36), `uv` at the dimmer of the UV wash (1/27),
 * `colour` at the colour channels of the lights with a dimmer, and `line` at the colour of each pixel of the line.
 */
function backIn(hue: keyof typeof HUES, { dimmer, uv = dimmer, colour = 255, line = dimmer }: { dimmer: number; uv?: number; colour?: number; line?: number }): Lit {
  const { wheel, mover, ball, line: first } = HUES[hue];
  return {
    "1/6": dimmer,
    "1/8": wheel,
    "1/14": dimmer,
    [`1/${mover}`]: colour,
    "1/27": uv,
    "1/36": dimmer,
    ...Object.fromEntries(Array.from({ length: 10 }, (_, pixel) => [`1/${ball + 4 * pixel}`, colour])),
    ...Object.fromEntries(Array.from({ length: 80 }, (_, pixel) => [`2/${first + 4 * pixel}`, line])),
  };
}

/**
 * Checks the output in the middle of a Fade. A frame of a press can move the Fade by a step, so each value can differ by 2.
 * The colour wheel of the Mover jumps and does not fade, so it is not compared.
 */
async function expectHalfway(desk: Pick<Desk, "engine" | "rest">, wanted: Lit, why: string) {
  const found = changes(desk.rest, await litAt(desk.engine));
  const channels = Object.keys({ ...found, ...wanted }).filter((channel) => channel !== "1/8");
  const near = channels.map((channel): [string, number] => {
    const [is, should] = [found[channel] ?? 0, wanted[channel] ?? 0];
    return [channel, Math.abs(is - should) <= 2 ? should : is];
  });
  expect(nonZero(Object.fromEntries(near)), why).toEqual(nonZero(Object.fromEntries(channels.map((channel) => [channel, wanted[channel] ?? 0]))));
}

/** The desk with the 2 universes of the output and the group Back of `fixtures`. The output is at rest. */
async function deskWithBack(page: Page, engine: string, to: string, clock: Clock, fixtures = ["UV wash", "Mover", "Ball", "LED Matrix line 1"]) {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 2 }, rate: "60" } })).toBe("Accepted");
  await clock.advance(await framePeriod(engine));
  const rest = await litAt(engine);
  expect(rest).toEqual({ "1/21": 5 });
  await storeGroup(page, BACK, fixtures);
  return { engine, clock, rest };
}

/** Opens the options of `fixture`, which has the channel `channel`, in Patch. */
async function fixtureOptions(page: Page, fixture: string, channel: string) {
  await useLayout(page, "Patch");
  const patch = page.getByRole("region", { name: "Patch" });
  await patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: channel, exact: true }).click();
  await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
  return page.getByLabel(`Options of ${fixture}`, { exact: true });
}

/** The group of Cue `n` in the options of a cue stack. */
const cueIn = (options: Locator, n: number) => options.getByRole("group", { name: `Cue ${n}`, exact: true });

/** The FX of Cue `n`, at the end of the options. The button FX of the cue opens them. */
async function fxPart(options: Locator, n: number) {
  const button = cueIn(options, n).getByRole("button", { name: /^FX\b/ });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  return options.getByRole("region", { name: `FX of Cue ${n}`, exact: true });
}

/** The group of FX `at` of Cue `n`. */
const fxOf = async (options: Locator, n: number, at = 1) => (await fxPart(options, n)).getByRole("group", { name: `FX ${at}`, exact: true });

/** The list `list` of `part`. Its name has the picked name at its end. */
const listOf = (part: Locator, list: "Add FX" | "Shape" | "Colour") => part.getByRole("combobox", { name: new RegExp(`^${list}\\b`) });

/** Picks `name` in the list `list` of `part`. */
async function pick(part: Locator, list: Parameters<typeof listOf>[1], name: string) {
  await listOf(part, list).click();
  await part.getByRole("option", { name, exact: true }).click();
}

const faderOf = (fx: Locator, name: "Size" | "Speed") => fx.getByRole("slider", { name, exact: true });

/** Moves the Speed of an FX to its end at the bottom or at the top. */
async function speedTo(fx: Locator, percent: 0 | 200) {
  await faderOf(fx, "Speed").press(percent === 0 ? "Home" : "End");
  await expect(faderOf(fx, "Speed")).toHaveAttribute("aria-valuenow", String(percent));
}

/** One drag of `fader`: from its middle down by a fifth of its height, in 5 moves. */
async function dragDown(fader: Locator) {
  await fader.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await fader.boundingBox())!;
  const { mouse } = fader.page();
  await mouse.move(x + width / 2, y + height / 2);
  await mouse.down();
  await mouse.move(x + width / 2, y + height * 0.7, { steps: 5 });
  await mouse.up();
}

/**
 * "Add FX" in Cue `n`: FX `at` of the cue, of the group `group`. A new FX is a Circle, 60° wide and 40° high, with no turn, with its heads over the full cycle,
 * at the Speed 100% and the Size 100%. It gives the group of the FX in the options.
 */
async function addFx(options: Locator, n: number, group = BACK, at = 1) {
  await pick(await fxPart(options, n), "Add FX", group);
  const fx = await fxOf(options, n, at);
  await expect(fx).toContainText(group);
  await expect(listOf(fx, "Shape")).toHaveAccessibleName(/Circle$/);
  for (const [label, value] of Object.entries({ Width: "60", Height: "40", Turn: "0", Spread: "100" })) await expect(fx.getByLabel(label, { exact: true })).toHaveValue(value);
  for (const name of ["Speed", "Size"] as const) await expect(faderOf(fx, name)).toHaveAttribute("aria-valuenow", "100");
  await expect(listOf(fx, "Colour"), "a movement has no colour").toHaveCount(0);
  return fx;
}

/** FX `at` of Cue `n`, an FX of one colour of the group Back: White and with the Size 100%. */
async function addColour(options: Locator, n: number, at = 1) {
  const fx = await addFx(options, n, BACK, at);
  await pick(fx, "Shape", "One colour");
  await expect(listOf(fx, "Colour")).toHaveAccessibleName(/White$/);
  await expect(faderOf(fx, "Size")).toHaveAttribute("aria-valuenow", "100");
  for (const label of ["Width", "Height", "Turn", "Spread"]) await expect(fx.getByLabel(label, { exact: true }), `a colour has no ${label}`).toHaveCount(0);
}

/** Selects `name` in the choice `choice` of the options of a cue stack. */
async function choose(options: Locator, choice: "Timing" | "Playback" | "Speed" | "Start" | "Priority level", name: string) {
  const radio = options.getByRole("radiogroup", { name: choice, exact: true }).getByRole("radio", { name, exact: true });
  await radio.click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
}

/** Presses Remove of FX `at` of Cue `n`, and presses again. The next FX of the cue gets the number `at`. */
async function removeFx(options: Locator, n: number, at = 1) {
  const all = (await fxPart(options, n)).getByRole("group", { name: /^FX \d$/ });
  const before = await all.count();
  const fx = await fxOf(options, n, at);
  await fx.getByRole("button", { name: `Remove FX ${at}`, exact: true }).click();
  await fx.getByRole("button", { name: `Press again to remove FX ${at}`, exact: true }).click();
  await expect(all).toHaveCount(before - 1);
}

/** Types `text` in the field `label` of `part` and presses Enter. The field keeps the text. */
async function type(part: Locator, label: "Fade in" | "Fade out" | "Solo group" | "Width" | "Height" | "Turn" | "Spread", text: string) {
  const field = part.getByLabel(label, { exact: true });
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue(text);
}

test("add a colour FX to a cue and press the button: each light of its group has the colour at the size of the FX, through the Fade in, each level and the Fade out of the cue stack. The show file keeps the FX, and Remove FX takes it from the cue", { tag: ["@FX-ITEM"] }, async ({ page, engine, network, clock, reopen, show }, testInfo) => {
  const to = (await network.plug("Strip")).address;
  const desk = await deskWithBack(page, engine, to, clock);
  const period = await framePeriod(engine);
  const half = () => desk.clock.advance(FADE_MS / 2 - Math.ceil(period / 2));
  const end = () => desk.clock.advance(FADE_MS / 2 + period);

  // Cue stack 1 holds the Mover at 20%. It gets the Fade in 2 s, the Fade out 2 s and a red FX of Back, while it does not run.
  await record(page, show, "Mover", 20, 1);
  await pressStack(page, 1, false);
  await inOptions(page, 1, async (options) => {
    await type(cueIn(options, 1), "Fade in", "2");
    await type(options, "Fade out", "2");
    await addColour(options, 1);
    await pick(await fxOf(options, 1), "Colour", "Red");
    await expect(listOf(await fxOf(options, 1), "Colour")).toHaveAccessibleName(/Red$/);
  });
  await expectLit(desk, {}, "An FX in a cue of a cue stack that does not run changes no output");

  await pressStack(page, 1, true);
  await half();
  await expectHalfway(desk, backIn("Red", { dimmer: 128, colour: 128, line: 64 }), "In the middle of the Fade in each value of the FX is half, and the line has half of the half colour");
  await end();
  await expectLit(desk, backIn("Red", { dimmer: 255 }), "After the Fade in the FX has its colour at full, over the 20% of the cue");

  await inOptions(page, 1, async (options) => faderTo(faderOf(await fxOf(options, 1), "Size"), 50));
  await expectLit(desk, backIn("Red", { dimmer: 128 }), "Size 50% scales the intensity of the FX, not the colour of a light with a dimmer");

  const curve = (await fixtureOptions(page, "UV wash", "1/27")).getByRole("radiogroup", { name: "Dimmer curve", exact: true }).getByRole("radio", { name: "Square law", exact: true });
  await curve.click();
  await expect(curve).toHaveAttribute("aria-checked", "true");
  await expectLit(desk, backIn("Red", { dimmer: 128, uv: 64 }), "Square law acts on the level of the FX: Size 50% gives 25% at the UV wash");

  await pressStack(page, 1, false);
  await half();
  await expectHalfway(desk, backIn("Red", { dimmer: 64, uv: 32, colour: 128, line: 32 }), "In the middle of the Fade out each value of the FX is half");
  await end();
  await expectLit(desk, {}, "After the Fade out the output is at rest");

  // The fader of the cue stack is a level above the size of the FX.
  await inOptions(page, 1, (options) => choose(options, "Playback", "Fader"));
  const HALF_FADER = backIn("Red", { dimmer: 64, uv: 32 });
  const fader = execute(page).getByRole("slider", { name: "Cue stack 1", exact: true });
  await faderTo(fader, 50);
  await desk.clock.advance(FADE_MS);
  await expectLit(desk, HALF_FADER, "The fader at 50% halves the level of the FX again");
  await fader.press("Home");
  await desk.clock.advance(FADE_MS);
  await expectLit(desk, {}, "The fader at 0% stops the cue stack");

  const saved = testInfo.outputPath("fx.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => fxIn(showIn(saved))).toEqual([[{ group: BACK, kind: { Colour: { red: 100, green: 0, blue: 0 } }, speed: 100, size: 50 }]]);
  const copy = testInfo.outputPath("fx-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const opened = { engine: again.engine, clock: again.clock, rest: desk.rest };
  await useLayout(page, "Show");
  await faderTo(fader, 50);
  await opened.clock.advance(FADE_MS);
  await expectLit(opened, HALF_FADER, "After Open the FX gives the same values");
  await fader.press("Home");
  await opened.clock.advance(FADE_MS);
  await expectLit(opened, {}, "The fader at 0% stops the cue stack");

  await inOptions(page, 1, async (options) => {
    await expect(listOf(await fxOf(options, 1), "Colour")).toHaveAccessibleName(/Red$/);
    await removeFx(options, 1);
  }, fader);
  await faderTo(fader, 100);
  await opened.clock.advance(FADE_MS);
  await expectLit(opened, { "1/6": 51, "1/14": 51 }, "With no FX the cue has only its Mover at 20%");
  const red = backIn("Red", { dimmer: 128, uv: 64 });
  await pressUndo(page);
  await expectLit(opened, red, "Undo takes back Remove FX, and nothing else");
  await inOptions(page, 1, async (options) => {
    await expectStill(page, async () => void (await addFx(options, 1, BACK, 2)), "an FX comes in the options");
    await pressUndo(page);
    await expect((await fxPart(options, 1)).getByRole("group", { name: /^FX \d$/ }), "Undo takes back Add FX, and nothing else").toHaveCount(1);
  }, fader);
  await expectLit(opened, red, "The first FX goes on");
});

test("8 FX run at the same time: a press that needs one more, and a Go that needs one more, show a fault and change nothing, until another cue stack stops and its Fade out ends, or the Fade in of the next cue ends. A cue stack that stops for another one of its solo group gives its places to it", { tag: ["@FX-ITEM"] }, async ({ page, engine, network, clock, show }) => {
  const to = (await network.plug("Strip")).address;
  const desk = await deskWithBack(page, engine, to, clock);
  const alert = page.getByRole("region", { name: "Execute", exact: true }).getByRole("alert");
  /** Back in the output. Each cue stack also holds the Strobe, at 1/81 to 1/87, which is not compared. */
  const back = async () => {
    await clock.advance(await framePeriod(engine));
    return Object.fromEntries(Object.entries(changes(desk.rest, await litAt(engine))).filter(([channel]) => !/^1\/8[1-7]$/.test(channel)));
  };
  const colour = (hue: keyof typeof HUES) => nonZero(backIn(hue, { dimmer: 255 }));
  /** A press on `button` that the desk refuses: the fault shows, and Back stays as it is. */
  const refuse = async (button: Locator) => {
    await expect(alert).toHaveCount(0);
    const before = await back();
    await button.click();
    await expect(alert).toHaveText(NO_FREE_PLACE);
    expect(await back(), "A refused press changes no output").toEqual(before);
  };
  const refuseStack = async (id: number) => {
    await useLayout(page, "Show");
    await refuse(stack(page, id));
    await expect(stack(page, id)).toHaveAttribute("aria-pressed", "false");
  };
  /** Records Cue stack `id` with the Strobe and stops it. */
  const recorded = async (id: number) => {
    await record(page, show, "Strobe", 100, id);
    await pressStack(page, id, false);
  };

  // 9 cue stacks with 1 FX each: 8 are White, and Cue stack 9 is Blue. Cue stack 1 has the Fade out 2 s.
  for (let id = 1; id <= 9; id++) {
    await recorded(id);
    await inOptions(page, id, async (options) => {
      await addColour(options, 1);
      if (id === 1) await type(options, "Fade out", "2");
      if (id === 9) await pick(await fxOf(options, 1), "Colour", "Blue");
    });
  }
  for (let id = 1; id <= 8; id++) await pressStack(page, id, true);
  expect(await back()).toEqual(colour("White"));
  await refuseStack(9);

  // Cue stack 1 keeps its place while it fades out.
  await pressStack(page, 1, false);
  await refuseStack(9);
  await clock.advance(FADE_MS);
  await pressStack(page, 9, true);
  await expect(alert).toHaveCount(0);
  expect(await back(), "After the Fade out of Cue stack 1 the ninth FX runs").toEqual(colour("Blue"));

  // Cue stack 10: Chase timing, 2 cues with 1 FX each and a Fade in, so it takes 2 places. 8 FX run: one free place is not enough.
  await recorded(10);
  await recordCue2(page, "Strobe", 100, 10);
  await inOptions(page, 10, async (options) => {
    await type(cueIn(options, 1), "Fade in", "2");
    await addColour(options, 1);
    await addColour(options, 2);
  });
  await refuseStack(10);
  await pressStack(page, 2, false);
  await refuseStack(10);
  await pressStack(page, 3, false);
  await pressStack(page, 10, true);
  await clock.advance(FADE_MS);
  expect(await back(), "With 2 free places the Chase runs").toEqual(colour("White"));

  // Cue stack 11: Cue timing, and only its Cue 2 has an FX. It starts while 8 FX run, and its Go needs a place.
  await recorded(11);
  await recordCue2(page, "Strobe", 100, 11);
  await inOptions(page, 11, async (options) => {
    await choose(options, "Timing", "Cue timing");
    await addColour(options, 2);
    await pick(await fxOf(options, 2), "Colour", "Blue");
  });
  await pressStack(page, 11, true);
  const row = execute(page).getByRole("group", { name: "Cue stack 11", exact: true });
  const active = row.getByRole("group", { name: "Active cue", exact: true });
  const go = row.getByRole("button", { name: "Go", exact: true });
  await expect(active).toHaveText("Cue 1");
  await refuse(go);
  await expect(active).toHaveText("Cue 1");
  await pressStack(page, 4, false);
  await go.click();
  await expect(active).toHaveText("Cue 2");
  await expect(alert).toHaveCount(0);
  expect(await back(), "With a free place Go starts the FX of Cue 2").toEqual(colour("Blue"));

  // While Cue stack 11 waits for the bar it takes no Go. So after the bar it has its Cue 1, which has no FX: one place is free, and its Go needs one.
  await pressStack(page, 11, false);
  await inOptions(page, 11, (options) => choose(options, "Start", "Bar"));
  const { beat, bpm } = (await query(engine)).state.clock;
  const beats = (count: number) => clock.advance(Math.ceil((count * 60_000) / bpm));
  await beats(4 - (beat % 4) + 0.5);
  await pressStack(page, 11, true);
  await go.click();
  await settled(page);
  await beats(4);
  await expect(active).toHaveText("Cue 1");
  await pressStack(page, 4, true);
  await refuse(go);
  await expect(active).toHaveText("Cue 1");
  await pressStack(page, 4, false);
  await go.click();
  await expect(active).toHaveText("Cue 2");

  // Go to Cue 1 with a Fade in needs 2 places: for its FX, and for the FX of Cue 2, which keeps its place until the Fade in ends.
  await inOptions(page, 11, async (options) => {
    await type(cueIn(options, 1), "Fade in", "2");
    await addColour(options, 1);
    await pick(await fxOf(options, 1), "Colour", "Blue");
  });
  await refuse(go);
  await expect(active).toHaveText("Cue 2");
  await pressStack(page, 5, false);
  await go.click();
  await expect(active).toHaveText("Cue 1");
  await refuseStack(5);
  await clock.advance(FADE_MS);
  await pressStack(page, 5, true);
  await expect(alert).toHaveCount(0);

  // Cue stack 10 and Cue stack 2 are in one solo group. Cue stack 10 has the Fade out 0 s, so its 2 places are free for Cue stack 2 in the frame of the press.
  // Cue stack 2 has the Fade out 2 s and keeps its place in it: with 7 FX, the 2 places of Cue stack 10 are too many.
  for (const id of [10, 2]) await inOptions(page, id, (options) => type(options, "Solo group", "Front"));
  await inOptions(page, 2, (options) => type(options, "Fade out", "2"));
  await pressStack(page, 2, true);
  await expect(stack(page, 10)).toHaveAttribute("aria-pressed", "false");
  await expect(alert).toHaveCount(0);
  await refuseStack(10);
  await expect(stack(page, 2)).toHaveAttribute("aria-pressed", "true");
});

// FX-MOVE: a movement FX of a cue moves Pan and Tilt of each head of its group around the position below, each over its own travel. One cycle at the Speed 100% is 4 beats:
// 2 s at the tempo 120. Head k of n heads is Spread × k / n of a cycle behind the first head. The heads are the lights of the group in the order of its cells, and a hole is no head:
// the UV wash is 1 head, the Mover has 3 (itself, Spot and Wash), and the Ball has 11 (itself and 10 pixels). The first light of the Mover and of the Ball has Pan and Tilt.
// The words of a position go from 0 to 65535 over 540° of Pan, over 190° of Tilt of the Mover, and from 0 to 49151 over 360° of Tilt of the Ball.

const CYCLE_MS = 2000;

/** The bytes of a position from the words of Pan and Tilt of the Mover and of the Ball. */
function poseOf(mover: [pan: number, tilt: number], ball: [pan: number, tilt: number] = [0, 0]): Pose {
  const bytes = ([pan, tilt]: [number, number]): Pose["mover"] => [pan >> 8, pan & 255, tilt >> 8, tilt & 255];
  return { mover: bytes(mover), ball: bytes(ball) };
}

/** Half of Pan and Tilt of each fixture: the position below the FX. */
const HALF_MOVER: [number, number] = [32768, 32768];
const HALF_BALL: [number, number] = [32768, 24576];

/** The corners of Square true, 60° wide and 40° high, around the half: 1, 2, 3 and 4, each for a quarter of the cycle. A corner is 30° of Pan and 20° of Tilt from the middle. */
type Corner = 1 | 2 | 3 | 4;
const MOVER_IN: Record<Corner, [number, number]> = { 1: [36409, 39666], 2: [36409, 25870], 3: [29127, 25870], 4: [29127, 39666] };
const BALL_IN: Record<Corner, [number, number]> = { 1: [36409, 27307], 2: [36409, 21845], 3: [29127, 21845], 4: [29127, 27307] };

/** The words of Back for each Shape at the start of its cycle, 60° wide and 40° high, with a Turn of 30°. The Mover is 1/15 of a cycle behind the first head, and the Ball 4/15. */
const SHAPES: Array<{ shape: string; mover: [number, number]; ball: [number, number] }> = [
  { shape: "Circle", mover: [35159, 36121], ball: [35777, 22292] },
  { shape: "Eight", mover: [36220, 34381], ball: [31986, 24755] },
  { shape: "Line", mover: [36757, 33499], ball: [32312, 24543] },
  { shape: "Line 2", mover: [36552, 33462], ball: [34806, 24724] },
  { shape: "Diamond", mover: [33481, 37671], ball: [29665, 26588] },
  { shape: "Square", mover: [30181, 40730], ball: [28822, 23986] },
  { shape: "Square choppy", mover: [35921, 27594], ball: [31554, 22211] },
  { shape: "Square true", mover: [30829, 43916], ball: [28401, 24259] },
  { shape: "Leaf", mover: [33912, 38168], ball: [35709, 22336] },
];

/** Records the position of the drag to `point` on the pad of `group` as the new Cue stack `id`. It starts. */
async function recordPosition(desk: Desk, group: string, point: Point, id: number) {
  await drag(desk, { group, points: [point] });
  await useLayout(desk.page, "Programmer");
  await programmerOf(desk.page).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(desk.page, "Show");
  await expect(stack(desk.page, id)).toHaveAttribute("aria-pressed", "true");
}

/** The drag to the middle of the pad of `group`: half of Pan and Tilt of each of its fixtures. */
const toHalf = (group: string): Point => ({ at: [50, 50], pose: group === BACK ? poseOf(HALF_MOVER, HALF_BALL) : poseOf(HALF_MOVER), why: `The middle of the pad of ${group} is half of Pan and Tilt` });

/** The desk at the tempo 120 with the XY pad of `group`, and with Cue stack 1, which holds `group` at half of its Pan and Tilt and does not run. Back is the UV wash, the Mover and the Ball, and Spot is the Mover. */
async function deskAtHalf(page: Page, engine: string, to: string, clock: Clock, group: string): Promise<Desk> {
  const { rest } = await deskWithBack(page, engine, to, clock, ["UV wash", "Mover", "Ball"]);
  await recordCommands(page);
  if (group === SPOT) await storeGroup(page, SPOT, ["Mover"]);
  const desk: Desk = { page, engine, clock, rest, debug: await debugOf(page, to) };
  await useLayout(page, "Show");
  await openTempo(page);
  const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
  await tempo.fill("120");
  await tempo.press("Enter");
  await expect(tempo).toHaveValue("120");
  await putXyPad(page, group, 1, 1);
  await recordPosition(desk, group, toHalf(group), 1);
  await expectPose(desk, toHalf(group).pose, "Cue stack 1 holds the position");
  await pressStack(page, 1, false);
  await expectLit(desk, {}, "Cue stack 1 does not run");
  return desk;
}

/** A movement of the Shape `shape` of `group` as the FX of Cue `n`. */
async function addMove(options: Locator, n: number, group: string, shape: string) {
  const fx = await addFx(options, n, group);
  await pick(fx, "Shape", shape);
  await expect(listOf(fx, "Shape")).toHaveAccessibleName(new RegExp(`${shape}$`));
  return fx;
}

/** The place of an FX on its path, in cycles since the start of its cue stack, which started in the last frame. It counts on from its place when the time of a cycle changes. */
async function pathOf({ clock }: Desk, cycleMs = CYCLE_MS) {
  let [from, cycles, cycle] = [await clock.now(), 0, cycleMs];
  return {
    /** Runs the engine until the FX is at `place`. */
    to: async (place: number) => clock.advance(Math.round(from + (place - cycles) * cycle - (await clock.now()))),
    /** `act` changes the time of a cycle to `cycleMs`. */
    change: async (cycleMs: number, act: () => Promise<void>) => {
      await act();
      const now = await clock.now();
      [from, cycles, cycle] = [now, cycles + (now - from) / cycle, cycleMs];
    },
    /** The place now. */
    now: async () => cycles + ((await clock.now()) - from) / cycle,
  };
}

test("a movement FX has 9 shapes: with the Speed at 0% each head stays at its place on the shape, around the position of the cue, over its own travel, and after Open too. Undo takes back 1 press, and 1 drag of the Size", { tag: ["@FX-MOVE", "@FX-ITEM"] }, async ({ page, engine, network, clock, reopen }, testInfo) => {
  const desk = await deskAtHalf(page, engine, (await network.plug("Strip")).address, clock, BACK);
  await inOptions(page, 1, async (options) => {
    const fx = await addMove(options, 1, BACK, "Line 2");
    await speedTo(fx, 0);
    await type(fx, "Turn", "30");
  });
  await expectLit(desk, {}, "An FX in a cue of a cue stack that does not run changes no output");

  await pressStack(page, 1, true);
  await inOptions(page, 1, async (options) => {
    for (const { shape, mover, ball } of SHAPES) {
      await pick(await fxOf(options, 1), "Shape", shape);
      await expectPose(desk, poseOf(mover, ball), `${shape}: the Mover and the Ball are at their places at the start of the cycle`);
    }
  });
  await clock.advance(CYCLE_MS / 4);
  const leaf = poseOf(SHAPES.at(-1)!.mover, SHAPES.at(-1)!.ball);
  await expectPose(desk, leaf, "With the Speed at 0% no head moves");
  await pressUndo(page);
  await expectPose(desk, poseOf(SHAPES.at(-2)!.mover, SHAPES.at(-2)!.ball), "Undo takes back the last Shape, with nothing else");
  await inOptions(page, 1, async (options) => pick(await fxOf(options, 1), "Shape", "Leaf"));
  await expectPose(desk, leaf, "The Shape is Leaf again");
  await inOptions(page, 1, async (options) => {
    const size = faderOf(await fxOf(options, 1), "Size");
    const shown = async () => Number(await size.getAttribute("aria-valuenow"));
    const sizes = [100];
    for (const drag of ["first", "second"]) {
      expect((await operate(desk, () => dragDown(size))).length, `the ${drag} drag sends more than 1 change`).toBeGreaterThan(1);
      sizes.unshift(await shown());
      expect(sizes[0], `the ${drag} drag makes the Size smaller`).toBeLessThan(sizes[1]);
    }
    for (const before of sizes.slice(1)) {
      await pressUndo(page);
      await expect(size, "Undo takes back 1 drag of the Size").toHaveAttribute("aria-valuenow", String(before));
    }
    const fx = await fxOf(options, 1);
    const width = fx.getByLabel("Width", { exact: true });
    await type(fx, "Width", "90");
    await pressUndo(page);
    await expect(width, "After Undo the field shows the value of the desk").toHaveValue("60");
    // Another client changes the Size while the operator types: the picture that brings it leaves the text.
    await width.fill("75");
    expect(await send(engine, { PutFx: { look: 1, cue: 1, at: 1, fx: { group: BACK, kind: { Move: { shape: "Leaf", width: 60, height: 40, turn: 30, spread: 100 } }, speed: 0, size: 50 } } })).toBe("Accepted");
    await expect(size).toHaveAttribute("aria-valuenow", "50");
    await expect(width, "The text stays while new pictures come").toHaveValue("75");
    await width.press("Escape");
    await pressUndo(page);
    await expect(size).toHaveAttribute("aria-valuenow", "100");
  });
  await expectPose(desk, leaf, "The Size is 100% again");

  const saved = testInfo.outputPath("move.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => fxIn(showIn(saved))).toEqual([[{ group: BACK, kind: { Move: { shape: "Leaf", width: 60, height: 40, turn: 30, spread: 100 } }, speed: 0, size: 100 }]]);
  const copy = testInfo.outputPath("move-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await pressStack(page, 1, true);
  await expectPose({ ...desk, engine: again.engine, clock: again.clock }, leaf, "After Open the FX gives the same positions");
});

test("a movement FX runs through its shape: the Spread and the cells of the group set how far each head is behind, the Speed of the FX and of its cue stack set how fast it goes on, the Size how far it goes, and each running FX reports its load", { tag: ["@FX-MOVE", "@FX-ITEM"] }, async ({ page, engine, network, clock }) => {
  const desk = await deskAtHalf(page, engine, (await network.plug("Strip")).address, clock, BACK);
  const expectIn = (mover: Corner, ball: Corner, why: string) => expectPose(desk, poseOf(MOVER_IN[mover], BALL_IN[ball]), why);
  /** Changes FX 1 of the cue stack, while it runs. */
  const change = (act: (fx: Locator) => Promise<void>) => inOptions(page, 1, async (options) => act(await fxOf(options, 1)));

  await inOptions(page, 1, async (options) => type(await addMove(options, 1, BACK, "Square true"), "Spread", "0"));
  await pressStack(page, 1, true);
  const path = await pathOf(desk);
  for (const [quarter, corner] of ([1, 2, 3, 4] as const).entries()) {
    await path.to(0.1 + quarter / 4);
    await expectIn(corner, corner, `With the Spread 0% both fixtures are in corner ${corner}`);
  }

  await change((fx) => type(fx, "Spread", "100"));
  await path.to(1.15);
  await expectIn(1, 4, "With the Spread 100% the Mover is 1/15 of a cycle behind the first head, and the Ball 4/15");
  await path.to(1.4);
  await expectIn(2, 1, "The Ball follows the Mover through the corners");

  // The cells of Back: 2 holes, the Ball, 3 holes, the Mover and the UV wash. So the Ball is the first head, and the Mover is 11/15 of a cycle behind.
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  for (const pressed of [true, false]) await toggle(programmer.getByRole("button", { name: BACK, exact: true }), pressed);
  await programmer.getByLabel("Columns", { exact: true }).fill("8");
  await programmer.getByLabel("Columns", { exact: true }).press("Enter");
  const cell = (column: number) => programmer.getByRole("grid", { name: BACK, exact: true }).getByRole("gridcell", { name: `Column ${column}, row 1`, exact: true });
  for (const [fixture, from, to] of [["UV wash", 1, 8], ["Mover", 2, 7]] as const) {
    await cell(from).click();
    await cell(to).click();
    await programmer.getByRole("button", { name: "Move fixture", exact: true }).click();
    await expect(cell(to)).toHaveText(fixture);
    await toggle(programmer.getByRole("button", { name: fixture, exact: true }), false);
  }
  await path.to(3.32);
  await expectIn(3, 2, "The heads follow the order of the cells, and a hole is no head");

  await change((fx) => type(fx, "Spread", "0"));
  await path.to(3.6);
  await expectIn(3, 3, "With the Spread 0% both fixtures are in corner 3");
  await path.change(Infinity, () => change((fx) => speedTo(fx, 0)));
  await expectIn(3, 3, "The Speed 0% stops the FX at its place");
  await clock.advance(CYCLE_MS / 2);
  await expectIn(3, 3, "With the Speed 0% it stays there");
  await path.change(CYCLE_MS / 2, () => change((fx) => speedTo(fx, 200)));
  await expectIn(3, 3, "The Speed 200% goes on from this place");
  await path.to(3.85);
  await expectIn(4, 4, "With the Speed 200% the FX is in the next corner after half of the time");
  await path.to(4.05);
  await path.change(CYCLE_MS, () => inOptions(page, 1, (options) => choose(options, "Speed", "Half")));
  await expectIn(1, 1, "The Speed Half of the cue stack goes on from this place");
  await path.to(4.35);
  await expectIn(2, 2, "At Half the FX needs the time of the Speed 100% to the next corner");
  await path.change(CYCLE_MS / 2, () => inOptions(page, 1, (options) => choose(options, "Speed", "Normal")));
  await path.change(Infinity, () => change((fx) => speedTo(fx, 0)));

  // Size: half of 30° of Pan and of 20° of Tilt.
  await change((fx) => faderTo(faderOf(fx, "Size"), 50));
  await expectPose(desk, poseOf([34588, 29319], [34588, 23211]), "The Size 50% halves the distance to the position of the cue");

  // Each running FX reports its work, by its place from 1 to 8, in the load of the engine and to the view Engine.
  const loads = async () => {
    const { state, load } = await query(engine);
    const parts = (load as unknown as { fx?: Array<{ count: number } | null> }).fx;
    return { frame: Number(state.frame), counts: parts?.map((part) => part?.count ?? null) };
  };
  expect((await loads()).counts?.map((count) => count !== null), "1 FX runs, and it reports its load").toEqual([true, ...Array(7).fill(false)]);
  await inOptions(page, 1, async (options) => void (await addFx(options, 1, BACK, 2)));
  const before = await loads();
  expect(before.counts?.map((count) => count !== null), "2 FX run, and each one reports its load").toEqual([true, true, ...Array(6).fill(false)]);
  await clock.advance(CYCLE_MS);
  const after = await loads();
  const frames = after.frame - before.frame;
  expect(after.counts?.map((count, at) => count === null ? null : count - (before.counts?.[at] ?? 0)), "each FX counts each frame of the engine").toEqual([frames, frames, ...Array(6).fill(null)]);
  const readingsOf = async (number: number) => {
    const answer = await request(engine, { Engine: { part: { kind: "fx", number }, text: false } } as unknown as Parameters<typeof request>[1]);
    return (answer as unknown as { Engine: { readings: Array<{ measure: string; values: unknown[] }> } }).Engine.readings.filter(({ values }) => values.length > 0).map(({ measure }) => measure);
  };
  expect(await Promise.all([1, 2, 3].map(readingsOf)), "the view Engine has the time of FX 1 and FX 2").toEqual([["time"], ["time"], []]);
  const { lines } = ((await request(engine, { Engine: { text: false } })) as { Engine: { lines: unknown[] } }).Engine;
  expect(lines, "Cue stack 1 counts in seconds, and its movement gets the beats of the tempo").toContainEqual({ from: { kind: "tempo", number: 1 }, to: { kind: "cuestack", number: 1 } });
  await showLayout(page, "Engine");
  const view = page.getByRole("region", { name: "Engine", exact: true });
  const graph = view.getByRole("group", { name: "Graph", exact: true });
  await expect(graph.getByRole("button", { name: /^FX \d/ }), "the view Engine shows each FX that runs").toHaveCount(2);
  await view.getByRole("button", { name: "Control", exact: true }).click();
  await expect(graph.getByRole("button", { name: /^Cue stack 1\b/ }), "Cue stack 1 controls the lights of its FX").toContainText("controls 1 light");
  await expect(graph.getByRole("button", { name: /^FX \d/ }), "the view Control has no FX, because an FX has no light of its own").toHaveCount(0);
  await showLayout(page, "Show");

  // FX 1 gives a colour and FX 2 is the movement. After a new Speed the count of FX 2 is its own: it goes on when FX 3 comes, and when FX 1 goes.
  await pressStack(page, 1, false);
  await inOptions(page, 1, async (options) => {
    await pick(await fxOf(options, 1), "Shape", "One colour");
    await pick(await fxOf(options, 1, 2), "Shape", "Square true");
    await type(await fxOf(options, 1, 2), "Spread", "0");
  });
  await pressStack(page, 1, true);
  const own = await pathOf(desk);
  const expectWhiteIn = (corner: Corner, why: string) => expectLit(desk, { ...backIn("White", { dimmer: 255, line: 0 }), ...channelsOf(poseOf(MOVER_IN[corner], BALL_IN[corner])) }, why);
  await own.to(0.4);
  await own.change(CYCLE_MS / 2, () => inOptions(page, 1, async (options) => speedTo(await fxOf(options, 1, 2), 200)));
  await inOptions(page, 1, (options) => addColour(options, 1, 3));
  await own.to(0.6);
  await expectWhiteIn(3, "The movement goes on from its place when another FX comes");
  await inOptions(page, 1, (options) => removeFx(options, 1));
  await own.to(0.85);
  await expectWhiteIn(4, "The movement goes on from its place when another FX goes");
});

test("a movement FX fades with its cue and goes on from one cue to the next: in the Fade in and the Fade out the fixture is on the line between the output below and the place of the FX, Go to a cue with the same FX keeps its place, and the fader of the cue stack sets how far it goes", { tag: ["@FX-MOVE", "@FX-ITEM"] }, async ({ page, engine, network, clock }) => {
  const desk = await deskAtHalf(page, engine, (await network.plug("Strip")).address, clock, SPOT);
  /** Pan and Tilt of the Mover at the output, as words. */
  const mover = async () => {
    const lit = await litAt(engine);
    const word = (address: number) => (lit[`1/${address}`] ?? 0) * 256 + (lit[`1/${address + 1}`] ?? 0);
    return [word(1), word(3)];
  };
  /** Checks that the Mover is at the part `part` of the line from 0 to `corner`. A press can move the part by some frames, so the check is that Pan and Tilt have the same part. */
  const expectPart = async (corner: Corner, part: number, why: string) => {
    const [pan, tilt] = await mover();
    const [panThere, tiltThere] = MOVER_IN[corner];
    const found = pan / panThere;
    expect(Math.abs(found - part), `${why}: Pan ${pan} is ${found} of ${panThere}`).toBeLessThan(0.05);
    expect(Math.abs(tilt - found * tiltThere), `${why}: Tilt ${tilt} is the same part of ${tiltThere}`).toBeLessThanOrEqual(2);
  };
  await inOptions(page, 1, async (options) => {
    await addMove(options, 1, SPOT, "Square true");
    await type(cueIn(options, 1), "Fade in", "2");
    await type(options, "Fade out", "2");
  });

  await pressStack(page, 1, true);
  const first = await pathOf(desk);
  await first.to(0.4);
  await expectPart(2, 0.4, "In the Fade in the position and the FX have the same part");
  await first.to(0.6);
  await expectPart(3, 0.6, "The FX runs in the Fade in");
  await first.to(1.1);
  await expectPose(desk, poseOf(MOVER_IN[1]), "After the Fade in the FX has its full size");
  await first.to(1.4);
  await pressStack(page, 1, false);
  const stopped = await first.now();
  await first.to(stopped + 0.5);
  await expectPart(4, 0.5, "The FX runs on in the Fade out, and has the same part as the position");
  await first.to(stopped + 1);
  await expectLit(desk, {}, "After the Fade out the output is at rest");

  // Cue 2 has the same position and the same FX, with a Fade in of 2 s.
  await drag(desk, { group: SPOT, points: [toHalf(SPOT)] });
  await inOptions(page, 1, async (options) => {
    await options.getByRole("button", { name: "Record Cue 2", exact: true }).click();
    await expect(cueIn(options, 2)).toHaveCount(1);
    await addMove(options, 2, SPOT, "Square true");
    await type(cueIn(options, 1), "Fade in", "0");
    await type(cueIn(options, 2), "Fade in", "2");
    await choose(options, "Timing", "Cue timing");
  });
  await pressStack(page, 1, true);
  const second = await pathOf(desk);
  await second.to(0.1);
  await expectPose(desk, poseOf(MOVER_IN[1]), "Cue 1 has no Fade in, so the FX has its full size at once");
  const row = execute(page).getByRole("group", { name: "Cue stack 1", exact: true });
  await row.getByRole("button", { name: "Go", exact: true }).click();
  await expect(row.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 2");
  for (const [place, corner] of [[0.4, 2], [0.65, 3], [0.9, 4]] as const) {
    await second.to(place);
    const found = await mover();
    // The parts of the 2 FX are 2 words, and each one has its own rounding.
    const away = found.map((word, axis) => Math.abs(word - MOVER_IN[corner][axis]));
    expect(Math.max(...away), `In the Fade in of Cue 2 the FX of both cues together are in corner ${corner}, and Pan and Tilt are ${found}`).toBeLessThanOrEqual(1);
  }
  await second.to(1.3);
  await expectPose(desk, poseOf(MOVER_IN[2]), "After the Fade in the FX of Cue 2 goes on at the same place");
  // After a new Speed the count of the FX is its own, and it goes on with its cue. Undo then gives back the place of the cue and the Speed.
  await second.change(CYCLE_MS / 2, () => inOptions(page, 1, async (options) => speedTo(await fxOf(options, 2), 200)));
  await inOptions(page, 1, (options) => cueIn(options, 2).getByRole("button", { name: "Earlier", exact: true }).click());
  await expect(row.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 1");
  await second.to(1.6);
  await expectPose(desk, poseOf(MOVER_IN[3]), "The FX goes on from its place when its cue moves with Earlier");
  await pressUndo(page);
  await expect(row.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 2");
  await pressUndo(page);
  await pressStack(page, 1, false);
  await clock.advance(FADE_MS);
  await expectLit(desk, {}, "After the Fade out the output is at rest");

  // The fader at 50% is the level 128 of 255 (A 45): it scales the distance, and not the position of the cue.
  await inOptions(page, 1, (options) => choose(options, "Playback", "Fader"));
  await faderTo(execute(page).getByRole("slider", { name: "Cue stack 1", exact: true }), 50);
  const third = await pathOf(desk);
  await third.to(0.1);
  await expectPose(desk, poseOf([34596, 36231]), "The fader at 50% halves the distance to the position of the cue");
});

test("a movement FX moves what is below it: the value at rest, a cue stack with the same priority level and a later start, but not a cue stack with a higher one and not the programmer. The limits of the fixture cut it", { tag: ["@FX-MOVE", "@FX-ITEM"] }, async ({ page, engine, network, clock, show }) => {
  const desk = await deskAtHalf(page, engine, (await network.plug("Strip")).address, clock, SPOT);
  await inOptions(page, 1, async (options) => void (await addMove(options, 1, SPOT, "Square true")));
  await pressStack(page, 1, true);
  let path = await pathOf(desk);
  await path.to(0.1);
  await expectPose(desk, poseOf(MOVER_IN[1]), "The FX moves the Mover around the position of its cue");

  // The programmer: Pan at 540°, so Tilt at 0°.
  await select(page, "Mover");
  await showFader(page, "Pan");
  await programmerOf(page).getByRole("slider", { name: "Pan", exact: true }).press("End");
  for (const place of [0.6, 0.85]) {
    await path.to(place);
    await expectPose(desk, poseOf([65535, 0]), "The programmer holds the position, and the FX does not move it");
  }
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await path.to(1.35);
  await expectPose(desk, poseOf(MOVER_IN[2]), "After Release the FX moves the Mover again, at its place");

  // Cue stack 2 starts later and holds 25% of Pan and 75% of Tilt.
  await recordPosition(desk, SPOT, { at: [25, 75], pose: poseOf([16384, 49151]), why: "The programmer holds 25% of Pan and 75% of Tilt" }, 2);
  await path.to(3.1);
  await expectPose(desk, poseOf([20025, 56049]), "The FX moves the Mover around the position of the later start");
  await pressStack(page, 2, false);
  await inOptions(page, 2, (options) => choose(options, "Priority level", "High"));
  await pressStack(page, 2, true);
  for (const place of [4.1, 4.6]) {
    await path.to(place);
    await expectPose(desk, poseOf([16384, 49151]), "The FX does not move a position with a higher priority level");
  }
  await pressStack(page, 2, false);
  await pressStack(page, 1, false);

  // Cue stack 3 holds the UV wash, so Pan and Tilt of the Mover are at rest: 0. A corner below 0 gives 0.
  await record(page, show, "UV wash", 50, 3);
  await pressStack(page, 3, false);
  await inOptions(page, 3, async (options) => void (await addMove(options, 1, SPOT, "Square true")));
  await pressStack(page, 3, true);
  path = await pathOf(desk);
  for (const [place, words] of [[0.1, [3641, 6898]], [0.35, [3641, 0]], [0.6, [0, 0]], [0.85, [0, 6898]]] as Array<[number, [number, number]]>) {
    await path.to(place);
    await expectLit(desk, { ...channelsOf(poseOf(words)), "1/27": 128 }, "With no position below, the FX moves the Mover around its value at rest");
  }
  await pressStack(page, 3, false);

  // A maximum pan of 270° is the word 32768: the corners on the right are past it.
  const most = (await fixtureOptions(page, "Mover", "1/1")).getByLabel("Maximum pan", { exact: true });
  await most.fill("270");
  await most.press("Enter");
  await expect(most).toHaveValue("270");
  await pressStack(page, 1, true);
  path = await pathOf(desk);
  await path.to(0.1);
  await expectPose(desk, poseOf([32768, 39666]), "The limit of Pan cuts the corner on the right");
  await path.to(0.6);
  await expectPose(desk, poseOf(MOVER_IN[3]), "The corner on the left is inside the limit");
});
