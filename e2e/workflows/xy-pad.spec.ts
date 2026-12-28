import type { Locator, Page } from "@playwright/test";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, lateBy, query, request, send, sent } from "../api";
import { expectPeaksOnBeats, timeOf } from "../checks";
import { BLOCK_MS, clickAt, CLICK_GAP_MS, clickTrack, giveSamples, listInputs, loudnessOf, pickInput } from "../click-track";
import { latePictures, recordCommands, sentBy } from "../commands";
import { addFxOf, changeFx, execute, faderTo, inOptions, playing, record, recordCue2, stack, toggle as pressStack } from "../cue-stacks";
import { setTempo, STEPS, stepsRgbw, type Paint } from "../script-steps";
import { changes, expectShown, type Lit } from "../delta";
import { type Clock, expect, test } from "../engine";
import { type Moment, writeFilm } from "../film";
import { averagesOf, barControls, cellControlsOf, expectStill, inLayout, programmerOf, pressUndo, showFader, showLayout, useLayout } from "../layout";
import { linesOf, onlyLog, pressesOf } from "../session-log";
import { afterEngine, afterFile, settled } from "../settled";
import { expectSources, FX_ACTS, HOME_BELOW, pressChannel, REASON, type Source, starting, type Started } from "../why";

// The operator has the script "Steps" (SCRIPT-FX).
test.use({ ownFxScripts: "e2e/fx-scripts", sessionLogs: async ({}, use, testInfo) => use(testInfo.outputPath("session-logs")) });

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

/** The desk with the universes 1 to `universes` at the output and the group Back of `fixtures`. The output is at rest. */
async function deskWithBack(page: Page, engine: string, to: string, clock: Clock, fixtures = ["UV wash", "Mover", "Ball", "LED Matrix line 1"], universes = 2) {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: universes }, rate: "60" } })).toBe("Accepted");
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
const listOf = (part: Locator, list: "Add FX" | "Shape" | "Colour" | "Script" | SettingList) => part.getByRole("combobox", { name: new RegExp(`^${list}\\b`) });

/** Picks `name` in the list `list` of `part`. */
async function pick(part: Locator, list: Parameters<typeof listOf>[1], name: string) {
  await listOf(part, list).click();
  await part.getByRole("option", { name, exact: true }).click();
}

