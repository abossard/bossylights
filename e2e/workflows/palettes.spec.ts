import { type Clock, expect } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { framePeriod, query, send, sent } from "../api";
import { recordCommands, sentBy } from "../commands";
import { changes, expectShown, litOf, type Lit } from "../delta";
import { playing } from "../cue-stacks";
import { againOf, barControls, cellControlsOf, expectPinkFill, inLayout, LAYOUTS, pressUndo, programmerOf, removeAtSecondPress, renameAndTap, renameTo, setChannels, showAttribute, showFader, useLayout } from "../layout";
import { RIGS, showUniverse, test, type Rig } from "../rigs";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 12;

/** The name of the colour palette. */
const PALETTE = "Orange";
/** The name of the second colour palette. */
const SEA = "Sea";

// The comments name the fixtures and the channels of the garage rig. On the theatre rig the Strobe is the light of the rig with colour and no dimmer, the Ball its moving light that mixes a colour,
// the Mover its head, which has a colour wheel only, and the LED Matrix line 1 its light that no output of a test sends.

/**
 * The output of the colour palette test on `rig`. At rest, only the rest values: on the garage rig the colour macro of the Mover, 5 at 1/21.
 * The Strobe of the garage rig (Q58) at 1/81 to 1/87, with Red at 1/81, Green at 1/82 and Blue at 1/83, at Red 100% and Green 60%:
 * it has no dimmer channel and the programmer holds no intensity for it, so the colour goes to the output unchanged (A 19): 255 at 1/81 and 153 at 1/82.
 * The palette on the Ball at 1/31 to 1/79: the same colour on each of its 10 LEDs (M8), 255 on the red channel and 153 on the green channel, from 1/38 in steps of 4.
 * The palette on the Mover at 1/1 to 1/23: the Wash mixes the colour, 255 at 1/16 and 153 at 1/17. The colour wheel of the Spot goes to the nearest colour,
 * Orange, 36 at 1/8 (A 20). The colour macro of the Wash stays at 5 at 1/21.
 * The Strobe with its own colour, Red 100% and Green 100%: 255 at 1/81 and 1/82. The Ball and the Mover keep the colour of the palette.
 * The new colour of the palette, Blue 100%, at the Ball and the Mover: 255 on the blue channel of each LED of the Ball, from 1/40 in steps of 4,
 * and 255 at 1/18 of the Wash. The colour wheel of the Spot goes to Blue, 72 at 1/8 (A 20). The Strobe keeps its own colour, 255 at 1/81 and 1/82.
 * The colour Green 100% on the palette Orange, after the desk opens the show file again: 255 on the green channel of each LED of the Ball, from 1/39 in steps of 4,
 * and 255 at 1/17 of the Wash. The colour wheel of the Spot goes to Green, 54 at 1/8 (A 20). The Strobe keeps its own colour, 255 at 1/81 and 1/82.
 * The Strobe has the palette Sea of Cue stack 2 over Cue stack 1: Green 100% and Blue 100%, 255 at 1/82 and 1/83. Then Sea gets the new colour Blue 100%, 255 at 1/83 only.
 */
const coloursOf = ({ rest, head, colour, bare }: Rig) => {
  const STROBE: Lit = { ...rest, ...bare.mix(255, 153, 0) };
  const BALL: Lit = { ...STROBE, ...colour.mix(255, 153, 0) };
  const MOVER: Lit = { ...BALL, ...head.paint.orange };
  const own = bare.mix(255, 255, 0);
  const OWN: Lit = { ...MOVER, ...own };
  const BLUE: Lit = { ...rest, ...own, ...colour.mix(0, 0, 255), ...head.paint.blue };
  const greenWith = (strobe: Lit): Lit => ({ ...rest, ...strobe, ...colour.mix(0, 255, 0), ...head.paint.green });
  return { REST: rest, STROBE, BALL, MOVER, OWN, BLUE, GREEN: greenWith(own), GREEN_AND_SEA: greenWith(bare.mix(0, 255, 255)), GREEN_AND_NEW_SEA: greenWith(bare.mix(0, 0, 255)) };
};

