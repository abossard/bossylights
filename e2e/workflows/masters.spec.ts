import { expect } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync } from "node:fs";
import { send, sent } from "../api";
import { litOf, type Lit } from "../delta";
import { againOf, arranging, barControls, barOf, boxOf, cellControlsOf, checkLayout, LAYOUTS, pressInPlace, pressUndo, programmerOf, removeAtSecondPress, renameAndTap, renameTo, selectFixture, showLayout, showMasters, useLayout } from "../layout";
import { test, type Level, type Rig } from "../rigs";
import { afterEngine, afterFile, settled } from "../settled";
import { expectMasters, pressChannel } from "../why";

const OUTPUT = 12;
/** Stage holds the Mover and the UV wash. Front holds the UV wash and the Ball. The UV wash is in the two groups. */
const STAGE = "Stage";
const FRONT = "Front";
/** The new name of Front. */
const TRUSS = "Truss";
/** A name that a group has for some presses. */
const FLOOR = "Floor";

// The comments name the fixtures and the channels of the garage rig. On the theatre rig the Mover is the head of the rig, the UV wash its dimmer, and the Ball its light that mixes a colour.

/** The output with the Mover, the UV wash and the Ball at full intensity, after the masters: Mover on 1/6 and 1/14, UV wash on 1/27, Ball on 1/36. */
type Output = { mover: Level; uv: Level; ball: Level };

/** The dimmer channels of the Mover, the UV wash and the Ball for `output`. */
const dimmersOf = ({ head, dimmer, colour }: Rig, { mover, uv, ball }: Output): Lit => ({ ...head.under(mover), ...dimmer.under(uv), ...colour.under(ball) });

/** The debug mode of the output (Q50): each channel of the universes of the rig that is not 0. */
async function levels(engine: string, { universes }: Rig) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length === universes.count * 512, lit: litOf(first, bytes) };
}

/** What `levels` gives for `output`: the rest values of the rig stay, for example the colour macro of the Mover at 5. */
const levelsOf = (rig: Rig, output: Output) => ({ first: rig.universes.first, full: true, lit: { ...rig.rest, ...dimmersOf(rig, output) } });

/** Checks `output` at the DMX output and in the debug mode. The debug mode shows each channel that is not 0, with its value. `why` names the step in a failure. */
async function expectOutput(engine: string, debug: Locator, rig: Rig, output: Output, why?: string) {
  await useLayout(debug.page(), "Outputs");
  await afterEngine(() => levels(engine, rig), { message: why }).toEqual(levelsOf(rig, output));
  const lit = dimmersOf(rig, output);
  for (const channel of Object.keys(dimmersOf(rig, { mover: 255, uv: 255, ball: 255 }))) {
    const cell = debug.locator(`[data-channel="${channel}"]`);
    if (lit[channel] === undefined) await expect(cell).toHaveCount(0);
    else await expect(cell).toHaveAttribute("data-value", String(lit[channel]));
  }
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

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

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

/** Programmer: select the fixture or the group `name`, then set its intensity to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, name: string, percent: number) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await selectFixture(programmer.getByRole("button", { name, exact: true }));
  const intensity = programmer.getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  for (let at = 100; at > percent; at -= 10) await intensity.press("PageDown");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(percent));
}

/** Programmer: press Record. The desk makes a new cue stack and starts it. */
async function record(page: Page) {
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
}

/** Execute: the button of Cue stack `n`. */
const stackOf = (page: Page, n: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: new RegExp(`^Cue stack ${n}\\b`) });

/** Execute: a press on the button of Cue stack `n` starts or stops it. */
async function playStack(page: Page, n: number, run: boolean) {
  await useLayout(page, "Show");
  await toggle(stackOf(page, n), run);
}

/** The view with the fader of a group master: Masters (A 37), or Execute when a cell holds the group master (A 138). */
type View = "Masters" | "Execute";

/** The fader `name`: "Grand Master" in the bar, or "Group master of Stage" in `view` for the group master of Stage (A 37, A 138). */
const faderOf = async (page: Page, name: string, view: View = "Masters") => {
  if (name === "Grand Master") return (await barControls(page)).getByRole("slider", { name, exact: true });
  if (view === "Masters") await showMasters(page);
  return page.getByRole("region", { name: view, exact: true }).getByRole("slider", { name, exact: true });
};

