import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { EventEmitter } from "node:events";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, query, send, sent } from "../api";
import { againOf, barControls, inLayout, lockOf, pressForOneFrame, pressUndo, programmerOf, setChannels, showAttribute, showFader, toolsOf, undoOf, useLayout } from "../layout";
import { cue, stackOf } from "../devices";
import { onRig } from "../on-rig";
import { afterEmitted, afterEngine, afterFile } from "../settled";

const OUTPUT = 1;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };

/**
 * The output with the UV wash at `uv` at 1/27 and the Strobe at `blue` at 1/83, and no other channel but the colour macro of the Mover.
 * The Strobe has no dimmer and the programmer holds no intensity for it, so its colour goes to the output unchanged (A 19).
 */
const lit = (uv: number, blue: number): Lit => ({ ...REST, ...(uv > 0 ? { "1/27": uv } : {}), ...(blue > 0 ? { "1/83": blue } : {}) });

/**
 * What the cues give at the start, as the programmer records them: Cue stack 1 has Cue 1 with the intensity of the UV wash at 100% (255) and Cue 2 at 50% (128),
 * and Cue stack 2 has one cue with the Blue of the Strobe at 100% (255).
 */
const FIRST = { uv: [255, 128], blue: 255 };

/**
 * One Update. The operator makes Cue `cue` of Cue stack 1 the active cue, then holds the intensity of the UV wash and the Blue of the Strobe in the programmer.
 * The percent of each fader gives its DMX value: 20% gives 51, 40% gives 102, 60% gives 153 and 80% gives 204.
 * The list of Update names the cue that controls each held channel below the programmer: Cue `cue` of Cue stack 1 for the UV wash, and Cue 1 of Cue stack 2 for the Strobe.
 * The Strobe holds red, green and blue together (A 15), and its 3 channels have one cue, so the list has one line for them.
 * A round with `undo` ends with a press on Undo: the 2 cues of the round have their values from before the Update. The third round updates Cue 2 again and takes it back.
 */
const ROUNDS = [
  { cue: 2, uv: { percent: 20, dmx: 51 }, blue: { percent: 40, dmx: 102 }, undo: false },
  { cue: 1, uv: { percent: 80, dmx: 204 }, blue: { percent: 60, dmx: 153 }, undo: false },
  { cue: 2, uv: { percent: 40, dmx: 102 }, blue: { percent: 80, dmx: 204 }, undo: true },
] as const;

/**
 * UPDATE-ADD: what the operator holds on the Mover, which no cue controls: Blue 100%, which gives 255 on the Blue of its Wash at 1/18 and Blue on its colour wheel at 1/8,
 * Gobo 3 of its static gobo wheel, which gives 27 at 1/9, and channel 5, its Pan/Tilt speed, at 40. With them the operator holds the intensity of the UV wash at 20%, which Cue 2 of Cue stack 1 controls.
 */
const ADDED: Lit = { "1/5": 40, "1/8": 72, "1/9": 27, "1/18": 255 };
const WITH_ADDED = { percent: 20, dmx: 51 };

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await inLayout(debug.page(), "Outputs", async () => {
    await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
    for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
  });
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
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

/** The programmer. */

/** The button of `fixture` in the programmer. */
const fixtureOf = (page: Page, fixture: string) => programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(page: Page, name: string, to: number) {
  await showFader(page, name);
  const fader = programmerOf(page).getByRole("slider", { name, exact: true });
  const most = Number(await fader.getAttribute("aria-valuemax"));
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(most));
  for (let at = most - 10; at >= to; at -= 10) {
    await fader.press("PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** Checks that Undo is on: the Update that Confirm stored is a change. */
const expectUndoOn = (page: Page) => expect(undoOf(page), "Undo is on after Confirm").not.toHaveAttribute("aria-disabled", "true");

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The cell of the grid of Execute that holds the button of the cue stack `name`. */
const cellOf = (page: Page, name: string) =>
  page.getByRole("region", { name: "Execute", exact: true }).getByRole("gridcell").filter({ has: page.getByRole("button", { name: new RegExp(`^${name}\\b`) }) });

/** The button "Go" or "Back" of the cue stack `name`: in the cell of its button (A 54). */
const stepOf = (page: Page, name: string, press: "Go" | "Back") => cellOf(page, name).getByRole("button", { name: press, exact: true });

/** Checks the group "Active cue" in the cell of the cue stack `name`: the text "Cue 2" for the cue `cue`, as the cue has no note (A 58). */
async function expectActive(page: Page, name: string, cue: number) {
  await useLayout(page, "Show");
  await expect(cellOf(page, name).getByRole("group", { name: "Active cue", exact: true })).toHaveText(`Cue ${cue}`);
}

/** The toggle button "Cue stack options" of Execute (A 27). */
const optionsButton = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: "Cue stack options", exact: true });

/** Presses "Cue stack options", then the button of the cue stack `name`: its options show, and the cue stack does not start or stop (A 27). */
async function optionsOf(page: Page, name: string) {
  await useLayout(page, "Show");
  await toggle(optionsButton(page), true);
  await buttonOf(page, name).click();
  const options = page.getByRole("region", { name: `Options of ${name}`, exact: true });
  await expect(options).toHaveCount(1);
  return options;
}

/** The group of each cue in the options of a cue stack: "Cue 1", "Cue 2" and more (A 49). */
const cuesIn = (options: Locator) => options.getByRole("group", { name: /^Cue \d+$/ });

/**
 * Presses Record in the programmer: the new cue stack `name` starts with one cue, the programmer releases the values and the selection clears, and the output does not change (M12).
 * The output has `lit`. Then its button stops it, and the output is at rest.
 */
async function recordNew(page: Page, engine: string, debug: Locator, lit: Lit, name: string) {
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await expect(fixtureOf(page, "UV wash")).toHaveAttribute("aria-pressed", "false");
  await expect(fixtureOf(page, "Strobe")).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  const stack = buttonOf(page, name);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);
}

/** In the programmer, presses `fixture` and moves its fader `fader` to `percent`. After an earlier value, the press starts a new selection (A 7). */
async function hold(page: Page, fixture: string, fader: string, percent: number) {
  await useLayout(page, "Programmer");
  await toggle(fixtureOf(page, fixture), true);
  await faderTo(page, fader, percent);
}

/**
 * Presses Go or Back on Cue stack 1 to go from the cue `from` to the cue `to`: the active cue is `to`, and the output has `lit`.
 */
async function goTo(page: Page, engine: string, debug: Locator, from: number, to: number, lit: Lit) {
  await useLayout(page, "Show");
  await stepOf(page, "Cue stack 1", to > from ? "Go" : "Back").click();
  await expectActive(page, "Cue stack 1", to);
  await expectOutput(engine, debug, lit);
}