/** The FX 1 of Cue 1 of Cue stack 1, as a command names it. */
const FX_1 = { stack: 1, cue: 1, at: 1 };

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
async function type(part: Locator, label: "Fade in" | "Hold" | "Fade out" | "Solo group" | "Width" | "Height" | "Turn" | "Spread" | "Shift" | "Gain" | "Lift", text: string) {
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
/** The line of Why for Cue 1 of Cue stack `id`, and the one for the FX `fx` of this cue. They started together, by a press at `started`. */
const cueLine = (id: number, reason: string, started: Started): Source => ({ source: `Cue stack ${id}, Cue 1`, reason, started, by: "hand" });
const fxLine = (id: number, fx: string, reason: string, started: Started): Source => ({ source: fx, reason, started, by: `Cue stack ${id}, Cue 1` });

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
  await setTempo(page);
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
async function pathOf({ clock }: Pick<Desk, "clock">, cycleMs = CYCLE_MS) {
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
    await changeFx(engine, FX_1, { Size: 50 });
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
  expect(lines, "Cue stack 1 counts in seconds, and its movement gets the beats of the tempo").toContainEqual({ from: { kind: "tempo", number: 1 }, to: { kind: "cuestack", number: 1 }, carries: true });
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

test("a movement FX moves what is below it: the value at rest, a cue stack with the same priority level and a later start, but not a cue stack with a higher one and not the programmer. The limits of the fixture cut it", { tag: ["@FX-MOVE", "@FX-ITEM", "@WHY-SOURCES"] }, async ({ page, engine, network, clock, show }) => {
  const desk = await deskAtHalf(page, engine, (await network.plug("Strip")).address, clock, SPOT);
  await inOptions(page, 1, async (options) => void (await addMove(options, 1, SPOT, "Square true")));
  const firstOn = await starting(clock, () => pressStack(page, 1, true));
  let path = await pathOf(desk);
  await path.to(0.1);
  await expectPose(desk, poseOf(MOVER_IN[1]), "The FX moves the Mover around the position of its cue");
  // WHY-SOURCES: the FX comes after the line of its cue, which gives the position that it moves.
  await pressChannel(page, "1/1");
  await expectSources(page, clock, "Pan", [cueLine(1, REASON.only.wins, firstOn), fxLine(1, "FX 1, Square true", FX_ACTS, firstOn), HOME_BELOW]);

  // The programmer: Pan at 540°, so Tilt at 0°.
  await select(page, "Mover");
  await showFader(page, "Pan");
  const heldOn = await starting(clock, () => programmerOf(page).getByRole("slider", { name: "Pan", exact: true }).press("End"));
  for (const place of [0.6, 0.85]) {
    await path.to(place);
    await expectPose(desk, poseOf([65535, 0]), "The programmer holds the position, and the FX does not move it");
  }
  await expectSources(page, clock, "Pan", [
    { source: "Programmer", reason: REASON.programmer.wins, started: heldOn, by: "hand" },
    cueLine(1, REASON.programmer.loses, firstOn),
    fxLine(1, "FX 1, Square true", REASON.programmer.loses, firstOn),
    HOME_BELOW,
  ]);
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await path.to(1.35);
  await expectPose(desk, poseOf(MOVER_IN[2]), "After Release the FX moves the Mover again, at its place");

  // Cue stack 2 starts later and holds 25% of Pan and 75% of Tilt.
  const secondOn = await starting(clock, () => recordPosition(desk, SPOT, { at: [25, 75], pose: poseOf([16384, 49151]), why: "The programmer holds 25% of Pan and 75% of Tilt" }, 2));
  await path.to(3.1);
  await expectPose(desk, poseOf([20025, 56049]), "The FX moves the Mover around the position of the later start");
  await expectSources(page, clock, "Pan", [cueLine(2, REASON.latest.wins, secondOn), cueLine(1, REASON.latest.loses, firstOn), fxLine(1, "FX 1, Square true", FX_ACTS, firstOn), HOME_BELOW]);
  await pressStack(page, 2, false);
  await inOptions(page, 2, (options) => choose(options, "Priority level", "High"));
  const highOn = await starting(clock, () => pressStack(page, 2, true));
  for (const place of [4.1, 4.6]) {
    await path.to(place);
    await expectPose(desk, poseOf([16384, 49151]), "The FX does not move a position with a higher priority level");
  }
  await expectSources(page, clock, "Pan", [cueLine(2, REASON.priority.wins, highOn), cueLine(1, REASON.priority.loses, firstOn), fxLine(1, "FX 1, Square true", REASON.priority.loses, firstOn), HOME_BELOW]);
  await pressStack(page, 2, false);
  await pressStack(page, 1, false);

  // Cue stack 3 holds the UV wash, so Pan and Tilt of the Mover are at rest: 0. A corner below 0 gives 0.
  await record(page, show, "UV wash", 50, 3);
  await pressStack(page, 3, false);
  await inOptions(page, 3, async (options) => void (await addMove(options, 1, SPOT, "Square true")));
  const thirdOn = await starting(clock, () => pressStack(page, 3, true));
  path = await pathOf(desk);
  for (const [place, words] of [[0.1, [3641, 6898]], [0.35, [3641, 0]], [0.6, [0, 0]], [0.85, [0, 6898]]] as Array<[number, [number, number]]>) {
    await path.to(place);
    await expectLit(desk, { ...channelsOf(poseOf(words)), "1/27": 128 }, "With no position below, the FX moves the Mover around its value at rest");
  }
  // The cue gives Pan no value, so the FX is the source in control. The lines above the list still say its cue stack and its cue.
  await expectSources(page, clock, "Pan", [fxLine(3, "FX 1, Square true", FX_ACTS, thirdOn), HOME_BELOW]);
  const why = page.getByRole("region", { name: "Why", exact: true });
  await expect(why.getByRole("term")).toHaveText(["Channel", "Fixture", "Playback", "Cue stack", "Cue"]);
  await expect(why.getByLabel("Cue stack", { exact: true })).toHaveText("Cue stack 3");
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

// SCRIPT-FX: a 2D FX of a cue draws a picture with a script of the script folder. A fixture with n lights takes n columns of the picture, so 4 LED Matrix lines in 4 rows show 80 x 4 cells.
// The script "Steps" (`e2e/fx-scripts/steps.js`) goes 1 step for each beat, and the test knows each of its pictures. The FX preview shows the picture of the script before the Size and the fades.

const BEAT_MS = 500;
const LINES = ["LED Matrix line 1", "LED Matrix line 2", "LED Matrix line 3", "LED Matrix line 4"];
/** The columns and the rows of the picture on `LINES`, one below the other. */
const [COLUMNS, ROWS] = [80, LINES.length];
const NOT_RUNNING = "Start the cue stack to see the FX.";
/** Each cue has the Mover at 20% below its FX: the beam Spot at 1/6 and the beam Wash at 1/14. */
const MOVER_20: Lit = { "1/6": 51, "1/14": 51 };

const RED: Paint = () => [255, 0, 0, 0];
const BLUE: Paint = () => [0, 0, 255, 0];

/** The sum of `paints`, each at its share. */
const mixOf = (...paints: Array<[share: number, paint: Paint]>): Paint => (x, y) => [0, 1, 2, 3].map((part) => paints.reduce((sum, [share, paint]) => sum + share * paint(x, y)[part], 0));

/** The channels of `count` lights of 4 channels that show `paint`, from the channel `address` of `universe` and from the column `x` of the row `y` on. */
const channelsWith = (paint: Paint, [universe, address]: [number, number], count: number, [x, y]: [number, number]): Lit =>
  Object.fromEntries(Array.from({ length: count }, (_, at) => paint(x + at, y).map((value, part): [string, number] => [`${universe}/${address + 4 * at + part}`, value])).flat());

/** The output with `paint` on the 4 lines, and with the Mover of the cue. */
const onLines = (paint: Paint): Lit => ({ ...MOVER_20, ...Object.assign({}, ...LINES.map((_, y) => channelsWith(paint, [2 + y, 1], COLUMNS, [0, y]))) });

/** What an operator sees of a picture, as red, green and blue of each cell, row by row: the mix of its red, green, blue and white, and its white alone. */
type Picture = { columns: number; light: number[]; white: number[] };

function pictureOf(rgbw: Paint, columns = COLUMNS, rows = ROWS): Picture {
  const cells = Array.from({ length: columns * rows }, (_, at) => rgbw(at % columns, Math.floor(at / columns)));
  return { columns, light: cells.flatMap(([red, green, blue, white]) => [red, green, blue].map((value) => Math.min(255, value + white))), white: cells.flatMap(([, , , white]) => [white, white, white]) };
}

/** The picture on the 4 lines in `channels`, the values of the output from universe 1 on. */
const pictureOn = (channels: number[]) =>
  pictureOf((x, y) => {
    const first = 512 * (1 + y) + 4 * x;
    return channels.slice(first, first + 4);
  });

/** The picture `name` of a script in the controls `fx`. */
const canvasOf = (fx: Locator, name: "FX preview" | "White") => fx.getByRole("img", { name, exact: true });

/**
 * Waits until the FX previews show the last frame of the engine. The page asks for it when it shows the picture of a frame, one question at a time.
 * So a question that was open then is answered first, and then comes the question of the last frame.
 */
async function previewsShown(page: Page) {
  for (let each = 0; each < 3; each++) await settled(page);
}

/**
 * The picture that the FX preview of `fx` shows for the last frame of the engine. A group with no white light (`hasWhite`) has no picture White.
 */
async function previewOf(fx: Locator, hasWhite = true): Promise<Picture> {
  await previewsShown(fx.page());
  if (!hasWhite) await expect(canvasOf(fx, "White"), "a group with no white light has no picture White").toHaveCount(0);
  const [light, white] = await Promise.all(
    (hasWhite ? (["FX preview", "White"] as const) : (["FX preview"] as const)).map((name) =>
      canvasOf(fx, name).evaluate((shown) => {
        const { width, height } = shown as HTMLCanvasElement;
        const { data } = (shown as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, width, height);
        return { columns: width, cells: [...data].filter((_, at) => at % 4 !== 3) };
      }),
    ),
  );
  if (white) expect(white.columns, "the 2 pictures have the same columns").toBe(light.columns);
  return { columns: light.columns, light: light.cells, white: white?.cells ?? [] };
}

/** Each control below the FX preview of `fx`, with its place. */
const placesBelow = async (fx: Locator) => Promise.all([faderOf(fx, "Speed"), faderOf(fx, "Size"), fx.getByRole("button", { name: /^Remove FX \d$/ })].map((control) => control.boundingBox()));

/** A new FX of the script `file` for the group Back, as the show file and a command have it, with the Speed 100% and the Size 100%. */
function scriptFx(file: string) {
  const colours = [[100, 0, 0], [0, 100, 0], [0, 0, 100], [100, 100, 100], [0, 0, 0]].map(([red, green, blue]) => ({ red, green, blue }));
  const script = { file, colours, settings: {}, turn: "None" as const, mirror: { horizontal: false, vertical: false, blend: "Flip" as const }, on_beat: null, white: "Rgbw" as const, gives: "Colour" as const, join: "Normal" as const };
  return { group: BACK, kind: { Script: script }, speed: 100, size: 100 };
}

/** An FX of the script "Steps" as FX `at` of Cue `n`, of the group `group`, with the Speed 100% and the Size 100%. */
async function addScript(options: Locator, n: number, at = 1, group = BACK) {
  const fx = await addFx(options, n, group, at);
  await pickSteps(fx);
  return fx;
}

/** Picks the Shape "Script" in the controls `fx`, and then the script "Steps" in place of the first script of the list. */
async function pickSteps(fx: Locator) {
  await pick(fx, "Shape", "Script");
  await expect(listOf(fx, "Script")).toHaveAccessibleName(/Audio Aurora$/);
  for (const label of ["Width", "Height", "Spread"]) await expect(fx.getByLabel(label, { exact: true }), `a script has no ${label}`).toHaveCount(0);
  await pick(fx, "Script", "Steps");
  await expect(listOf(fx, "Script")).toHaveAccessibleName(/Steps$/);
}

/**
 * Holds the answer of `engine` with the scripts of the script folder back from the page, until `give`. `waits` ends when the engine gave this answer. The page gets its answers in order, so the ones
 * behind it wait too, but not the changes of the desk. Call it before the page connects.
 */
async function holdScripts(page: Page, engine: string) {
  let answered = () => {};
  const waits = new Promise<void>((resolve) => (answered = resolve));
  let given = false;
  const held: Array<() => void> = [];
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    client.connectToServer().onMessage((message) => {
      const pass = () => client.send(message);
      const holds = !given && (held.length > 0 || String(message).startsWith('{"FxScripts"'));
      if (!holds || String(message).startsWith('{"Changed"')) return pass();
      held.push(pass);
      answered();
    });
  });
  return {
    waits,
    give: () => {
      given = true;
      for (const pass of held) pass();
    },
  };
}

/** Runs `press`, which starts a Fade in the next frame. Then `half` runs the engine to the middle of the Fade, and `end` to its end. */
async function fadeFrom({ engine, clock }: Pick<Desk, "engine" | "clock">, press: () => Promise<unknown>) {
  const from = (await clock.now()) + (await framePeriod(engine));
  await press();
  const to = async (part: number) => clock.advance(Math.round(from + part * FADE_MS - (await clock.now())));
  return { half: () => to(0.5), end: () => to(1) };
}

/** Runs the frames in which the engine takes a change of a script, loads it and draws its first picture, before its cue starts. */
const framesToLoad = async ({ engine, clock }: Pick<Desk, "engine" | "clock">) => clock.advance(3 * (await framePeriod(engine)));

/** The desk at the tempo 120, with the group Back of the 4 lines, one below the other, and Cue stack 1, which holds the Mover at 20% and does not run. */
async function deskWithLines(page: Page, engine: string, to: string, clock: Clock, show: string) {
  const desk = await deskWithBack(page, engine, to, clock, LINES, 1 + ROWS);
  const { patch } = await query(engine);
  const grid = (columns: number | null, rows: number | null) => ({ SetGroupGrid: { name: BACK, columns, rows } });
  const moves = LINES.map((line, at) => ({ MoveInGroup: { name: BACK, member: { Fixture: { fixture: patch.find(({ name }) => name === line)!.fixture } }, cell: [1, 1 + at] as [number, number] } }));
  for (const command of [grid(null, ROWS), ...moves, grid(1, null)]) expect(await send(engine, command)).toBe("Accepted");
  await setTempo(page);
  await record(page, show, "Mover", 20, 1);
  await pressStack(page, 1, false);
  return desk;
}

test("a script draws on 4 LED Matrix lines: from the press on, each frame of a bar has the picture of its step at the output and in the FX preview. The Speed and the Size act on it, and after Save as and Open the script goes on the same. The list of the scripts comes late to the open FX, and moves no control", { tag: ["@FX-2D", "@FX-PREVIEW", "@SESSION-LOG"] }, async ({ page, engine, network, clock, show, frames, reopen, sessionLogs }, testInfo) => {
  const to = (await network.plug("Strip")).address;
  const desk = await deskWithLines(page, engine, to, clock, show);
  const pictures = Array.from({ length: STEPS }, (_, step) => pictureOf(stepsRgbw(step)));
  const previewText = (fx: Locator) => fx.getByText(NOT_RUNNING, { exact: true });
  await inOptions(page, 1, async (options) => {
    const fx = await addScript(options, 1);
    await expect(previewText(fx), "the cue stack does not run").toHaveCount(1);
    await expect(canvasOf(fx, "FX preview")).toHaveCount(0);
  });
  await expectLit(desk, {}, "An FX in a cue of a cue stack that does not run changes no output");

  await framesToLoad(desk);
  await clock.now();
  const before = frames().length;
  await pressStack(page, 1, true);
  const path = await pathOf(desk, BEAT_MS);
  await inOptions(page, 1, async (options) => {
    const fx = await fxOf(options, 1);
    const output = async () => pictureOn((await sent(engine, OUTPUT)).bytes);
    for (const beat of [0, 1, 2, 3]) {
      await path.to(beat + 0.06);
      expect(await previewOf(fx), `At the start of beat ${beat + 1} the FX preview shows the frame of the output`).toEqual(await output());
      await path.to(beat + 0.5);
      expect(await output(), `In beat ${beat + 1} the output has step ${beat} of the script`).toEqual(pictures[beat]);
      expect(await previewOf(fx), `In beat ${beat + 1} the FX preview shows step ${beat} of the script`).toEqual(pictures[beat]);
      // Red, green or blue is the colour of 2 of the 4 rows, and it changes at each step.
      const [seen] = await averagesOf(page, [canvasOf(fx, "FX preview")]);
      expect(seen.indexOf(Math.max(...seen)), `In beat ${beat + 1} the operator sees the colours of step ${beat}: ${seen}`).toBe(beat % 3);
    }
    // The options are below the tempo here, so they have half of the height.
    await listOf(fx, "Script").scrollIntoViewIfNeeded();
    for (const part of [listOf(fx, "Script"), canvasOf(fx, "FX preview"), canvasOf(fx, "White"), fx.getByRole("group", { name: "Load", exact: true })]) {
      await expect(part, "the list Script, the FX preview and the load are in view together").toBeInViewport({ ratio: 1 });
    }
    // Each frame of the bar that the device got.
    const known = new Map([pictureOf(() => [0, 0, 0, 0]), ...pictures].map((picture, at) => [JSON.stringify(picture), at === 0 ? "dark" : `step ${at - 1}`]));
    const bar = frames().slice(before).map(({ channels }) => known.get(JSON.stringify(pictureOn(channels))) ?? "another picture");
    expect(bar.filter((name, at) => name !== bar[at - 1]), "each frame of the bar has a complete picture of the script, in the order of its steps").toEqual(["step 0", "step 1", "step 2", "step 3"]);
    expect(bar.indexOf("step 0"), "the first frame after the press has the first picture of the script").toBe(0);

    await path.change(BEAT_MS / 2, () => speedTo(fx, 200));
    await path.to(5.5);
    expect(await output(), "With the Speed 200% the script goes 2 steps in a beat, and goes on from its step").toEqual(pictures[5]);
    await path.to(6.5);
    await path.change(Infinity, () => speedTo(fx, 0));
    await clock.advance(4 * BEAT_MS);
    expect(await output(), "With the Speed 0% the script stays at its step").toEqual(pictures[6]);
    expect(await previewOf(fx), "The FX preview stays at this step too").toEqual(pictures[6]);
    await faderTo(faderOf(fx, "Size"), 50);
    await expectLit(desk, onLines(mixOf([0.5, stepsRgbw(6)])), "The Size 50% halves each value of the script");
    expect(await previewOf(fx), "The FX preview shows the picture of the script at its full level").toEqual(pictures[6]);
    await speedTo(fx, 200);

    const there = await placesBelow(fx);
    await playing(page).getByRole("button", { name: "Stop", exact: true }).click();
    await expect(previewText(fx), "the FX ended").toHaveCount(1);
    await expect(canvasOf(fx, "FX preview")).toHaveCount(0);
    expect(await placesBelow(fx), "The FX preview goes, and no control moves").toEqual(there);
  });
  await expectLit(desk, {}, "After the stop the output is at rest");

  const saved = testInfo.outputPath("script.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => fxIn(showIn(saved))).toEqual([[{ ...scriptFx("steps.js"), speed: 200, size: 50 }]]);
  const copy = testInfo.outputPath("script-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  const list = await holdScripts(page, again.engine);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const opened = { ...desk, engine: again.engine, clock: again.clock };
  await setTempo(page);
  await pressStack(page, 1, true);
  const after = await pathOf(opened, BEAT_MS / 2);
  for (const step of [2, 5]) {
    await after.to(step + 0.25);
    await expectLit(opened, onLines(mixOf([0.5, stepsRgbw(step)])), `After Open the output has step ${step} at the Size 50%`);
  }
  await inOptions(page, 1, async (options) => {
    const fx = await fxOf(options, 1);
    await expect(await fxPart(options, 1)).toHaveCount(1);
    await list.waits;
    await expectStill(page, async () => {
      list.give();
      await expect(listOf(fx, "Script")).toHaveAccessibleName(/Steps$/);
      await expect(listOf(fx, "Colour 5")).toHaveCount(1);
    }, "the list of the scripts comes to the open FX");
    expect(await previewOf(fx), "After Open the FX preview shows the script").toEqual(pictures[5]);
  });

  // The Shape "Script" waits for the list of the scripts, here LIST_MS. In the session log this press has the time from the press on, as each other press.
  const LIST_MS = 40;
  const log = (choice: "Off" | "Traces") => request(again.engine, { SessionLog: { Choice: choice } });
  expect(await send(again.engine, { RemoveFx: { stack: 1, cue: 1, at: 1 } })).toBe("Accepted");
  expect(await log("Traces")).toBe("Accepted");
  const late = await holdScripts(page, again.engine);
  await page.reload();
  await expect(page.getByTestId("status")).toHaveText("connected");
  await inOptions(page, 1, async (options) => {
    const fx = await addFx(options, 1);
    await late.waits;
    await pick(fx, "Shape", "Script");
    await page.clock.runFor(LIST_MS);
    late.give();
    await expect(listOf(fx, "Script")).toHaveAccessibleName(/Audio Aurora$/);
  });
  expect(await log("Off")).toBe("Accepted");
  const presses = pressesOf(linesOf(onlyLog(sessionLogs!).text)).filter(({ act }) => act === "Cue stack");
  expect(presses.map(({ from, ago }) => ({ from, ago })), "the press on Add FX and the press on Script have their time in the window, in ns").toEqual([0, LIST_MS * 1e6].map((ago) => ({ from: "window", ago })));
});

// INTENT-ONLY: each control of an FX sends the one setting that the hand changed, and the engine keeps the others. The first change comes while the picture is late: the window
// still shows the Size 100%, and another window set 50%. So the FX has the Width of this window and the Size of the other one. The other tests of FX check what each setting does at the output.
test("each control of an FX sends one setting, and while the picture is late a change of the Width keeps the Size that another window set", { tag: ["@INTENT-ONLY"] }, async ({ page, engine, network, clock, show }) => {
  const pictures = await latePictures(page, engine);
  // The Mover and the Ball of Back turn, so the list Shape has the movement shapes.
  await deskWithBack(page, engine, (await network.plug("Strip")).address, clock);
  await record(page, show, "Mover", 20, 1);
  await recordCommands(page);
  await inOptions(page, 1, async (options) => {
    expect.soft(await sentBy(page, async () => void (await addFx(options, 1))), "Add FX names the cue and the group").toEqual([{ AddFx: { stack: 1, cue: 1, group: BACK } }]);
    const fx = await fxOf(options, 1);
    const one = async (hand: () => Promise<unknown>, change: unknown) =>
      expect.soft(await sentBy(page, async () => void (await hand())), `${JSON.stringify(change)} is one setting`).toEqual([{ SetFx: { ...FX_1, change } }]);
    pictures.hold();
    await changeFx(engine, FX_1, { Size: 50 });
    await one(() => type(fx, "Width", "90"), { Width: 90 });
    pictures.show();
    await settled(page);
    await expect(faderOf(fx, "Size"), "the Size of the other window").toHaveAttribute("aria-valuenow", "50");
    await expect(fx.getByLabel("Width", { exact: true }), "the Width of this window").toHaveValue("90");

    for (const [label, value] of [["Height", 50], ["Turn", 30], ["Spread", 70]] as const) await one(() => type(fx, label, String(value)), { [label]: value });
    await one(() => pick(fx, "Shape", "Leaf"), { Shape: "Leaf" });
    await expect(fx.getByLabel("Width", { exact: true }), "another Shape keeps the Width").toHaveValue("90");
    await one(() => speedTo(fx, 200), { Speed: 200 });
    await one(() => faderOf(fx, "Size").press("End"), { Size: 100 });
    await one(() => pick(fx, "Shape", "One colour"), "OneColour");
    await expect(listOf(fx, "Colour")).toHaveAccessibleName(/White$/);
    await one(() => pick(fx, "Colour", "Blue"), { Colour: { red: 0, green: 0, blue: 100 } });
    await one(() => pick(fx, "Shape", "Script").then(() => expect(listOf(fx, "Script")).toHaveAccessibleName(/Audio Aurora$/)), { Script: expect.any(String) });
    await one(() => pick(fx, "Script", "Steps"), { Script: "steps.js" });
    await expect(faderOf(fx, "Speed"), "a script keeps the Speed").toHaveAttribute("aria-valuenow", "200");
    const settings: Array<[Setting, string, unknown]> = [
      ["Turn", "90°", { ScriptTurn: "Quarter" }],
      ["Mirror", "Top and bottom", { Mirror: { horizontal: false, vertical: true } }],
      ["Blend", "Highest", { Blend: "Max" }],
      ["On the beat", "Invert", { OnBeat: "Invert" }],
      ["Beat parts", "In turn", { BeatParts: "Walk" }],
      ["Along", "Columns", { Along: "Columns" }],
      ["White", "RGB", { White: "Rgb" }],
      ["Shift", "3", { Setting: { name: "shift", value: "3" } }],
      ["On the beat", "Off", { OnBeat: null }],
    ];
    for (const [label, value, change] of settings) await one(() => changeSetting(fx, label, value), change);

    // Another window gives the FX another Shape, and then removes it. The desk refuses a setting that the FX does not have now, and says why.
    const alert = page.getByRole("region", { name: "Execute", exact: true }).getByRole("alert");
    const late = async (other: () => Promise<unknown>, hand: () => Promise<unknown>, why: string) => {
      await expect(alert).toHaveCount(0);
      pictures.hold();
      await other();
      await hand();
      await expect.soft(alert, why).toHaveText("The show changed. Try again.");
      pictures.show();
      await settled(page);
    };
    await late(() => changeFx(engine, FX_1, "OneColour"), () => changeSetting(fx, "Mirror", "Off"), "One colour has no Mirror");
    await one(() => pick(fx, "Colour", "Red"), { Colour: { red: 100, green: 0, blue: 0 } });
    await late(async () => expect(await send(engine, { RemoveFx: FX_1 })).toBe("Accepted"), () => pick(fx, "Colour", "Blue"), "the FX is gone");
  });
});

test("a script fades with its cue: from a cue of one colour and back, below another cue stack that fades in over it, into a cue with the same script, and in the Fade out of its cue stack. It runs on in each fade, also in a cue stack that has a script in 11 of its 12 cues", { tag: ["@FX-2D"] }, async ({ page, engine, network, clock, show }) => {
  const desk = await deskWithLines(page, engine, (await network.plug("Strip")).address, clock, show);
  /** A cue with 1 colour on the lines. */
  const addHue = async (options: Locator, hue: "Red" | "Blue") => {
    await addColour(options, 1);
    await pick(await fxOf(options, 1), "Colour", hue);
    await type(cueIn(options, 1), "Fade in", "2");
  };
  await recordCue2(page, "Mover", 20, 1);
  await inOptions(page, 1, async (options) => {
    await addHue(options, "Red");
    await addScript(options, 2);
    await type(cueIn(options, 2), "Fade in", "2");
    await type(options, "Fade out", "2");
    await choose(options, "Timing", "Cue timing");
  });
  const { fixture } = (await query(engine)).patch.find(({ name }) => name === "Mover")!;
  for (let cue = 3; cue <= 12; cue++) {
    await send(engine, { SetProperty: { target: { Fixture: { fixture } }, value: { Intensity: 0.2 * 65535 } } });
    expect(await send(engine, { RecordCue: { stack: 1 } }), `Cue ${cue}`).toBe("Accepted");
    await addFxOf(engine, BACK, { stack: 1, cue, at: 1 }, { Script: "steps.js" });
  }
  await record(page, show, "Mover", 20, 2);
  await pressStack(page, 2, false);
  await inOptions(page, 2, (options) => addHue(options, "Blue"));
  await clock.advance(FADE_MS);
  await expectLit(desk, {}, "No cue stack runs");

  await pressStack(page, 1, true);
  const path = await pathOf(desk, BEAT_MS);
  /** The script at its step now. */
  const now = async () => stepsRgbw(Math.floor(await path.now()) % STEPS);
  /** Runs the engine to the first quarter of the next beat, so a press and the middle of its Fade of 4 beats are not at a change of the step. */
  const nextBeat = async () => path.to(Math.ceil(await path.now()) + 0.25);
  const row = execute(page).getByRole("group", { name: "Cue stack 1", exact: true });
  /** Presses `button`, and checks the output in the middle of the Fade in of the cue that comes and after it. */
  const step = async (button: "Go" | "Back", [middle, whyMiddle]: [(script: Paint) => Paint, string], [after, whyAfter]: [(script: Paint) => Paint, string]) => {
    await nextBeat();
    const fade = await fadeFrom(desk, () => row.getByRole("button", { name: button, exact: true }).click());
    await expect(row.getByRole("group", { name: "Active cue", exact: true })).toHaveText(button === "Go" ? "Cue 2" : "Cue 1");
    await fade.half();
    await expectHalfway(desk, onLines(middle(await now())), whyMiddle);
    await fade.end();
    await expectLit(desk, onLines(after(await now())), whyAfter);
  };
  await clock.advance(FADE_MS);
  await expectLit(desk, onLines(RED), "Cue 1 is red");
  await step("Go", [(script) => mixOf([0.5, RED], [0.5, script]), "In the middle of the Fade in the output has half of the red and half of the script"], [(script) => script, "After the Fade in the output has the script"]);

  await nextBeat();
  const over = await fadeFrom(desk, () => pressStack(page, 2, true));
  await over.half();
  await expectHalfway(desk, onLines(mixOf([0.5, await now()], [0.5, BLUE])), "In the middle of the Fade in of Cue stack 2 the output has half of the script and half of the blue");
  await over.end();
  await expectLit(desk, onLines(BLUE), "Cue stack 2 is over the script");
  await nextBeat();
  await pressStack(page, 2, false);
  await expectLit(desk, onLines(await now()), "The script ran on below Cue stack 2");

  await step("Back", [(script) => mixOf([0.5, RED], [0.5, script]), "The script runs on while it fades out"], [() => RED, "After the Fade in of Cue 1 the script is gone"]);
  await inOptions(page, 1, async (options) => {
    const fx = await fxOf(options, 1);
    await pickSteps(fx);
    await faderTo(faderOf(fx, "Size"), 50);
  });
  await nextBeat();
  await expectLit(desk, onLines(mixOf([0.5, await now()])), "Cue 1 has the script at the Size 50%");
  await step("Go", [(script) => mixOf([0.75, script]), "From the Size 50% to the Size 100% the middle is 75%, with no dip"], [(script) => script, "Cue 2 has the script at the Size 100%"]);

  await nextBeat();
  const out = await fadeFrom(desk, () => pressStack(page, 1, false));
  await out.half();
  // The intensity and the colour of the lines both fade, as in a colour FX.
  await expectHalfway(desk, { ...onLines(mixOf([0.25, await now()])), "1/6": 26, "1/14": 26 }, "The script runs on in the Fade out");
  await out.end();
  await expectLit(desk, {}, "After the Fade out the output is at rest");
});

// SCRIPT-LOAD: the engine loads the script of each cue that can start next, and draws its first picture before the cue starts. So the first frame of a cue has the picture of its script.
test.describe("The operator has the script \"Other\", and changes its file", () => {
  /** The text of the script "Other": the script "Steps", with `shift` as its Shift where the cue has no value for it. */
  const otherWith = (shift: number) => readFileSync("e2e/fx-scripts/steps.js", "utf8").replace('name: "Steps"', 'name: "Other"').replace("var shift = 0;", `var shift = ${shift};`);

  test.use({
    ownFxScripts: async ({}, use, testInfo) => {
      const folder = testInfo.outputPath("fx-scripts");
      cpSync("e2e/fx-scripts", folder, { recursive: true });
      writeFileSync(join(folder, "other.js"), otherWith(5));
      await use(folder);
    },
  });

  test("a chase with a Fade in of 0 s goes from one script to another and back: each frame has the picture of the script of its cue, from the press on, after a change of the script file, after a change of a setting and after Open. A script that has an error when it starts or in its first picture is black and says so, and the next cue has its picture", { tag: ["@FX-2D"] }, async ({ page, engine, network, clock, show, frames, reopen, ownFxScripts }, testInfo) => {
    const file = join(ownFxScripts!, "other.js");
    const desk = await deskWithLines(page, engine, (await network.plug("Strip")).address, clock, show);
    await recordCue2(page, "Mover", 20, 1);
    await inOptions(page, 1, async (options) => {
      await choose(options, "Timing", "Chase timing");
      for (const cue of [1, 2]) {
        await type(cueIn(options, cue), "Fade in", "0");
        await type(cueIn(options, cue), "Hold", "1.15");
      }
      await addScript(options, 1);
      await pick(await addScript(options, 2), "Script", "Other");
    });

    /** Each picture that the lines can show, with its name: the script with the settings that the cue or the file gives it, and its step. */
    const names = new Map([[JSON.stringify(pictureOf(() => [0, 0, 0, 0])), "dark"]]);
    const scripts: Array<[string, Partial<Settings>]> = [["Steps", {}], ["Other", { Shift: "5" }], ["Changed file", { Shift: "3" }], ["Changed setting", { Shift: "3", Gain: "0.5" }]];
    for (const [name, set] of scripts) {
      for (let step = 0; step < STEPS; step++) names.set(JSON.stringify(pictureOf((x, y) => withWhite("RGBW", drawn({ ...NEW_SETTINGS, ...set }, step, x, y)))), `${name} ${step}`);
    }
    let read = 0;
    /** The names of the pictures in the frames that the device got since the last call, in their order. A name shows again only when another one was between. */
    const shown = async (now: Clock) => {
      await now.now();
      const all = frames().slice(read).map(({ channels }) => names.get(JSON.stringify(pictureOn(channels))) ?? "another picture");
      read += all.length;
      return all.filter((name, at) => name !== all[at - 1]);
    };

    // A cue shows for 2.3 beats, and the scripts go 1 step in a beat, from the start of the cue stack on. So Cue 2 comes in the beats 2.3, 6.9, 11.5 and 16.1.
    await framesToLoad(desk);
    await shown(clock);
    await pressStack(page, 1, true);
    const path = await pathOf(desk, BEAT_MS);
    await path.to(5.5);
    expect(await shown(clock), "From the press on, each frame has the picture of the script of its cue").toEqual(["Steps 0", "Steps 1", "Steps 2", "Other 2", "Other 3", "Other 4", "Steps 4", "Steps 5"]);

    writeFileSync(file, otherWith(3));
    await path.to(10.2);
    expect(await shown(clock), "The script file changed while Cue 1 shows: each frame of Cue 2 has the new script").toEqual(["Steps 5", "Steps 6", "Changed file 6", "Changed file 7", "Changed file 0", "Changed file 1", "Steps 1", "Steps 2"]);

    await inOptions(page, 1, async (options) => changeSetting(await fxOf(options, 2), "Gain", "0.5"));
    await path.to(14.9);
    expect(await shown(clock), "The operator changed a setting of Cue 2 while Cue 1 shows: each frame of Cue 2 has it").toEqual(["Steps 2", "Steps 3", "Changed setting 3", "Changed setting 4", "Changed setting 5", "Steps 5", "Steps 6"]);

    /** While Cue 1 shows, the script file gets the text `text`. At `beat` Cue 2 shows and says `fault`. */
    const expectFault = async (text: string, beat: number, fault: RegExp, why: string) => {
      writeFileSync(file, text);
      await inOptions(page, 1, async (options) => {
        const fx = await fxOf(options, 2);
        await path.to(beat);
        await expect(faultOf(fx), why).toHaveText(fault);
      });
    };
    await expectFault('throw new Error("no start");', 17.2, FAULTS.thrownAtStart, "The script of Cue 2 has an error when it starts");
    await path.to(19.5);
    expect(await shown(clock), "Only Cue 2 is black, and the next cue starts with its picture").toEqual(["Steps 6", "Steps 7", "Steps 0", "dark", "Steps 2", "Steps 3"]);

    await expectFault(otherWith(3).replace(/algo\.rgbMap = function \(.*\) \{/, '$& throw new Error("no paint");'), 21.8, FAULTS.thrown, "The script of Cue 2 has an error in its first picture, so it has no last picture");
    expect(await shown(clock), "Cue 2 is black").toEqual(["Steps 3", "Steps 4", "dark"]);

    writeFileSync(file, otherWith(3));
    await pressStack(page, 1, false);
    const saved = testInfo.outputPath("chase.bossylights");
    await saveAs(page, saved);
    const [steps, other] = [scriptFx("steps.js"), scriptFx("other.js")];
    await afterFile(saved, () => fxIn(showIn(saved))).toEqual([[steps], [{ ...other, kind: { Script: { ...other.kind.Script, settings: { gain: "0.5" } } } }]]);
    const copy = testInfo.outputPath("chase-opened.bossylights");
    copyFileSync(saved, copy);
    const again = await reopen(copy);
    await page.goto(`/?engine=ws://${again.engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await setTempo(page);
    await framesToLoad(again);
    await shown(again.clock);
    await pressStack(page, 1, true);
    const after = await pathOf(again, BEAT_MS);
    await after.to(5.5);
    expect(await shown(again.clock), "After Open, each frame has the picture of the script of its cue").toEqual(["Steps 0", "Steps 1", "Steps 2", "Changed setting 2", "Changed setting 3", "Changed setting 4", "Steps 4", "Steps 5"]);
  });
});

test("a script on a group of different fixtures: the beam Wash of the Mover, the 10 pixels of the Ball and the LED Matrix line show its cells, each in its own place. The lights with no red, green and blue keep the values of the cue. Why has no line for a dimmer value of the cue, or of a colour, below a brightness with the layer Normal", { tag: ["@FX-2D", "@FX-PREVIEW", "@WHY-SOURCES"] }, async ({ page, engine, network, clock, show }) => {
  const desk = await deskWithBack(page, engine, (await network.plug("Strip")).address, clock);
  await setTempo(page);
  await record(page, show, "Mover", 20, 1);
  await pressStack(page, 1, false);
  await inOptions(page, 1, async (options) => void (await addScript(options, 1)));
  /**
   * The script in the 89 columns and 2 rows of Back: the UV wash has column 0, the Mover 1 to 3 with its beam Wash in 3, the Ball 4 to 8 with 5 pixels in each row, as its file says, and the line 9 to 88.
   * `dimmer` is the dimmer of the lights that have one, and the line has no dimmer, so its colour has the share `size`.
   */
  const inBack = (script: Paint, { dimmer, size }: { dimmer: number; size: number }): Lit => ({
    "1/6": 51,
    "1/14": dimmer,
    "1/36": dimmer,
    ...channelsWith(script, [1, 16], 1, [3, 0]),
    ...channelsWith(script, [1, 38], 5, [4, 0]),
    ...channelsWith(script, [1, 58], 5, [4, 1]),
    ...channelsWith(mixOf([size, script]), [2, 1], COLUMNS, [9, 0]),
  });
  const expectInBack = async (wanted: Lit, why: string) => {
    const { "1/8": wheel = 0, ...lit } = changes(desk.rest, await litAt(engine));
    expect(lit, why).toEqual(nonZero(wanted));
    expect(wheel, `${why}. The colour wheel of the beam Spot stays at White, which is 0 to 4`).toBeLessThanOrEqual(4);
  };

  await pressStack(page, 1, true);
  const path = await pathOf(desk, BEAT_MS);
  await inOptions(page, 1, async (options) => {
    const fx = await fxOf(options, 1);
    for (const step of [0, 1, 2]) {
      await path.to(step + 0.5);
      await expectInBack(inBack(stepsRgbw(step), { dimmer: 255, size: 1 }), `Back has step ${step} of the script, and the UV wash and the beam Spot do not have it`);
      expect(await previewOf(fx), `The FX preview shows step ${step} in 2 rows`).toEqual(pictureOf(stepsRgbw(step), 89, 2));
    }
    await faderTo(faderOf(fx, "Size"), 50);
    await path.to(4.5);
    await expectInBack(inBack(stepsRgbw(4), { dimmer: 128, size: 0.5 }), "The Size 50% halves the dimmers, and the colours of the line, which has no dimmer");
  });
  await pressStack(page, 1, false);

  // WHY-SOURCES: Cue stack 2 has the line in red and the Mover at 20%, below One colour and a script that gives a brightness.
  const programmer = programmerOf(page);
  await useLayout(page, "Programmer");
  await toggle(programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "LED Matrix line 1", exact: true }), true);
  await showFader(page, "Red");
  await faderTo(programmer.getByRole("slider", { name: "Red", exact: true }), 100);
  await record(page, show, "Mover", 20, 2);
  await pressStack(page, 2, false);
  await inOptions(page, 2, async (options) => {
    await addColour(options, 1);
    await changeSetting(await addScript(options, 1, 2), "Gives", "Brightness");
    await changeSetting(await fxOf(options, 1, 2), "Layer", "Mask");
  });
  const secondOn = await starting(clock, () => pressStack(page, 2, true));
  const [cue, colour] = [cueLine(2, REASON.only.wins, secondOn), fxLine(2, "FX 1, One colour", FX_ACTS, secondOn)];
  const brightness = (at: number, layer: string) => fxLine(2, `FX ${at}, Script, Layer ${layer}`, FX_ACTS, secondOn);
  /** The sources of the dimmer of the beam Spot, and of the red of the line, which has no dimmer: the brightness changes its colour and hides no colour. */
  const expectBoth = async (dimmer: Source[], red: Source[]) => {
    for (const [channel, name, sources] of [["1/6", "Spot: Dimmer", dimmer], ["2/1", "Red", red]] as const) {
      await pressChannel(page, channel);
      await expectSources(page, clock, name, [...sources, HOME_BELOW]);
    }
  };
  await expectBoth([brightness(2, "Mask"), colour], [brightness(2, "Mask"), colour]);
  await inOptions(page, 2, async (options) => changeSetting(await fxOf(options, 1, 2), "Layer", "Normal"));
  await expectBoth([brightness(2, "Normal")], [brightness(2, "Normal"), colour]);
  await inOptions(page, 2, (options) => removeFx(options, 1, 1));
  await expectBoth([brightness(1, "Normal")], [cue, brightness(1, "Normal")]);
  await inOptions(page, 2, async (options) => changeSetting(await fxOf(options, 1), "Layer", "Mask"));
  await expectBoth([cue, brightness(1, "Mask")], [cue, brightness(1, "Mask")]);
});

/** The settings of an FX with the script "Steps", each by the label of its control, with the value that the control shows. Follow, Shift, Gain and Lift are the settings of the script itself. */
const NEW_SETTINGS = {
  "Colour 1": "Red",
  "Colour 2": "Green",
  "Colour 3": "Blue",
  "Colour 4": "White",
  "Colour 5": "Black",
  Gives: "Colour",
  Layer: "Normal",
  Turn: "0°",
  Mirror: "Off",
  Blend: "Flip",
  "On the beat": "Off",
  "Beat parts": "Once each bar",
  Along: "Rows",
  White: "RGBW",
  Follow: "Rows",
  Shift: "0",
  Gain: "1",
  Lift: "0,0,0",
};
type Settings = typeof NEW_SETTINGS;
type Setting = keyof Settings;
/** The settings that the operator picks in a list. He types the other ones. */
type SettingList = Exclude<Setting, "Shift" | "Gain" | "Lift">;
/** The settings of the script itself. They are in the part Settings, which the button Settings opens. */
const OF_SCRIPT: Setting[] = ["Follow", "Shift", "Gain", "Lift"];

/** Each change of the test, in this order: 1 setting and its new value. The other settings stay, so later rows have the settings of the earlier ones too. */
const CHANGES: Array<[Setting, string]> = [
  ["Colour 1", "Yellow"],
  ["Colour 2", "Black"],
  ["Colour 3", "Cyan"],
  ["Colour 4", "Blue"],
  ["Colour 5", "Red"],
  ["Colour 5", "Black"],
  ["Turn", "90°"],
  ["Turn", "180°"],
  ["Turn", "270°"],
  ["Turn", "0°"],
  ["Mirror", "Left and right"],
  ["Mirror", "Top and bottom"],
  ["Mirror", "Both"],
  ["Blend", "Highest"],
  ["Blend", "Average"],
  ["Blend", "Add"],
  ["Blend", "Flip"],
  ["Turn", "90°"],
  ["Mirror", "Off"],
  ["On the beat", "Mirror"],
  ["On the beat", "Invert"],
  ["On the beat", "Blackout"],
  ["On the beat", "Whiteout"],
  ["Beat parts", "In turn"],
  ["Beat parts", "Random"],
  ["Along", "Columns"],
  ["On the beat", "Mirror"],
  ["Beat parts", "In turn"],
  ["Along", "Rows"],
  ["Beat parts", "Once each bar"],
  ["On the beat", "Invert"],
  ["White", "RGB"],
  ["White", "RGBW brighter"],
  ["Mirror", "Left and right"],
  ["Follow", "Columns"],
  ["Shift", "3"],
  ["Gain", "0.5"],
  ["Lift", "10,20,30"],
];

type Colour = [red: number, green: number, blue: number];
const RGB_OF: Record<string, Colour> = { Red: [255, 0, 0], Yellow: [255, 255, 0], Green: [0, 255, 0], Cyan: [0, 255, 255], Blue: [0, 0, 255], White: [255, 255, 255], Black: [0, 0, 0] };

/** What the script "Steps" draws with the settings `set` in its step `step` at the cell (`x`, `y`) of its picture. */
function drawn(set: Settings, step: number, x: number, y: number): Colour {
  const high = 56 + 2 * ((x + 5 * y + 11 * step + Number(set.Shift)) % 100);
  const low = 2 * ((x + 3 * y + 7 * step) % 20);
  const main = RGB_OF[set[`Colour ${(1 + (((set.Follow === "Rows" ? y : x) + step) % 3)) as 1 | 2 | 3}`]];
  const [behind, added, lift] = [RGB_OF[set["Colour 4"]], RGB_OF[set["Colour 5"]], set.Lift.split(",").map(Number)];
  const part = (at: number) => Math.min(255, Math.round(Number(set.Gain) * (((high - low) * main[at]) / 255 + (low * behind[at]) / 255 + added[at] + lift[at])));
  return [part(0), part(1), part(2)];
}

/** The part of the 4 that the value Random of Beat parts takes at the beat `beat` of the desk, for FX 1 of Cue 1: `random_part` of `crates/fx-2d`, with its seed 0. */
function randomPart(beat: number): number {
  const u64 = (value: bigint) => BigInt.asUintN(64, value);
  let z = BigInt(beat);
  z = u64((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
  z = u64((z ^ (z >> 27n)) * 0x94d049bb133111ebn);
  return Number((z ^ (z >> 31n)) % 4n);
}

/**
 * The colour of the cell (`column`, `row`) of a group of `columns` by `rows` cells: the picture of the script turned clockwise, then mirrored, then changed on the beat `beat` of the
 * desk, as the QLC+ fork does (`crates/fx-2d`). The change takes 1 to 4 of the 4 parts of the grid, along its rows or its columns.
 */
function placed(set: Settings, [columns, rows]: [number, number], step: number, beat: number, column: number, row: number): Colour {
  const turned = (c: number, r: number) => {
    const [x, y] = { "0°": [c, r], "90°": [r, columns - 1 - c], "180°": [columns - 1 - c, rows - 1 - r], "270°": [rows - 1 - r, c] }[set.Turn]!;
    return drawn(set, step, x, y);
  };
  const [horizontal, vertical] = [set.Mirror === "Left and right" || set.Mirror === "Both", set.Mirror === "Top and bottom" || set.Mirror === "Both"];
  const join = (one: Colour, other: Colour) =>
    one.map((value, at) => (set.Blend === "Highest" ? Math.max(value, other[at]) : set.Blend === "Average" ? Math.floor((value + other[at]) / 2) : Math.min(255, value + other[at]))) as Colour;
  const mirrored = (c: number, r: number): Colour => {
    if (set.Blend === "Flip") return turned(horizontal && c >= columns - Math.floor(columns / 2) ? columns - 1 - c : c, vertical && r >= rows - Math.floor(rows / 2) ? rows - 1 - r : r);
    const joined = (at: number) => (horizontal && columns - 1 - c !== c ? join(turned(c, at), turned(columns - 1 - c, at)) : turned(c, at));
    return vertical && rows - 1 - r !== r ? join(joined(r), joined(rows - 1 - r)) : joined(r);
  };
  if (set["On the beat"] === "Off") return mirrored(column, row);
  const [index, total] = set.Along === "Rows" ? [row, rows] : [column, columns];
  const takes = (part: number) => (set["Beat parts"] === "Once each bar" ? beat % 4 === 3 : part === (set["Beat parts"] === "In turn" ? beat % 4 : randomPart(beat)));
  const startOf = (part: number) => part * Math.floor(total / 4) + Math.min(part, total % 4);
  const hit = [0, 1, 2, 3].find((part) => takes(part) && index >= startOf(part) && index < startOf(part + 1));
  if (hit === undefined) return mirrored(column, row);
  if (set["On the beat"] === "Blackout") return [0, 0, 0];
  if (set["On the beat"] === "Whiteout") return [255, 255, 255];
  if (set["On the beat"] === "Invert") return mirrored(column, row).map((value) => 255 - value) as Colour;
  return set.Along === "Rows" ? mirrored(columns - 1 - column, row) : mirrored(startOf(hit) + startOf(hit + 1) - 1 - column, row);
}

/** A cell of a light with a white: what the setting White makes of red, green and blue. */
function withWhite(white: string, colour: Colour): number[] {
  const shared = white === "RGB" ? 0 : Math.min(...colour);
  return [...colour.map((value) => value - (white === "RGBW" ? shared : 0)), shared];
}

/** The groups of the test of the settings: the cells of their picture, whether their lights have a white, and their picture in the values of the output from universe 1 on. */
const RGBW_GROUP = { name: BACK, size: [COLUMNS, ROWS] as [number, number], white: true, on: pictureOn };
/** A pixel panel of 8 columns and 6 rows at 2/321, with red, green and blue. */
const RGB_GROUP = { name: "Panel", size: [8, 6] as [number, number], white: false, on: (channels: number[]): Picture => ({ columns: 8, light: channels.slice(512 + 320, 512 + 320 + 3 * 8 * 6), white: [] }) };

/** The picture of `group` with the settings `set`, in the step `step` of the script and at the beat `beat` of the desk. */
function pictureWith(set: Settings, group: typeof RGBW_GROUP, step: number, beat: number): Picture {
  const [columns, rows] = group.size;
  const cell = (x: number, y: number) => placed(set, group.size, step, beat, x, y);
  if (group.white) return pictureOf((x, y) => withWhite(set.White, cell(x, y)), columns, rows);
  return { columns, light: Array.from({ length: columns * rows }, (_, at) => cell(at % columns, Math.floor(at / columns))).flat(), white: [] };
}

/** The part Settings of the controls `fx`, with the settings of the script itself. The button Settings opens it. */
async function settingsOf(fx: Locator) {
  const button = fx.getByRole("button", { name: /^Settings\b/ });
  await expect(button, "a script with settings of its own has the button Settings").toHaveCount(1);
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  return fx.getByRole("region", { name: "Settings", exact: true });
}

/** The control of each setting of the controls `fx` shows its value in `set`. A list that does nothing does not show. */
async function expectControls(fx: Locator, set: Settings, group: typeof RGBW_GROUP) {
  const hidden: Setting[] = [...(set.Mirror === "Off" ? (["Blend"] as const) : []), ...(set["On the beat"] === "Off" ? (["Beat parts", "Along"] as const) : []), ...(set.Gives === "Colour" && set.Layer === "Normal" ? [] : (["White"] as const))];
  // On a group with no white light the setting White does nothing, so the test does not say whether it shows.
  for (const label of (Object.keys(set) as Setting[]).filter((each) => each !== "White" || group.white)) {
    const part = OF_SCRIPT.includes(label) ? await settingsOf(fx) : fx;
    if (hidden.includes(label)) await expect(listOf(fx, label as SettingList), `${label} does nothing now, so it does not show`).toHaveCount(0);
    else if (label === "Shift" || label === "Gain" || label === "Lift") await expect(part.getByLabel(label, { exact: true })).toHaveValue(set[label]);
    else await expect(listOf(part, label)).toHaveAccessibleName(new RegExp(`^${label} ${set[label]}$`));
  }
}

/** The operator gives the setting `label` of the controls `fx` the value `value`. */
async function changeSetting(fx: Locator, label: Setting, value: string) {
  const part = OF_SCRIPT.includes(label) ? await settingsOf(fx) : fx;
  if (label === "Shift" || label === "Gain" || label === "Lift") await type(part, label, value);
  else {
    await expect(listOf(part, label), `the FX has the list ${label}`).toHaveCount(1);
    await listOf(part, label).click();
    await part.getByRole("option", { name: value, exact: true }).click();
  }
}

for (const group of [RGBW_GROUP, RGB_GROUP]) {
  test(`the operator changes each setting of a script on ${group.white ? "an RGBW group" : "an RGB group"}, and the output and the FX preview have the picture of the settings at each beat. Undo takes a change back, and another script drops only the settings of the script`, { tag: ["@FX-2D", "@FX-PREVIEW"] }, async ({ page, engine, network, clock, show }) => {
    const desk = await deskWithLines(page, engine, (await network.plug("Strip")).address, clock, show);
    if (!group.white) expect(await send(engine, { PatchPanel: { name: group.name, columns: group.size[0], rows: group.size[1], color: "Rgb", at: { universe: 2, address: 321 }, quantity: 1 } })).toEqual({ Patched: { fixture: expect.any(Number) } });
    await inOptions(page, 1, async (options) => void (await addScript(options, 1, 1, group.name)));
    const deskBeat = async () => (await query(engine)).state.clock.beat;
    // The FX starts just after the start of a bar of the desk, so its step 0 is at the first beat of a bar.
    await clock.advance(Math.ceil((4.1 - ((await deskBeat()) % 4)) * BEAT_MS));
    await pressStack(page, 1, true);
    const path = await pathOf(desk, BEAT_MS);

    await inOptions(page, 1, async (options) => {
      const fx = await fxOf(options, 1);
      let turns = 0;
      /** The beats 0 to 4 of the next 2 bars: the script is in its step 0 again, and it goes on 1 step in each beat. */
      const expectBeats = async (set: Settings, why: string) => {
        const from = STEPS * turns++;
        for (const beat of [0, 1, 2, 3, 4]) {
          await path.to(from + beat + 0.5);
          const at = Math.floor(await deskBeat());
          expect(at % 4, `${why}: the desk is at beat ${beat} of the test`).toBe(beat % 4);
          const picture = pictureWith(set, group, beat, at);
          expect(group.on((await sent(engine, OUTPUT)).bytes), `${why}: the output at beat ${beat}`).toEqual(picture);
          expect(await previewOf(fx, group.white), `${why}: the FX preview at beat ${beat}`).toEqual(picture);
        }
      };
      let set = NEW_SETTINGS;
      await expectBeats(set, "A new script");
      await expectControls(fx, set, group);

      for (const [label, value] of CHANGES.filter(([each]) => each !== "White" || group.white)) {
        const why = `${label} ${value}`;
        const before = set;
        set = { ...set, [label]: value };
        // a row that changes no picture would prove nothing about its setting
        const beats = (of: Settings) => [0, 1, 2, 3, 4].map((beat) => pictureWith(of, group, beat, beat));
        expect(beats(set), `${why} changes the picture`).not.toEqual(beats(before));
        await changeSetting(fx, label, value);
        await expectControls(fx, set, group);
        await expectBeats(set, why);
      }

      await pressUndo(page);
      set = { ...set, Lift: NEW_SETTINGS.Lift };
      await expectControls(fx, set, group);
      await expectBeats(set, "After Undo");

      // "Audio Aurora" takes 3 colours. The settings of the script "Steps" are gone with it, and the other settings stay.
      await pick(fx, "Script", "Audio Aurora");
      await expect(listOf(fx, "Colour 3")).toHaveCount(1);
      await expect(listOf(fx, "Colour 4"), "the script takes 3 colours").toHaveCount(0);
      await expect((await settingsOf(fx)).getByLabel("Lift", { exact: true })).toHaveCount(0);
      await pick(fx, "Script", "Steps");
      set = { ...set, Follow: NEW_SETTINGS.Follow, Shift: NEW_SETTINGS.Shift, Gain: NEW_SETTINGS.Gain };
      await expectControls(fx, set, group);
      await expectBeats(set, "After another script and back");
    });
  });
}

// Sound, song, faults and load of a script. The devices of the audio input and their sound come from the debug routes of virtual time (`e2e/click-track.ts`).

const INPUTS = ["BlackHole 2ch", "Mixer"] as const;
const STARTS_AGAIN = "A script starts again with its cue and after a jump in the song.";
/** A script draws 60 frames in a second of engine time, from the start of the engine. A block of the sound has this time too. */
const DRAWS_MS = 1000 / 60;
/** After this time with no new sound the audio input is stale: the loudness is 0. */
const STALE_MS = 250;
/** The start of a sound that begins after the engine time `now`, `past` ms after a frame of the scripts: so each block of it ends this time after a frame. With a time below 0 it ends just before a frame, which can draw it. */
const soundStart = (now: number, past = -0.1) => Math.ceil(now / DRAWS_MS + 2) * DRAWS_MS + past;

/** What each FX preview says when its script does not draw. A script that throws when it draws does not change its picture and tries again. After the other faults the picture is black. */
const FAULTS = {
  thrownAtStart: /^The script has an error when it starts, so it is black\. Error: no start\b/,
  thrown: /^The script has an error when it draws, so its picture does not change\. Error: no paint\b/,
  limit: "The script needs too much work, so it stopped. Start the cue stack again, or select another script.",
  missing: "The desk cannot read the file of the script.",
  /** The script draws on, so it works with the desk. */
  setting: /^(?!The script does not work with the desk).*\bold\b/,
};

const faultOf = (fx: Locator) => fx.getByRole("alert");

/** A time of the load of an FX, in the form of the view Engine (`timeText`): below 1 ms in µs, then in ms, with 1 decimal below 100. */
const TIME = "((?:\\d{1,2}\\.\\d|100\\.0|[1-9]\\d\\d|1000) µs|(?:[1-9]\\d?\\.\\d|100\\.0|[1-9]\\d\\d|1000) ms)";

/** The line Load below the FX preview of FX `at`: the pictures that the script drew, the median of their work in ms, and the frames that it missed. */
async function loadOf(fx: Locator, at: number) {
  await previewsShown(fx.page());
  const line = fx.getByRole("group", { name: "Load", exact: true });
  const says = new RegExp(`^FX ${at}: Count (\\d+), Median ${TIME}, 95th percentile ${TIME}, Worst ${TIME}, Missed (\\d+) frames?$`);
  await expect(line).toHaveText(says);
  const [count, median, , , missed] = says.exec(await line.innerText())!.slice(1);
  const [value, unit] = median.split(" ");
  return { count: Number(count), median: Number(value) * (unit === "µs" ? 0.001 : 1), missed: Number(missed) };
}

/** Runs the engine to the start of the next bar of the desk, and gives this time. */
async function nextBar({ engine, clock }: Pick<Desk, "engine" | "clock">) {
  const { beat } = (await query(engine)).state.clock;
  await clock.advance(Math.ceil((4 - (beat % 4)) * BEAT_MS));
  return clock.now();
}

test("a script hears the selected audio input: each frame has the loudness of the newest sound, and no loudness when the sound ends. With another audio input it starts its sound again. The light of a loudness script peaks at most 35 ms after each click, wherever the sound starts between 2 frames", { tag: ["@FX-2D", "@FX-PREVIEW"] }, async ({ page, engine, network, clock, show, frames, recording, check }) => {
  await deskWithLines(page, engine, (await network.plug("Strip")).address, clock, show);
  const period = await framePeriod(engine);
  await listInputs(engine, clock, [...INPUTS]);
  await inOptions(page, 1, async (options) => {
    const fx = await addScript(options, 1);
    await pick(fx, "Script", "Hears");
    await expect(fx.getByText(STARTS_AGAIN, { exact: true }), "the operator knows when a script starts again").toBeVisible();
  });
  await pressStack(page, 1, true);
  await clock.advance(2 * period);

  /** What the script draws from its input: the loudness of the sound, the state of the input (200 with a sound, 100 after it, 0 with none), and how many times it lost an input. */
  type Heard = [loudness: number, state: number, lost: number];
  /** Runs `act`, and gives what each frame of the output shows then, with the time of the newest frame of a script at it. */
  const heardIn = async (act: () => Promise<unknown>) => {
    await clock.now();
    const from = frames().length;
    await act();
    await clock.now();
    return frames().slice(from).map((frame): { time: number; heard: Heard } => ({ time: Math.floor(timeOf(frame) / DRAWS_MS) * DRAWS_MS, heard: [frame.channels[512], frame.channels[1025], frame.channels[1538] / 40] }));
  };
  /** Gives the start of click_120 as the sound of `input`, and compares each frame until 0.5 s after its end. Before the sound the input has the state `before`. */
  const expectSound = async (input: (typeof INPUTS)[number], before: Heard) => {
    const sound = clickTrack().subarray(0, clickTrack().length / 20);
    const loudness = loudnessOf(sound);
    const now = await clock.now();
    const first = soundStart(now);
    await giveSamples(engine, sound, first, INPUTS.indexOf(input) + 1);
    const seen = await heardIn(() => clock.advance(Math.ceil(first + loudness.length * BLOCK_MS + 2 * STALE_MS - now)));
    /** What each frame shows when the script drew its picture `late` frames before it. */
    const wanted = (late: number) =>
      seen.map(({ time }): Heard => {
        const drew = time - late * DRAWS_MS;
        const block = Math.min(Math.floor((drew - first) / BLOCK_MS), loudness.length);
        if (block < 1) return before;
        const silent = drew - (first + block * BLOCK_MS) > STALE_MS;
        return silent ? [0, 100, before[2]] : [Math.round(255 * Math.min(1, 2 * loudness[block - 1])), 200, before[2]];
      });
    expect(new Set(wanted(0).map(([level]) => level)).size, "the sound has many levels").toBeGreaterThan(20);
    const heard = seen.map((each) => each.heard);
    const late = isDeepStrictEqual(heard, wanted(0)) ? 0 : 1;
    expect(heard, `each frame has the newest sound of ${input} that ended by its time, or each frame has it by the time of the frame before`).toEqual(wanted(late));
  };
  expect((await heardIn(() => clock.advance(4 * period))).map(({ heard }) => heard), "with No input a script hears nothing").toEqual(Array(4).fill([0, 0, 0]));
  await pickInput(page, "BlackHole 2ch");
  await expectSound("BlackHole 2ch", [0, 0, 0]);

  const changed = await heardIn(async () => {
    await pickInput(page, "Mixer");
    await clock.advance(4 * period);
  });
  const states = changed.map(({ heard }) => heard.join(" "));
  expect(states.filter((state, at) => state !== states[at - 1]), "with another audio input the script loses the old one, and hears nothing of it").toEqual(["0 100 0", "0 0 1"]);
  await expectSound("Mixer", [0, 0, 1]);
  await inOptions(page, 1, async (options) => {
    const fx = await fxOf(options, 1);
    expect(await previewOf(fx), "the FX preview shows the frame of the output").toEqual(pictureOn((await sent(engine, OUTPUT)).bytes));
    await pick(fx, "Script", "Audio VuMeter");
  });

  // The analysis gives the loudness of a click with the block that ends 16.7 ms after it. The limit is for each start of a sound: just before a frame of a script, just after it,
  // just after the frame of the engine that comes 1.5 ms later, and between 2 frames.
  const clicks = clickTrack().subarray(0, clickTrack().length / 6);
  for (const past of [-0.1, 0.1, 2, 9]) {
    const first = soundStart(await clock.now(), past);
    await giveSamples(engine, clicks, first, 2);
    await recording.mark();
    const beats = Array.from({ length: 9 }, (_, n) => clickAt(first, n));
    await clock.advance(Math.ceil(first + 5000 + period - (await clock.now())));
    for (const line of LINES) check(expectPeaksOnBeats(recording.read(), { fixture: line, channel: "Red", beats, late: 35 }));
  }
});

test("a fault of a script shows in words at its FX preview, moves no control and stops no other FX: a script that throws keeps its picture and goes on, and one that never ends or that has no file is black. The line Load says how many frames a script missed. A setting that the script does not have shows in words, and the other settings work", { tag: ["@FX-2D", "@FX-PREVIEW", "@SMALL-REST", "@FX-LOAD-UNIT"] }, async ({ page, engine, network, clock, show, frames }) => {
  const desk = await deskWithBack(page, engine, (await network.plug("Strip")).address, clock, [LINES[0]], 3);
  await storeGroup(page, "Other", [LINES[1]]);
  await setTempo(page, 30);
  await record(page, show, "Mover", 20, 1);
  await pressStack(page, 1, false);
  await inOptions(page, 1, async (options) => {
    await pick(await addScript(options, 1), "Script", "Throws");
    await addScript(options, 1, 2, "Other");
  });
  await pressStack(page, 1, true);
  const path = await pathOf(desk, 4 * BEAT_MS);
  const period = await framePeriod(engine);
  const [GREEN, BLACK]: Paint[] = [() => [0, 255, 0, 0], () => [0, 0, 0, 0]];

  await inOptions(page, 1, async (options) => {
    const [fx, other] = [await fxOf(options, 1), await fxOf(options, 1, 2)];
    /** FX 1 has the picture `paint` at the output and in its FX preview, and says `fault`. FX 2 goes on with its script, and has no fault. */
    const expectBoth = async (paint: Paint, fault: string | RegExp | undefined, why: string) => {
      const own = stepsRgbw(Math.floor(await path.now()) % STEPS);
      await expectLit(desk, { ...MOVER_20, ...channelsWith(paint, [2, 1], COLUMNS, [0, 0]), ...channelsWith(own, [3, 1], COLUMNS, [0, 0]) }, why);
      expect(await previewOf(fx), `${why}, in the FX preview`).toEqual(pictureOf(paint, COLUMNS, 1));
      expect(await previewOf(other), "FX 2 goes on").toEqual(pictureOf(own, COLUMNS, 1));
      if (fault === undefined) await expect(faultOf(fx), why).toHaveCount(0);
      else await expect(faultOf(fx), why).toHaveText(fault);
      await expect(faultOf(other), "FX 2 has no fault").toHaveCount(0);
    };
    await path.to(0.5);
    await expectBoth(RED, undefined, "The script draws its first step");
    const there = await placesBelow(fx);
    await path.to(1.5);
    await expectBoth(RED, FAULTS.thrown, "A script that throws keeps its last picture");
    expect(await placesBelow(fx), "The fault comes, and no control moves").toEqual(there);
    await path.to(2.5);
    await expectBoth(GREEN, undefined, "The script goes on after its error");
    expect(await placesBelow(fx), "The fault goes, and no control moves").toEqual(there);

    await pick(fx, "Script", "Endless");
    await clock.advance(5 * period);
    await expectBoth(BLUE, undefined, "The new script draws");
    await path.to(3.5);
    await expectBoth(BLACK, FAULTS.limit, "A script that never ends is black");
    await path.to(4.5);
    await expectBoth(BLACK, FAULTS.limit, "It stays black");

    await changeFx(engine, FX_1, { Script: "gone.js" });
    await path.to(5.5);
    await expectBoth(BLACK, FAULTS.missing, "A script with no file is black");
    await expect(listOf(fx, "Script"), "the list shows the file that the cue names").toHaveAccessibleName(/gone\.js$/);
    await pick(fx, "Script", "Steps");
    await path.to(6.5);
    await expectBoth(stepsRgbw(6), undefined, "After a fault the operator selects another script");

    // A computer that was busy for 1.5 s, which is less than 1 beat, so it is no jump: each script draws the last second, and missed the frames before it.
    expect([(await loadOf(fx, 1)).missed, (await loadOf(other, 2)).missed], "no frame is missed").toEqual([0, 0]);
    const BUSY_MS = 3 * BEAT_MS;
    await lateBy(engine, BUSY_MS);
    await clock.advance(BUSY_MS + period);
    await lateBy(engine, 0);
    const [before, after] = frames().slice(-2).map((frame) => Math.floor(timeOf(frame) / DRAWS_MS));
    await clock.advance(2 * period);
    const missed = after - before - 60;
    expect(missed, "the engine was busy for more than a second").toBeGreaterThan(0);
    expect([(await loadOf(fx, 1)).missed, (await loadOf(other, 2)).missed], "each FX says the frames that it missed").toEqual([missed, missed]);
    await expectBoth(stepsRgbw(Math.floor(await path.now()) % STEPS), undefined, "Both scripts go on at the step of the tempo");

    // The cue is from an older file of the script, which had one more setting.
    const older = Object.entries({ old: "1", shift: "3", gain: "0.5" }).map(([name, value]) => ({ Setting: { name, value } }));
    /** Runs the engine to the middle of the next beat: the script has the settings `set`, and FX 1 says that it does not have the setting "old". */
    const expectSettings = async (set: Partial<Settings>, why: string) => {
      await path.to(Math.floor(await path.now()) + 1.5);
      const step = Math.floor(await path.now()) % STEPS;
      await expectBoth((x, y) => withWhite("RGBW", drawn({ ...NEW_SETTINGS, ...set }, step, x, y)), FAULTS.setting, why);
    };
    await changeFx(engine, FX_1, { Script: "steps.js" }, ...older);
    await expectSettings({ Shift: "3", Gain: "0.5" }, "The script has the settings that it knows");
    await changeSetting(fx, "Shift", "5");
    await expectSettings({ Shift: "5", Gain: "0.5" }, "A change of the operator works");
  });
});

test("8 scripts run at the same time in 1 cue: each FX says its load below its FX preview, the 8 loads together are more than the load of 1 FX, and the view Engine shows the 8 FX. The load starts again with another script, and with a new start of the cue stack", { tag: ["@FX-2D", "@FX-PREVIEW", "@SMALL-REST", "@FX-LOAD-UNIT"] }, async ({ page, engine, network, clock, show }) => {
  await deskWithLines(page, engine, (await network.plug("Strip")).address, clock, show);
  await inOptions(page, 1, async (options) => void (await pick(await addScript(options, 1), "Script", "Hue Rainbow")));
  await pressStack(page, 1, true);
  await inOptions(page, 1, async (options) => {
    await clock.advance(4 * BEAT_MS);
    await settled(page);
    const one = await loadOf(await fxOf(options, 1), 1);
    for (let at = 2; at <= 8; at++) await addFxOf(engine, BACK, { stack: 1, cue: 1, at }, { Script: "huerainbow.js" });
    const each = Array.from({ length: 8 }, (_, at) => at + 1);
    const loads = async () => {
      await settled(page);
      return Promise.all(each.map(async (at) => loadOf(await fxOf(options, 1, at), at)));
    };
    await clock.advance(BEAT_MS);
    const before = await loads();
    await clock.advance(4 * BEAT_MS);
    const after = await loads();
    const drew = after.map(({ count }, at) => count - before[at].count);
    expect(new Set(drew).size, `each of the 8 FX counts each frame of the engine: ${drew}`).toBe(1);
    expect(drew[0]).toBeGreaterThan(100);
    expect(after.map(({ missed }) => missed), "no script missed a frame").toEqual(Array(8).fill(0));
    expect(after.reduce((sum, { median }) => sum + median, 0), "8 FX are more work than 1 FX").toBeGreaterThan(one.median);

    await pick(await fxOf(options, 1), "Script", "Steps");
    await clock.advance(BEAT_MS);
    const [other, ...same] = await loads();
    const ran = same[0].count - after[1].count;
    expect(same.map(({ count }, at) => count - after[1 + at].count), "the load of the other FX goes on").toEqual(Array(7).fill(ran));
    expect(other.count, `the load of the new script has only its own frames, at most ${ran}`).toBeLessThanOrEqual(ran);
  });
  await pressStack(page, 1, false);
  await pressStack(page, 1, true);
  await clock.advance(BEAT_MS);
  await inOptions(page, 1, async (options) => expect((await loadOf(await fxOf(options, 1, 2), 2)).count, "after a new start of the cue stack the load has only the frames of 1 beat").toBeLessThan(100));
  await showLayout(page, "Engine");
  const graph = page.getByRole("region", { name: "Engine", exact: true }).getByRole("group", { name: "Graph", exact: true });
  await expect(graph.getByRole("button", { name: /^FX \d/ }), "the view Engine shows each FX that runs").toHaveCount(8);
});

test("each script of the script folder runs from the desk: with the sound of the audio input, each of its frames is the same in the FX preview and in the DDP frame of the lights, and it has no fault", { tag: ["@FX-2D", "@FX-PREVIEW"] }, async ({ page, engine, network, wled, clock, show }) => {
  test.slow();
  const strip = await network.plug("Strip");
  await deskWithLines(page, engine, strip.address, clock, show);
  const period = await framePeriod(engine);
  // In a run with the WLED simulator a second output sends the 4 lines to it. A line has 80 lights in a universe of 128.
  const universe = 128;
  const simulator = await wled(universe, ROWS);
  if (simulator) expect(await send(engine, { SetOutput: { output: 2, kind: { Ddp: { address: simulator.address, color: "Rgbw" } }, universes: { first: 2, count: ROWS }, rate: "60" } })).toBe("Accepted");
  await listInputs(engine, clock, [...INPUTS]);
  await inOptions(page, 1, async (options) => void (await addScript(options, 1)));
  await pickInput(page, "BlackHole 2ch");
  await pressStack(page, 1, true);
  // The first script comes on the second bar of the sound, when the analysis knows how loud it is.
  await giveSamples(engine, clickTrack(), await clock.now(), 1);
  await clock.advance(4 * CLICK_GAP_MS);

  const files = readdirSync("fx-scripts").filter((file) => file.endsWith(".js") && file !== "hsvutil.js").sort();
  expect(files.length, "the FX scripts of the desk").toBe(70);
  const moves: string[] = [];
  await inOptions(page, 1, async (options) => {
    const fx = await fxOf(options, 1);
    const lights = () => pictureOn(strip.last()!.channels);
    for (const file of files) {
      await changeFx(engine, FX_1, { Script: file });
      const pictures = new Set<string>();
      for (let frame = 1; frame <= 6; frame++) {
        await clock.advance(period);
        const reply = await request(engine, { FxPicture: { stack: 1, cue: 1, at: 1 } });
        const shown = typeof reply === "object" && "FxPicture" in reply ? reply.FxPicture : null;
        expect(shown?.fault, `${file} has no fault in its frame ${frame}`).toBeNull();
        expect({ columns: shown!.columns, light: shown!.cells, white: shown!.white.flatMap((white) => [white, white, white]) }, `${file}: the FX preview is the DDP frame ${frame}`).toEqual(lights());
        pictures.add(JSON.stringify(shown!.cells));
      }
      if (pictures.size > 1) moves.push(file);
      expect(await previewOf(fx), `${file}: the page shows the DDP frame`).toEqual(lights());
      await expect(faultOf(fx), `${file} shows no fault`).toHaveCount(0);
      if (simulator) {
        const { sent: last, shown } = await simulator.shows(async () => {
          await clock.advance(period);
          return { bytes: (await sent(engine, 2)).bytes, count: (await query(engine)).state.outputs[1]!.counters.accepted };
        });
        expect(last.length, "the simulator has a light for each channel of the 4 universes").toBe(4 * universe * ROWS);
        expect(shown, `${file}: the WLED simulator shows the frame of the desk`).toEqual(last);
      }
    }
  });
  // Some scripts wait for a beat or for a new sound. A desk that gives them no sound moves 29 scripts.
  expect(moves.length, `the scripts that change their picture in 6 frames: ${moves.join(", ")}`).toBeGreaterThan(50);
});

/** How a layer joins the value `below` it, each from 0 to 1 (FX-LAYERS). */
const JOINS: Record<string, (below: number, value: number) => number> = {
  Normal: (_, value) => value,
  Mask: (below, value) => below * value,
  Add: (below, value) => Math.min(1, below + value),
  Subtract: (below, value) => Math.max(0, below - value),
};

/** The picture of the 4 lines with the scripts "Steps" of `layers`, from the lowest to the highest, over a cue with no value for them, in the step `step` and at the beat `beat` of the desk. */
const joinedOf = (layers: Settings[], step: number, beat: number): Paint => (x, y) => {
  let [colour, intensity]: [Colour, number] = [[0, 0, 0], 1];
  for (const set of layers) {
    const cell = placed(set, [COLUMNS, ROWS], step, beat, x, y).map((value) => value / 255) as Colour;
    const join = JOINS[set.Layer];
    if (set.Gives === "Brightness") intensity = join(intensity, 0.299 * cell[0] + 0.587 * cell[1] + 0.114 * cell[2]);
    else {
      colour = colour.map((below, part) => join(below, cell[part])) as Colour;
      if (set.Layer === "Normal") intensity = 1;
    }
  }
  return withWhite("RGBW", colour.map((part) => 255 * part * intensity) as Colour);
};

/** The values of the universes 2 to 5 with `paint` on the 4 lines. */
function bytesOf(paint: Paint): number[] {
  const bytes = Array<number>(512 * ROWS).fill(0);
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLUMNS; x++) bytes.splice(512 * y + 4 * x, 4, ...paint(x, y));
  return bytes;
}

/**
 * The values `is`, where a value counts as equal to the calculated one in `should` when only the cuts to a whole byte are between them. Each cut takes less than 1.
 * The FX preview has 1 cut. The output has 2: the colour goes into its channel, and then the intensity scales this channel.
 */
const cutAs = (should: number[], is: number[], cuts: 1 | 2) => is.map((value, at) => (Math.abs(value - should[at]) < cuts + 0.01 ? should[at] : value));

test("a cue has 3 scripts in layers, a colour, a brightness and a mask: at each beat of the animation the output, the FX preview of each layer and the WLED simulator have the joined picture, also where the beat changes the mask. Layer down puts the mask below the colour, Remove takes it out, and Undo brings each back. After Save as and Open the layers have the same order, settings and light", { tag: ["@FX-LAYERS", "@FX-2D", "@FX-PREVIEW", "@WHY-SOURCES"] }, async ({ page, engine, network, wled, clock, show, reopen }, testInfo) => {
  test.slow();
  const desk = await deskWithLines(page, engine, (await network.plug("Strip")).address, clock, show);
  // A line has 80 lights in a universe of 128.
  const simulator = await wled(128, ROWS);
  if (simulator) expect(await send(engine, { SetOutput: { output: 2, kind: { Ddp: { address: simulator.address, color: "Rgbw" } }, universes: { first: 2, count: ROWS }, rate: "60" } })).toBe("Accepted");

  const COLOUR: Settings = NEW_SETTINGS;
  const BRIGHTNESS: Settings = { ...NEW_SETTINGS, Gives: "Brightness", Follow: "Columns" };
  const MASK: Settings = { ...NEW_SETTINGS, Layer: "Mask", Mirror: "Left and right", "On the beat": "Invert" };
  const ALL = [COLOUR, BRIGHTNESS, MASK];

  const layerButton = (fx: Locator, to: "down" | "up") => fx.getByRole("button", { name: `Layer ${to}`, exact: true });
  /** The FX of the cue are `layers`, FX 1 is the lowest one, and a layer at an end of the list cannot go on. */
  const expectLayers = async (options: Locator, layers: Settings[]) => {
    await expect((await fxPart(options, 1)).getByRole("group", { name: /^FX \d$/ })).toHaveCount(layers.length);
    for (const [index, set] of layers.entries()) {
      const fx = await fxOf(options, 1, index + 1);
      await expectControls(fx, set, RGBW_GROUP);
      for (const [to, off] of [["down", index === 0], ["up", index === layers.length - 1]] as const) {
        await expect(layerButton(fx, to)).toHaveCount(1);
        if (off) await expect(layerButton(fx, to), `Layer ${to} of FX ${index + 1} is off`).toHaveAttribute("aria-disabled", "true");
        else await expect(layerButton(fx, to), `Layer ${to} of FX ${index + 1} is not off`).not.toHaveAttribute("aria-disabled", "true");
      }
    }
  };
  /** Presses Layer down or Layer up of FX `at`. */
  const move = async (options: Locator, at: number, to: "down" | "up") => layerButton(await fxOf(options, 1, at), to).click();

  /** Starts Cue stack 1 just after the start of a bar, so the step 0 of the scripts is at the first beat of a bar. It gives the checks of the light. */
  const start = async (on: Pick<Desk, "engine" | "clock" | "rest">) => {
    const deskBeat = async () => (await query(on.engine)).state.clock.beat;
    await on.clock.advance(Math.ceil((4.25 - ((await deskBeat()) % 4)) * BEAT_MS));
    const started = await starting(on.clock, () => pressStack(page, 1, true));
    const path = await pathOf(on, BEAT_MS);
    /** The place in the bar where the beat changes the mask: the step of the scripts changes a short time later. */
    const maskChanges = 3 - ((await deskBeat()) % 1);
    let turns = 0;
    const lightNow = async (layers: Settings[]) => joinedOf(layers, Math.floor(await path.now()) % STEPS, Math.floor(await deskBeat()));
    const lines = async () => {
      const { bytes } = await sent(on.engine, OUTPUT);
      expect(changes(on.rest, litOf(bytes.slice(0, 512))), "the Mover keeps the value of the cue").toEqual(MOVER_20);
      return bytes.slice(512, 512 * (1 + ROWS));
    };
    /** The output and the FX preview of each FX have the joined light of `layers` at the place `place` of the scripts. It gives the light of the lines. */
    const expectAt = async (options: Locator, layers: Settings[], place: number, why: string) => {
      await path.to(place);
      const paint = await lightNow(layers);
      const [bytes, wanted, picture] = [await lines(), bytesOf(paint), pictureOf(paint)];
      expect(cutAs(wanted, bytes, 2), `${why}: the output at the place ${place}`).toEqual(wanted);
      for (const at of layers.keys()) {
        const shown = await previewOf(await fxOf(options, 1, at + 1));
        expect({ columns: shown.columns, light: cutAs(picture.light, shown.light, 1), white: cutAs(picture.white, shown.white, 1) }, `${why}: the FX preview of FX ${at + 1} at the place ${place}`).toEqual(picture);
      }
      return bytes;
    };
    return {
      started,
      /** The light of `layers` in the beats 0 to `beats` - 1 of the next 8 steps, and just before and after the beat that changes the mask. */
      expectBeats: async (options: Locator, layers: Settings[], why: string, beats = 5) => {
        const from = STEPS * turns++;
        for (let beat = 0; beat < beats; beat++) {
          await expectAt(options, layers, from + beat + 0.3, why);
          expect(Math.floor(await deskBeat()) % 4, `${why}: the desk is at beat ${beat} of the test`).toBe(beat % 4);
          if (simulator && on === desk) {
            const { sent: last, shown } = await simulator.shows(async () => {
              await on.clock.advance(await framePeriod(on.engine));
              return { bytes: (await sent(on.engine, 2)).bytes, count: (await query(on.engine)).state.outputs[1]!.counters.accepted };
            });
            const wanted = bytesOf(await lightNow(layers));
            expect(shown, `${why}: the WLED simulator shows the frame of the desk at beat ${beat}`).toEqual(last);
            expect(cutAs(wanted, shown, 2), `${why}: the WLED simulator shows the joined picture at beat ${beat}`).toEqual(wanted);
          }
          if (beat !== 2) continue;
          const before = await expectAt(options, layers, from + maskChanges - 0.1, `${why}, before the beat changes the mask`);
          const after = await expectAt(options, layers, from + maskChanges + 0.1, `${why}, after the beat changed the mask`);
          const masks = layers.findIndex(({ Layer }) => Layer === "Mask") > layers.indexOf(COLOUR);
          expect(isDeepStrictEqual(before, after), `${why}: the beat ${masks ? "changes the light in the same step" : "changes no light, because no mask shows"}`).toBe(!masks);
        }
      },
    };
  };

  // Each change of the layers must change the light at each beat, or the checks below prove nothing about it.
  for (const beat of [0, 1, 2, 3, 4]) {
    const wanted = bytesOf(joinedOf(ALL, beat, beat));
    for (const other of [[COLOUR], [COLOUR, BRIGHTNESS], [COLOUR, MASK], [MASK, COLOUR, BRIGHTNESS], [COLOUR, BRIGHTNESS, { ...MASK, Mirror: "Off" }]]) {
      expect(cutAs(wanted, bytesOf(joinedOf(other, beat, beat)), 2), `beat ${beat}: other layers give another light`).not.toEqual(wanted);
    }
  }

  await inOptions(page, 1, async (options) => {
    for (const [index, set] of ALL.entries()) {
      const fx = await addScript(options, 1, index + 1);
      for (const label of Object.keys(set) as Setting[]) if (set[label] !== NEW_SETTINGS[label]) await changeSetting(fx, label, set[label]);
    }
    await expectLayers(options, ALL);
  });
  await framesToLoad(desk);
  await expectLit(desk, {}, "Before the press the output is at rest");

  const { expectBeats, started } = await start(desk);
  await inOptions(page, 1, async (options) => {
    await expectBeats(options, ALL, "The 3 layers", STEPS);

    // The finger stays at its place and presses 2 times: the mask, whose Settings are open, goes down 2 times.
    const settingsButton = async (at: number) => (await fxOf(options, 1, at)).getByRole("button", { name: /^Settings\b/ });
    await (await settingsButton(3)).click();
    const down = layerButton(await fxOf(options, 1, 3), "down");
    await down.scrollIntoViewIfNeeded();
    const place = (await down.boundingBox())!;
    const covered = [MASK, COLOUR, BRIGHTNESS];
    for (const [press, layers] of [[COLOUR, MASK, BRIGHTNESS], covered].entries()) {
      await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
      for (const [index, set] of layers.entries()) {
        await expect(listOf(await fxOf(options, 1, index + 1), "Layer"), `FX ${index + 1} after press ${press + 1} at the same place`).toHaveAccessibleName(new RegExp(`^Layer ${set.Layer}$`));
        await expect(await settingsButton(index + 1), `Settings of FX ${index + 1} after press ${press + 1}: only those of the mask are open`).toHaveAttribute("aria-pressed", String(set === MASK));
      }
    }
    await expectLayers(options, covered);
    await expectBeats(options, covered, "With the mask below the colour");

    await pressUndo(page);
    await expectLayers(options, [COLOUR, MASK, BRIGHTNESS]);
    await pressUndo(page);
    await expectLayers(options, ALL);
    await expectBeats(options, ALL, "After Undo of the 2 moves");

    await move(options, 1, "up");
    await expectLayers(options, [BRIGHTNESS, COLOUR, MASK]);
    await expectBeats(options, [BRIGHTNESS, COLOUR, MASK], "With the colour over the brightness");
    await move(options, 2, "down");
    await expectLayers(options, ALL);

    await removeFx(options, 1, 3);
    await expectLayers(options, [COLOUR, BRIGHTNESS]);
    await expectBeats(options, [COLOUR, BRIGHTNESS], "With no mask");
    await pressUndo(page);
    await expectLayers(options, ALL);
  });
  // WHY-SOURCES: the cue gives the lines no value of its own, so its 3 layers are the sources, the highest one first.
  await pressChannel(page, "2/1");
  await expectSources(page, clock, "Red", [...["FX 3, Script, Layer Mask", "FX 2, Script, Layer Normal", "FX 1, Script, Layer Normal"].map((fx) => fxLine(1, fx, FX_ACTS, started)), HOME_BELOW]);
  await pressStack(page, 1, false);
  await expectLit(desk, {}, "After the stop the output is at rest");

  const saved = testInfo.outputPath("layers.bossylights");
  await saveAs(page, saved);
  const steps = scriptFx("steps.js");
  const inFile = (changed: object) => ({ ...steps, kind: { Script: { ...steps.kind.Script, ...changed } } });
  await afterFile(saved, () => fxIn(showIn(saved))).toEqual([[
    steps,
    inFile({ gives: "Brightness", settings: { follow: "Columns" } }),
    inFile({ join: "Mask", mirror: { horizontal: true, vertical: false, blend: "Flip" }, on_beat: { effect: "Invert", selection: "Downbeat", along: "Rows" } }),
  ]]);
  const copy = testInfo.outputPath("layers-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const opened = { ...desk, engine: again.engine, clock: again.clock };
  await setTempo(page);
  await framesToLoad(opened);
  const after = await start(opened);
  await inOptions(page, 1, async (options) => {
    await expectLayers(options, ALL);
    await after.expectBeats(options, ALL, "After Open");
  });
});

/** The folder of the film strips for the owner, one for each of these scripts. */
const FILMS = "harness/out/fx-film";

test("the film strips for the owner: in 12 moments of 1 bar the FX preview of a script on the page is the picture of the lights, and it changes", { tag: ["@FX-2D", "@FX-PREVIEW"] }, async ({ page, engine, network, clock, show, browser }) => {
  const desk = await deskWithLines(page, engine, (await network.plug("Strip")).address, clock, show);
  await listInputs(engine, clock, [...INPUTS]);
  await inOptions(page, 1, async (options) => void (await addScript(options, 1)));
  await pickInput(page, "BlackHole 2ch");
  await pressStack(page, 1, true);
  // The clicks of the sound fall on the beats of the desk.
  await giveSamples(engine, clickTrack(), await nextBar(desk), 1);
  await nextBar(desk);
  mkdirSync(FILMS, { recursive: true });

  await inOptions(page, 1, async (options) => {
    const fx = await fxOf(options, 1);
    for (const [file, name] of [["huerainbow", "Hue Rainbow"], ["audioenergy", "Audio Energy"], ["audiostrobe", "Audio Strobe"]]) {
      await pick(fx, "Script", name);
      const from = await nextBar(desk);
      const moments: Moment[] = [];
      for (let moment = 0; moment < 12; moment++) {
        // 3 moments in each beat, the first one a short time after the beat.
        await clock.advance(Math.ceil(from + ((moment + 0.3) / 3) * BEAT_MS - (await clock.now())));
        const lights = pictureOn((await sent(engine, OUTPUT)).bytes);
        expect(await previewOf(fx), `${name}, moment ${moment + 1}: the FX preview is the picture of the lights`).toEqual(lights);
        const preview = await canvasOf(fx, "FX preview").evaluate((shown) => (shown as HTMLCanvasElement).toDataURL());
        moments.push({ at: `Beat ${Math.floor(moment / 3) + 1}${["", " + 1/3", " + 2/3"][moment % 3]}`, preview, columns: lights.columns, lights: lights.light });
      }
      expect(new Set(moments.map(({ preview }) => preview)).size, `${name} changes in the bar`).toBeGreaterThan(3);
      await writeFilm(browser, `${FILMS}/${file}.png`, name, moments);
    }
  });
});
