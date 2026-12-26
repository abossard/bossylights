import { expect, type Clock } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { send, sent } from "../api";
import { litOf, type Lit } from "../delta";
import { programmerOf, useLayout } from "../layout";
import { test, type Rig } from "../rigs";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 1;

/** The outputs of the test on `rig`. The comments of the test name the fixtures of the garage rig: the Mover is the head of the rig, the UV wash its dimmer, and the Ball its light that mixes a colour. */
const litsOf = ({ rest, head, dimmer, colour }: Rig) => ({
  /** The output at rest. */
  REST: rest as Lit,
  /** Cue stack 1: the UV wash at 50%. */
  UV_HALF: { ...rest, ...dimmer.half } as Lit,
  /** Cue stack 2: the Mover at full and the UV wash at full. The UV wash has the highest value of the 2 cue stacks (HTP). */
  BOTH: { ...rest, ...head.full, ...dimmer.full } as Lit,
  /** The programmer: the Ball at full. */
  BALL: colour.full as Lit,
});

type OtherEnd = "Reveal" | "Stay";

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

/** The span in which the output stays the same. */
const STEADY_MS = 1000;

/** Checks the output: `lit`. Then the clock of the engine advances 1 s, and the output is the same. */
async function expectSteady(engine: string, clock: Clock, debug: Locator, rig: Rig, lit: Lit) {
  await expectOutput(engine, debug, rig, lit);
  await clock.advance(STEADY_MS);
  await expectOutput(engine, debug, rig, lit);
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

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** The list "Running" (Q29, A 47). */
const runningOf = (page: Page) => page.getByRole("region", { name: "Running", exact: true });

/** The item of the cue stack `name` in the list "Running". */
const itemOf = (page: Page, name: string) => runningOf(page).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });

/** Checks that the list "Running" has one item for each cue stack of `names`, and no other item. */
async function expectRunning(page: Page, names: string[]) {
  await useLayout(page, "Show");
  await expect(runningOf(page).getByRole("listitem")).toHaveCount(names.length);
  for (const name of names) await expect(itemOf(page, name)).toHaveCount(1);
}

/** Presses Stop on the cue stack `name` in the list "Running". */
async function stop(page: Page, name: string) {
  await useLayout(page, "Show");
  await itemOf(page, name).getByRole("button", { name: "Stop", exact: true }).click();
}

/** In the programmer, presses the button of each fixture of `fixtures` and moves its Intensity to `percent`: End, then PageDown in steps of 10. */
async function hold(page: Page, fixtures: string[], percent: number) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  for (const fixture of fixtures) await toggle(programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true }), true);
  const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
  const most = Number(await intensity.getAttribute("aria-valuemax"));
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(most));
  for (let at = most - 10; at >= percent; at -= 10) {
    await intensity.press("PageDown");
    await expect(intensity).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** Puts `fixtures` at `percent` in the programmer and presses Record. The new cue stack `name` starts, and the output does not change (M12). */
async function record(page: Page, engine: string, debug: Locator, rig: Rig, fixtures: string[], percent: number, lit: Lit, name: string) {
  await hold(page, fixtures, percent);
  await expectOutput(engine, debug, rig, lit);
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, rig, lit);
}

/**
 * Sends the command of the other end (A 121) to the engine. No control of the desk sends it, so the test sends it on a connection to the engine.
 * The engine accepts it. The cast keeps the test valid before the generated `Command` has the command.
 */
async function setOtherEnd(engine: string, other_end: OtherEnd) {
  expect(await send(engine, { SetOtherEnd: { other_end } } as never)).toBe("Accepted");
}

/** Waits until the show file at `path` holds the rule `other_end`, then copies it to `copy`. The desk opens the copy: the engine that holds `path` still changes the file. */
async function copyWhenSaved(path: string, other_end: OtherEnd, copy: string) {
  await afterFile(path, () => new RegExp(`"other_end"\\s*:\\s*"${other_end}"`).test(readFileSync(path, "utf8"))).toBe(true);
  copyFileSync(path, copy);
}

/** Connects the page to `engine` and turns on the debug mode of the output to `device`. */
async function connect(page: Page, engine: string, device: string) {
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  return debugOf(page, device);
}