/** The debug mode of the output (Q50): each channel that is not 0, and whether the output sent the universes of the rig. */
async function litAt(engine: string, universes = RIGS.garage.universes) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length === universes.count * 512, lit: litOf(first, bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(programmer: Locator, name: string, to: number) {
  await showFader(programmer.page(), name);
  const fader = programmer.getByRole("slider", { name, exact: true });
  const most = Number(await fader.getAttribute("aria-valuemax"));
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(most));
  for (let at = most - 10; at >= to; at -= 10) {
    await fader.press("PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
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

/** Execute: the button of Cue stack `n`. */
const stackOf = (page: Page, n: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: new RegExp(`^Cue stack ${n}\\b`) });

/** Execute: presses the buttons of Cue stack 1 and Cue stack 2, in this order. Both then run, or no one runs. */
async function pressBoth(page: Page, run: boolean) {
  await useLayout(page, "Show");
  for (const n of [1, 2]) await toggle(stackOf(page, n), run);
}

/** The name of a palette while the operator taps another palette. */
const DRAFT = "Draft";

/** The Used by list of the palette `name` in the programmer. It has the field "Rename palette" and the button "Remove palette". */
const usesOf = (programmer: Locator, name: string) => programmer.getByRole("region", { name: `Used by ${name}`, exact: true });

/** Programmer, with Used by on: a press on the palette button of `palette` lists the cues `cues`. */
async function expectUses(programmer: Locator, palette: Locator, name: string, cues: string[]) {
  await palette.click();
  await expect(usesOf(programmer, name).getByRole("listitem")).toHaveText(cues);
}

/**
 * PALETTE-REMOVE: the operator opens the Used by list of the palette `from`, the first one in `palettes`, types a new name and taps the palette `other`: the list of `other` shows, also when `from` has its new name.
 * Then the operator gives the first palette the name `to`. The desk refuses the name of `other`.
 * Then the operator removes it at the second press. The first press says that one cue uses it. Used by stays on, and the palette `other` stays. No press changes the output `lit`.
 * UNDO: Undo gives the palette back at its place, and its cue refers to it again. Then the operator removes it again.
 */
async function renameAndRemove(programmer: Locator, engine: string, palettes: Locator, { from, to, other, lit, universes }: { from: string; to: string; other: string; lit: Lit; universes: Rig["universes"] }) {
  const buttons = palettes.getByRole("button");
  const expectKept = async (names: string[]) => {
    await expect(buttons).toHaveCount(names.length);
    await expect(buttons).toContainText(names);
    await afterEngine(() => litAt(engine, universes)).toEqual({ first: universes.first, full: true, lit });
  };
  await showAttribute(programmer.page(), "Palettes");
  await toggle(programmer.getByRole("button", { name: "Used by", exact: true }), true);
  await expectUses(programmer, palettes.getByRole("button", { name: from, exact: true }), from, ["Cue stack 1, Cue 1"]);
  await renameAndTap(programmer, "Rename palette", DRAFT, palettes.getByRole("button", { name: other, exact: true }));
  await expectKept([DRAFT, other]);
  await expect(usesOf(programmer, other), "the list of the palette that the operator tapped stays").toHaveCount(1);
  await expectUses(programmer, palettes.getByRole("button", { name: DRAFT, exact: true }), DRAFT, ["Cue stack 1, Cue 1"]);
  await renameTo(programmer, "Rename palette", { taken: other, to });
  await expectKept([to, other]);
  await expect(usesOf(programmer, to).getByRole("listitem"), "the cue keeps the palette with the new name").toHaveText(["Cue stack 1, Cue 1"]);
  await removeAtSecondPress(programmer, { button: "Remove palette", what: to, says: /1 cue uses it$/, free: programmer.getByLabel("Palette name", { exact: true }), expectKept: () => expectKept([to, other]) });
  await expectKept([other]);
  await pressUndo(programmer.page());
  await expectKept([to, other]);
  await expectUses(programmer, palettes.getByRole("button", { name: to, exact: true }), to, ["Cue stack 1, Cue 1"]);
  await programmer.getByRole("button", { name: "Remove palette", exact: true }).click();
  await againOf(programmer, to).click();
  await expectKept([other]);
}

// PALETTE-COLOUR (Q21, M8): the operator sets a colour on the Strobe in the programmer: Red 100% and Green 60%. The operator types the name Orange
// in "Palette name" and presses "Store colour palette". The palette button Orange shows in "Colour palettes" in the programmer.
// A colour palette holds one general value (M8), so it gives the same colour to each fixture and each head that you apply it to.
// A tap on the Ball selects it, and a press on the palette button gives each of the 10 LEDs of the Ball the colour of the palette.
// A tap on the Mover starts a new selection (A 7), and the palette button gives the Mover the colour: the Wash mixes it, and the colour wheel
// of the Spot goes to the nearest colour (A 20). A fixture that is not selected does not change.
// The decision for a missing decision, which the build agent adds to DECISIONS.md:
// (A 24) The programmer has the field "Palette name" and the button "Store colour palette", as "Group name" and "Store group". The button of each
// colour palette shows in "Colour palettes" in the programmer, with the name of the palette, as a palette in the Colour window of MagicQ.
// "Store colour palette" stores the colour of the selected fixture. The programmer keeps its values, as Record of a palette in MagicQ, so the output does not change.
// PALETTE-IN-CUE (Q21, M8): the Ball and the Mover have the colour of the palette Orange, and the Strobe gets its own colour. Record stores the cue in
// Cue stack 1, and the cue refers to the palette at the Ball and the Mover (Q21). The cue holds the own colour of the Strobe (M4). The operator then stores
// a new colour, Blue 100%, on the palette Orange from the LED Matrix line 1, which is in universe 2 (A 25). The running cue stack sends the new colour
// at the Ball and the Mover at once, and the Strobe keeps its own colour. A stop and a new start of the cue stack give the new colour again.
// PALETTE-SHOW-FILE (Q21, M8): the operator stores a second colour palette, Sea, from the LED Matrix line 1, and stops Cue stack 1. The engine saves the palettes
// into the show file. A new engine opens that show file: the palette buttons Orange and Sea show in the order that the operator made them, and Cue stack 1
// sends the colour of the palette Orange. The cue still refers to the palette Orange: a new colour, Green 100%, on Orange gives the running cue stack the new colour.
test("set a colour on the Strobe in the programmer and store it as the colour palette Orange: the palette button shows. Select the Ball and press the palette button: the output sends the colour on each LED of the Ball. Select the Mover and press it: the Mover mixes the colour, and its colour wheel goes to the nearest colour. Press Record: the cue refers to the palette. Store a new colour on the palette Orange: the output of the running cue stack sends the new colour. The show file keeps the palettes and the palette that the cue refers to. Rename and remove Orange: the running cue stack keeps its colour, and the palette Sea keeps its cues", { tag: ["@PALETTE-COLOUR", "@PALETTE-IN-CUE", "@PALETTE-SHOW-FILE", "@PROGRAMMER-FLOW", "@STORE-REPLACES", "@PALETTE-REMOVE", "@UNDO", "@THEATRE-RIG", "@BOTH-RIGS"] }, async ({ page, engine: ENGINE, rig, show, openShow }, testInfo) => {
  const { bare, colour, head, unsent, universes } = rig;
  const { first } = universes;
  const { REST, STROBE, BALL, MOVER, OWN, BLUE, GREEN, GREEN_AND_SEA, GREEN_AND_NEW_SEA } = coloursOf(rig);
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debug, REST);

    // The programmer has no colour palette yet.
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    const strobe = fixtures.getByRole("button", { name: bare.name, exact: true });
    const ball = fixtures.getByRole("button", { name: colour.name, exact: true });
    const mover = fixtures.getByRole("button", { name: head.name, exact: true });
    const palettes = programmer.getByRole("group", { name: "Colour palettes", exact: true });
    await showAttribute(page, "Palettes");
    await expect(palettes.getByRole("button")).toHaveCount(0);

    // Select the Strobe and set Red 100% and Green 60%: 255 at 1/81 and 153 at 1/82.
    await toggle(strobe, true);
    await faderTo(programmer, "Red", 100);
    await faderTo(programmer, "Green", 60);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: STROBE });
    await expectLit(debug, STROBE);

    // Type the name Orange and store the colour as a colour palette. The palette button Orange shows. The desk does not refuse it.
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(PALETTE);
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(programmer.getByLabel("Palette name", { exact: true }), "a store that works clears the name").toHaveValue("");
    const orange = palettes.getByRole("button", { name: PALETTE, exact: true });
    await expect(orange).toHaveCount(1);
    await expect(orange).toContainText(PALETTE);
    await expect(palettes.getByRole("button")).toHaveCount(1);

    // The programmer keeps its values (A 24): the output does not change.
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: STROBE });
    await expectLit(debug, STROBE);

    // A tap on the Ball starts a new selection (A 7). The selection alone does not change the output.
    await useLayout(page, "Programmer");
    await toggle(ball, true);
    await expect(strobe).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: STROBE });

    // Press the palette button: each of the 10 LEDs of the Ball gets the colour of the palette, 255 on red and 153 on green. The Mover does not change.
    await orange.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: BALL });
    await expectLit(debug, BALL);

    // A tap on the Mover starts a new selection (A 7). Press the palette button: the Wash mixes the colour, and the colour wheel goes to Orange, 36 at 1/8.
    // The Ball and the Strobe keep the colour.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await orange.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: MOVER });
    await expectLit(debug, MOVER);

    // PALETTE-IN-CUE: a tap on the Strobe starts a new selection (A 7). Green 100% gives the Strobe its own colour, Red 100% and Green 100%: 255 at 1/81 and 1/82.
    await useLayout(page, "Programmer");
    await toggle(strobe, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await faderTo(programmer, "Green", 100);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: OWN });
    await expectLit(debug, OWN);

    // Press Record: the desk stores the cue in the new cue stack "Cue stack 1", and Cue stack 1 runs, so its button in Execute is pressed.
    // The programmer releases the values and clears the selection (A 17). The output does not change (M12).
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await useLayout(page, "Show");
    const stack = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
    await expect(stack).toHaveCount(1);
    await expect(stack).toHaveAttribute("aria-pressed", "true");
    await useLayout(page, "Programmer");
    for (const button of [strobe, ball, mover]) await expect(button).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: OWN });
    await expectLit(debug, OWN);

    // A tap on the LED Matrix line 1 selects it. Blue 100% gives it Red 0%, Green 0% and Blue 100% (A 15). It is in universe 2, so the output of universe 1 does not change.
    await useLayout(page, "Programmer");
    const line = fixtures.getByRole("button", { name: unsent.name, exact: true });
    await toggle(line, true);
    await faderTo(programmer, "Blue", 100);
    await showFader(programmer.page(), "Red");
    await expect(programmer.getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await expect(programmer.getByRole("slider", { name: "Green", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: OWN });
    await expectLit(debug, OWN);

    // Type the name Orange and store the new colour on the palette Orange (A 25). The desk does not refuse it, and it makes no second palette button.
    // STORE-REPLACES: the button says that it replaces Orange, and that the cue of Cue stack 1 uses it. A store that works clears the name, so the button is Store colour palette again.
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(PALETTE);
    const replace = programmer.getByRole("button", { name: `Replace ${PALETTE}, in 1 cue`, exact: true });
    await expect(replace, "the button says what it replaces and how many cues use it").toHaveCount(1);
    await replace.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(programmer.getByLabel("Palette name", { exact: true })).toHaveValue("");
    await expect(replace).toHaveCount(0);
    await expect(programmer.getByRole("button", { name: "Store colour palette", exact: true })).toHaveCount(1);
    await expect(orange).toHaveCount(1);
    await expect(palettes.getByRole("button")).toHaveCount(1);

    // The cue refers to the palette, so the running cue stack sends the new colour at the Ball and the Mover: 255 on the blue channel of each LED of the Ball,
    // 255 at 1/18 of the Wash, and the colour wheel at Blue, 72 at 1/8. The Strobe keeps the own colour of the cue. Cue stack 1 still runs.
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: BLUE });
    await expectLit(debug, BLUE);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");

    // Press the button of Cue stack 1: it stops. The programmer holds no value in universe 1, so only the colour macro of the Mover stays, 5 at 1/21.
    await toggle(stack, false);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debug, REST);

    // Press it again: the cue stack starts with the new colour of the palette.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: BLUE });
    await expectLit(debug, BLUE);

    // PALETTE-SHOW-FILE: the LED Matrix line 1 is still selected. Green 100% gives it Blue 100% and Green 100%. It is in universe 2, so the output of universe 1 does not change.
    await useLayout(page, "Programmer");
    await expect(line).toHaveAttribute("aria-pressed", "true");
    await faderTo(programmer, "Green", 100);
    await showFader(programmer.page(), "Blue");
    await expect(programmer.getByRole("slider", { name: "Blue", exact: true })).toHaveAttribute("aria-valuenow", "100");
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: BLUE });

    // Type the name Sea and store the colour as a second colour palette. The palette button Sea shows after Orange.
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(SEA);
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toContainText([PALETTE, SEA]);

    // Press the button of Cue stack 1: it stops, and only 5 at 1/21 stays.
    await useLayout(page, "Show");
    await toggle(stack, false);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debug, REST);

    // The engine saves in the background, and each save holds each change before it. When the show file holds the palette Sea, it also holds the new colour of
    // the palette Orange and the cue that refers to it. The desk opens a copy of that show file in a new engine. All cue stacks are stopped, so the output is at rest.
    await afterFile(show, () => readFileSync(show, "utf8").includes(`"${SEA}"`)).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debugAgain, REST);

    // The show file keeps the palettes: the palette buttons Orange and Sea show in "Colour palettes", in the order that the operator made them.
    await showAttribute(page, "Palettes");
    await expect(palettes.getByRole("button")).toHaveCount(2);
    await expect(palettes.getByRole("button")).toContainText([PALETTE, SEA]);

    // Press the button of Cue stack 1: the cue stack starts, and the output sends the colour of the palette Orange at the Ball and the Mover, and the own colour of the Strobe.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: BLUE });
    await expectLit(debugAgain, BLUE);

    // The show file keeps the palette that the cue refers to. Select the LED Matrix line 1 and set Green 100%: it gets Red 0%, Green 100% and Blue 0%.
    // Store this colour on the palette Orange. The desk makes no third palette button.
    // STORE-REPLACES: the programmer holds no colour yet, so the button is off and says why. The cue keeps the colour of Orange at the output.
    await useLayout(page, "Programmer");
    await toggle(line, true);
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(PALETTE);
    await expect(replace).toHaveAttribute("aria-disabled", "true");
    await expect(replace).toHaveAccessibleDescription("The programmer holds no colour");
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: BLUE });
    await faderTo(programmer, "Green", 100);
    await showFader(programmer.page(), "Red");
    await expect(programmer.getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await expect(programmer.getByRole("slider", { name: "Blue", exact: true })).toHaveAttribute("aria-valuenow", "0");
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(PALETTE);
    await replace.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toHaveCount(2);

    // The running cue stack sends the new colour at the Ball and the Mover: 255 on the green channel of each LED of the Ball, 255 at 1/17 of the Wash,
    // and the colour wheel at Green, 54 at 1/8. The Strobe keeps the own colour of the cue. The palette Sea does not change the cue.
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: GREEN });
    await expectLit(debugAgain, GREEN);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");

    // PALETTE-REMOVE: Cue stack 2 gives the Strobe the palette Sea, over Cue stack 1. Then the programmer holds Sea for the LED Matrix line 1, which is in universe 2.
    const sea = palettes.getByRole("button", { name: SEA, exact: true });
    const applySea = async (fixture: Locator) => {
      await useLayout(page, "Programmer");
      await toggle(fixture, true);
      await showAttribute(page, "Palettes");
      await sea.click();
      await expect(programmer.getByRole("alert")).toHaveCount(0);
      await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: GREEN_AND_SEA });
    };
    const record = programmer.getByRole("button", { name: "Record", exact: true });
    await applySea(strobe);
    await record.click();
    await applySea(line);

    // Rename Orange to Amber, then remove it: the Ball and the Mover keep the colour. Sea is now the first palette, and Cue stack 2 keeps it.
    // The programmer also keeps it: Record stores the LED Matrix line 1 in Cue stack 3, which refers to Sea.
    await renameAndRemove(programmer, AGAIN, palettes, { from: PALETTE, to: "Amber", other: SEA, lit: GREEN_AND_SEA, universes });
    await record.click();
    await expectUses(programmer, sea, SEA, ["Cue stack 2, Cue 1", "Cue stack 3, Cue 1"]);

    // Blue 100% on Sea changes the Strobe only: Cue stack 1 refers to no palette.
    await toggle(line, true);
    await faderTo(programmer, "Blue", 100);
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(SEA);
    await programmer.getByRole("button", { name: `Replace ${SEA}, in 2 cues`, exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: GREEN_AND_NEW_SEA });

    // The cues give the same colours after a new start, and in a new engine that opens the show file.
    await pressBoth(page, false);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: REST });
    await pressBoth(page, true);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: GREEN_AND_NEW_SEA });
    await afterFile(copy, () => JSON.parse(readFileSync(copy, "utf8")).colour_palettes).toEqual([{ name: SEA, colour: { red: 0, green: 0, blue: 65535 } }]);
    const removed = testInfo.outputPath("removed.bossylights");
    copyFileSync(copy, removed);
    const LAST = await openShow(removed);
    await page.goto(`/?engine=ws://${LAST}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugLast = await debugOf(page, to);
    await afterEngine(() => litAt(LAST, universes)).toEqual({ first, full: true, lit: REST });
    await pressBoth(page, true);
    await afterEngine(() => litAt(LAST, universes)).toEqual({ first, full: true, lit: GREEN_AND_NEW_SEA });
    await expectLit(debugLast, GREEN_AND_NEW_SEA);
  } finally {
    udp.close();
  }
});

/** The name of the position palette. */
const POSITION = "Drums";
/** The name of the second position palette. */
const BASS = "Bass";
/** The name of the colour palette in the test of the position palettes. */
const RED = "Red";

/**
 * A pan or tilt in degrees gives the 16-bit value round(d × 65535 / travel): its high byte on the coarse channel, its low byte on the fine channel (A 9).
 * The Mover has a pan of 540° and a tilt of 190°. A Beam Ball has a pan of 540° and a tilt of 360°. The fixed positions of its tilt are the bytes 0 to 191,
 * so its tilt goes out as round(value × 49151 / 65535). `rigs.ts` has the bytes of each rig.
 * The second Ball at 60° pan and 50° tilt: 7282 (28, 114) at 1/100 and 1/101, and 6826 (26, 170) at 1/102 and 1/103. The output at rest has only 5 at 1/21.
 * The Mover at 500° pan and 150° tilt: 60681 (237, 9) at 1/1 and 1/2, and 51738 (202, 26) at 1/3 and 1/4.
 * The Ball at 40° pan and 330° tilt: 4854 (18, 246) at 1/31 and 1/32, and 45055 (175, 255) at 1/33 and 1/34. These are the positions of the palette Drums.
 * The new positions of the palette Drums: the Mover at 50° pan and 30° tilt, 6068 (23, 180) and 10348 (40, 108). The Ball at 520° pan and 20° tilt, 63108 (246, 132) and 2731 (10, 171).
 * The second Ball also has the colour palette Red, of Cue stack 2: 255 on the red channel of each of its 10 LEDs, from 1/107 in steps of 4.
 */
const positionsOf = ({ rest, head, colour }: Rig) => {
  const { second } = colour;
  const REST: Lit = { ...rest, ...second.rest };
  const SECOND_OWN: Lit = { ...REST, ...second.aim };
  const MOVER_AT: Lit = { ...SECOND_OWN, ...head.aim.drums };
  const STORED: Lit = { ...MOVER_AT, ...colour.aim.drums };
  const MOVED: Lit = { ...SECOND_OWN, ...head.aim.moved, ...colour.aim.moved };
  return { REST, SECOND_OWN, MOVER_AT, STORED, MOVED, STORED_AND_RED: { ...STORED, ...second.mix(255, 0, 0) } as Lit };
};

/** Moves the fader `fader` in degrees to `to`: Home, then PageUp in steps of 10, or End, then PageDown in steps of 10, from the nearer end. Each step waits for the value that the engine holds. */
async function degreesTo(fader: Locator, to: number) {
  const most = Number(await fader.getAttribute("aria-valuemax"));
  const up = to <= most / 2;
  await fader.focus();
  await fader.press(up ? "Home" : "End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(up ? 0 : most));
  for (let at = up ? 10 : most - 10; up ? at <= to : at >= to; at += up ? 10 : -10) {
    await fader.press(up ? "PageUp" : "PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** Sets the pan and the tilt of the selected fixture in the programmer, in degrees. */
async function positionOf(programmer: Locator, pan: number, tilt: number) {
  await showFader(programmer.page(), "Pan");
  await degreesTo(programmer.getByRole("slider", { name: "Pan", exact: true }), pan);
  await degreesTo(programmer.getByRole("slider", { name: "Tilt", exact: true }), tilt);
}

// PALETTE-POSITION (Q21, M8): the operator adds a second Beam Ball at 1/100 and gives it its own position in the programmer, 60° pan and 50° tilt.
// The operator sets the Mover to 500° pan and 150° tilt, and the Ball to 40° pan and 330° tilt. With the Mover and the Ball selected, the operator types
// the name Drums in "Palette name" and presses "Store position palette". The palette button Drums shows in "Position palettes".
// A position palette holds the position of each head (M8). Release of the Mover and the Ball gives them pan and tilt 0.
// With the Mover, the Ball and the second Ball selected, a press on Drums sends the Mover and the Ball each to its own position.
// The second Ball is not in the palette, so it does not change. Record stores the cue in Cue stack 1, and the cue refers to the palette (Q21).
// The operator stores new positions of the Mover and the Ball on the palette Drums and releases them: the running cue stack sends the new positions.
// The decision for a missing decision, in DECISIONS.md:
// (A 26) The programmer has the button "Store position palette" next to "Store colour palette". It stores the pan and tilt of each selected fixture, as Record of
// a position palette in MagicQ stores each head. The button of each position palette shows in "Position palettes" in the programmer. A press on it gives each
// selected fixture that is in the palette its own position. "Store position palette" with the name of a position palette that exists stores the new positions on that palette, as (A 25).
// PALETTE-SHOW-FILE (Q21, M8): the operator stores the position of the second Ball as a second position palette, Bass, and stops Cue stack 1. The engine saves
// the palettes into the show file. A new engine opens that show file: the palette buttons Drums and Bass show in the order that the operator made them, and Cue stack 1
// sends the positions of the palette Drums. The cue still refers to the palette Drums: new positions on Drums give the running cue stack the new positions.
test("store the positions of the Mover and the Ball as the position palette Drums: the palette button shows. Release them, select them with a second Ball and press the palette button: the Mover and the Ball each go to their own position, and the second Ball does not change. Press Record: the cue refers to the palette. Store new positions on the palette Drums: the output of the running cue stack sends the new positions. The show file keeps the palettes and the palette that the cue refers to. Rename and remove Drums: the running cue stack keeps its positions, and the other palettes keep their cue", { tag: ["@PALETTE-POSITION", "@PALETTE-SHOW-FILE", "@PROGRAMMER-FLOW", "@STORE-REPLACES", "@PALETTE-REMOVE", "@UNDO", "@THEATRE-RIG", "@BOTH-RIGS"] }, async ({ page, engine: ENGINE, rig, show, openShow }, testInfo) => {
  const { colour, head, free, universes } = rig;
  const { first } = universes;
  const SECOND = colour.second;
  const { REST, SECOND_OWN, MOVER_AT, STORED, MOVED, STORED_AND_RED } = positionsOf(rig);
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: rig.rest });

    // PATCH-ADD-GRID: select the free cell 1/100 and add the second Ball from the fixture library there, in its mode with 49 channels. At rest it sends 0.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    await showUniverse(patch, free.universe);
    const cell = patch.getByRole("grid", { name: `Universe ${free.universe}` }).getByRole("gridcell", { name: `${free.universe}/${free.address}`, exact: true });
    await cell.click();
    await expect(patch.getByLabel("Address", { exact: true })).toHaveValue(String(free.address));
    await patch.getByLabel("Fixture type", { exact: true }).fill(SECOND.model);
    await patch.getByRole("option", { name: `${SECOND.maker} ${SECOND.model}` }).click();
    await patch.getByRole("radio", { name: SECOND.mode }).click();
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(cell).toHaveAttribute("data-fixture", SECOND.model);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debug, REST);

    // The programmer has no position palette yet.
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    const mover = fixtures.getByRole("button", { name: head.name, exact: true });
    const ball = fixtures.getByRole("button", { name: colour.name, exact: true });
    const second = fixtures.getByRole("button", { name: SECOND.model, exact: true });
    const palettes = programmer.getByRole("group", { name: "Position palettes", exact: true });
    await showAttribute(page, "Palettes");
    await expect(palettes.getByRole("button")).toHaveCount(0);

    // Select the second Ball and give it its own position, 60° pan and 50° tilt.
    await toggle(second, true);
    await positionOf(programmer, 60, 50);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: SECOND_OWN });
    await expectLit(debug, SECOND_OWN);

    // A tap on the Mover starts a new selection (A 7). Set it to 500° pan and 150° tilt.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 500, 150);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: MOVER_AT });
    await expectLit(debug, MOVER_AT);

    // A tap on the Ball starts a new selection. Set it to 40° pan and 330° tilt.
    await useLayout(page, "Programmer");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 40, 330);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // A tap on the Mover starts a new selection, and a tap on the Ball adds it.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await expect(second).toHaveAttribute("aria-pressed", "false");

    // Type the name Drums and store the positions as a position palette. The palette button Drums shows in "Position palettes", and no colour palette shows.
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(POSITION);
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    const drums = palettes.getByRole("button", { name: POSITION, exact: true });
    await expect(drums).toHaveCount(1);
    await expect(drums).toContainText(POSITION);
    await expect(palettes.getByRole("button")).toHaveCount(1);
    await expect(programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button")).toHaveCount(0);

    // The programmer keeps its values (A 26): the output does not change.
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // Release of the Mover and the Ball: the Fade field is 0 s, so their pan and tilt go back to 0 at once. The second Ball keeps its own position.
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: SECOND_OWN });
    await expectLit(debug, SECOND_OWN);

    // A tap on the Mover starts a new selection. Taps on the Ball and the second Ball add them. The selection alone does not change the output.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await toggle(second, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: SECOND_OWN });

    // Press the palette button: the Mover goes to 500° pan and 150° tilt, and the Ball to 40° pan and 330° tilt, each to its own position.
    // The second Ball is not in the palette (M8), so it stays at 60° pan and 50° tilt.
    await drums.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // Press Record: the desk stores the cue in the new cue stack "Cue stack 1", and Cue stack 1 runs. The programmer releases the values and clears
    // the selection (A 17). The output does not change (M12).
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await useLayout(page, "Show");
    const stack = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
    await expect(stack).toHaveCount(1);
    await expect(stack).toHaveAttribute("aria-pressed", "true");
    await useLayout(page, "Programmer");
    for (const button of [mover, ball, second]) await expect(button).toHaveAttribute("aria-pressed", "false");
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: STORED });
    await expectLit(debug, STORED);

    // Set new positions in the programmer: the Mover to 50° pan and 30° tilt, then, in a new selection, the Ball to 520° pan and 20° tilt.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await positionOf(programmer, 50, 30);
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 520, 20);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: MOVED });

    // Select the Mover and the Ball, type the name Drums and store the new positions on the palette Drums. The desk does not refuse it, and it makes no second palette button.
    // STORE-REPLACES: the button says that it replaces Drums, and that the cue of Cue stack 1 uses it. A store that works clears the name.
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(POSITION);
    const replace = programmer.getByRole("button", { name: `Replace ${POSITION}, in 1 cue`, exact: true });
    await expect(replace, "the button says what it replaces and how many cues use it").toHaveCount(1);
    await replace.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(programmer.getByLabel("Palette name", { exact: true })).toHaveValue("");
    await expect(drums).toHaveCount(1);
    await expect(palettes.getByRole("button")).toHaveCount(1);

    // Release of the Mover and the Ball: the cue refers to the palette, so the running cue stack sends the new positions. The second Ball keeps the position of the cue.
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: MOVED });
    await expectLit(debug, MOVED);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");

    // Press the button of Cue stack 1: it stops. The programmer holds no position, so pan and tilt go to 0, and only 5 at 1/21 stays.
    await toggle(stack, false);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debug, REST);

    // Press it again: the cue stack starts with the new positions of the palette, and the second Ball goes to its own position of the cue.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: MOVED });
    await expectLit(debug, MOVED);

    // PALETTE-SHOW-FILE: a tap on the second Ball starts a new selection. Set it to 60° pan and 50° tilt, the position of the cue, so the output does not change.
    await useLayout(page, "Programmer");
    await toggle(second, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 60, 50);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: MOVED });

    // Type the name Bass and store the position as a second position palette. The palette button Bass shows after Drums. Release of the second Ball does not change the output.
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(BASS);
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toContainText([POSITION, BASS]);
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: MOVED });

    // Press the button of Cue stack 1: it stops, and only 5 at 1/21 stays.
    await useLayout(page, "Show");
    await toggle(stack, false);
    await afterEngine(() => litAt(ENGINE, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debug, REST);

    // The engine saves in the background, and each save holds each change before it. When the show file holds the palette Bass, it also holds the new positions of
    // the palette Drums and the cue that refers to it. The desk opens a copy of that show file in a new engine. All cue stacks are stopped, so the output is at rest.
    await afterFile(show, () => readFileSync(show, "utf8").includes(`"${BASS}"`)).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: REST });
    await expectLit(debugAgain, REST);

    // The show file keeps the palettes: the palette buttons Drums and Bass show in "Position palettes", in the order that the operator made them.
    await showAttribute(page, "Palettes");
    await expect(palettes.getByRole("button")).toHaveCount(2);
    await expect(palettes.getByRole("button")).toContainText([POSITION, BASS]);

    // Press the button of Cue stack 1: the cue stack starts. The Mover and the Ball go to the positions of the palette Drums, and the second Ball to its own position of the cue.
    await useLayout(page, "Show");
    await toggle(stack, true);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: MOVED });
    await expectLit(debugAgain, MOVED);

    // The show file keeps the palette that the cue refers to. Set the Mover to 500° pan and 150° tilt, then, in a new selection, the Ball to 40° pan and 330° tilt.
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await positionOf(programmer, 500, 150);
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await positionOf(programmer, 40, 330);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: STORED });

    // Select the Mover and the Ball and store these positions on the palette Drums. The desk makes no third palette button.
    await toggle(mover, true);
    await expect(ball).toHaveAttribute("aria-pressed", "false");
    await toggle(ball, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(POSITION);
    await replace.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expect(palettes.getByRole("button")).toHaveCount(2);

    // Release of the Mover and the Ball: the running cue stack sends the new positions of the palette Drums. The palette Bass does not change the cue.
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: STORED });
    await expectLit(debugAgain, STORED);
    await useLayout(page, "Show");
    await expect(stack).toHaveAttribute("aria-pressed", "true");

    // PALETTE-REMOVE: Cue stack 2 gives the second Ball the position palette Bass and the colour palette Red.
    await useLayout(page, "Programmer");
    await toggle(second, true);
    await showAttribute(page, "Palettes");
    const bass = palettes.getByRole("button", { name: BASS, exact: true });
    await bass.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: STORED });
    await faderTo(programmer, "Red", 100);
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill(RED);
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    const red = programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name: RED, exact: true });
    await red.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: STORED_AND_RED });
    await programmer.getByRole("button", { name: "Record", exact: true }).click();

    // Rename Drums to Kit, then remove it: the Mover and the Ball each keep their own position. Bass is now the first position palette, and Red stays the first colour palette: Cue stack 2 keeps both.
    await renameAndRemove(programmer, AGAIN, palettes, { from: POSITION, to: "Kit", other: BASS, lit: STORED_AND_RED, universes });
    await expectUses(programmer, bass, BASS, ["Cue stack 2, Cue 1"]);
    await expectUses(programmer, red, RED, ["Cue stack 2, Cue 1"]);

    // The cues give the same positions after a new start, and in a new engine that opens the show file.
    await pressBoth(page, false);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: REST });
    await pressBoth(page, true);
    await afterEngine(() => litAt(AGAIN, universes)).toEqual({ first, full: true, lit: STORED_AND_RED });
    await afterFile(copy, () => JSON.parse(readFileSync(copy, "utf8")).position_palettes.map(({ name }: { name: string }) => name)).toEqual([BASS]);
    const removed = testInfo.outputPath("removed.bossylights");
    copyFileSync(copy, removed);
    const LAST = await openShow(removed);
    await page.goto(`/?engine=ws://${LAST}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugLast = await debugOf(page, to);
    await afterEngine(() => litAt(LAST, universes)).toEqual({ first, full: true, lit: REST });
    await pressBoth(page, true);
    await afterEngine(() => litAt(LAST, universes)).toEqual({ first, full: true, lit: STORED_AND_RED });
    await expectLit(debugLast, STORED_AND_RED);
  } finally {
    udp.close();
  }
});