// UPDATE-CUE (Q22, M13, A 119): Update in the programmer shows the list of the cues that control each held channel below the programmer. After Confirm it stores each held value into its cue.
// Cue stack 1 has Cue timing and 2 cues, each with the intensity of the UV wash. Cue stack 2 has 1 cue with the Blue of the Strobe. Both run, and Go starts Cue 2 of Cue stack 1.
// The operator holds a new intensity of the UV wash and a new Blue of the Strobe. The programmer has control, so the output sends the held values.
// Update shows the region "Update" with the line "Cue stack 1, Cue 2" and the line "Cue stack 2, Cue 1": one line for each cue, whatever the selection is. The press stores nothing.
// Confirm stores each held value into its cue, and the output keeps the values. After Release the cues give the new values. Back gives Cue 1 with its old value, and Go gives Cue 2 with the new value.
// A second Update with Cue 1 as the active cue lists "Cue stack 1, Cue 1". It changes only Cue 1: Cue 2 keeps the value of the first Update.
// After each Confirm, Undo in the line under the bar is on (UPDATE-UNDO). A third Update changes Cue 2 again. After Release, Go and Back give its new value.
// Then one press on Undo gives Cue 2 and the Blue of Cue stack 2 their values from before the third Update, and Go and Back give these values again. Cue 1 keeps the value of the second Update. Lock is on at that press: it protects no Update.
// Undo takes back each change of the show, the last one first (UNDO). Cue 2 moves with Earlier (CUE-ORDER): the first press on Undo gives the order back and the light stays, and the second press takes back the second Update for both cue stacks.
// The show file keeps each stored value: a new engine that opens a copy of it gives the same values at Cue 1, at Go to Cue 2, and in Cue stack 2.
// There, a new Update changes Cue 1 and the Blue of Cue stack 2, and Cue 2 goes with Remove (CUE-REMOVE). Lock refuses Undo of the removal. With Lock off, the first press gives Cue 2 back with its light, and the second press takes back the Update.
// Then an Update, and after it a new Cue 2, a note and a new name of Cue stack 1. 4 presses on Undo take them back one after the other: the name, the note, the cue with the values that the programmer held for it, and the Update.
test("press Update in the programmer while it holds the intensity of the UV wash and the Blue of the Strobe: the list names the cue of Cue stack 1 and the cue of Cue stack 2 that control them, and stores nothing. After Confirm and Release the output gives the new values, Go and Back give the new value of the updated cue and the old value of the other cue, a second Update on the other cue changes only that cue, Undo after a third Update gives the cues their values from before it, after a cue moves with Earlier, Undo first gives the order back and then takes back the older Update, Undo gives a removed cue back, and a new engine that opens the show file gives the same values", { tag: ["@UPDATE-CUE", "@UPDATE-UNDO", "@STACK-EDIT", "@CUE-ORDER", "@PROGRAMMER-FLOW", "@UPDATE-ADD", "@UNDO"] }, async ({ page, engine: ENGINE, show, reopen, network, clock }, testInfo) => {
  test.slow();
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(await framePeriod(ENGINE));

  // Cue stack 1: the UV wash at full, recorded with Record in the programmer. Set Cue timing in its options. Then the UV wash at 50% is Cue 2, recorded with Record in the options.
  await hold(page, "UV wash", "Intensity", 100);
  await expectOutput(ENGINE, debug, lit(FIRST.uv[0], 0));
  await recordNew(page, ENGINE, debug, lit(FIRST.uv[0], 0), "Cue stack 1");
  const timing = await optionsOf(page, "Cue stack 1");
  await timing.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true }).click();
  await expect(timing.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true })).toHaveAttribute("aria-checked", "true");
  await toggle(optionsButton(page), false);
  await hold(page, "UV wash", "Intensity", 50);
  await expectOutput(ENGINE, debug, lit(FIRST.uv[1], 0));
  const options = await optionsOf(page, "Cue stack 1");
  await expect(cuesIn(options)).toHaveCount(1);
  const recordCue = options.getByRole("button", { name: "Record Cue 2", exact: true });
  await expect(recordCue, "Record says which cue it makes").toHaveCount(1);
  await recordCue.click();
  await expect(cuesIn(options)).toHaveCount(2);
  await toggle(optionsButton(page), false);
  await useLayout(page, "Programmer");
  await expect(fixtureOf(page, "UV wash")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, REST);

  // Cue stack 2: the Blue of the Strobe at 100%, recorded with Record in the programmer.
  await hold(page, "Strobe", "Blue", 100);
  await expectOutput(ENGINE, debug, lit(0, FIRST.blue));
  await recordNew(page, ENGINE, debug, lit(0, FIRST.blue), "Cue stack 2");

  // Start both cue stacks: Cue stack 1 starts with Cue 1. Go starts Cue 2. The output has the UV wash of Cue 2 and the Blue of Cue stack 2.
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await expectActive(page, "Cue stack 1", 1);
  await expectOutput(ENGINE, debug, lit(FIRST.uv[0], 0));
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(ENGINE, debug, lit(FIRST.uv[0], FIRST.blue));
  const stored = { uv: [...FIRST.uv], blue: FIRST.blue };
  let active = 1;
  await goTo(page, ENGINE, debug, active, 2, lit(stored.uv[1], stored.blue));
  active = 2;

  /** Cue stack 2 stops and starts again: it gives the stored Blue, and the programmer holds none. Go or Back goes from the active cue `cue` to the other cue of Cue stack 1, and then back. Each cue gives its stored value. */
  const playCues = async (cue: number) => {
    await useLayout(page, "Show");
    await toggle(buttonOf(page, "Cue stack 2"), false);
    await expectOutput(ENGINE, debug, lit(stored.uv[cue - 1], 0));
    await toggle(buttonOf(page, "Cue stack 2"), true);
    await expectOutput(ENGINE, debug, lit(stored.uv[cue - 1], stored.blue));
    const other = cue === 1 ? 2 : 1;
    await goTo(page, ENGINE, debug, cue, other, lit(stored.uv[other - 1], stored.blue));
    await goTo(page, ENGINE, debug, other, cue, lit(stored.uv[cue - 1], stored.blue));
  };

  for (const { cue, uv, blue, undo } of ROUNDS) {
    // Make Cue `cue` the active cue. The cue stack gives the stored values.
    if (active !== cue) await goTo(page, ENGINE, debug, active, cue, lit(stored.uv[cue - 1], stored.blue));
    active = cue;

    // Hold the intensity of the UV wash and then the Blue of the Strobe. The second press starts a new selection, so the programmer holds both values and selects only the Strobe.
    // The programmer has control: the output sends the held values.
    await hold(page, "UV wash", "Intensity", uv.percent);
    await hold(page, "Strobe", "Blue", blue.percent);
    await expectOutput(ENGINE, debug, lit(uv.dmx, blue.dmx));

    // Update: the list names the cue of each held channel below the programmer, one line for each cue, whatever the selection is. The press stores nothing: no cue changes, and the output stays.
    const cues = (await query(ENGINE)).cues;
    const programmer = programmerOf(page);
    await useLayout(page, "Programmer");
    await expect(programmer.getByRole("button", { name: "Record", exact: true })).toHaveCount(1);
    expect(await programmer.getByRole("button", { name: "Update", exact: true }).count(), "the programmer has the button Update").toBe(1);
    await programmer.getByRole("button", { name: "Update", exact: true }).click();
    const list = programmer.getByRole("region", { name: "Update", exact: true });
    await expect(list).toHaveCount(1);
    await expect(list.getByRole("listitem")).toHaveText([`Cue stack 1, Cue ${cue}`, "Cue stack 2, Cue 1"]);
    expect(isDeepStrictEqual((await query(ENGINE)).cues, cues), "the list shows and the press on Update stores nothing").toBe(true);
    await expectOutput(ENGINE, debug, lit(uv.dmx, blue.dmx));

    // Confirm: the desk stores each held value into its cue and closes the list. The output keeps the values, and the show file changes.
    await useLayout(page, "Programmer");
    await list.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(list).toHaveCount(0);
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput(ENGINE, debug, lit(uv.dmx, blue.dmx));
    const confirmed = (await query(ENGINE)).cues;
    await afterFile(show, () => JSON.parse(readFileSync(show, "utf8")).looks.map(({ look, ...cue }: { look: number }) => ({ ...cue, stack: look }))).toEqual(confirmed);
    await expectUndoOn(page);
    const before = { uv: stored.uv[cue - 1], blue: stored.blue };
    stored.uv[cue - 1] = uv.dmx;
    stored.blue = blue.dmx;

    // Release both values: select the UV wash, then the Strobe, and press Release in the bar. The cues below give the new values.
    await toggle(fixtureOf(page, "UV wash"), true);
    await toggle(fixtureOf(page, "Strobe"), true);
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput(ENGINE, debug, lit(stored.uv[cue - 1], stored.blue));

    // Cue stack 2 stops and starts again: it gives the new Blue, and the programmer holds none. The other cue of Cue stack 1 keeps its value: Go or Back goes there, and then back to the updated cue.
    await playCues(cue);

    // Undo, with Lock on, which protects no Update: the cue of Cue stack 1 and the cue of Cue stack 2 have their values from before this Update, and the output of the cues gives them. The show file changes again.
    // Then Cue stack 2 stops and starts again, and Go and Back go to the other cue and back: each cue gives its value from before this Update.
    if (undo) {
      await toggle(lockOf(page), true);
      await pressUndo(page);
      await toggle(lockOf(page), false);
      stored.uv[cue - 1] = before.uv;
      stored.blue = before.blue;
      await expectOutput(ENGINE, debug, lit(stored.uv[cue - 1], stored.blue));
      const undone = (await query(ENGINE)).cues;
      await afterFile(show, () => JSON.parse(readFileSync(show, "utf8")).looks.map(({ look, ...cue }: { look: number }) => ({ ...cue, stack: look }))).toEqual(undone);
      await playCues(cue);
    }
  }

  // CUE-ORDER: press Earlier for Cue 2, the active cue: it is Cue 1 now, and its light stays.
  const moveEarlier = async () => {
    const moving = await optionsOf(page, "Cue stack 1");
    await moving.getByRole("group", { name: "Cue 2", exact: true }).getByRole("button", { name: "Earlier", exact: true }).click();
    await toggle(optionsButton(page), false);
    stored.uv.reverse();
    await expectActive(page, "Cue stack 1", 1);
    await expectOutput(ENGINE, debug, lit(stored.uv[0], stored.blue));
  };
  await moveEarlier();
  // UNDO: the first press gives the order back: the active cue is Cue 2 again, and its light stays. The second press takes back the second Update: Cue 1 and the Blue of Cue stack 2 have their values from before it.
  await pressUndo(page);
  stored.uv.reverse();
  await expectActive(page, "Cue stack 1", 2);
  await expectOutput(ENGINE, debug, lit(stored.uv[1], stored.blue));
  await pressUndo(page);
  stored.uv[0] = FIRST.uv[0];
  stored.blue = ROUNDS[0].blue.dmx;
  await expectOutput(ENGINE, debug, lit(stored.uv[1], stored.blue));
  await playCues(2);
  await moveEarlier();

  // UPDATE-ADD needs Cue 2 as the active cue.
  await goTo(page, ENGINE, debug, 1, 2, lit(stored.uv[1], stored.blue));

  // UPDATE-ADD: the operator holds a new intensity of the UV wash, and a colour, a gobo and a channel of the Mover. Cue 2 of Cue stack 1 is the active cue, and no cue controls the Mover.
  await hold(page, "UV wash", "Intensity", WITH_ADDED.percent);
  await hold(page, "Mover", "Blue", 100);
  await showAttribute(page, "Beam");
  await programmerOf(page).getByRole("radiogroup", { name: "Static gobo", exact: true }).getByRole("radio", { name: "Gobo 3", exact: true }).click();
  await setChannels(page, "5", 40);
  const added = { ...lit(WITH_ADDED.dmx, stored.blue), ...ADDED };
  await expectOutput(ENGINE, debug, added);
  // Update: the list has the line of Cue 2 for the UV wash, and one line for the Mover with the list of the active cues. The press on Update and the choice of a cue store nothing. The press on a cue is longer than one frame.
  const saved = (await query(ENGINE)).cues;
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Update", exact: true }).click();
  const list = programmerOf(page).getByRole("region", { name: "Update", exact: true });
  const loose = list.getByRole("listitem").filter({ has: page.getByRole("combobox", { name: /^Add to cue/ }) });
  await expect(loose, "the list has one line for the values that no cue controls").toHaveCount(1);
  await expect(loose).toContainText("Mover");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").first()).toHaveText("Cue stack 1, Cue 2");
  await loose.getByRole("combobox", { name: /^Add to cue/ }).click();
  await expect(loose.getByRole("option")).toHaveText(["Cue stack 1, Cue 2", "Cue stack 2, Cue 1"]);
  await pressForOneFrame(loose.getByRole("option", { name: "Cue stack 1, Cue 2", exact: true }), ENGINE, clock);
  await expect(loose.getByRole("combobox"), "a normal press selects the cue").toHaveAccessibleName(/Cue stack 1, Cue 2$/);
  expect(isDeepStrictEqual((await query(ENGINE)).cues, saved), "the choice of a cue stores nothing").toBe(true);
  // Confirm: Cue 2 takes the held values. After Release of both fixtures the output keeps them. Cue 1 and Cue stack 2 do not change.
  await list.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(programmerOf(page).getByRole("alert")).toHaveCount(0);
  await toggle(fixtureOf(page, "UV wash"), true);
  await toggle(fixtureOf(page, "Mover"), true);
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expectOutput(ENGINE, debug, added);
  stored.uv[1] = WITH_ADDED.dmx;
  await goTo(page, ENGINE, debug, 2, 1, lit(stored.uv[0], stored.blue));
  // Cue stack 1 stops and starts again: Cue 1 has only the UV wash, and Go gives Cue 2 with the Mover.
  await toggle(buttonOf(page, "Cue stack 1"), false);
  await expectOutput(ENGINE, debug, lit(0, stored.blue));
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await expectOutput(ENGINE, debug, lit(stored.uv[0], stored.blue));
  await goTo(page, ENGINE, debug, 1, 2, added);
  const kept = (await query(ENGINE)).cues;
  await afterFile(show, () => JSON.parse(readFileSync(show, "utf8")).looks.map(({ look, ...cue }: { look: number }) => ({ ...cue, stack: look }))).toEqual(kept);

  // The show file holds each stored value. A new engine opens a copy of it, and the output is at rest.
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(again.engine, debugAgain, REST);
  await again.clock.advance(await framePeriod(again.engine));

  // Start both cue stacks: Cue 1 gives the value of the first Update, and Cue stack 2 gives the Blue of the first Update. Go gives Cue 2 with the values of UPDATE-ADD, and Back gives Cue 1 again. Undo took back the third Update.
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await expectActive(page, "Cue stack 1", 1);
  await expectOutput(again.engine, debugAgain, lit(stored.uv[0], 0));
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(again.engine, debugAgain, lit(stored.uv[0], stored.blue));
  await goTo(page, again.engine, debugAgain, 1, 2, added);
  await goTo(page, again.engine, debugAgain, 2, 1, lit(stored.uv[0], stored.blue));

  /** Holds the intensity of the UV wash at `uv` percent and the Blue of the Strobe at `blue` percent, and stores both with Update and Confirm. Then Release: the cues give the new values. */
  const updateTo = async (uv: number, blue: number) => {
    await hold(page, "UV wash", "Intensity", uv);
    await hold(page, "Strobe", "Blue", blue);
    await useLayout(page, "Programmer");
    await programmerOf(page).getByRole("button", { name: "Update", exact: true }).click();
    await programmerOf(page).getByRole("region", { name: "Update", exact: true }).getByRole("button", { name: "Confirm", exact: true }).click();
    await expectUndoOn(page);
    await toggle(fixtureOf(page, "UV wash"), true);
    await toggle(fixtureOf(page, "Strobe"), true);
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  };

  // CUE-REMOVE: Remove takes Cue 2 out of Cue stack 1. It does not play, so the light stays.
  const removeSecond = async () => {
    const second = (await optionsOf(page, "Cue stack 1")).getByRole("group", { name: "Cue 2", exact: true });
    await second.getByRole("button", { name: "Remove", exact: true }).click();
    await second.getByRole("button", { name: "Press again to remove Cue 2", exact: true }).click();
    await expect(second).toHaveCount(0);
    await toggle(optionsButton(page), false);
  };
  // A new Update changes Cue 1 and the Blue of Cue stack 2. Then remove Cue 2. Lock protects the cues from Remove, so the desk refuses Undo of it while Lock is on, and it keeps the change.
  await updateTo(60, 100);
  await expectOutput(again.engine, debugAgain, lit(153, 255));
  await removeSecond();
  await expectOutput(again.engine, debugAgain, lit(153, 255));
  await toggle(lockOf(page), true);
  await undoOf(page).click();
  await expect(toolsOf(page).getByRole("alert")).toHaveText("The layout is locked.");
  await toggle(lockOf(page), false);
  // UNDO: the first press gives Cue 2 back, with its light at Go, and the light of Cue 1 stays. The second press takes back the Update for both cue stacks.
  await pressUndo(page);
  await expectOutput(again.engine, debugAgain, lit(153, 255));
  await goTo(page, again.engine, debugAgain, 1, 2, { ...added, "1/83": 255 });
  await goTo(page, again.engine, debugAgain, 2, 1, lit(153, 255));
  await pressUndo(page);
  await expectOutput(again.engine, debugAgain, lit(stored.uv[0], stored.blue));
  await removeSecond();

  // UPDATE-UNDO: a new Update changes Cue 1 and the Blue of Cue stack 2. After it, record the UV wash at full and channel 5 of the Mover as Cue 2 of Cue stack 1, type a note for Cue 1, and give Cue stack 1 the name "Walls".
  const mover: Lit = { "1/5": 100 };
  const named = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
  const renamed = page.getByRole("region", { name: "Options of Walls", exact: true });
  const noteIn = (options: Locator) => cuesIn(options).first().getByLabel("Note", { exact: true });
  const addCue = async () => {
    await hold(page, "UV wash", "Intensity", 100);
    await toggle(fixtureOf(page, "Mover"), true);
    await setChannels(page, "5", 100);
    const options = await optionsOf(page, "Cue stack 1");
    await options.getByRole("button", { name: "Record Cue 2", exact: true }).click();
    await expect(cuesIn(options)).toHaveCount(2);
    await noteIn(options).fill("Verse");
    await noteIn(options).press("Enter");
    await options.getByLabel("Name", { exact: true }).fill("Walls");
    await options.getByLabel("Name", { exact: true }).press("Enter");
    await expect(cuesIn(renamed)).toHaveCount(2);
    await expect(noteIn(renamed)).toHaveValue("Verse");
  };
  await updateTo(60, 100);
  await expectOutput(again.engine, debugAgain, lit(153, 255));
  await addCue();
  await expectOutput(again.engine, debugAgain, lit(153, 255));
  // UNDO: 4 presses take the 4 changes back, the last one first: the name, the note, the new cue and the Update. The programmer was empty, so it holds the values of the new cue again, as before Record, until Release.
  await pressUndo(page);
  await expect(cuesIn(named), "the first press gives the name back").toHaveCount(2);
  await expect(noteIn(named), "the first press keeps the note").toHaveValue("Verse");
  await pressUndo(page);
  await expect(noteIn(named), "the second press takes the note back").toHaveValue("");
  await expect(cuesIn(named), "the second press keeps the new cue").toHaveCount(2);
  await expectOutput(again.engine, debugAgain, lit(153, 255));
  await useLayout(page, "Show");
  await pressUndo(page);
  await expect(cuesIn(named), "the third press takes the new cue back").toHaveCount(1);
  await expectOutput(again.engine, debugAgain, { ...lit(255, 255), ...mover });
  await pressUndo(page);
  await expectOutput(again.engine, debugAgain, { ...lit(255, stored.blue), ...mover });
  await useLayout(page, "Programmer");
  await toggle(fixtureOf(page, "UV wash"), true);
  await toggle(fixtureOf(page, "Mover"), true);
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expectOutput(again.engine, debugAgain, lit(stored.uv[0], stored.blue));
  // The same changes again: Go gives the light of the new cue.
  await useLayout(page, "Show");
  await toggle(optionsButton(page), false);
  await addCue();
  await toggle(optionsButton(page), false);
  await stepOf(page, "Walls", "Go").click();
  await expectOutput(again.engine, debugAgain, { ...lit(255, stored.blue), ...mover });

  // PROGRAMMER-CHANNELS: Cue 2 also has a channel value, channel 5 of the Mover. An Update of the UV wash and its Undo keep it.
  await updateTo(40, 100);
  await expectOutput(again.engine, debugAgain, { ...lit(102, 255), ...mover });
  await pressUndo(page);
  await expectOutput(again.engine, debugAgain, { ...lit(255, stored.blue), ...mover });

  // UPDATE-ADD: Cue stack 3 gives the UV wash 20% and starts after Walls. The operator holds the dimmer channel of the UV wash, and Update names the cue that gives the channel: the brighter one, Cue 2 of Walls.
  // After Confirm its channel value 30 goes before its intensity of 100%, so Cue stack 3 gives the channel, 51, and the second Update names Cue stack 3.
  await hold(page, "UV wash", "Intensity", WITH_ADDED.percent);
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await expectOutput(again.engine, debugAgain, { ...lit(255, stored.blue), ...mover });
  for (const { cue, held, after } of [{ cue: "Walls, Cue 2", held: 30, after: WITH_ADDED.dmx }, { cue: "Cue stack 3, Cue 1", held: 100, after: 100 }]) {
    await useLayout(page, "Programmer");
    await toggle(fixtureOf(page, "UV wash"), true);
    await setChannels(page, "1", held);
    await expectOutput(again.engine, debugAgain, { ...lit(held, stored.blue), ...mover });
    await useLayout(page, "Programmer");
    await programmerOf(page).getByRole("button", { name: "Update", exact: true }).click();
    await expect(list.getByRole("listitem")).toHaveText([cue]);
    await list.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(list).toHaveCount(0);
    await toggle(fixtureOf(page, "UV wash"), true);
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput(again.engine, debugAgain, { ...lit(after, stored.blue), ...mover });
  }
});

