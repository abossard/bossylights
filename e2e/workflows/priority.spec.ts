import { expect } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync } from "node:fs";
import { send, sent } from "../api";
import { litOf, type Lit } from "../delta";
import { pressUndo, programmerOf, useLayout } from "../layout";
import { test, type Rig } from "../rigs";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 12;

/** The outputs of the test on `rig`. The comments of the test name the fixtures and the channels of the garage rig: the Mover is the head of the rig, and the UV wash its dimmer. */
const litsOf = ({ rest, head, dimmer }: Rig) => ({
  /** The output at rest. */
  REST: rest as Lit,
  /** The UV wash at 50%. */
  UV_HALF: { ...rest, ...dimmer.half } as Lit,
  /** The UV wash and the Mover at full. */
  ALL_FULL: { ...rest, ...head.full, ...dimmer.full } as Lit,
  /** The High cue stack has control of the UV wash at 50%. It does not set the Mover, so the Normal cue stack keeps it at full. */
  HIGH_OVER_NORMAL: { ...rest, ...head.full, ...dimmer.half } as Lit,
  /** The Mover at 50%. */
  MOVER_HALF: { ...rest, ...head.half } as Lit,
});

/** The debug mode of the output (Q50): each channel of the universes of the rig that is not 0. */
async function litAt(engine: string, { universes }: Rig) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length === universes.count * 512, lit: litOf(first, bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, rig: Rig, lit: Lit) {
  await afterEngine(() => litAt(engine, rig)).toEqual({ first: rig.universes.first, full: true, lit });
  await expectLit(debug, lit);
}

/** Moves the Intensity fader to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, percent: number) {
  await useLayout(page, "Programmer");
  const intensity = programmerOf(page).getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  for (let at = 100; at > percent; at -= 10) await intensity.press("PageDown");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(percent));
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

/** In the programmer, presses the button of each fixture of `fixtures`, sets the intensity to `percent` and presses Record. Before Record the output sends `lit`. */
async function recordCue(page: Page, engine: string, debug: Locator, rig: Rig, fixtures: string[], percent: number, lit: Lit) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const buttons = fixtures.map((fixture) => programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true }));
  for (const button of buttons) await toggle(button, true);
  await intensityTo(page, percent);
  await expectOutput(engine, debug, rig, lit);
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  for (const button of buttons) await expect(button).toHaveAttribute("aria-pressed", "false");
}

/** Selects `level` in the choice "Priority level" of the options of a cue stack, and checks that only `level` is selected. */
async function priorityLevel(options: Locator, level: "Low" | "Normal" | "High") {
  const choice = options.getByRole("radiogroup", { name: "Priority level", exact: true });
  await choice.getByRole("radio", { name: level, exact: true }).click();
  await expectLevel(options, level);
}

/** Checks the choice "Priority level" of the options of a cue stack: Low, Normal and High, and only `level` is selected. */
async function expectLevel(options: Locator, level: "Low" | "Normal" | "High") {
  const choice = options.getByRole("radiogroup", { name: "Priority level", exact: true });
  await expect(choice.getByRole("radio")).toHaveCount(3);
  for (const each of ["Low", "Normal", "High"]) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === level));
}

