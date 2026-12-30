import { query, send } from "../api";
import { type Lit, litAt } from "../delta";
import { actionOf, drag, middleOf, openDesk, showLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterEngine } from "../settled";

const OUTPUT = 12;
/** The Mover and the UV wash of the garage rig. */
const [MOVER, UV] = [1, 3];
// By hand from the show file: the Mover is at 1/1, its dimmers are the channels 6 and 14, and its Color macro, the channel 21, rests at 5. The dimmer of the UV wash is at 1/27.
const REST: Lit = { "1/21": 5 };
const MOVER_FULL: Lit = { ...REST, "1/6": 255, "1/14": 255 };
const UV_FULL: Lit = { ...REST, "1/27": 255 };
/** 50% is the level round(50 × 255 / 100) = 128. */
const UV_HALF: Lit = { ...REST, "1/27": 128 };

// The layout Show of the new window:
// - region "Page": a list with an option for each button, which is checked while its cue stack plays, and for each free cell. A cue stack that has a fader is a slider with its name;
// - region "Library": the list "Cue stacks and controls" with an option for each one;
// - region "Running": an item for each cue stack that plays, with the slider "Level of NAME" and the button "Stop NAME";
// - region "Button settings": the settings of the cue stack that he selected with a right press;
// - region "Preview": the picture "Preview of NAME" of the selected cue stack.
test("the layout Show: the operator plays, fades and stops cue stacks from the page, puts one on another cell, sets how its button works, and adds, renames and removes one", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  // 2 cue stacks: "Cue stack 1" with the Mover at full, and "Cue stack 2" with the UV wash at full.
  for (const [at, fixture] of [MOVER, UV].entries()) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    expect(await send(ENGINE, { StopStack: { stack: at + 1 } })).toBe("Accepted");
  }
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  await expectOutput(REST, "before the first press");
  await openDesk(page, ENGINE, "Show");
  const [board, library, running, settings, preview] = ["Page", "Library", "Running", "Button settings", "Preview"].map((name) => widgetOf(page, name)) as [ReturnType<typeof widgetOf>, ...ReturnType<typeof widgetOf>[]] as ReturnType<typeof widgetOf>[];
  const button = (name: string) => board!.getByRole("option", { name, exact: true });
  const cell = (column: number, row: number) => button(`Free cell, column ${column}, row ${row}`);
  const buttonOf = async (stack: number) => (await query(ENGINE)).buttons.find((each) => each.stack === stack);

  // A press plays, and the next one stops. A right press plays nothing.
  await button("Cue stack 1").click();
  await expect(button("Cue stack 1")).toHaveAttribute("aria-checked", "true");
  await expectOutput(MOVER_FULL, "a press on Cue stack 1");
  await button("Cue stack 1").click();
  await expect(button("Cue stack 1")).toHaveAttribute("aria-checked", "false");
  await expectOutput(REST, "the second press on Cue stack 1");
  await button("Cue stack 2").click({ button: "right" });
  await expect(preview!.getByRole("img", { name: "Preview of Cue stack 2" })).toBeVisible();
  await expectOutput(REST, "a right press on Cue stack 2");

  // Space plays the next cue of the selected cue stack 1 time: from cue 1 to cue 2, and not to cue 3.
  for (const fixture of [UV, MOVER]) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, { RecordCue: { stack: 1 } })).toBe("Accepted");
  }
  expect(await send(ENGINE, { SetTiming: { stack: 1, timing: "Cue" } })).toBe("Accepted");
  await button("Cue stack 1").click({ button: "right" });
  await page.keyboard.press("Space");
  await expectOutput(MOVER_FULL, "the first Space: cue 1");
  await page.keyboard.press("Space");
  await expect(running!.getByRole("listitem", { name: "Cue stack 1", exact: true })).toContainText("Cue 2 of 3");
  await expectOutput(UV_FULL, "the second Space: cue 2");
  await page.keyboard.press("z");
  await expectOutput(MOVER_FULL, "Back: cue 1");
  await page.keyboard.press("x");
  await expectOutput(REST, "Stop on the line of actions");
  await button("Cue stack 2").click({ button: "right" });

  // Go and Stop on the line of actions work on the selected cue stack.
  await page.keyboard.press("Space");
  await expectOutput(UV_FULL, "Space with Cue stack 2 selected");
  const item = running!.getByRole("listitem", { name: "Cue stack 2", exact: true });
  const level = item.getByRole("slider", { name: "Level of Cue stack 2", exact: true });
  const from = await middleOf(level);
  await drag(page, from, { x: from.x - Math.round((await level.boundingBox())!.width / 2), y: from.y });
  await expect(level).toHaveAttribute("aria-valuenow", "50");
  await expectOutput(UV_HALF, "the level of Cue stack 2 at 50% in Running");
  await item.getByRole("button", { name: "Stop Cue stack 2", exact: true }).click();
  await expect(item).toHaveCount(0);
  await expectOutput(REST, "Stop in Running");

  // A drag from the Library puts the button on another cell, and the press there plays it.
  await drag(page, await middleOf(library!.getByRole("option", { name: "Cue stack 2", exact: true })), await middleOf(cell(4, 3)));
  await afterEngine(async () => (await buttonOf(2))?.cell, "the button of Cue stack 2 after the drag").toEqual([4, 3]);

  // With Flash, it plays only while he holds the button.
  await settings!.getByRole("combobox", { name: /^Press/ }).click();
  await settings!.getByRole("option", { name: "Flash", exact: true }).click();
  await afterEngine(async () => (await buttonOf(2))?.press, "the setting Press").toBe("Flash");
  const at = await middleOf(button("Cue stack 2"));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expectOutput(UV_FULL, "while he holds a Flash button");
  await page.mouse.up();
  await expectOutput(REST, "after he lets the Flash button go");

  // As a fader, it sets the level.
  await button("Cue stack 2").click({ button: "right" });
  await settings!.getByRole("combobox", { name: /^Press/ }).click();
  await settings!.getByRole("option", { name: "Fader", exact: true }).click();
  const fader = board!.getByRole("slider", { name: "Cue stack 2", exact: true });
  await fader.press("End");
  await expectOutput(UV_FULL, "the fader at 100%");
  await fader.press("Home");
  await expectOutput(REST, "the fader at 0%");

  // A control from the Library goes on a free cell, and Remove takes it away. The light stays.
  await drag(page, await middleOf(library!.getByRole("option", { name: "Tap tempo", exact: true })), await middleOf(cell(8, 1)));
  const tap = board!.getByRole("button", { name: "Tap", exact: true });
  await tap.click({ button: "right" });
  await actionOf(page, "Remove").click();
  await expect(tap).toHaveCount(0);
  await expectOutput(REST, "after the control");

  // A new cue stack on a free cell, its new name, Move to another cell, and Remove.
  await cell(1, 5).click();
  await page.keyboard.type("Blinder");
  await page.keyboard.press("Enter");
  await expect(button("Blinder")).toBeVisible();
  await actionOf(page, "Rename").click();
  await page.keyboard.type("Front");
  await page.keyboard.press("Enter");
  await expect(button("Front")).toBeVisible();
  await actionOf(page, "Move").click();
  await cell(2, 6).click();
  await expect(cell(1, 5)).toBeVisible();
  await actionOf(page, "Remove").click();
  await expect(button("Front")).toHaveCount(0);
  await expect(cell(2, 6)).toBeVisible();

  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await showLayout(page, "Show");
    await page.screenshot({ path: `harness/out/b4/show/show-${size.width}.png` });
  }
});
