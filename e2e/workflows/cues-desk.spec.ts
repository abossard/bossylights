import type { Locator } from "@playwright/test";
import { query, request, send } from "../api";
import { type Lit, litAt } from "../delta";
import { actionOf, drag, expectWhole, lineOf, middleOf, openDesk, showLayout, widgetOf, WINDOWS } from "../desk";
import { expect, test } from "../engine";
import { afterEngine } from "../settled";

const OUTPUT = 12;
/** Fixtures of the garage rig. */
const [MOVER, STROBE] = [1, 5];
// By hand from the show file of the garage rig: the Mover is at 1/1, its dimmers are the channels 6 and 14, and its Color macro, the channel 21, rests at 5. An intensity on a fixture with no colour gives it white, the channel 19. The dimmer of the UV wash is at 1/27.
const REST: Lit = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
const mover = (level: number): Lit => ({ ...REST, "1/6": level, "1/14": level, "1/19": 255 });
/** 50% is the level round(50 × 255 / 100) = 128, and 20% is 51. */
const [FULL, HALF, FIFTH] = [mover(255), mover(128), mover(51)];

// The widgets Cue stack, Programmer values and Palettes of the layout Programmer:
// - region "Cue stack": the list box "Cue stacks" with the open one, and the table "Cues" with a row for each cue. The selected rows have `aria-selected`, and the cue that shows has `aria-current`;
// - region "Programmer values": the list "Values" with an item for each fixture or group, and its button "Release NAME";
// - region "Palettes": the regions "Colour" and "Position", each with "Save KIND" and a button for each palette.
test("the layout Programmer: the operator records 3 cues with names and fades, plays them, corrects 1 cue, and changes their order, with no change of the layout", async ({ page, engine: ENGINE, network, clock }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const expectOutput = (lit: Lit, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit });
  await openDesk(page, ENGINE, "Programmer");
  const [stack, rig, selection, channels, values] = ["Cue stack", "Rig", "Selection", "Channels", "Programmer values"].map((name) => widgetOf(page, name)) as [ReturnType<typeof widgetOf>, ReturnType<typeof widgetOf>, ReturnType<typeof widgetOf>, ReturnType<typeof widgetOf>, ReturnType<typeof widgetOf>];
  const cues = () => stack.getByRole("listbox", { name: "Cues", exact: true }).locator("[data-cue]");
  const row = (cue: number) => cues().nth(cue - 1);
  /** A press on the picture of a cue selects and opens it. */
  const picture = (cue: number) => row(cue).locator(".c-picture");
  const names = () => cues().evaluateAll((rows) => rows.map((each) => each.querySelector("[title]")!.getAttribute("title")));
  const field = (label: string) => stack.getByRole("textbox", { name: label, exact: true });
  const card = (name: string) => selection.getByRole("option", { name, exact: true });
  /** He sets the intensity of 1 fixture in Channels. */
  const setIntensity = async (fixture: string, percent: number) => {
    await card(fixture).click();
    await channels.getByRole("slider", { name: "Intensity", exact: true }).focus();
    await page.keyboard.type(String(percent));
    await page.keyboard.press("Enter");
  };
  const name = async (cue: number, text: string) => {
    await expect(field(`Name of cue ${cue}`), "the name of the new cue is open").toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await expect(row(cue)).toContainText(text);
  };

  await expect(stack.getByRole("button", { name: "New cue stack" })).toBeVisible();
  await setIntensity("Mover", 100);
  await expectOutput(FULL, "the Mover at 100%");
  await expect(values.getByRole("listitem", { name: "Mover", exact: true })).toContainText("Intensity 100");
  // Record waits, and the page is there with the name from the values. Enter goes to the first free cell, where Enter records.
  await page.keyboard.press("Shift+S");
  const newName = widgetOf(page, "Page").getByRole("textbox", { name: "Name of the new cue", exact: true });
  await expect(newName).toBeFocused();
  await expect(newName).toHaveValue("Intensity Mover");
  await expect(widgetOf(page, "Page").getByRole("heading", { name: "Save: click a cell, or Return", exact: true })).toBeVisible();
  await expect(lineOf(page)).toContainText("Click a cell, or Return");
  await page.keyboard.press("Enter");
  await expect(widgetOf(page, "Page").getByRole("option", { name: "Free cell, column 1, row 1", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(widgetOf(page, "Page")).toHaveCount(0);
  await page.keyboard.press("Shift+S");
  await widgetOf(page, "Page").getByRole("option", { name: "Free cell, column 2, row 1", exact: true }).click();
  await expect(widgetOf(page, "Page")).toHaveCount(0);
  await expect.poll(async () => (await query(ENGINE)).buttons.map(({ cell }) => cell), "the button is on the cell").toEqual([[2, 1]]);
  await expect(stack.getByRole("combobox")).toContainText("Intensity Mover");
  await expect(field("Name of cue 1"), "the name comes from the values").toHaveValue("Intensity Mover");
  await name(1, "Intro");
  await expectOutput(FULL, "Record changes no light");
  await expect(values.getByRole("listitem")).toHaveCount(0);

  await setIntensity("Mover", 50);
  await stack.getByRole("button", { name: "Save as cue 2", exact: true }).click();
  await name(2, "Verse");
  await expect(row(2)).toHaveAttribute("aria-current", "true");
  await expectOutput(HALF, "the light of cue 2 is the light of the values");
  await setIntensity("Mover", 20);
  await expect(actionOf(page, "Save")).toContainText("Cue 2, Intensity Mover");
  await actionOf(page, "Save as new cue").click();
  await widgetOf(page, "Page").getByRole("option", { name: "Intensity Mover", exact: true }).click();
  await name(3, "End");
  await expect(row(3)).toHaveAttribute("aria-current", "true");
  await expectOutput(FIFTH, "cue 3 shows");

  // The fade of a cue, and Undo.
  await picture(2).click();
  await stack.getByRole("button", { name: "0 s", exact: true }).click();
  await field("Fade in of cue 2").fill("2");
  await page.keyboard.press("Enter");
  // Return takes the time and goes to the Fade in of the next cue. Shift Tab goes back to the time before it, not to a name.
  await expect(field("Fade in of cue 3")).toBeFocused();
  await page.keyboard.press("Space");
  await expectOutput(FULL, "Space in the field of a time is Go: cue 1 after the last one");
  await expect(field("Fade in of cue 3")).toHaveValue("0");
  await page.keyboard.press("Shift+Tab");
  await expect(field("Fade in of cue 2")).toBeFocused();
  await expect(field("Fade in of cue 2")).toHaveValue("2");
  await page.keyboard.press("Escape");
  await page.keyboard.press("z");
  await expectOutput(FIFTH, "Back: cue 3 shows again");
  await picture(2).click();
  await expect(stack.getByRole("button", { name: "2 s", exact: true })).toBeVisible();
  expect((await query(ENGINE)).cues.map(({ cue }) => ("fade_in" in cue ? cue.fade_in : undefined)), "the fades in the show").toEqual([0, 2, 0]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(stack.getByRole("button", { name: "0 s", exact: true })).toBeVisible();

  // Go goes through the cues. Stop ends the light.
  await picture(1).click();
  await page.keyboard.press("Space");
  await expectOutput(FULL, "Go after the last cue: cue 1");
  await page.keyboard.press("Space");
  await expectOutput(HALF, "Go: cue 2");
  await page.keyboard.press("z");
  await expectOutput(FULL, "Back: cue 1");

  // Go to cue starts the selected cue, and not the next one.
  await picture(3).click();
  await actionOf(page, "Go to cue").click();
  await expect(row(3)).toHaveAttribute("aria-current", "true");
  await expectOutput(FIFTH, "Go to cue 3");
  await picture(1).click();
  await page.keyboard.press("Enter");
  await expectOutput(FULL, "Go to cue 1 with the key");

  // A window that opens again selects the same cue stack, with its cues.
  await page.reload();
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
  await showLayout(page, "Programmer");
  await expect(stack.getByRole("combobox")).toContainText("Intensity Mover");
  await expect(row(1)).toHaveAttribute("aria-current", "true");

  // Next cue: after cue 1 the next one comes by itself, and cue 2 waits for Go.
  await stack.getByRole("button", { name: "Wait time after cue 1", exact: true }).click();
  await expect(stack.getByRole("button", { name: "Go after cue 1", exact: true })).toHaveAttribute("aria-pressed", "false");
  await clock.advance(1_200);
  await expect(row(2), "cue 2 comes after the wait time of cue 1").toHaveAttribute("aria-current", "true");
  await expectOutput(HALF, "cue 2 comes by itself and waits");
  await expect(stack.getByRole("button", { name: "Go after cue 2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await picture(1).click();
  await stack.getByRole("button", { name: "Go after cue 1", exact: true }).click();
  await page.keyboard.press("z");
  await expectOutput(FULL, "Back: cue 1 waits again");

  // With a wait time after each cue, the table still marks the cue that shows. Cue 3 has cue 1 after it.
  const waitTime = (cue: number) => stack.getByRole("button", { name: `Wait time after cue ${cue}`, exact: true });
  for (const cue of [3, 2, 1]) { await picture(cue).click(); await waitTime(cue).click(); }
  await picture(3).click();
  await page.keyboard.press("Enter");
  await expect(row(3), "Go to cue 3 with only wait times").toHaveAttribute("aria-current", "true");
  await expectOutput(FIFTH, "cue 3 with only wait times");
  await clock.advance(1_200);
  await expect(row(1), "cue 1 comes after the wait time of cue 3").toHaveAttribute("aria-current", "true");
  await expectOutput(FULL, "cue 1 with only wait times");
  for (const cue of [1, 2, 3]) { await picture(cue).click(); await stack.getByRole("button", { name: `Go after cue ${cue}`, exact: true }).click(); }
  await expect(row(1), "cue 1 waits for Go again").toHaveAttribute("aria-current", "true");

  // The preview of a cue is in the Rig, and the stage keeps its light. Escape shows the stage again.
  await picture(3).click();
  await expect(rig).toContainText(/Preview of Intensity Mover · (3 |Cue 3)/);
  await expectOutput(FULL, "a preview changes no light");
  await page.keyboard.press("Escape");
  await expect(rig).not.toContainText("Preview");

  // Edit cue: the values of cue 2 go into the Programmer, and Update stores them there. Undo takes them out again.
  await picture(2).click();
  await expect(page.locator("#said"), "before the press").toHaveText("Cue 3 follows · Edit cue 2: shows on stage now");
  await expect(actionOf(page, "Edit cue")).toHaveAttribute("title", "Edit cue 2: shows on stage now");
  await page.keyboard.press("e");
  await expect(values.getByRole("listitem", { name: "Mover", exact: true })).toContainText("Intensity 50");
  await expect(card("Mover")).toHaveAttribute("aria-selected", "true");
  await expect(actionOf(page, "Save")).toContainText("Cue 2, Intensity Mover");
  await expectOutput(HALF, "the stage shows the values of cue 2");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(values.getByRole("listitem")).toHaveCount(0);
  await expectOutput(HALF, "Undo takes the values out of the programmer, and the cue stack stays on cue 2");
  // Edit cue goes to the cue, so the stage shows it, also from another cue and from a stopped cue stack. Update keeps it there.
  for (const [runs, percent, stays] of [["cue 1", 20, FIFTH], ["cue 2", 100, FULL], ["stopped", 50, HALF]] as const) {
    if (runs === "stopped") {
      await page.keyboard.press("ControlOrMeta+.");
      await expectOutput(REST, "Stop all");
    }
    else {
      await picture(runs === "cue 1" ? 1 : 2).click();
      await page.keyboard.press("Enter");
    }
    await picture(2).click();
    await actionOf(page, "Edit cue").click();
    await setIntensity("Mover", percent);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(values.getByRole("listitem")).toHaveCount(0);
    await expectOutput(stays, `Update, ${runs}`);
    // Undo of Update and of Release: the values are in the Programmer again, and Update stores them in the same cue.
    for (const next of ["ControlOrMeta+Backspace", "ControlOrMeta+s"]) {
      await page.keyboard.press("ControlOrMeta+z");
      await expect(values.getByRole("listitem", { name: "Mover", exact: true })).toContainText(`Intensity ${percent}`);
      await expect(actionOf(page, "Save")).toContainText("Cue 2, Intensity Mover");
      await page.keyboard.press(next);
      await expect(values.getByRole("listitem")).toHaveCount(0);
    }
    await expectOutput(stays, `Update again, ${runs}`);
  }
  await picture(2).click();
  await page.keyboard.press("Enter");
  await expectOutput(HALF, "cue 2 has the Mover at 50%");
  await expect.poll(names).toEqual(["Intro", "Verse", "End"]);

  // Replace: cue 3 gets the UV wash, keeps its name and its place, and shows at once.
  await setIntensity("UV wash", 100);
  await picture(3).click();
  await page.keyboard.press("Shift+R");
  await expect(values.getByRole("listitem")).toHaveCount(0);
  await expect.poll(names).toEqual(["Intro", "Verse", "End"]);
  await expect(row(3)).toHaveAttribute("aria-current", "true");
  await expectOutput({ ...HALF, "1/27": 255 }, "cue 3 has the new values, and the Mover stays on from cue 2");

  // Update: a value goes into the cue that gave it.
  await setIntensity("UV wash", 50);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(values.getByRole("listitem")).toHaveCount(0);
  await expectOutput({ ...HALF, "1/27": 128 }, "Update keeps the light");

  // A drag, the keys, New cue and Remove change the cues. The order counts (tracking): after Intro, the cue End also has the Mover of Intro.
  await picture(1).scrollIntoViewIfNeeded();
  const [from, to] = [await middleOf(picture(3)), await middleOf(picture(1))];
  await drag(page, from, { x: to.x, y: to.y - 10 });
  await expect.poll(names).toEqual(["End", "Intro", "Verse"]);
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(names).toEqual(["Intro", "End", "Verse"]);
  await page.keyboard.press("n");
  await name(3, "End 2");
  await expect.poll(names).toEqual(["Intro", "End", "End 2", "Verse"]);
  await actionOf(page, "Remove cue").click();
  await expect.poll(names).toEqual(["Intro", "End", "Verse"]);
  await expectOutput({ ...FULL, "1/27": 128 }, "the cue that shows stays");

  // He removes the cue that shows, and the light goes to the next one. Undo gives the cue back, and it shows again. Redo removes it again. The buttons say what the step did.
  const steps = widgetOf(page, "Undo and Redo");
  const [undo, redo] = ["Undo", "Redo"].map((each) => steps.getByRole("button", { name: each, exact: true })) as [Locator, Locator];
  await expect(redo).toHaveAttribute("aria-disabled", "true");
  await picture(2).click();
  await actionOf(page, "Remove cue").click();
  await expect.poll(names).toEqual(["Intro", "Verse"]);
  await expectOutput(HALF, "the next cue shows");
  await expect(undo).toContainText("Remove cue End");
  await undo.click();
  await expect.poll(names).toEqual(["Intro", "End", "Verse"]);
  await expectOutput({ ...FULL, "1/27": 128 }, "Undo: the cue shows again");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(names).toEqual(["Intro", "Verse"]);
  await expectOutput(HALF, "Redo: the next cue shows");
  await page.keyboard.press("ControlOrMeta+z");
  await expectOutput({ ...FULL, "1/27": 128 }, "Undo again");
  await redo.click();
  await expect.poll(names).toEqual(["Intro", "Verse"]);
  await actionOf(page, "Stop").click();
  await expectOutput(REST, "Stop");

  // Rename with no selected cue is for the cue stack.
  await card("Mover").click();
  await stack.getByRole("combobox").click();
  await page.getByRole("option", { name: "Intensity Mover", exact: true }).last().click();
  await actionOf(page, "Rename").click();
  await expect(field("Name of the cue stack")).toBeFocused();
  await page.keyboard.type("Opening");
  await page.keyboard.press("Enter");
  await expect(stack.getByRole("combobox")).toContainText("Opening");

  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, ["Cue stack", "Programmer values"]);
  }
});

/** The 10 basic colours of the engine, in its order, with the red, green, blue and white of the Strobe. The white LED gives the part that the 3 colours share, and a channel of 8 bits has the high byte. */
const COLOURS: readonly (readonly [string, number, number, number, number])[] = [["Red", 255, 0, 0, 0], ["Orange", 255, 92, 0, 0], ["Amber", 230, 138, 0, 25], ["Warm white", 71, 43, 0, 184], ["White", 0, 0, 0, 255], ["Cyan", 0, 255, 255, 0], ["Blue", 0, 0, 255, 0], ["Green", 0, 255, 0, 0], ["Magenta", 243, 0, 189, 12], ["Violet", 115, 0, 230, 25]];

test("the layout Programmer: a show with no colours gets 10 with 1 press, Undo takes all of them away, and each one gives its light to the selected fixture", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  // The Strobe is at 1/81, with its red, green, blue and white on its first channels.
  const strobe = async () => { const { lit } = await litAt(ENGINE, OUTPUT, [1]); return ["1/81", "1/82", "1/83", "1/84"].map((channel) => lit[channel] ?? 0); };
  await openDesk(page, ENGINE, "Programmer");
  const colours = widgetOf(page, "Palettes").getByRole("region", { name: "Colour", exact: true });
  const add = colours.getByRole("button", { name: "Add 10 colours", exact: true });
  const names = COLOURS.map(([name]) => name);

  await expectWhole(page, ["Palettes"]);
  // The show changes while he holds the button down, for example while it saves. The button stays the same one, so the press does its work.
  await add.hover();
  await page.mouse.down();
  await afterEngine(() => request(ENGINE, { RenameShow: { name: "Held" } }), "the show has a new name").toBe("Accepted");
  await page.mouse.up();
  await expect(colours.locator(".c-palette")).toHaveText(names);
  await expect(add).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(colours.locator(".c-palette")).toHaveCount(0);
  await add.click();
  await expect(colours.locator(".c-palette")).toHaveText(names);

  await widgetOf(page, "Selection").getByRole("option", { name: "Strobe", exact: true }).click();
  for (const [name, ...levels] of COLOURS) {
    await colours.getByRole("button", { name, exact: true }).click();
    await expect.poll(strobe, `the Strobe is ${name}`).toEqual(levels);
    // The name that Record proposes has the name of the palette, also where a word for the colour is another one.
    if (name === "Amber") {
      await page.keyboard.press("Shift+S");
      await expect(widgetOf(page, "Page").getByRole("textbox", { name: "Name of the new cue", exact: true })).toHaveValue("Amber Strobe");
      await page.keyboard.press("Escape");
      await expect(widgetOf(page, "Page")).toHaveCount(0);
    }
  }

  // With 2 colours, the proposed name has both. The last change is first.
  await widgetOf(page, "Selection").getByRole("option", { name: "Mover", exact: true }).click();
  await colours.getByRole("button", { name: "Red", exact: true }).click();
  await expect(widgetOf(page, "Programmer values").getByRole("listitem", { name: "Mover", exact: true })).toBeVisible();
  await page.keyboard.press("Shift+S");
  await expect(widgetOf(page, "Page").getByRole("textbox", { name: "Name of the new cue", exact: true })).toHaveValue("Red Violet");
  await page.keyboard.press("Escape");
  await expect(widgetOf(page, "Page")).toHaveCount(0);

  // Fast presses: 80 and Enter on the Mover, and Red in the same moment. The Mover keeps its 80%, and a dark fixture gets 100%.
  await page.keyboard.press("ControlOrMeta+Backspace");
  // In a new window, 80 directly after the first selection goes to the Mover, before the engine says which controls it has.
  await page.reload();
  await expect(page.getByTestId("status")).toHaveAttribute("data-status", "connected");
  await showLayout(page, "Programmer");
  const [values, steps] = [widgetOf(page, "Programmer values"), widgetOf(page, "Undo and Redo")];
  await widgetOf(page, "Selection").getByRole("option", { name: "Mover", exact: true }).click();
  await page.keyboard.type("80");
  await page.keyboard.press("Enter");
  await colours.getByRole("button", { name: "Red", exact: true }).click();
  const mover80 = async () => { const { lit } = await litAt(ENGINE, OUTPUT, [1]); return ["1/6", "1/14", "1/16"].map((channel) => lit[channel] ?? 0); };
  await expect.poll(mover80, "the Mover is red at 80%").toEqual([204, 204, 255]);

  // Edit cue of a cue with values and an FX is 1 step of Undo.
  await page.locator(".f-collapsed").getByRole("button", { name: "Expand FX" }).click();
  await widgetOf(page, "FX").getByRole("button", { name: "Circle", exact: true }).click();
  await expect(values).toContainText("Circle");
  await page.keyboard.press("Shift+S");
  await expect(widgetOf(page, "Page").getByRole("textbox", { name: "Name of the new cue", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(widgetOf(page, "Cue stack").getByRole("textbox", { name: "Name of cue 1", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(values.getByRole("listitem")).toHaveCount(0);
  await page.keyboard.press("e");
  await expect(values).toContainText("Circle");
  await expect(values).toContainText("Intensity 80");
  await expect(steps.getByRole("button", { name: /^Undo/u })).toContainText("Edit cue");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(values.getByRole("listitem")).toHaveCount(0);
  await expect(values).not.toContainText("Circle");

  // Nobody typed a name, so the cue and its cue stack have the name of the contents: also after Update and after Undo.
  const cues = widgetOf(page, "Cue stack");
  const expectName = async (name: string) => {
    await expect(cues.locator("[data-cue]").getByTitle(name)).toBeVisible();
    await expect(cues.getByRole("combobox")).toContainText(name);
  };
  await expectName("Red Circle Mover");
  await cues.locator("[data-cue] .c-picture").click();
  await page.keyboard.press("e");
  await expect(values).toContainText("Circle");
  await page.locator(".f-collapsed").getByRole("button", { name: "Expand Palettes" }).click();
  await colours.getByRole("button", { name: "Blue", exact: true }).click();
  await actionOf(page, "Save").click();
  await expectName("Blue Circle Mover");
  await page.keyboard.press("ControlOrMeta+z");
  await expectName("Red Circle Mover");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expectName("Blue Circle Mover");
  await page.screenshot({ path: "harness/out/engine/t275-programmer.png" });

  // New cue does not copy a typed name: the new cue has the name of its contents, also after Update.
  const cue = (number: number) => cues.locator("[data-cue]").nth(number - 1);
  await cue(1).locator(".c-picture").click();
  await page.keyboard.press("w");
  await page.keyboard.type("Plasma break");
  await page.keyboard.press("Enter");
  await expect(cue(1).getByTitle("Plasma break")).toBeVisible();
  await page.keyboard.press("n");
  await page.keyboard.press("Enter");
  await expect(cue(2).getByTitle("Empty"), "the new cue has no values of its own (tracking)").toBeVisible();
  // Edit cue takes the empty cue too, and Update puts the new value into it.
  await page.keyboard.press("e");
  await widgetOf(page, "Selection").getByRole("option", { name: "Mover", exact: true }).click();
  await colours.getByRole("button", { name: "Red", exact: true }).click();
  await actionOf(page, "Save").click();
  await expect(cue(2).getByTitle("Red Mover")).toBeVisible();
  await expect(cue(1).getByTitle("Plasma break")).toBeVisible();
  await showLayout(page, "Show");
  await expect(widgetOf(page, "Page").getByRole("option", { name: "Blue Circle Mover", exact: true })).toBeVisible();
  await page.screenshot({ path: "harness/out/engine/t275-show.png" });
  for (const name of names) await expect(widgetOf(page, "Library").getByRole("option", { name, exact: true })).toBeAttached();
});

test("the layout Programmer: the operator stores a colour, gives it to another fixture, changes its name, and releases the values of 1 fixture", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  const lit = async () => (await litAt(ENGINE, OUTPUT, [1])).lit;
  const set = async (fixture: number, colour?: { red: number; green: number; blue: number }) => {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    if (colour) expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture } }, ...colour } })).toHaveProperty("Grabbed");
  };
  // The Mover is at 1/1 with its red on channel 16, and the Strobe is at 1/81 with its red, green and blue on its first channels.
  await set(MOVER, { red: 65535, green: 0, blue: 0 });
  await openDesk(page, ENGINE, "Programmer");
  const [palettes, selection, values] = [widgetOf(page, "Palettes"), widgetOf(page, "Selection"), widgetOf(page, "Programmer values")];
  const colours = palettes.getByRole("region", { name: "Colour", exact: true });
  const card = (name: string) => selection.getByRole("option", { name, exact: true });
  const store = colours.getByRole("button", { name: "Save Colour", exact: true });
  await expect(store, "no fixture is selected").toHaveAttribute("aria-disabled", "true");

  await card("Mover").click();
  await store.click();
  const name = colours.getByRole("textbox", { name: "Name of Colour 1", exact: true });
  await expect(name, "the name of the new palette is open").toBeFocused();
  await page.keyboard.type("Red");
  await page.keyboard.press("Enter");
  const red = colours.getByRole("button", { name: "Red", exact: true });
  await expect(red).toBeVisible();

  await set(STROBE);
  await card("Strobe").click();
  await red.click();
  await expect.poll(async () => { const now = await lit(); return [now["1/81"], now["1/82"], now["1/83"]]; }, "the Strobe is red").toEqual([255, undefined, undefined]);

  // Edit: the palette gets the colour of the Strobe, and × removes the palette.
  await colours.getByRole("button", { name: "Edit the palettes of Colour", exact: true }).click();
  expect(await send(ENGINE, { SetColour: { target: { Fixture: { fixture: STROBE } }, red: 0, green: 0, blue: 65535 } })).toHaveProperty("Grabbed");
  await expect(values.getByRole("listitem")).toHaveCount(2);
  await colours.getByRole("button", { name: "Replace Red", exact: true }).click();
  await expect.poll(async () => (await query(ENGINE)).palettes.map((palette) => ("name" in palette ? [palette.name, palette.colour] : palette))).toEqual([["Red", { red: 0, green: 0, blue: 65535 }]]);

  await values.getByRole("button", { name: "Release Strobe", exact: true }).click();
  await expect(values.getByRole("listitem")).toHaveCount(1);
  await expect.poll(async () => { const now = await lit(); return [now["1/16"], now["1/83"]]; }, "only the Mover keeps its values").toEqual([255, undefined]);
  await colours.getByRole("button", { name: "Remove Red", exact: true }).click();
  await expect(colours).toContainText("None · Set values, then Store");
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, ["Palettes", "Programmer values"]);
  }

  // Beam: the values of the beam in the Programmer become 1 palette with the name and the picture of the gobo.
  const beams = palettes.getByRole("region", { name: "Beam", exact: true });
  const range = (control: string, choice: string) => widgetOf(page, "Channels").getByRole("group", { name: control, exact: true }).getByRole("button", { name: choice, exact: true });
  const beam = async () => { const now = await lit(); return [now["1/10"], now["1/13"]]; };
  await card("Mover").click();
  await range("Gobo wheel", "Gobo 4 shake").click();
  await range("Prism", "Prism").click();
  await expect.poll(beam).toEqual([113, 69]);
  await expect(range("Prism", "Prism")).toHaveAttribute("data-held", "");
  await beams.getByRole("button", { name: "Save Beam", exact: true }).click();
  const both = beams.getByRole("button", { name: "Gobo 4 shake Prism", exact: true });
  await expect(both).toBeVisible();
  await range("Gobo wheel", "Open").click();
  await range("Prism", "Off").click();
  await expect.poll(beam).toEqual([3, 3]);
  await both.click();
  await expect.poll(beam, "the palette gives the shake and the prism").toEqual([113, 69]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(beam, "1 step of Undo takes both back").toEqual([3, 3]);
  await expectWhole(page, ["Palettes"]);
  await beams.getByRole("button", { name: "Edit the palettes of Beam", exact: true }).click();
  await beams.getByRole("button", { name: "Remove Gobo 4 shake Prism", exact: true }).click();
  await expect(both).toHaveCount(0);
});

const moverOf = { Fixture: { fixture: MOVER } };
/** A list that is longer than its widget, then the values for 1 more palette. */
const LONG = {
  Colour: async (engine: string) => {
    for (const at of Array.from({ length: 40 }, (_, at) => at + 1)) await send(engine, { SetColourPalette: { name: `Deep ocean with a lot of cyan and a small amount of green ${at}`, red: at * 1000, green: 0, blue: 0 } });
    await send(engine, { SetColour: { target: moverOf, red: 0, green: 65535, blue: 0 } });
  },
  Position: async (engine: string) => {
    for (const at of Array.from({ length: 40 }, (_, at) => at + 1)) {
      await send(engine, { SetProperty: { target: moverOf, value: { Position: { pan: at * 1000, tilt: 0 } } } });
      await send(engine, { SetPositionPalette: { name: `Centre of the dance floor and the front of the bar ${at}`, members: [{ Fixture: { fixture: MOVER } }] } });
    }
    await send(engine, { SetProperty: { target: moverOf, value: { Position: { pan: 30000, tilt: 30000 } } } });
  },
  Beam: async (engine: string) => {
    for (const at of Array.from({ length: 40 }, (_, at) => at + 1)) expect(await request(engine, { Change: { edits: [{ Put: { new: 1, is: { Palette: { name: `Gobo 16 shake Gobo rotation counterclockwise slow ${at}`, values: [{ Amount: { of: "Intensity", at } }] } } } }] } })).toHaveProperty("Made");
  },
} as const;
for (const kind of ["Colour", "Position", "Beam"] as const) {
  test(`Palettes: a ${kind} palette that he stores is in view and has a mark, a second Store makes no copy, and a long name keeps its number`, async ({ page, engine: ENGINE }) => {
    await LONG[kind](ENGINE);
    await openDesk(page, ENGINE, "Programmer");
    const palettes = widgetOf(page, "Palettes");
    const part = palettes.getByRole("region", { name: kind, exact: true });
    await widgetOf(page, "Selection").getByRole("option", { name: "Mover", exact: true }).click();
    if (kind === "Beam") await widgetOf(page, "Channels").getByRole("group", { name: "Gobo wheel", exact: true }).getByRole("button", { name: "Gobo 4 shake", exact: true }).click();
    const long = part.locator(".c-palette").nth(3);
    await long.scrollIntoViewIfNeeded();
    const last = () => long.evaluate((tile) => {
      const texts = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT);
      while (texts.nextNode());
      const [text, number, all] = [texts.currentNode as Text, document.createRange(), tile.getBoundingClientRect()];
      number.setStart(text, text.length - 1); number.setEnd(text, text.length);
      const own = number.getBoundingClientRect();
      return { is: number.toString(), isWhole: own.width > 0 && own.right <= all.right && own.bottom <= all.bottom };
    });
    expect(await last(), "the number of a long name is not cut").toEqual({ is: "4", isWhole: true });

    const store = part.getByRole("button", { name: `Save ${kind}`, exact: true });
    const marked = palettes.locator(".c-palette[data-stored]");
    await store.click();
    await expect(part.locator(".c-palette")).toHaveCount(41);
    if (kind !== "Beam") { await expect(part.getByRole("textbox")).toBeFocused(); await page.keyboard.type("Mine"); await page.keyboard.press("Enter"); }
    const name = kind === "Beam" ? "Gobo 4 shake" : "Mine";
    await expect(marked).toHaveText(name);
    await expect(marked).toBeInViewport({ ratio: 0.95 });
    await expect(widgetOf(page, "Undo and Redo").getByRole("button", { name: "Undo", exact: true }), "Undo names what it takes back").toContainText(`${kind === "Beam" ? "Set" : "Rename"} palette ${name}`);
    await store.click();
    await expect(page.getByRole("status").filter({ hasText: "Already saved" })).toBeVisible();
    await expect(part.locator(".c-palette")).toHaveCount(41);
    await expect(marked).toHaveText(name);
    await expect(marked).toBeInViewport({ ratio: 0.95 });
  });
}