/** One colour of the Strobe as its Red, Green and Blue at 1/81 to 1/83 (A 19), and one position of the Mover as its pan and tilt at 1/1 to 1/4 (A 9). */
type Colour = readonly [number, number, number];
type Position = readonly [number, number, number, number];

/** The output with the Strobe at `colour` and the Mover at `position`, and no other channel but the colour macro of the Mover. */
const shown = (colour: Colour, position: Position): Lit => ({
  ...REST,
  ...Object.fromEntries([...position.map((value, at): [string, number] => [`1/${1 + at}`, value]), ...colour.map((value, at): [string, number] => [`1/${81 + at}`, value])].filter(([, value]) => value > 0)),
});

/** The values that the operator holds for the Strobe: the fader and its percent, and the colour that it gives. A 60% fader gives 153. */
type HeldColour = { fader: "Red" | "Green" | "Blue"; percent: number; dmx: Colour };

/**
 * The values that the operator holds for the Mover: its pan and tilt in degrees, and the position that they give: round(d × 65535 / travel) as 2 bytes (A 9).
 * The pan has a travel of 540° and the tilt has a travel of 190°. For example, 500° gives 60681 (237, 9), and 150° gives 51738 (202, 26).
 */
type HeldPosition = { pan: number; tilt: number; dmx: Position };