// CELL-COLOUR-PALETTES (A 144): the operator puts the colour palettes of a group into a free cell of Execute. A press on a palette button of the cell applies the palette to each fixture of the group,
// each fixture in its own way, and to no other fixture, also when the programmer selects another fixture. The garage rig has the groups Front (the Mover and the Ball) and Side (the Strobe).
// The Mover mixes the colour with its Wash and sets its colour wheel to the nearest colour (A 20). Each of the 10 LEDs of the Ball has the colour (M8). The Strobe has red, green and blue channels only.
// The palettes Orange (Red 100%, Green 60%) and Blue (Blue 100%) are in the store before the cells, and Green (Green 100%) after them: a cell shows each palette of the store. A show file keeps the cells and the palettes.

const FRONT = "Front";
const SIDE = "Side";
/** The number of the FX on the group Side. */
const FX_LOOK = 21;
const NAMED = { orange: PALETTE, blue: "Blue", green: "Green" };

/** The 10 LEDs of the Ball at 1/38 to 1/77: red at 1/(38 + 4 n), green at 1/(39 + 4 n), blue at 1/(40 + 4 n). `colour` is 0 for red, 1 for green and 2 for blue. */
const leds = (colour: 0 | 1 | 2, value: number): Lit => Object.fromEntries(Array.from({ length: 10 }, (_, led): [string, number] => [`1/${38 + colour + 4 * led}`, value]));