// PRIORITY-HIGH (M14, M15, M16): the operator sets the priority level of a cue stack to High in Execute (M16). A cue stack on the level High has control
// of each channel that it sets, also when its intensity is lower than the intensity of a Normal cue stack (M15). The order of the starts does not change this.
// The operator records two cue stacks in the programmer, as in CUE-RECORD: Cue stack 1 is the UV wash at 50%, and Cue stack 2 is the UV wash and the Mover at full.
// Both cue stacks start on the level Normal (M14): the output sends the higher intensity. Then the operator sets Cue stack 1 to High. With both cue stacks started,
// the output sends the UV wash at 50% from the High cue stack, and the Mover at full from the Normal cue stack, because the High cue stack does not set the Mover.
// The decisions for missing decisions, which the build agent adds to DECISIONS.md and GLOSSARY.md:
// (A 27) Execute has the toggle button "Cue stack options", as SET and the button of a playback open the options of its cue stack in MagicQ.
// Press "Cue stack options", then the button of a cue stack: the options of that cue stack show, with the name "Options of Cue stack 1".
// The press only opens the options: the cue stack does not start or stop. The options have the choice "Priority level" with Low, Normal and High.
// A press on a level sets it on the cue stack at once. Press "Cue stack options" again to close the options: the next press on a button starts or stops its cue stack.
// The glossary gets the term "Cue stack options": the settings of one cue stack, for example its priority level.
// "Cue stack options" is a button of Execute, so the older test in cue-record.spec.ts now counts the cue stack buttons only on the grid of Execute.
test("Set the priority level of a cue stack to High in Execute. Start it and a Normal cue stack with a higher intensity on the same fixture: the output sends the values of the High cue stack", { tag: ["@PRIORITY-HIGH", "@EXEC-BUTTON-MODES", "@PUBLIC-API-TESTS", "@UNDO", "@THEATRE-RIG", "@BOTH-RIGS"] }, async ({ page, engine: ENGINE, rig, show, openShow }, testInfo) => {
  const { REST, UV_HALF, ALL_FULL, HIGH_OVER_NORMAL, MOVER_HALF } = litsOf(rig);
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: rig.universes, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expectOutput(ENGINE, debug, rig, REST);

    // Record the UV wash at 50%: Cue stack 1. It runs, and the output sends 128 at 1/27. Press its button to stop it: the output is at rest.
    const execute = page.getByRole("region", { name: "Execute", exact: true });
    const buttonOf = (name: string) => execute.getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });
    await recordCue(page, ENGINE, debug, rig, [rig.dimmer.name], 50, UV_HALF);
    const first = buttonOf("Cue stack 1");
    await useLayout(page, "Show");
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await toggle(first, false);
    await expectOutput(ENGINE, debug, rig, REST);

    // Record the UV wash and the Mover at full: Cue stack 2. It runs: 255 at 1/27, 1/6 and 1/14. Press its button to stop it: the output is at rest.
    await recordCue(page, ENGINE, debug, rig, [rig.dimmer.name, rig.head.name], 100, ALL_FULL);
    const second = buttonOf("Cue stack 2");
    await useLayout(page, "Show");
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await toggle(second, false);
    await expectOutput(ENGINE, debug, rig, REST);

    // Both cue stacks are on the level Normal (M14). Start Cue stack 1, then Cue stack 2: on one level the higher intensity has control (Q24), 255 at 1/27.
    await useLayout(page, "Show");
    await toggle(first, true);
    await expectOutput(ENGINE, debug, rig, UV_HALF);
    await useLayout(page, "Show");
    await toggle(second, true);
    await expectOutput(ENGINE, debug, rig, ALL_FULL);
    await useLayout(page, "Show");
    await toggle(first, false);
    await toggle(second, false);
    await expectOutput(ENGINE, debug, rig, REST);

    // Press "Cue stack options", then the button of Cue stack 1 (A 27). Its options show, and the cue stack does not start: the output is at rest.
    // A new cue stack has the priority level Normal (M14).
    const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
    await useLayout(page, "Show");
    await toggle(optionsButton, true);
    await first.click();
    const options = page.getByLabel("Options of Cue stack 1", { exact: true });
    await expect(options).toHaveCount(1);
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expectLevel(options, "Normal");

    // Set the priority level of Cue stack 1 to High (M16). The cue stack does not start: the output is at rest.
    await priorityLevel(options, "High");
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expectOutput(ENGINE, debug, rig, REST);

    // Press "Cue stack options" again: the options close.
    await useLayout(page, "Show");
    await toggle(optionsButton, false);
    await expect(options).toHaveCount(0);

    // Start the High cue stack, Cue stack 1: 128 at 1/27.
    await toggle(first, true);
    await expectOutput(ENGINE, debug, rig, UV_HALF);

    // Start the Normal cue stack, Cue stack 2, after it. Its intensity is higher and it started last, but the High cue stack has control of the UV wash (M15):
    // 128 at 1/27. The High cue stack does not set the Mover, so the Normal cue stack has control of it: 255 at 1/6 and 1/14.
    await useLayout(page, "Show");
    await toggle(second, true);
    await expectOutput(ENGINE, debug, rig, HIGH_OVER_NORMAL);

    // Stop the High cue stack: the Normal cue stack gets control of the UV wash, 255 at 1/27.
    await useLayout(page, "Show");
    await toggle(first, false);
    await expectOutput(ENGINE, debug, rig, ALL_FULL);

    // Start the High cue stack again while the Normal cue stack runs: it has control of the UV wash again, 128 at 1/27.
    await useLayout(page, "Show");
    await toggle(first, true);
    await expectOutput(ENGINE, debug, rig, HIGH_OVER_NORMAL);

    // Stop the Normal cue stack: only the High cue stack runs, 128 at 1/27. Stop it too: the output is at rest.
    await useLayout(page, "Show");
    await toggle(second, false);
    await expectOutput(ENGINE, debug, rig, UV_HALF);
    await useLayout(page, "Show");
    await toggle(first, false);
    await expectOutput(ENGINE, debug, rig, REST);

    // EXEC-BUTTON-MODES (M14, M16): the show file keeps the priority level of each cue stack, so High still has control after the show file opens again.
    // Record the Mover at 50%: Cue stack 3. It runs: 128 at 1/6 and 1/14. Press its button to stop it: the output is at rest.
    await recordCue(page, ENGINE, debug, rig, [rig.head.name], 50, MOVER_HALF);
    const third = buttonOf("Cue stack 3");
    await useLayout(page, "Show");
    await expect(third).toHaveAttribute("aria-pressed", "true");
    await toggle(third, false);
    await expectOutput(ENGINE, debug, rig, REST);

    // The engine saves in the background, and the show file that holds Cue stack 3 holds each change before it.
    // The desk opens a copy of that show file in a new engine. The output is at rest.
    await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 3"')).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);

    // UNDO while the High cue stack and the Normal cue stack run. The first press takes Cue stack 3 away: it does not run, so the programmer gets no value back, and the output stays.
    // The second press gives Cue stack 1 the level Normal again: the higher intensity of Cue stack 2 has control, 255 at 1/27.
    await useLayout(page, "Show");
    await toggle(first, true);
    await toggle(second, true);
    await expectOutput(ENGINE, debug, rig, HIGH_OVER_NORMAL);
    await pressUndo(page);
    await useLayout(page, "Show");
    await expect(third).toHaveCount(0);
    await expectOutput(ENGINE, debug, rig, HIGH_OVER_NORMAL);
    await pressUndo(page);
    await expectOutput(ENGINE, debug, rig, ALL_FULL);

    const AGAIN = await openShow(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const debugAgain = await debugOf(page, to);
    await expectOutput(AGAIN, debugAgain, rig, REST);

    // The options of each cue stack show its priority level from the show file: Cue stack 1 has High, and Cue stack 2 and Cue stack 3 keep the default Normal.
    for (const [name, level] of [["Cue stack 1", "High"], ["Cue stack 2", "Normal"], ["Cue stack 3", "Normal"]] as const) {
      await useLayout(page, "Show");
      await toggle(optionsButton, true);
      await buttonOf(name).click();
      await expectLevel(page.getByLabel(`Options of ${name}`, { exact: true }), level);
      await toggle(optionsButton, false);
    }
    await expectOutput(AGAIN, debugAgain, rig, REST);

    // Start the High cue stack, then the Normal cue stack: the High cue stack still has control of the UV wash, 128 at 1/27,
    // and the Normal cue stack has control of the Mover, 255 at 1/6 and 1/14.
    await useLayout(page, "Show");
    await toggle(first, true);
    await expectOutput(AGAIN, debugAgain, rig, UV_HALF);
    await useLayout(page, "Show");
    await toggle(second, true);
    await expectOutput(AGAIN, debugAgain, rig, HIGH_OVER_NORMAL);

    // Stop the High cue stack: the Normal cue stack gets control of the UV wash, 255 at 1/27. Stop it too: the output is at rest.
    await useLayout(page, "Show");
    await toggle(first, false);
    await expectOutput(AGAIN, debugAgain, rig, ALL_FULL);
    await useLayout(page, "Show");
    await toggle(second, false);
    await expectOutput(AGAIN, debugAgain, rig, REST);
  } finally {
    udp.close();
  }
});