/** What a press on Update makes of a held value: the palette that the cue refers to changes, or only the cue changes. */
type Choice = "Change the palette" | "Only this cue";

const OCEAN = "Ocean";
const AIM = "Aim";
const REEF = "Reef";

/** The colour palette Ocean and the position palette Aim at the start: Blue 100% on the Strobe, and the Mover at 500° pan and 150° tilt. */
const START: { colour: HeldColour; position: HeldPosition } = {
  colour: { fader: "Blue", percent: 100, dmx: [0, 0, 255] },
  position: { pan: 500, tilt: 150, dmx: [237, 9, 202, 26] },
};

/**
 * Each of 3 cue stacks has one cue that refers to both palettes. One Update for each cue stack: the cue stack plays, and the operator holds a colour of the Strobe and a position of the Mover.
 * The list of Update names the palette Ocean and the palette Aim, each with the cue, and the operator selects the choice for each palette.
 * Round 1 changes both palettes: each cue stack follows them. Round 2 gives Cue stack 2 its own colour and its own position: the palettes and the other cue stacks stay.
 * Round 3 mixes the choices: Cue stack 3 gets its own colour, and the palette Aim changes. Cue stack 1 follows the palette Aim, and Cue stack 2 keeps its own position.
 * Round 4 mixes the choices on Cue stack 1: it gets its own colour, and the palette Aim changes. A round with `undo` ends with a press on Undo: the palettes and the cue have their values and their references from before the Update.
 * So after round 4 the palettes and the cues are as after round 3.
 * The position 50° pan and 30° tilt gives (23, 180) and (40, 108). 100° and 60° give 12136 (47, 104) and 20695 (80, 215). 200° and 100° give 24272 (94, 208) and 34492 (134, 188).
 * 300° and 50° give 36408 (142, 56) and 17246 (67, 94).
 */