/** The channels that a palette sets on the fixtures of Front: the colour wheel of the Mover at 1/8 (A 20), its Wash at 1/16 to 1/18, and the 10 LEDs of the Ball. */
const FRONT_ORANGE: Lit = { "1/8": 36, "1/16": 255, "1/17": 153, ...leds(0, 255), ...leds(1, 153) };
const FRONT_BLUE: Lit = { "1/8": 72, "1/18": 255, ...leds(2, 255) };
const FRONT_GREEN: Lit = { "1/8": 54, "1/17": 255, ...leds(1, 255) };
/** The channels that a palette sets on the Strobe of Side: red at 1/81, green at 1/82 and blue at 1/83. It has no dimmer channel (A 19). */
const SIDE_ORANGE: Lit = { "1/81": 255, "1/82": 153 };
const SIDE_BLUE: Lit = { "1/83": 255 };
/** Channel 1 of the UV wash, its dimmer, at the value that the programmer gives it by hand (RELEASE-NOTHING). */
const UV_CHANNEL: Lit = { "1/27": 200 };
/** The Fade of Release, in seconds. */
const FADE = 1;
/** Each channel that a palette of this test sets. A channel that the palettes of a press do not set shows 0 in the debug mode of the UI. */
const SET_BY_PALETTES = Object.keys({ ...FRONT_ORANGE, ...FRONT_BLUE, ...FRONT_GREEN, ...SIDE_ORANGE, ...SIDE_BLUE });

