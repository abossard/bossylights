import { query, request, send } from "../api";
import { type Lit, litAt } from "../delta";
import type { Value } from "../../ui/src/engine-api";
import { actionOf, drag, lineOf, middleOf, openDesk, showLayout, storeLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterEngine } from "../settled";

const OUTPUT = 12;
/** The Mover and the UV wash of the garage rig. */
const [MOVER, UV] = [1, 3];
// By hand from the show file: the Mover is at 1/1, its dimmers are the channels 6 and 14, and its Color macro, the channel 21, rests at 5. A head with no position looks at its middle: the pan and the tilt of the Mover are at 1/1 and 1/3. Those of the Ball are at 1/31 and 1/33, and its tilt runs from 0 to 191. The dimmer of the UV wash is at 1/27.
const REST: Lit = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
const MOVER_DIMMERS: Lit = { ...REST, "1/6": 255, "1/14": 255 };
/** With an intensity and no colour the Mover is white: 1/19. */
const MOVER_FULL: Lit = { ...MOVER_DIMMERS, "1/19": 255 };
const UV_FULL: Lit = { ...REST, "1/27": 255 };
const MOVER_AND_UV: Lit = { ...MOVER_FULL, "1/27": 255 };
/** 50% is the level round(50 × 255 / 100) = 128. */
const UV_HALF: Lit = { ...REST, "1/27": 128 };
// Red at full on each fixture with a colour. Red of the colour wheel of the Mover is 14 to 22 at its channel 8, so 18, and its red is the channel 16. The Ball starts at 1/31: its dimmer is the channel 6, and its 10 LEDs have their red at the channels 8, 12, 16 .. 44. The red of the Strobe is at 1/81. The UV wash has no colour.
const RED: Lit = { ...MOVER_DIMMERS, "1/8": 18, "1/16": 255, "1/36": 255, ...Object.fromEntries(Array.from({ length: 10 }, (_, led) => [`1/${38 + 4 * led}`, 255])), "1/81": 255 };
/** Gobo 2 of the static gobos of the Mover is 16 to 23 at its channel 9, so 19. Only its Spot has gobos, with the dimmer at the channel 6. */
const GOBO: Lit = { ...REST, "1/6": 255, "1/9": 19 };
/** Gobo 2 of its second gobo wheel is 18 to 27 at the channel 10, so 22. */
const SECOND_GOBO: Lit = { ...REST, "1/6": 255, "1/10": 22 };
/** Blue at full on the Mover: 68 to 76 on its colour wheel, so 72, and its blue is the channel 18. */
const MOVER_BLUE: Lit = { ...MOVER_DIMMERS, "1/8": 72, "1/18": 255 };