const PALETTE_ROUNDS: readonly { stack: number; colour: HeldColour; position: HeldPosition; colourChoice: Choice; positionChoice: Choice; undo: boolean }[] = [
  { stack: 1, colour: { fader: "Green", percent: 100, dmx: [0, 255, 0] }, position: { pan: 50, tilt: 30, dmx: [23, 180, 40, 108] }, colourChoice: "Change the palette", positionChoice: "Change the palette", undo: false },
  { stack: 2, colour: { fader: "Red", percent: 100, dmx: [255, 0, 0] }, position: { pan: 100, tilt: 60, dmx: [47, 104, 80, 215] }, colourChoice: "Only this cue", positionChoice: "Only this cue", undo: false },
  { stack: 3, colour: { fader: "Red", percent: 60, dmx: [153, 0, 0] }, position: { pan: 200, tilt: 100, dmx: [94, 208, 134, 188] }, colourChoice: "Only this cue", positionChoice: "Change the palette", undo: false },
  { stack: 1, colour: { fader: "Blue", percent: 40, dmx: [0, 0, 102] }, position: { pan: 300, tilt: 50, dmx: [142, 56, 67, 94] }, colourChoice: "Only this cue", positionChoice: "Change the palette", undo: true },
];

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

/** In the programmer, presses the Mover and sets its pan and tilt in degrees. After an earlier value, the press starts a new selection (A 7). */
async function holdPosition(page: Page, { pan, tilt }: HeldPosition) {
  await useLayout(page, "Programmer");
  await toggle(fixtureOf(page, "Mover"), true);
  await showFader(page, "Pan");
  await degreesTo(programmerOf(page).getByRole("slider", { name: "Pan", exact: true }), pan);
  await degreesTo(programmerOf(page).getByRole("slider", { name: "Tilt", exact: true }), tilt);
}

/** The button of the palette `name` in the group `group` of the programmer. */
const paletteOf = (page: Page, group: "Colour palettes" | "Position palettes", name: string) =>
  programmerOf(page).getByRole("group", { name: group, exact: true }).getByRole("button", { name, exact: true });

/** Types `name` in "Palette name" and presses `store`: the palette gets the held values of the selection. The desk does not refuse it. */
async function storePalette(page: Page, store: string, name: string) {
  await showAttribute(page, "Palettes");
  await programmerOf(page).getByLabel("Palette name", { exact: true }).fill(name);
  const button = programmerOf(page).getByRole("button", { name: store, exact: true });
  await expect(button).toHaveCount(1);
  await button.click();
  await expect(programmerOf(page).getByRole("alert")).toHaveCount(0);
}

/** Selects the Mover and the Strobe and presses Release in the bar: the programmer holds no value for them. */
async function releaseBoth(page: Page) {
  await useLayout(page, "Programmer");
  await toggle(fixtureOf(page, "Mover"), true);
  await toggle(fixtureOf(page, "Strobe"), true);
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
}