/** One press on a palette button in the cell of a group: the fixture that the programmer selects before it, if there is one, the palette, and the channels that the output has then, in addition to its channels at rest. */
type Press = { select?: string; group: string; palette: string; lit: Lit; why: string };

/** The presses before the desk opens the show file again. */
const BEFORE_OPEN: Press[] = [
  { select: "Strobe", group: FRONT, palette: NAMED.orange, lit: FRONT_ORANGE, why: "Orange in the cell of Front gives the Mover and the 10 LEDs of the Ball the colour. The programmer selects the Strobe, and the Strobe does not change." },
  { select: "Strobe", group: FRONT, palette: NAMED.blue, lit: FRONT_BLUE, why: "Blue in the cell of Front replaces Orange: the colour wheel goes to 72, and only the blue channels have a value." },
  { select: "Ball", group: SIDE, palette: NAMED.orange, lit: { ...FRONT_BLUE, ...SIDE_ORANGE }, why: "Orange in the cell of Side gives the Strobe the colour. The programmer selects the Ball, and the Ball keeps Blue." },
  { select: "Ball", group: SIDE, palette: NAMED.blue, lit: { ...FRONT_BLUE, ...SIDE_BLUE }, why: "Blue in the cell of Side replaces Orange at the Strobe. The Ball keeps Blue." },
  { select: "Strobe", group: FRONT, palette: NAMED.orange, lit: { ...FRONT_ORANGE, ...SIDE_BLUE }, why: "Orange in the cell of Front again gives the Mover and the Ball Orange. The Strobe, which the programmer selects, keeps Blue." },
];