/** The name of the fader of the group master of `group` (A 37). */
const masterOf = (group: string) => `Group master of ${group}`;

/** The cell of the grid of Execute at `column` and `row`, for example "Column 1, row 1" (A 22). */
const cellOf = (page: Page, column: number, row: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });

/** Sets the fader `name` in `view` to `percent`: from 100% down in steps of 10%. */
async function faderTo(page: Page, name: string, percent: number, view: View = "Masters") {
  await useLayout(page, "Show");
  const fader = await faderOf(page, name, view);
  await fader.focus();
  await fader.press("End");
  for (let at = 100; at > percent; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

/** Masters: select `group` in the choice "Group" and press "Add group master". The new fader shows at 100% (A 37). */
async function addGroupMaster(page: Page, group: string) {
  await showMasters(page);
  const playback = page.getByRole("region", { name: "Masters", exact: true });
  const choice = playback.getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio", { name: group, exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "true");
  await playback.getByRole("button", { name: "Add group master", exact: true }).click();
  await expect(await faderOf(page, masterOf(group))).toHaveAttribute("aria-valuenow", "100");
  // REGION-FIT: Masters has a region of 3 rows. Each group master fader shows in full in it: its value, its track and its name.
  await checkLayout(page, `Masters with the group master of ${group}`);
}

/**
 * Execute: press the free cell at `column` and `row`: the cell is selected, and the list "Control in this cell" shows. Press the group master of `group` in the list:
 * the list closes, no cell is selected, and the cell holds the fader of the group master (A 138).
 */
async function putGroupMaster(page: Page, group: string, column: number, row: number) {
  await useLayout(page, "Show");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const cell = cellOf(page, column, row);
  await cell.click();
  const list = cellControlsOf(page);
  await expect(list.getByRole("button", { name: masterOf(group), exact: true })).toHaveCount(1);
  await expect(cell).toHaveAttribute("aria-selected", "true");
  await list.getByRole("button", { name: masterOf(group), exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(execute.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
  await expect(cell.getByRole("slider", { name: masterOf(group), exact: true })).toHaveCount(1);
}

/** The view with the other fader of the same group master. */
const otherOf = (view: View): View => (view === "Masters" ? "Execute" : "Masters");

/** Sets the fader of the group master of `group` in `view` to `percent`. The fader in the other view shows the same percent (A 138). Then checks `output` and the buttons in the bar. */
async function masterTo(page: Page, engine: string, debug: Locator, rig: Rig, group: string, { view, percent, output, low, why }: { view: View; percent: number; output: Output; low: string[]; why: string }) {
  await faderTo(page, masterOf(group), percent, view);
  await expect(await faderOf(page, masterOf(group), otherOf(view)), why).toHaveAttribute("aria-valuenow", String(percent));
  await expectOutput(engine, debug, rig, output, why);
  await expectLow(page, low, why);
}

/** The button in the bar for the group master of `group` below 100%, for example "Stage 0%" (MASTERS-SEEN). */
const lowOf = (page: Page, name: string) => barOf(page).getByRole("button", { name, exact: true });

/** The bar has one button for each group master below 100%, and no button for a group master at 100% (MASTERS-SEEN). */
async function expectLow(page: Page, names: string[], why?: string) {
  for (const name of names) await expect(lowOf(page, name), why).toHaveCount(1);
  await expect(barOf(page).getByRole("button", { name: /%$/ }), why).toHaveCount(names.length);
}

/** The place of each other control in the bar. */
const barPlaces = (page: Page) =>
  barOf(page).locator('button, [role="slider"]').evaluateAll((controls) =>
    controls
      .map((control) => ({ name: control.getAttribute("aria-label") ?? control.textContent ?? "", at: control.getBoundingClientRect() }))
      .filter(({ name }) => !name.endsWith("%"))
      .map(({ name, at }) => `${name}: ${[at.left, at.top, at.right, at.bottom].map(Math.round).join(", ")}`),
  );

/**
 * Each row sets one fader in Masters and gives the output with the Mover, the UV wash and the Ball at full intensity.
 * A master at `percent` gives the level round(percent × 255 / 100): 50% is 128. The masters on one fixture multiply, with one rounding:
 * 255 × 128/255 = 128, 255 × (128/255)² = 64.25 gives 64, and 255 × (128/255)³ = 32.25 gives 32.
 */
const ONE_GROUP_MASTER: Array<{ fader: string; percent: number; output: Output; low: string[]; why: string }> = [
  { fader: masterOf(STAGE), percent: 50, output: { mover: 128, uv: 128, ball: 255 }, low: ["Stage 50%"], why: "Stage scales the Mover and the UV wash only. The Ball is not in Stage." },
  { fader: masterOf(STAGE), percent: 0, output: { mover: 0, uv: 0, ball: 255 }, low: ["Stage 0%"], why: "Stage at 0% makes its group dark. The Ball stays at full." },
  { fader: masterOf(STAGE), percent: 50, output: { mover: 128, uv: 128, ball: 255 }, low: ["Stage 50%"], why: "Stage at 50% again." },
];
const TWO_GROUP_MASTERS: Array<{ fader: string; percent: number; output: Output; low: string[]; why: string }> = [
  { fader: masterOf(STAGE), percent: 100, output: { mover: 255, uv: 255, ball: 255 }, low: [], why: "Stage and Front at 100% do not scale." },
  { fader: masterOf(FRONT), percent: 50, output: { mover: 255, uv: 128, ball: 128 }, low: ["Front 50%"], why: "Front scales the UV wash and the Ball only. The Mover is not in Front." },
  { fader: masterOf(STAGE), percent: 50, output: { mover: 128, uv: 64, ball: 128 }, low: ["Stage 50%", "Front 50%"], why: "The UV wash is in Stage and Front: the two group masters multiply on it." },
  { fader: "Grand Master", percent: 50, output: { mover: 64, uv: 32, ball: 64 }, low: ["Stage 50%", "Front 50%"], why: "The Grand Master multiplies with each group master." },
];
/**
 * Each row sets the fader of the group master of Stage in `view`: in Masters or in its cell of Execute (A 138). The fader in the other view shows the same percent.
 * Front is at 50%. In the rows of the show that the desk opened again, the Grand Master is at 100%, else at 50%.
 */
const CELL_GROUP_MASTER: Array<{ view: View; percent: number; output: Output; low: string[]; why: string }> = [
  { view: "Execute", percent: 100, output: { mover: 128, uv: 64, ball: 64 }, low: ["Front 50%"], why: "The fader in Execute sets the level of Stage: the Mover and the UV wash follow it. The Ball is not in Stage." },
  { view: "Masters", percent: 0, output: { mover: 0, uv: 0, ball: 64 }, low: ["Stage 0%", "Front 50%"], why: "The fader in Masters sets the same level as the fader in Execute: Stage at 0% makes its group dark." },
  { view: "Execute", percent: 50, output: { mover: 64, uv: 32, ball: 64 }, low: ["Stage 50%", "Front 50%"], why: "The fader in Execute sets Stage to 50% again." },
];
const CELL_GROUP_MASTER_AGAIN: Array<{ view: View; percent: number; output: Output; low: string[]; why: string }> = [
  { view: "Execute", percent: 0, output: { mover: 0, uv: 0, ball: 128 }, low: ["Stage 0%", "Front 50%"], why: "After the desk opens the show file, the fader in Execute sets the level of Stage: Stage at 0% makes its group dark." },
  { view: "Execute", percent: 50, output: { mover: 128, uv: 64, ball: 128 }, low: ["Stage 50%", "Front 50%"], why: "After the desk opens the show file, the fader in Execute sets Stage to 50% again." },
];

// GROUP-MASTER (Q26, A 37): the operator stores two groups in the programmer: Stage with the Mover and the UV wash, and Front with the UV wash and the Ball.
// The programmer sets the Mover, the UV wash and the Ball to full: 255 at 1/6, 1/14, 1/27 and 1/36. The colour macro of the Mover stays at 5 at 1/21.
// In Masters the operator selects Stage in the choice "Group" and presses "Add group master": the fader "Group master of Stage" shows at 100%.
// The fader scales the intensity of the fixtures of Stage only. Then the operator adds the group master of Front. On the UV wash the two group masters
// multiply, and the Grand Master multiplies with each group master. The colour macro is not an intensity: it stays at 5.
// CELL-GROUP-MASTER (A 138): the operator presses the free cell on column 1, row 1 of Execute, then "Group master of Stage" in the list "Control in this cell".
// The cell holds a second fader of the group master of Stage. Each of the two faders sets the same level, and the other fader shows it.
// The operator presses Record: Cue stack 1 holds the full intensities and plays them, so the output does not change. Its button goes on column 2, row 1,
// because the group master fills column 1, row 1. The show file that holds Cue stack 1 holds each change before it. A new engine opens a copy of that show file:
// Masters shows the two group masters at 50%, column 1, row 1 of Execute holds the fader of Stage at 50%, and the button of Cue stack 1 gives the scaled output
// with no move of a group master. Then the fader of Stage in Execute sets the intensity of Stage at the output again.
test("add a group master for the groups Stage and Front in Masters: each fader scales the intensity of its group only, the two group masters multiply on the UV wash that is in both groups, the Grand Master multiplies with them, and the group master of Stage in a free cell of Execute sets the same level as its fader in Masters, also after the desk opens the show file again. Give the group Front a new name, remove its group master, then remove the group Stage: the group master keeps its level, and the running cue stack keeps its light", { tag: ["@UI-BASE", "@GROUP-REMOVE", "@MASTER-REMOVE", "@PROGRAMMER-FLOW", "@GROUP-MASTER", "@SHOW-FILE-DELTA", "@REGION-FIT", "@CELL-GROUP-MASTER", "@DESK-STATUS", "@MASTERS-SEEN", "@UNDO", "@THEATRE-RIG", "@BOTH-RIGS", "@WHY-SOURCES"] }, async ({ page, engine: ENGINE, rig, show, openShow }, testInfo) => {
  const { head, dimmer, colour } = rig;
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: rig.universes, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expectOutput(ENGINE, debug, rig, { mover: 0, uv: 0, ball: 0 });

    // GROUP-MAKE: store the groups Stage and Front in the programmer.
    await storeGroup(page, STAGE, [head.name, dimmer.name]);
    await storeGroup(page, FRONT, [dimmer.name, colour.name]);

    // The programmer sets the Mover, the UV wash and the Ball to full. The Grand Master is at 100%: 255 on each dimmer channel.
    await intensityTo(page, head.name, 100);
    await intensityTo(page, dimmer.name, 100);
    await intensityTo(page, colour.name, 100);
    await expectOutput(ENGINE, debug, rig, { mover: 255, uv: 255, ball: 255 });

    // Add the group master of Stage in Masters. At 100% it does not change the output.
    await addGroupMaster(page, STAGE);
    await expect(await faderOf(page, "Grand Master")).toHaveAttribute("aria-valuenow", "100");
    await expectOutput(ENGINE, debug, rig, { mover: 255, uv: 255, ball: 255 });

    // UI-BASE: the box of the value of a fader has one width, for "100" and for "0".
    await showMasters(page);
    const master = await faderOf(page, masterOf(STAGE));
    const value = master.locator("..").locator(".k-fader-value");
    const at100 = (await boxOf(value)).width;
    await faderTo(page, masterOf(STAGE), 0);
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, { mover: 0, uv: 0, ball: 255 }));
    expect((await boxOf(value)).width, "the box of the value at 0% is as wide as at 100%").toBe(at100);
    await faderTo(page, masterOf(STAGE), 100);

    // UI-BASE: a fader gets shorter before it leaves its view. With Arrange, Masters gets 2 rows in place of 3: the fader shows in full, its track is shorter, and the output keeps its values.
    const track = (await boxOf(master)).height;
    await arranging(page, async () => {
      await page.getByRole("button", { name: "Arrange: Masters", exact: true }).click();
      await page.getByRole("button", { name: "Fewer rows of Masters", exact: true }).click();
    });
    await checkLayout(page, "Masters with 2 rows");
    expect((await boxOf(master)).height, "the track of the fader is shorter with 2 rows").toBeLessThan(track);
    await afterEngine(() => levels(ENGINE, rig)).toEqual(levelsOf(rig, { mover: 255, uv: 255, ball: 255 }));
    await arranging(page, () => page.getByRole("button", { name: "Reset layout", exact: true }).click());

    // MASTERS-SEEN: the bar has no button for a group master at 100%.
    await expectLow(page, []);
    const places = await barPlaces(page);

    for (const { fader, percent, output, low, why } of ONE_GROUP_MASTER) {
      await faderTo(page, fader, percent);
      await expectOutput(ENGINE, debug, rig, output, why);
      await expectLow(page, low, why);
    }

    // Stage at 0%: each layout has the button "Stage 0%", and no other control of the bar moved. A press on it in Programmer sets Stage to 100%. A second press at the same place changes nothing.
    await faderTo(page, masterOf(STAGE), 0);
    await expectOutput(ENGINE, debug, rig, { mover: 0, uv: 0, ball: 255 });
    for (const layout of LAYOUTS) {
      await showLayout(page, layout);
      await expectLow(page, ["Stage 0%"], layout);
      expect(await barPlaces(page), `no control moves in ${layout}`).toEqual(places);
    }
    await useLayout(page, "Programmer");
    // The percent warns the operator: it has the colour of the name.
    const colourOf = (text: string) => lowOf(page, "Stage 0%").getByText(text, { exact: true }).evaluate((element) => getComputedStyle(element).color);
    expect(await colourOf("0%"), "the percent has the colour of the name").toBe(await colourOf(STAGE));
    const { x, y, width, height } = await boxOf(lowOf(page, "Stage 0%"));
    await pressInPlace(lowOf(page, "Stage 0%"));
    await expectLow(page, []);
    await page.mouse.click(x + width / 2, y + height / 2);
    await settled(page);
    await expectLow(page, []);
    expect(await barPlaces(page), "no control moves after the press").toEqual(places);
    await expectOutput(ENGINE, debug, rig, { mover: 255, uv: 255, ball: 255 });
    await showMasters(page);
    await expect(await faderOf(page, masterOf(STAGE))).toHaveAttribute("aria-valuenow", "100");
    await faderTo(page, masterOf(STAGE), 50);

    // Add the group master of Front. At 100% it does not change the output. Stage stays at 50%.
    await addGroupMaster(page, FRONT);
    await expect(await faderOf(page, masterOf(STAGE))).toHaveAttribute("aria-valuenow", "50");
    await expectOutput(ENGINE, debug, rig, { mover: 128, uv: 128, ball: 255 });

    // MASTERS-SEEN: the button of a group master stays at its place when the button of the other one comes or goes.
    const stagePlace = await boxOf(lowOf(page, "Stage 50%"));
    let frontPlace: Awaited<ReturnType<typeof boxOf>> | undefined;
    for (const { fader, percent, output, low, why } of TWO_GROUP_MASTERS) {
      await faderTo(page, fader, percent);
      await expectOutput(ENGINE, debug, rig, output, why);
      await expectLow(page, low, why);
      if (low.includes("Stage 50%")) expect(await boxOf(lowOf(page, "Stage 50%")), why).toEqual(stagePlace);
      if (low.includes("Front 50%")) expect(await boxOf(lowOf(page, "Front 50%")), why).toEqual((frontPlace ??= await boxOf(lowOf(page, "Front 50%"))));
    }

    // Put the group master of Stage in the free cell on column 1, row 1 of Execute. Its fader shows 50%, as in Masters. The output does not change.
    await putGroupMaster(page, STAGE, 1, 1);
    await expect(cellOf(page, 1, 1).getByRole("slider", { name: masterOf(STAGE), exact: true })).toHaveAttribute("aria-valuenow", "50");
    await expect(await faderOf(page, masterOf(STAGE))).toHaveAttribute("aria-valuenow", "50");
    await expectOutput(ENGINE, debug, rig, { mover: 64, uv: 32, ball: 64 });

    for (const row of CELL_GROUP_MASTER) await masterTo(page, ENGINE, debug, rig, STAGE, row);

    // Record: Cue stack 1 holds the full intensities and plays them. The output does not change.
    // Its button goes on the next free cell, column 2, row 1: the group master of Stage fills column 1, row 1.
    await record(page);
    await showMasters(page);
    await expect(stackOf(page, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(cellOf(page, 2, 1).getByRole("button", { name: /^Cue stack 1\b/ })).toHaveCount(1);
    await expect(cellOf(page, 1, 1).getByRole("slider", { name: masterOf(STAGE), exact: true })).toHaveAttribute("aria-valuenow", "50");
    await expectOutput(ENGINE, debug, rig, { mover: 64, uv: 32, ball: 64 });

    // The engine saves in the background, and the show file that holds Cue stack 1 holds each change before it. The desk opens a copy of that show file in a new engine. The output is at rest.
    await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 1"')).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await expectOutput(AGAIN, debugAgain, rig, { mover: 0, uv: 0, ball: 0 });
    await expectLow(page, ["Stage 50%", "Front 50%"]);

    // The show file keeps each group master and its level: Masters shows Stage and Front at 50%. The Grand Master is at 100%.
    await faderTo(page, "Grand Master", 100);
    await showMasters(page);
    await expect(await faderOf(page, masterOf(STAGE))).toHaveAttribute("aria-valuenow", "50");
    await expect(await faderOf(page, masterOf(FRONT))).toHaveAttribute("aria-valuenow", "50");

    // The show file keeps the cell of the group master: column 1, row 1 of Execute holds the fader of Stage at 50%, and the button of Cue stack 1 is on column 2, row 1.
    await expect(cellOf(page, 1, 1).getByRole("slider", { name: masterOf(STAGE), exact: true })).toHaveAttribute("aria-valuenow", "50");
    await expect(cellOf(page, 2, 1).getByRole("button", { name: /^Cue stack 1\b/ })).toHaveCount(1);

    // The button of Cue stack 1 plays the full intensities. The two group masters scale them with no move: 128 for the Mover, 64 for the UV wash, 128 for the Ball.
    await playStack(page, 1, true);
    await expectOutput(AGAIN, debugAgain, rig, { mover: 128, uv: 64, ball: 128 });

    for (const row of CELL_GROUP_MASTER_AGAIN) await masterTo(page, AGAIN, debugAgain, rig, STAGE, row);

    // The Grand Master at 50% multiplies with them again.
    await faderTo(page, "Grand Master", 50);
    await expectOutput(AGAIN, debugAgain, rig, { mover: 64, uv: 32, ball: 64 });

    // WHY-SOURCES: Why shows each master that the channel follows, with the value before and after it: the Grand Master, then the group masters by name. The last value is the byte at the output.
    // The UV wash is in the two groups. The Mover is only in Stage. On the theatre rig its last dimmer channel is the fine byte of a pair: the masters scale the pair as 1 value.
    for (const { channel, under, groups } of [
      { channel: Object.keys(dimmer.full)[0], under: dimmer.under, groups: [FRONT, STAGE] },
      { channel: Object.keys(head.full)[1], under: head.under, groups: [STAGE] },
    ]) {
      await pressChannel(page, channel);
      const after = (level: Level) => under(level)[channel];
      const halves = ([[255, 128], [128, 64], [64, 32]] as const).map(([from, half]): [number, number] => [after(from), after(half)]);
      await expectMasters(page, ["Grand Master", ...groups.map(masterOf)].map((name, at) => ({ name, percent: 50, values: halves[at] })), async () => (await levels(AGAIN, rig)).lit[channel] ?? 0);
    }

    // MASTERS-SEEN: a show that opens with Stage at 0% shows it with no press. The Mover of Cue stack 1 stays dark. A press on "Stage 0%" gives it back.
    await faderTo(page, masterOf(STAGE), 0);
    await afterFile(copy, () => JSON.parse(readFileSync(copy, "utf8")).group_masters).toEqual([{ group: STAGE, level: 0 }, { group: FRONT, level: 128 }]);
    const dark = testInfo.outputPath("dark.bossylights");
    copyFileSync(copy, dark);
    const DARK = await openShow(dark);
    await page.goto(`/?engine=ws://${DARK}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await expectLow(page, ["Stage 0%", "Front 50%"]);
    const debugDark = await debugOf(page, to);
    await playStack(page, 1, true);
    await expectOutput(DARK, debugDark, rig, { mover: 0, uv: 0, ball: 128 });
    await lowOf(page, "Stage 0%").click();
    await expectOutput(DARK, debugDark, rig, { mover: 255, uv: 128, ball: 128 });
    await expectLow(page, ["Front 50%"]);

    // GROUP-REMOVE: the group master of Front, at 50%, goes on column 3, row 1 of Execute. Cue stack 2 plays the group Front at full, then Cue stack 1 and Cue stack 2 stop.
    await putGroupMaster(page, FRONT, 3, 1);
    await intensityTo(page, FRONT, 100);
    await record(page);
    await playStack(page, 1, false);
    await expectOutput(DARK, debugDark, rig, { mover: 0, uv: 128, ball: 128 });
    await playStack(page, 2, false);

    // The programmer holds the group Front at full while the operator gives it the name Truss: the output stays, and Truss is selected and shows its grid. The desk refuses the name Stage, which another group has.
    await intensityTo(page, FRONT, 100);
    const programmer = programmerOf(page);
    const groups = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button");
    const buttonOf = (name: string) => programmer.getByRole("button", { name, exact: true });
    const mastersOf = (group: string) => page.getByRole("slider", { name: masterOf(group), exact: true });
    // Before that, the operator types the name Floor for Front and taps Stage: Stage is selected and shows its grid, also when Front has its new name.
    await renameAndTap(programmer, "Rename group", FLOOR, buttonOf(STAGE));
    await expect(groups).toContainText([...rig.groups, STAGE, FLOOR]);
    await expect(buttonOf(STAGE)).toHaveAttribute("aria-pressed", "true");
    await expect(programmer.getByRole("grid", { name: STAGE, exact: true }), "the grid of the group that the operator tapped stays").toHaveCount(1);
    await toggle(buttonOf(FLOOR), true);
    await renameTo(programmer, "Rename group", { taken: STAGE, to: TRUSS });
    await expect(groups).toHaveCount(rig.groups.length + 2);
    await expect(groups).toContainText([...rig.groups, STAGE, TRUSS]);
    await expect(buttonOf(TRUSS)).toHaveAttribute("aria-pressed", "true");
    await expect(programmer.getByRole("grid", { name: TRUSS, exact: true })).toHaveCount(1);
    await expectOutput(DARK, debugDark, rig, { mover: 0, uv: 128, ball: 128 });

    // Cue stack 3 holds Truss and Stage at full, and the own value 50% of the UV wash, which is in both groups. The cue of Cue stack 2 and the value that the programmer held both have the new name.
    await intensityTo(page, STAGE, 100);
    await intensityTo(page, dimmer.name, 50);
    await record(page);
    const groupName = programmer.getByLabel("Group name", { exact: true });
    await groupName.fill(TRUSS);
    await expect(buttonOf(`Replace ${TRUSS}, in 2 cues`)).toHaveCount(1);
    await groupName.fill("");
    await expectOutput(DARK, debugDark, rig, { mover: 255, uv: 64, ball: 128 });

    // The group master keeps its level and its cell, and each place shows Truss: its fader in Masters and in Execute, and the button in the bar.
    await showMasters(page);
    await expect(mastersOf(FRONT)).toHaveCount(0);
    await expect(mastersOf(TRUSS)).toHaveCount(2);
    await expect(cellOf(page, 3, 1).getByRole("slider", { name: masterOf(TRUSS), exact: true })).toHaveAttribute("aria-valuenow", "50");
    await expectLow(page, ["Truss 50%"]);
    await masterTo(page, DARK, debugDark, rig, TRUSS, { view: "Execute", percent: 0, output: { mover: 255, uv: 0, ball: 0 }, low: ["Truss 0%"], why: "The group master of Truss scales its group." });

    // MASTER-REMOVE: remove the group master of Truss at 0%. The first press says that Truss goes back to 100%, and the output stays dark. At the second press the UV wash and the Ball get their light, and the group stays.
    const keeps = (output: Output) => () => afterEngine(() => levels(DARK, rig)).toEqual(levelsOf(rig, output));
    await showMasters(page);
    const masters = page.getByRole("region", { name: "Masters", exact: true });
    const choice = masters.getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio", { name: TRUSS, exact: true });
    await choice.click();
    await removeAtSecondPress(masters, { button: "Remove group master", what: masterOf(TRUSS), says: /Truss goes back to 100%$/, free: choice, expectKept: keeps({ mover: 255, uv: 0, ball: 0 }) });
    await expect(mastersOf(TRUSS)).toHaveCount(0);
    await expectLow(page, []);
    await expect(masters.getByRole("button", { name: "Add group master", exact: true }), "there is room for another group master").not.toHaveAttribute("aria-disabled", "true");
    await expectOutput(DARK, debugDark, rig, { mover: 255, uv: 128, ball: 255 });

    // GROUP-REMOVE: with the group master of Stage at 50%, the first press on Remove group also says that Stage goes back to 100%. A press on "Stage 50%" in the bar sets Stage to 100% and cancels the first press.
    await faderTo(page, masterOf(STAGE), 50);
    await expectOutput(DARK, debugDark, rig, { mover: 128, uv: 64, ball: 255 });
    await useLayout(page, "Programmer");
    await toggle(buttonOf(STAGE), true);
    await buttonOf("Remove group").click();
    await expect(againOf(programmer, STAGE)).toHaveText(/1 cue uses it.*Stage goes back to 100%$/);
    await keeps({ mover: 128, uv: 64, ball: 255 })();
    await lowOf(page, "Stage 50%").click();
    await expect(againOf(programmer, STAGE)).toHaveCount(0);

    // Remove Stage. The running cue keeps the Mover at full, which it got from the group, and the own value of the UV wash. The two fixtures stay selected.
    await removeAtSecondPress(programmer, { button: "Remove group", what: STAGE, says: /1 cue uses it$/, free: groupName, expectKept: keeps({ mover: 255, uv: 128, ball: 255 }) });
    await expect(groups).toHaveCount(rig.groups.length + 1);
    await expect(groups).toContainText([...rig.groups, TRUSS]);
    for (const fixture of [head.name, dimmer.name]) await expect(buttonOf(fixture)).toHaveAttribute("aria-pressed", "true");
    await expectLow(page, []);
    await expectOutput(DARK, debugDark, rig, { mover: 255, uv: 128, ball: 255 });

    // The group master of Stage and its cell went too. The cues give the same light after a new start, and in a new engine that opens the show file.
    await playStack(page, 3, false);
    await showMasters(page);
    await expect(mastersOf(STAGE)).toHaveCount(0);
    // Undo takes back the last change of the show or of a layout: here the view Masters in Show.
    await pressUndo(page);
    await expect(masters).toBeHidden();
    await expectOutput(DARK, debugDark, rig, { mover: 0, uv: 0, ball: 0 });
    await playStack(page, 3, true);
    await expectOutput(DARK, debugDark, rig, { mover: 255, uv: 128, ball: 255 });
    await afterFile(dark, () => JSON.parse(readFileSync(dark, "utf8")).groups.map(({ name }: { name: string }) => name)).toEqual([...rig.groups, TRUSS]);
    const removed = testInfo.outputPath("removed.bossylights");
    copyFileSync(dark, removed);

    // UNDO: the group Stage comes back with its group master and its cell in Execute. The group master is at 100%, so the light stays. At 50% it scales the light of Stage again.
    await pressUndo(page);
    await expectOutput(DARK, debugDark, rig, { mover: 255, uv: 128, ball: 255 });
    await useLayout(page, "Programmer");
    await expect(groups).toContainText([...rig.groups, STAGE, TRUSS]);
    await showMasters(page);
    await expect(mastersOf(STAGE), "the fader in Masters and the fader in Execute").toHaveCount(2);
    await expect(await faderOf(page, masterOf(STAGE))).toHaveAttribute("aria-valuenow", "100");
    await expectLow(page, []);
    await faderTo(page, masterOf(STAGE), 50);
    await expectOutput(DARK, debugDark, rig, { mover: 128, uv: 64, ball: 255 });

    const LAST = await openShow(removed);
    await page.goto(`/?engine=ws://${LAST}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugLast = await debugOf(page, to);
    await useLayout(page, "Programmer");
    await expect(groups).toHaveCount(rig.groups.length + 1);
    await expect(groups).toContainText([...rig.groups, TRUSS]);
    await playStack(page, 3, true);
    await showMasters(page);
    await expect(mastersOf(STAGE)).toHaveCount(0);
    await expectOutput(LAST, debugLast, rig, { mover: 255, uv: 128, ball: 255 });
    await playStack(page, 3, false);
    await playStack(page, 2, true);
    await expectOutput(LAST, debugLast, rig, { mover: 0, uv: 255, ball: 255 });

    // Truss is selected here, and another window gives it the name Floor. It stays selected, and the Intensity fader and Release still go to its fixtures.
    await useLayout(page, "Programmer");
    await toggle(buttonOf(TRUSS), true);
    expect(await send(LAST, { RenameGroup: { from: TRUSS, to: FLOOR } })).toBe("Accepted");
    await expect(groups).toContainText([...rig.groups, FLOOR]);
    await expect(buttonOf(FLOOR), "the group with the new name stays selected").toHaveAttribute("aria-pressed", "true");
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("Home");
    await expectOutput(LAST, debugLast, rig, { mover: 0, uv: 0, ball: 0 });
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput(LAST, debugLast, rig, { mover: 0, uv: 255, ball: 255 });
    await useLayout(page, "Programmer");
    await expect(programmer.getByRole("alert")).toHaveCount(0);
  } finally {
    udp.close();
  }
});