test("the layout Programmer: Record puts the button on the open page and says where, and a cue stack that he drags from the Library or from the page onto a cue goes into that cue", async ({ page, engine: ENGINE }) => {
  await openDesk(page, ENGINE, "Show");
  expect(await send(ENGINE, "AddPage")).toBe("Accepted");
  await widgetOf(page, "Page").getByRole("tab", { name: "Page 2", exact: true }).click();
  await showLayout(page, "Programmer");
  const stack = widgetOf(page, "Cue stack");
  const row = (cue: number) => stack.locator("[data-cue]").nth(cue - 1);
  const value = async (percent: number) => {
    await widgetOf(page, "Selection").getByRole("option", { name: "Mover", exact: true }).click();
    await widgetOf(page, "Channels").getByRole("slider", { name: "Intensity", exact: true }).focus();
    await page.keyboard.type(String(percent));
    await page.keyboard.press("Enter");
  };
  const newStack = async (percent: number, cell: string) => {
    await value(percent);
    await stack.getByRole("button", { name: "Save a new cue stack" }).click();
    await expect(page.getByText(`Page 2, ${cell}`), "the message says the page and the cell").toBeVisible();
    await page.keyboard.press("Escape");
  };
  const pickStack = async (name: string) => {
    await stack.getByRole("combobox").click();
    await page.getByRole("option", { name, exact: true }).last().click();
  };

  await newStack(100, "column 1, row 1");
  await pickStack("New cue stack");
  await newStack(50, "column 2, row 1");
  for (const cue of [2, 3]) {
    await value(20);
    await stack.getByRole("button", { name: `Save as cue ${cue}`, exact: true }).click();
    await page.keyboard.press("Escape");
  }

  await row(3).locator(".c-picture").click();
  await page.getByRole("button", { name: "Expand Library" }).click();
  // From the Library onto the open cue, and from the page onto another cue.
  for (const [cue, layout, widget] of [[3, "Programmer", "Library"], [2, "Show", "Page"]] as const) {
    await showLayout(page, layout);
    await drag(page, await middleOf(widgetOf(page, widget).getByRole("option", { name: "Intensity Mover", exact: true })), await middleOf(row(cue)));
    await expect(row(cue), `from the ${widget}: cue ${cue} is open`).toHaveAttribute("aria-selected", "true");
    await expect(stack.locator(".c-cue").nth(cue - 1), "the cue under the mouse takes it").toContainText("Cue stacks");
    await expect(stack.getByRole("combobox")).toContainText("Intensity Mover 2");
  }
  // The line of the contained cue stack says what it does, as its line in Running does.
  await showLayout(page, "Programmer");
  await row(2).locator(".c-picture").click();
  const line = page.locator('.c-line[data-line^="Cue stack"]');
  await expect(line.locator("small")).toHaveText("Mover");
  for (const size of WINDOWS.slice(0, 2)) {
    await page.setViewportSize(size);
    await expect(line).toBeVisible();
    await page.screenshot({ path: `harness/out/b4/cues/contained-${size.width}.png` });
  }
  await page.setViewportSize(WINDOWS[0]!);
  await showLayout(page, "Show");
  // A press with no drag plays the button at once, and its cue stack opens at the release.
  const plays = async () => (await query(ENGINE)).state.plays.length;
  expect(await send(ENGINE, "StopAll")).toBe("Accepted");
  await expect.poll(plays).toBe(0);
  const { x, y } = await middleOf(widgetOf(page, "Page").getByRole("option", { name: "Intensity Mover", exact: true }));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect.poll(plays, "it plays while the mouse is down").toBeGreaterThan(0);
  await expect(stack.getByRole("combobox")).toContainText("Intensity Mover 2");
  await page.mouse.up();
  await expect(stack.getByRole("combobox")).not.toContainText("Intensity Mover 2");
  await expect(stack.getByRole("combobox")).toContainText("Intensity Mover");
});