/** The presses after the desk opens the show file again. The palette Green is from the store of the file. */
const AFTER_OPEN: Press[] = [
  { select: "Strobe", group: FRONT, palette: NAMED.green, lit: FRONT_GREEN, why: "After Open Green in the cell of Front gives the Mover and the Ball the colour. The Strobe, which the programmer selects, does not change." },
  { select: "Ball", group: SIDE, palette: NAMED.orange, lit: { ...FRONT_GREEN, ...SIDE_ORANGE }, why: "After Open Orange in the cell of Side gives the Strobe the colour. The programmer selects the Ball, and the Ball keeps Green." },
  { select: "Strobe", group: FRONT, palette: NAMED.blue, lit: { ...FRONT_BLUE, ...SIDE_ORANGE }, why: "After Open Blue in the cell of Front replaces Green. The Strobe keeps Orange." },
];

/** The desk of a test: the page, its engine, the engine time, the debug mode in the UI, and the channels of the output at rest. */
type Desk = { page: Page; engine: string; clock: Clock; debug: Locator; rest: Lit };

/**
 * Runs `act`, a press in the UI, and waits until the engine has run the frame of each command that the page sent in it.
 * In virtual time each command runs 1 engine frame, so the frame count of the engine shows that it took them all.
 */
async function operate(desk: Desk, act: () => Promise<void>) {
  const before = (await query(desk.engine)).state.frame;
  const commands = await sentBy(desk.page, act);
  await afterEngine(async () => (await query(desk.engine)).state.frame).toBeGreaterThanOrEqual(before + commands.length);
}