// The layout Show of the new window:
// - region "Page": a list with an option for each button, with the name of its cue stack and its place in data-cell, which is checked while the cue stack plays, and for each free cell. In a button that is a fader there is a slider with the same name. A cue stack can have several buttons;
// - region "Library": the list "Cue stacks and controls" with an option for each one;
// - region "Running": an item for each cue stack that plays, with the slider "Intensity of NAME" and the button "Stop NAME";
// - region "Button settings": the settings of the button that he selected with a right press, and of its cue stack;
// - region "Preview": the picture "Preview of NAME" of the selected cue stack.
test("the layout Show: the operator plays, fades and stops cue stacks from the page, has one on 2 buttons that work differently, and adds, renames, moves and removes buttons, pages and cue stacks", async ({ page, engine: ENGINE, network, clock }) => {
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
  /** The button on the cell with this place, for example "4 3". */
  const buttonAt = (name: string, place: string) => button(name).and(page.locator(`[data-cell="${place}"]`));
  const row = (name: string) => library!.getByRole("option", { name, exact: true });
  /** Each button of the cue stack in the engine: its cell, and what a press on it does. */
  const buttonsOf = async (stack: number) => (await query(ENGINE)).buttons.filter((each) => each.stack === stack).map(({ cell: [column, line], press, playback }) => `${column} ${line} ${playback === "Fader" ? playback : press}`).sort();
  const setPress = async (to: string) => {
    await settings!.getByRole("combobox", { name: /^Press/ }).click();
    await settings!.getByRole("option", { name: to, exact: true }).click();
  };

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

  // Space plays the next cue of the selected cue stack 1 time: from cue 1 to cue 2, and not to cue 3. The cues track, so the Mover of cue 1 stays on in them.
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
  await expectOutput(MOVER_AND_UV, "the second Space: cue 2");
  await expect(preview!.getByRole("img", { name: /^Preview of Cue stack 1 · (2 |Cue 2$)/ }), "Preview shows the cue that plays").toBeVisible();
  await page.keyboard.press("z");
  await expectOutput(MOVER_FULL, "Back: cue 1");
  // With the press Go, each press on the button plays the next cue, and Undo gives the button its press of before.
  await setPress("Go");
  await afterEngine(() => buttonsOf(1), "the press Go on Cue stack 1").toEqual(["1 1 Go"]);
  await button("Cue stack 1").click();
  await expectOutput(MOVER_AND_UV, "a press on the button with Go: cue 2");
  await button("Cue stack 1").click();
  await expect(running!.getByRole("listitem", { name: "Cue stack 1", exact: true })).toContainText("Cue 3 of 3");
  await expectOutput(MOVER_AND_UV, "the next press on the button with Go: cue 3");
  await setPress("Hybrid");
  await page.keyboard.press("z");
  await page.keyboard.press("z");
  await expectOutput(MOVER_FULL, "Back 2 times: cue 1");

  // The line of actions also has the actions for the selected cue. With another button, or with a press on one, no cue is selected.
  const cueRow = (cue: number) => widgetOf(page, "Cue stack").getByRole("listbox", { name: "Cues", exact: true }).locator("[data-cue]").nth(cue - 1);
  await expect(actionOf(page, "Go to cue")).toHaveAttribute("aria-disabled", "true");
  await cueRow(2).locator(".c-picture").click();
  await expect(lineOf(page)).toContainText("Cue stack 1, cue 2");
  await expect(preview!.getByRole("img", { name: /^Preview of Cue stack 1 · (2 |Cue 2$)/ })).toBeVisible();
  await expect(widgetOf(page, "Rig"), "the Rig shows the stage").not.toContainText("Preview");
  await expectOutput(MOVER_FULL, "a selected cue plays nothing");
  await actionOf(page, "Go to cue").click();
  await expectOutput(MOVER_AND_UV, "Go to cue 2");
  await cueRow(1).locator(".c-picture").click();
  await page.keyboard.press("Enter");
  await expectOutput(MOVER_FULL, "Go to cue 1 with the key");
  await actionOf(page, "New cue").click();
  await page.keyboard.type("Copy");
  await page.keyboard.press("Enter");
  await expect(cueRow(2)).toContainText("Copy");
  await actionOf(page, "Move down").click();
  await expect(cueRow(3)).toContainText("Copy");
  await actionOf(page, "Go to cue").click();
  await expect(cueRow(3)).toHaveAttribute("aria-current", "true");
  await expectOutput(MOVER_AND_UV, "the new cue is empty, so after the move it has the light of cue 2");
  await actionOf(page, "Remove cue").click();
  await expect(cueRow(4)).toHaveCount(0);
  await button("Cue stack 2").click({ button: "right" });
  await expect(actionOf(page, "Go to cue")).toHaveAttribute("aria-disabled", "true");
  // An arrow also selects the next button, so the actions work on the button that Enter plays.
  await page.keyboard.press("ArrowLeft");
  await expect(button("Cue stack 1")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("x");
  await expectOutput(REST, "Stop on the line of actions");
  await button("Cue stack 2").click({ button: "right" });

  // Go and Stop on the line of actions work on the selected cue stack.
  await page.keyboard.press("Space");
  await expectOutput(UV_FULL, "Space with Cue stack 2 selected");
  const item = running!.getByRole("listitem", { name: "Cue stack 2", exact: true });
  const level = item.getByRole("slider", { name: "Intensity of Cue stack 2", exact: true });
  const from = await middleOf(level);
  await drag(page, from, { x: from.x - Math.round((await level.boundingBox())!.width / 2), y: from.y });
  await expect(level).toHaveAttribute("aria-valuenow", "50");
  await expectOutput(UV_HALF, "the level of Cue stack 2 at 50% in Running");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(level).toHaveAttribute("aria-valuenow", "100");
  await expectOutput(UV_FULL, "1 Undo takes the drag of the level back");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expectOutput(UV_HALF, "Redo of the level");
  await item.getByRole("button", { name: "Stop Cue stack 2", exact: true }).click();
  await expect(item).toHaveCount(0);
  await expectOutput(REST, "Stop in Running");

  // A drag from the Library makes a second button, and the first one stays. The setting Press is only for the selected one.
  await drag(page, await middleOf(row("Cue stack 2")), await middleOf(cell(4, 3)));
  await afterEngine(() => buttonsOf(2), "the buttons of Cue stack 2 after the drag").toEqual(["2 1 Hybrid", "4 3 Hybrid"]);
  await expect(buttonAt("Cue stack 2", "4 3")).toHaveAttribute("aria-selected", "true");
  await setPress("Flash");
  await afterEngine(() => buttonsOf(2), "Flash on the new button").toEqual(["2 1 Hybrid", "4 3 Flash"]);
  await buttonAt("Cue stack 2", "2 1").click({ button: "right" });
  await setPress("Fader");
  await afterEngine(() => buttonsOf(2), "Fader on the first button").toEqual(["2 1 Fader", "4 3 Flash"]);

  // Flash plays only while he holds the button. Over the fader it gives the full level, and then the cue stack stops.
  const fader = board!.getByRole("slider", { name: "Cue stack 2", exact: true });
  const holdFlash = async (after: Lit, why: string) => {
    const at = await middleOf(buttonAt("Cue stack 2", "4 3"));
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await expectOutput(UV_FULL, `while he holds the Flash button ${why}`);
    await page.mouse.up();
    await expectOutput(after, `after he lets the Flash button go ${why}`);
  };
  await holdFlash(REST, "with the fader at 0%");
  await fader.press("End");
  await expectOutput(UV_FULL, "the fader at 100%");
  for (let step = 0; step < 5; step += 1) await fader.press("PageDown");
  await expectOutput(UV_HALF, "the fader at 50%");
  await holdFlash(REST, "with the fader at 50%");
  await fader.press("End");
  await fader.press("Home");
  await expectOutput(REST, "the fader at 0%");

  // Enter in the Library puts it on the next free cell, and Remove takes only this button away.
  await row("Cue stack 2").press("Enter");
  await afterEngine(() => buttonsOf(2), "Enter in the Library").toEqual(["2 1 Fader", "3 1 Hybrid", "4 3 Flash"]);
  await expect(buttonAt("Cue stack 2", "3 1")).toHaveAttribute("aria-selected", "true");
  await actionOf(page, "Remove").click();
  await afterEngine(() => buttonsOf(2), "Remove on the third button").toEqual(["2 1 Fader", "4 3 Flash"]);
  await expect(row("Cue stack 2")).toBeVisible();

  // Move onto another button of the same size: both change their places, and each works there as before.
  await buttonAt("Cue stack 2", "4 3").click({ button: "right" });
  await actionOf(page, "Move").click();
  await buttonAt("Cue stack 1", "1 1").click();
  await afterEngine(async () => [await buttonsOf(1), await buttonsOf(2)], "Move onto Cue stack 1").toEqual([["4 3 Hybrid"], ["1 1 Flash", "2 1 Fader"]]);
  await buttonAt("Cue stack 1", "4 3").click();
  await expectOutput(MOVER_FULL, "a press on Cue stack 1 at its new place");
  await buttonAt("Cue stack 1", "4 3").click();
  await expectOutput(REST, "the second press on Cue stack 1 at its new place");

  // A control from the Library goes on a free cell, and Remove takes it away. The light stays.
  await drag(page, await middleOf(row("Tap tempo")), await middleOf(cell(8, 1)));
  const tap = board!.getByRole("button", { name: "Tap", exact: true });
  await tap.click();
  await expect(tap).toContainText("1 of 4");
  await clock.advance(2100);
  await expect(tap, "2 s with no second tap").toContainText("BPM");
  await tap.click({ button: "right" });
  await actionOf(page, "Remove").click();
  await expect(tap).toHaveCount(0);
  await expectOutput(REST, "after the control");

  // A new cue stack on a free cell, its new name, Move to another cell, and Remove: the cue stack stays in the Library until he removes it there.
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
  await row("Front").click();
  await actionOf(page, "Remove").click();
  await expect(row("Front")).toHaveCount(0);

  // A drag with the right mouse button moves a button and plays nothing. Cue stack 1 is on 4 3, and Cue stack 2 has its Flash button on 1 1 and its fader on 2 1.
  const rightDrag = async (from: { x: number; y: number }, to: { x: number; y: number }) => { await page.mouse.move(from.x, from.y); await page.mouse.down({ button: "right" }); await page.mouse.move(to.x, to.y, { steps: 4 }); };
  await rightDrag(await middleOf(button("Cue stack 1")), await middleOf(cell(6, 5)));
  await expect(buttonAt("Cue stack 1", "6 5"), "it is there while he drags").toContainText("Moving");
  await afterEngine(() => buttonsOf(1), "nothing changes before the end of the drag").toEqual(["4 3 Hybrid"]);
  await page.mouse.up({ button: "right" });
  await afterEngine(() => buttonsOf(1), "a drag with the right mouse button").toEqual(["6 5 Hybrid"]);
  await expectOutput(REST, "the drag plays nothing");
  // A change of the size moves no other button. Wider and a drag at the corner over the fader both say which button is there.
  const sizes = async () => (await query(ENGINE)).buttons.filter(({ page: on }) => on === 1).map(({ stack, cell: at, columns, rows }) => [stack, at, columns, rows].join(" ")).sort();
  const before = await sizes();
  const blocked = page.getByText("In the way: Cue stack 2 · Move it");
  await buttonAt("Cue stack 2", "1 1").click({ button: "right" });
  await settings!.getByRole("button", { name: "Wider", exact: true }).click();
  await expect(blocked).toBeVisible();
  const corner = async () => { const box = (await buttonAt("Cue stack 2", "1 1").boundingBox())!; return { x: Math.round(box.x + box.width - 5), y: Math.round(box.y + box.height - 5) }; };
  await drag(page, await corner(), await middleOf(buttonAt("Cue stack 2", "2 1")));
  expect(await sizes(), "no button moved or changed its size").toEqual(before);
  await drag(page, await corner(), await middleOf(cell(1, 2)));
  await afterEngine(sizes, "2 rows on free cells").toEqual(["1 6,5 1 1", "2 1,1 1 2", "2 2,1 1 1"]);
  await page.keyboard.press("ControlOrMeta+z");
  await afterEngine(sizes, "Undo").toEqual(before);

  // The colour of a button: a colour palette, or the one of its light.
  expect(await send(ENGINE, { SetColourPalette: { name: "Lime", red: 32768, green: 65535, blue: 0 } })).toBe("Accepted");
  await button("Cue stack 1").click({ button: "right" });
  const colourOf = async () => { const its = (await query(ENGINE)).colours?.find(({ stack }) => stack === 1); return its?.set ? its.colour : undefined; };
  const tints = settings!.getByRole("group", { name: "Colour", exact: true });
  await tints.getByRole("button", { name: "Other", exact: true }).click();
  await tints.getByRole("button", { name: "Lime", exact: true }).click();
  await afterEngine(colourOf, "the colour Lime").toEqual({ red: 32768, green: 65535, blue: 0 });
  await tints.getByRole("button", { name: "From the cue", exact: true }).click();
  await afterEngine(colourOf, "the colour of the cue").toBeUndefined();

  // The note of a cue stack.
  const noteOf = async () => { const all = await request(ENGINE, "Things"); return typeof all === "object" && "Things" in all ? all.Things.things.flatMap(({ id, is }) => ("Stack" in is && id === 1 ? [is.Stack.note] : [])) : undefined; };
  const showNote = settings!.getByRole("radio", { name: "Note", exact: true });
  if (await showNote.isVisible()) await showNote.click();
  await settings!.getByRole("textbox", { name: "Note", exact: true }).fill("Only in the break");
  await button("Cue stack 2").first().click({ button: "right" });
  await afterEngine(noteOf, "the note").toEqual(["Only in the break"]);
  await button("Cue stack 1").click({ button: "right" });
  await expect(settings!.getByRole("textbox", { name: "Note", exact: true })).toHaveValue("Only in the break");

  // Arrange fixtures: a drag in the Rig gives a fixture its place on the stage. The UV wash goes from the floor to the truss. The light stays, and 1 Undo takes it back.
  const rig = widgetOf(page, "Rig");
  const wash = rig.getByRole("option", { name: "UV wash", exact: true });
  const washPlace = async () => (await query(ENGINE)).room?.places.find(({ fixture }) => fixture === UV);
  expect((await washPlace())?.own).toBe(false);
  await rig.getByRole("button", { name: "Arrange fixtures", exact: true }).click();
  // With no truss it goes to the back wall, and with a truss there it hangs on it.
  const [start, over] = [await middleOf(wash), await middleOf(rig.getByRole("option", { name: "Mover", exact: true }))];
  for (const on of ["Back", { Truss: 1 }] as const) {
    if (on !== "Back") {
      const height = (await query(ENGINE)).room!.size.height;
      for (const EditRoom of ["AddTruss", { PutTruss: { truss: 1, to: { Height: height - 200 } } }] as const) expect(await send(ENGINE, { EditRoom })).toBe("Accepted");
    }
    await drag(page, start, { x: start.x, y: over.y });
    await afterEngine(async () => { const now = await washPlace(); return [now?.own, now?.on]; }, "the UV wash is up").toEqual([true, on]);
    await expect.poll(async () => Math.abs((await middleOf(wash)).y - over.y), "the Rig shows it there").toBeLessThan(12);
    if (on === "Back") await page.keyboard.press("ControlOrMeta+z");
    if (on === "Back") await afterEngine(async () => (await washPlace())?.own, "Undo").toBe(false);
  }
  await expectOutput(REST, "a new place changes no light");
  await page.keyboard.press("ControlOrMeta+z");
  await afterEngine(async () => (await washPlace())?.own, "Undo").toBe(false);
  await rig.getByRole("button", { name: "Arrange fixtures", exact: true }).click();

  // The key N makes a cue stack on the next free cell of a new page. Remove page takes only its buttons.
  await board!.getByRole("button", { name: "Add page", exact: true }).click();
  await expect(board!.getByRole("textbox", { name: "Name of the page", exact: true })).toBeFocused();
  await page.keyboard.type("Drops");
  await page.keyboard.press("Enter");
  await expect(board!.getByRole("tab", { name: "Drops", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("PageUp");
  await expect(board!.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("PageDown");
  await expect(cell(1, 1)).toBeVisible();
  await page.keyboard.press("n");
  await page.keyboard.type("Drop");
  await page.keyboard.press("Enter");
  await expect(buttonAt("Drop", "1 1")).toBeVisible();

  // Move goes with him to another page, with the mouse and with the keys. A cell that is not free says why, Escape ends Move, and 1 Undo takes the button back.
  const spotsOfFirst = async () => (await query(ENGINE)).buttons.filter((each) => each.stack === 1).map(({ page: on, cell: at }) => [on, ...at].join(" "));
  const home = await spotsOfFirst();
  const first = board!.getByRole("tab").first();
  for (const keys of [false, true]) {
    const how = keys ? "with the keys" : "with the mouse";
    await first.click();
    await button("Cue stack 1").click({ button: "right" });
    if (keys) await page.keyboard.press("m");
    else await actionOf(page, "Move").click();
    if (keys) await page.keyboard.press("PageDown");
    else await board!.getByRole("tab", { name: "Drops", exact: true }).click();
    await expect(actionOf(page, "Move"), how).toHaveAttribute("aria-pressed", "true");
    if (keys) await page.keyboard.press("ArrowDown");
    if (keys) await page.keyboard.press("Enter");
    else {
      await button("Drop").click();
      await expect(page.getByRole("status").filter({ hasText: "Cell: used · Use a free cell" })).toBeVisible();
      await cell(3, 2).click();
    }
    await expect.poll(async () => (await spotsOfFirst())[0]?.startsWith("2 "), how).toBe(true);
    await expect(actionOf(page, "Move"), how).not.toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ControlOrMeta+z");
    await afterEngine(spotsOfFirst, `1 Undo ${how}`).toEqual(home);
  }
  await first.click();
  await button("Cue stack 1").click({ button: "right" });
  await page.keyboard.press("m");
  await page.keyboard.press("Escape");
  await expect(actionOf(page, "Move")).not.toHaveAttribute("aria-pressed", "true");
  await board!.getByRole("tab", { name: "Drops", exact: true }).click();
  // A click on a free cell opens the name of a new cue stack. While it is empty, an arrow goes to the next cell.
  await cell(3, 2).click();
  await page.keyboard.press("ArrowLeft");
  await expect(cell(2, 2)).toHaveAttribute("aria-selected", "true");

  await board!.getByRole("button", { name: "Edit page", exact: true }).click();
  await board!.getByRole("button", { name: "Remove page", exact: true }).click();
  await board!.getByRole("button", { name: "Done", exact: true }).click();
  await afterEngine(async () => (await query(ENGINE)).buttons.map(({ page: number }) => number), "the buttons after Remove page").toEqual([1, 1, 1]);
  await expect(row("Drop")).toBeVisible();

  // Remove in the Library asks 1 time for a cue stack that is on a page. Then it goes with all its buttons.
  await row("Cue stack 2").click();
  await actionOf(page, "Remove").click();
  await expect(actionOf(page, "Confirm")).toBeFocused();
  expect(await buttonsOf(2)).toHaveLength(2);
  await actionOf(page, "Confirm").click();
  await expect(row("Cue stack 2")).toHaveCount(0);
  await afterEngine(() => buttonsOf(2), "Remove in the Library").toEqual([]);

  // Place of the Library with the keys: Tab goes to the page while he holds the cue stack, the arrows go to a free cell, and Return puts it there.
  const held = (await buttonsOf(1)).length;
  await row("Cue stack 1").click();
  await page.keyboard.press("p");
  await expect(lineOf(page)).toContainText("Click a cell, or Return");
  for (const key of ["Tab", "Tab", "ArrowDown", "ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
  await expect(cell(2, 5)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await buttonsOf(1)).length, "Return on a cell").toBe(held + 1);
  await expect(lineOf(page)).not.toContainText("Click a cell");

  // Preview shows a movement in white only when the cue sets no intensity. A cue that sets the intensity 0 is dark there and on the stage.
  expect(await send(ENGINE, "StopAll")).toBe("Accepted");
  const record = async (name: string, values: Value[]) => {
    for (const value of values) expect(await send(ENGINE, { SetProperty: { target: { Fixture: { fixture: MOVER } }, value } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, { RecordAt: { at: null, name } })).toHaveProperty("Started");
    expect(await send(ENGINE, "StopAll")).toBe("Accepted");
  };
  const position = { Position: { pan: 20000, tilt: 20000 } };
  await record("Turn", [position]);
  await record("Dark", [{ Intensity: 0 }, position]);
  await page.keyboard.press("Escape");
  await button("Turn").click({ button: "right" });
  await expect(preview!).toContainText("Turn · Shown: white");
  await button("Dark").click({ button: "right" });
  await expect(preview!).toContainText("Dark");
  await expect(preview!).not.toContainText("Shown: white");
  await expect(button("Dark").locator(".s-no-light")).toBeVisible();
  await button("Dark").click();
  await expectOutput({ ...REST, "1/1": 78, "1/2": 32, "1/3": 78, "1/4": 32 }, "the Mover is dark, and it has the pan and tilt of the cue");

  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await showLayout(page, "Show");
    await page.screenshot({ path: `harness/out/b4/show/show-${size.width}.png` });
  }
});

test("Fill the page and the Library: the operator gets buttons for the colours, the lamps and the gobos of his fixtures, and puts a palette and a movement of a group on the page", async ({ page, engine: ENGINE, network, clock }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const lit = async () => (await litAt(ENGINE, OUTPUT, [1])).lit;
  // Each painting of a picture of the rig starts with setTransform. The time of the page moves only with the clock, so 1 time is 1 frame.
  await page.addInitScript(() => {
    const paintings = new Map<number, number>();
    const call = CanvasRenderingContext2D.prototype.setTransform as (...args: unknown[]) => void;
    CanvasRenderingContext2D.prototype.setTransform = function (...args: unknown[]) {
      if (this.canvas.ariaLabel === "Picture of the rig") paintings.set(performance.now(), (paintings.get(performance.now()) ?? 0) + 1);
      return call.apply(this, args);
    };
    Object.assign(window, { paintings });
  });
  await openDesk(page, ENGINE, "Show");
  const [board, library] = [widgetOf(page, "Page"), widgetOf(page, "Library")];
  const button = (name: string) => board.getByRole("option", { name, exact: true });
  const fill = board.getByRole("button", { name: "Fill the page", exact: true });
  const count = async () => (await query(ENGINE)).buttons.length;
  /** A press on a button, until its Fade in of at most 0.5 s is at its end. */
  const press = async (name: string) => {
    await button(name).click();
    await clock.advance(600);
  };
  /** A press plays the button, and the next one stops it. */
  const plays = async (name: string, light: Lit) => {
    await press(name);
    await afterEngine(lit, `a press on ${name}`).toEqual(light);
    await button(name).click();
    await afterEngine(lit, `the second press on ${name}`).toEqual(REST);
  };

  // An empty page offers Fill the page. 1 Undo takes all its buttons away. A group with no fixtures gets no button: it would show nothing.
  expect(await send(ENGINE, { AddToGroup: { group: "Later", fixtures: [] } })).toBe("Accepted");
  await expect(fill, "it says how many buttons it makes").toContainText(/\d+ buttons/);
  const offered = Number((await fill.textContent())?.match(/(\d+) buttons/)?.[1]);
  await fill.click();
  await expect(fill).toHaveCount(0);
  await afterEngine(count, "as many as it said").toBe(offered);
  await expect(board.getByRole("option", { name: /Later/ })).toHaveCount(0);
  await plays("Red", RED);
  await plays("UV wash", UV_FULL);
  await plays("Gobo 2", GOBO);
  // The haze machine is at 1/25: its haze is the first channel, and its fan stays.
  await plays("Haze", { ...REST, "1/25": 255 });
  for (const name of ["Rainbow", "Circle", "Line", "Wave", "Chase", "Sparkle", "Strobe"]) await expect(button(name), `the FX ${name} for all fixtures`).toHaveCount(1);
  await press("Rainbow");
  await expect(widgetOf(page, "Running").getByRole("listitem", { name: "Rainbow", exact: true }).locator(".s-run i"), "a cue stack with only an FX").toHaveText("All · Rainbow");
  await press("Rainbow");
  // Blue takes all light of Red, so Red waits under it. It comes back when Blue stops.
  const running = widgetOf(page, "Running").getByRole("listitem");
  await press("Red");
  await afterEngine(lit, "Red plays").toEqual(RED);
  await press("Blue");
  await expect(button("Red")).toContainText("Waiting");
  await expect(button("Red")).toHaveAttribute("aria-checked", "false");
  await expect(running).toHaveCount(1);
  await expect(running).toContainText("Then: Red");
  // A press on the button that waits brings it to the front, and then Blue waits.
  await press("Red");
  await afterEngine(lit, "Red is above Blue").toEqual(RED);
  await expect(button("Blue")).toContainText("Waiting");
  await expect(running).toContainText("Then: Blue");
  await press("Red");
  await expect(button("Blue")).toHaveAttribute("aria-checked", "true");
  await press("Red");
  await press("Blue");
  await expect(button("Red")).toContainText("Waiting");
  await press("Blue");
  await afterEngine(lit, "Red comes back").toEqual(RED);
  await expect(button("Red")).toHaveAttribute("aria-checked", "true");
  await press("Red");
  await expect(running).toHaveCount(0);
  // The colour chase gives each colour 2 beats, and Running and the cue table count to the next one. 1 beat is 484 ms at 124 BPM.
  await press("Colour chase");
  await expect(running).toContainText("Cue 1 of 4, next in 1 beat");
  await expect(widgetOf(page, "Cue stack").getByRole("listbox", { name: "Cues", exact: true }).locator("[data-cue]").nth(0)).toContainText(/Next in 1 beat$/);
  await clock.advance(500);
  await expect(running).toContainText("Cue 2 of 4, next in 2 beats");
  await expect(widgetOf(page, "Cue stack").getByRole("listbox", { name: "Cues", exact: true }).locator("[data-cue]").nth(1)).toContainText("Next in 2");
  // Back and Go also step a cue stack that goes on by itself.
  await actionOf(page, "Back").click();
  await expect(running).toContainText("Cue 1 of 4, next in 2 beats");
  await clock.advance(300);
  await afterEngine(lit, "Back: cue 1 of the chase").toEqual(RED);
  await actionOf(page, "Go").click();
  await expect(running).toContainText("Cue 2 of 4");
  await button("Colour chase").click();
  await expect(running).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(fill).toBeVisible();
  expect(await count()).toBe(0);

  // A page of 24 columns has room for both gobo wheels, whose gobos have the same names. A second Fill has nothing to add.
  expect(await request(ENGINE, { Change: { edits: [{ Set: { of: { kind: "Page", id: 1 }, to: { columns: 24 } } }] } })).toHaveProperty("Made");
  await fill.click();
  await plays("Gobo 2", GOBO);
  await plays("Gobo 2 2", SECOND_GOBO);
  // While a chase plays, a text changes at most 4 times each second, but never later than 50 ms after a press of his: each Go comes in the rest after the one before it.
  await press("Colour chase");
  for (const cue of [2, 3, 4, 1]) {
    await actionOf(page, "Go").click();
    await clock.advance(40);
    await expect(button("Colour chase"), `cue ${cue}, 40 ms after Go`).toContainText(`Cue ${cue} of 4`, { timeout: 2000 });
  }
  await button("Colour chase").click();
  const filled = await count();
  const again = actionOf(page, "Fill the page");
  await expect(again, "a second Fill has nothing to add, so the action is off").toBeDisabled();
  await again.click({ force: true });
  await expect(page.getByRole("status").filter({ hasText: "All these buttons: on the page" })).toBeVisible();
  expect(await count()).toBe(filled);

  // The show has no group. A movement goes from the Library to a cell of a new page, for all fixtures.
  await board.getByRole("button", { name: "Add page", exact: true }).click();
  await expect(fill).toBeVisible();
  const show = (part: string) => library.getByRole("radiogroup", { name: "Show", exact: true }).getByRole("radio", { name: part, exact: true }).click();
  const pickGroup = async (name: string) => {
    await library.getByRole("combobox", { name: /^For / }).click();
    // A group is also a thing of the Library, below the open list.
    await library.getByRole("option", { name, exact: true }).first().click();
  };
  await show("FX");
  await drag(page, await middleOf(library.getByRole("option", { name: "Circle", exact: true })), await middleOf(button("Free cell, column 1, row 1")));
  await expect(button("Circle")).toHaveAttribute("data-cell", "1 1");

  // A palette and a movement go from the Library to a cell, only for the group Front.
  expect(await send(ENGINE, { SetGroup: { name: "Front", members: [MOVER, UV].map((fixture) => ({ Fixture: { fixture } })) } })).toBe("Accepted");
  expect(await send(ENGINE, { SetColourPalette: { name: "Night", red: 0, green: 0, blue: 65535 } })).toBe("Accepted");
  await pickGroup("Front");
  for (const [part, name, column] of [["Palettes", "Night", 2], ["FX", "Circle", 3]] as const) {
    await show(part);
    await drag(page, await middleOf(library.getByRole("option", { name, exact: true })), await middleOf(button(`Free cell, column ${column}, row 1`)));
    await expect(button(`${name} Front`)).toHaveAttribute("data-cell", `${column} 1`);
  }
  await plays("Night Front", MOVER_BLUE);

  // The movement turns only the Mover: its pan is at 1/1 and 1/2, its tilt at 1/3 and 1/4. Each other channel stays.
  await button("Circle Front").click();
  await expect(button("Circle Front")).toHaveAttribute("aria-checked", "true");
  const pans = new Set<number | undefined>();
  for (let step = 0; step < 4; step += 1) {
    await clock.advance(250);
    const { "1/1": pan, "1/2": _panFine, "1/3": _tilt, "1/4": _tiltFine, ...others } = await lit();
    const { "1/1": _panOfRest, "1/3": _tiltOfRest, ...restOfOthers } = REST;
    expect(others, "the channels that do not turn the Mover").toEqual(restOfOthers);
    pans.add(pan);
  }
  expect(pans.size, "the places of the pan").toBeGreaterThan(1);
  // The Rig paints 1 time in a frame, however many messages bring light. Else the messages wait, and Running shows a new cue late.
  const paintings = await page.evaluate(() => [...(window as unknown as { paintings: Map<number, number> }).paintings.values()]);
  expect(paintings.length, "the frames in which the Rig painted").toBeGreaterThan(4);
  expect(Math.max(...paintings), "the paintings of the Rig in 1 frame").toBe(1);

  // A cue stack of a group with no fixtures says so in Running.
  expect(await send(ENGINE, { SetGroup: { name: "Movers", members: [] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetProperty: { target: { Group: { group: "Movers" } }, value: { Intensity: 65535 } } })).toBe("Accepted");
  expect(await send(ENGINE, { RecordAt: { at: [2, [4, 1]], name: "Empty" } })).not.toHaveProperty("Refused");
  // The record starts it: a press would stop it.
  await expect(button("Empty")).toHaveAttribute("aria-checked", "true");
  await expect(running.filter({ hasText: "Empty" })).toContainText("Group Movers: no fixtures");

  // In the lower half of a display, each name on the page is complete in 1 line, and the page scrolls.
  await storeLayout(ENGINE, "Booth", [{ widget: "timeline", at: [0, 0, 12, 6] }, { widget: "running", at: [12, 0, 12, 6] }, { widget: "page", at: [0, 6, 24, 10] }]);
  await page.setViewportSize({ width: 1728, height: 508 });
  await showLayout(page, "Booth");
  await board.getByRole("tab").first().click();
  await expect(button("Red")).toBeInViewport({ ratio: 1 });
  expect(await board.locator(".s-label b").evaluateAll((names) => names.filter((name) => name.scrollWidth > name.clientWidth || name.clientHeight > 20 || name.clientHeight > name.closest(".s-cell")!.clientHeight || name.clientHeight < 10).map(({ textContent }) => textContent)), "the names that are cut").toEqual([]);
  await expect(board.locator('.s-cell[data-kind="button"] > .s-picture:visible')).toHaveCount(0);
  const last = board.locator('[data-cell="1 8"]');
  await expect(last).not.toBeInViewport();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
});