test("Tracking: a value stays on in the next cue until the operator releases it, and with Cue only a change stays in its cue", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  /** The front light is the UV wash, and the head is the Mover. `uv` is the level of the UV wash, 0 to 255. */
  const expectOutput = (uv: number, head: boolean, why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit: { ...(head ? FULL : REST), ...(uv > 0 ? { "1/27": uv } : {}) } });
  await openDesk(page, ENGINE, "Programmer");
  const [stack, selection, channels, values] = ["Cue stack", "Selection", "Channels", "Programmer values"].map((name) => widgetOf(page, name)) as [Locator, Locator, Locator, Locator];
  const cue = (number: number) => stack.getByRole("listbox", { name: "Cues", exact: true }).locator("[data-cue]").nth(number - 1);
  const open = (number: number) => cue(number).locator(".c-picture").click();
  const card = (name: string) => selection.getByRole("option", { name, exact: true });
  const own = stack.locator(".c-kind:not(.c-earlier) .c-line");
  const earlier = stack.getByRole("group", { name: "From earlier cues", exact: true }).getByRole("option", { name: /From Cue/ });
  /** He sets the intensity of 1 fixture, and then selects nothing, so the cue shows all its lines. */
  const setIntensity = async (fixture: string, percent: number) => {
    await card(fixture).click();
    await channels.getByRole("slider", { name: "Intensity", exact: true }).focus();
    await page.keyboard.type(String(percent));
    await page.keyboard.press("Enter");
    await card(fixture).click({ modifiers: ["ControlOrMeta"] });
  };
  const goTo = async (number: number) => { await open(number); await actionOf(page, "Go to cue").click(); };
  /** Edit cue, the new level of the front light, and Update. */
  const correct = async (number: number, percent: number) => {
    await open(number);
    await page.keyboard.press("e");
    await expect(values.getByRole("listitem", { name: "UV wash", exact: true })).toBeVisible();
    await setIntensity("UV wash", percent);
    await page.keyboard.press("ControlOrMeta+s");
    await expect(values.getByRole("listitem")).toHaveCount(0);
  };
  const choose = (name: "Tracking" | "Cue only") => lineOf(page).getByRole("radio", { name, exact: true }).click();

  // A new cue stack has an empty cue 1: Record fills this cue, and no cue is new.
  await stack.getByRole("button", { name: "New cue stack" }).click();
  await setIntensity("UV wash", 100);
  await stack.getByRole("button", { name: "Save Cue 1", exact: true }).click();
  await page.keyboard.press("Enter");
  await expect(cue(1)).toBeVisible();
  await expect(stack.getByRole("listbox", { name: "Cues", exact: true }).locator("[data-cue]")).toHaveCount(1);
  await expectOutput(255, false, "cue 1 has the front light");
  await setIntensity("Mover", 100);
  await stack.getByRole("button", { name: "Save as cue 2", exact: true }).click();
  await page.keyboard.press("Enter");
  await expectOutput(255, true, "Cue 2 has only the head, and the front light is still on");
  await expect(own).toHaveText([/Mover/]);
  await expect(earlier).toHaveText([/UV wash · From Cue 1/]);
  await earlier.click();
  await expect(own, "a press on the line opens the cue from which it comes").toHaveText([/UV wash/]);
  await expect(lineOf(page).getByRole("radio", { name: "Tracking", exact: true })).toHaveAttribute("aria-checked", "true");
  await expect(lineOf(page)).toContainText("Cue 2 follows");

  // Update without Edit cue, while Cue 2 plays: the front light comes from Cue 1, and with Cue only the change stays in Cue 2.
  await setIntensity("UV wash", 40);
  const update = actionOf(page, "Save");
  await expect(update).toContainText("Cue 1,");
  await choose("Cue only");
  await expect(update).toContainText("Cue 2,");
  await choose("Tracking");
  await expect(update).toContainText("Cue 1,");
  await update.click();
  await expect(values.getByRole("listitem")).toHaveCount(0);
  await expectOutput(102, true, "Update put the new level into Cue 1, and Cue 2 follows");
  await open(2);
  await expect(own, "Cue 2 still has only the head").toHaveText([/Mover/]);

  await correct(1, 50);
  await goTo(2);
  await expectOutput(128, true, "Tracking: Cue 2 follows Cue 1");

  await open(1);
  await choose("Cue only");
  await expect(lineOf(page)).toContainText("Cue 2 stays as it is");
  await correct(1, 20);
  await expectOutput(51, false, "Cue 1 has the new level");
  await goTo(2);
  await expectOutput(128, true, "Cue only: Cue 2 stays as it was");
  await choose("Tracking");

  // New cue is empty and looks like the cue before it. Record says when a cue changes nothing.
  await open(2);
  await page.keyboard.press("n");
  await page.keyboard.press("Enter");
  await expect(cue(3)).toBeVisible();
  await expect(own).toHaveCount(0);
  await expect(earlier).toHaveCount(2);
  await goTo(3);
  await expectOutput(128, true, "the new cue looks like Cue 2");
  await setIntensity("Mover", 100);
  // The selected cue is empty, so Record would fill it. With no selected cue, it adds one.
  await expect(stack.getByRole("button", { name: "Save Cue 3", exact: true })).toBeVisible();
  await cue(3).locator(".c-picture").click({ modifiers: ["ControlOrMeta"] });
  await stack.getByRole("button", { name: "Save as cue 4", exact: true }).click();
  await expect(lineOf(page).getByRole("status")).toContainText("changes nothing");
  await page.keyboard.press("Enter");

  // Release on the line that Cue 3 has from Cue 2 ends the front light from Cue 3 on.
  await open(3);
  await stack.getByRole("button", { name: /^Release .*UV wash$/ }).click();
  await expect(earlier).toHaveText([/Mover · From Cue 2/]);
  await expectOutput(0, true, "Release: the front light is off in Cue 3, which shows");
  await goTo(4);
  await expectOutput(0, true, "and in the cue after it");
  await goTo(2);
  await expectOutput(128, true, "Cue 2 keeps it");

  // Cue 3 releases the head too, so it releases each intensity of the earlier cues: Preview shows it dark and not in white.
  await open(3);
  await stack.getByRole("button", { name: /^Release .*Mover$/ }).click();
  await goTo(3);
  await expectOutput(0, false, "Cue 3 is dark");
  await showLayout(page, "Show");
  await open(3);
  const preview = widgetOf(page, "Preview");
  await expect(preview).toContainText("3 Empty");
  await page.screenshot({ path: test.info().outputPath("released.png") });
  await expect(preview).not.toContainText("Shown: white");
  await showLayout(page, "Programmer");

  // Running names the fixtures of a cue from earlier cues beside a group of the cue that plays.
  expect(await send(ENGINE, { SetGroup: { name: "Back", members: [{ Fixture: { fixture: STROBE } }] } })).not.toHaveProperty("Refused");
  await open(2);
  await page.keyboard.press("e");
  await expect(values.getByRole("listitem", { name: "Mover", exact: true })).toBeVisible();
  await setIntensity("Back", 100);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(values.getByRole("listitem")).toHaveCount(0);
  await showLayout(page, "Show");
  await expect(widgetOf(page, "Running").locator(".s-run").first()).toHaveAttribute("title", /Back, Mover, UV wash/);
  await showLayout(page, "Programmer");

  // While he edits a cue, Release also takes the value out of the programmer, so Update keeps the release.
  await open(1);
  await page.keyboard.press("e");
  await own.filter({ hasText: "UV wash" }).click();
  await stack.getByRole("button", { name: /^Release .*UV wash$/ }).click();
  await expect(values.getByRole("listitem", { name: "UV wash", exact: true })).toHaveCount(0);
  await expectOutput(0, false, "no front light in Cue 1");
  await expect(own.filter({ hasText: "Release" })).toHaveCount(1);

  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await expectWhole(page, ["Cue stack", "Programmer values"]);
    await page.screenshot({ path: `harness/out/ui/t337-${size.width}.png` });
  }
});
