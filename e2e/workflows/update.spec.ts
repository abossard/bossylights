import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { query, send, sent } from "../api";
import { barControls, inLayout, useLayout } from "../layout";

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
 */
const ROUNDS = [
  { cue: 2, uv: { percent: 20, dmx: 51 }, blue: { percent: 40, dmx: 102 } },
  { cue: 1, uv: { percent: 80, dmx: 204 }, blue: { percent: 60, dmx: 153 } },
] as const;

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
  await expect.poll(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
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
const programmerOf = (page: Page) => page.getByRole("region", { name: "Programmer", exact: true });

/** The button of `fixture` in the programmer. */
const fixtureOf = (page: Page, fixture: string) => programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(page: Page, name: string, to: number) {
  await useLayout(page, "Programmer");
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
// The show file keeps each stored value: a new engine that opens a copy of it gives the same values at Cue 1, at Go to Cue 2, and in Cue stack 2.
test("press Update in the programmer while it holds the intensity of the UV wash and the Blue of the Strobe: the list names the cue of Cue stack 1 and the cue of Cue stack 2 that control them, and stores nothing. After Confirm and Release the output gives the new values, Go and Back give the new value of the updated cue and the old value of the other cue, a second Update on the other cue changes only that cue, and a new engine that opens the show file gives the same values", { tag: ["@UPDATE-CUE"] }, async ({ page, engine: ENGINE, show, reopen, network, clock }, testInfo) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(100);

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
  await options.getByRole("button", { name: "Record", exact: true }).click();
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

  for (const { cue, uv, blue } of ROUNDS) {
    // Make Cue `cue` the active cue. The cue stack gives the stored values.
    if (active !== cue) await goTo(page, ENGINE, debug, active, cue, lit(stored.uv[cue - 1], stored.blue));
    active = cue;

    // Hold the intensity of the UV wash and then the Blue of the Strobe. The second press starts a new selection, so the programmer holds both values and selects only the Strobe.
    // The programmer has control: the output sends the held values.
    await hold(page, "UV wash", "Intensity", uv.percent);
    await hold(page, "Strobe", "Blue", blue.percent);
    await expectOutput(ENGINE, debug, lit(uv.dmx, blue.dmx));

    // Update: the list names the cue of each held channel below the programmer, one line for each cue, whatever the selection is. The press stores nothing: no cue changes, and the output stays.
    const cues = (await query(ENGINE)).looks;
    const programmer = programmerOf(page);
    await useLayout(page, "Programmer");
    await expect(programmer.getByRole("button", { name: "Record", exact: true })).toHaveCount(1);
    expect(await programmer.getByRole("button", { name: "Update", exact: true }).count(), "the programmer has the button Update").toBe(1);
    await programmer.getByRole("button", { name: "Update", exact: true }).click();
    const list = programmer.getByRole("region", { name: "Update", exact: true });
    await expect(list).toHaveCount(1);
    await expect(list.getByRole("listitem")).toHaveText([`Cue stack 1, Cue ${cue}`, "Cue stack 2, Cue 1"]);
    expect(isDeepStrictEqual((await query(ENGINE)).looks, cues), "the list shows and the press on Update stores nothing").toBe(true);
    await expectOutput(ENGINE, debug, lit(uv.dmx, blue.dmx));

    // Confirm: the desk stores each held value into its cue and closes the list. The output keeps the values, and the show file changes.
    await useLayout(page, "Programmer");
    const saved = readFileSync(show, "utf8");
    await list.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(list).toHaveCount(0);
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput(ENGINE, debug, lit(uv.dmx, blue.dmx));
    await expect.poll(() => readFileSync(show, "utf8") !== saved).toBe(true);
    stored.uv[cue - 1] = uv.dmx;
    stored.blue = blue.dmx;

    // Release both values: select the UV wash, then the Strobe, and press Release in the bar. The cues below give the new values.
    await toggle(fixtureOf(page, "UV wash"), true);
    await toggle(fixtureOf(page, "Strobe"), true);
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput(ENGINE, debug, lit(stored.uv[cue - 1], stored.blue));

    // Cue stack 2 stops and starts again: it gives the new Blue, and the programmer holds none. The other cue of Cue stack 1 keeps its value: Go or Back goes there, and then back to the updated cue.
    await useLayout(page, "Show");
    await toggle(buttonOf(page, "Cue stack 2"), false);
    await expectOutput(ENGINE, debug, lit(stored.uv[cue - 1], 0));
    await toggle(buttonOf(page, "Cue stack 2"), true);
    await expectOutput(ENGINE, debug, lit(stored.uv[cue - 1], stored.blue));
    const other = cue === 1 ? 2 : 1;
    await goTo(page, ENGINE, debug, active, other, lit(stored.uv[other - 1], stored.blue));
    await goTo(page, ENGINE, debug, other, cue, lit(stored.uv[cue - 1], stored.blue));
  }

  // The show file holds each stored value. A new engine opens a copy of it, and the output is at rest.
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(again.engine, debugAgain, REST);
  await again.clock.advance(100);

  // Start both cue stacks: Cue 1 gives the value of the second Update, and the cue stack 2 gives the Blue of the second Update. Go gives the value of the first Update, and Back gives Cue 1 again.
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await expectActive(page, "Cue stack 1", 1);
  await expectOutput(again.engine, debugAgain, lit(stored.uv[0], 0));
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(again.engine, debugAgain, lit(stored.uv[0], stored.blue));
  await goTo(page, again.engine, debugAgain, 1, 2, lit(stored.uv[1], stored.blue));
  await goTo(page, again.engine, debugAgain, 2, 1, lit(stored.uv[0], stored.blue));
});