/**
 * OTHER-END-ALONE (FR9.2): the other end of a cue stack, Reveal or Stay, has its own command. Cue stack 1 holds the UV wash at 50%, and Cue stack 2 holds the Mover and the UV wash at full.
 * With Stay, Stop on Cue stack 2 keeps its play at the output: the Mover stays at 255, and so does the UV wash. The command again with Stay changes nothing.
 * With Reveal, the kept play goes away: the Mover goes to 0, the UV wash goes back to 128 from Cue stack 1, and the Ball that the programmer holds stays at 255.
 * The show file keeps the rule: an engine that opens it applies the rule to the next Stop. The plays do not come back.
 */
test("the other end of a cue stack has its own command: with Stay, Stop keeps the play of a cue stack at the DMX output, also when the command repeats and when the show opens again; with Reveal, the kept play goes away and the output goes back to the cue stacks below and the programmer, also when the show opens again", { tag: ["@OTHER-END-ALONE", "@THEATRE-RIG", "@BOTH-RIGS"] }, async ({ page, engine, rig, show, reopen, network, clock }, testInfo) => {
  const { REST, UV_HALF, BOTH, BALL } = litsOf(rig);
  const device = await network.plug("Strip");
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: rig.universes, rate: "60" } })).toBe("Accepted");
  const debug = await connect(page, engine, device.address);
  await expectOutput(engine, debug, rig, REST);
  await expectRunning(page, []);

  // Record Cue stack 1 with the UV wash at 50%, then Cue stack 2 with the Mover and the UV wash at full. Both play.
  await record(page, engine, debug, rig, [rig.dimmer.name], 50, UV_HALF, "Cue stack 1");
  await record(page, engine, debug, rig, [rig.head.name, rig.dimmer.name], 100, BOTH, "Cue stack 2");
  await expectRunning(page, ["Cue stack 1", "Cue stack 2"]);

  // The other end has its own command, and the old command is gone. A change of the other end releases no play.
  await setOtherEnd(engine, "Stay");
  expect(await send(engine, { SetMixRules: { rules: { other_end: "Stay" } } } as never)).toMatchObject({ Refused: { reason: "NotACommand" } });
  await expectSteady(engine, clock, debug, rig, BOTH);

  // Stay: Stop on Cue stack 2 keeps its play. The Mover stays at 255, and the UV wash stays at 255 over Cue stack 1.
  await stop(page, "Cue stack 2");
  await expectSteady(engine, clock, debug, rig, BOTH);

  // The command again with Stay: the kept play stays at the output.
  await setOtherEnd(engine, "Stay");
  await expectSteady(engine, clock, debug, rig, BOTH);
  const stayShow = testInfo.outputPath("stay.bossylights");
  await copyWhenSaved(show, "Stay", stayShow);

  // The programmer holds the Ball at full. Reveal: the kept play goes away at once. The Mover goes to 0, the UV wash goes back to 128, and the Ball keeps 255.
  await hold(page, [rig.colour.name], 100);
  await expectOutput(engine, debug, rig, { ...BOTH, ...BALL });
  await setOtherEnd(engine, "Reveal");
  await expectSteady(engine, clock, debug, rig, { ...UV_HALF, ...BALL });
  await expectRunning(page, ["Cue stack 1"]);
  const revealShow = testInfo.outputPath("reveal.bossylights");
  await copyWhenSaved(show, "Reveal", revealShow);

  // The desk opens the copy that holds Stay in a new engine. No cue stack plays. Cue stack 1 and Cue stack 2 start again, and Stop on Cue stack 2 keeps its play.
  const stayed = await reopen(stayShow);
  const debugStayed = await connect(page, stayed.engine, device.address);
  await expectOutput(stayed.engine, debugStayed, rig, REST);
  await expectRunning(page, []);
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(stayed.engine, debugStayed, rig, BOTH);
  await stop(page, "Cue stack 2");
  await expectSteady(stayed.engine, stayed.clock, debugStayed, rig, BOTH);

  // The desk opens the copy that holds Reveal in a new engine. The same presses: Stop on Cue stack 2 gives the output back to Cue stack 1, and the kept play goes away.
  const revealed = await reopen(revealShow);
  const debugRevealed = await connect(page, revealed.engine, device.address);
  await expectOutput(revealed.engine, debugRevealed, rig, REST);
  await expectRunning(page, []);
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await expectOutput(revealed.engine, debugRevealed, rig, BOTH);
  await stop(page, "Cue stack 2");
  await expectSteady(revealed.engine, revealed.clock, debugRevealed, rig, UV_HALF);
  await expectRunning(page, ["Cue stack 1"]);
});