/** Checks the output in the debug mode of the engine: the channels of `lit` differ from the output at rest, each with its value, and no other channel differs. */
async function expectOutput(desk: Desk, lit: Lit, why: string) {
  await desk.clock.advance(await framePeriod(desk.engine));
  const { first, full, lit: now } = await litAt(desk.engine);
  expect({ first, full }).toEqual({ first: 1, full: true });
  expect(changes(desk.rest, now), why).toEqual(lit);
}

/** The same check in the debug mode of the UI, in the view Outputs. */
const expectShownOutput = (desk: Desk, lit: Lit) => inLayout(desk.page, "Outputs", () => expectShown(desk.debug, Object.fromEntries(SET_BY_PALETTES.map((channel) => [channel, lit[channel] ?? 0]))));

/** The cell of the grid of Execute at `column` and `row`, for example "Column 1, row 1" (A 22). */
const cellOf = (page: Page, column: number, row: number) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });

/** The colour palettes of `group` in `where`: a group of buttons with the name "Colour palettes of" and the group, one button for each colour palette (A 144). */
const palettesIn = (where: Locator, group: string) => where.getByRole("group", { name: new RegExp(`^Colour palettes of ${group}\\b`) });

/** Programmer: select the fixtures `fixtures`, store them as the group `name`, then clear the selection. No value is set, so each press adds to the selection. */
async function storeGroup(page: Page, name: string, fixtures: string[]) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), true);
  await programmer.getByLabel("Group name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  await expect(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
  for (const fixture of fixtures) await toggle(programmer.getByRole("button", { name: fixture, exact: true }), false);
}

/** Programmer: select the fixture `fixture`, if it is not selected. */
async function selectFixture(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  const button = programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await toggle(button, true);
}