// UPDATE-PALETTE (Q22, M13, A 122): the Strobe has the colour palette Ocean, Blue 100%, and the Mover has the position palette Aim, 500° pan and 150° tilt.
// Cue stack 1, Cue stack 2 and Cue stack 3 each have one cue that refers to both palettes. Each cue stack gives Blue at 1/83 and the position 237, 9, 202, 26 at 1/1 to 1/4.
// One cue stack plays. The operator holds a new colour of the Strobe and a new position of the Mover. The programmer has control, so the output sends the held values.
// Update shows the region "Update" with one line for the palette Ocean and one line for the palette Aim, and not a line for the cue (A 122). Each line names its palette
// and its cue, for example "Cue stack 1, Cue 1", and has the radio buttons "Change the palette" and "Only this cue". The press and the choice store nothing: no cue and no palette changes.
// Confirm stores for each palette what its choice says. "Change the palette" changes the palette, so each cue that refers to it gives the new value. "Only this cue" gives the cue its own value,
// and the palette and the other cues stay as they were. The output keeps the held values at Confirm. After Release the output of each cue stack has the values that the choices give.
// The operator stores a third colour palette, Reef. The show file keeps the palettes, the references and the own values: a new engine that opens a copy of it gives the same output for each cue stack.
// A new colour on Ocean and a new position on Aim in the new engine change the cue stacks that refer to them. The cue stacks that have their own values do not follow.
// After each Confirm, Undo in the line under the bar is on (UPDATE-UNDO). Round 4 changes a cue and a palette with one Confirm. After Release, one press on Undo takes back both:
// the palette Aim has its position from round 3, and Cue stack 1 refers to the palette Ocean again, so it gives the Green of round 1. The palettes and the cues are as after round 3.
// The new engine gives the same values, and a new colour on Ocean changes Cue stack 1 too: that proves the reference, as a byte match of the old value does not.
test("play a cue stack that refers to the colour palette Ocean and the position palette Aim, hold a colour and a position and press Update: the list names each palette with the cue and has the choices Change the palette and Only this cue. After Confirm, Change the palette gives each cue stack the new value, Only this cue gives only that cue its own value, Undo after the last Update gives the palette its old position and the cue its reference to the palette again, and a new engine that opens the show file gives the same values", { tag: ["@UPDATE-PALETTE", "@UPDATE-UNDO", "@PROGRAMMER-FLOW", "@STORE-REPLACES", "@UNDO"] }, async ({ page, engine: ENGINE, show, reopen, network, clock }, testInfo) => {
  test.slow();
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  let desk = { engine: ENGINE, debug: await debugOf(page, device.address) };
  await expectOutput(desk.engine, desk.debug, REST);
  await clock.advance(await framePeriod(ENGINE));

  // The Strobe at Blue 100% is the colour palette Ocean. Release gives the Strobe back: the output is at rest.
  await hold(page, "Strobe", START.colour.fader, START.colour.percent);
  await expectOutput(desk.engine, desk.debug, shown(START.colour.dmx, [0, 0, 0, 0]));
  await storePalette(page, "Store colour palette", OCEAN);
  await expect(paletteOf(page, "Colour palettes", OCEAN)).toHaveCount(1);
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expectOutput(desk.engine, desk.debug, REST);

  // The Mover at 500° pan and 150° tilt is the position palette Aim. Release gives the Mover back: the output is at rest.
  await holdPosition(page, START.position);
  await expectOutput(desk.engine, desk.debug, shown([0, 0, 0], START.position.dmx));
  await storePalette(page, "Store position palette", AIM);
  await expect(paletteOf(page, "Position palettes", AIM)).toHaveCount(1);
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expectOutput(desk.engine, desk.debug, REST);

  // Three cue stacks: the Strobe gets Ocean and the Mover gets Aim, and Record stores a cue that refers to both palettes. Each cue stack gives the values of the palettes.
  const atStart = shown(START.colour.dmx, START.position.dmx);
  for (const stack of [1, 2, 3]) {
    await useLayout(page, "Programmer");
    await toggle(fixtureOf(page, "Strobe"), true);
    await showAttribute(page, "Palettes");
    await paletteOf(page, "Colour palettes", OCEAN).click();
    await expectOutput(desk.engine, desk.debug, shown(START.colour.dmx, [0, 0, 0, 0]));
    await toggle(fixtureOf(page, "Mover"), true);
    await paletteOf(page, "Position palettes", AIM).click();
    await expectOutput(desk.engine, desk.debug, atStart);
    await recordNew(page, desk.engine, desk.debug, atStart, `Cue stack ${stack}`);
  }

  // What each cue stack gives, as the palettes and the own values of the cues say. Only one cue stack plays at a time.
  const palettes = { colour: START.colour.dmx, position: START.position.dmx };
  const own: { colour?: Colour; position?: Position }[] = [{}, {}, {}];
  let running = 0;
  const expectedOf = (stack: number) => shown(own[stack - 1].colour ?? palettes.colour, own[stack - 1].position ?? palettes.position);
  /** Stops the cue stack that plays, starts `stack`, and checks the output. */
  const play = async (stack: number) => {
    await useLayout(page, "Show");
    if (running !== 0 && running !== stack) await toggle(buttonOf(page, `Cue stack ${running}`), false);
    if (running !== stack) await toggle(buttonOf(page, `Cue stack ${stack}`), true);
    running = stack;
    await expectOutput(desk.engine, desk.debug, expectedOf(stack));
  };
  /** Each cue stack gives the values that the palettes and the own values of its cue say. */
  const playEach = async () => {
    for (const stack of [1, 2, 3]) await play(stack);
  };
  await playEach();

  for (const round of PALETTE_ROUNDS) {
    // The cue stack plays. The operator holds the colour of the Strobe and then the position of the Mover. The programmer has control: the output sends the held values.
    await play(round.stack);
    await hold(page, "Strobe", round.colour.fader, round.colour.percent);
    await holdPosition(page, round.position);
    const held = shown(round.colour.dmx, round.position.dmx);
    await expectOutput(desk.engine, desk.debug, held);

    // Update: the list has one line for each palette, with the palette and the cue, and not a line for the cue. The press and the choices store nothing.
    const before = await query(desk.engine);
    const programmer = programmerOf(page);
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Update", exact: true }).click();
    const list = programmer.getByRole("region", { name: "Update", exact: true });
    await expect(list).toHaveCount(1);
    await expect(list.getByRole("listitem")).toHaveCount(2);
    for (const [palette, choice] of [[OCEAN, round.colourChoice], [AIM, round.positionChoice]] as const) {
      const line = list.getByRole("listitem").filter({ hasText: palette });
      await expect(line).toHaveCount(1);
      await expect(line).toContainText(`Cue stack ${round.stack}, Cue 1`);
      await expect(line.getByRole("radio")).toHaveCount(2);
      await line.getByRole("radio", { name: choice, exact: true }).click();
      await expect(line.getByRole("radio", { name: choice, exact: true })).toHaveAttribute("aria-checked", "true");
    }
    const was = { palettes: { ...palettes }, own: own.map((each) => ({ ...each })) };
    const chosen = await query(desk.engine);
    expect(isDeepStrictEqual([chosen.cues, chosen.palettes, chosen.position_palettes], [before.cues, before.palettes, before.position_palettes]), "the list and the choices store nothing").toBe(true);
    await expectOutput(desk.engine, desk.debug, held);

    // Confirm: the desk stores each held value as its choice says and closes the list. The output keeps the held values.
    await list.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(list).toHaveCount(0);
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput(desk.engine, desk.debug, held);
    await expectUndoOn(page);
    if (round.colourChoice === "Change the palette") palettes.colour = round.colour.dmx;
    else own[round.stack - 1].colour = round.colour.dmx;
    if (round.positionChoice === "Change the palette") palettes.position = round.position.dmx;
    else own[round.stack - 1].position = round.position.dmx;

    // Release both values: each cue stack gives the values that the choices made, the cue stack of this round and then each other cue stack.
    await releaseBoth(page);
    await expectOutput(desk.engine, desk.debug, expectedOf(round.stack));
    await playEach();

    // Undo: the palettes and the cue have their values and their references from before this Update. The cue stack that plays gives them at once, and so does each other cue stack.
    if (round.undo) {
      await pressUndo(page);
      Object.assign(palettes, was.palettes);
      own.splice(0, own.length, ...was.own);
      await expectOutput(desk.engine, desk.debug, expectedOf(running));
      await playEach();
    }
  }

  // The third colour palette Reef is the last change before the copy: each save of the show file holds each change before it.
  await hold(page, "Strobe", "Blue", 100);
  await storePalette(page, "Store colour palette", REEF);
  await expect(paletteOf(page, "Colour palettes", REEF)).toHaveCount(1);
  await releaseBoth(page);
  await afterFile(show, () => readFileSync(show, "utf8").includes(`"${REEF}"`)).toBe(true);

  // A new engine opens a copy of the show file. All cue stacks stop, and the output is at rest. Each cue stack gives the same values as before.
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  desk = { engine: again.engine, debug: await debugOf(page, device.address) };
  await expectOutput(desk.engine, desk.debug, REST);
  await again.clock.advance(await framePeriod(again.engine));
  running = 0;
  await playEach();

  // A new colour on Ocean and a new position on Aim: the cue stacks that refer to them follow, and each button says how many cues that is (STORE-REPLACES). Cue stack 2 has its own colour and position, and Cue stack 3 has its own colour.
  await hold(page, "Strobe", START.colour.fader, START.colour.percent);
  await storePalette(page, `Replace ${OCEAN}, in 1 cue`, OCEAN);
  await holdPosition(page, START.position);
  await storePalette(page, `Replace ${AIM}, in 2 cues`, AIM);
  await releaseBoth(page);
  palettes.colour = START.colour.dmx;
  palettes.position = START.position.dmx;
  await playEach();
  await showAttribute(page, "Palettes");
  await expect(paletteOf(page, "Colour palettes", REEF)).toHaveCount(1);

  // PALETTE-REMOVE while the list of Update is open: the operator holds a new colour over Cue stack 1, which refers to Ocean, presses Update and then removes Ocean. The line then names the cue, and not the palette Reef.
  // Confirm stores the colour into the cue, and Reef keeps its colour.
  await play(1);
  await hold(page, "Strobe", "Red", 60);
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await programmer.getByRole("button", { name: "Update", exact: true }).click();
  const list = programmer.getByRole("region", { name: "Update", exact: true });
  await expect(list.getByRole("listitem")).toContainText([OCEAN]);
  const others = (await query(desk.engine)).palettes.filter(({ name }) => name !== OCEAN);
  await showAttribute(page, "Palettes");
  await toggle(programmer.getByRole("button", { name: "Used by", exact: true }), true);
  await paletteOf(page, "Colour palettes", OCEAN).click();
  await programmer.getByRole("button", { name: "Remove palette", exact: true }).click();
  await againOf(programmer, OCEAN).click();
  await expect(paletteOf(page, "Colour palettes", OCEAN)).toHaveCount(0);
  await expect(list.getByRole("listitem"), "the line does not name another palette").toHaveText(["Cue stack 1, Cue 1"]);
  await list.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(list).toHaveCount(0);
  expect((await query(desk.engine)).palettes).toEqual(others);
  await releaseBoth(page);
  own[0].colour = [153, 0, 0];
  await playEach();
});

// RIG-VARIETY: a group can have a light that cannot take a value. The UV wash has no colour and no pan, so Update names no colour and no position for it.
for (const { value, member, fader, first, then } of [
  { value: "a colour", member: 5, fader: ["Red", "Blue"], first: "End", then: "End" },
  { value: "a position", member: 1, fader: ["Tilt", "Tilt"], first: "End", then: "Home" },
]) {
  test(`hold ${value} on a group with the UV wash, which cannot take it, and press Update: the list has only the line of the cue, and no value that no cue controls`, { tag: ["@UPDATE-CUE", "@RIG-VARIETY"] }, async ({ page, engine: ENGINE }) => {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    expect(await send(ENGINE, { SetGroup: { name: "Front", members: [member, 3].map((fixture) => ({ Fixture: { fixture } })) } })).toBe("Accepted");
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    const front = programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: "Front", exact: true });
    const move = async (name: string, key: string) => {
      await toggle(front, true);
      await showFader(page, name);
      const slider = programmer.getByRole("slider", { name, exact: true });
      await slider.press(key);
      await expect(slider).toHaveAttribute("aria-valuenow", key === "Home" ? "0" : (await slider.getAttribute("aria-valuemax"))!);
    };
    await move(fader[0], first);
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(front, "the new cue stack has the value, and the selection is gone").toHaveAttribute("aria-pressed", "false");
    await move(fader[1], then);
    await programmer.getByRole("button", { name: "Update", exact: true }).click();
    const list = programmer.getByRole("region", { name: "Update", exact: true });
    await expect(list.getByRole("listitem")).toHaveText(["Cue stack 1, Cue 1"]);
  });
}

// DESIGN-DEBT: Update names the cue that gives the light, as the mixer decides it. Cue stack 1 holds the UV wash at 100% and is near the end of its Fade out of 10 s, and Cue stack 2 runs at 50%.
// The output sends the 50% of Cue stack 2, so Update puts the value of the programmer into its cue. Cue stack 1 keeps its 100%.
const FADE_OUT = 10;
/** Cue stack 1 then gives 10% of its light. */
const NEARLY_OUT = 9;
test("press Update while a brighter cue stack is near the end of its Fade out: the cue stack that gives the light gets the value", { tag: ["@DESIGN-DEBT"] }, async ({ page, engine: ENGINE, network, clock }) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await hold(page, "UV wash", "Intensity", 100);
  await recordNew(page, ENGINE, debug, lit(255, 0), "Cue stack 1");
  await hold(page, "UV wash", "Intensity", 50);
  await recordNew(page, ENGINE, debug, lit(128, 0), "Cue stack 2");
  expect(await send(ENGINE, { SetFadeOut: { stack: 1, seconds: FADE_OUT } })).toBe("Accepted");
  await useLayout(page, "Show");
  for (const stack of [1, 2]) await toggle(buttonOf(page, `Cue stack ${stack}`), true);
  await expectOutput(ENGINE, debug, lit(255, 0));
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), false);
  await clock.advance(NEARLY_OUT * 1000);
  await expectOutput(ENGINE, debug, lit(128, 0));

  await hold(page, "UV wash", "Intensity", 80);
  await expectOutput(ENGINE, debug, lit(204, 0));
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await programmer.getByRole("button", { name: "Update", exact: true }).click();
  const list = programmer.getByRole("region", { name: "Update", exact: true });
  await expect(list.getByRole("listitem")).toHaveText(["Cue stack 2, Cue 1"]);
  await list.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(list).toHaveCount(0);
  await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  await expectOutput(ENGINE, debug, lit(204, 0));
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await expectOutput(ENGINE, debug, lit(255, 0));
});