/** Programmer: type `name`, store the colour of the selected fixture as a colour palette, then press Release: the output goes back to rest. */
async function storeColour(desk: Desk, name: string) {
  const { page } = desk;
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await showAttribute(page, "Palettes");
  await programmer.getByLabel("Palette name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expect(programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
  await operate(desk, async () => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click());
  await expectOutput(desk, {}, `Release gives back the colour that the palette ${name} came from: the output is at rest`);
}

/**
 * Execute: press the free cell at `column` and `row`: the cell is selected, and the list "Control in this cell" shows. Press "Colour palettes of `group`" in the list:
 * the list closes, no cell is selected, and the cell holds the colour palettes of the group (A 144).
 */
async function putPalettes(page: Page, group: string, column: number, row: number) {
  await useLayout(page, "Show");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const cell = cellOf(page, column, row);
  await cell.click();
  await expect(cell).toHaveAttribute("aria-selected", "true");
  const list = cellControlsOf(page);
  const choice = list.getByRole("button", { name: `Colour palettes of ${group}`, exact: true });
  expect(await choice.count(), `the list Control in this cell has the button "Colour palettes of ${group}"`).toBe(1);
  await choice.click();
  await expect(list).toHaveCount(0);
  await expect(execute.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
  expect(await palettesIn(cell, group).count(), `the cell at column ${column}, row ${row} holds the colour palettes of ${group}`).toBe(1);
}

/** Execute: the cell of each group shows one button for each palette of `names`, in this order. */
async function expectPalettes(page: Page, names: string[], cells: [group: string, column: number][]) {
  await useLayout(page, "Show");
  for (const [group, column] of cells) await expect(palettesIn(cellOf(page, column, 1), group).getByRole("button"), `the cell at column ${column}, row 1 shows the palettes of the store`).toHaveText(names);
}

/** One press on a palette button in a cell of Execute. The programmer selects `select` before it. With no `select` the selection stays. */
async function pressPalette(desk: Desk, { select, group, palette, lit, why }: Press) {
  if (select !== undefined) await selectFixture(desk.page, select);
  await useLayout(desk.page, "Show");
  const button = palettesIn(desk.page.getByRole("region", { name: "Execute", exact: true }), group).getByRole("button", { name: palette, exact: true });
  expect(await button.count(), `Execute has the palette button ${palette} in the cell of ${group}`).toBe(1);
  await operate(desk, () => button.click());
  await expectOutput(desk, lit, why);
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

test("put the colour palettes of a group in a free cell of Execute: a press on a palette button applies the palette to each fixture of the group at the DMX output, each fixture in its own way, and not to the fixtures that the programmer selects. The cell shows a palette that the operator stores later. The show file keeps the cells and the palettes, and after the desk opens it a press applies a palette again", { tag: ["@CELL-COLOUR-PALETTES", "@GROUP-REMOVE", "@PROGRAMMER-FLOW", "@RELEASE-NOTHING"] }, async ({ page, engine, network, clock, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  const to = device.address;
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP at 60 frames a second, in debug mode. The output is at rest: the test compares each press with it.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, to);
  await clock.advance(await framePeriod(engine));
  const rest = (await litAt(engine)).lit;
  const desk: Desk = { page, engine, clock, debug, rest };

  // GROUP-MAKE: the groups Front, with the Mover and the Ball, and Side, with the Strobe.
  await storeGroup(page, FRONT, ["Mover", "Ball"]);
  await storeGroup(page, SIDE, ["Strobe"]);

  // PALETTE-COLOUR: the Strobe is red 100% and green 60%: the operator stores Orange. Release, then blue 100%: the operator stores Blue.
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await toggle(programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Strobe", exact: true }), true);
  await faderTo(programmer, "Red", 100);
  await faderTo(programmer, "Green", 60);
  await storeColour(desk, NAMED.orange);
  await faderTo(programmer, "Blue", 100);
  await storeColour(desk, NAMED.blue);

  // The operator puts the palettes of Front on column 1, row 1 and the palettes of Side on column 2, row 1. Each cell shows Orange and Blue. The output does not change.
  const cells: [string, number][] = [[FRONT, 1], [SIDE, 2]];
  await putPalettes(page, FRONT, 1, 1);
  await putPalettes(page, SIDE, 2, 1);
  await expectPalettes(page, [NAMED.orange, NAMED.blue], cells);
  await expectOutput(desk, {}, "A palette cell sets no colour");
  const placed = (await query(engine)).controls;
  expect(placed, "the engine has one control for each cell").toHaveLength(2);

  // The operator stores a third palette after the cells: Green 100% on the Strobe, which the programmer still selects. Each cell shows it after Orange and Blue.
  await selectFixture(page, "Strobe");
  await faderTo(programmer, "Green", 100);
  await storeColour(desk, NAMED.green);
  await expectPalettes(page, [NAMED.orange, NAMED.blue, NAMED.green], cells);
  expect((await query(engine)).controls, "a new palette does not change the cells").toEqual(placed);

  // A press on a palette button of a cell applies the palette to the group of the cell, and to no other fixture, also when the programmer selects another fixture.
  for (const each of BEFORE_OPEN) await pressPalette(desk, each);
  await expectShownOutput(desk, BEFORE_OPEN.at(-1)!.lit);

  // The operator saves the show with "Save as…" while the palettes are on the fixtures. The file keeps the two cells, and it keeps no colour of the programmer.
  const saved = testInfo.outputPath("cell-palettes.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => controlsIn(saved)).toEqual(placed);
  const copy = testInfo.outputPath("cell-palettes-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const opened: Desk = { page, engine: again.engine, clock: again.clock, debug: await debugOf(page, to), rest };

  // After Open the output is at rest: the programmer holds no colour. Each cell is in its place, with the three palettes of the file, and the engine has the same controls.
  expect((await query(again.engine)).controls).toEqual(placed);
  await expectPalettes(page, [NAMED.orange, NAMED.blue, NAMED.green], cells);
  await expectOutput(opened, {}, "After Open the output is at rest: the file keeps no colour of the programmer");

  // A cell that the file kept applies its palettes again.
  for (const each of AFTER_OPEN) await pressPalette(opened, each);
  await expectShownOutput(opened, AFTER_OPEN.at(-1)!.lit);

  // Release all gives back each value of the programmer: the colours of the Mover, the Ball and the Strobe go back to rest.
  await useLayout(page, "Show");
  await operate(opened, () => page.getByRole("button", { name: "Release all", exact: true }).click());
  await expectOutput(opened, {}, "Release all returns the colours to rest");
  await expectShownOutput(opened, {});

  // RELEASE-NOTHING: Record stores Orange on Front as Cue stack 1, which plays it. No fixture is selected and the programmer holds no value, so Release is off and not filled.
  await pressPalette(opened, { select: "Strobe", group: FRONT, palette: NAMED.orange, lit: FRONT_ORANGE, why: "Orange in the cell of Front for Cue stack 1." });
  await useLayout(page, "Programmer");
  await operate(opened, () => programmer.getByRole("button", { name: "Record", exact: true }).click());
  await expectOutput(opened, FRONT_ORANGE, "Record does not change the output");
  const release = (await barControls(page)).getByRole("button", { name: "Release", exact: true });
  await expectPinkFill(release, false, "after Record");
  await expect(release).toHaveAccessibleDescription("The programmer holds no value");

  // The programmer holds channel 1 of the UV wash at 200: Release is filled. Then the operator clears the selection.
  await selectFixture(page, "UV wash");
  await setChannels(page, "1", 200);
  await expectOutput(opened, { ...FRONT_ORANGE, ...UV_CHANNEL }, "Channel 1 of the UV wash at 200");
  await expectPinkFill(release, true, "while the programmer holds one channel");
  const uv = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "UV wash", exact: true });
  await toggle(uv, true);
  await toggle(uv, false);

  // With no fixture selected, Blue in both cells has priority over Cue stack 1. Release is on and filled in each layout.
  await pressPalette(opened, { group: FRONT, palette: NAMED.blue, lit: { ...FRONT_BLUE, ...UV_CHANNEL }, why: "Blue in the cell of Front over Cue stack 1, with no fixture selected." });
  await pressPalette(opened, { group: SIDE, palette: NAMED.blue, lit: { ...FRONT_BLUE, ...SIDE_BLUE, ...UV_CHANNEL }, why: "Blue in the cell of Side, with no fixture selected." });
  for (const layout of LAYOUTS) {
    await useLayout(page, layout);
    await expectPinkFill(release, true, `in ${layout} while the programmer holds the palettes`);
    await expect(release).not.toHaveAttribute("aria-disabled", "true");
  }

  // Release with a Fade of 1 s: each value of the programmer fades, the channel too. At the end the output has the colour of Cue stack 1, which is still in Running, and Release is not filled.
  await useLayout(page, "Programmer");
  const fade = programmer.getByRole("textbox", { name: "Fade", exact: true });
  await fade.fill(String(FADE));
  await fade.press("Enter");
  await operate(opened, () => release.click());
  await opened.clock.advance((FADE * 1000) / 2);
  const fading = (await litAt(opened.engine)).lit;
  for (const [channel, from] of Object.entries({ "1/18": 255, ...SIDE_BLUE, ...UV_CHANNEL })) {
    expect(fading[channel] ?? 0, `${channel} in the Fade of Release`).toBeGreaterThan(0);
    expect(fading[channel] ?? 0, `${channel} in the Fade of Release`).toBeLessThan(from);
  }
  await opened.clock.advance((FADE * 1000) / 2);
  await expectOutput(opened, FRONT_ORANGE, "Release with no fixture selected gives the output of Cue stack 1");
  await expectPinkFill(release, false, "after Release");
  await expect(release).toHaveAccessibleDescription("The programmer holds no value");
  await useLayout(page, "Show");
  await expect(playing(page)).toHaveCount(1);
  await expect(playing(page)).toContainText("Cue stack 1");
  await expectShownOutput(opened, FRONT_ORANGE);

  // GROUP-REMOVE: an FX gives the group Side red. The group gets the name Floor: the FX plays on, also after a new start. The palette cell shows Floor, and a press on Blue in it gives the Strobe blue.
  const SIDE_RED: Lit = { ...FRONT_ORANGE, "1/81": 255 };
  expect(await send(opened.engine, { PutPattern: { look: FX_LOOK, name: "Side FX", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Inline: [{ red: 65535, green: 0, blue: 0 }] } } } } })).toBe("Accepted");
  const startFx = async () => {
    const started = await send(opened.engine, { StartLook: { look: FX_LOOK } });
    await expectOutput(opened, SIDE_RED, "the FX gives the Strobe red");
    return (started as Extract<typeof started, { Started: unknown }>).Started.play;
  };
  const play = await startFx();
  await useLayout(page, "Programmer");
  await fade.fill("0");
  await fade.press("Enter");
  await toggle(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: SIDE, exact: true }), true);
  await renameTo(programmer, "Rename group", { taken: FRONT, to: "Floor" });
  await expectOutput(opened, SIDE_RED, "a new name of the group does not change the output");
  await expectPalettes(page, [NAMED.orange, NAMED.blue, NAMED.green], [[FRONT, 1], ["Floor", 2]]);
  expect(await send(opened.engine, { StopLook: { play } })).toBe("Accepted");
  await expectOutput(opened, FRONT_ORANGE, "the FX stops");
  await startFx();
  await pressPalette(opened, { group: "Floor", palette: NAMED.blue, lit: { ...FRONT_ORANGE, ...SIDE_BLUE }, why: "Blue in the cell of Floor, over the FX." });
});