test.describe(() => {
  // Cue stack 1 has the 2 cues of the UV wash with Cue timing, on column 1, row 1.
  test.use({
    show: async ({ show }, use) => {
      const stacks = { looks: stackOf(1, cue(5, 1, 100), cue(5, 1, 50)), execute: [{ look: 1, page: 1, cell: [1, 1], columns: 1, rows: 1, press: "Toggle", held: "AtOnce", playback: "Button", start: "Now" }], timings: [{ look: 1, timing: "Cue" }] };
      writeFileSync(show, JSON.stringify({ ...JSON.parse(readFileSync(show, "utf8")), ...stacks }));
      await use(show);
    },
  });
  // STATE-DESIGN (owner, 2026-12-26): the open Update list shows what the engine has now. Go, one more held value and Release change it, and the choice of a cue that is not active any more goes.
  // Confirm stores into the cue that the list names. A refused Confirm keeps the list. The list closes when the engine goes, and an answer that comes after the close never shows.
  test("The Update list is open and the operator presses Go: the list names Cue 2, Confirm stores into Cue 2, and Cue 2 gives the new value at the DMX output while Cue 1 keeps its value. The open list also follows one more held value and Release", { tag: ["@STATE-DESIGN"] }, async ({ page, engine: ENGINE, own, network }) => {
    /** The replies that the page does not have yet, while the test holds them back. A picture is no reply. */
    let held: Array<{ reply: string; give: () => void }> | undefined;
    let removes = false;
    let removed: unknown;
    const replies = new EventEmitter();
    await page.routeWebSocket(`ws://${ENGINE}/api`, (client) => {
      const server = client.connectToServer();
      server.onMessage((message) => {
        const [reply, give] = [String(message), () => client.send(message)];
        if (held === undefined || /^\{"(?:Picture|Changed)"/.test(reply)) return give();
        held.push({ reply, give });
        replies.emit("reply");
      });
      // Another client removes Cue stack 2 while the Confirm of the page is on its way: the engine refuses the Confirm at its second cue stack.
      client.onMessage((message) => {
        if (!removes || !String(message).includes('"Confirm"')) return server.send(message);
        removes = false;
        void send(ENGINE, { RemoveStack: { stack: 2 } }).then((reply) => {
          removed = reply;
          server.send(message);
        });
      });
    });
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    const status = page.getByTestId("status");
    await expect(status).toHaveText("connected");
    const device = await network.plug("Strip");
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
    const debug = await debugOf(page, device.address);
    await hold(page, "Strobe", "Blue", FIRST.blue / 2.55);
    await recordNew(page, ENGINE, debug, lit(0, FIRST.blue), "Cue stack 2");
    await useLayout(page, "Show");
    for (const stack of [1, 2]) await toggle(buttonOf(page, `Cue stack ${stack}`), true);
    await expectActive(page, "Cue stack 1", 1);
    await expectOutput(ENGINE, debug, lit(FIRST.uv[0], FIRST.blue));

    const programmer = programmerOf(page);
    const list = programmer.getByRole("region", { name: "Update", exact: true });
    const lines = list.getByRole("listitem");
    const confirm = list.getByRole("button", { name: "Confirm", exact: true });
    const update = async () => {
      await useLayout(page, "Programmer");
      await programmer.getByRole("button", { name: "Update", exact: true }).click();
    };
    /** The programmer lets go of `fixtures` with Release in the bar. */
    const release = async (...fixtures: string[]) => {
      await useLayout(page, "Programmer");
      for (const fixture of fixtures) if ((await fixtureOf(page, fixture).getAttribute("aria-pressed")) !== "true") await toggle(fixtureOf(page, fixture), true);
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    };

    // Go while the list is open: the held value stays at the output, and the list names Cue 2.
    await hold(page, "UV wash", "Intensity", 20);
    await update();
    await expect(lines).toHaveText(["Cue stack 1, Cue 1"]);
    await goTo(page, ENGINE, debug, 1, 2, lit(51, FIRST.blue));
    await useLayout(page, "Programmer");
    await expect(lines, "the open list names the cue after Go").toHaveText(["Cue stack 1, Cue 2"]);
    // One more held value comes into the open list. A second press on Update keeps the list open.
    await hold(page, "Strobe", "Blue", 40);
    await expect(lines).toHaveText(["Cue stack 1, Cue 2", "Cue stack 2, Cue 1"]);
    await update();
    await expect(lines).toHaveText(["Cue stack 1, Cue 2", "Cue stack 2, Cue 1"]);
    // The engine refuses Confirm, because Cue stack 2 is gone: the list stays, with the reason, and no cue changes, also not Cue 2 of Cue stack 1, which comes first.
    const before = (await query(ENGINE)).cues;
    removes = true;
    await confirm.click();
    await expect(programmer.getByRole("alert")).toHaveCount(1);
    expect(removed).toBe("Accepted");
    await expect(lines).toHaveCount(2);
    expect((await query(ENGINE)).cues, "a refused Confirm changes no cue").toEqual(before.filter(({ stack: look }) => look !== 2));
    // The other client takes the removal back, and the operator starts Cue stack 2 again: the list names its cue.
    expect(await send(ENGINE, "Undo")).toBe("Accepted");
    expect((await query(ENGINE)).cues).toEqual(before);
    await useLayout(page, "Show");
    await toggle(buttonOf(page, "Cue stack 2"), true);
    await useLayout(page, "Programmer");
    await expect(lines).toHaveText(["Cue stack 1, Cue 2", "Cue stack 2, Cue 1"]);
    // Confirm: Cue 2 has the held value at the output after Release, and Cue 1 keeps its value.
    await confirm.click();
    await expect(list).toHaveCount(0);
    await release("UV wash", "Strobe");
    await expectOutput(ENGINE, debug, lit(51, 102));
    await goTo(page, ENGINE, debug, 2, 1, lit(FIRST.uv[0], 102));

    // Release with the list open: it is empty and Confirm is off. The next held value comes into it.
    await hold(page, "UV wash", "Intensity", 40);
    await update();
    await expect(lines).toHaveText(["Cue stack 1, Cue 1"]);
    await release("UV wash");
    await expect(lines).toHaveCount(0);
    await expect(list, "Release does not close the list").toHaveCount(1);
    await expect(confirm).toHaveAttribute("aria-disabled", "true");
    await expect(confirm).toHaveAccessibleDescription("The programmer holds no value");

    // The operator selects Cue 1 for a value that no cue controls. Go makes Cue 2 the active cue: Confirm waits for a new choice.
    await hold(page, "Mover", "Intensity", 100);
    await expect(lines).toHaveCount(1);
    const add = lines.getByRole("combobox", { name: /^Add to cue/ });
    await add.click();
    await lines.getByRole("option", { name: "Cue stack 1, Cue 1", exact: true }).click();
    await expect(confirm).not.toHaveAttribute("aria-disabled", "true");
    await useLayout(page, "Show");
    await stepOf(page, "Cue stack 1", "Go").click();
    await expectActive(page, "Cue stack 1", 2);
    await useLayout(page, "Programmer");
    await expect(confirm, "Cue 1 is not active any more").toHaveAttribute("aria-disabled", "true");
    await expect(confirm).toHaveAccessibleDescription("Select a cue");
    await release("Mover");
    await hold(page, "UV wash", "Intensity", 60);
    await expect(lines).toHaveText(["Cue stack 1, Cue 2"]);

    // The answer to Confirm waits, and its picture comes first: the list asks again. That answer comes after the close: the list stays closed.
    // The next press on Update does not show it either: the list opens with the answer to this press.
    const waiting = held = [] as NonNullable<typeof held>;
    const asks = () => waiting.filter(({ reply }) => reply.startsWith('{"UpdateSources"')).length;
    /** Gives the page the replies up to the first one that starts with `start`. Then the page shows Lock from another client, so it has read them. */
    const giveUpTo = async (start: string) => {
      const last = waiting.findIndex(({ reply }) => reply.startsWith(start));
      for (const { give } of waiting.splice(0, last + 1)) give();
      const on = (await lockOf(page).getAttribute("aria-pressed")) !== "true";
      expect(await send(ENGINE, { LockExecute: { on } })).toBe("Accepted");
      await expect(lockOf(page)).toHaveAttribute("aria-pressed", String(on));
    };
    await confirm.click();
    await afterEmitted(replies, "reply", asks, "the open list asks again before the answer to Confirm").toBe(1);
    await giveUpTo('"Accepted"');
    await expect(list, "Confirm closes the list").toHaveCount(0);
    await programmer.getByRole("button", { name: "Update", exact: true }).click();
    await giveUpTo('{"UpdateSources"');
    expect(await list.count(), "the answer from before the close does not open the list").toBe(0);
    held = undefined;
    for (const { give } of waiting.splice(0)) give();
    await expect(lines).toHaveText(["Cue stack 1, Cue 2"]);

    // The engine goes: the list closes, and it stays closed when the engine is back.
    await own.end();
    await expect(status).toHaveText("disconnected");
    await expect(list, "the list closes when the engine goes").toHaveCount(0);
    await own.startAgain();
    await page.clock.runFor(1000);
    await expect(status).toHaveText("connected");
    await expect(list).toHaveCount(0);
  });
});

// REPAIR-COLOUR: the Cannon Wash with 2 channels has only a cold and a warm white LED, so its Intensity moves both. The one with 3 channels has a dimmer after the 2 LEDs, and there the Intensity moves only the dimmer.
onRig.describe("Update of a fixture with 2 white LEDs", () => {
  onRig.use({ walk: "rental" });
  for (const { fixture, channels, name, percent, held } of [
    { fixture: "Whites", channels: "1", name: "Intensity", percent: 100, held: [255, 255] },
    { fixture: "Whites", channels: "1 to 2", name: "Intensity", percent: 100, held: [255, 255] },
    { fixture: "Whites", channels: "1 to 2", name: "Cold white", percent: 50, held: [128, 60] },
    { fixture: "White", channels: "1", name: "Intensity", percent: 100, held: [60, 255, 255] },
    { fixture: "Whites", channels: undefined, name: "Cold white", percent: 50, held: [128, 255] },
  ])
    onRig(`${channels === undefined ? "record the Intensity" : `record 60 on channel ${channels}`} of ${fixture}, hold ${name} ${percent}% and press Update: the cue takes the value, and Release keeps the light`, { tag: ["@REPAIR-COLOUR"] }, async ({ desk: { page, engine, programmer, buttons, advance } }) => {
      expect(await send(engine, { PatchMany: { name: "Whites", maker: "American DJ", model: "COB Cannon Wash DW", mode: "2 Channel", at: { universe: 1, address: 160 }, quantity: 1 } })).toEqual({ Patched: { fixture: expect.any(Number) } });
      const light = async () => {
        await advance(2 * (await framePeriod(engine)));
        const { bytes } = await sent(engine, 1);
        return fixture === "Whites" ? [...bytes.slice(159, 161)] : [...bytes.slice(139, 142)];
      };
      const select = async () => {
        await useLayout(page, "Programmer");
        await toggle(buttons("Fixtures", fixture), true);
      };
      await select();
      if (channels === undefined) await faderTo(page, "Intensity", 100);
      else await setChannels(page, channels, 60);
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(buttons("Fixtures", fixture)).toHaveAttribute("aria-pressed", "false");
      await select();
      await faderTo(page, name, percent);
      expect(await light(), "the programmer holds the value").toEqual(held);

      await programmer.getByRole("button", { name: "Update", exact: true }).click();
      const list = programmer.getByRole("region", { name: "Update", exact: true });
      await expect(list.getByRole("listitem")).toHaveCount(1);
      if (channels === undefined) expect(await list.getByRole("listitem").allInnerTexts(), "the cue gives the held LED its light").toEqual(["Cue stack 1, Cue 1"]);
      else {
        // The cue has only channel values, so the operator selects the cue for the held value.
        await list.getByRole("combobox", { name: /^Add to cue/ }).click();
        await list.getByRole("option", { name: "Cue stack 1, Cue 1", exact: true }).click();
        await expect(list.getByRole("combobox")).toHaveAccessibleName(/Cue stack 1, Cue 1$/);
      }
      await list.getByRole("button", { name: "Confirm", exact: true }).click();
      await expectUndoOn(page);
      expect.soft(await light(), "Confirm changes no light").toEqual(held);
      if ((await buttons("Fixtures", fixture).getAttribute("aria-pressed")) !== "true") await select();
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      expect.soft(await light(), "the cue has the new value, and each other channel keeps its own").toEqual(held);
    });
});
